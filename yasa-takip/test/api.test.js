// Uçtan uca API testleri (geçici veritabanı ile). Çalıştırma: npm test
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'yasa-test-'));
process.env.YASA_DB = path.join(dir, 'test.db');
delete process.env.ANTHROPIC_API_KEY;
delete process.env.ANTHROPIC_AUTH_TOKEN;

const { createServer } = await import('../server.js');
const { seed } = await import('../scripts/seed.js');
const { norm, toFtsQuery } = await import('../lib/db.js');
const { parseArticles, htmlToText } = await import('../lib/mevzuat.js');

let server, base, token, userToken;
const call = async (p, { method, body, tok = token } = {}) => {
  const res = await fetch(base + p, {
    method: method || (body ? 'POST' : 'GET'),
    headers: { 'Content-Type': 'application/json', ...(tok ? { Authorization: 'Bearer ' + tok } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, data: await res.json() };
};

before(async () => {
  seed({ quiet: true });
  server = createServer();
  await new Promise((r) => server.listen(0, r));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => { server.close(); fs.rmSync(dir, { recursive: true, force: true }); });

test('Türkçe normalleştirme', () => {
  assert.equal(norm('MUAFİYETİ Köy Işık'), 'muafiyeti koy isik');
  assert.equal(toFtsQuery('köy ve muafiyet nedir'), '"koy"* "muafiyet"*');
});

test('giriş: yanlış şifre reddedilir, doğru şifre token verir', async () => {
  assert.equal((await call('/api/login', { body: { username: 'admin', password: 'yanlis' }, tok: null })).status, 401);
  const r = await call('/api/login', { body: { username: 'admin', password: 'admin123' }, tok: null });
  assert.equal(r.status, 200);
  token = r.data.token;
  userToken = (await call('/api/login', { body: { username: 'personel', password: 'personel123' }, tok: null })).data.token;
  assert.equal((await call('/api/me', { tok: null })).status, 401);
  assert.equal((await call('/api/me', { tok: token + 'x' })).status, 401);
});

test('arama: Türkçe karakter duyarsız ve önek araması', async () => {
  const r = await call('/api/search?q=' + encodeURIComponent('BÜYÜKŞEHİR arsa oranı'));
  assert.equal(r.status, 200);
  assert.ok(r.data.rows.length > 0);
  assert.equal(r.data.rows[0].madde_no, '18');
  const r2 = await call('/api/search?q=koy%20mahalle');
  assert.ok(r2.data.rows.some((x) => x.law.includes('6360')));
  assert.ok(r2.data.notes.length > 0, 'kurum notu da bulunmalı');
});

test('kütüphane: kanun listesi ve madde detayı', async () => {
  const laws = (await call('/api/laws')).data;
  assert.ok(laws.length >= 4);
  const l = laws.find((x) => x.no === '1319');
  const d = (await call('/api/laws/' + l.id)).data;
  assert.ok(d.articles.find((a) => a.madde_no === '8'));
});

test('yetki: normal kullanıcı yönetim işlemi yapamaz', async () => {
  assert.equal((await call('/api/users', { tok: userToken })).status, 403);
  assert.equal((await call('/api/laws', { body: { title: 'x' }, tok: userToken })).status, 403);
});

test('admin: kanun + madde ekle, aranabilir olsun, silinince aramadan düşsün', async () => {
  const lawRes = await call('/api/laws', { body: { title: 'Deneme Kanunu', no: '9999', category: 'Diğer' } });
  assert.equal(lawRes.status, 200, JSON.stringify(lawRes.data));
  const law = lawRes.data;
  const artRes = await call(`/api/laws/${law.id}/articles`, { body: { madde_no: '1', body: 'Zürafa vergisi binde beş uygulanır.' } });
  assert.equal(artRes.status, 200, JSON.stringify(artRes.data));
  const art = artRes.data;
  let r = await call('/api/search?q=zurafa');
  assert.equal(r.data.rows[0].id, art.id);
  await call(`/api/articles/${art.id}`, { method: 'PUT', body: { madde_no: '1', body: 'Penguen vergisi.' } });
  assert.equal((await call('/api/search?q=zurafa')).data.rows.length, 0);
  assert.equal((await call('/api/search?q=penguen')).data.rows.length, 1);
  await call(`/api/laws/${law.id}`, { method: 'DELETE' });
  assert.equal((await call('/api/search?q=penguen')).data.rows.length, 0);
});

test('hesaplama: büyükşehirde arsa emlak vergisi', async () => {
  const r = await call('/api/calc/emlak', { body: { tur: 'arsa', vergiDegeri: '1.000.000', buyuksehir: true, year: 2026 } });
  assert.equal(r.status, 200);
  assert.equal(r.data.yillik, 6000); // 1.000.000 × binde 3 × 2
  const m = await call('/api/calc/emlak', { body: { tur: 'mesken', vergiDegeri: 500000, sifirOran: true } });
  assert.equal(m.data.yillik, 0);
});

test('yapay zekâ kapalıyken soru yerel sonuçlarla cevaplanır ve arşive yazılır', async () => {
  const r = await call('/api/ask', { body: { question: 'Büyükşehirde arsa emlak vergisi oranı nedir?' } });
  assert.equal(r.status, 200);
  assert.ok(r.data.offline);
  assert.ok(r.data.local.length > 0);
  const h = await call('/api/history');
  assert.ok(h.data.some((x) => x.id === r.data.id));
});

test('notlar ve kullanıcı yönetimi', async () => {
  const n = await call('/api/notes', { body: { title: 'Test notu', body: 'Kaplumbağa uygulaması' }, tok: userToken });
  assert.equal(n.status, 200);
  const u = await call('/api/users', { body: { username: 'yeni', password: '123456' } });
  assert.equal(u.status, 200);
  await call('/api/users/' + u.data.id, { method: 'PUT', body: { active: false } });
  assert.equal((await call('/api/login', { body: { username: 'yeni', password: '123456' }, tok: null })).status, 401);
});

test('mevzuat ayrıştırıcı: madde, geçici madde ve başlıkları ayırır', () => {
  const html = `<p>EMLAK VERGİSİ KANUNU</p><p><b>Verginin konusu</b></p><p>MADDE 1 – (1) Binalar vergiye tabidir.</p>
    <p>(2) İkinci fıkra.</p><p><b>Oran</b></p><p>MADDE 2- Oran binde 1'dir.</p><p>GEÇİCİ MADDE 3 – Geçiş hükmü.</p>`;
  const arts = parseArticles(htmlToText(html));
  assert.deepEqual(arts.map((a) => a.madde_no), ['1', '2', 'Geçici 3']);
  assert.equal(arts[0].heading, 'Verginin konusu');
  assert.equal(arts[1].heading, 'Oran');
  assert.ok(arts[0].body.includes('İkinci fıkra'));
  assert.ok(!arts[0].body.includes('Oran'));
});

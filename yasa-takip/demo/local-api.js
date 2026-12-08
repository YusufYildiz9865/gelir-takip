// TEST SÜRÜMÜ: Sunucu olmadan, tarayıcı içinde çalışan arka uç.
// Gerçek programdaki /api/... uçlarının aynısını taklit eder; veriler bu tarayıcıda (localStorage) tutulur.
// Yapay zekâ: claude.ai sayfa yeteneği "sample" ile Claude'a sorulur (web araması yok, kütüphane araçlarıyla çalışır).
/* global SEED */
(() => {
  'use strict';
  const KEY = 'yt_demo_v1';
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const samplePromise = (window.claude && window.claude.use) ? window.claude.use('sample').catch(() => null) : Promise.resolve(null);

  const norm = (s) => String(s || '').toLocaleLowerCase('tr-TR').replace(/ı/g, 'i').normalize('NFD')
    .replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim();
  const STOP = new Set('ve veya ile mi mu mı mü bu su şu bir icin için de da ki ne nedir nasil nasıl hangi var yok olan olarak gibi'.split(' ').map(norm));
  const now = () => { const d = new Date(), p = (n) => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`; };
  const fail = (msg) => { throw new Error(msg); };
  const str = (v) => (v == null ? null : String(v).trim() || null);

  // ---------- Depo ----------
  let db;
  function fresh() {
    const t = now();
    const d = { seq: 0, users: [], laws: [], articles: [], notes: [], rates: [], history: [], audit: [] };
    const id = () => ++d.seq;
    d.users.push({ id: id(), username: 'admin', full_name: 'Yusuf', password: 'admin123', role: 'admin', active: 1, created_at: t });
    d.users.push({ id: id(), username: 'personel', full_name: 'Deneme Personel', password: 'personel123', role: 'kullanici', active: 1, created_at: t });
    for (const L of SEED.LAWS) {
      const law = { id: id(), type: 'Kanun', no: L.no, title: L.title, short_name: L.short_name, category: L.category, accepted_date: L.accepted_date || null,
        rg_date: L.rg_date || null, rg_no: L.rg_no || null, source_url: L.source_url, summary: L.summary, verified: 0, last_checked: null, updated_at: t };
      d.laws.push(law);
      L.articles.forEach(([madde_no, heading, body], i) => d.articles.push({ id: id(), law_id: law.id, ord: i + 1, madde_no, heading, body, amendment_note: null }));
    }
    for (const n of SEED.NOTES) d.notes.push({ id: id(), law_id: d.laws.find((l) => l.no === n.law)?.id ?? null, article_id: null, title: n.title, body: n.body, username: 'admin', created_at: t });
    for (const [year, subject, key, value, value_text, legal_basis] of SEED.RATES) d.rates.push({ id: id(), year, subject, key, value, value_text, legal_basis, description: null, verified: 0 });
    return d;
  }
  function load() {
    if (db) return db;
    try { const s = localStorage.getItem(KEY); if (s) return (db = JSON.parse(s)); } catch { /* yok */ }
    return (db = fresh());
  }
  function save() { try { localStorage.setItem(KEY, JSON.stringify(db)); } catch { /* tarayıcı izin vermiyorsa sadece bellekte */ } }
  const nextId = () => ++load().seq;
  const audit = (u, action, detail = '') => { load().audit.unshift({ id: nextId(), username: u, action, detail: String(detail).slice(0, 300), created_at: now() }); db.audit.length = Math.min(db.audit.length, 300); };
  const lawLabel = (l) => [l.no ? `${l.no} sayılı` : '', l.short_name || l.title].filter(Boolean).join(' ');

  // ---------- Arama ----------
  function terms(q) { return norm(q).split(' ').filter((t) => t.length > 1 && !STOP.has(t)); }
  function searchArticles(q, { lawId = null, limit = 50 } = {}) {
    const d = load(), ts = terms(q);
    if (!ts.length) return { rows: [], partial: false };
    const prep = d.articles.filter((a) => !lawId || a.law_id === lawId).map((a) => {
      const law = d.laws.find((l) => l.id === a.law_id);
      const head = norm(`${law.no} ${law.title} ${law.short_name || ''} madde ${a.madde_no} ${a.heading || ''}`).split(' ');
      const body = norm(`${a.body} ${a.amendment_note || ''}`).split(' ');
      return { a, law, head, body };
    });
    const run = (any) => prep.map((p) => {
      let score = 0, hits = 0;
      for (const t of ts) {
        const h = p.head.filter((w) => w.startsWith(t)).length, b = p.body.filter((w) => w.startsWith(t)).length;
        if (h || b) hits++;
        score += h * 3 + Math.min(b, 5);
      }
      return { p, score, ok: any ? hits > 0 : hits === ts.length };
    }).filter((x) => x.ok).sort((x, y) => y.score - x.score).slice(0, limit);
    let res = run(false), partial = false;
    if (!res.length) { res = run(true); partial = res.length > 0; }
    return { partial, rows: res.map(({ p }) => ({ ...p.a, law: p.law, snip: snippet(p.a.body, ts) })) };
  }
  function snippet(body, ts) {
    const words = String(body).split(/\s+/);
    const hit = (w) => { const n = norm(w); return n && ts.some((t) => n.split(' ').some((x) => x.startsWith(t))); };
    let first = words.findIndex(hit);
    if (first < 0) first = 0;
    const start = Math.max(0, first - 8), part = words.slice(start, start + 28);
    return (start > 0 ? '… ' : '') + part.map((w) => (hit(w) ? `[[${w}]]` : w)).join(' ') + (start + 28 < words.length ? ' …' : '');
  }
  function searchNotes(q, limit = 10) {
    const ts = terms(q).filter((t) => t.length > 2);
    if (!ts.length) return [];
    return load().notes.map((n) => ({ n, hit: ts.filter((t) => norm(`${n.title} ${n.body}`).includes(t)).length }))
      .filter((x) => x.hit).sort((a, b) => b.hit - a.hit).slice(0, limit).map((x) => x.n);
  }

  // ---------- Hesaplama ----------
  const DEFAULTS = { 'emlak.mesken': 0.001, 'emlak.diger_bina': 0.002, 'emlak.arsa': 0.003, 'emlak.arazi': 0.001, 'emlak.buyuksehir_artirim': 1 };
  const TURLER = { mesken: ['emlak.mesken', 'Mesken (konut)', '1319 s.K. md. 8'], diger_bina: ['emlak.diger_bina', 'Diğer bina (işyeri vb.)', '1319 s.K. md. 8'],
    arsa: ['emlak.arsa', 'Arsa', '1319 s.K. md. 18'], arazi: ['emlak.arazi', 'Arazi', '1319 s.K. md. 18'] };
  const rate = (key, year) => {
    const r = load().rates.filter((x) => x.key === key && x.year <= year && x.value != null).sort((a, b) => b.year - a.year)[0];
    return r ? { value: Number(r.value), year: r.year, verified: !!r.verified } : { value: DEFAULTS[key], year: null, verified: false };
  };
  const tl = (n) => n.toLocaleString('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' TL';
  const binde = (r) => `binde ${+(r * 1000).toFixed(3)}`;
  function emlak(b) {
    const tur = TURLER[b.tur] || fail('Tür seçin.');
    const deger = Number(String(b.vergiDegeri ?? '').replace(/\./g, '').replace(',', '.'));
    if (!(deger > 0)) fail('Vergi değeri (TL) girin.');
    const year = Number(b.year) || new Date().getFullYear();
    const hisse = b.hisse ? Math.min(Math.max(Number(String(b.hisse).replace(',', '.')), 0), 1) : 1;
    const oran = rate(tur[0], year), art = b.buyuksehir ? rate('emlak.buyuksehir_artirim', year) : null;
    const sifir = b.sifirOran && b.tur === 'mesken';
    const uyg = sifir ? 0 : oran.value * (art ? 1 + art.value : 1);
    const yillik = deger * uyg * hisse;
    const adimlar = [`Tür: ${tur[1]} — dayanak ${tur[2]}`, `Temel oran: ${binde(oran.value)}${oran.year ? ` (${oran.year} tablosu)` : ''}`];
    if (art) adimlar.push(`Büyükşehir / mücavir alan artırımı: %${art.value * 100} → ${binde(oran.value * (1 + art.value))}`);
    if (sifir) adimlar.push('Sıfır oran uygulandı (1319 s.K. md. 8 şartları sağlanıyorsa).');
    if (hisse !== 1) adimlar.push(`Hisse oranı: ${hisse}`);
    adimlar.push(`Hesap: ${tl(deger)} × ${binde(uyg)}${hisse !== 1 ? ' × ' + hisse : ''} = ${tl(yillik)}`);
    adimlar.push(`Taksitler: 1. taksit (Mart-Nisan-Mayıs) ${tl(yillik / 2)}, 2. taksit (Kasım) ${tl(yillik / 2)}`);
    return { yillik: Math.round(yillik * 100) / 100, taksit: Math.round(yillik * 50) / 100, adimlar,
      uyari: (!oran.verified ? 'Oranlar "doğrulandı" olarak işaretli değil; güncel mevzuattan kontrol edin. ' : '') + 'Vergi değeri takdir komisyonu birim değerlerine göre belirlenir; bu ekran sadece vergi tutarını hesaplar.' };
  }

  // ---------- Yapay zekâ ----------
  const SYSTEM = `Sen "Yusuf'un Yasa Takip Otomasyonu" programının mevzuat uzmanısın. Türkiye'de belediye gelirleri, mahalli idareler,
emlak vergisi, harçlar, vergi usulü ve imar mevzuatında belediye personeline cevap hazırlayan kullanıcıya yardım ediyorsun.
Kullanıcı bu cevabı telefonda arayan belediye çalışanına aktaracak.

Araçların: search_library (programın kendi kütüphanesinde arama) ve read_article (madde tam metni). Önce bunları kullan.
Bu test sürümünde internet araması YOK. Kütüphanede bulunmayan bilgiyi kendi bilginden verebilirsin ama o cümleleri
"Genel bilgi (doğrulanmalı):" diye başlat. Kütüphanedeki "⚠ doğrulanmamış" maddeler özet metinlerdir; kesin hüküm gibi sunma.

Kurallar: Türkçe, sade, kesin yaz. Her hüküm için kanun + sayı + madde ver. Kaynağa dayanmayan çıkarımı "Yorum:" ile başlat.
Tarih, süre, oran ve madde numarasını emin değilsen yazma, "tespit edilemedi / resmî metinden kontrol edilmeli" de; asla uydurma.
Hesaplama varsa formülü ve rakamlı örneği adım adım göster.

Cevabı tam olarak şu Markdown başlıklarıyla ver (boş kalan başlığa "—" yaz):
## Kısa cevap
## Yasal dayanak
## Şartlar
## Başlangıç – bitiş tarihi / süre
## Hesaplama / uygulama örneği
## Değişiklik geçmişi ve dikkat edilecekler
## Kaynaklar
Son satır: "_Bu cevap bilgilendirme amaçlıdır; resmî görüş yerine geçmez._"`;

  function context(q) {
    const { rows } = searchArticles(q, { limit: 8 });
    const notes = searchNotes(q, 5);
    const parts = rows.map((r) => `[madde id=${r.id}] ${lawLabel(r.law)} — Madde ${r.madde_no}${r.heading ? ' (' + r.heading + ')' : ''} ${r.law.verified ? '✔ resmî' : '⚠ doğrulanmamış'}\n${r.body}`);
    for (const n of notes) parts.push(`[kurum notu] ${n.title}\n${n.body}`);
    return { text: parts.join('\n\n---\n\n') || '(Kütüphanede doğrudan eşleşen madde yok; search_library ile farklı kelimeler dene.)', rows, notes };
  }
  const localRef = (a) => { const law = load().laws.find((l) => l.id === a.law_id); return { id: a.id, law_id: a.law_id, label: `${lawLabel(law)} md. ${a.madde_no}`, verified: !!law.verified }; };

  async function askAI(question, onText) {
    const ctx = context(question);
    const used = new Map(ctx.rows.map((r) => [r.id, localRef(r)]));
    const sample = await samplePromise;
    const offline = (why) => ({ offline: true, sources: [], local: [...used.values()], answer: ['## Kısa cevap', why,
      'Aşağıda yerel kütüphanede sorunuzla ilgili bulunan maddeler listelendi.', '', '## Yerel kütüphanede bulunanlar',
      ...(used.size ? [...used.values()].map((l) => `- ${l.label} ${l.verified ? '✔' : '⚠ doğrulanmamış'}`) : ['— İlgili madde bulunamadı.']),
      ...(ctx.notes.length ? ['', '## Kurum içi notlar', ...ctx.notes.map((n) => `- ${n.title}`)] : []),
      '', '_Bu cevap bilgilendirme amaçlıdır; resmî görüş yerine geçmez._'].join('\n') });
    if (!sample) return offline('Yapay zekâ bu görünümde kullanılamıyor (sayfayı claude.ai üzerinde açın).');
    const tools = [
      { name: 'search_library', description: 'Programın mevzuat kütüphanesinde kelime araması yapar. Madde id, kanun, madde no ve kısa parça döner.',
        inputSchema: { type: 'object', properties: { query: { type: 'string' } }, required: ['query'] },
        execute: ({ query }) => searchArticles(String(query || ''), { limit: 8 }).rows.map((r) => { used.set(r.id, localRef(r)); return { id: r.id, kanun: lawLabel(r.law), madde: r.madde_no, baslik: r.heading, dogrulandi: !!r.law.verified, parca: r.snip.replace(/\[\[|\]\]/g, '') }; }) },
      { name: 'read_article', description: 'Verilen madde id için maddenin tam metnini döner.',
        inputSchema: { type: 'object', properties: { id: { type: 'number' } }, required: ['id'] },
        execute: ({ id }) => { const a = load().articles.find((x) => x.id === Number(id)); if (!a) throw new Error('Madde yok'); used.set(a.id, localRef(a)); const law = load().laws.find((l) => l.id === a.law_id); return { kanun: lawLabel(law), madde: a.madde_no, baslik: a.heading, dogrulandi: !!law.verified, metin: a.body }; } },
    ];
    try {
      const r = await sample([{ role: 'user', content: `${SYSTEM}\n\n=====\nKÜTÜPHANEDEN İLK BULUNANLAR:\n\n${ctx.text}\n\n=====\nSORU: ${question}` }],
        { tools, modelTier: 'complex', cache: false, onText: onText ? ({ text }) => onText(text) : undefined });
      return { answer: (r.text || '').trim() + (r.truncated ? '\n\n_(Cevap uzunluk sınırında kesildi.)_' : ''), sources: [], local: [...used.values()] };
    } catch (e) {
      if (e && e.code === 'not_granted') return offline('Yapay zekâ izni verilmedi.');
      if (e && e.code === 'rate_limited') fail('Yapay zekâ şu an yoğun; bir dakika sonra tekrar deneyin.');
      fail('Yapay zekâ hatası: ' + ((e && e.message) || e));
    }
  }

  // ---------- Rotalar ----------
  const R = [];
  const on = (method, pattern, fn, auth = true) => {
    const keys = [];
    R.push({ method, re: new RegExp('^' + pattern.replace(/:(\w+)/g, (_, k) => (keys.push(k), '([^/?]+)')) + '$'), keys, fn, auth });
  };
  const admin = (u) => { if (u.role !== 'admin') fail('Bu işlem için yönetici yetkisi gerekir.'); };
  const byId = (arr, id) => arr.find((x) => x.id === Number(id));
  const pubUser = (u) => ({ id: u.id, username: u.username, full_name: u.full_name, role: u.role, active: u.active, created_at: u.created_at });

  on('POST', '/api/login', async ({ body }) => {
    await sleep(150);
    const u = load().users.find((x) => x.username === String(body.username || '').trim());
    if (!u || !u.active || u.password !== body.password) { audit(String(body.username), 'giris-basarisiz'); save(); fail('Kullanıcı adı veya şifre yanlış.'); }
    audit(u.username, 'giris'); save();
    return { token: 'demo:' + u.username, user: pubUser(u) };
  }, false);
  on('GET', '/api/me', async ({ u }) => ({ user: pubUser(u), ai: (await Promise.race([samplePromise, sleep(4000).then(() => null)])) !== null }));
  on('POST', '/api/me/password', ({ u, body }) => {
    if (u.password !== body.current) fail('Mevcut şifre yanlış.');
    if (!body.next || String(body.next).length < 6) fail('Yeni şifre en az 6 karakter olmalı.');
    u.password = body.next; audit(u.username, 'sifre-degisti'); return { ok: true };
  });
  on('GET', '/api/stats', () => {
    const d = load();
    return { laws: d.laws.length, articles: d.articles.length, verified: d.laws.filter((l) => l.verified).length, notes: d.notes.length, questions: d.history.length,
      recent: [...d.laws].sort((a, b) => b.updated_at.localeCompare(a.updated_at)).slice(0, 5) };
  });
  on('GET', '/api/search', ({ u, q }) => {
    const text = str(q.get('q'));
    if (!text) return { rows: [], notes: [] };
    const lawId = q.get('law') ? Number(q.get('law')) : null;
    const { rows, partial } = searchArticles(text, { lawId });
    audit(u.username, 'arama', text);
    return { partial, rows: rows.map((r) => ({ id: r.id, law_id: r.law_id, law: lawLabel(r.law), madde_no: r.madde_no, heading: r.heading, snippet: r.snip, verified: !!r.law.verified })), notes: lawId ? [] : searchNotes(text) };
  });
  on('POST', '/api/ask', async ({ u, body, opts }) => {
    const question = str(body.question) || fail('Soru boş olamaz.');
    const r = await askAI(question, opts.onText);
    const id = nextId();
    load().history.unshift({ id, username: u.username, question, answer: r.answer, sources: { web: r.sources, local: r.local }, mode: r.offline ? 'yerel' : 'yapay zekâ', created_at: now() });
    audit(u.username, 'soru', question);
    return { ...r, id };
  });
  on('GET', '/api/history', ({ q }) => {
    const t = norm(q.get('q') || '');
    return load().history.filter((h) => !t || norm(h.question + ' ' + h.answer).includes(t)).slice(0, 100);
  });
  on('DELETE', '/api/history/:id', ({ u, p }) => { admin(u); db.history = db.history.filter((h) => h.id !== Number(p.id)); return { ok: true }; });

  on('GET', '/api/laws', () => load().laws.map((l) => ({ ...l, article_count: db.articles.filter((a) => a.law_id === l.id).length }))
    .sort((a, b) => a.category.localeCompare(b.category, 'tr') || (parseInt(a.no) || 0) - (parseInt(b.no) || 0)));
  on('GET', '/api/laws/:id', ({ p }) => {
    const law = byId(load().laws, p.id) || fail('Kanun bulunamadı.');
    return { ...law, articles: db.articles.filter((a) => a.law_id === law.id).sort((a, b) => a.ord - b.ord), notes: db.notes.filter((n) => n.law_id === law.id) };
  });
  const LF = ['type', 'no', 'title', 'short_name', 'category', 'accepted_date', 'rg_date', 'rg_no', 'source_url', 'summary'];
  const lawFields = (b) => Object.fromEntries(LF.map((f) => [f, str(b[f]) ?? (f === 'type' ? 'Kanun' : f === 'category' ? 'Diğer' : null)]));
  on('POST', '/api/laws', ({ u, body }) => {
    admin(u); if (!str(body.title)) fail('Kanun adı gerekli.');
    const law = { id: nextId(), ...lawFields(body), verified: body.verified ? 1 : 0, updated_at: now() };
    db.laws.push(law); audit(u.username, 'kanun-ekle', law.title); return { id: law.id };
  });
  on('PUT', '/api/laws/:id', ({ u, body, p }) => {
    admin(u); const law = byId(load().laws, p.id) || fail('Kanun bulunamadı.');
    Object.assign(law, lawFields(body), { verified: body.verified ? 1 : 0, updated_at: now() }); return { ok: true };
  });
  on('DELETE', '/api/laws/:id', ({ u, p }) => {
    admin(u); const id = Number(p.id);
    db.laws = db.laws.filter((l) => l.id !== id); db.articles = db.articles.filter((a) => a.law_id !== id); db.notes = db.notes.filter((n) => n.law_id !== id);
    audit(u.username, 'kanun-sil', id); return { ok: true };
  });
  on('POST', '/api/laws/:id/articles', ({ u, body, p }) => {
    admin(u); const law = byId(load().laws, p.id) || fail('Kanun bulunamadı.');
    if (!str(body.madde_no) || !str(body.body)) fail('Madde no ve metin gerekli.');
    const ord = Math.max(0, ...db.articles.filter((a) => a.law_id === law.id).map((a) => a.ord)) + 1;
    const a = { id: nextId(), law_id: law.id, ord, madde_no: str(body.madde_no), heading: str(body.heading), body: str(body.body), amendment_note: str(body.amendment_note) };
    db.articles.push(a); law.updated_at = now(); return { id: a.id };
  });
  on('PUT', '/api/articles/:id', ({ u, body, p }) => {
    admin(u); const a = byId(load().articles, p.id) || fail('Madde bulunamadı.');
    Object.assign(a, { madde_no: str(body.madde_no), heading: str(body.heading), body: str(body.body), amendment_note: str(body.amendment_note) }); return { ok: true };
  });
  on('DELETE', '/api/articles/:id', ({ u, p }) => { admin(u); db.articles = db.articles.filter((a) => a.id !== Number(p.id)); return { ok: true }; });
  on('POST', '/api/import', ({ u }) => { admin(u); fail('Test sürümünde internet erişimi yok. mevzuat.gov.tr\'den içe aktarma, programın sunucu sürümünde (npm run import) çalışır. Burada "Kanun ekle" ile elle madde girebilirsiniz.'); });

  on('GET', '/api/notes', () => load().notes.map((n) => { const l = byId(db.laws, n.law_id), a = byId(db.articles, n.article_id); return { ...n, no: l?.no, law_title: l?.title, madde_no: a?.madde_no }; }).sort((a, b) => b.id - a.id));
  on('POST', '/api/notes', ({ u, body }) => {
    if (!str(body.title) || !str(body.body)) fail('Not başlığı ve metni gerekli.');
    const articleId = body.article_id ? Number(body.article_id) : null;
    const lawId = body.law_id ? Number(body.law_id) : (byId(load().articles, articleId)?.law_id ?? null);
    const n = { id: nextId(), law_id: lawId, article_id: articleId, title: str(body.title), body: str(body.body), username: u.username, created_at: now() };
    db.notes.push(n); return { id: n.id };
  });
  on('DELETE', '/api/notes/:id', ({ u, p }) => {
    const n = byId(load().notes, p.id) || fail('Not bulunamadı.');
    if (n.username !== u.username && u.role !== 'admin') fail('Sadece kendi notunuzu silebilirsiniz.');
    db.notes = db.notes.filter((x) => x !== n); return { ok: true };
  });

  on('GET', '/api/rates', () => [...load().rates].sort((a, b) => b.year - a.year || a.subject.localeCompare(b.subject, 'tr')));
  const rateFields = (b) => ({ year: Number(b.year), subject: str(b.subject), key: str(b.key), value: b.value === '' || b.value == null ? null : Number(b.value),
    value_text: str(b.value_text), legal_basis: str(b.legal_basis), description: str(b.description), verified: b.verified ? 1 : 0 });
  on('POST', '/api/rates', ({ u, body }) => { admin(u); if (!body.year || !str(body.subject)) fail('Yıl ve konu gerekli.'); const r = { id: nextId(), ...rateFields(body) }; db.rates.push(r); return { id: r.id }; });
  on('PUT', '/api/rates/:id', ({ u, body, p }) => { admin(u); Object.assign(byId(load().rates, p.id) || fail('Bulunamadı.'), rateFields(body)); return { ok: true }; });
  on('DELETE', '/api/rates/:id', ({ u, p }) => { admin(u); db.rates = db.rates.filter((r) => r.id !== Number(p.id)); return { ok: true }; });
  on('POST', '/api/calc/emlak', ({ body }) => emlak(body));

  on('GET', '/api/users', ({ u }) => { admin(u); return load().users.map(pubUser); });
  on('POST', '/api/users', ({ u, body }) => {
    admin(u);
    if (!/^[a-zA-Z0-9._-]{3,30}$/.test(body.username || '')) fail('Kullanıcı adı 3-30 karakter; harf, rakam, . _ - olabilir.');
    if (!body.password || String(body.password).length < 6) fail('Şifre en az 6 karakter olmalı.');
    if (load().users.some((x) => x.username === body.username)) fail('Bu kullanıcı adı zaten var.');
    const n = { id: nextId(), username: body.username, full_name: str(body.full_name), password: body.password, role: body.role === 'admin' ? 'admin' : 'kullanici', active: 1, created_at: now() };
    db.users.push(n); audit(u.username, 'kullanici-ekle', n.username); return { id: n.id };
  });
  on('PUT', '/api/users/:id', ({ u, body, p }) => {
    admin(u); const t = byId(load().users, p.id) || fail('Kullanıcı bulunamadı.');
    if (t.id === u.id && (body.active === false || body.role === 'kullanici')) fail('Kendi yönetici hesabınızı pasif yapamaz veya yetkisini düşüremezsiniz.');
    if (body.password) { if (String(body.password).length < 6) fail('Şifre en az 6 karakter olmalı.'); t.password = body.password; }
    if (body.role) t.role = body.role === 'admin' ? 'admin' : 'kullanici';
    if (typeof body.active === 'boolean') t.active = body.active ? 1 : 0;
    audit(u.username, 'kullanici-guncelle', t.username); return { ok: true };
  });
  on('GET', '/api/audit', ({ u }) => { admin(u); return load().audit; });

  window.YT_API = async (path, opts = {}, state = {}) => {
    const url = new URL(path, 'http://x');
    const method = opts.method || (opts.body ? 'POST' : 'GET');
    const r = R.find((x) => x.method === method && x.re.test(url.pathname)) || fail('Bulunamadı.');
    const m = url.pathname.match(r.re);
    const p = Object.fromEntries(r.keys.map((k, i) => [k, decodeURIComponent(m[i + 1])]));
    let u = null;
    if (r.auth) {
      const name = String(state.token || '').replace(/^demo:/, '');
      u = load().users.find((x) => x.username === name && x.active);
      if (!u) { setTimeout(() => { try { localStorage.removeItem('yt_token'); } catch { /* */ } location.reload(); }, 50); fail('Oturum sona erdi.'); }
    }
    const out = await r.fn({ u, body: opts.body || {}, q: url.searchParams, p, opts });
    if (method !== 'GET' || url.pathname === '/api/search') save();
    return JSON.parse(JSON.stringify(out ?? {}));
  };
  window.YT_RESET = () => { db = fresh(); save(); };
})();

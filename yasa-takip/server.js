// Yusuf'un Yasa Takip Otomasyonu — sunucu
// Çalıştırma: npm start  (varsayılan adres http://localhost:3000)
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { getDb, searchArticles, searchNotes, indexArticle, reindexLaw, unindexLaw, audit, lawLabel } from './lib/db.js';
import { HttpError, hashPassword, verifyPassword, signToken, readToken } from './lib/auth.js';
import { ask, aiEnabled, MODEL } from './lib/ai.js';
import { importLaw } from './lib/mevzuat.js';
import { emlakVergisi } from './lib/calc.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC = path.join(here, 'public');
const PORT = Number(process.env.PORT || 3000);
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.json': 'application/json' };

const db = () => getDb();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---------- Yardımcılar ----------
async function readBody(req) {
  const chunks = [];
  let size = 0;
  for await (const c of req) {
    size += c.length;
    if (size > 2_000_000) throw new HttpError(413, 'İstek çok büyük.');
    chunks.push(c);
  }
  if (!chunks.length) return {};
  try { return JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch { throw new HttpError(400, 'Geçersiz JSON.'); }
}

function currentUser(req) {
  const t = readToken(req);
  const u = db().prepare('SELECT id, username, full_name, role, active FROM users WHERE username = ?').get(t.username);
  if (!u || !u.active) throw new HttpError(401, 'Kullanıcı pasif veya silinmiş.');
  return u;
}
const requireAdmin = (u) => { if (u.role !== 'admin') throw new HttpError(403, 'Bu işlem için yönetici yetkisi gerekir.'); };
const str = (v, max = 100000) => (v == null ? null : String(v).slice(0, max).trim() || null);

// ---------- Rotalar ----------
const routes = [];
const route = (method, pattern, handler, { auth = true } = {}) => {
  const keys = [];
  const re = new RegExp('^' + pattern.replace(/:(\w+)/g, (_, k) => (keys.push(k), '([^/]+)')) + '$');
  routes.push({ method, re, keys, handler, auth });
};

route('POST', '/api/login', async (req) => {
  const { username, password } = await readBody(req);
  if (!username || !password) throw new HttpError(400, 'Kullanıcı adı ve şifre gerekli.');
  const u = db().prepare('SELECT * FROM users WHERE username = ?').get(String(username).trim());
  if (!u || !u.active || !verifyPassword(password, u.password_hash)) {
    await sleep(600);
    audit(String(username), 'giris-basarisiz');
    throw new HttpError(401, 'Kullanıcı adı veya şifre yanlış.');
  }
  audit(u.username, 'giris');
  return { token: signToken(u), user: { username: u.username, full_name: u.full_name, role: u.role } };
}, { auth: false });

route('GET', '/api/me', async (req, u) => ({ user: u, ai: aiEnabled(), model: MODEL }));

route('POST', '/api/me/password', async (req, u) => {
  const { current, next } = await readBody(req);
  const row = db().prepare('SELECT password_hash FROM users WHERE id = ?').get(u.id);
  if (!verifyPassword(current || '', row.password_hash)) throw new HttpError(400, 'Mevcut şifre yanlış.');
  if (!next || String(next).length < 6) throw new HttpError(400, 'Yeni şifre en az 6 karakter olmalı.');
  db().prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(hashPassword(next), u.id);
  audit(u.username, 'sifre-degisti');
  return { ok: true };
});

route('GET', '/api/stats', async () => {
  const d = db();
  const one = (sql) => d.prepare(sql).get().n;
  return {
    laws: one('SELECT COUNT(*) n FROM laws'),
    articles: one('SELECT COUNT(*) n FROM articles'),
    verified: one('SELECT COUNT(*) n FROM laws WHERE verified = 1'),
    notes: one('SELECT COUNT(*) n FROM notes'),
    questions: one('SELECT COUNT(*) n FROM qa_history'),
    lastUpdate: d.prepare('SELECT MAX(updated_at) m FROM laws').get().m,
    recent: d.prepare('SELECT id, no, title, short_name, updated_at, verified FROM laws ORDER BY updated_at DESC LIMIT 5').all(),
  };
});

// ---- Arama ----
route('GET', '/api/search', async (req, u, q) => {
  const text = str(q.get('q'), 300);
  if (!text) return { rows: [], notes: [] };
  const lawId = q.get('law') ? Number(q.get('law')) : null;
  const { rows, partial } = searchArticles(text, { lawId, limit: 50 });
  audit(u.username, 'arama', text);
  return {
    partial,
    rows: rows.map((r) => ({ id: r.id, law_id: r.law_id, law: lawLabel(r), madde_no: r.madde_no, heading: r.heading, snippet: r.snip, verified: !!r.verified })),
    notes: lawId ? [] : searchNotes(text, 10),
  };
});

// ---- Yapay zekâ ----
route('POST', '/api/ask', async (req, u) => {
  const { question, mode } = await readBody(req);
  const qText = str(question, 4000);
  if (!qText) throw new HttpError(400, 'Soru boş olamaz.');
  const r = await ask(qText, { mode: mode === 'genis' ? 'genis' : 'resmi' });
  const info = db().prepare('INSERT INTO qa_history(username, question, answer, sources, mode) VALUES (?,?,?,?,?)')
    .run(u.username, qText, r.answer, JSON.stringify({ web: r.sources, local: r.local }), r.offline ? 'yerel' : (mode || 'resmi'));
  audit(u.username, 'soru', qText);
  return { ...r, id: Number(info.lastInsertRowid) };
});

route('GET', '/api/history', async (req, u, q) => {
  const text = str(q.get('q'), 200);
  const rows = text
    ? db().prepare(`SELECT * FROM qa_history WHERE question LIKE ? OR answer LIKE ? ORDER BY id DESC LIMIT 100`).all(`%${text}%`, `%${text}%`)
    : db().prepare('SELECT * FROM qa_history ORDER BY id DESC LIMIT 100').all();
  return rows.map((r) => ({ ...r, sources: JSON.parse(r.sources || '{}') }));
});
route('DELETE', '/api/history/:id', async (req, u, q, p) => {
  requireAdmin(u);
  db().prepare('DELETE FROM qa_history WHERE id = ?').run(Number(p.id));
  return { ok: true };
});

// ---- Kütüphane ----
route('GET', '/api/laws', async () => db().prepare(`
  SELECT l.*, (SELECT COUNT(*) FROM articles a WHERE a.law_id = l.id) AS article_count
  FROM laws l ORDER BY l.category, CAST(l.no AS INTEGER), l.title`).all());

route('GET', '/api/laws/:id', async (req, u, q, p) => {
  const law = db().prepare('SELECT * FROM laws WHERE id = ?').get(Number(p.id));
  if (!law) throw new HttpError(404, 'Kanun bulunamadı.');
  law.articles = db().prepare('SELECT * FROM articles WHERE law_id = ? ORDER BY ord, id').all(law.id);
  law.notes = db().prepare('SELECT * FROM notes WHERE law_id = ? ORDER BY id DESC').all(law.id);
  return law;
});

const LAW_FIELDS = ['type', 'no', 'title', 'short_name', 'category', 'accepted_date', 'rg_date', 'rg_no', 'source_url', 'summary'];
const lawValues = (b) => LAW_FIELDS.map((f) => str(b[f]) ?? (f === 'type' ? 'Kanun' : f === 'category' ? 'Diğer' : null));
route('POST', '/api/laws', async (req, u) => {
  requireAdmin(u);
  const b = await readBody(req);
  if (!str(b.title)) throw new HttpError(400, 'Kanun adı gerekli.');
  const r = db().prepare(`INSERT INTO laws(${LAW_FIELDS.join(',')}, verified) VALUES (${LAW_FIELDS.map(() => '?').join(',')}, ?)`)
    .run(...lawValues(b), b.verified ? 1 : 0);
  audit(u.username, 'kanun-ekle', b.title);
  return { id: Number(r.lastInsertRowid) };
});
route('PUT', '/api/laws/:id', async (req, u, q, p) => {
  requireAdmin(u);
  const b = await readBody(req);
  if (!str(b.title)) throw new HttpError(400, 'Kanun adı gerekli.');
  db().prepare(`UPDATE laws SET ${LAW_FIELDS.map((f) => f + '=?').join(',')}, verified=?, updated_at=datetime('now','localtime') WHERE id=?`)
    .run(...lawValues(b), b.verified ? 1 : 0, Number(p.id));
  reindexLaw(db(), Number(p.id));
  audit(u.username, 'kanun-guncelle', p.id);
  return { ok: true };
});
route('DELETE', '/api/laws/:id', async (req, u, q, p) => {
  requireAdmin(u);
  unindexLaw(db(), Number(p.id));
  db().prepare('DELETE FROM laws WHERE id = ?').run(Number(p.id));
  audit(u.username, 'kanun-sil', p.id);
  return { ok: true };
});

route('POST', '/api/laws/:id/articles', async (req, u, q, p) => {
  requireAdmin(u);
  const b = await readBody(req);
  if (!str(b.madde_no) || !str(b.body)) throw new HttpError(400, 'Madde no ve metin gerekli.');
  const ord = b.ord ?? (db().prepare('SELECT COALESCE(MAX(ord),0)+1 n FROM articles WHERE law_id=?').get(Number(p.id)).n);
  const r = db().prepare('INSERT INTO articles(law_id, ord, madde_no, heading, body, amendment_note) VALUES (?,?,?,?,?,?)')
    .run(Number(p.id), Number(ord), str(b.madde_no), str(b.heading), str(b.body), str(b.amendment_note));
  indexArticle(db(), Number(r.lastInsertRowid));
  db().prepare("UPDATE laws SET updated_at=datetime('now','localtime') WHERE id=?").run(Number(p.id));
  return { id: Number(r.lastInsertRowid) };
});
route('PUT', '/api/articles/:id', async (req, u, q, p) => {
  requireAdmin(u);
  const b = await readBody(req);
  db().prepare('UPDATE articles SET madde_no=?, heading=?, body=?, amendment_note=? WHERE id=?')
    .run(str(b.madde_no), str(b.heading), str(b.body), str(b.amendment_note), Number(p.id));
  indexArticle(db(), Number(p.id));
  return { ok: true };
});
route('DELETE', '/api/articles/:id', async (req, u, q, p) => {
  requireAdmin(u);
  db().prepare('DELETE FROM articles_fts WHERE rowid = ?').run(Number(p.id));
  db().prepare('DELETE FROM articles WHERE id = ?').run(Number(p.id));
  return { ok: true };
});

route('POST', '/api/import', async (req, u) => {
  requireAdmin(u);
  const b = await readBody(req);
  if (!/^\d+$/.test(String(b.no || ''))) throw new HttpError(400, 'Kanun numarası gerekli (ör. 6360).');
  try {
    const r = await importLaw({ no: String(b.no), tur: Number(b.tur || 1), tertip: Number(b.tertip || 5), title: str(b.title), category: str(b.category) });
    audit(u.username, 'ice-aktar', b.no);
    return r;
  } catch (e) {
    throw new HttpError(502, e.message);
  }
});

// ---- Notlar ----
route('GET', '/api/notes', async () => db().prepare(`
  SELECT n.*, l.no, l.title AS law_title, a.madde_no FROM notes n
  LEFT JOIN laws l ON l.id = n.law_id LEFT JOIN articles a ON a.id = n.article_id ORDER BY n.id DESC LIMIT 200`).all());
route('POST', '/api/notes', async (req, u) => {
  const b = await readBody(req);
  if (!str(b.title) || !str(b.body)) throw new HttpError(400, 'Not başlığı ve metni gerekli.');
  let lawId = b.law_id ? Number(b.law_id) : null;
  const articleId = b.article_id ? Number(b.article_id) : null;
  if (articleId && !lawId) lawId = db().prepare('SELECT law_id FROM articles WHERE id=?').get(articleId)?.law_id ?? null;
  const r = db().prepare('INSERT INTO notes(law_id, article_id, title, body, username) VALUES (?,?,?,?,?)')
    .run(lawId, articleId, str(b.title, 300), str(b.body), u.username);
  return { id: Number(r.lastInsertRowid) };
});
route('DELETE', '/api/notes/:id', async (req, u, q, p) => {
  const n = db().prepare('SELECT username FROM notes WHERE id=?').get(Number(p.id));
  if (!n) throw new HttpError(404, 'Not bulunamadı.');
  if (n.username !== u.username && u.role !== 'admin') throw new HttpError(403, 'Sadece kendi notunuzu silebilirsiniz.');
  db().prepare('DELETE FROM notes WHERE id=?').run(Number(p.id));
  return { ok: true };
});

// ---- Oranlar & hesaplama ----
route('GET', '/api/rates', async () => db().prepare('SELECT * FROM rates ORDER BY year DESC, subject, id').all());
const RATE_FIELDS = ['year', 'subject', 'key', 'value', 'value_text', 'legal_basis', 'description'];
route('POST', '/api/rates', async (req, u) => {
  requireAdmin(u);
  const b = await readBody(req);
  if (!b.year || !str(b.subject)) throw new HttpError(400, 'Yıl ve konu gerekli.');
  const r = db().prepare(`INSERT INTO rates(${RATE_FIELDS.join(',')}, verified) VALUES (?,?,?,?,?,?,?,?)`)
    .run(Number(b.year), str(b.subject), str(b.key), b.value === '' || b.value == null ? null : Number(b.value), str(b.value_text), str(b.legal_basis), str(b.description), b.verified ? 1 : 0);
  return { id: Number(r.lastInsertRowid) };
});
route('PUT', '/api/rates/:id', async (req, u, q, p) => {
  requireAdmin(u);
  const b = await readBody(req);
  db().prepare(`UPDATE rates SET ${RATE_FIELDS.map((f) => f + '=?').join(',')}, verified=? WHERE id=?`)
    .run(Number(b.year), str(b.subject), str(b.key), b.value === '' || b.value == null ? null : Number(b.value), str(b.value_text), str(b.legal_basis), str(b.description), b.verified ? 1 : 0, Number(p.id));
  return { ok: true };
});
route('DELETE', '/api/rates/:id', async (req, u, q, p) => {
  requireAdmin(u);
  db().prepare('DELETE FROM rates WHERE id=?').run(Number(p.id));
  return { ok: true };
});
route('POST', '/api/calc/emlak', async (req) => emlakVergisi(await readBody(req)));

// ---- Kullanıcılar ----
route('GET', '/api/users', async (req, u) => {
  requireAdmin(u);
  return db().prepare('SELECT id, username, full_name, role, active, created_at FROM users ORDER BY id').all();
});
route('POST', '/api/users', async (req, u) => {
  requireAdmin(u);
  const b = await readBody(req);
  if (!/^[a-zA-Z0-9._-]{3,30}$/.test(b.username || '')) throw new HttpError(400, 'Kullanıcı adı 3-30 karakter; harf, rakam, . _ - olabilir.');
  if (!b.password || String(b.password).length < 6) throw new HttpError(400, 'Şifre en az 6 karakter olmalı.');
  try {
    const r = db().prepare('INSERT INTO users(username, full_name, password_hash, role) VALUES (?,?,?,?)')
      .run(b.username, str(b.full_name), hashPassword(b.password), b.role === 'admin' ? 'admin' : 'kullanici');
    audit(u.username, 'kullanici-ekle', b.username);
    return { id: Number(r.lastInsertRowid) };
  } catch (e) {
    if (/UNIQUE/.test(e.message)) throw new HttpError(400, 'Bu kullanıcı adı zaten var.');
    throw e;
  }
});
route('PUT', '/api/users/:id', async (req, u, q, p) => {
  requireAdmin(u);
  const b = await readBody(req);
  const id = Number(p.id);
  if (id === u.id && (b.active === false || b.role === 'kullanici')) throw new HttpError(400, 'Kendi yönetici hesabınızı pasif yapamaz veya yetkisini düşüremezsiniz.');
  if (b.password) {
    if (String(b.password).length < 6) throw new HttpError(400, 'Şifre en az 6 karakter olmalı.');
    db().prepare('UPDATE users SET password_hash=? WHERE id=?').run(hashPassword(b.password), id);
  }
  if (b.role) db().prepare('UPDATE users SET role=? WHERE id=?').run(b.role === 'admin' ? 'admin' : 'kullanici', id);
  if (typeof b.active === 'boolean') db().prepare('UPDATE users SET active=? WHERE id=?').run(b.active ? 1 : 0, id);
  if (b.full_name !== undefined) db().prepare('UPDATE users SET full_name=? WHERE id=?').run(str(b.full_name), id);
  audit(u.username, 'kullanici-guncelle', id);
  return { ok: true };
});

route('GET', '/api/audit', async (req, u) => {
  requireAdmin(u);
  return db().prepare('SELECT * FROM audit ORDER BY id DESC LIMIT 300').all();
});

// ---------- HTTP sunucusu ----------
function serveStatic(req, res, pathname) {
  let file = path.normalize(path.join(PUBLIC, pathname === '/' ? 'index.html' : pathname));
  if (!file.startsWith(PUBLIC)) { res.writeHead(403).end(); return; }
  if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) file = path.join(PUBLIC, 'index.html');
  res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
  fs.createReadStream(file).pipe(res);
}

export function createServer() {
  getDb();
  return http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://x');
    if (!url.pathname.startsWith('/api/')) return serveStatic(req, res, decodeURIComponent(url.pathname));
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store');
    try {
      const r = routes.find((x) => x.method === req.method && x.re.test(url.pathname));
      if (!r) throw new HttpError(404, 'Bulunamadı.');
      const m = url.pathname.match(r.re);
      const params = Object.fromEntries(r.keys.map((k, i) => [k, decodeURIComponent(m[i + 1])]));
      const user = r.auth ? currentUser(req) : null;
      const out = await r.handler(req, user, url.searchParams, params);
      res.writeHead(200).end(JSON.stringify(out ?? {}));
    } catch (e) {
      const status = e.status || 500;
      if (status === 500) console.error(e);
      res.writeHead(status).end(JSON.stringify({ error: status === 500 ? 'Sunucu hatası: ' + e.message : e.message }));
    }
  });
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const d = getDb();
  if (!d.prepare('SELECT COUNT(*) n FROM users').get().n) {
    console.log('Veritabanı boş, örnek veriler yükleniyor…');
    const { seed } = await import('./scripts/seed.js');
    seed();
  }
  createServer().listen(PORT, () => {
    console.log(`\n⚖  Yusuf'un Yasa Takip Otomasyonu çalışıyor: http://localhost:${PORT}`);
    console.log(`   Yapay zekâ: ${aiEnabled() ? 'AÇIK (' + MODEL + ')' : 'KAPALI — ANTHROPIC_API_KEY tanımlayın'}\n`);
  });
}

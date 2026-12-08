// Veritabanı: tek dosya SQLite + FTS5 tam metin arama.
import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
export const DB_PATH = process.env.YASA_DB || path.join(here, '..', 'data', 'yasa.db');

// Türkçe karakter duyarsız arama için metni normalleştirir:
// "MUAFİYETİ" -> "muafiyeti", "köy" -> "koy", "ılık" -> "ilik"
export function norm(s) {
  return String(s || '')
    .toLocaleLowerCase('tr-TR')
    .replace(/ı/g, 'i')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

let db;
export function getDb() {
  if (db) return db;
  if (DB_PATH !== ':memory:') fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });
  db = new DatabaseSync(DB_PATH);
  db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');
  migrate(db);
  return db;
}

function migrate(d) {
  d.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY,
      username TEXT UNIQUE NOT NULL,
      full_name TEXT,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'kullanici' CHECK (role IN ('admin','kullanici')),
      active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now','localtime'))
    );

    CREATE TABLE IF NOT EXISTS laws (
      id INTEGER PRIMARY KEY,
      type TEXT NOT NULL DEFAULT 'Kanun',
      no TEXT,
      title TEXT NOT NULL,
      short_name TEXT,
      category TEXT NOT NULL DEFAULT 'Diğer',
      accepted_date TEXT,
      rg_date TEXT,
      rg_no TEXT,
      source_url TEXT,
      summary TEXT,
      verified INTEGER NOT NULL DEFAULT 0,
      content_hash TEXT,
      last_checked TEXT,
      updated_at TEXT NOT NULL DEFAULT (datetime('now','localtime'))
    );

    CREATE TABLE IF NOT EXISTS articles (
      id INTEGER PRIMARY KEY,
      law_id INTEGER NOT NULL REFERENCES laws(id) ON DELETE CASCADE,
      ord INTEGER NOT NULL DEFAULT 0,
      madde_no TEXT NOT NULL,
      heading TEXT,
      body TEXT NOT NULL,
      amendment_note TEXT
    );
    CREATE INDEX IF NOT EXISTS ix_articles_law ON articles(law_id, ord);

    CREATE VIRTUAL TABLE IF NOT EXISTS articles_fts USING fts5(
      law, madde, heading, body,
      tokenize = 'unicode61'
    );

    CREATE TABLE IF NOT EXISTS notes (
      id INTEGER PRIMARY KEY,
      law_id INTEGER REFERENCES laws(id) ON DELETE CASCADE,
      article_id INTEGER REFERENCES articles(id) ON DELETE CASCADE,
      title TEXT NOT NULL,
      body TEXT NOT NULL,
      username TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now','localtime'))
    );

    CREATE TABLE IF NOT EXISTS rates (
      id INTEGER PRIMARY KEY,
      year INTEGER NOT NULL,
      subject TEXT NOT NULL,
      key TEXT,
      value REAL,
      value_text TEXT,
      legal_basis TEXT,
      description TEXT,
      verified INTEGER NOT NULL DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS qa_history (
      id INTEGER PRIMARY KEY,
      username TEXT,
      question TEXT NOT NULL,
      answer TEXT NOT NULL,
      sources TEXT,
      mode TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now','localtime'))
    );

    CREATE TABLE IF NOT EXISTS audit (
      id INTEGER PRIMARY KEY,
      username TEXT,
      action TEXT NOT NULL,
      detail TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now','localtime'))
    );
  `);
}

// ---------- Arama dizini ----------
export function lawLabel(law) {
  return [law.no ? `${law.no} sayılı` : '', law.short_name || law.title].filter(Boolean).join(' ');
}

export function indexArticle(d, articleId) {
  const a = d.prepare(
    `SELECT a.*, l.no, l.title, l.short_name FROM articles a JOIN laws l ON l.id = a.law_id WHERE a.id = ?`
  ).get(articleId);
  d.prepare('DELETE FROM articles_fts WHERE rowid = ?').run(articleId);
  if (!a) return;
  d.prepare('INSERT INTO articles_fts(rowid, law, madde, heading, body) VALUES (?,?,?,?,?)').run(
    articleId,
    norm(`${a.no || ''} ${a.title} ${a.short_name || ''}`),
    norm(`madde ${a.madde_no}`),
    norm(a.heading),
    norm(`${a.body} ${a.amendment_note || ''}`)
  );
}

export function unindexLaw(d, lawId) {
  d.prepare('DELETE FROM articles_fts WHERE rowid IN (SELECT id FROM articles WHERE law_id = ?)').run(lawId);
}

export function reindexLaw(d, lawId) {
  for (const { id } of d.prepare('SELECT id FROM articles WHERE law_id = ?').all(lawId)) indexArticle(d, id);
}

// Kullanıcı sorgusunu FTS5 ifadesine çevirir. Kısa kelimeler (ve, ile, mi...) atılır,
// her kelimeye önek araması (*) uygulanır: "muaf" -> muafiyet, muafiyeti ...
const STOP = new Set('ve veya ile mi mu mı mü bu su şu bir icin için de da ki ne nedir nasil nasıl hangi var yok mi olan olarak gibi'.split(' ').map(norm));
export function toFtsQuery(q, { any = false } = {}) {
  const terms = norm(q).split(' ').filter((t) => t.length > 1 && !STOP.has(t));
  if (!terms.length) return null;
  return terms.map((t) => `"${t}"*`).join(any ? ' OR ' : ' ');
}

export function searchArticles(q, { limit = 30, lawId = null } = {}) {
  const d = getDb();
  const run = (any) => {
    const fq = toFtsQuery(q, { any });
    if (!fq) return [];
    return d.prepare(`
      SELECT a.id, a.law_id, a.madde_no, a.heading, a.body, l.no, l.title, l.short_name, l.verified,
             snippet(articles_fts, 3, '[[', ']]', ' … ', 24) AS snip,
             bm25(articles_fts, 4.0, 3.0, 3.0, 1.0) AS score
      FROM articles_fts
      JOIN articles a ON a.id = articles_fts.rowid
      JOIN laws l ON l.id = a.law_id
      WHERE articles_fts MATCH ? ${lawId ? 'AND a.law_id = ?' : ''}
      ORDER BY score LIMIT ?`).all(...[fq, ...(lawId ? [lawId] : []), limit]);
  };
  let rows = run(false);
  let partial = false;
  if (!rows.length) { rows = run(true); partial = rows.length > 0; }
  return { rows, partial };
}

export function searchNotes(q, limit = 10) {
  const terms = norm(q).split(' ').filter((t) => t.length > 2 && !STOP.has(t));
  if (!terms.length) return [];
  const all = getDb().prepare(`
    SELECT n.*, l.no, l.title AS law_title, a.madde_no FROM notes n
    LEFT JOIN laws l ON l.id = n.law_id LEFT JOIN articles a ON a.id = n.article_id
    ORDER BY n.id DESC LIMIT 500`).all();
  return all
    .map((n) => ({ n, hit: terms.filter((t) => norm(`${n.title} ${n.body}`).includes(t)).length }))
    .filter((x) => x.hit > 0)
    .sort((a, b) => b.hit - a.hit)
    .slice(0, limit)
    .map((x) => x.n);
}

export function audit(username, action, detail = '') {
  getDb().prepare('INSERT INTO audit(username, action, detail) VALUES (?,?,?)').run(username, action, String(detail).slice(0, 500));
}

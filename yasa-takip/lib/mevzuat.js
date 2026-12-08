// mevzuat.gov.tr'den kanun metnini çekip madde madde ayırır.
// Not: Sitenin yapısı değişirse PARSE kısmı güncellenmelidir.
import crypto from 'node:crypto';
import { getDb, reindexLaw, unindexLaw } from './db.js';

export const MEVZUAT_URLS = (no, tur = 1, tertip = 5) => [
  `https://www.mevzuat.gov.tr/anasayfa/MevzuatFihristDetayIframe?MevzuatTur=${tur}&MevzuatNo=${no}&MevzuatTertip=${tertip}`,
  `https://www.mevzuat.gov.tr/mevzuatmetin/${tur}.${tertip}.${no}.htm`,
];

export function htmlToText(html) {
  return String(html)
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<style[\s\S]*?<\/style>/gi, '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|tr|h\d|li)>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"').replace(/&#39;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(+n))
    .split('\n').map((l) => l.replace(/\s+/g, ' ').trim()).filter(Boolean).join('\n');
}

// "MADDE 8 –", "Madde 8-", "GEÇİCİ MADDE 2 –", "EK MADDE 1 –", "Mükerrer Madde 44 –"
const MADDE_RE = /^((?:GEÇİCİ|Geçici|EK|Ek|MÜKERRER|Mükerrer)\s+)?MADDE\s+(\d+[\/A-Za-z]*)\s*[–—-]?\s*(.*)$/i;

export function parseArticles(text) {
  const lines = text.split('\n');
  const out = [];
  let cur = null;
  for (let i = 0; i < lines.length; i++) {
    const m = lines[i].match(MADDE_RE);
    if (m) {
      if (cur) out.push(cur);
      const prefix = (m[1] || '').trim().toLocaleLowerCase('tr-TR');
      const no = (prefix ? prefix[0].toLocaleUpperCase('tr-TR') + prefix.slice(1) + ' ' : '') + m[2];
      // Başlık genelde maddeden bir önceki satırdır (kısa ve noktasız).
      const prev = lines[i - 1] || '';
      const heading = prev.length < 120 && !/[.;:]$/.test(prev) && !MADDE_RE.test(prev) ? prev : '';
      if (heading && out.length && out[out.length - 1].body.endsWith(heading)) {
        out[out.length - 1].body = out[out.length - 1].body.slice(0, -heading.length).trim();
      }
      cur = { madde_no: no, heading, body: m[3] || '' };
    } else if (cur) {
      cur.body += (cur.body ? '\n' : '') + lines[i];
    }
  }
  if (cur) out.push(cur);
  return out.map((a, i) => ({ ...a, ord: i + 1, body: a.body.trim() })).filter((a) => a.body);
}

export async function fetchLawText(no, tur = 1, tertip = 5) {
  let lastErr;
  for (const url of MEVZUAT_URLS(no, tur, tertip)) {
    try {
      const res = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0 (YasaTakip)' } });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const text = htmlToText(await res.text());
      if (MADDE_RE.test(text.split('\n').find((l) => MADDE_RE.test(l)) || '')) return { url, text };
      throw new Error('Metinde madde bulunamadı');
    } catch (e) { lastErr = e; }
  }
  throw new Error(`mevzuat.gov.tr'den alınamadı (${no}): ${lastErr && lastErr.message}`);
}

// Kanunu içe aktarır; aynı numaralı kanun varsa maddelerini yeniler. Değişiklik olup olmadığını döner.
export async function importLaw({ no, tur = 1, tertip = 5, title, category }) {
  const { url, text } = await fetchLawText(no, tur, tertip);
  const articles = parseArticles(text);
  if (!articles.length) throw new Error('Madde ayrıştırılamadı');
  const hash = crypto.createHash('sha256').update(text).digest('hex');
  const d = getDb();
  let law = d.prepare('SELECT * FROM laws WHERE no = ? AND type = ?').get(String(no), tur === 1 ? 'Kanun' : 'Diğer');
  const changed = !law || law.content_hash !== hash;
  d.exec('BEGIN');
  try {
    if (!law) {
      const guessTitle = title || text.split('\n').find((l) => l.length > 15 && /KANUN/i.test(l)) || `${no} sayılı Kanun`;
      const r = d.prepare(`INSERT INTO laws(type, no, title, category, source_url, verified, content_hash, last_checked)
        VALUES (?,?,?,?,?,1,?,datetime('now','localtime'))`).run(tur === 1 ? 'Kanun' : 'Diğer', String(no), guessTitle, category || 'Diğer', url, hash);
      law = { id: Number(r.lastInsertRowid) };
    } else {
      d.prepare(`UPDATE laws SET source_url=?, verified=1, content_hash=?, last_checked=datetime('now','localtime')
        ${changed ? ", updated_at=datetime('now','localtime')" : ''} WHERE id=?`).run(url, hash, law.id);
    }
    if (changed) {
      unindexLaw(d, law.id);
      d.prepare('DELETE FROM articles WHERE law_id = ?').run(law.id);
      const ins = d.prepare('INSERT INTO articles(law_id, ord, madde_no, heading, body) VALUES (?,?,?,?,?)');
      for (const a of articles) ins.run(law.id, a.ord, a.madde_no, a.heading || null, a.body);
      reindexLaw(d, law.id);
    }
    d.exec('COMMIT');
  } catch (e) { d.exec('ROLLBACK'); throw e; }
  return { lawId: law.id, articles: articles.length, changed, url };
}

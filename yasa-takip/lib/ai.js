// "Yapay Zekâya Sor": yerel kütüphaneden ilgili maddeleri bulur, Claude'a verir,
// gerekirse resmî kaynaklarda web araması yaptırır ve şablonlu, kaynaklı cevap üretir.
import Anthropic from '@anthropic-ai/sdk';
import { searchArticles, searchNotes, lawLabel } from './db.js';

export const MODEL = process.env.YASA_MODEL || 'claude-opus-5-5';

export const OFFICIAL_DOMAINS = [
  'mevzuat.gov.tr', 'resmigazete.gov.tr', 'gib.gov.tr', 'hmb.gov.tr', 'icisleri.gov.tr',
  'tbmm.gov.tr', 'danistay.gov.tr', 'sayistay.gov.tr', 'csb.gov.tr', 'tkgm.gov.tr', 'uyap.gov.tr',
];

const SYSTEM = `Sen "Yusuf'un Yasa Takip Otomasyonu" programının mevzuat uzmanısın. Türkiye'de belediye gelirleri,
mahalli idareler, emlak vergisi, harçlar, vergi usulü, imar ve ilgili mevzuat konusunda belediye personeline
cevap hazırlayan kullanıcıya yardım ediyorsun. Kullanıcı bu cevabı telefonda arayan belediye çalışanına aktaracak.

Kurallar:
- Türkçe, sade ve kesin yaz. Önce kendisine verilen YEREL KÜTÜPHANE maddelerine dayan; yetmezse ya da güncelliği
  şüpheliyse web araması yap. Yerel maddelerden "⚠ doğrulanmamış" olanları resmî metinle teyit etmeden kesin bilgi gibi sunma.
- Her hüküm için kanun adı + sayısı + madde/fıkra ver. Kaynağa dayanmayan çıkarımlarını "Yorum:" diye başlat.
- Tarih ve süreler (başlangıç, bitiş, uzatmalar, yürürlük) çok önemli: bulduysan tarihleriyle yaz, bulamadıysan
  "tespit edilemedi" de, asla tahmin etme. Sonradan yapılan değişiklikleri (değiştiren kanun no ve tarih) belirt.
- Hesaplama varsa formülü ve rakamlı bir örneği adım adım göster.
- Emin olmadığın yerde açıkça söyle; uydurma madde numarası, tarih veya oran yazma.

Cevabı tam olarak şu başlıklarla, Markdown olarak ver (boş kalan başlığa "—" yaz):
## Kısa cevap
## Yasal dayanak
## Şartlar
## Başlangıç – bitiş tarihi / süre
## Hesaplama / uygulama örneği
## Değişiklik geçmişi ve dikkat edilecekler
## Kaynaklar
Son satıra şunu ekle: "_Bu cevap bilgilendirme amaçlıdır; resmî görüş yerine geçmez._"`;

export function aiEnabled() {
  return Boolean(process.env.ANTHROPIC_API_KEY || process.env.ANTHROPIC_AUTH_TOKEN);
}

export function buildContext(question) {
  const { rows } = searchArticles(question, { limit: 8 });
  const notes = searchNotes(question, 5);
  const parts = rows.map((r, i) =>
    `[Y${i + 1}] ${lawLabel(r)} — Madde ${r.madde_no}${r.heading ? ' (' + r.heading + ')' : ''} ${r.verified ? '✔ resmî metin' : '⚠ doğrulanmamış'}\n${r.body}`);
  for (const n of notes) {
    parts.push(`[NOT] Kurum içi not: ${n.title}${n.law_title ? ' — ' + n.law_title + (n.madde_no ? ' md. ' + n.madde_no : '') : ''}\n${n.body}`);
  }
  return {
    text: parts.length ? parts.join('\n\n---\n\n') : '(Yerel kütüphanede ilgili madde bulunamadı.)',
    local: rows.map((r) => ({ id: r.id, law_id: r.law_id, label: `${lawLabel(r)} md. ${r.madde_no}`, verified: !!r.verified })),
    notes: notes.map((n) => ({ id: n.id, title: n.title })),
  };
}

// API anahtarı yokken: yerel sonuçlardan basit bir derleme döner.
function offlineAnswer(question, ctx) {
  const lines = ['## Kısa cevap',
    'Yapay zekâ bağlantısı kapalı (sunucuda ANTHROPIC_API_KEY tanımlı değil). Aşağıda yerel kütüphanede sorunuzla ilgili bulunan maddeler listelendi; yorumu bu maddelere göre yapabilirsiniz.',
    '', '## Yerel kütüphanede bulunanlar'];
  if (!ctx.local.length) lines.push('—  İlgili madde bulunamadı. Farklı kelimelerle aramayı deneyin.');
  for (const l of ctx.local) lines.push(`- ${l.label} ${l.verified ? '✔' : '⚠ doğrulanmamış'}`);
  if (ctx.notes.length) { lines.push('', '## Kurum içi notlar'); for (const n of ctx.notes) lines.push(`- ${n.title}`); }
  lines.push('', '_Bu cevap bilgilendirme amaçlıdır; resmî görüş yerine geçmez._');
  return { answer: lines.join('\n'), sources: [], offline: true };
}

let client;
export async function ask(question, { mode = 'resmi', history = [] } = {}) {
  const ctx = buildContext(question);
  if (!aiEnabled()) return { ...offlineAnswer(question, ctx), local: ctx.local };

  client ||= new Anthropic();
  const webSearch = { type: 'web_search_20260318', name: 'web_search', max_uses: 6, user_location: { type: 'approximate', country: 'TR' } };
  if (mode === 'resmi') webSearch.allowed_domains = OFFICIAL_DOMAINS;

  const messages = [
    ...history.slice(-6),
    { role: 'user', content: `YEREL KÜTÜPHANE:\n\n${ctx.text}\n\n=====\n\nSORU: ${question}` },
  ];

  let response;
  for (let i = 0; i < 5; i++) {
    response = await client.beta.messages.create({
      model: MODEL,
      max_tokens: 16000,
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      output_config: { effort: 'high' },
      system: [{ type: 'text', text: SYSTEM, cache_control: { type: 'ephemeral' } }],
      tools: [webSearch],
      messages,
    });
    if (response.stop_reason !== 'pause_turn') break;
    messages.push({ role: 'assistant', content: response.content });
  }

  if (response.stop_reason === 'refusal') {
    return { answer: 'Bu soru yapay zekâ tarafından yanıtlanamadı. Soruyu farklı ifade edip tekrar deneyin.', sources: [], local: ctx.local };
  }

  const sources = new Map();
  let answer = '';
  for (const block of response.content) {
    if (block.type === 'text') {
      answer += block.text;
      for (const c of block.citations || []) if (c.url) sources.set(c.url, c.title || c.url);
    } else if (block.type === 'web_search_tool_result' && Array.isArray(block.content)) {
      for (const r of block.content) if (r.url && !sources.has(r.url)) sources.set(r.url, r.title || r.url);
    }
  }
  if (response.stop_reason === 'max_tokens') answer += '\n\n_(Cevap uzunluk sınırında kesildi.)_';
  return {
    answer: answer.trim(),
    sources: [...sources].map(([url, title]) => ({ url, title })),
    local: ctx.local,
    model: response.model,
  };
}

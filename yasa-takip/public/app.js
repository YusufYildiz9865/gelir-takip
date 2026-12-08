// Yusuf'un Yasa Takip Otomasyonu — arayüz
'use strict';

const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const store = {
  get(k) { try { return localStorage.getItem(k); } catch { return null; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch { /* izin yok */ } },
  del(k) { try { localStorage.removeItem(k); } catch { /* izin yok */ } },
};
const state = { token: store.get('yt_token'), user: JSON.parse(store.get('yt_user') || 'null'), ai: false, laws: [] };

// ---------- API ----------
// Test (tarayıcı) sürümünde window.YT_API sunucu yerine geçer.
const api = (path, opts) => (window.YT_API ? window.YT_API(path, opts, state) : httpApi(path, opts));
async function httpApi(path, opts = {}) {
  const res = await fetch(path, {
    method: opts.method || (opts.body ? 'POST' : 'GET'),
    headers: { 'Content-Type': 'application/json', ...(state.token ? { Authorization: 'Bearer ' + state.token } : {}) },
    body: opts.body ? JSON.stringify(opts.body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (res.status === 401 && path !== '/api/login') { logout(); throw new Error(data.error || 'Oturum sona erdi.'); }
  if (!res.ok) throw new Error(data.error || 'Hata: ' + res.status);
  return data;
}

function toast(msg, isErr = false) {
  const t = $('#toast');
  t.textContent = msg;
  t.className = 'toast' + (isErr ? ' error' : '');
  clearTimeout(toast._t);
  toast._t = setTimeout(() => t.classList.add('hidden'), 3200);
}
const fail = (e) => toast(e.message || String(e), true);

// Basit ve güvenli Markdown -> HTML (başlık, kalın, italik, liste, link)
function md(src) {
  const inline = (s) => esc(s)
    .replace(/\*\*(.+?)\*\*/g, '<b>$1</b>')
    .replace(/(^|[^*])\*(?!\s)(.+?)\*/g, '$1<i>$2</i>')
    .replace(/(^|\s)_(.+?)_(?=\s|$|[.,;:])/g, '$1<i>$2</i>')
    .replace(/\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g, '<a href="$2" target="_blank" rel="noopener">$1</a>')
    .replace(/(^|[\s(])(https?:\/\/[^\s<)]+)/g, '$1<a href="$2" target="_blank" rel="noopener">$2</a>');
  const out = [];
  let list = null;
  const close = () => { if (list) { out.push(`</${list}>`); list = null; } };
  for (const raw of String(src || '').split('\n')) {
    const line = raw.trimEnd();
    let m;
    if ((m = line.match(/^#{1,4}\s+(.*)/))) { close(); out.push(`<h2>${inline(m[1])}</h2>`); }
    else if ((m = line.match(/^\s*[-*•]\s+(.*)/))) { if (list !== 'ul') { close(); out.push('<ul>'); list = 'ul'; } out.push(`<li>${inline(m[1])}</li>`); }
    else if ((m = line.match(/^\s*\d+[.)]\s+(.*)/))) { if (list !== 'ol') { close(); out.push('<ol>'); list = 'ol'; } out.push(`<li>${inline(m[1])}</li>`); }
    else if (!line.trim()) { close(); }
    else { close(); out.push(`<p>${inline(line)}</p>`); }
  }
  close();
  return out.join('');
}
const hl = (snip) => esc(snip).replace(/\[\[/g, '<mark>').replace(/\]\]/g, '</mark>');
const lawName = (l) => `${l.no ? l.no + ' sayılı ' : ''}${l.short_name || l.title}`;
const vBadge = (v) => v ? '<span class="badge ok">✔ resmî metin</span>' : '<span class="badge warn">⚠ doğrulanmadı</span>';

// ---------- Oturum ----------
function logout() {
  state.token = null; state.user = null;
  store.del('yt_token'); store.del('yt_user');
  $('#app').classList.add('hidden'); $('#login').classList.remove('hidden');
}

$('#loginForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const f = new FormData(e.target);
  $('#loginErr').textContent = '';
  try {
    const r = await api('/api/login', { body: { username: f.get('username'), password: f.get('password') } });
    state.token = r.token; state.user = r.user;
    store.set('yt_token', r.token); store.set('yt_user', JSON.stringify(r.user));
    e.target.reset();
    start();
  } catch (err) { $('#loginErr').textContent = err.message; }
});
$('#logoutBtn').onclick = logout;
$('#menuBtn').onclick = () => $('#nav').classList.toggle('open');

async function start() {
  try {
    const me = await api('/api/me');
    state.user = me.user; state.ai = me.ai;
  } catch { return; }
  $('#login').classList.add('hidden'); $('#app').classList.remove('hidden');
  $('#whoName').textContent = `${state.user.full_name || state.user.username} (${state.user.role === 'admin' ? 'yönetici' : 'kullanıcı'})`;
  $$('.admin-only').forEach((a) => a.classList.toggle('hidden', state.user.role !== 'admin'));
  route();
}

// ---------- Yönlendirme ----------
$$('#nav a').forEach((a) => a.addEventListener('click', () => { location.hash = a.dataset.view; $('#nav').classList.remove('open'); }));
window.addEventListener('hashchange', route);

function route() {
  if (!state.token) return;
  const [view, ...rest] = (location.hash.slice(1) || 'home').split('/');
  $$('#nav a').forEach((a) => a.classList.toggle('active', a.dataset.view === view));
  const fn = VIEWS[view] || VIEWS.home;
  const main = $('#main');
  main.innerHTML = '<p class="muted"><span class="spinner"></span> Yükleniyor…</p>';
  Promise.resolve(fn(main, ...rest.map(decodeURIComponent))).catch((e) => { main.innerHTML = `<div class="card err">${esc(e.message)}</div>`; });
  window.scrollTo(0, 0);
}
const go = (h) => { location.hash = h; };

// ---------- Ekranlar ----------
const EXAMPLES = [
  '6360 sayılı Kanunla köyden mahalleye dönüşen yerlerde emlak vergisi muafiyeti nasıl uygulanıyor, şartı nedir, ne zaman başladı, bitiş tarihi var mı?',
  'Büyükşehirde arsa için emlak vergisi oranı kaçtır ve nasıl hesaplanır?',
  'Tek meskeni olan emekliye bina vergisi sıfır oranı şartları nelerdir?',
  'Çevre temizlik vergisi konutlarda nasıl hesaplanır?',
];

const VIEWS = {
  async home(el) {
    const s = await api('/api/stats');
    el.innerHTML = `
      <h2>Hoş geldin, ${esc(state.user.full_name || state.user.username)}</h2>
      ${!s.verified ? '<div class="banner">⚠ Kütüphanede şu an <b>örnek (demo) özet metinler</b> var. Resmî metinler için Yönetim → <b>mevzuat.gov.tr\'den içe aktar</b> kullanın.</div>' : ''}
      ${window.YT_API ? '<div class="banner">🧪 <b>Test sürümü:</b> veriler sadece bu tarayıcıda saklanır, internetten kanun çekme ve web araması kapalı. Yapay zekâ cevapları kütüphanedeki maddelere ve genel bilgiye dayanır.</div>' : ''}
      ${!state.ai ? `<div class="banner">🤖 Yapay zekâ kapalı: ${window.YT_API ? 'bu görünümde Claude\'a erişilemiyor (sayfayı claude.ai üzerinde açın).' : 'sunucuda <code>ANTHROPIC_API_KEY</code> tanımlı değil.'} "Sor" ekranı şimdilik sadece yerel kütüphaneden madde listeler.</div>` : ''}
      <form id="quick" class="card row">
        <input class="grow" name="q" placeholder="Mevzuatta ara… (ör. köy muafiyet, emlak vergisi oranı)" autofocus>
        <button class="btn primary">🔎 Ara</button>
        <button type="button" id="quickAsk" class="btn gold">🤖 Yapay zekâya sor</button>
      </form>
      <div class="grid">
        <div class="card stat"><b>${s.laws}</b>kanun / mevzuat</div>
        <div class="card stat"><b>${s.articles}</b>madde</div>
        <div class="card stat"><b>${s.notes}</b>kurum içi not</div>
        <div class="card stat"><b>${s.questions}</b>cevaplanan soru</div>
      </div>
      <div class="card"><h3 style="margin-top:0">Son güncellenen mevzuat</h3>
        ${s.recent.map((l) => `<div class="row" style="justify-content:space-between;padding:6px 0;border-bottom:1px solid var(--border)">
          <a href="#law/${l.id}">${esc(lawName(l))}</a><span class="muted">${esc(l.updated_at)} ${vBadge(l.verified)}</span></div>`).join('') || '<p class="muted">Henüz kayıt yok.</p>'}
      </div>`;
    $('#quick').onsubmit = (e) => { e.preventDefault(); const q = new FormData(e.target).get('q'); if (q) go('search/' + encodeURIComponent(q)); };
    $('#quickAsk').onclick = () => { const q = $('#quick [name=q]').value; go('ask' + (q ? '/' + encodeURIComponent(q) : '')); };
  },

  async search(el, q = '') {
    el.innerHTML = `
      <h2>🔎 Mevzuatta ara</h2>
      <form id="sf" class="card row">
        <input class="grow" name="q" value="${esc(q)}" placeholder="Kelime veya cümle yazın (Türkçe karakter fark etmez)" autofocus>
        <button class="btn primary">Ara</button>
      </form>
      <div id="sr"></div>`;
    $('#sf').onsubmit = (e) => { e.preventDefault(); go('search/' + encodeURIComponent(new FormData(e.target).get('q'))); };
    if (!q) { $('#sr').innerHTML = '<p class="muted">İpucu: Kelimenin başını yazmanız yeterli. "muaf" yazınca muafiyet, muafiyeti, muaftır hepsi bulunur.</p>'; return; }
    const r = await api('/api/search?q=' + encodeURIComponent(q));
    $('#sr').innerHTML = `
      <p class="muted">${r.rows.length} madde bulundu${r.partial ? ' (tüm kelimeleri içeren sonuç yok; kelimelerden bazılarını içerenler gösteriliyor)' : ''}.
        <a href="#ask/${encodeURIComponent(q)}">🤖 Bu konuyu yapay zekâya sor →</a></p>
      ${r.notes.map((n) => `<div class="card"><span class="badge cat">📝 Kurum notu</span> <b>${esc(n.title)}</b><div class="snip">${esc(n.body.slice(0, 300))}${n.body.length > 300 ? '…' : ''}</div></div>`).join('')}
      ${r.rows.map((x) => `<div class="card result" data-law="${x.law_id}" data-art="${x.id}">
        <div class="t">${esc(x.law)} — Madde ${esc(x.madde_no)}${x.heading ? ' · ' + esc(x.heading) : ''} ${vBadge(x.verified)}</div>
        <div class="snip">${hl(x.snippet)}</div></div>`).join('')}`;
    $$('.result', el).forEach((c) => c.onclick = () => go(`law/${c.dataset.law}/${c.dataset.art}/${encodeURIComponent(q)}`));
  },

  async ask(el, preset = '') {
    el.innerHTML = `
      <h2>🤖 Yapay zekâya sor</h2>
      ${!state.ai ? '<div class="banner">Yapay zekâ şu an kapalı görünüyor. Sorarsanız tekrar denenir; olmazsa yerel kütüphanede bulunan maddeler listelenir.</div>' : ''}
      <form id="af" class="card">
        <textarea name="q" placeholder="Belediyeden gelen soruyu olduğu gibi yazın…" required>${esc(preset)}</textarea>
        <div class="row" style="margin-top:8px">
          ${window.YT_API ? '<span class="muted">Test sürümü: kütüphane + genel bilgi (web araması yok)</span><input type="hidden" name="mode" value="resmi">' : `
          <label class="row"><input type="radio" name="mode" value="resmi" checked> Sadece resmî kaynaklar</label>
          <label class="row"><input type="radio" name="mode" value="genis"> Geniş araştırma (yorum/makale dahil)</label>`}
          <span class="grow"></span>
          <button class="btn gold" id="askBtn">Sor</button>
        </div>
        <div class="chips">${EXAMPLES.map((x) => `<span class="chip">${esc(x.length > 70 ? x.slice(0, 70) + '…' : x)}</span>`).join('')}</div>
      </form>
      <div id="ar"></div>`;
    $$('.chip', el).forEach((c, i) => c.onclick = () => { $('#af [name=q]').value = EXAMPLES[i]; });
    $('#af').onsubmit = async (e) => {
      e.preventDefault();
      const f = new FormData(e.target);
      const btn = $('#askBtn'); btn.disabled = true;
      $('#ar').innerHTML = `<div class="card"><span class="spinner"></span> Araştırılıyor… ${state.ai ? 'Kütüphane taranıyor, resmî kaynaklarda arama yapılıyor (30-90 sn sürebilir).' : ''}</div>`;
      try {
        const r = await api('/api/ask', { body: { question: f.get('q'), mode: f.get('mode') }, onText: (t) => { $('#ar').innerHTML = `<div class="card answer">${md(t)}</div><p class="muted"><span class="spinner"></span> Yazıyor…</p>`; } });
        $('#ar').innerHTML = renderAnswer(r);
        bindAnswer($('#ar'), r);
      } catch (err) { $('#ar').innerHTML = `<div class="card err">${esc(err.message)}</div>`; }
      btn.disabled = false;
    };
  },

  async library(el) {
    const laws = state.laws = await api('/api/laws');
    const cats = [...new Set(laws.map((l) => l.category))];
    el.innerHTML = `<h2>📚 Kanun kitapçığı</h2>
      <div class="card row"><input id="lf" class="grow" placeholder="Kanun adı veya numarası ile filtrele…"></div>
      <div id="shelves">${cats.map((c) => `<h3>${esc(c)}</h3><div class="shelf">${laws.filter((l) => l.category === c).map((l) => `
        <div class="bookcard" data-id="${l.id}" data-k="${esc((l.no + ' ' + l.title + ' ' + (l.short_name || '')).toLocaleLowerCase('tr'))}">
          <div><div class="no">${esc(l.type)} ${l.no ? 'No: ' + esc(l.no) : ''}</div><div class="ttl">${esc(l.short_name || l.title)}</div></div>
          <div class="no">${l.article_count} madde · ${l.verified ? '✔ resmî' : '⚠ demo'}</div></div>`).join('')}</div>`).join('') || '<p class="muted">Kütüphane boş.</p>'}</div>`;
    $$('.bookcard', el).forEach((b) => b.onclick = () => go('law/' + b.dataset.id));
    $('#lf').oninput = (e) => { const v = e.target.value.toLocaleLowerCase('tr'); $$('.bookcard', el).forEach((b) => b.classList.toggle('hidden', !b.dataset.k.includes(v))); };
  },

  async law(el, id, artId, q = '') {
    const law = await api('/api/laws/' + id);
    const isAdmin = state.user.role === 'admin';
    el.innerHTML = `
      <p class="no-print"><a href="#library">← Kitapçık</a></p>
      <div class="card">
        <h2 style="margin-bottom:4px">${esc(law.title)}</h2>
        <div class="row muted">${law.no ? `<span>Kanun No: <b>${esc(law.no)}</b></span>` : ''}
          ${law.accepted_date ? `<span>· Kabul: ${esc(law.accepted_date)}</span>` : ''}
          ${law.rg_date ? `<span>· R.G.: ${esc(law.rg_date)}${law.rg_no ? ' / ' + esc(law.rg_no) : ''}</span>` : ''}
          <span class="badge cat">${esc(law.category)}</span> ${vBadge(law.verified)}
          ${law.last_checked ? `<span>· Son kontrol: ${esc(law.last_checked)}</span>` : ''}</div>
        ${law.summary ? `<p>${esc(law.summary)}</p>` : ''}
        ${law.source_url ? `<a href="${esc(law.source_url)}" target="_blank" rel="noopener">Resmî kaynakta aç ↗</a>` : ''}
        <form id="inlaw" class="row no-print" style="margin-top:10px"><input class="grow" name="q" value="${esc(q)}" placeholder="Bu kanunda ara…"><button class="btn primary">Ara</button>
          ${q ? '<button type="button" id="clr" class="btn">Temizle</button>' : ''}
          ${isAdmin ? '<button type="button" id="addArt" class="btn">+ Madde ekle</button>' : ''}</form>
      </div>
      <div class="book">
        <nav class="toc no-print">${law.articles.map((a) => `<a data-a="${a.id}"><b>Md. ${esc(a.madde_no)}</b> ${esc(a.heading || '')}</a>`).join('')}</nav>
        <div id="arts">${law.articles.map((a) => articleHtml(a, law, isAdmin)).join('') || '<p class="muted">Madde yok.</p>'}
          ${law.notes.length ? `<h3>📝 Bu kanuna ait kurum içi notlar</h3>${law.notes.map((n) => `<div class="card"><b>${esc(n.title)}</b><div class="muted" style="font-size:12px">${esc(n.username)} · ${esc(n.created_at)}</div><div style="white-space:pre-wrap">${esc(n.body)}</div></div>`).join('')}` : ''}
        </div>
      </div>`;
    $$('.toc a', el).forEach((a) => a.onclick = () => scrollToArt(a.dataset.a));
    $('#inlaw').onsubmit = async (e) => {
      e.preventDefault();
      const v = new FormData(e.target).get('q');
      go(`law/${id}/${artId || 0}/${encodeURIComponent(v)}`);
    };
    if ($('#clr')) $('#clr').onclick = () => go('law/' + id);
    if ($('#addArt')) $('#addArt').onclick = () => editArticle(law, null);
    $$('[data-note]', el).forEach((b) => b.onclick = () => addNote(law.id, Number(b.dataset.note)));
    $$('[data-edit]', el).forEach((b) => b.onclick = () => editArticle(law, law.articles.find((a) => a.id === Number(b.dataset.edit))));
    $$('[data-askart]', el).forEach((b) => b.onclick = () => {
      const a = law.articles.find((x) => x.id === Number(b.dataset.askart));
      go('ask/' + encodeURIComponent(`${lawName(law)} Madde ${a.madde_no} nasıl uygulanır? Şartları, süreleri ve örnek hesaplamasıyla açıkla.`));
    });
    if (q) {
      const r = await api(`/api/search?q=${encodeURIComponent(q)}&law=${id}`);
      const hits = new Set(r.rows.map((x) => x.id));
      $$('.article', el).forEach((a) => a.classList.toggle('hidden', !hits.has(Number(a.dataset.id))));
      $$('.toc a', el).forEach((a) => a.classList.toggle('hidden', !hits.has(Number(a.dataset.a))));
      const terms = q.split(/\s+/).filter((t) => t.length > 1);
      $$('.article .body', el).forEach((b) => markTerms(b, terms));
      if (!hits.size) $('#arts').insertAdjacentHTML('afterbegin', '<p class="muted">Bu kanunda sonuç yok.</p>');
    }
    if (artId && artId !== '0') setTimeout(() => scrollToArt(artId), 50);
  },

  async calc(el) {
    el.innerHTML = `<h2>🧮 Hesaplama — Emlak Vergisi</h2>
      <form id="cf" class="card form-grid">
        <label>Tür<select name="tur"><option value="mesken">Mesken (konut)</option><option value="diger_bina">Diğer bina (işyeri vb.)</option><option value="arsa">Arsa</option><option value="arazi">Arazi</option></select></label>
        <label>Vergi değeri (TL)<input name="vergiDegeri" inputmode="decimal" placeholder="ör. 1.500.000" required></label>
        <label>Yıl<input name="year" type="number" value="${new Date().getFullYear()}"></label>
        <label>Hisse oranı (0-1)<input name="hisse" placeholder="1" inputmode="decimal"></label>
        <label class="row" style="flex-direction:row;align-items:center"><input type="checkbox" name="buyuksehir"> Büyükşehir / mücavir alan</label>
        <label class="row" style="flex-direction:row;align-items:center"><input type="checkbox" name="sifirOran"> Sıfır oran (tek mesken, emekli vb.)</label>
        <div><button class="btn primary">Hesapla</button></div>
      </form><div id="cr"></div>`;
    $('#cf').onsubmit = async (e) => {
      e.preventDefault();
      const f = new FormData(e.target);
      try {
        const r = await api('/api/calc/emlak', { body: { tur: f.get('tur'), vergiDegeri: f.get('vergiDegeri'), year: f.get('year'), hisse: f.get('hisse'), buyuksehir: !!f.get('buyuksehir'), sifirOran: !!f.get('sifirOran') } });
        $('#cr').innerHTML = `<div class="card"><h3 style="margin-top:0">Yıllık vergi: ${r.yillik.toLocaleString('tr-TR', { minimumFractionDigits: 2 })} TL</h3>
          <ol>${r.adimlar.map((a) => `<li>${esc(a)}</li>`).join('')}</ol><div class="banner">${esc(r.uyari)}</div></div>`;
      } catch (err) { fail(err); }
    };
  },

  async rates(el) {
    const rows = await api('/api/rates');
    const isAdmin = state.user.role === 'admin';
    el.innerHTML = `<h2>📊 Oranlar & tarifeler</h2>
      <p class="muted">Yıllara göre değişen oran ve tutarlar. Hesaplama ekranı buradaki değerleri kullanır.</p>
      <div class="table-wrap"><table><thead><tr><th>Yıl</th><th>Konu</th><th>Oran / tutar</th><th>Dayanak</th><th>Durum</th>${isAdmin ? '<th></th>' : ''}</tr></thead><tbody>
      ${rows.map((r) => `<tr><td>${r.year}</td><td>${esc(r.subject)}${r.description ? `<div class="muted">${esc(r.description)}</div>` : ''}</td>
        <td>${esc(r.value_text || (r.value ?? '—'))}</td><td>${esc(r.legal_basis || '')}</td><td>${vBadge(r.verified)}</td>
        ${isAdmin ? `<td><button class="btn small" data-er="${r.id}">Düzenle</button></td>` : ''}</tr>`).join('')}
      </tbody></table></div>
      ${isAdmin ? '<p><button id="addRate" class="btn primary">+ Oran ekle</button></p>' : ''}`;
    if (!isAdmin) return;
    $('#addRate').onclick = () => editRate(null);
    $$('[data-er]', el).forEach((b) => b.onclick = () => editRate(rows.find((r) => r.id === Number(b.dataset.er))));
  },

  async notes(el) {
    const [notes, laws] = await Promise.all([api('/api/notes'), api('/api/laws')]);
    el.innerHTML = `<h2>📝 Kurum içi notlar</h2>
      <p class="muted">Uygulama bilgileri, bakanlık yazıları, telefonda verilen cevaplar… Notlar aramada ve yapay zekâ cevaplarında kullanılır.</p>
      <form id="nf" class="card">
        <div class="form-grid"><label>Başlık<input name="title" required></label>
        <label>İlgili kanun<select name="law_id"><option value="">—</option>${laws.map((l) => `<option value="${l.id}">${esc(lawName(l))}</option>`).join('')}</select></label></div>
        <label class="lbl" style="margin-top:8px">Not<textarea name="body" required></textarea></label>
        <button class="btn primary" style="margin-top:8px">Kaydet</button></form>
      ${notes.map((n) => `<div class="card"><div class="row" style="justify-content:space-between"><b>${esc(n.title)}</b>
        <span class="muted" style="font-size:12px">${esc(n.username)} · ${esc(n.created_at)} <button class="btn small danger" data-del="${n.id}">Sil</button></span></div>
        ${n.law_title ? `<a href="#law/${n.law_id}${n.article_id ? '/' + n.article_id : ''}">${esc((n.no ? n.no + ' s. ' : '') + n.law_title)}${n.madde_no ? ' md. ' + esc(n.madde_no) : ''}</a>` : ''}
        <div style="white-space:pre-wrap">${esc(n.body)}</div></div>`).join('')}`;
    $('#nf').onsubmit = async (e) => {
      e.preventDefault();
      const f = Object.fromEntries(new FormData(e.target));
      try { await api('/api/notes', { body: f }); toast('Not kaydedildi'); route(); } catch (err) { fail(err); }
    };
    $$('[data-del]', el).forEach((b) => b.onclick = async () => { if (await askConfirm('Not silinsin mi?')) { try { await api('/api/notes/' + b.dataset.del, { method: 'DELETE' }); route(); } catch (e) { fail(e); } } });
  },

  async history(el, q = '') {
    const rows = await api('/api/history' + (q ? '?q=' + encodeURIComponent(q) : ''));
    el.innerHTML = `<h2>🕘 Soru-cevap arşivi</h2>
      <form id="hf" class="card row"><input class="grow" name="q" value="${esc(q)}" placeholder="Önceki sorularda ara…"><button class="btn primary">Ara</button></form>
      ${rows.map((r) => `<details class="card"><summary><b>${esc(r.question)}</b><div class="muted" style="font-size:12px">${esc(r.username)} · ${esc(r.created_at)} · ${esc(r.mode)}</div></summary>
        <div class="answer" style="margin-top:10px">${md(r.answer)}</div>${sourcesHtml(r.sources.web, r.sources.local)}
        <div class="row no-print"><button class="btn small" data-copy="${r.id}">📋 Kopyala</button></div></details>`).join('') || '<p class="muted">Kayıt yok.</p>'}`;
    $('#hf').onsubmit = (e) => { e.preventDefault(); go('history/' + encodeURIComponent(new FormData(e.target).get('q'))); };
    $$('[data-copy]', el).forEach((b) => b.onclick = () => copyText(rows.find((r) => r.id === Number(b.dataset.copy)).answer));
  },

  async admin(el, tab = 'users') {
    if (state.user.role !== 'admin') { el.innerHTML = '<p class="err">Yetkiniz yok.</p>'; return; }
    const tabs = { users: '👥 Kullanıcılar', import: '⬇ mevzuat.gov.tr\'den içe aktar', law: '➕ Kanun ekle', audit: '📜 İşlem kaydı' };
    el.innerHTML = `<h2>⚙ Yönetim</h2><div class="tabs">${Object.entries(tabs).map(([k, v]) => `<button data-t="${k}" class="${k === tab ? 'active' : ''}">${v}</button>`).join('')}</div><div id="tab"></div>`;
    $$('.tabs button', el).forEach((b) => b.onclick = () => go('admin/' + b.dataset.t));
    await ADMIN[tab]($('#tab'));
  },

  async account(el) {
    el.innerHTML = `<h2>👤 Hesabım</h2><form id="pf" class="card form-grid">
      <label>Mevcut şifre<input type="password" name="current" required></label>
      <label>Yeni şifre<input type="password" name="next" minlength="6" required></label>
      <div><button class="btn primary">Şifreyi değiştir</button></div></form>
      ${window.YT_RESET ? '<div class="card"><h3 style="margin-top:0">Test verileri</h3><p class="muted">Bu test sürümünde veriler sadece bu tarayıcıda saklanır. Baştan başlamak için sıfırlayabilirsiniz.</p><button id="rst" class="btn danger">Tüm test verilerini sıfırla</button></div>' : ''}`;
    if ($('#rst')) $('#rst').onclick = async () => { if (await askConfirm('Tüm notlar, sorular ve değişiklikler silinip örnek veriler yeniden yüklensin mi?')) { window.YT_RESET(); logout(); } };
    $('#pf').onsubmit = async (e) => {
      e.preventDefault();
      try { await api('/api/me/password', { body: Object.fromEntries(new FormData(e.target)) }); toast('Şifre değiştirildi'); e.target.reset(); } catch (err) { fail(err); }
    };
  },
};

const ADMIN = {
  async users(el) {
    const users = await api('/api/users');
    el.innerHTML = `<div class="table-wrap"><table><thead><tr><th>Kullanıcı</th><th>Ad Soyad</th><th>Rol</th><th>Durum</th><th></th></tr></thead><tbody>
      ${users.map((u) => `<tr><td>${esc(u.username)}</td><td>${esc(u.full_name || '')}</td><td>${u.role === 'admin' ? 'Yönetici' : 'Kullanıcı'}</td>
        <td>${u.active ? '<span class="badge ok">Aktif</span>' : '<span class="badge warn">Pasif</span>'}</td>
        <td class="row"><button class="btn small" data-pw="${u.id}">Şifre</button><button class="btn small" data-act="${u.id}" data-v="${u.active ? 0 : 1}">${u.active ? 'Pasif yap' : 'Aktif yap'}</button>
        <button class="btn small" data-role="${u.id}" data-v="${u.role === 'admin' ? 'kullanici' : 'admin'}">${u.role === 'admin' ? 'Kullanıcı yap' : 'Yönetici yap'}</button></td></tr>`).join('')}
      </tbody></table></div>
      <form id="uf" class="card form-grid" style="margin-top:12px"><label>Kullanıcı adı<input name="username" required></label><label>Ad soyad<input name="full_name"></label>
        <label>Şifre<input name="password" type="password" minlength="6" required></label><label>Rol<select name="role"><option value="kullanici">Kullanıcı</option><option value="admin">Yönetici</option></select></label>
        <div><button class="btn primary">+ Kullanıcı ekle</button></div></form>`;
    const upd = async (id, body) => { try { await api('/api/users/' + id, { method: 'PUT', body }); toast('Güncellendi'); ADMIN.users(el); } catch (e) { fail(e); } };
    $$('[data-pw]', el).forEach((b) => b.onclick = async () => { const r = await askFields('Yeni şifre', [{ name: 'password', label: 'Yeni şifre (en az 6 karakter)', type: 'password' }]); if (r) upd(b.dataset.pw, { password: r.password }); });
    $$('[data-act]', el).forEach((b) => b.onclick = () => upd(b.dataset.act, { active: b.dataset.v === '1' }));
    $$('[data-role]', el).forEach((b) => b.onclick = () => upd(b.dataset.role, { role: b.dataset.v }));
    $('#uf').onsubmit = async (e) => { e.preventDefault(); try { await api('/api/users', { body: Object.fromEntries(new FormData(e.target)) }); toast('Kullanıcı eklendi'); ADMIN.users(el); } catch (err) { fail(err); } };
  },

  async import(el) {
    el.innerHTML = `<div class="card"><p>Kanun numarasını girin; metin mevzuat.gov.tr'den çekilir, madde madde ayrılır ve kütüphaneye <b>resmî metin</b> olarak kaydedilir. Aynı kanun varsa güncellenir.</p>
      <form id="imf" class="form-grid"><label>Kanun no<input name="no" placeholder="6360" required></label>
        <label>Kategori<select name="category"><option>Vergi</option><option>Belediye</option><option>İmar</option><option>Diğer</option></select></label>
        <label>Tür kodu<input name="tur" value="1" title="1 = Kanun"></label><label>Tertip<input name="tertip" value="5"></label>
        <div><button class="btn primary" id="imb">İçe aktar</button></div></form>
      <p class="muted">Toplu güncelleme için sunucuda: <code>npm run import</code> (günlük zamanlanabilir).</p></div><div id="imr"></div>`;
    $('#imf').onsubmit = async (e) => {
      e.preventDefault();
      $('#imb').disabled = true; $('#imr').innerHTML = '<div class="card"><span class="spinner"></span> Çekiliyor…</div>';
      try {
        const r = await api('/api/import', { body: Object.fromEntries(new FormData(e.target)) });
        $('#imr').innerHTML = `<div class="card">✔ ${r.articles} madde ${r.changed ? 'kaydedildi' : '(değişiklik yok)'} — <a href="#law/${r.lawId}">kanunu aç</a></div>`;
      } catch (err) { $('#imr').innerHTML = `<div class="card err">${esc(err.message)}</div>`; }
      $('#imb').disabled = false;
    };
  },

  async law(el) {
    el.innerHTML = `<form id="lawf" class="card"><div class="form-grid">
      <label>Tür<select name="type"><option>Kanun</option><option>Yönetmelik</option><option>Tebliğ</option><option>Genelge</option><option>Özelge</option><option>Danıştay Kararı</option><option>Diğer</option></select></label>
      <label>Numara<input name="no"></label><label>Kısa ad<input name="short_name"></label>
      <label>Kategori<select name="category"><option>Vergi</option><option>Belediye</option><option>İmar</option><option>Diğer</option></select></label>
      <label>Kabul tarihi<input name="accepted_date" placeholder="gg.aa.yyyy"></label><label>R.G. tarihi<input name="rg_date" placeholder="gg.aa.yyyy"></label>
      <label>R.G. sayısı<input name="rg_no"></label><label>Kaynak link<input name="source_url"></label></div>
      <label class="lbl" style="margin-top:8px">Tam adı<input name="title" required></label>
      <label class="lbl" style="margin-top:8px">Özet<textarea name="summary"></textarea></label>
      <label class="row" style="margin-top:8px"><input type="checkbox" name="verified"> Resmî metinle doğrulandı</label>
      <button class="btn primary" style="margin-top:8px">Kaydet ve maddeleri eklemeye geç</button></form>`;
    $('#lawf').onsubmit = async (e) => {
      e.preventDefault();
      const f = Object.fromEntries(new FormData(e.target)); f.verified = !!f.verified;
      try { const r = await api('/api/laws', { body: f }); toast('Kanun eklendi'); go('law/' + r.id); } catch (err) { fail(err); }
    };
  },

  async audit(el) {
    const rows = await api('/api/audit');
    el.innerHTML = `<div class="table-wrap"><table><thead><tr><th>Zaman</th><th>Kullanıcı</th><th>İşlem</th><th>Ayrıntı</th></tr></thead><tbody>
      ${rows.map((r) => `<tr><td>${esc(r.created_at)}</td><td>${esc(r.username)}</td><td>${esc(r.action)}</td><td>${esc(r.detail)}</td></tr>`).join('')}</tbody></table></div>`;
  },
};

// ---------- Yardımcı parçalar ----------
function articleHtml(a, law, isAdmin) {
  return `<div class="article" id="art-${a.id}" data-id="${a.id}">
    <h4>Madde ${esc(a.madde_no)}${a.heading ? ' — ' + esc(a.heading) : ''}</h4>
    <div class="body">${esc(a.body)}</div>
    ${a.amendment_note ? `<p class="muted" style="font-size:13px">Değişiklik: ${esc(a.amendment_note)}</p>` : ''}
    <div class="row no-print" style="margin-top:8px">
      <button class="btn small" data-askart="${a.id}">🤖 Bu maddeyi yorumlat</button>
      <button class="btn small" data-note="${a.id}">📝 Not ekle</button>
      ${isAdmin ? `<button class="btn small" data-edit="${a.id}">✏ Düzenle</button>` : ''}</div></div>`;
}

function scrollToArt(id) {
  const el = document.getElementById('art-' + id);
  if (!el) return;
  el.scrollIntoView({ behavior: 'smooth', block: 'start' });
  el.classList.remove('flash'); void el.offsetWidth; el.classList.add('flash');
}

function markTerms(el, terms) {
  const fold = (s) => s.toLocaleLowerCase('tr').replace(/ı/g, 'i').normalize('NFD').replace(/[̀-ͯ]/g, '');
  const text = el.textContent, f = fold(text);
  const ranges = [];
  for (const t of terms.map(fold)) { let i = 0; while (t && (i = f.indexOf(t, i)) !== -1) { ranges.push([i, i + t.length]); i += t.length; } }
  if (!ranges.length || f.length !== text.length) return;
  ranges.sort((a, b) => a[0] - b[0]);
  let out = '', pos = 0;
  for (const [s, e] of ranges) { if (s < pos) continue; out += esc(text.slice(pos, s)) + '<mark>' + esc(text.slice(s, e)) + '</mark>'; pos = e; }
  el.innerHTML = out + esc(text.slice(pos));
}

function sourcesHtml(web = [], local = []) {
  if (!web.length && !local.length) return '';
  return `<div class="card" style="background:#f8fafc"><b>Kullanılan kaynaklar</b>
    ${local.length ? `<div>Yerel kütüphane: ${local.map((l) => `<a href="#law/${l.law_id}/${l.id}">${esc(l.label)}</a>${l.verified ? '' : ' ⚠'}`).join(', ')}</div>` : ''}
    ${web.length ? `<ul>${web.map((s) => `<li><a href="${esc(s.url)}" target="_blank" rel="noopener">${esc(s.title)}</a></li>`).join('')}</ul>` : ''}</div>`;
}

function renderAnswer(r) {
  return `<div class="card answer">${md(r.answer)}</div>${sourcesHtml(r.sources, r.local)}
    <div class="row no-print"><button class="btn" id="cpy">📋 Cevabı kopyala</button>${window.YT_API ? '' : '<button class="btn" onclick="window.print()">🖨 Yazdır</button>'}
    <button class="btn" id="saveNote">📝 Not olarak kaydet</button></div>`;
}
function bindAnswer(el, r) {
  $('#cpy', el).onclick = () => copyText(r.answer);
  $('#saveNote', el).onclick = async () => {
    const f = await askFields('Not olarak kaydet', [{ name: 'title', label: 'Not başlığı', value: ($('#af [name=q]')?.value || '').slice(0, 120) }]);
    if (!f) return;
    try { await api('/api/notes', { body: { title: f.title, body: r.answer } }); toast('Not olarak kaydedildi'); } catch (e) { fail(e); }
  };
}
function copyText(t) {
  const plain = t.replace(/^#+\s*/gm, '').replace(/\*\*/g, '');
  navigator.clipboard?.writeText(plain).then(() => toast('Kopyalandı'), () => toast('Kopyalanamadı', true));
}

async function addNote(lawId, articleId) {
  const f = await askFields('Maddeye not ekle', [{ name: 'title', label: 'Not başlığı' }, { name: 'body', label: 'Not metni', textarea: true }]);
  if (!f) return;
  try { await api('/api/notes', { body: { law_id: lawId, article_id: articleId, title: f.title, body: f.body } }); toast('Not eklendi'); route(); } catch (e) { fail(e); }
}

// Tarayıcının prompt/confirm pencereleri yerine sayfa içi diyalog
function dialogBox(inner, { okText = 'Tamam', danger = false } = {}) {
  return new Promise((resolve) => {
    const wrap = document.createElement('div');
    wrap.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,.4);display:grid;place-items:center;z-index:45;padding:12px';
    wrap.innerHTML = `<form class="card" style="width:100%;max-width:480px">${inner}
      <div class="row" style="margin-top:12px"><button class="btn ${danger ? 'danger' : 'primary'}">${esc(okText)}</button><button type="button" class="btn" data-x>Vazgeç</button></div></form>`;
    document.body.appendChild(wrap);
    const done = (v) => { wrap.remove(); resolve(v); };
    $('[data-x]', wrap).onclick = () => done(null);
    $('form', wrap).onsubmit = (e) => { e.preventDefault(); done(Object.fromEntries(new FormData(e.target))); };
    setTimeout(() => $('input,textarea,button', wrap)?.focus(), 0);
  });
}
async function askConfirm(msg) { return (await dialogBox(`<p style="margin-top:0">${esc(msg)}</p>`, { okText: 'Evet, sil', danger: true })) !== null; }
async function askFields(title, fields) {
  const r = await dialogBox(`<h3 style="margin-top:0">${esc(title)}</h3>` + fields.map((f) => `<label class="lbl" style="margin-top:8px">${esc(f.label)}${f.textarea
    ? `<textarea name="${f.name}" required>${esc(f.value || '')}</textarea>`
    : `<input name="${f.name}" type="${f.type || 'text'}" value="${esc(f.value || '')}" required>`}</label>`).join(''), { okText: 'Kaydet' });
  return r && fields.every((f) => String(r[f.name] || '').trim()) ? r : null;
}

function modal(html, onSubmit) {
  const wrap = document.createElement('div');
  wrap.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,.4);display:grid;place-items:center;z-index:40;padding:12px';
  wrap.innerHTML = `<form class="card" style="width:100%;max-width:640px;max-height:90vh;overflow:auto">${html}
    <div class="row" style="margin-top:12px"><button class="btn primary">Kaydet</button><button type="button" class="btn" data-x>Vazgeç</button><span class="grow"></span><span data-extra></span></div></form>`;
  document.body.appendChild(wrap);
  const close = () => wrap.remove();
  $('[data-x]', wrap).onclick = close;
  $('form', wrap).onsubmit = async (e) => { e.preventDefault(); try { await onSubmit(Object.fromEntries(new FormData(e.target))); close(); route(); } catch (err) { fail(err); } };
  return { wrap, close };
}

function editArticle(law, a) {
  const { wrap, close } = modal(`<h3 style="margin-top:0">${a ? 'Maddeyi düzenle' : 'Madde ekle'} — ${esc(lawName(law))}</h3>
    <div class="form-grid"><label>Madde no<input name="madde_no" value="${esc(a?.madde_no || '')}" placeholder="8, Geçici 2, Ek 1" required></label>
    <label>Başlık<input name="heading" value="${esc(a?.heading || '')}"></label></div>
    <label class="lbl" style="margin-top:8px">Metin<textarea name="body" style="min-height:220px" required>${esc(a?.body || '')}</textarea></label>
    <label class="lbl" style="margin-top:8px">Değişiklik notu<input name="amendment_note" value="${esc(a?.amendment_note || '')}" placeholder="ör. 7338 s.K. ile değişik"></label>`,
  (f) => a ? api('/api/articles/' + a.id, { method: 'PUT', body: f }) : api(`/api/laws/${law.id}/articles`, { body: f }));
  if (a) {
    const del = document.createElement('button'); del.type = 'button'; del.className = 'btn danger'; del.textContent = 'Sil';
    del.onclick = async () => { if (await askConfirm('Madde silinsin mi?')) { try { await api('/api/articles/' + a.id, { method: 'DELETE' }); close(); route(); } catch (e) { fail(e); } } };
    $('[data-extra]', wrap).appendChild(del);
  }
}

function editRate(r) {
  const { wrap, close } = modal(`<h3 style="margin-top:0">${r ? 'Oranı düzenle' : 'Oran ekle'}</h3><div class="form-grid">
    <label>Yıl<input name="year" type="number" value="${r?.year || new Date().getFullYear()}" required></label>
    <label>Konu<input name="subject" value="${esc(r?.subject || '')}" required></label>
    <label>Anahtar (hesaplama için)<input name="key" value="${esc(r?.key || '')}" placeholder="emlak.mesken"></label>
    <label>Sayısal değer<input name="value" value="${r?.value ?? ''}" placeholder="0.001"></label>
    <label>Gösterim<input name="value_text" value="${esc(r?.value_text || '')}" placeholder="binde 1"></label>
    <label>Dayanak<input name="legal_basis" value="${esc(r?.legal_basis || '')}"></label></div>
    <label class="lbl" style="margin-top:8px">Açıklama<input name="description" value="${esc(r?.description || '')}"></label>
    <label class="row" style="margin-top:8px"><input type="checkbox" name="verified" ${r?.verified ? 'checked' : ''}> Doğrulandı</label>`,
  (f) => { f.verified = !!f.verified; return r ? api('/api/rates/' + r.id, { method: 'PUT', body: f }) : api('/api/rates', { body: f }); });
  if (r) {
    const del = document.createElement('button'); del.type = 'button'; del.className = 'btn danger'; del.textContent = 'Sil';
    del.onclick = async () => { if (await askConfirm('Silinsin mi?')) { try { await api('/api/rates/' + r.id, { method: 'DELETE' }); close(); route(); } catch (e) { fail(e); } } };
    $('[data-extra]', wrap).appendChild(del);
  }
}

// ---------- Başlat ----------
if (state.token) start(); else logout();

// Tarayıcıda sunucusuz çalışan tek dosyalık TEST sürümünü üretir: dist/index.html
// Kullanım: npm run build:demo
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { LAWS, NOTES, RATES } from './seed.js';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');
const safe = (js) => js.replace(/<\/script/gi, '<\\/script');

let html = read('public/index.html');
const seed = JSON.stringify({ LAWS, NOTES, RATES }).replace(/</g, '\\u003c');
const hint = `<p class="muted" style="font-size:13px;margin-top:12px">🧪 Test sürümü — <b>admin / admin123</b> (yönetici) veya <b>personel / personel123</b></p>`;

html = html
  .replace('<title>Yusuf\'un Yasa Takip Otomasyonu</title>', `<title>Yusuf'un Yasa Takip Otomasyonu</title>
<meta name="claude:search" content="Belediye mevzuatı için kanun takip ve arama programının test sürümü. Kullanıcı girişi, Türkçe karakter duyarsız mevzuat araması, kitap rafı görünümünde kanun kitapçığı, yapay zekâ ile madde yorumlama, emlak vergisi hesaplama, oranlar, notlar ve soru-cevap arşivi içerir. Lacivert-altın renkli, yan menülü bir yönetim paneli görünümündedir.">`)
  .replace('<link rel="stylesheet" href="/style.css">', () => `<style>\n${read('public/style.css')}\n</style>`)
  .replace('<button class="btn primary" type="submit">Giriş yap</button>', `<button class="btn primary" type="submit">Giriş yap</button>\n    ${hint}`)
  .replace('<script src="/app.js"></script>', () => `<script>const SEED = ${seed};</script>
<script>\n${safe(read('demo/local-api.js'))}\n</script>
<script>\n${safe(read('public/app.js'))}\n</script>`);

fs.mkdirSync(path.join(root, 'dist'), { recursive: true });
fs.writeFileSync(path.join(root, 'dist', 'index.html'), html);
console.log('dist/index.html yazıldı (' + Math.round(html.length / 1024) + ' KB)');

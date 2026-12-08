// mevzuat.gov.tr'den kanunları içe aktarır / günceller.
// Kullanım:
//   npm run import                 -> aşağıdaki listedeki tüm kanunlar
//   npm run import -- 6360 2464    -> sadece verilen numaralar
// Günlük otomatik güncelleme için (Linux cron):  0 6 * * *  cd /yol/yasa-takip && npm run import
import { importLaw } from '../lib/mevzuat.js';

export const LIST = [
  { no: '1319', category: 'Vergi' },      // Emlak Vergisi Kanunu
  { no: '2464', category: 'Vergi' },      // Belediye Gelirleri Kanunu
  { no: '213', category: 'Vergi' },       // Vergi Usul Kanunu
  { no: '6183', category: 'Vergi' },      // Amme Alacaklarının Tahsil Usulü
  { no: '492', category: 'Vergi' },       // Harçlar Kanunu
  { no: '5393', category: 'Belediye' },   // Belediye Kanunu
  { no: '5216', category: 'Belediye' },   // Büyükşehir Belediyesi Kanunu
  { no: '6360', category: 'Belediye' },   // 13 ilde büyükşehir
  { no: '5302', category: 'Belediye' },   // İl Özel İdaresi Kanunu
  { no: '442', category: 'Belediye' },    // Köy Kanunu
  { no: '3194', category: 'İmar' },       // İmar Kanunu
  { no: '2981', category: 'İmar' },       // İmar affı
  { no: '2942', category: 'İmar' },       // Kamulaştırma Kanunu
  { no: '4734', category: 'Diğer' },      // Kamu İhale Kanunu
  { no: '5018', category: 'Diğer' },      // Kamu Mali Yönetimi ve Kontrol Kanunu
];

const args = process.argv.slice(2).filter((a) => /^\d+$/.test(a));
const todo = args.length ? args.map((no) => LIST.find((l) => l.no === no) || { no }) : LIST;
let ok = 0;
for (const item of todo) {
  try {
    const r = await importLaw(item);
    ok++;
    console.log(`✔ ${item.no}: ${r.articles} madde ${r.changed ? '(GÜNCELLENDİ)' : '(değişiklik yok)'}`);
  } catch (e) {
    console.log(`✖ ${item.no}: ${e.message}`);
  }
}
console.log(`\n${ok}/${todo.length} kanun işlendi.`);
process.exitCode = ok === todo.length ? 0 : 1;

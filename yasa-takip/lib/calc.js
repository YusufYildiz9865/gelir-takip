// Hesaplama modülleri. Oranlar "rates" tablosundan okunur (Oranlar ekranından güncellenir).
import { getDb } from './db.js';
import { HttpError } from './auth.js';

// 1319 sayılı Emlak Vergisi Kanunu md. 8 ve 18'deki temel oranlar (tabloda kayıt yoksa kullanılır).
const DEFAULTS = {
  'emlak.mesken': 0.001,
  'emlak.diger_bina': 0.002,
  'emlak.arsa': 0.003,
  'emlak.arazi': 0.001,
  'emlak.buyuksehir_artirim': 1.0, // %100 artırımlı
};

const TURLER = {
  mesken: { key: 'emlak.mesken', ad: 'Mesken (konut)', dayanak: '1319 s.K. md. 8' },
  diger_bina: { key: 'emlak.diger_bina', ad: 'Diğer bina (işyeri vb.)', dayanak: '1319 s.K. md. 8' },
  arsa: { key: 'emlak.arsa', ad: 'Arsa', dayanak: '1319 s.K. md. 18' },
  arazi: { key: 'emlak.arazi', ad: 'Arazi', dayanak: '1319 s.K. md. 18' },
};

function rate(key, year) {
  const r = getDb().prepare('SELECT value, year, verified FROM rates WHERE key = ? AND year <= ? AND value IS NOT NULL ORDER BY year DESC LIMIT 1').get(key, year);
  return r ? { value: r.value, year: r.year, verified: !!r.verified, source: 'tablo' } : { value: DEFAULTS[key], year: null, verified: false, source: 'varsayılan' };
}

const tl = (n) => n.toLocaleString('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' TL';
const binde = (r) => `binde ${+(r * 1000).toFixed(3)}`;

export function emlakVergisi(b) {
  const tur = TURLER[b.tur];
  if (!tur) throw new HttpError(400, 'Tür seçin: mesken, diger_bina, arsa, arazi.');
  const deger = Number(String(b.vergiDegeri ?? '').replace(/\./g, '').replace(',', '.'));
  if (!(deger > 0)) throw new HttpError(400, 'Vergi değeri (TL) girin.');
  const year = Number(b.year) || new Date().getFullYear();
  const hisse = b.hisse ? Math.min(Math.max(Number(String(b.hisse).replace(',', '.')), 0), 1) : 1;

  const oran = rate(tur.key, year);
  const artirim = b.buyuksehir ? rate('emlak.buyuksehir_artirim', year) : null;
  const uygulanan = b.sifirOran && b.tur === 'mesken' ? 0 : oran.value * (artirim ? 1 + artirim.value : 1);
  const yillik = deger * uygulanan * hisse;

  const adimlar = [
    `Tür: ${tur.ad} — dayanak ${tur.dayanak}`,
    `Temel oran: ${binde(oran.value)}${oran.year ? ` (${oran.year} tablosu)` : ' (kanundaki temel oran)'}`,
  ];
  if (artirim) adimlar.push(`Büyükşehir / mücavir alan artırımı: %${artirim.value * 100} → ${binde(oran.value * (1 + artirim.value))}`);
  if (b.sifirOran && b.tur === 'mesken') adimlar.push('Sıfır oran uygulandı (1319 s.K. md. 8 — tek meskeni olan emekli, engelli, gazi vb. şartları sağlanıyorsa).');
  if (hisse !== 1) adimlar.push(`Hisse oranı: ${hisse}`);
  adimlar.push(`Hesap: ${tl(deger)} × ${binde(uygulanan)}${hisse !== 1 ? ' × ' + hisse : ''} = ${tl(yillik)}`);
  adimlar.push(`Taksitler: 1. taksit (Mart-Nisan-Mayıs) ${tl(yillik / 2)}, 2. taksit (Kasım) ${tl(yillik / 2)}`);

  return {
    yillik: Math.round(yillik * 100) / 100,
    taksit: Math.round((yillik / 2) * 100) / 100,
    uygulananOran: uygulanan,
    adimlar,
    uyari: (!oran.verified ? 'Oranlar tabloda "doğrulandı" olarak işaretli değil; güncel mevzuattan kontrol edin. ' : '') +
      'Vergi değeri, belediyenin takdir komisyonu birim değerleri ve yeniden değerleme oranına göre belirlenir; bu ekran sadece vergi tutarını hesaplar.',
  };
}

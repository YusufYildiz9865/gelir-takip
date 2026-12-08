// Örnek (DEMO) veriler. Madde metinleri ÖZET niteliğindedir ve "doğrulanmadı" olarak işaretlidir.
// Gerçek kullanımdan önce: npm run import  (mevzuat.gov.tr'den resmî metinleri çeker ve üzerine yazar)
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { getDb, reindexLaw } from '../lib/db.js';
import { hashPassword } from '../lib/auth.js';

const OZET = 'ÖZET — resmî metin değildir; mevzuat.gov.tr\'den içe aktarılınca güncellenir.';

export const LAWS = [
  {
    no: '1319', title: 'Emlak Vergisi Kanunu', short_name: 'Emlak Vergisi Kanunu', category: 'Vergi',
    rg_date: '11.08.1970', source_url: 'https://www.mevzuat.gov.tr/mevzuat?MevzuatNo=1319&MevzuatTur=1&MevzuatTertip=5',
    summary: 'Bina, arsa ve arazilerin emlak vergisi; vergi değeri, oranlar, muafiyet ve istisnalar, ödeme zamanı.',
    articles: [
      ['1', 'Bina vergisinin konusu', 'Türkiye sınırları içinde bulunan binalar, bu Kanun hükümlerine göre bina vergisine tabidir.'],
      ['3', 'Vergi mükellefi', 'Bina vergisini, binanın maliki, varsa intifa hakkı sahibi, her ikisi de yoksa binaya malik gibi tasarruf edenler öder. Paylı mülkiyette paydaşlar hisseleri oranında mükelleftir.'],
      ['4', 'Daimi muaflıklar (bina)', `${OZET}\nGenel ve özel bütçeli idareler, il özel idareleri, belediyeler ve köy tüzel kişilerine ait olup kamu hizmetinde kullanılan binalar; ibadethaneler; kanunla kurulan bazı kurumların binaları gibi maddede sayılan binalar bina vergisinden daimi olarak muaftır.`],
      ['8', 'Vergi oranı (bina)', `Bina vergisi, binanın vergi değeri üzerinden hesaplanır. Bina vergisinin oranı meskenlerde binde 1, diğer binalarda binde 2'dir. Bu oranlar büyükşehir belediye sınırları ve mücavir alanlar içinde %100 artırımlı uygulanır.\n${OZET}\nGelirleri sadece kanunda sayılan gelirlerden ibaret olan ve Türkiye sınırları içinde brüt 200 m²'yi aşmayan tek meskeni bulunan emekliler, hiçbir geliri olmayanlar, gaziler, engelliler ile şehit dul ve yetimleri için bu meskenlere ait bina vergisi sıfır oranında uygulanır.`],
      ['12', 'Arazi vergisinin konusu', 'Türkiye sınırları içinde bulunan arazi ve arsalar, bu Kanun hükümlerine göre arazi vergisine tabidir.'],
      ['18', 'Vergi oranı (arazi/arsa)', 'Arazi vergisinin oranı binde 1\'dir. Arsalarda bu oran binde 3\'tür. Bu oranlar büyükşehir belediye sınırları ve mücavir alanlar içinde %100 artırımlı uygulanır.'],
      ['29', 'Vergi değeri', `${OZET}\nBina, arsa ve arazinin vergi değeri; takdir komisyonlarınca belirlenen asgari ölçüde birim değerler ve bina inşaat maliyet bedelleri esas alınarak hesaplanır. Takdir yapılmayan yıllarda bir önceki yılın vergi değeri, o yıl için belirlenen yeniden değerleme oranının yarısı kadar artırılarak bulunur.`],
      ['30', 'Ödeme zamanı', `${OZET}\nEmlak vergisi yıllık olarak tarh edilir ve iki eşit taksitte ödenir: birinci taksit Mart, Nisan ve Mayıs aylarında; ikinci taksit Kasım ayında.`],
    ],
  },
  {
    no: '2464', title: 'Belediye Gelirleri Kanunu', short_name: 'Belediye Gelirleri Kanunu', category: 'Vergi',
    rg_date: '29.05.1981', source_url: 'https://www.mevzuat.gov.tr/mevzuat?MevzuatNo=2464&MevzuatTur=1&MevzuatTertip=5',
    summary: 'Belediyelerin vergi, harç, harcamalara katılma payları ve ücret tarifeleri.',
    articles: [
      ['1', 'Kapsam', `${OZET}\nBu Kanunda yazılı vergi, harç ve harcamalara katılma payları belediyelerce alınır.`],
      ['12', 'İlan ve reklam vergisinin konusu', `${OZET}\nBelediye sınırları içinde yapılan her türlü ilan ve reklamlar ilan ve reklam vergisine tabidir.`],
      ['Mükerrer 44', 'Çevre temizlik vergisi', `${OZET}\nBelediye sınırları ve mücavir alanlar içinde bulunan konut, işyeri ve diğer binalar, belediyenin çevre temizlik hizmetlerinden yararlanması nedeniyle çevre temizlik vergisine tabidir. Konutlar için vergi su tüketimi üzerinden (m³ başına), işyerleri için bina gruplarına göre belirlenen tarifeye göre alınır. Tutarlar her yıl yeniden değerleme oranında artırılır.`],
      ['97', 'Ücret tarifesi', `${OZET}\nBelediyeler, kanunla belirlenmemiş hizmetleri için belediye meclisince belirlenen tarifelere göre ücret alabilir.`],
    ],
  },
  {
    no: '5393', title: 'Belediye Kanunu', short_name: 'Belediye Kanunu', category: 'Belediye',
    rg_date: '13.07.2005', source_url: 'https://www.mevzuat.gov.tr/mevzuat?MevzuatNo=5393&MevzuatTur=1&MevzuatTertip=5',
    summary: 'Belediyenin kuruluşu, organları, görev ve yetkileri, mahalle yönetimi.',
    articles: [
      ['3', 'Tanımlar', `${OZET}\nBelediye: Belde sakinlerinin mahallî müşterek nitelikteki ihtiyaçlarını karşılamak üzere kurulan ve karar organı seçmenler tarafından seçilerek oluşturulan, idarî ve malî özerkliğe sahip kamu tüzel kişisidir.`],
      ['9', 'Mahalle', `${OZET}\nMahalle, belediye meclisinin kararıyla kurulur, kaldırılır, birleştirilir veya adı ve sınırları değiştirilir. Mahalle muhtar ve ihtiyar heyeti tarafından yönetilir.`],
      ['15', 'Belediyenin yetkileri ve imtiyazları', `${OZET}\nBelediye; vergi, resim, harç, katkı ve katılma paylarını tarh, tahakkuk ve tahsil etmek; ücrete tabi hizmetler için ücret tarifesi belirlemek gibi yetkilere sahiptir.`],
    ],
  },
  {
    no: '6360', title: 'On Üç İlde Büyükşehir Belediyesi ve Yirmi Altı İlçe Kurulması ile Bazı Kanun ve Kanun Hükmünde Kararnamelerde Değişiklik Yapılmasına Dair Kanun',
    short_name: 'Büyükşehir (6360) Kanunu', category: 'Belediye', accepted_date: '12.11.2012', rg_date: '06.12.2012', rg_no: '28489',
    source_url: 'https://www.mevzuat.gov.tr/mevzuat?MevzuatNo=6360&MevzuatTur=1&MevzuatTertip=5',
    summary: 'Yeni büyükşehirlerin kurulması; büyükşehir sınırının il mülki sınırı olması, köy ve belde belediyelerinin tüzel kişiliğinin kaldırılıp mahalleye dönüştürülmesi ve geçiş hükümleri.',
    articles: [
      ['1', 'Amaç / kapsam', `${OZET}\nBu Kanunla bazı illerde büyükşehir belediyesi ve yeni ilçeler kurulmuş; büyükşehir belediyesi bulunan illerde köy ve belde belediyelerinin tüzel kişiliği kaldırılarak bağlı oldukları ilçe belediyesine mahalle olarak katılmaları düzenlenmiştir.`],
      ['Geçici 1', 'Geçiş hükümleri', `${OZET}\nTüzel kişiliği kaldırılan köy ve belde belediyelerinin mal, hak, borç ve personelinin devri ile geçiş dönemi işlemleri bu madde ve izleyen geçici maddelerde düzenlenmiştir. Köyden mahalleye dönüşen yerlerde vergi, harç ve ücretlere ilişkin geçiş/muafiyet hükümlerinin tam metni, süresi ve sonraki değişiklikleri resmî metinden kontrol edilmelidir.`],
      ['36', 'Yürürlük', `${OZET}\nKanunun bazı hükümleri yayımı tarihinde, büyükşehir ve köy/belde dönüşümüne ilişkin hükümleri ise ilk mahalli idareler genel seçiminde (30 Mart 2014) yürürlüğe girmiştir.`],
    ],
  },
];

export const NOTES = [
  {
    law: '6360', title: 'Bilgi kartı: Köyden mahalleye dönüşen yerlerde vergi/harç muafiyeti (doğrulanacak)',
    body: `Sık sorulan soru. Cevap verirken şu 5 noktayı mutlaka kontrol et:
1) Dayanak madde ve fıkra (6360 s.K. geçici maddeler + 2464 / 1319 ilgili maddeler)
2) Kimlere uygulanıyor? (tüzel kişiliği kaldırılarak mahalleye dönüşen köyler / kırsal nitelikli mahalleler)
3) Hangi vergi/harç/ücretler kapsamda (emlak vergisi, ÇTV, harçlar, su vb.)
4) Başlangıç tarihi (dönüşümün yürürlüğe girdiği 30.03.2014) ve süre; sonraki kanunlarla yapılan uzatmalar / kalıcı düzenlemeler
5) Şartlar (ör. belediye meclisi kararı, kırsal nitelik tespiti)
→ "Yapay Zekâya Sor" ekranında "Sadece resmî kaynaklar" seçerek güncel durumu kaynaklı olarak araştır.`,
  },
];

export const RATES = [
  [2026, 'Emlak vergisi — mesken', 'emlak.mesken', 0.001, 'binde 1', '1319 s.K. md. 8'],
  [2026, 'Emlak vergisi — diğer binalar', 'emlak.diger_bina', 0.002, 'binde 2', '1319 s.K. md. 8'],
  [2026, 'Emlak vergisi — arsa', 'emlak.arsa', 0.003, 'binde 3', '1319 s.K. md. 18'],
  [2026, 'Emlak vergisi — arazi', 'emlak.arazi', 0.001, 'binde 1', '1319 s.K. md. 18'],
  [2026, 'Emlak vergisi — büyükşehir/mücavir alan artırımı', 'emlak.buyuksehir_artirim', 1.0, '%100 artırımlı', '1319 s.K. md. 8, 18'],
  [2026, 'Yeniden değerleme oranı', 'vuk.yeniden_degerleme', null, '— (GİB tebliğinden girilecek)', '213 s.VUK mükerrer md. 298'],
];

export function seed({ quiet = false } = {}) {
  const d = getDb();
  const log = (...a) => !quiet && console.log(...a);
  d.exec('BEGIN');
  try {
    if (!d.prepare('SELECT COUNT(*) n FROM users').get().n) {
      const ins = d.prepare('INSERT INTO users(username, full_name, password_hash, role) VALUES (?,?,?,?)');
      ins.run('admin', 'Yusuf', hashPassword('admin123'), 'admin');
      ins.run('personel', 'Deneme Personel', hashPassword('personel123'), 'kullanici');
      log('Kullanıcılar: admin / admin123  (yönetici),  personel / personel123');
    }
    for (const L of LAWS) {
      if (d.prepare('SELECT 1 FROM laws WHERE no = ?').get(L.no)) continue;
      const r = d.prepare(`INSERT INTO laws(type,no,title,short_name,category,accepted_date,rg_date,rg_no,source_url,summary,verified)
        VALUES ('Kanun',?,?,?,?,?,?,?,?,?,0)`).run(L.no, L.title, L.short_name, L.category, L.accepted_date || null, L.rg_date || null, L.rg_no || null, L.source_url, L.summary);
      const lawId = Number(r.lastInsertRowid);
      L.articles.forEach(([no, h, body], i) =>
        d.prepare('INSERT INTO articles(law_id, ord, madde_no, heading, body) VALUES (?,?,?,?,?)').run(lawId, i + 1, no, h, body));
      reindexLaw(d, lawId);
      log(`Kanun eklendi: ${L.no} ${L.short_name} (${L.articles.length} madde, DEMO)`);
    }
    if (!d.prepare('SELECT COUNT(*) n FROM notes').get().n) {
      for (const n of NOTES) {
        const law = d.prepare('SELECT id FROM laws WHERE no = ?').get(n.law);
        d.prepare('INSERT INTO notes(law_id, title, body, username) VALUES (?,?,?,?)').run(law?.id ?? null, n.title, n.body, 'admin');
      }
    }
    if (!d.prepare('SELECT COUNT(*) n FROM rates').get().n) {
      const ins = d.prepare('INSERT INTO rates(year, subject, key, value, value_text, legal_basis, verified) VALUES (?,?,?,?,?,?,0)');
      for (const r of RATES) ins.run(...r);
    }
    d.exec('COMMIT');
  } catch (e) { d.exec('ROLLBACK'); throw e; }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) seed();

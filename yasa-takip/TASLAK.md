# Yusuf'un Yasa Takip Otomasyonu — Taslak (v0.1)

> Amaç: Belediyelerden gelen "6360 sayılı Kanun'la köyden mahalleye dönen yerlerde muafiyet nasıl uygulanıyor,
> şartı ne, hangi yıl başladı, bitiş tarihi var mı?" gibi soruları **dakikalar değil saniyeler içinde**,
> **madde numarası ve kaynağıyla birlikte** cevaplayabilmek.

---

## 1. Senin istediklerin (olduğu gibi)

| # | İstek | Taslaktaki karşılığı |
|---|-------|----------------------|
| 1 | Kullanıcı adı / şifre ile giriş | Giriş ekranı, şifreler şifrelenmiş (scrypt) saklanır, 12 saatlik oturum |
| 2 | Tüm kanunları çeksin | `scripts/import-mevzuat.js` → mevzuat.gov.tr'den kanunu madde madde çeker |
| 3 | Arama kısmı, istediği cümleyi arasın | Tam metin arama (Türkçe karakter duyarsız: "muafiyet" = "MUAFİYET" = "muafiyet") |
| 4 | Yasada yazmasa bile yorumlayıp, "bundan dolayı oluyor" desin | **Yapay Zekâya Sor** ekranı: önce kendi kütüphanesinde arar, sonra resmi kaynaklarda (Resmî Gazete, mevzuat.gov.tr, GİB, Danıştay…) internetten araştırır, gerekçeli cevap yazar |
| 5 | Hesaplama nasıl yapılıyor desin | Cevap şablonunda zorunlu "Hesaplama örneği" bölümü + **Hesaplama** ekranı (emlak vergisi vb.) |
| 6 | A'dan Z her şey güncel | Kanun başına "son kontrol" tarihi + güncelleme betiği (günlük çalıştırılabilir) + değişiklik geçmişi |
| 7 | Hazır kitapçık, kanun kitapları tıklanıp okunabilsin | **Kütüphane** ekranı: kategori → kanun → madde madde içindekiler, kanun içinde arama |
| 8 | Program adı | **Yusuf'un Yasa Takip Otomasyonu** |

## 2. Eksiklerini tamamladığım / eklenmesi gerekenler

Bunlar olmazsa program sahada sıkıntı çıkarır:

1. **Kaynak gösterme zorunluluğu** – Yapay zekâ her cevabın altında madde no + link vermek zorunda. Kaynağı olmayan cümle "yorum" diye işaretlenir. (Belediyeye cevap verirken "hangi madde?" sorusu mutlaka gelir.)
2. **Güven etiketi** – Her kanun "✔ Resmî metinle doğrulandı" ya da "⚠ Doğrulanmadı" diye işaretli. Demo verisi ⚠ ile gelir.
3. **Tarih/yürürlük bilgisi** – Kabul tarihi, Resmî Gazete tarihi/sayısı, yürürlük, değişiklik notları her kanunda ayrı alan.
4. **Soru-Cevap Arşivi** – Sorulan her soru ve verilen cevap kaydedilir. Aynı soru başka belediyeden gelince tekrar araştırmaya gerek kalmaz; "Geçmiş" ekranından bulunur.
5. **Kurum içi notlar (şerh)** – Maddeye kendi notunu ekleyebilirsin ("Ankara'da şöyle uygulanıyor", "Bakanlık 2024 yazısı" vb.). Notlar arama ve yapay zekâ cevaplarına da girer.
6. **Oranlar & Tarifeler tablosu** – Emlak vergisi oranları, ÇTV tarifeleri, yeniden değerleme oranı gibi yıllara göre değişen rakamlar ayrı tabloda, yıl yıl tutulur. Admin günceller.
7. **Hesaplama ekranı** – İlk sürümde Emlak Vergisi (bina/arsa/arazi, büyükşehir artırımı, mesken sıfır oran). Sonra ÇTV, ilan-reklam, gecikme zammı eklenebilir.
8. **Roller** – `admin` (kanun ekler, kullanıcı açar, oran günceller) ve `kullanici` (arar, sorar, not alır).
9. **İşlem kaydı** – Kim ne zaman giriş yaptı, ne sordu.
10. **Cevabı kopyala / yazdır** – Belediyeye resmi yazı ya da WhatsApp mesajı olarak gönderilebilecek düz metin.
11. **Uyarı metni** – "Bu cevap bilgilendirme amaçlıdır; resmi görüş değildir" alt notu (hukuki risk için şart).
12. **Yedekleme** – Tüm veri tek dosyada (`data/yasa.db`); dosyayı kopyalamak yedek almaktır.

## 3. Ekranlar

```
┌──────────────────────────────────────────────────────────────┐
│ ⚖ Yusuf'un Yasa Takip Otomasyonu        Yusuf (admin) [Çıkış] │
├──────────┬───────────────────────────────────────────────────┤
│ 🔎 Ara    │  [ 6360 köy muafiyeti şartı ............ ] [Ara]  │
│ 🤖 Sor    │                                                   │
│ 📚 Kütüp. │  Sonuçlar: 6360 s.K. Geçici 2 … 5393 s.K. md 3 …  │
│ 🧮 Hesap  │                                                   │
│ 📊 Oranlar│                                                   │
│ 🕘 Geçmiş │                                                   │
│ ⚙ Yönetim │                                                   │
└──────────┴───────────────────────────────────────────────────┘
```

1. **Giriş** – kullanıcı adı, şifre.
2. **Ara** – tam metin arama; sonuçta kanun adı, madde no, vurgulanmış parça. Tıklayınca kitapçıkta o maddeye gider.
3. **Yapay Zekâya Sor** – serbest soru. Cevap şablonu:
   - **Kısa cevap** (2-3 cümle, belediyeye direkt okunabilir)
   - **Yasal dayanak** (Kanun / madde / fıkra)
   - **Şartlar** (madde madde)
   - **Başlangıç – bitiş tarihi / süre** (varsa; yoksa "süre sınırı yok" ya da "tespit edilemedi")
   - **Hesaplama / uygulama örneği**
   - **Değişiklik geçmişi & dikkat edilecekler**
   - **Kaynaklar** (link)
   - Seçenek: "Sadece resmî kaynaklar" / "Geniş araştırma (yorum, makale dahil)"
4. **Kütüphane (kitapçık)** – Vergi / Belediye / İmar / Mahalli İdareler / Diğer kategorileri; kanuna tıklayınca solda madde listesi, sağda metin, üstte "bu kanunda ara".
5. **Hesaplama** – emlak vergisi.
6. **Oranlar** – yıl, konu, oran, dayanak.
7. **Geçmiş** – sorulan sorular ve cevaplar, arama.
8. **Yönetim** – kullanıcılar, kanun ekle/düzenle, mevzuat.gov.tr'den içe aktar, oran ekle.

## 4. Teknik yapı

| Katman | Seçim | Neden |
|--------|-------|-------|
| Sunucu | Node.js (tek `server.js`, ek çatı yok) | Kurulumu kolay, mevcut projenle aynı dil |
| Veritabanı | SQLite (`node:sqlite`) + FTS5 tam metin arama | Tek dosya, kurulum yok, binlerce maddede milisaniyede arama |
| Yapay zekâ | Claude API (`claude-opus-5-5`) + web araması (resmî alan adlarıyla sınırlanabilir) | Türkçe hukuk metnini iyi yorumlar, kaynak gösterir |
| Arayüz | Tek sayfa HTML/JS, telefon + bilgisayar uyumlu | Ek kurulum yok |
| Veri kaynağı | mevzuat.gov.tr (kanun metni), Resmî Gazete (değişiklik), GİB (tebliğ/özelge) | Resmî kaynak |

### Veri modeli
- `users` – kullanıcı, şifre özeti, rol
- `laws` – tür, no, ad, kategori, kabul tarihi, RG tarih/sayı, kaynak link, doğrulandı mı, son kontrol
- `articles` – kanun, sıra, madde no (8, Geçici 2, Ek 1…), başlık, metin, değişiklik notu
- `articles_fts` – arama dizini (Türkçe normalleştirilmiş)
- `notes` – kurum içi notlar
- `rates` – yıl / konu / oran / dayanak
- `qa_history` – soru, cevap, kaynaklar, kullanıcı
- `audit` – işlem kaydı

## 5. Yol haritası

| Aşama | İçerik | Durum |
|-------|--------|-------|
| 1 | Taslak + çalışan test arayüzü (giriş, arama, kitapçık, YZ'ye sor, hesaplama, oranlar, geçmiş, yönetim) | ✅ bu teslimde |
| 2 | Gerçek kanun metinlerinin içe aktarılması (2464, 1319, 5393, 6360, 5216, 213 VUK, 6183, 3194 …) | Sunucu internete açılınca `npm run import` |
| 3 | Günlük otomatik güncelleme + "bu hafta değişen maddeler" ekranı | |
| 4 | Tebliğ, genelge, Danıştay kararı, GİB özelgesi arşivi | |
| 5 | Belediyelere özel soru formu / WhatsApp'a hazır cevap çıktısı, PDF rapor | |
| 6 | Yayına alma (VPS ya da kurum sunucusu), HTTPS, yedekleme | |

## 6. Bilinmesi gerekenler (dürüst not)

- Yapay zekâ **yanılabilir**. Bu yüzden her cevap kaynak linkiyle gelir ve son kararı sen verirsin.
- Demo verideki madde metinleri **özet/örnektir**, resmî metin değildir (⚠ işaretli). Gerçek kullanımdan önce
  `npm run import` ile mevzuat.gov.tr'den resmî metinleri çekmek gerekir.
- Yapay zekâ özelliği için Anthropic API anahtarı gerekir (`ANTHROPIC_API_KEY`). Anahtar yoksa program yine çalışır,
  "Sor" ekranı sadece yerel kütüphanede bulduğu maddeleri listeler.

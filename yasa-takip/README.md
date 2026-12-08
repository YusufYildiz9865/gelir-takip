# ⚖ Yusuf'un Yasa Takip Otomasyonu

Belediye gelirleri ve mahalli idareler mevzuatı için: **kullanıcı girişli**, **tam metin arama**,
**kanun kitapçığı**, **yapay zekâ destekli yorum** (kaynak göstererek), **hesaplama** ve **soru-cevap arşivi**.

Tasarım ve yol haritası: [TASLAK.md](TASLAK.md)

## Hızlı deneme (kurulumsuz test sürümü)

`dist/index.html` tek dosyalık test sürümüdür: sunucu gerekmez, veriler tarayıcıda saklanır,
internetten kanun çekme ve web araması kapalıdır. Yeniden üretmek için: `npm run build:demo`

## Çalıştırma (sunucu sürümü)

Gerekli: Node.js 22.13 veya üstü.

```bash
cd yasa-takip
npm install
npm start            # http://localhost:3000
```

İlk açılışta örnek veriler yüklenir:

| Kullanıcı | Şifre | Rol |
|-----------|-------|-----|
| `admin` | `admin123` | Yönetici |
| `personel` | `personel123` | Kullanıcı |

> İlk girişten sonra **Hesabım** ekranından şifreleri değiştirin.

## Yapay zekâyı açmak

Sunucuyu başlatmadan önce Anthropic API anahtarını tanımlayın:

```bash
export ANTHROPIC_API_KEY=...      # console.anthropic.com → API Keys
npm start
```

Anahtar yoksa program çalışır; "Yapay zekâya sor" ekranı sadece yerel kütüphanedeki ilgili maddeleri listeler.

## Resmî kanun metinlerini çekmek

Örnek veriler **özet** metinlerdir (⚠ doğrulanmadı işaretli). Resmî metinler için sunucunun
mevzuat.gov.tr'ye erişimi olmalı:

```bash
npm run import              # scripts/import-mevzuat.js içindeki tüm kanunlar
npm run import -- 6360 2464 # sadece seçilenler
```

veya arayüzden **Yönetim → mevzuat.gov.tr'den içe aktar**. Günlük güncelleme için cron:
`0 6 * * * cd /yol/yasa-takip && npm run import`

## Test

```bash
npm test
```

## Ayarlar (ortam değişkenleri)

| Değişken | Açıklama |
|----------|----------|
| `PORT` | Sunucu portu (varsayılan 3000) |
| `ANTHROPIC_API_KEY` | Yapay zekâ için API anahtarı |
| `YASA_MODEL` | Model (varsayılan `claude-opus-5-5`) |
| `YASA_DB` | Veritabanı dosyası (varsayılan `data/yasa.db`) |
| `AUTH_SECRET` | Oturum imza anahtarı (yoksa otomatik üretilir) |

Yedek almak için `data/yasa.db` dosyasını kopyalamanız yeterlidir.

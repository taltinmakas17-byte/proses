# Proses Defteri: kurulum

Proses Defteri bir PWA (Progressive Web App). Bir web adresinden açılıyor ve oradan telefona ya da bilgisayara uygulama olarak kuruluyor. Mağaza gerekmiyor. Kurulduktan sonra internetsiz de çalışıyor. Veriler yalnızca o cihazda saklanıyor, hiçbir sunucuya gitmiyor.

## 1. Bir kere yayınla (5 dakika)

Uygulamanın kurulabilmesi için klasörün **HTTPS** bir adreste durması gerekiyor. Ücretsiz iki yol var.

**A) GitHub Pages (kalıcı, önerilen)**
1. github.com'da yeni bir repo aç, örneğin `proses-defteri` (Public).
2. "Add file → Upload files" ile bu klasördeki her şeyi yükle (`index.html`, `app.js`, `sw.js`, `manifest.webmanifest`, `icons/` klasörü).
3. Settings → Pages → Source: "Deploy from a branch", Branch: `main` / `(root)` → Save.
4. 1–2 dakika sonra adres hazır: `https://<kullanıcı-adın>.github.io/proses-defteri/`

**B) Netlify Drop (en hızlısı)**
1. app.netlify.com/drop adresini aç.
2. Bu klasörü sürükleyip bırak. Adres hemen oluşur.
3. Sitenin silinmemesi için ücretsiz hesap açıp siteyi hesabına bağla.

Yayınladığın adres herkese açık olur, ama yayınlanan şey sadece boş uygulama. Kimsenin verisi o adreste durmaz; her kişinin verisi kendi cihazında kalır.

## 2. Cihazlara kur

Adresi ekip arkadaşlarına gönder. Her biri kendi cihazında şöyle kurar:

- **iPhone / iPad:** Adresi **Safari**'de aç → Paylaş düğmesi → **Ana Ekrana Ekle**
- **Android:** Chrome'da aç → menü (⋮) → **Uygulamayı yükle** ya da **Ana ekrana ekle**
- **Windows / Mac / Linux (Chrome, Edge):** Adres çubuğunun sağındaki kurulum simgesi ya da sayfadaki **Uygulamayı kur** düğmesi
- **Mac (Safari):** Dosya → **Dock'a Ekle**

İlk açılışta Ayarlar'dan adını gir. Yeni numune ve adımlarda sorumlu/operatör olarak bu ad kullanılır.

## 3. Ekip içinde paylaşım

- Numuneyi açıp **Paylaş**'a bas. Telefonda WhatsApp, e-posta gibi paylaşım menüsü açılır, bilgisayarda `.json` dosyası iner.
- Karşı taraf **İçe aktar** ile dosyayı seçer. Numune, adımları ve fotoğraflarıyla birlikte onun defterine eklenir.
- Aynı numune tekrar gönderilirse daha yeni olan sürüm eskisinin yerine geçer. Hiçbir kayıt kendiliğinden silinmez.

## SPL kalibrasyon sekmesi

**Kalibrasyon** sekmesinde her FE-SPL kalibrasyon denemesi ayrı kayıt olarak tutulur: ortam şartları (sıcaklık, nem, ortam, basınç), uç ID, bias, akım setpoint, yazım hızı, doz, ölçülen hat genişliği, sonuç ve SEM/AFM görüntüleri. Doz, akım ve hızdan otomatik hesaplanır: doz [nC/cm] = 10 × I [pA] / v [µm/s]. İstenirse elle değiştirilebilir. Kayıt bir numuneye bağlanabilir. Doz–hat genişliği grafiği numune ve uca göre filtrelenebilir. Tablo CSV olarak indirilebilir.

## Matris kalibrasyon ve SPL log book

- **SPL kalibrasyon → + Kalibrasyon ekle → Matris**: 1×1'den 10×10'a kadar doz matrisi. Satırlarda ve sütunlarda değişecek parametreyi (bias, akım setpoint, yazım hızı) seç, başlangıç ve adım değerlerini gir, "Matrisi bu değerlerle doldur"a bas. Her hücre ayrıca düzenlenebilir. "Sonuçlar" görünümünde her hücreye hat genişliği ve sonuç girilir. Matris hücreleri grafikte kare olarak görünür.
- Akım setpoint her yerde negatif kaydedilir (20 yazılırsa −20 olur). Doz = 10 × |I| [pA] / v [µm/s] nC/cm.
- **SPL log book**: Tüm SPL kalibrasyonları ve "FE-SPL yazım" proses adımları, gün gün defter düzeninde. Uç, numune ve türe göre filtrelenebilir, "Yazdır / PDF" ile çıktısı alınabilir.

## Google Drive senkronu

Ayarlar → **Google Drive'a bağlan**. Bağlanınca her değişiklik birkaç saniye içinde kişinin kendi Google Drive'ındaki gizli uygulama klasörüne (appDataFolder) yedeklenir. Aynı Google hesabıyla bağlanan telefon ve bilgisayarlar birbiriyle senkron olur. Uygulama Drive'daki diğer dosyaları göremez. Kullanılan izin `drive.appdata` (hassas olmayan izin).

- Google oturumu yaklaşık bir saat geçerli. Süresi dolunca üstteki **Drive** düğmesi "senkronize et" olur, dokunmak yeterli.
- Aynı kayıt iki cihazda değiştirilirse en son değiştirilen sürüm kalır. Silinen kayıtlar diğer cihazlardan da silinir.
- Google Client ID `config.js` dosyasında. Google Cloud'da yetkili kaynaklar (Authorized JavaScript origins) listesinde `https://taltinmakas17-byte.github.io` olmalı.

## 4. Yedek

Veriler sadece cihazda durduğu için, tarayıcı verisi silinirse ya da cihaz kaybolursa veriler de gider.

- **Yedek al → Tam yedek · JSON** ile düzenli yedek al ve dosyayı Drive, OneDrive ya da benzeri bir yere koy. Uygulama 14 günden eski yedeklerde hatırlatma gösterir.
- Yeni bir cihazda: uygulamayı kur → **İçe aktar** → yedek dosyasını seç.
- Ayarlar'daki **Verileri kalıcı olarak sakla** düğmesi, tarayıcının yer açmak için verileri silmesini engeller. Özellikle iPhone'da uygulamayı ana ekrana kurmak bu açıdan önemli.

## Güncelleme yayınlamak

Her yeni sürümde üç yer aynı anda değişir: `app.js` içindeki `VERSION`, `version.json` ve `sw.js` içindeki `CACHE` adı. Dosyalar GitHub'a yüklendikten birkaç dakika sonra, uygulamayı açan herkes üstte "Yeni sürüm hazır" uyarısı görür ve **Yenile**'ye basar. Veriler etkilenmez.

## Claude'daki eski defterden taşıma

Claude içindeki Proses Defteri sayfasında **Yedek al → Tam yedek · JSON** ile dosyayı indir, sonra bu uygulamada **İçe aktar** ile yükle. Numuneler ve adımlar taşınır. O sayfaya yüklenmiş fotoğraflar taşınmaz, onları yeniden eklemen gerekir.

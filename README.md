# Arama Kayıt

Supabase + HTML/CSS/vanilla JS (ek kütüphane yok, `supabase-js` bağlantısı hariç). Türkçe arayüz, yalnızca masaüstü.
**Depoya `.env`, gizli anahtar ya da `service_role` anahtarı yüklenmez.**

## Kapsam
- Her kullanıcı giriş yapar; kayıtlar ortak listede toplanır.
- Alanlar: Aranma Saati, Arayan Dahili, Arayan Birim/Kişi, Aranma Konusu.
- Düzenleme/silme: kaydı giren kişi ve admin.
- Hesapları yalnızca admin açar.
- Rehber (admin): birim/kişi adları ve bunlara bağlı dahililer; dahili yazılınca ad önerilir.
- Excel dışa aktarma herkese; Günü Kapat yalnızca admine açık.
- Yeni kayıtlar listeye mümkünse anında düşer.

## Tarayıcı depolaması
- `localStorage`'a hiçbir şey kaydedilmez. Tüm veriler Supabase'de durur.
- Oturum `sessionStorage`'da tutulur (`createClient` içinde `auth.storage: sessionStorage`); sekme kapanınca silinir.
- Ekranda "Çıkış yap" düğmesi bulunur.

## Kurulum planı (her şey sıfırdan)
- [x] 1. Supabase projesi, sign up ve anonim giriş kapalı, ilk admin hesabı
- [x] 2. Tablolar ve yetkiler (RLS)
- [x] 3. Giriş ekranı ve kayıt listesi
- [x] 4. Listeye anında düşme (Realtime), düzenleme/silme
- [x] 5. Yayınlama ve sürüm kontrolü (`update.js`, `version.json`)

## Sürüm kuralı (her yayında)
Tarayıcı eski dosyayı önbellekten kullanabilir; bu yüzden:

1. Değişen her JS/CSS dosyasının `?v=N` numarası artar. Dosyayı yükleyen dosya da değiştiyse onunki de artar.
2. Tarayıcıya yüklenen bir dosya değiştiyse build artar: sayfadaki `APP_BUILD` ve `version.json` içindeki `build` aynı sayı olur.
3. Aynı build ile iki kez yayın yapılmaz, build düşürülmez. Geri alma da yeni build ile yayınlanır.
4. Açık sayfa `version.json`'u düzenli kontrol eder, yeni build varsa "Yeni sürüm hazır" penceresi gösterir.
5. Yayından sonra `version.json` açılıp build doğrulanır.

## Kararlar
- Barındırma: GitHub Pages.
- Klasör yapısı: `index.html`, `css/`, `js/` (`js/vendor/` içinde supabase-js 2.120.0), `update.js`, `version.json`, `.nojekyll`.
- Yeni hesaplar Supabase panelinden açılır.

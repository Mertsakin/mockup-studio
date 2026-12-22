# Shotlight stüdyosu · denetim (Faz 1)

22 Aralık 2026, `main` @ `d917727`. Bu fazda uygulama kodu değiştirilmedi. Eklenenler: bu dosya ve `audit-shots/denetim/`.

**Nasıl ölçüldü:** Apple M1 Pro, headless Chromium (Metal), temiz tarayıcı profili. 8 cihaz tipi hızlı kalitede (46 görüntü), 5 cihaz fotoğraf kalitesinde (16 görüntü) çekildi. Boş kartta görsel yükleme, öneri seçme ve dışa aktarma adımları uçtan uca denendi.

> **Gerçek cihaz fotoğrafıyla karşılaştırma yapılamadı.** `reference/` klasörü yok. Gerçekçilik bulguları gerçek dünya bilgisine, piksel ölçümüne ve iki kalitenin birbiriyle karşılaştırılmasına dayanıyor. Gereken fotoğraflar en altta.

## Karar

**Güçlü yanlar**
- **Dışa aktarım sağlam:** 3072×3840 PNG hızlı kalitede 1,1 sn. Kenarlar temiz, düz fon rengi birebir, canlı görüntü ile çıktı neredeyse aynı (ortalama fark 1,6/255).
- **Hız iyi:** yörünge 60 fps; açılışta 0,56 MB (gzip); yüklenen görselden 0,2 sn sonra dört hazır öneri.
- **Özellik kapsamı geniş:** artboard'lar, zaman çizelgesi, sıra, video, gömme, mağaza seti, yerelleştirme.

**Ürünü en çok geri tutan şey özellik eksiği değil, varsayılan görüntünün inandırıcılığı.** Üç temel sorun var:
1. Dizüstü ve monitör masada durmuyor, arka kenarı havada.
2. Yüklenen ekran görüntüsünün renkleri iki kalitede de değişiyor.
3. Varsayılan koyu metal, formu okunmayan siyah bir lekeye dönüyor.

Bunlara İngilizce arayüzde Türkçe örnek içerik ekleniyor. Dünya geneline satılan bir araçta ilk izlenimi bu bozuyor.

## Bulgular

Etki 1–5 (5 en yüksek). Emek: S yarım güne kadar, M 1–3 gün, L daha uzun (bir geliştiricinin çalışma süresi olarak kaba tahmin).

### Gerçekçilik

| # | Bulgu | Kanıt | Etki | Emek | Öneri |
|---|---|---|---|---|---|
| G1 | **Cihazlar zeminde durmuyor.** Eğim kamerayı kaldırmıyor, cihazı düz zeminin üstünde deviriyor. Kamera hep yatay bakıyor. | [transform.js:60](src/render/transform.js:60), [:67](src/render/transform.js:67), [:85](src/render/transform.js:85); açı [constants.js:2](src/state/constants.js:2). Varsayılan sahnede tabanın zeminden yüksekliği: dizüstü 0,4–5,5 cm, monitör 0–1,5 cm, telefon ve tablet en çok 0,1 cm. [Dizüstü](audit-shots/denetim/dizustu-hizli.jpg), [monitör](audit-shots/denetim/monitor-hizli.jpg). Fotoğraf kalitesinde de aynı; `studio` ve `desk` şablonlarında da görülüyor. | 5 | M–L | Stüdyo ortamında gerçek kamera yüksekliği: zemin, duvar ve yol izleyici diski kamerayla tutarlı kalsın. Eski belgeler bir işaretle bugünkü görünümünü korusun. |
| G2 | **Koyu metalin formu kayboluyor.** Kenar ışığı yok, yüzey düz siyah. Fotoğraf kalitesinde laciverte kayıyor. | Grafit `#2b2f36` (43,47,54) dizüstü kapağı: hızlı 6,8,13; fotoğraf 9,17,39. Stüdyo ışığında da siyah, gümüş ise düzgün. [Işık × renk](audit-shots/denetim/isik-renk.jpg). Malzeme: [materials.js](src/devices/materials.js) `anodized`. | 5 | M | Yansıma ortamına arka ve üst kenarda geniş, yumuşak paneller; koyu metalin taban rengi ve pürüzlülüğü yeniden ayarlansın. İki kalite birlikte kalibre edilsin. |
| G3 | **Temas gölgesi cihazın dışına taşıyor.** Telefonun iki yanında koyu "kanat", yarı açık katlanabilirin ve monitör tabanının altında ince çizgi. Fotoğraf kalitesinde yok. | Düzlem cihazdan 1,3 kat geniş: [phone.js:29](src/devices/phone.js:29); ayrıca [tablet.js:30](src/devices/tablet.js:30), [foldable.js:84](src/devices/foldable.js:84), [monitor.js:25](src/devices/monitor.js:25). [İlk dışa aktarım](audit-shots/denetim/ilk-disa-aktarim-en.jpg), [telefon](audit-shots/denetim/telefon-hizli.jpg). | 4 | S | Gölge gerçek temas izine göre çizilsin, kenarda hızla sönsün; ölçü olarak fotoğraf kalitesi alınsın. |
| G4 | **Yakın çekimde kamera zayıf.** Lens düz halka dokusu, derinlik ve cam yok; flaş düz beyaz disk; kasa pahında kumlu parlama. | [geometry.js](src/devices/geometry.js) `lens()`. [Yakın kırpmalar](audit-shots/denetim/yakin-kirpma-hizli-foto.jpg). | 3 | M | İç içe halkalar, kubbeli cam, kaplama yansıması, dokulu flaş. Jenerik kalacak. |
| G5 | **Hızlı ve fotoğraf farklı ürün gibi.** Tuşlar hızlıda açık gri, fotoğrafta koyu; kasa rengi ve gölge de farklı. | [Fotoğraf seti](audit-shots/denetim/fotograf-kalitesi.jpg) ile hızlı setler. | 3 | M | G2, G3 ve E1 ile birlikte ele alınsın; ayrıca iş açılmasın. |

### Dışa aktarım

| # | Bulgu | Kanıt | Etki | Emek | Öneri |
|---|---|---|---|---|---|
| E1 | **Ekran görüntüsünün rengi değişiyor.** Hızlıda siyah griye çıkıyor, açık gri sayfa beyazla birleşiyor. Fotoğrafta beyaz griye iniyor. | Aşağıdaki tablo. Hızlı: parlama katmanı [materials.js:17](src/devices/materials.js:17). Fotoğraf: ekran kazancı ve ton eşleme [pathtrace.js:197](src/render/pathtrace.js:197), [:424](src/render/pathtrace.js:424). | 5 | M | Yansıma ekranın tamamına eşit eklenmesin, yalnızca gerçek parlamada görünsün. Fotoğrafta ekran için ters ton eşleme uygulansın. Hedef: parlama dışında kanal farkı en çok 4. |
| E2 | **Fotoğraf kalitesinde şeffaf PNG'nin kenarı açık gri.** Koyu sayfada kesik bir hale görünüyor. Hızlıda temiz. | [Kenar, sol foto / sağ hızlı, 12×](audit-shots/denetim/seffaf-kenar-foto-hizli.jpg) | 4 | S–M | Kenar rengi cihazdan gelsin, boşluğun rengi karışmasın. Neden henüz kesin değil. |
| E3 | **Fotoğraf 3840'ta kenar ve metin biraz pürüzlü.** Süre 50,3 sn, arayüz "yaklaşık 35 sn" diyor. | [Yakın kırpmalar](audit-shots/denetim/yakin-kirpma-hizli-foto.jpg); metin `index.html:18` | 3 | M | Büyük boyutta daha uzun süre seçeneği ve doğru süre bilgisi. |
| E4 | **Önerilen sahne sormadan JPG 1920 çıkıyor.** Tuvalde ise 3840 × 2160 yazıyor. | Akış testi; şablon dosyaları `"format":"jpg"` taşıyor ([build.mjs:23](tools/templates/build.mjs:23), [:62](tools/templates/build.mjs:62)). | 2 | S | Şablonlar PNG ve en yüksek boyutla kaydedilsin. |
| E5 | Gradyanda hafif bantlanma. | Aynı değerde en uzun dizi: hızlı 23 px, fotoğraf 67 px. | 1 | S | Çok hafif gren (dither). |

Telefon ekranındaki düz renkler (kırmızı, yeşil, mavi):

| Kaynak | Hızlı (varsayılan yansıma) | Fotoğraf |
|---|---|---|
| `#000000` 0,0,0 | 20,21,22 | 4,6,8 |
| `#ffffff` 255,255,255 | 255,255,255 | **236,236,236** |
| `#f4f5f7` 244,245,247 | **255,255,255** | 229,230,231 |
| `#808080` 128,128,128 | 145,145,148 | 114,114,114 |
| `#0a66ff` 10,102,255 | 25,117,255 | 21,96,237 |
| `#1a1a2e` 26,26,46 | 39,40,60 | 12,14,38 |

Hızlı kalitede ekran yansıması %0 yapılınca fark en çok 4'e iniyor. Yani neden yansıma katmanı.

### Performans

| # | Bulgu | Kanıt | Etki | Emek | Öneri |
|---|---|---|---|---|---|
| P1 | **Dizüstü her yeniden kurulduğunda GPU belleği sızıyor.** | 20 yeniden kurmada doku sayısı 19 → 39, her biri yaklaşık 33 MB. Tuş yazısının malzemesi [keyboard.js:47](src/devices/keyboard.js:47), temizlenen listede değil: [runtime.js:45](src/devices/runtime.js:45). | 3 | S | Doku ve malzeme temizlensin ya da klavye dokusu ortak kullanılsın. |
| P2 | Hız ve açılış iyi, acil iş yok. | Yörünge 60 fps (p95 17 ms). Karşılama kartı 0,7 sn; 9 Mbit ve 4× yavaş işlemcide 2,0 sn. | – | – | Faz 2'de taban çizgisi bu değerler. |

### Kullanım

| # | Bulgu | Kanıt | Etki | Emek | Öneri |
|---|---|---|---|---|---|
| K1 | **İngilizce arayüzde Türkçe içerik.** Şablon başlıkları ve katman adları, dizüstünün Türkçe Q klavyesi, tarayıcıda `siteadi.com`. | [İlk öneriler](audit-shots/denetim/ilk-oneriler-en.png); [specs.mjs:36](tools/templates/specs.mjs:36), [keyboard.js:8](src/devices/keyboard.js:8), [state.js:11](src/state/state.js:11) | 5 | S–M | Şablonlar iki dilde; klavye varsayılanı ABD düzeni, Türkçe seçenek olarak kalsın; adres nötr olsun. |
| K2 | **Geniş cihazlar kareyi doldurmuyor.** | 4:5 karede dizüstü genişliğin %74'ünü, yüksekliğin %45'ini kaplıyor. Kadraj sınır küresine göre: [transform.js:55](src/render/transform.js:55). | 3 | M | Kadraj cihazın ekrandaki izine göre hesaplansın; yalnızca yeni sahnelerde. |
| K3 | **Telefonda üst bar taşıyor.** Özellikler çekmecesi sağdan kesiliyor, mesaj balonu dışa aktarma ipucunun üstüne biniyor. | 390 px ekranda sayfa 420 px; 44 px'ten küçük 23 denetim. [Mobil](audit-shots/denetim/mobil.jpg); [style.css:405](src/style.css:405) | 3 | S | Üst bar daraltılsın, çekmece ekrana sığsın, balon yer değiştirsin. |
| K4 | Cihaz tipi ızgarasında 9 ikonun adı görünmüyor, yalnızca ipucunda. | Özellikler paneli | 2 | S | Seçili tipin adı ızgaranın üstünde yazsın. |

### Kod ve ürün

| # | Bulgu | Kanıt | Etki | Emek | Öneri |
|---|---|---|---|---|---|
| C1 | **Otomatik güvence yok.** Görüntü bozulmasını yakalayan test ve CI yok; E1 ve P1 bu yüzden fark edilmemiş olabilir. | `.github` yok; testler elle çalıştırılan betikler. | 3 | M | Renk karesi, bellek ve birkaç referans sahne testi; ücretsiz sınırlar içinde CI. |
| C2 | **Sunum testi kararsız.** Her çalıştırmada başka adımda düşüyor. | [test-present.mjs](tools/sequence/test-present.mjs); büyük olasılıkla zamanlama, kök neden doğrulanmadı. | 2 | S | Sabit bekleme yerine duruma göre bekleme; gerçek hataysa düzeltme. |
| C3 | Cihaz tipi adları birçok dosyada elle karşılaştırılıyor. | 11 dosyada `type==='…'` | 2 | M | Özellikler `TYPES` tablosuna taşınsın; yeni cihaz eklenirken yapılsın. |
| C4 | **Yayındaki stüdyoda siteden ekran görüntüsü alma yok**, çünkü servis kurulmadı. | `TODO.md:81`, `docs/yakalama-servisi.md` | 4 | M | Ücretli sunucu gerektirebilir, karar senin. |

**Geçen denetimler:** `check`, üretim derlemesi, `i18n:test`, `timeline:test`, `locale:test`, `sequence:test` (MP4 dahil), `test-recents`.
**Düşen:** `test-present` (C2).

## İlk 10 iyileştirme, yapacağım sırayla

| Sıra | İş | Bulgu | Etki | Emek |
|---|---|---|---|---|
| 1 | Ekran görüntüsü renkleri iki kalitede de doğru | E1 | 5 | M |
| 2 | Cihazlar zeminde dursun (gerçek kamera yüksekliği) | G1 | 5 | M–L |
| 3 | Koyu metalde kenar ışığı ve okunur form | G2 | 5 | M |
| 4 | Temas gölgesi cihazın izine otursun | G3 | 4 | S |
| 5 | İngilizce örnek içerik, ABD klavyesi, nötr adres; şablonlar PNG | K1, E4 | 5 | S–M |
| 6 | Fotoğraf kalitesinde şeffaf PNG'nin temiz kenarı | E2 | 4 | S–M |
| 7 | Dizüstü bellek sızıntısı | P1 | 3 | S |
| 8 | Renk, bellek ve referans sahne testleri; sunum testi | C1, C2 | 3 | M |
| 9 | Geniş cihazlarda dolu kadraj; telefonda üst bar | K2, K3 | 3 | M |
| 10 | Kamera lensi, flaş ve pah ayrıntısı | G4 | 3 | M |

Renk ilk sırada, çünkü sınırları belli, ölçülebilir ve her çıktıyı etkiliyor. 2 numara en görünür kazanç, ama en riskli iş: önce prototip ve önce/sonra gösteririm. Şablon küçük resimleri 1–5 bittikten sonra bir kez yeniden üretilmeli.

## TODO.md'den bırakılacak ya da ertelenecekler

| Madde | Öneri | Neden |
|---|---|---|
| WebGPU yol izleyici | Bırak | Sorun hız değil, renk ve ışık doğruluğu. |
| Blender modelleri | Bırak | TODO'daki kendi koşulu "yalnızca yakın çekim kazancı görülürse"; 10 numara daha ucuz. |
| Yapay zekâ ile sahne | Ertele | Varsayılan sahne inandırıcı olmadan kötü sonucu çoğaltır. |
| Dokulu zemin ve aksesuarlar | Ertele | G1 bitmeden doku, havada duran cihazı daha belirgin yapar. |
| Bulutta render | Ertele | Ücretli altyapı; yerel dışa aktarım yeterli. |
| Ekip özellikleri, barındırılan gömme 2. aşama, yaşayan mockup | Ertele | Önce tek kullanıcının ilk çıktısı satılabilir olmalı. |
| `SCREEN_GLOW` ve ortam ayarı, eğik açıda solan ekran, lens ayrıntısı (v2) | **Öne al** | 1, 3 ve 10 numaranın parçası. |

## Doğrulanmayanlar

- Gerçek cihaz fotoğrafıyla karşılaştırma (fotoğraf yok).
- Safari, Firefox, gerçek telefonlar, zayıf ekran kartları.
- GIF ve WebM, fotoğraf kalitesinde video, müzik, ekran videosu çözme testleri.
- Hesaplar ve bulut (Docker gerekiyor), yakalama servisi, gömme testleri.
- GLB içe aktarma ve "Kendi çerçeven".
- Tarayıcı ve sayfa cihazlarının fotoğraf kalitesi; katlanabilirlerden yalnızca geniş olan bu kalitede denendi.
- Katlanabilirin açıkken arkası: o çekim yanlışlıkla kapalı hâli gösterdi. Dizüstü kenar yakın çekimi de hedefi tam tutturamadı.

## Gereken referans fotoğraflar (`reference/`)

Marka önemli değil, jenerik kalınacak. Tercihen mat bir masada, üstten yumuşak ışıkla, hem koyu hem gümüş renkte:

1. **Telefon:** ön, dörtte üç, yan, arka; kamera ve flaş yakın çekimi; dik dururken masaya değdiği yer.
2. **Dizüstü (açık):** dörtte üç, yan, arka; klavye ve kenar yakın çekimi.
3. **Tablet:** ön, dörtte üç, yan, arka.
4. **Monitör:** ön, yan, arka; ayağın masaya değdiği yer.
5. **Katlanabilir:** açık, yarı açık, kapalı; menteşe yakın çekimi.
6. **Açık bir ekran:** beyaz sayfa gösterirken önden ve eğik açıdan (renk ve yansıma için).

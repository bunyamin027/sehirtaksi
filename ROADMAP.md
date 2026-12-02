# Şehir Taksi — Yol Haritası

Gerçek şehir haritasında (OpenStreetMap) sokak sokak sürülen 3D taksi oyunu.
**Hedef:** Tüm Türkiye verisini bir kez indirmek, aynı veri hattıyla şehir şehir paket üretmek. **1. şehir: Gaziantep.**
Proje klasörü: `/Users/teknopark/Desktop/mobil/11-citytaxi`

---

## 0. Temel kararlar

| Konu | Karar | Neden |
|---|---|---|
| Motor | **Three.js + TypeScript + Vite** | Önizleme videosu zaten Three.js ile yazıldı (`sehir_taksi_prototip.zip`). Unity yok, zayıf bilgisayarda rahat çalışır, ücretsiz. |
| Mobil paketleme | **Capacitor** (iOS + Android) | Web oyununu tek kod tabanıyla App Store / Play Store'a taşır. Flutter'a gerek yok. |
| Harita verisi | **OpenStreetMap, Geofabrik `turkey-latest.osm.pbf`** | Ücretsiz. Google Maps 3D verisi oyunda kullanılamaz (lisans ve ücret). |
| Veri işleme | **osmium-tool** (Homebrew) + **Python** betikleri | `osmium extract` 655 MB'lık Türkiye dosyasından şehri saniyeler içinde keser. |
| Şehir paketi | 512 m'lik **karolar (tile)**, şehir başına ayrı klasör | Oyun sadece yakındaki karoları yükler. Böylece tüm şehir sürülebilir olur ama telefon zorlanmaz. |
| Gelir | Ödüllü reklam (AdMob) + mağaza IAP (RevenueCat) | Oyun için uygun model. Hard paywall bu oyuna uymaz. |
| Lisans | Ayarlar/künye ekranında **"© OpenStreetMap katkıcıları"** | ODbL lisansının zorunlu şartı. |

---

## Faz 0 — Kurulum (1 gün)

- [ ] `brew install osmium-tool node python@3.12`
- [ ] Türkiye dosyasını tamamla. Yarım dosya `data/raw/turkey-latest.osm.pbf.part` olarak duruyor (~337 / 655 MB), kaldığı yerden devam eder:
  ```bash
  cd data/raw
  curl -L -C - -o turkey-latest.osm.pbf.part https://download.geofabrik.de/europe/turkey-latest.osm.pbf
  mv turkey-latest.osm.pbf.part turkey-latest.osm.pbf
  osmium fileinfo turkey-latest.osm.pbf   # dosya sağlam mı kontrol
  ```
- [ ] Vite + TypeScript + Three.js projesi, `git init`, `.gitignore` (`data/raw/`, `data/work/`, `node_modules/`)
- [ ] `CLAUDE.md`: proje kuralları (bu dosyaya referans, klasör yapısı, komutlar)
- [ ] Önizleme zip'ini aç, `reference/preview/` altına koy. Taksi modeli, HUD, hız göstergesi, mini harita ve şehir seçimi buradan taşınacak.

**Klasör yapısı**
```
11-citytaxi/
  data/raw/            # turkey-latest.osm.pbf (git dışı)
  data/work/           # ara çıktılar (git dışı)
  pipeline/            # Python: extract → build → tile
  public/cities/gaziantep/   # oyunun okuduğu paket (manifest + karolar)
  src/
    world/   # karo yükleme, yol/bina mesh üretimi
    car/     # araç fiziği, kamera, kontroller
    game/    # görevler, para, rota (A*)
    ui/      # HUD, menüler
  reference/preview/   # önizleme videosu kodu
```

---

## Faz 1 — Veri hattı: Gaziantep (3–4 gün)

**Kapsam:** Şahinbey + Şehitkamil kentsel alanı (il sınırı değil; köyler 2. adımda).

1. **Kes:** `osmium extract` ile Gaziantep merkez sınırı (Şahinbey/Şehitkamil ilçe ilişkilerinden poligon) → `data/work/gaziantep.osm.pbf`
2. **Süz:** `osmium tags-filter`: `highway`, `building`, `landuse`, `leisure`, `natural=water`, `historic`, `tourism`, `amenity`, `shop=mall`
3. **Kur (Python + pyosmium):**
   - Koordinatları yerel metreye çevir (merkez: Gaziantep Kalesi)
   - **Yol grafiği:** yolları kavşaklarda böl. Düğüm, kenar, `oneway`, şerit sayısı, yol sınıfı → genişlik
   - **Binalar:** taban poligonu + yükseklik (`height` → `building:levels × 3.1 m` → yoksa alana göre tahmin)
   - **Alanlar:** park, yeşil alan, su
   - **Yolcu noktaları (POI):** adı olan müze, hastane, AVM, okul, cami, çarşı. Her biri en yakın yol düğümüne bağlanır
4. **Karola:** 512 m ızgara. Her karo kompakt binary dosya (`.bin`, Float32/Uint16, gzip). Bir de `manifest.json` (sınırlar, karo listesi, POI'ler, yol grafiği)
5. **Doğrula:** `pipeline/preview.html` sayfası tüm paketi 2D olarak çizer. Yollar, binalar ve POI'ler gözle kontrol edilir.

**Bitti sayılır:** Paket < 40 MB. Kale, Zeugma Müzesi, Bakırcılar Çarşısı, Forum AVM gibi yerler POI listesinde. Tek komut: `python pipeline/build_city.py gaziantep`

---

## Faz 2 — Sürülebilir şehir (1 hafta)

- [ ] Karo yükleyici: araca 1,5 km içindeki karoları yükle, uzaklaşanları boşalt (Web Worker'da parse)
- [ ] Mesh üretimi: yollar (şerit çizgileri dahil), duvarlar pencere dokusuyla, çatı + su deposu ve güneş paneli (önizlemedeki gibi), ağaç (instanced)
- [ ] Önemli yapılar için elle low-poly modeller: Kale (höyük + burçlar), Zeugma, camiler (kubbe + minare)
- [ ] Araç fiziği (arcade): gaz, fren, direksiyon, yol dışı yavaşlama, bina ve araç çarpışması (ızgara üzerinde 2D çarpışma)
- [ ] Takip kamerası + üstten kamera geçişi
- [ ] Kontroller: klavye (masaüstü test) ve dokunmatik (direksiyon butonları, gaz/fren pedalları)
- [ ] HUD: hız göstergesi, mini harita (önizlemeden)

**Bitti sayılır:** Gaziantep'in tamamında takılmadan sürülüyor. Orta seviye Android telefonda 50+ FPS.

---

## Faz 3 — Taksi oynanışı (1 hafta)

- [ ] Görev döngüsü: bildirim → yolcuyu al (yaklaş + dur) → hedefe götür → ödeme
- [ ] Rota: yol grafiğinde A*, tek yönlere uyar. GPS çizgisi mini haritada ve yolda
- [ ] Ücret: mesafe + süre bonusu. Yıldız: zaman, hasar, kural ihlali
- [ ] Para, seviye, kayıt (localStorage → sonra Capacitor Preferences)
- [ ] Görev tipleri: normal, acil (×2), VIP (×3), havalimanı

**Bitti sayılır:** 10 dakikalık oturum gerçek bir oyun gibi hissettiriyor (iç test).

---

## Faz 4 — Canlı şehir (1 hafta)

- [ ] Trafik yapay zekâsı: yol grafiğinde dolaşan araçlar, kavşakta yavaşlama
- [ ] Durakta bekleyen yolcu figürü, yayalar (basit)
- [ ] Gün/gece döngüsü, farlar, sokak lambaları
- [ ] Ses: motor, korna, ortam sesi (ücretsiz CC0 kaynaklar)

---

## Faz 5 — Ekonomi ve gelir (1 hafta)

- [ ] Garaj: yeni taksiler, renk ve kaplamalar, motor/fren yükseltmeleri
- [ ] Günlük görevler, seri ödülleri
- [ ] **Ödüllü reklam** (AdMob, Capacitor eklentisi): ücreti ikiye katla, görevi tekrar dene
- [ ] **IAP** (RevenueCat): para paketleri, reklamsız, özel taksi
- [ ] **Yerel bildirim:** "Bakırcılar Çarşısı'nda yolcu bekliyor" (geri çağırma)

---

## Faz 6 — Mobil yayın: Gaziantep (1 hafta)

- [ ] Capacitor iOS + Android build, simgeler, açılış ekranı
- [ ] Performans turu: draw call, doku boyutu, LOD, karo önbelleği
- [ ] Künye ekranı: OSM atfı, gizlilik `kahramanapp.com/privacy`
- [ ] Mağaza materyali: önizleme videosu (yüzsüz, sesli anlatım yok), ekran görüntüleri
- [ ] Yayıncı: **Kahramanapp**. Önce TR'de sessiz lansman, sonra metrikler (D1/D7 tutunma, oturum süresi, reklam izleme)

---

## Faz 7 — Tüm Türkiye

- [ ] `build_city.py` 81 il için toplu çalışır (aynı `turkey-latest.osm.pbf` üzerinden)
- [ ] Şehir paketleri uygulamaya gömülmez, ilk açılışta indirilir (ücretsiz barındırma: GitHub Releases veya Cloudflare R2 ücretsiz katmanı)
- [ ] Şehir seçimi ekranı: Gaziantep "OYNA", diğerleri "YAKINDA" (önizlemedeki gibi), güncellemeyle açılır
- [ ] Sıra önerisi: İstanbul (Avrupa yakası), Ankara, İzmir, sonra büyükşehirler
- [ ] Veri tazeleme: ayda bir Geofabrik'ten yeni dosya, paketleri yeniden üret
- [ ] Sonrası: yükseklik verisi (Copernicus DEM, ücretsiz) ile tepeler ve yokuşlar

---

## Riskler

| Risk | Önlem |
|---|---|
| OSM'de bina yükseklikleri çoğunlukla yok | Alan ve mahalle yoğunluğuna göre makul tahmin, tohumlu rastgelelik (her açılışta aynı) |
| Büyük şehirlerde (İstanbul) paket çok büyür | Karoları ilçe bazlı indir, bina detayını sadeleştir |
| WebView performansı (eski Android) | Grafik ayarı (düşük/orta/yüksek), gölge kapatma, görüş mesafesi |
| Yol verisinde hatalar (kopuk yollar) | Pipeline'da kopuk parçaları ana ağa bağla ya da ele |

---

## Claude Code'a ilk mesaj (kopyala-yapıştır)

> `ROADMAP.md` dosyasını oku. Faz 0'ı uygula: Türkiye PBF indirmesini tamamla ve doğrula, Vite + TypeScript + Three.js projesini kur, klasör yapısını ve `CLAUDE.md`'yi oluştur, `sehir_taksi_prototip.zip`'i `reference/preview/` altına aç. Bitince Faz 1'e geç: `pipeline/build_city.py gaziantep` komutunu yaz, paketi üret ve `pipeline/preview.html` ile 2D kontrolünü göster. Her fazın sonunda dur ve bana özet ver.

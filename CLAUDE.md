# Şehir Taksi

OpenStreetMap verisiyle gerçek şehirlerde sürülen 3D taksi oyunu. Plan ve fazlar: @ROADMAP.md
Her fazın sonunda dur ve kullanıcıya Türkçe özet ver.

## Yığın
- Oyun: Three.js + TypeScript + Vite (mobil: Capacitor, ileride)
- Veri: osmium-tool (Homebrew) + Python (`.venv`, pyosmium)

## Klasörler
- `data/raw/` Türkiye PBF (git dışı), `data/work/` ara çıktılar (git dışı)
- `pipeline/` Python: extract → build → tile
- `public/cities/<şehir>/` oyunun okuduğu paket (manifest.json + karolar)
- `src/world` karo yükleme, mesh · `src/car` fizik, kamera, kontrol · `src/game` görev, A* · `src/ui` HUD, menü
- `reference/preview/` önizleme prototipi (taşınacak parçalar: taksi modeli, HUD, mini harita, şehir seçimi)

## Komutlar
- `npm run dev` geliştirme sunucusu · `npm run build` tip kontrolü + derleme
- `.venv/bin/python pipeline/build_city.py gaziantep` şehir paketi üretimi
- `osmium fileinfo data/raw/turkey-latest.osm.pbf` veri doğrulama

## Kurallar
- Künyede "© OpenStreetMap katkıcıları" atfı zorunlu (ODbL).
- Tahmini değerler (bina yüksekliği vb.) tohumlu rastgelelik kullanır; her çalıştırmada aynı sonuç.

"""81 il için şehir yapılandırması üretir: OSM'deki il merkezi noktasından merkez + kutu (bbox).

Kullanım:  .venv/bin/python pipeline/provinces.py
Çıktı:     pipeline/provinces.json  (elle ayar gerekirse cities.json'a yazılır, o öncelikli)

Kutu yarıçapı nüfusa göre: 4–12 km. Merkez, OSM'deki place=city/town düğümü.
"""
from __future__ import annotations

import json
import math
import subprocess
from pathlib import Path

import osmium

ROOT = Path(__file__).resolve().parent.parent
RAW = ROOT / "data/raw/turkey-latest.osm.pbf"
PLACES = ROOT / "data/work/places.osm.pbf"

# plaka, il adı, OSM'deki merkez adı (il adından farklıysa)
IL = [
    (1, "Adana", None), (2, "Adıyaman", None), (3, "Afyonkarahisar", None), (4, "Ağrı", None),
    (5, "Amasya", None), (6, "Ankara", None), (7, "Antalya", None), (8, "Artvin", None),
    (9, "Aydın", None), (10, "Balıkesir", None), (11, "Bilecik", None), (12, "Bingöl", None),
    (13, "Bitlis", None), (14, "Bolu", None), (15, "Burdur", None), (16, "Bursa", None),
    (17, "Çanakkale", None), (18, "Çankırı", None), (19, "Çorum", None), (20, "Denizli", None),
    (21, "Diyarbakır", None), (22, "Edirne", None), (23, "Elazığ", None), (24, "Erzincan", None),
    (25, "Erzurum", None), (26, "Eskişehir", None), (27, "Gaziantep", None), (28, "Giresun", None),
    (29, "Gümüşhane", None), (30, "Hakkari", "Hakkâri"), (31, "Hatay", "Antakya"), (32, "Isparta", None),
    (33, "Mersin", None), (34, "İstanbul", None), (35, "İzmir", None), (36, "Kars", None),
    (37, "Kastamonu", None), (38, "Kayseri", None), (39, "Kırklareli", None), (40, "Kırşehir", None),
    (41, "Kocaeli", "İzmit"), (42, "Konya", None), (43, "Kütahya", None), (44, "Malatya", None),
    (45, "Manisa", None), (46, "Kahramanmaraş", None), (47, "Mardin", None), (48, "Muğla", None),
    (49, "Muş", None), (50, "Nevşehir", None), (51, "Niğde", None), (52, "Ordu", None),
    (53, "Rize", None), (54, "Sakarya", "Adapazarı"), (55, "Samsun", None), (56, "Siirt", None),
    (57, "Sinop", None), (58, "Sivas", None), (59, "Tekirdağ", None), (60, "Tokat", None),
    (61, "Trabzon", None), (62, "Tunceli", None), (63, "Şanlıurfa", None), (64, "Uşak", None),
    (65, "Van", None), (66, "Yozgat", None), (67, "Zonguldak", None), (68, "Aksaray", None),
    (69, "Bayburt", None), (70, "Karaman", None), (71, "Kırıkkale", None), (72, "Batman", None),
    (73, "Şırnak", None), (74, "Bartın", None), (75, "Ardahan", None), (76, "Iğdır", None),
    (77, "Yalova", None), (78, "Karabük", None), (79, "Kilis", None), (80, "Osmaniye", None),
    (81, "Düzce", None),
]


def fold(s: str) -> str:
    return s.translate(str.maketrans("ıİşŞğĞüÜöÖçÇâÂîÎûÛ", "iIsSgGuUoOcCaAiIuU")).lower().strip()


def slug(s: str) -> str:
    return "".join(c for c in fold(s) if c.isalnum())


def main() -> None:
    if not PLACES.exists() or PLACES.stat().st_mtime < RAW.stat().st_mtime:
        PLACES.parent.mkdir(parents=True, exist_ok=True)
        subprocess.run(["osmium", "tags-filter", str(RAW), "n/place=city,town", "-o", str(PLACES), "--overwrite"], check=True)
    cands: dict[str, list] = {}
    for n in osmium.FileProcessor(str(PLACES)):
        name = n.tags.get("name")
        if not name or not n.location.valid():
            continue
        try:
            pop = int(str(n.tags.get("population", "0")).replace(".", "").replace(",", "").split()[0])
        except ValueError:
            pop = 0
        cap = n.tags.get("capital") in ("4", "yes", "2")
        cands.setdefault(fold(name), []).append((cap, n.tags.get("place") == "city", pop, n.location.lon, n.location.lat))

    out, missing = {}, []
    for plate, il, osm_name in IL:
        hits = cands.get(fold(osm_name or il), [])
        if not hits:
            missing.append(il)
            continue
        cap, _, pop, lon, lat = max(hits)  # önce il merkezi etiketi, sonra city, sonra nüfus
        r_km = max(4.0, min(12.0, 3.5 + math.sqrt(max(pop, 1) / 1e5) * 2.2))
        dlat, dlon = r_km / 111.32, r_km / (111.32 * math.cos(math.radians(lat)))
        out[slug(il)] = {
            "name": il, "plate": plate, "center": [round(lon, 5), round(lat, 5)],
            "bbox": [round(lon - dlon, 4), round(lat - dlat, 4), round(lon + dlon, 4), round(lat + dlat, 4)],
            "radiusKm": round(r_km, 1), "population": pop,
        }
    (ROOT / "pipeline/provinces.json").write_text(json.dumps(out, ensure_ascii=False, indent=1))
    print(f"{len(out)} il bulundu" + (f", bulunamayan: {', '.join(missing)}" if missing else ""))


if __name__ == "__main__":
    main()

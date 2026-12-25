#!/usr/bin/env python3
"""Şehir paketi üretir: Türkiye PBF → kes → süz → yol grafiği/bina/alan/POI → 512 m karolar.

Kullanım:  .venv/bin/python pipeline/build_city.py gaziantep [ankara ...]
           (81 il için: pipeline/build_all.py)

Yapılandırma: pipeline/provinces.json (otomatik) + pipeline/cities.json (elle ayar, öncelikli).
Çıktı (data/release/cities/<şehir>/, "bundled" olanlar ayrıca public/cities/'e kopyalanır):
  manifest.json   sınırlar, karo listesi, POI'ler, istatistik
  graph.bin       sürülebilir yol grafiği (gzip, ana bağlı bileşen)
  tiles/X_Y.bin   karo geometrisi (gzip)

Koordinatlar: merkezden metre. x = doğu, y = kuzey (Three.js'te z = -y).
İkili biçim (little-endian) için bkz. FORMAT.md.
"""
from __future__ import annotations

import gzip
import json
import math
import random
import re
import shutil
import struct
import subprocess
import sys
import time
from collections import defaultdict
from pathlib import Path

import osmium

ROOT = Path(__file__).resolve().parent.parent
RAW = ROOT / "data/raw/turkey-latest.osm.pbf"
WORK = ROOT / "data/work"
TILE = 512.0
R_EARTH = 6371008.8

# Yol sınıfları: kod, varsayılan genişlik (m)
ROAD_CLASSES = {
    # oyunda araç ölçeğine göre biraz cömert genişlikler (dar sokaklar sürülemiyordu)
    "motorway": (0, 16.0), "trunk": (1, 14.0), "primary": (2, 13.0),
    "secondary": (3, 11.0), "tertiary": (4, 9.5), "unclassified": (5, 7.5),
    "residential": (6, 7.5), "living_street": (7, 6.0), "service": (8, 5.0),
    "motorway_link": (9, 7.5), "trunk_link": (9, 7.5), "primary_link": (9, 7.5),
    "secondary_link": (9, 7.0), "tertiary_link": (9, 7.0),
}
# Alan türleri
AREA_KINDS = {
    ("leisure", "park"): 0, ("leisure", "garden"): 0, ("landuse", "grass"): 0,
    ("landuse", "recreation_ground"): 0, ("landuse", "village_green"): 0,
    ("landuse", "forest"): 1, ("natural", "wood"): 1, ("landuse", "orchard"): 1,
    ("natural", "water"): 2, ("landuse", "reservoir"): 2, ("landuse", "basin"): 2,
    ("leisure", "pitch"): 3, ("leisure", "stadium"): 3, ("leisure", "sports_centre"): 3,
    ("landuse", "cemetery"): 4, ("amenity", "parking"): 5,
}
# POI türleri: (anahtar, değer) → tür adı
POI_TYPES = {
    ("historic", "castle"): "kale", ("historic", "fort"): "kale",
    ("tourism", "museum"): "muze", ("tourism", "attraction"): "turistik",
    ("historic", "monument"): "turistik", ("historic", "bazaar"): "carsi",
    ("amenity", "marketplace"): "carsi", ("shop", "mall"): "avm",
    ("amenity", "hospital"): "hastane", ("amenity", "university"): "universite",
    ("amenity", "school"): "okul", ("amenity", "college"): "okul",
    ("amenity", "place_of_worship"): "cami", ("tourism", "hotel"): "otel",
    ("amenity", "bus_station"): "otogar", ("aeroway", "aerodrome"): "havalimani",
    ("railway", "station"): "istasyon", ("amenity", "townhall"): "resmi",
    ("leisure", "park"): "park", ("leisure", "stadium"): "stadyum",
}
POI_PRIORITY = ["kale", "muze", "havalimani", "universite", "teknopark", "carsi", "avm", "stadyum",
                "otogar", "istasyon", "hastane", "park", "turistik", "otel", "resmi", "cami", "okul"]
TRAM_CLASS = 10  # karolarda yol listesinde taşınır ama grafiğe girmez
TECHNO = ("teknopark", "teknokent", "technopark", "technocity", "teknoloji geliştirme", "teknoloji gelistirme")


def fold(s: str) -> str:
    """Türkçe karakterleri sadeleştirip küçük harfe çevir (eşleştirme için)."""
    return s.translate(str.maketrans("ıİşŞğĞüÜöÖçÇ", "iIsSgGuUoOcC")).lower()


def log(msg: str) -> None:
    print(f"[{time.strftime('%H:%M:%S')}] {msg}", flush=True)


class Proj:
    def __init__(self, lon0: float, lat0: float):
        self.lon0, self.lat0 = lon0, lat0
        self.kx = math.radians(1) * R_EARTH * math.cos(math.radians(lat0))
        self.ky = math.radians(1) * R_EARTH

    def __call__(self, lon: float, lat: float) -> tuple[float, float]:
        return ((lon - self.lon0) * self.kx, (lat - self.lat0) * self.ky)


def poly_area(pts) -> float:
    a = 0.0
    for i in range(len(pts)):
        x1, y1 = pts[i]
        x2, y2 = pts[(i + 1) % len(pts)]
        a += x1 * y2 - x2 * y1
    return a / 2


def centroid(pts) -> tuple[float, float]:
    n = len(pts)
    return (sum(p[0] for p in pts) / n, sum(p[1] for p in pts) / n)


def tile_of(x: float, y: float) -> tuple[int, int]:
    return (math.floor(x / TILE), math.floor(y / TILE))


def simplify_ring(pts, tol=0.3):
    """Kapanış noktasını at, ardışık çakışık noktaları sil."""
    if len(pts) > 1 and pts[0] == pts[-1]:
        pts = pts[:-1]
    out = []
    for p in pts:
        if not out or abs(p[0] - out[-1][0]) > tol or abs(p[1] - out[-1][1]) > tol:
            out.append(p)
    return out


def underground(tags: dict) -> bool:
    try:
        layer = float(tags.get("layer", "0").split(";")[0])
    except ValueError:
        layer = 0
    return layer < 0 or tags.get("location") in ("underground", "underwater") or tags.get("building:levels") == "0" and "building:levels:underground" in tags


# Bina türü (oyunda cephe/çatı/renk seçimi): 0 apartman, 1 müstakil ev, 2 ticari/ofis, 3 sanayi,
# 4 eski taş yapı (tarihi çarşı/eski şehir), 5 ibadet, 6 kamu (okul/hastane/üniversite)
HOUSE = {"house", "detached", "bungalow", "semidetached_house", "terrace", "farm", "cabin", "hut", "villa", "static_caravan"}
COMMERCIAL = {"commercial", "retail", "office", "supermarket", "hotel", "kiosk", "shop", "mall"}
INDUSTRIAL = {"industrial", "warehouse", "factory", "manufacture", "hangar", "storage_tank", "shed", "garage", "garages", "service", "barn"}
RELIGIOUS = {"mosque", "church", "chapel", "synagogue", "temple", "religious", "cathedral", "shrine"}
PUBLIC = {"school", "university", "college", "hospital", "kindergarten", "public", "civic", "government", "train_station",
          "transportation", "stadium", "sports_hall", "fire_station", "museum", "library", "dormitory"}


# Ek bina türleri (oyunda ayrı cephe): 7 gecekondu, 8 hastane, 9 AVM, 10 okul/üniversite, 11 site apartmanı
CAMPUS = {"hospital": 8, "mall": 9, "university": 10, "college": 10, "school": 10}


def _pip(x, y, pts) -> bool:
    inside, j = False, len(pts) - 1
    for i in range(len(pts)):
        xi, yi = pts[i]; xj, yj = pts[j]
        if (yi > y) != (yj > y) and x < (xj - xi) * (y - yi) / (yj - yi) + xi:
            inside = not inside
        j = i
    return inside


def _seg_x(a, b, c, d) -> bool:
    def o(p, q, r):
        return (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0])
    return o(a, b, c) * o(a, b, d) < 0 and o(c, d, a) * o(c, d, b) < 0


CLEAR = 2.3  # sürülebilir yol ekseninden binaya en az uzaklık (m): araç (1,85 m) rahat geçsin


def refine_buildings(buildings, campus, tagged, districts, roads, cfg):
    """Bina türü/yükseklik düzeltmeleri:
    1) dar sokak: yol eksenine CLEAR'dan yakın köşeler dışarı itilir; ekseni kesen bina atılır
    2) kampüs: hastane/AVM/okul alanındaki binalar o türe geçer
    3) semt dokusu: küçük taban + sık yerleşim → gecekondu (1–2 kat); büyük taban → site apartmanı (yüksek)
       cities.json "lowRise"/"highRise": mahalle adlarıyla elle zorlama"""
    stats = defaultdict(int)
    G = 40.0
    sgrid = defaultdict(list)
    for _, cls, width, _, _, pts in roads:
        if cls > 9:
            continue
        for i in range(len(pts) - 1):
            a, b = pts[i], pts[i + 1]
            for gx in range(int(min(a[0], b[0]) // G) - 1, int(max(a[0], b[0]) // G) + 2):
                for gy in range(int(min(a[1], b[1]) // G) - 1, int(max(a[1], b[1]) // G) + 2):
                    sgrid[(gx, gy)].append((a, b))
    cgrid = defaultdict(list)
    for ck, pts in campus:
        xs = [p[0] for p in pts]; ys = [p[1] for p in pts]
        for gx in range(int(min(xs) // 200), int(max(xs) // 200) + 1):
            for gy in range(int(min(ys) // 200), int(max(ys) // 200) + 1):
                cgrid[(gx, gy)].append((ck, pts, (min(xs), min(ys), max(xs), max(ys))))

    def zone_polys(key):
        names = [n.lower() for n in cfg.get(key, [])]
        return [list(zip(d["pts"][0::2], d["pts"][1::2])) for d in districts
                if any(d["name"].lower().startswith(n) for n in names)]
    low, high = zone_polys("lowRise"), zone_polys("highRise")

    # yoğunluk ızgarası (150 m): bina sayısı + taban alanı ortancası
    D = 150.0
    cell = defaultdict(list)
    for _, h, pts, kind in buildings:
        cx, cy = centroid(pts)
        cell[(int(cx // D), int(cy // D))].append(abs(poly_area(pts)))
    med = {k: sorted(v)[len(v) // 2] for k, v in cell.items()}

    out = []
    for bid, h, pts, kind in buildings:
        # 1) dar sokak
        segs = sgrid.get((int(pts[0][0] // G), int(pts[0][1] // G)), [])
        drop = False
        n = len(pts)
        for i in range(n):
            for a, b in segs:
                if _seg_x(a, b, pts[i], pts[(i + 1) % n]):
                    drop = True; break
            if drop:
                break
        if drop:
            stats["yolu kesen bina atıldı"] += 1
            continue
        moved = []
        for x, y in pts:
            for a, b in segs:
                dx, dy = b[0] - a[0], b[1] - a[1]
                L2 = dx * dx + dy * dy or 1
                t = max(0.0, min(1.0, ((x - a[0]) * dx + (y - a[1]) * dy) / L2))
                px, py = a[0] + dx * t, a[1] + dy * t
                d = math.hypot(x - px, y - py)
                if 1e-3 < d < CLEAR:
                    x, y = px + (x - px) / d * CLEAR, py + (y - py) / d * CLEAR
            moved.append((x, y))
        if moved != pts:
            stats["dar sokakta itilen bina"] += 1
            pts = moved
            if abs(poly_area(pts)) < 8:
                continue
        cx, cy = centroid(pts)
        area = abs(poly_area(pts))
        rng = random.Random(bid ^ 0x5A17)
        # 2) kampüs
        ck = 0
        for k, cp, (x0, y0, x1, y1) in cgrid.get((int(cx // 200), int(cy // 200)), ()):
            if x0 <= cx <= x1 and y0 <= cy <= y1 and _pip(cx, cy, cp):
                ck = k; break
        if ck and kind not in (4, 5):
            kind = ck
            if bid not in tagged:
                h = {8: rng.uniform(14, 26), 9: rng.uniform(14, 22), 10: rng.uniform(9, 16)}[ck] if area > 300 else h
            stats[{8: "hastane", 9: "AVM", 10: "okul"}[ck]] += 1
        elif kind in (0, 1) and bid not in tagged:
            # 3) semt dokusu
            m = med.get((int(cx // D), int(cy // D)), 200)
            dense = len(cell.get((int(cx // D), int(cy // D)), ())) >= 35
            named_low = any(_pip(cx, cy, z) for z in low)
            is_low = named_low or (m < 70 and dense and area < 140)
            is_high = not is_low and (any(_pip(cx, cy, z) for z in high) or m >= 320)
            if is_low and area < 400:
                kind = 7; h = rng.choice([1, 1, 1, 2, 2]) * 2.9
                stats["gecekondu (semt)" if named_low else "gecekondu (yoğunluk)"] += 1
            elif is_high and area >= 180:
                kind = 11; h = rng.randint(7, 14) * 3.0
                stats["site apartmanı"] += 1
        out.append((bid, h, pts, kind))
    return out, dict(stats)


def building_kind(tags: dict, h: float, x: float, y: float) -> int:
    b = tags.get("building", "yes")
    if b in RELIGIOUS or tags.get("amenity") == "place_of_worship":
        return 5
    if "historic" in tags or tags.get("building:material") == "stone" or b in ("castle", "ruins"):
        return 4
    if b in PUBLIC or tags.get("amenity") in ("school", "hospital", "university", "college", "townhall", "courthouse"):
        return 6
    if b in INDUSTRIAL or tags.get("landuse") == "industrial":
        return 3
    if b in COMMERCIAL or "shop" in tags or tags.get("office"):
        return 2
    if b in HOUSE:
        return 1
    # eski şehir: merkezin 900 m çevresindeki alçak yapılar taş ev (Antep evleri, çarşı dokusu)
    if h <= 7 and math.hypot(x, y) < 900:
        return 4
    return 0


def estimate_height(osm_id: int, tags: dict, area: float) -> float:
    h = tags.get("height", "").replace("m", "").replace(",", ".").strip()
    try:
        if h:
            return max(2.5, min(300.0, float(h)))
    except ValueError:
        pass
    lv = tags.get("building:levels", "").strip()
    try:
        if lv:
            return max(1.0, min(80.0, float(lv))) * 3.1
    except ValueError:
        pass
    rng = random.Random(osm_id)  # tohumlu: her çalıştırmada aynı
    b = tags.get("building", "yes")
    if b in ("house", "detached", "bungalow", "hut", "shed", "garage", "garages", "roof", "kiosk"):
        return rng.choice([1, 1, 2, 2, 3]) * 3.1 if b not in ("shed", "garage", "garages", "roof", "kiosk") else 3.0
    if b in ("industrial", "warehouse", "retail", "commercial", "supermarket"):
        return rng.uniform(6, 11)
    if b in ("mosque", "church"):
        return rng.uniform(8, 14)
    if area < 60:
        floors = rng.randint(1, 2)
    elif area < 200:
        floors = rng.randint(2, 5)
    elif area < 900:
        floors = rng.randint(4, 9)
    else:
        floors = rng.randint(3, 6)
    return floors * 3.1


def run(cmd: list[str]) -> None:
    log("$ " + " ".join(cmd))
    subprocess.run(cmd, check=True)


NON_LATIN = re.compile(r"[\u0370-\u1cff\u2c00-\ud7ff]")
BAD_NAMES = {"JESUS", "fioka te plastikes"}   # OSM'de cami olarak işaretli hatalı kayıtlar


# ---------------------------------------------------------------- toplama
def collect(pbf: Path, proj: Proj):
    roads = []      # (osm_id, cls, width, oneway, [node_ids], [(x,y)])
    buildings = []  # (osm_id, height, [(x,y)])
    areas = []      # (kind, [(x,y)])
    pois = {}       # ad → dict
    places = []     # mahalle/semt adları
    fuel = []       # akaryakıt istasyonları
    trams = []      # tramvay hatları [(x,y)]
    way_names = {}  # yol id → sokak adı
    bridges = {}    # yol id → köprü katmanı (1..3)
    campus = []     # (tür, [(x,y)]) hastane/AVM/okul alanları: içindeki binalar o türden
    tagged = set()  # yüksekliği OSM'de yazan binalar (tahminle değiştirilmez)
    fp = osmium.FileProcessor(str(pbf)).with_areas()

    def add_poi(name, typ, x, y, osm):
        # Latin dışı alfabeyle ya da bariz yanlış girilmiş adlar tabelada ve çağrıda görünmesin
        if NON_LATIN.search(name) or name in BAD_NAMES:
            return
        prev = pois.get(name)
        if prev is None or POI_PRIORITY.index(typ) < POI_PRIORITY.index(prev["type"]):
            pois[name] = {"name": name, "type": typ, "x": round(x, 1), "y": round(y, 1), "osm": osm}

    def poi_type(tags):
        if any(w in fold(tags.get("name", "")) for w in TECHNO):
            return "teknopark"
        if tags.get("amenity") == "place_of_worship" and tags.get("religion", "muslim") != "muslim":
            return "turistik"
        for (k, v), t in POI_TYPES.items():
            if tags.get(k) == v:
                return t
        return None

    for o in fp:
        if o.tags.get("amenity") == "fuel" and (o.is_node() or o.is_area()):
            if o.is_node() and o.location.valid():
                fx, fy = proj(o.location.lon, o.location.lat)
            elif o.is_area():
                ring = next(iter(o.outer_rings()), None)
                pts = [proj(n.lon, n.lat) for n in ring if n.location.valid()] if ring is not None else []
                if len(pts) < 3:
                    continue
                fx, fy = centroid(pts)
            else:
                continue
            fuel.append({"name": o.tags.get("name") or o.tags.get("brand") or "Akaryakıt İstasyonu",
                         "x": round(fx, 1), "y": round(fy, 1)})
            continue
        if o.is_node():
            if "name" in o.tags:
                t = poi_type(o.tags)
                if t and o.location.valid():
                    x, y = proj(o.location.lon, o.location.lat)
                    add_poi(o.tags["name"], t, x, y, f"n{o.id}")
            pl = o.tags.get("place")
            if pl in ("suburb", "neighbourhood", "quarter") and "name" in o.tags and o.location.valid():
                x, y = proj(o.location.lon, o.location.lat)
                places.append({"name": o.tags["name"], "x": round(x), "y": round(y), "k": pl[0]})
        elif o.is_way() and o.tags.get("railway") in ("tram", "light_rail") and o.tags.get("tunnel") != "yes":
            pts = [proj(n.lon, n.lat) for n in o.nodes if n.location.valid()]
            if len(pts) >= 2:
                trams.append(pts)
        elif o.is_way():
            hw = o.tags.get("highway")
            if hw not in ROAD_CLASSES or o.tags.get("area") == "yes":
                continue
            if o.tags.get("access") in ("private", "no") and hw == "service":
                continue
            ids, pts = [], []
            for n in o.nodes:
                if not n.location.valid():
                    continue
                ids.append(n.ref)
                pts.append(proj(n.lon, n.lat))
            if len(ids) < 2:
                continue
            cls, width = ROAD_CLASSES[hw]
            lanes = o.tags.get("lanes", "")
            if lanes.isdigit() and 0 < int(lanes) < 9:
                width = max(width, int(lanes) * 3.3 + 1.0)
            ow = o.tags.get("oneway", "")
            oneway = ow in ("yes", "1", "true") or o.tags.get("junction") in ("roundabout", "circular") \
                or (hw in ("motorway",) and ow != "no")
            if ow == "-1":
                ids.reverse(); pts.reverse(); oneway = True
            roads.append((o.id, cls, width, oneway, ids, pts))
            if o.tags.get("bridge") not in (None, "no"):
                try:
                    lay = int(float(o.tags.get("layer", "1").split(";")[0]))
                except ValueError:
                    lay = 1
                bridges[o.id] = max(1, min(3, lay))
            nm = o.tags.get("name")
            if nm:
                way_names[o.id] = nm
        elif o.is_area():
            tags = {t.k: t.v for t in o.tags}
            osm = ("w" if o.from_way() else "r") + str(o.orig_id())
            for ring in o.outer_rings():
                pts = simplify_ring([proj(n.lon, n.lat) for n in ring if n.location.valid()])
                if len(pts) < 3:
                    continue
                a = poly_area(pts)
                if a < 0:  # saat yönünün tersine sabitle
                    pts.reverse(); a = -a
                if "building" in tags and tags["building"] != "no":
                    if underground(tags):  # metro istasyonu vb. yolun üstünde kutu olarak çıkmasın
                        continue
                    if a >= 8:
                        h = estimate_height(o.orig_id(), tags, a)
                        if tags.get("height") or tags.get("building:levels"):
                            tagged.add(o.orig_id())
                        cx, cy = centroid(pts)
                        buildings.append((o.orig_id(), h, pts, building_kind(tags, h, cx, cy)))
                else:
                    for (k, v), kind in AREA_KINDS.items():
                        if tags.get(k) == v:
                            areas.append((kind, pts)); break
                ck = CAMPUS.get(tags.get("amenity")) or CAMPUS.get(tags.get("shop"))
                if ck:
                    campus.append((ck, pts))
                if "name" in tags:
                    t = poi_type(tags)
                    if t:
                        cx, cy = centroid(pts)
                        add_poi(tags["name"], t, cx, cy, osm)
                break  # POI için ilk dış halka yeter; çoklu halkalı alan nadir
    return roads, buildings, areas, list(pois.values()), places, trams, fuel, way_names, bridges, campus, tagged


# ---------------------------------------------------------------- köprüler / yükseklik
DECK = 6.5     # katman başına köprü yüksekliği (m)
RAMP = 0.065   # rampa eğimi (%6,5)


def _cross(a, b, c, d) -> bool:
    def o(p, q, r):
        return (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0])
    return (o(a, b, c) > 0) != (o(a, b, d) > 0) and (o(c, d, a) > 0) != (o(c, d, b) > 0)


def road_heights(roads, bridges):
    """Üst geçit köprülerini yükselt, bağlı yollarda rampa üret. Dönen: yol id → nokta başına z.
    Yalnız başka bir yolun üstünden geçen köprüler yükselir (dere köprüleri düz kalır)."""
    by_id = {r[0]: r for r in roads}
    # alttaki yolların parçaları için ızgara
    G = 40.0
    grid = defaultdict(list)
    for wid, _, _, _, _, pts in roads:
        if wid in bridges:
            continue
        for k in range(len(pts) - 1):
            a, b = pts[k], pts[k + 1]
            for gx in range(int(min(a[0], b[0]) // G), int(max(a[0], b[0]) // G) + 1):
                for gy in range(int(min(a[1], b[1]) // G), int(max(a[1], b[1]) // G) + 1):
                    grid[(gx, gy)].append((a, b))
    fixed = {}
    for wid, lay in bridges.items():
        r = by_id.get(wid)
        if not r:
            continue
        pts, ids = r[5], r[4]
        over = False
        for k in range(len(pts) - 1):
            a, b = pts[k], pts[k + 1]
            cands = grid.get((int(((a[0] + b[0]) / 2) // G), int(((a[1] + b[1]) / 2) // G)), [])
            if any(_cross(a, b, c, d) for c, d in cands):
                over = True; break
        if over:
            for nid in ids:
                fixed[nid] = max(fixed.get(nid, 0), lay * DECK)
    if not fixed:
        return {}
    # komşuluk: ardışık düğümler (köprü olmayan yollar rampa olur)
    adj = defaultdict(list)
    for wid, _, _, _, ids, pts in roads:
        for k in range(len(ids) - 1):
            d = math.dist(pts[k], pts[k + 1])
            adj[ids[k]].append((ids[k + 1], d)); adj[ids[k + 1]].append((ids[k], d))
    import heapq
    z = dict(fixed)
    heap = [(-v, n) for n, v in fixed.items()]
    heapq.heapify(heap)
    while heap:
        nz, n = heapq.heappop(heap); nz = -nz
        if nz < z.get(n, 0) - 1e-6:
            continue
        for m, d in adj[n]:
            v = nz - RAMP * d
            if v > 0.05 and v > z.get(m, 0) + 1e-6 and m not in fixed:
                z[m] = v; heapq.heappush(heap, (-v, m))
    out = {}
    for wid, _, _, _, ids, _ in roads:
        zs = [round(z.get(n, 0.0), 2) for n in ids]
        if any(v > 0 for v in zs):
            out[wid] = zs
    return out


# ---------------------------------------------------------------- yol grafiği
def build_graph(roads, zmap=None):
    zmap = zmap or {}
    use = defaultdict(int)
    for _, _, _, _, ids, _ in roads:
        for i, nid in enumerate(ids):
            use[nid] += 2 if i in (0, len(ids) - 1) else 1
    node_idx: dict[int, int] = {}
    nodes: list[tuple[float, float]] = []
    edges = []  # (a, b, cls, oneway, length, pts)
    edge_way = []
    edge_z = []

    def nidx(osm_id, pt):
        if osm_id not in node_idx:
            node_idx[osm_id] = len(nodes); nodes.append(pt)
        return node_idx[osm_id]

    for wid, cls, width, oneway, ids, pts in roads:
        start = 0
        for i in range(1, len(ids)):
            if use[ids[i]] > 1 or i == len(ids) - 1:
                seg = pts[start:i + 1]
                length = sum(math.dist(seg[k], seg[k + 1]) for k in range(len(seg) - 1))
                if length > 0.01:
                    edges.append((nidx(ids[start], pts[start]), nidx(ids[i], pts[i]), cls, oneway, length, seg))
                    edge_way.append(wid)
                    zs = zmap.get(wid)
                    edge_z.append(zs[start:i + 1] if zs else None)
                start = i

    # en büyük bağlı bileşen (yönsüz)
    parent = list(range(len(nodes)))

    def find(a):
        while parent[a] != a:
            parent[a] = parent[parent[a]]; a = parent[a]
        return a
    for a, b, *_ in edges:
        ra, rb = find(a), find(b)
        if ra != rb:
            parent[ra] = rb
    size = defaultdict(int)
    for i in range(len(nodes)):
        size[find(i)] += 1
    main = max(size, key=size.get)
    keep = [i for i in range(len(nodes)) if find(i) == main]
    remap = {old: new for new, old in enumerate(keep)}
    g_nodes = [nodes[i] for i in keep]
    g_edges = [(remap[a], remap[b], c, o, l, p) for a, b, c, o, l, p in edges if a in remap]
    g_ways = [w for (a, *_), w in zip(edges, edge_way) if a in remap]
    g_z = [zz for (a, *_), zz in zip(edges, edge_z) if a in remap]
    return g_nodes, g_edges, len(nodes), len(edges), g_ways, g_z


# ---------------------------------------------------------------- yazma
def pts_bytes(pts) -> bytes:
    flat = [c for p in pts for c in p]
    return struct.pack(f"<H{len(flat)}f", len(pts), *flat)


def write_gz(path: Path, data: bytes) -> int:
    comp = gzip.compress(data, compresslevel=9, mtime=0)
    path.write_bytes(comp)
    return len(comp)


def tiles_of_polyline(pts):
    """Çizgiyi karo sınırına göre parçala (segment orta noktası hangi karodaysa)."""
    out = defaultdict(list)
    cur_t, cur = None, []
    for k in range(len(pts) - 1):
        a, b = pts[k], pts[k + 1]
        t = tile_of((a[0] + b[0]) / 2, (a[1] + b[1]) / 2)
        if t != cur_t:
            if cur:
                out[cur_t].append(cur)
            cur_t, cur = t, [a]
        cur.append(b)
    if cur:
        out[cur_t].append(cur)
    return out


RELEASE = ROOT / "data/release/cities"
CFG_FILES = [ROOT / "pipeline/provinces.json", ROOT / "pipeline/cities.json"]


def load_configs() -> dict:
    """Otomatik il yapılandırması + elle yazılan ayarlar (alan alan birleşir)."""
    out: dict = {}
    for f in CFG_FILES:
        if f.exists():
            for k, v in json.loads(f.read_text()).items():
                out[k] = {**out.get(k, {}), **v}
    return out


def cut_is_stale(cut: Path) -> bool:
    newest = max([RAW.stat().st_mtime] + [f.stat().st_mtime for f in CFG_FILES if f.exists()])
    return not cut.exists() or cut.stat().st_mtime < newest


BOUNDS6 = WORK / "admin6.osm.pbf"


_A6: list | None = None


class _Ring:  # pyosmium nesneleri döngü dışında yaşamaz: halkaları kopyala
    def __init__(self, o):
        self.tags = {"boundary": o.tags.get("boundary"), "name": o.tags.get("name")}
        self.rings = [[_N(n.lon, n.lat) for n in r if n.location.valid()] for r in o.outer_rings()]
    def is_area(self): return True
    def outer_rings(self): return self.rings


class _N:
    __slots__ = ("lon", "lat")
    def __init__(self, lon, lat): self.lon, self.lat = lon, lat
    class location:  # noqa: N801
        @staticmethod
        def valid(): return True


def _admin6():
    global _A6
    if _A6 is None:
        _A6 = [_Ring(o) for o in osmium.FileProcessor(str(BOUNDS6)).with_areas() if o.is_area()]
    return _A6


def load_districts(cfg: dict, proj: Proj) -> list:
    """İlçe sınırları (admin_level=6): tüm Türkiye'den bir kez süzülür, şehir kutusuna değenler alınır."""
    if not BOUNDS6.exists() or BOUNDS6.stat().st_mtime < RAW.stat().st_mtime:
        run(["osmium", "tags-filter", str(RAW), "r/admin_level=6", "-o", str(BOUNDS6), "--overwrite"])
    b = cfg["bbox"]
    out = []
    for o in _admin6():
        if not o.is_area() or o.tags.get("boundary") != "administrative" or "name" not in o.tags:
            continue
        for ring in o.outer_rings():
            ll = [(n.lon, n.lat) for n in ring if n.location.valid()]
            if len(ll) < 3 or max(p[0] for p in ll) < b[0] or min(p[0] for p in ll) > b[2] \
                    or max(p[1] for p in ll) < b[1] or min(p[1] for p in ll) > b[3]:
                continue
            pts = simplify_ring([proj(*p) for p in ll], tol=25)
            out.append({"name": o.tags["name"], "pts": [round(v) for p in pts for v in p]})
    return out


def update_index(city: str, cfg: dict, entry: dict | None) -> None:
    """data/release/cities/index.json: oyunun şehir seçimi kataloğu."""
    idx_path = RELEASE / "index.json"
    idx = json.loads(idx_path.read_text()) if idx_path.exists() else {"cities": {}}
    if entry is not None:
        idx["cities"][city] = entry
    opened = set(json.loads((ROOT / "pipeline/release.json").read_text())["open"])
    for k, c in idx["cities"].items():
        c["open"] = k in opened
    idx["updated"] = time.strftime("%Y-%m-%d")
    idx_path.parent.mkdir(parents=True, exist_ok=True)
    idx_path.write_text(json.dumps(idx, ensure_ascii=False, indent=1))
    # uygulamaya gömülü katalog (çevrimdışı açılış için)
    (ROOT / "public/cities").mkdir(parents=True, exist_ok=True)
    (ROOT / "public/cities/index.json").write_text(json.dumps(idx, ensure_ascii=False, indent=1))


def main(city: str, cfg: dict | None = None) -> None:
    cfg = cfg or load_configs()[city]
    t0 = time.time()
    WORK.mkdir(parents=True, exist_ok=True)
    cut = WORK / f"{city}.osm.pbf"
    filt = WORK / f"{city}-filtered.osm.pbf"
    if cut_is_stale(cut):
        b = cfg["bbox"]
        run(["osmium", "extract", "-b", f"{b[0]},{b[1]},{b[2]},{b[3]}", "-s", "complete_ways",
             str(RAW), "-o", str(cut), "--overwrite"])
    run(["osmium", "tags-filter", str(cut),
         "nwr/highway", "nwr/building", "nwr/landuse", "nwr/leisure", "nwr/natural=water,wood",
         "nwr/historic", "nwr/tourism", "nwr/amenity", "nwr/shop=mall", "nwr/aeroway=aerodrome",
         "nwr/railway=station,tram,light_rail", "n/place=suburb,neighbourhood,quarter", "-o", str(filt), "--overwrite"])

    proj = Proj(*cfg["center"])
    log("OSM okunuyor…")
    roads, buildings, areas, pois, places, trams, fuel, way_names, bridges, campus, tagged = collect(filt, proj)
    zmap = road_heights(roads, bridges)
    log(f"köprülü geçit: {sum(1 for w in bridges if w in zmap)} köprü yükseltildi")
    districts = load_districts(cfg, proj)
    buildings, stats = refine_buildings(buildings, campus, tagged, districts, roads, cfg)
    log("bina dokusu: " + "  ".join(f"{k}: {v}" for k, v in stats.items()))
    log(f"benzinlik: {len(fuel)}  mahalle/semt: {len(places)}  ilçe: {len(districts)}  tramvay: {len(trams)} hat")
    log(f"yol: {len(roads)}  bina: {len(buildings)}  alan: {len(areas)}  POI: {len(pois)}")

    g_nodes, g_edges, all_nodes, all_edges, g_ways, g_z = build_graph(roads, zmap)
    # sokak adları: ad tablosu + kenar başına ad indeksi (-1 = adsız)
    names, name_idx, edge_names = [], {}, []
    for w in g_ways:
        nm = way_names.get(w)
        if nm is None:
            edge_names.append(-1); continue
        if nm not in name_idx:
            name_idx[nm] = len(names); names.append(nm)
        edge_names.append(name_idx[nm])
    log(f"grafik: {len(g_nodes)}/{all_nodes} düğüm, {len(g_edges)}/{all_edges} kenar (ana bileşen)")

    # POI → en yakın grafik düğümü (ızgara araması)
    grid = defaultdict(list)
    for i, (x, y) in enumerate(g_nodes):
        grid[(int(x // 100), int(y // 100))].append(i)
    for p in pois:
        gx, gy = int(p["x"] // 100), int(p["y"] // 100)
        best, bd = -1, 1e18
        for r in range(0, 6):
            for dx in range(-r, r + 1):
                for dy in range(-r, r + 1):
                    if max(abs(dx), abs(dy)) != r:
                        continue
                    for i in grid.get((gx + dx, gy + dy), ()):
                        d = math.dist(g_nodes[i], (p["x"], p["y"]))
                        if d < bd:
                            best, bd = i, d
            if best >= 0 and bd < r * 100:
                break
        p["node"] = best
        p["nodeDist"] = round(bd, 1) if best >= 0 else None
    # benzinlikler de en yakın yol düğümüne bağlanır (aynı ızgara araması)
    for p in fuel:
        best, bd = -1, 1e18
        gx, gy = int(p["x"] // 100), int(p["y"] // 100)
        for dx in (-1, 0, 1):
            for dy in (-1, 0, 1):
                for i in grid.get((gx + dx, gy + dy), ()):
                    d = math.dist(g_nodes[i], (p["x"], p["y"]))
                    if d < bd:
                        best, bd = i, d
        p["node"] = best
    fuel = [p for p in fuel if p["node"] >= 0]
    pois = [p for p in pois if p["node"] >= 0 and p["nodeDist"] < (1500 if p["type"] == "havalimani" else 400)]
    for p in pois:
        p["name"] = cfg.get("nameFixes", {}).get(p["name"], p["name"])
    pois.sort(key=lambda p: (POI_PRIORITY.index(p["type"]), p["name"]))
    # büyük yapılara çatı tabelası: AVM, hastane, üniversite → binası (yükseklik, konum) ve yola bakan yön
    SIGN = {"avm": 9, "hastane": 8, "universite": 10}
    bgrid = defaultdict(list)
    for _, h, pts, kind in buildings:
        if kind in (8, 9, 10):
            cx, cy = centroid(pts)
            bgrid[(int(cx // 100), int(cy // 100))].append((h, abs(poly_area(pts)), cx, cy, kind, pts))
    for p in pois:
        k = SIGN.get(p["type"])
        if not k:
            continue
        best = None
        for dx in (-1, 0, 1):
            for dy in (-1, 0, 1):
                for h, a, cx, cy, kind, pts in bgrid.get((int(p["x"] // 100) + dx, int(p["y"] // 100) + dy), ()):
                    if kind != k or math.dist((cx, cy), (p["x"], p["y"])) > 150:
                        continue
                    score = a + (1e6 if _pip(p["x"], p["y"], pts) else 0)
                    if best is None or score > best[0]:
                        best = (score, h, a, cx, cy)
        if best and p["node"] >= 0:
            _, h, a, cx, cy = best
            nx_, ny_ = g_nodes[p["node"]]
            p["sign"] = [round(cx, 1), round(cy, 1), round(h, 1), round(min(30.0, max(10.0, math.sqrt(a) * 0.7)), 1),
                         round(math.atan2(ny_ - cy, nx_ - cx), 3)]
    log(f"çatı tabelası: {sum(1 for p in pois if 'sign' in p)}")

    # karolara dağıt
    tiles = defaultdict(lambda: {"roads": [], "buildings": [], "areas": []})
    for wid, cls, width, oneway, _, pts in roads:
        zs = zmap.get(wid)
        p3 = [(p[0], p[1], zs[k] if zs else 0.0) for k, p in enumerate(pts)]
        for t, parts in tiles_of_polyline(p3).items():
            for part in parts:
                tiles[t]["roads"].append((cls, width, oneway, part, 1 if wid in bridges else 0))
    for pts in trams:
        for t, parts in tiles_of_polyline(pts).items():
            for part in parts:
                tiles[t]["roads"].append((TRAM_CLASS, 3.0, False, [(q[0], q[1], 0.0) for q in part], 0))
    for _, h, pts, kind in buildings:
        tiles[tile_of(*centroid(pts))]["buildings"].append((h, pts, kind))
    for kind, pts in areas:
        tiles[tile_of(*centroid(pts))]["areas"].append((kind, pts))

    out = RELEASE / city
    if out.exists():
        shutil.rmtree(out)
    (out / "tiles").mkdir(parents=True)

    total = 0
    tile_list = []
    for (tx, ty), d in sorted(tiles.items()):
        buf = bytearray(b"CTT2")
        buf += struct.pack("<I", len(d["roads"]))
        for cls, width, oneway, pts, bridge in d["roads"]:
            hasz = any(p[2] > 0 for p in pts)
            buf += struct.pack("<BBfB", cls, 1 if oneway else 0, width, bridge | (2 if hasz else 0)) + pts_bytes([(p[0], p[1]) for p in pts])
            if hasz:
                buf += struct.pack(f"<{len(pts)}f", *[p[2] for p in pts])
        buf += struct.pack("<I", len(d["buildings"]))
        for h, pts, kind in d["buildings"]:
            buf += struct.pack("<fB", h, kind) + pts_bytes(pts)
        buf += struct.pack("<I", len(d["areas"]))
        for kind, pts in d["areas"]:
            buf += struct.pack("<B", kind) + pts_bytes(pts)
        total += write_gz(out / "tiles" / f"{tx}_{ty}.bin", bytes(buf))
        tile_list.append([tx, ty, len(d["roads"]), len(d["buildings"]), len(d["areas"])])

    gbuf = bytearray(b"CTG2")
    gbuf += struct.pack("<I", len(g_nodes))
    for x, y in g_nodes:
        gbuf += struct.pack("<ff", x, y)
    gbuf += struct.pack("<I", len(g_edges))
    for (a, b, cls, oneway, length, pts), zs in zip(g_edges, g_z):
        gbuf += struct.pack("<IIBBfB", a, b, cls, 1 if oneway else 0, length, 1 if zs and any(v > 0 for v in zs) else 0) + pts_bytes(pts)
        if zs and any(v > 0 for v in zs):
            gbuf += struct.pack(f"<{len(zs)}f", *zs)
    total += write_gz(out / "graph.bin", bytes(gbuf))

    xs = [t[0] for t in tile_list]; ys = [t[1] for t in tile_list]
    manifest = {
        "city": city, "name": cfg["name"], "version": int(time.strftime("%Y%m%d%H%M")),
        "attribution": "© OpenStreetMap katkıcıları (ODbL)",
        "center": cfg["center"], "tileSize": TILE,
        "bounds": {"minX": min(xs) * TILE, "minY": min(ys) * TILE,
                   "maxX": (max(xs) + 1) * TILE, "maxY": (max(ys) + 1) * TILE},
        "roadClasses": {k: v[0] for k, v in ROAD_CLASSES.items()},
        "areaKinds": ["park", "orman", "su", "spor", "mezarlik", "otopark"],
        "tiles": tile_list,
        "pois": pois,
        "places": places,
        "fuel": fuel,
        "districts": districts,
        "streetNames": names,
        "edgeNames": edge_names,
        "stats": {"roads": len(roads), "buildings": len(buildings), "areas": len(areas),
                  "graphNodes": len(g_nodes), "graphEdges": len(g_edges),
                  "droppedNodes": all_nodes - len(g_nodes)},
    }
    from terrain import build_height
    hres = build_height(proj, manifest["bounds"])
    if hres:
        hdata, (hmin, hmax, hbase) = hres
        total += write_gz(out / "height.bin", hdata)
        manifest["terrain"] = "height.bin"
        log(f"arazi: {hmin:.0f}–{hmax:.0f} m (merkez {hbase:.0f} m)")
    else:
        log("arazi: DEM karosu yok, düz zemin")
    mtext = json.dumps(manifest, ensure_ascii=False, separators=(",", ":"))
    (out / "manifest.json").write_text(mtext)
    total += len(mtext.encode())

    update_index(city, cfg, {
        "name": cfg["name"], "plate": cfg.get("plate", 0), "version": manifest["version"],
        "sizeMB": round(total / 1e6, 1), "files": len(tile_list) + 2 + (1 if hres else 0), "tiles": len(tile_list), "pois": len(pois),
        "bundled": bool(cfg.get("bundled")),
    })
    pub = ROOT / "public/cities" / city
    if pub.exists():
        shutil.rmtree(pub)
    if cfg.get("bundled"):
        shutil.copytree(out, pub)
    log(f"karo: {len(tile_list)}  POI: {len(pois)}  paket: {total / 1e6:.1f} MB  süre: {time.time() - t0:.0f} sn")
    for key in cfg.get("mustHavePois", []):
        hits = [p["name"] for p in pois if fold(key) in fold(p["name"])]
        log(f"  POI '{key}': {'✓ ' + ', '.join(hits[:3]) if hits else '✗ YOK'}")


if __name__ == "__main__":
    if len(sys.argv) < 2:
        sys.exit("Kullanım: build_city.py <şehir> [şehir ...]")
    cfgs = load_configs()
    for c in sys.argv[1:]:
        if c not in cfgs:
            sys.exit(f"Bilinmeyen şehir: {c}. Seçenekler: {', '.join(sorted(cfgs))}")
        main(c, cfgs[c])

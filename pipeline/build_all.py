"""Tüm şehir paketlerini tek Türkiye PBF'inden toplu üretir.

Kullanım:
  .venv/bin/python pipeline/build_all.py              # 81 il (+ cities.json'daki ek şehirler)
  .venv/bin/python pipeline/build_all.py ankara izmir # yalnız bunlar
  .venv/bin/python pipeline/build_all.py --refresh    # önce Geofabrik'ten yeni Türkiye dosyasını indir

Kesme işi (osmium extract) tek geçişte yapılır: 655 MB dosya her şehir için ayrı ayrı okunmaz.
Hata veren şehir atlanır, sonda listelenir.
"""
from __future__ import annotations

import json
import subprocess
import sys
import time
import traceback

import build_city as bc

GEOFABRIK = "https://download.geofabrik.de/europe/turkey-latest.osm.pbf"
BATCH = 20  # osmium extract tek geçişte en fazla bu kadar çıktı (bellek)


def refresh() -> None:
    part = bc.RAW.with_suffix(".pbf.part")
    subprocess.run(["curl", "-L", "-C", "-", "-o", str(part), GEOFABRIK], check=True)
    subprocess.run(["osmium", "fileinfo", str(part)], check=True, stdout=subprocess.DEVNULL)
    part.replace(bc.RAW)
    bc.log("Türkiye dosyası güncellendi")


def extract_many(cities: dict) -> None:
    stale = [k for k in cities if bc.cut_is_stale(bc.WORK / f"{k}.osm.pbf")]
    bc.WORK.mkdir(parents=True, exist_ok=True)
    for i in range(0, len(stale), BATCH):
        part = stale[i:i + BATCH]
        conf = {"directory": str(bc.WORK), "extracts": [
            {"output": f"{k}.osm.pbf", "bbox": cities[k]["bbox"]} for k in part]}
        path = bc.WORK / "extracts.json"
        path.write_text(json.dumps(conf))
        bc.log(f"kesiliyor ({i + len(part)}/{len(stale)}): {', '.join(part)}")
        bc.run(["osmium", "extract", "-c", str(path), "-s", "complete_ways", str(bc.RAW), "--overwrite"])


def main(args: list[str]) -> None:
    if "--refresh" in args:
        refresh()
        args = [a for a in args if a != "--refresh"]
    cfgs = bc.load_configs()
    names = args or sorted(cfgs, key=lambda k: cfgs[k].get("plate", 999))
    unknown = [n for n in names if n not in cfgs]
    if unknown:
        sys.exit(f"Bilinmeyen: {', '.join(unknown)}")
    t0 = time.time()
    extract_many({k: cfgs[k] for k in names})
    failed = []
    for i, k in enumerate(names, 1):
        bc.log(f"=== {i}/{len(names)} {cfgs[k]['name']} ===")
        try:
            bc.main(k, cfgs[k])
        except Exception:  # bir şehir bozuksa diğerleri devam etsin
            traceback.print_exc()
            failed.append(k)
    idx = json.loads((bc.RELEASE / "index.json").read_text())["cities"]
    total = sum(c["sizeMB"] for c in idx.values())
    bc.log(f"bitti: {len(names) - len(failed)} şehir, toplam {total:.0f} MB, {(time.time() - t0) / 60:.1f} dk")
    if failed:
        bc.log(f"HATA: {', '.join(failed)}")


if __name__ == "__main__":
    main(sys.argv[1:])

"""Arazi yüksekliği: Copernicus DEM GLO-30 (ücretsiz) → şehir paketinde height.bin.

DEM karoları data/raw/dem/N37_00_E037_00.tif biçiminde durur (1°×1°, ~40 MB).
Copernicus bir yüzey modelidir (DSM: bina ve ağaç tepeleri dahil); binaları silmek için
önce yerel minimum, sonra ortalama süzgeci uygulanır (morfolojik açma ≈ çıplak zemin).

Biçim (gzip): b"CTH1", u16 nx, u16 ny, f32 x0, f32 y0, f32 step, f32 base,
sonra ny satır × nx int16: satır içinde fark kodlu, birim 0,25 m, base'e göre.
"""
from __future__ import annotations

import math
import struct
from pathlib import Path

import numpy as np

DEM_DIR = Path(__file__).resolve().parent.parent / "data/raw/dem"
STEP = 40.0   # ızgara aralığı (m)
UNIT = 0.25   # yükseklik birimi (m)


def _tile_name(lat: int, lon: int) -> str:
    return f"{'N' if lat >= 0 else 'S'}{abs(lat):02d}_00_{'E' if lon >= 0 else 'W'}{abs(lon):03d}_00.tif"


def _filter(a: np.ndarray, k: int, fn) -> np.ndarray:
    p = k // 2
    pad = np.pad(a, p, mode="edge")
    win = np.lib.stride_tricks.sliding_window_view(pad, (k, k))
    return fn(win, axis=(2, 3))


def _fill_nearest(a: np.ndarray) -> np.ndarray:
    """NaN hücreleri satır, sonra sütun boyunca en yakın dolu değerle doldurur (uçurum olmasın)."""
    def ffill(m):
        idx = np.where(~np.isnan(m), np.arange(m.shape[1]), 0)
        np.maximum.accumulate(idx, axis=1, out=idx)
        return m[np.arange(m.shape[0])[:, None], idx]
    for _ in range(2):
        a = ffill(a); a = ffill(a[:, ::-1])[:, ::-1]
        a = ffill(a.T).T; a = ffill(a.T[:, ::-1])[:, ::-1].T
    return np.nan_to_num(a, nan=0.0)


def build_height(proj, bounds: dict):
    """(veri, (min, maks, taban)) ya da DEM karosu eksikse None."""
    import tifffile

    lon0, lat0, kx, ky = proj.lon0, proj.lat0, proj.kx, proj.ky
    lon_a, lon_b = lon0 + bounds["minX"] / kx, lon0 + bounds["maxX"] / kx
    lat_a, lat_b = lat0 + bounds["minY"] / ky, lat0 + bounds["maxY"] / ky
    need = [(la, lo) for la in range(math.floor(lat_a), math.floor(lat_b) + 1)
            for lo in range(math.floor(lon_a), math.floor(lon_b) + 1)]
    missing = [_tile_name(*t) for t in need if not (DEM_DIR / _tile_name(*t)).exists()]
    if len(missing) == len(need):
        return None   # hiç DEM yok: düz zemin

    # gereken karoları tek bir mozaikte birleştir (satır 0 = kuzey)
    la0, la1 = min(t[0] for t in need), max(t[0] for t in need)
    lo0, lo1 = min(t[1] for t in need), max(t[1] for t in need)
    rows = []
    for la in range(la1, la0 - 1, -1):
        # eksik karo (deniz ya da yayımlanmamış sınır bölgesi): boş bırak, sonra en yakın kara değeriyle doldur
        rows.append(np.concatenate([tifffile.imread(DEM_DIR / _tile_name(la, lo)) if (DEM_DIR / _tile_name(la, lo)).exists()
                                    else np.full((3600, 3600), np.nan, np.float32) for lo in range(lo0, lo1 + 1)], axis=1))
    mosaic = np.concatenate(rows, axis=0).astype(np.float32)
    if np.isnan(mosaic).any():
        mosaic = _fill_nearest(mosaic)
    H, W = mosaic.shape
    n_lat, n_lon = la1 - la0 + 1, lo1 - lo0 + 1

    # yalnız şehir kutusunu (+pay) süz
    def px(lon, lat):
        return (lon - lo0) / n_lon * W, (la1 + 1 - lat) / n_lat * H
    xa, ya = px(lon_a, lat_b); xb, yb = px(lon_b, lat_a)
    c0, c1 = max(0, int(xa) - 8), min(W, int(xb) + 9)
    r0, r1 = max(0, int(ya) - 8), min(H, int(yb) + 9)
    sub = mosaic[r0:r1, c0:c1]
    sub = _filter(sub, 5, np.min)    # bina/ağaç tepelerini sil
    sub = _filter(sub, 7, np.mean)   # yumuşat
    sub = _filter(sub, 5, np.mean)

    nx = int((bounds["maxX"] - bounds["minX"]) / STEP) + 1
    ny = int((bounds["maxY"] - bounds["minY"]) / STEP) + 1
    xs = bounds["minX"] + np.arange(nx) * STEP
    ys = bounds["minY"] + np.arange(ny) * STEP
    gx, gy = np.meshgrid(xs, ys)
    fx, fy = px(lon0 + gx / kx, lat0 + gy / ky)
    fx = np.clip(fx - c0 - 0.5, 0, sub.shape[1] - 1.001)
    fy = np.clip(fy - r0 - 0.5, 0, sub.shape[0] - 1.001)
    ix, iy = fx.astype(int), fy.astype(int)
    tx, ty = fx - ix, fy - iy
    v = (sub[iy, ix] * (1 - tx) * (1 - ty) + sub[iy, ix + 1] * tx * (1 - ty)
         + sub[iy + 1, ix] * (1 - tx) * ty + sub[iy + 1, ix + 1] * tx * ty)

    # taban: şehir merkezi (0,0) yüksekliği → merkez y=0 kalır
    cx, cy = int(round(-bounds["minX"] / STEP)), int(round(-bounds["minY"] / STEP))
    base = float(v[min(max(cy, 0), ny - 1), min(max(cx, 0), nx - 1)])
    q = np.clip(np.round((v - base) / UNIT), -32000, 32000).astype(np.int32)
    d = np.diff(q, axis=1, prepend=0).astype(np.int16)
    head = struct.pack("<4sHHffff", b"CTH1", nx, ny, bounds["minX"], bounds["minY"], STEP, base)
    return head + d.tobytes(), (float(v.min()), float(v.max()), base)

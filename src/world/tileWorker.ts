// Karo işçisi: indir → aç → çözümle → mesh dizileri + çarpışma verisi üret.
// Ana iş parçacığı yalnızca BufferGeometry oluşturur.
import { ShapeUtils, Vector2 } from 'three';
import { SEG, fetchBinary, parseTile, pointInPoly, rng, type TileData } from './format';
import { hasTerrain, heightAt as H, loadHeight } from './terrain';

export interface MeshArrays { pos: Float32Array; nor?: Float32Array; uv?: Float32Array; col?: Float32Array; sty?: Float32Array; idx: Uint32Array }
export interface TileRequest {
  id: number; url: string; tx: number; ty: number; tileSize: number;
  heightUrl?: string;                                   // arazi (height.bin), yoksa düz
  dropRadius: { x: number; y: number; r: number }[];   // merkezi bu dairede kalan binaları at
  dropContain: { x: number; y: number }[];             // bu noktayı içeren binayı at
  trees: boolean;
  flora: [number[], number[]];                          // [sokak, park] tür ağırlıkları
}
export interface TileResult {
  id: number; tx: number; ty: number; error?: string;
  roads?: MeshArrays; dashes?: MeshArrays; areas?: MeshArrays; walls?: MeshArrays; roofs?: MeshArrays; deco?: { m: MeshArrays; x: number; y: number }[]; /* 2×2 parça */ signs?: MeshArrays;
  trees?: Float32Array;  // x, y, z, ölçek, renk indeksi, tür
  tanks?: Float32Array;  // x, y, z, açı
  lamps?: Float32Array;  // x, y, z, açı (direk yola bakar)
  col?: { bPts: Float32Array; bOff: Uint32Array; bBox: Float32Array; segs: Float32Array };
}

const ROOF_COLORS = ['#d9d4cc', '#cfc8bb', '#d4cbbb', '#c9c2b6'];
const AREA_COLORS = ['#7fb04f', '#6f9148', '#5d93c2', '#86b066', '#a9a68c', '#a3a3a3'];
const hex = (h: string) => [parseInt(h.slice(1, 3), 16) / 255, parseInt(h.slice(3, 5), 16) / 255, parseInt(h.slice(5, 7), 16) / 255].map(c => Math.pow(c, 2.2));
const P = (...c: string[]) => c.map(hex);
// bina türüne göre renkler (0 apartman, 1 ev, 2 ticari, 3 sanayi, 4 eski taş, 5 ibadet, 6 kamu,
// 7 gecekondu, 8 hastane, 9 AVM, 10 okul, 11 site apartmanı)
const PALETTES = [
  P('#efe6d2', '#e8d9bb', '#f3eee4', '#e6cfa8', '#f0dcc8', '#dfe3e0', '#ecd2b8', '#e9e1c7', '#f2e2c4', '#d9c9ae', '#f0d0b8', '#e3e8ea', '#f2e6b8', '#d8dccf', '#f0c9a8'),
  P('#f4ead8', '#efe0c4', '#e6d3b5', '#f2e6dc', '#ead8b0', '#f0d8c8'),
  P('#e8e4dc', '#dcdcd8', '#efe6d6', '#d6d0c4'),
  P('#c9c9c4', '#b8bcc0', '#d0ccc0', '#a9b4ba', '#c8bfae'),
  P('#e3d3b0', '#dccaa4', '#e8dbbf', '#d8c49c'),
  P('#ece4d2', '#e6dcc6'),
  P('#e6dccb', '#d9d2c6', '#e0d6c0'),
  P('#f2d7d5', '#d6e6f2', '#e3eccb', '#f6e7b0', '#efe9e1', '#e6cfb0', '#cfe3d8', '#f0c8b0', '#e2d6ef', '#bdb6aa', '#c9c2b5', '#f4f0e6'),
  P('#f4f6f8', '#eef2f5', '#f2f2ee'),
  P('#e9e3da', '#d9dee4', '#efe6d8', '#e4e8ec'),
  P('#e7b08c', '#e8c27a', '#d9a38a', '#f0d6b0', '#e9c9a6'),
  P('#f3efe8', '#e8e2d8', '#dfe4e8', '#f1e6d6', '#e9dccb', '#dde3dd', '#f0e0d0'),
];
const AC_RGB = hex('#dcdedd');
const GLASS = P('#cfe0ec', '#d6dde4', '#c4d6dc', '#e0e4e8', '#c9d8d0');
const SHOP_RGB = P('#c8382c', '#2f6db5', '#2e8b57', '#e0a02a', '#7a4ea3', '#d9d9d9', '#e86f2d', '#1f8a8a');
const TIN_RGB = P('#8a8f94', '#9a5a3a', '#7d8a8f', '#a86c45');
const TILE_RGB = P('#b5553b', '#a84c34', '#c0643f', '#9e4a36');
// Yol sınıfına göre asfalt tonu: otoyol koyu, ara sokak açık, servis yolu beton
const ROAD_RGB = ['#3f4247', '#43464b', '#4a4d52', '#505357', '#56595d', '#5d6064', '#62656a', '#6d6f72', '#77786f', '#4a4d52'].map(hex);
const WHITE = hex('#f1f1ea'), YELLOW = hex('#f2c230'), STEEL = hex('#b9bec4');
const GROUND = hex('#cdbb96'), HEDGE = hex('#5d8a48');
const CONCRETE = hex('#bdb8ae'), CONCRETE_DARK = hex('#8e8a82');
const SIDEWALK = hex('#b8b2a6'), BALLAST = hex('#6e6458'), SLEEPER = hex('#4a3b2c');
const ROOF_RGB = ROOF_COLORS.map(hex), AREA_RGB = AREA_COLORS.map(hex);

// Yol yüksekliği: büyük yol üstte kalsın (z-çakışmasını önler)
export const roadY = (cls: number) => 0.06 + (10 - cls) * 0.012;

class Geo {
  pos: number[] = []; nor: number[] = []; uv: number[] = []; col: number[] = []; sty: number[] = []; idx: number[] = [];
  get n() { return this.pos.length / 3; }
  v(x: number, y: number, z: number, nx = 0, ny = 1, nz = 0) { this.pos.push(x, y, z); this.nor.push(nx, ny, nz); }
  out(withUv = false, withCol = false): MeshArrays | undefined {
    if (!this.idx.length) return undefined;
    const r: MeshArrays = { pos: new Float32Array(this.pos), nor: new Float32Array(this.nor), idx: new Uint32Array(this.idx) };
    if (withUv) r.uv = new Float32Array(this.uv);
    if (withCol) r.col = new Float32Array(this.col);
    if (this.sty.length) r.sty = new Float32Array(this.sty);
    return r;
  }
}

/** Düz çokgen (yükseklik h): üçgenleri yukarı bakacak şekilde ekler. */
function flatPoly(g: Geo, pts: Float32Array, h: number, rgb?: number[], drape = false) {
  const n = pts.length / 2;
  if (n < 3) return;
  const contour: Vector2[] = [];
  for (let i = 0; i < n; i++) contour.push(new Vector2(pts[i * 2], pts[i * 2 + 1]));
  let faces: number[][];
  try { faces = ShapeUtils.triangulateShape(contour, []); } catch { return; }
  const base = g.n;
  for (let i = 0; i < n; i++) { g.v(pts[i * 2], h + (drape ? H(pts[i * 2], pts[i * 2 + 1]) : 0), -pts[i * 2 + 1]); if (rgb) g.col.push(...rgb); }
  for (const [a, b, c] of faces) {
    const cross = (pts[b * 2] - pts[a * 2]) * (pts[c * 2 + 1] - pts[a * 2 + 1]) - (pts[b * 2 + 1] - pts[a * 2 + 1]) * (pts[c * 2] - pts[a * 2]);
    if (cross >= 0) g.idx.push(base + a, base + b, base + c); else g.idx.push(base + a, base + c, base + b);
  }
}

/** Şerit: merkez çizgiden `off` kadar kaydırılmış, yarı genişliği hw. rgb verilirse köşe rengi yazar. */
function ribbon(g: Geo, p: Float32Array, hw: number, y: number, rgb?: number[], off = 0, zs?: Float32Array, down = false) {
  const n = p.length / 2;
  const base = g.n;
  for (let i = 0; i < n; i++) {
    const x = p[i * 2], z = p[i * 2 + 1];
    let dx0 = 0, dy0 = 0, dx1 = 0, dy1 = 0;
    if (i > 0) { dx0 = x - p[i * 2 - 2]; dy0 = z - p[i * 2 - 1]; const l = Math.hypot(dx0, dy0) || 1; dx0 /= l; dy0 /= l; }
    if (i < n - 1) { dx1 = p[i * 2 + 2] - x; dy1 = p[i * 2 + 3] - z; const l = Math.hypot(dx1, dy1) || 1; dx1 /= l; dy1 /= l; }
    if (i === 0) { dx0 = dx1; dy0 = dy1; }
    if (i === n - 1) { dx1 = dx0; dy1 = dy0; }
    let nx = -(dy0 + dy1), ny = dx0 + dx1;
    const l = Math.hypot(nx, ny) || 1; nx /= l; ny /= l;
    const miter = Math.min(3, 1 / Math.max(0.35, nx * -dy1 + ny * dx1));
    const a = (off + hw) * miter, b = (off - hw) * miter;
    const yy = y + (zs ? zs[i] : 0), ny2 = down ? -1 : 1;
    g.v(x + nx * a, yy, -(z + ny * a), 0, ny2, 0);
    g.v(x + nx * b, yy, -(z + ny * b), 0, ny2, 0);
    if (rgb) g.col.push(...rgb, ...rgb);
  }
  for (let i = 0; i < n - 1; i++) {
    const a = base + i * 2;
    if (down) g.idx.push(a, a + 3, a + 1, a, a + 2, a + 3);
    else g.idx.push(a, a + 1, a + 3, a, a + 3, a + 2);
  }
}

/** Yolun bir kenarı boyunca dikey perde: alt/üst yükseklik nokta başına (rampa dolgusu, köprü korkuluğu). */
function skirt(g: Geo, p: Float32Array, off: number, bot: (i: number) => number, top: (i: number) => number, rgb: number[]) {
  const n = p.length / 2;
  for (let i = 0; i < n - 1; i++) {
    const ax = p[i * 2], ay = p[i * 2 + 1], bx = p[i * 2 + 2], by = p[i * 2 + 3];
    const L = Math.hypot(bx - ax, by - ay); if (L < 0.01) continue;
    const ux = (bx - ax) / L, uy = (by - ay) / L, nx = -uy * Math.sign(off), ny = ux * Math.sign(off);
    const ox = -uy * off, oy = ux * off;
    if (top(i) - bot(i) < 0.02 && top(i + 1) - bot(i + 1) < 0.02) continue;
    const base = g.n;
    g.v(ax + ox, bot(i), -(ay + oy), nx, 0, -ny); g.v(bx + ox, bot(i + 1), -(by + oy), nx, 0, -ny);
    g.v(bx + ox, top(i + 1), -(by + oy), nx, 0, -ny); g.v(ax + ox, top(i), -(ay + oy), nx, 0, -ny);
    for (let k = 0; k < 4; k++) g.col.push(...rgb);
    if (off > 0) g.idx.push(base, base + 2, base + 1, base, base + 3, base + 2);
    else g.idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }
}

/** Kutu (köprü ayağı): taban merkezi x,y; a yarı genişlik; y0..y1 yükseklik. */
function box(g: Geo, x: number, y: number, a: number, y0: number, y1: number, rgb: number[]) {
  const c = [[-a, -a], [a, -a], [a, a], [-a, a]];
  for (let k = 0; k < 4; k++) {
    const [ax, ay] = c[k], [bx, by] = c[(k + 1) % 4], nx = (ax + bx) / (2 * a), ny = (ay + by) / (2 * a);
    const base = g.n;
    g.v(x + ax, y0, -(y + ay), nx, 0, -ny); g.v(x + bx, y0, -(y + by), nx, 0, -ny);
    g.v(x + bx, y1, -(y + by), nx, 0, -ny); g.v(x + ax, y1, -(y + ay), nx, 0, -ny);
    for (let i = 0; i < 4; i++) g.col.push(...rgb);
    g.idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }
}

function disc(g: Geo, x: number, z: number, r: number, y: number, rgb?: number[]) {
  if (r <= 0) return;
  const base = g.n, k = 10;
  g.v(x, y, -z);
  for (let i = 0; i < k; i++) { const a = (i / k) * Math.PI * 2; g.v(x + Math.cos(a) * r, y, -(z + Math.sin(a) * r)); }
  if (rgb) for (let i = 0; i <= k; i++) g.col.push(...rgb);
  for (let i = 0; i < k; i++) g.idx.push(base, base + 1 + i, base + 1 + ((i + 1) % k));
}

function dashes(g: Geo, p: Float32Array, y: number, rgb = WHITE, off = 0, zs?: Float32Array) {
  let carry = 0;
  for (let i = 0; i < p.length / 2 - 1; i++) {
    const x0 = p[i * 2], z0 = p[i * 2 + 1], dx = p[i * 2 + 2] - x0, dz = p[i * 2 + 3] - z0;
    const L = Math.hypot(dx, dz); if (L < 0.01) continue;
    const ux = dx / L, uz = dz / L, w = 0.12;
    for (let s = carry; s < L - 3; s += 9) {
      const ax = x0 + ux * s + uz * off, az = z0 + uz * s - ux * off, bx = ax + ux * 3, bz = az + uz * 3;
      const base = g.n, za = y + (zs ? zs[i] + (zs[i + 1] - zs[i]) * s / L : 0), zb = y + (zs ? zs[i] + (zs[i + 1] - zs[i]) * (s + 3) / L : 0);
      g.v(ax - uz * w, za, -(az + ux * w)); g.v(ax + uz * w, za, -(az - ux * w));
      g.v(bx - uz * w, zb, -(bz + ux * w)); g.v(bx + uz * w, zb, -(bz - ux * w));
      g.idx.push(base, base + 1, base + 3, base, base + 3, base + 2);
      for (let k = 0; k < 4; k++) g.col.push(...rgb);
      carry = s + 9 - L;
    }
    carry = Math.max(0, carry);
  }
}

/** Düz üçgen (kendi normaliyle); normal `out` yönüne bakacak şekilde çevrilir. */
function tri(g: Geo, a: number[], b: number[], c: number[], rgb: number[], out: number[]) {
  const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
  let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
  const l = Math.hypot(nx, ny, nz) || 1; nx /= l; ny /= l; nz /= l;
  const flip = nx * out[0] + ny * out[1] + nz * out[2] < 0;
  if (flip) { nx = -nx; ny = -ny; nz = -nz; }
  const base = g.n;
  for (const v of flip ? [a, c, b] : [a, b, c]) { g.v(v[0], v[1], v[2], nx, ny, nz); g.col.push(...rgb); }
  g.idx.push(base, base + 1, base + 2);
}

/** Dörtgen tabana beşik çatı: mahya uzun kenara paralel. Alın üçgenleri duvar renginde. */
function gableRoof(g: Geo, p: Float32Array, h: number, rgb: number[], wallRgb: number[]) {
  const P = [0, 1, 2, 3].map(i => [p[i * 2], p[i * 2 + 1]]);
  const d = (a: number[], b: number[]) => Math.hypot(a[0] - b[0], a[1] - b[1]);
  const k = d(P[0], P[1]) >= d(P[1], P[2]) ? 0 : 1;
  const [A, B, C, D] = [P[k], P[k + 1], P[(k + 2) % 4], P[(k + 3) % 4]];
  const short = d(B, C), rh = Math.min(2.4, short * 0.32);
  const mid = (a: number[], b: number[]) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  const ra = mid(D, A), rb = mid(B, C), cx = (A[0] + C[0]) / 2, cy = (A[1] + C[1]) / 2;
  const V = (q: number[], y: number) => [q[0], y, -q[1]];
  const e = 0.35; // saçak payı
  const ext = (q: number[]) => [q[0] + (q[0] - cx) * e / short * 2, q[1] + (q[1] - cy) * e / short * 2];
  const [eA, eB, eC, eD] = [ext(A), ext(B), ext(C), ext(D)];
  const up = (q: number[]) => [q[0] - cx, 3, -(q[1] - cy)];
  tri(g, V(eA, h - 0.15), V(eB, h - 0.15), V(rb, h + rh), rgb, up(mid(A, B)));
  tri(g, V(eA, h - 0.15), V(rb, h + rh), V(ra, h + rh), rgb, up(mid(A, B)));
  tri(g, V(eC, h - 0.15), V(eD, h - 0.15), V(ra, h + rh), rgb, up(mid(C, D)));
  tri(g, V(eC, h - 0.15), V(ra, h + rh), V(rb, h + rh), rgb, up(mid(C, D)));
  const side = (q: number[]) => [q[0] - cx, 0, -(q[1] - cy)];
  tri(g, V(D, h), V(A, h), V(ra, h + rh), wallRgb, side(ra));
  tri(g, V(B, h), V(C, h), V(rb, h + rh), wallRgb, side(rb));
}

/** Düz çatı kenarına alçak duvar (korkuluk). */
function parapet(g: Geo, p: Float32Array, h: number, rgb: number[]) {
  const n = p.length / 2, t = 0.25, ph = 0.7;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n, ax = p[i * 2], ay = p[i * 2 + 1], bx = p[j * 2], by = p[j * 2 + 1];
    const L = Math.hypot(bx - ax, by - ay); if (L < 0.3) continue;
    const nx = (by - ay) / L, ny = -(bx - ax) / L; // dış normal (x, y)
    // dış yüz + üst yüz + iç yüz
    const faces: [number[], number[], number[], number[], number[]][] = [
      [[ax, h, -ay], [bx, h, -by], [bx, h + ph, -by], [ax, h + ph, -ay], [nx, 0, -ny]],
      [[ax, h + ph, -ay], [bx, h + ph, -by], [bx - nx * t, h + ph, -(by - ny * t)], [ax - nx * t, h + ph, -(ay - ny * t)], [0, 1, 0]],
      [[ax - nx * t, h, -(ay - ny * t)], [bx - nx * t, h, -(by - ny * t)], [bx - nx * t, h + ph, -(by - ny * t)], [ax - nx * t, h + ph, -(ay - ny * t)], [-nx, 0, ny]],
    ];
    for (const [a, b, c, d, o] of faces) { tri(g, a, b, c, rgb, o); tri(g, a, c, d, rgb, o); }
  }
}

/** Çizgiyi en çok `maxL` metrelik parçalara böler (araziye otursun); z varsa ara değerler. */
function densify(p: Float32Array, z: Float32Array | undefined, maxL: number): [Float32Array, Float32Array | undefined] {
  const n = p.length / 2, out: number[] = [p[0], p[1]], oz: number[] = z ? [z[0]] : [];
  for (let i = 0; i < n - 1; i++) {
    const L = Math.hypot(p[i * 2 + 2] - p[i * 2], p[i * 2 + 3] - p[i * 2 + 1]), k = Math.max(1, Math.ceil(L / maxL));
    for (let j = 1; j <= k; j++) {
      const t = j / k;
      out.push(p[i * 2] + (p[i * 2 + 2] - p[i * 2]) * t, p[i * 2 + 1] + (p[i * 2 + 3] - p[i * 2 + 1]) * t);
      if (z) oz.push(z[i] + (z[i + 1] - z[i]) * t);
    }
  }
  return [new Float32Array(out), z ? new Float32Array(oz) : undefined];
}

/** Karo zemini: arazi ızgarası (16 m), kum rengi. */
function groundGrid(g: Geo, tx: number, ty: number, T: number) {
  const N = 32, st = T / N, base = g.n, rgb = GROUND;
  for (let j = 0; j <= N; j++) for (let i = 0; i <= N; i++) {
    const x = tx * T + i * st, y = ty * T + j * st, h = H(x, y);
    const nx = H(x - 1, y) - H(x + 1, y), nz = H(x, y + 1) - H(x, y - 1), l = Math.hypot(nx, 2, nz);
    g.v(x, h - 0.03, -y, nx / l, 2 / l, nz / l); g.col.push(...rgb);
  }
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const a = base + j * (N + 1) + i;
    g.idx.push(a, a + 1, a + N + 2, a, a + N + 2, a + N + 1);
  }
}

function densifyRing(p: Float32Array, maxL: number) {
  const n = p.length / 2, out: number[] = [];
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n, L = Math.hypot(p[j * 2] - p[i * 2], p[j * 2 + 1] - p[i * 2 + 1]), k = Math.max(1, Math.ceil(L / maxL));
    for (let m = 0; m < k; m++) out.push(p[i * 2] + (p[j * 2] - p[i * 2]) * m / k, p[i * 2 + 1] + (p[j * 2 + 1] - p[i * 2 + 1]) * m / k);
  }
  return new Float32Array(out);
}

function polyArea(p: Float32Array) {
  let a = 0; const n = p.length / 2;
  for (let i = 0, j = n - 1; i < n; j = i++) a += p[j * 2] * p[i * 2 + 1] - p[i * 2] * p[j * 2 + 1];
  return a / 2;
}

function build(req: TileRequest, d: TileData): TileResult {
  const R = rng(((req.tx * 73856093) ^ (req.ty * 19349663)) >>> 0);
  const roads = new Geo(), dash = new Geo(), areas = new Geo(), walls = new Geo(), roofs = new Geo(), decos = [0, 1, 2, 3].map(() => new Geo()), signs = new Geo();
  const trees: number[] = [], tanks: number[] = [];
  const segs: number[] = [];

  const terr = hasTerrain();
  // Arazi zemini + alanlar (park, su…) araziye serilir
  if (terr) groundGrid(areas, req.tx, req.ty, req.tileSize);
  for (const a of d.areas) {
    const ap = terr ? densifyRing(a.pts, 12) : a.pts;
    flatPoly(areas, ap, (terr ? 0.12 : 0.02) + (a.k === 2 ? 0.005 : 0), AREA_RGB[a.k] ?? AREA_RGB[0], terr);
    // park: çevresinde alçak çit (bodur çalı), park alanı uzaktan seçilsin
    if (a.k === 0 && Math.abs(polyArea(a.pts)) > 400) {
      const ring = new Float32Array(ap.length + 2); ring.set(ap); ring[ap.length] = ap[0]; ring[ap.length + 1] = ap[1];
      const gh = (i: number) => H(ring[i * 2], ring[i * 2 + 1]);
      skirt(areas, ring, 0.01, i => gh(i), i => gh(i) + 0.75, HEDGE);
      skirt(areas, ring, -0.01, i => gh(i), i => gh(i) + 0.75, HEDGE);
    }
  }

  // Yollar (büyük sınıf en son ki üstte görünsün)
  const sorted = d.roads.slice().sort((a, b) => b.cls - a.cls);
  const trams = sorted.filter(r => r.cls === 10);
  // yüksek yollar (köprü/rampa) en son çizilir ki alttaki yolların üstünde kalsın
  sorted.sort((a, b) => (a.z ? 1 : 0) - (b.z ? 1 : 0));
  for (const r of sorted) {
    if (r.cls === 10) continue;
    const hw = r.w / 2, y = roadY(r.cls) + (terr ? 0.08 : 0), rgb = ROAD_RGB[r.cls] ?? ROAD_RGB[6];
    // bz: köprü yüksekliği (zemine göre, çarpışma katmanı); zs: çizim yüksekliği (arazi + köprü)
    const [p, bz] = terr ? densify(r.pts, r.z, 8) : [r.pts, r.z];
    const n = p.length / 2, zAt = (i: number) => (bz ? bz[i] : 0);
    const gz = new Float32Array(n); for (let i = 0; i < n; i++) gz[i] = H(p[i * 2], p[i * 2 + 1]);
    const zs = terr || bz ? gz.map((g0, i) => g0 + zAt(i)) : undefined;
    // kaldırım: tüm yolların altında, ara sokaklar ve ana caddelerde
    if (r.cls >= 2 && r.cls <= 7 && !r.bridge) ribbon(roads, p, hw + 1.7, 0.045, SIDEWALK, 0, zs);
    ribbon(roads, p, hw, y, rgb, 0, zs);
    disc(roads, p[0], p[1], zAt(0) > 0.5 ? 0 : hw, y - 0.001 + gz[0], rgb);
    disc(roads, p[p.length - 2], p[p.length - 1], zAt(n - 1) > 0.5 ? 0 : hw, y - 0.001 + gz[n - 1], rgb);
    const ly = y + 0.01;
    if (r.cls <= 3 && r.w >= 9) {                       // ana yol: kenar çizgileri
      ribbon(dash, p, 0.1, ly, WHITE, hw - 0.45, zs); ribbon(dash, p, 0.1, ly, WHITE, -(hw - 0.45), zs);
    }
    if (!r.ow && r.cls <= 2 && r.w >= 10) {             // bölünmemiş ana yol: çift sarı orta çizgi
      ribbon(dash, p, 0.08, ly, YELLOW, 0.2, zs); ribbon(dash, p, 0.08, ly, YELLOW, -0.2, zs);
    } else if (r.w >= 6 && !r.ow && r.cls <= 6) dashes(dash, p, ly, WHITE, 0, zs);
    else if (r.ow && r.w >= 9 && r.cls <= 4) { dashes(dash, p, ly, WHITE, r.w / 4, zs); dashes(dash, p, ly, WHITE, -r.w / 4, zs); }
    if (bz && zs) {
      // köprü: tabla altı, korkuluk, ayaklar; rampa: toprak dolgu yerine beton perde
      const deck = (i: number) => bz[i] > 2.6;
      const bot = (i: number) => (deck(i) ? zs[i] - 0.9 : gz[i] - 0.3), top = (i: number) => zs[i] + y + (bz[i] > 0.8 ? 0.95 : 0.02);
      for (const side of [1, -1]) {
        skirt(roads, p, side * (hw + 0.25), bot, top, CONCRETE);
        skirt(roads, p, side * (hw + 0.05), i => zs[i] + y, top, CONCRETE);   // korkuluğun iç yüzü
      }
      ribbon(roads, p, hw + 0.25, -0.9, CONCRETE_DARK, 0, zs, true);
      let carry = 8;
      for (let i = 0; i < n - 1; i++) {
        const x0 = p[i * 2], y0 = p[i * 2 + 1], dx = p[i * 2 + 2] - x0, dy = p[i * 2 + 3] - y0, L = Math.hypot(dx, dy);
        let s = carry;
        for (; s < L; s += 22) {
          const zz = bz[i] + (bz[i + 1] - bz[i]) * s / L, g0 = gz[i] + (gz[i + 1] - gz[i]) * s / L;
          if (zz > 2.6) box(roads, x0 + dx * s / L, y0 + dy * s / L, Math.min(0.8, hw * 0.3), g0 - 0.3, g0 + zz - 0.85, CONCRETE);
        }
        carry = s - L;
      }
    }
    for (let i = 0; i < n - 1; i++) segs.push(p[i * 2], p[i * 2 + 1], p[i * 2 + 2], p[i * 2 + 3], hw, r.cls, zAt(i), zAt(i + 1));
  }

  // Tramvay: balast + travers (yolun altında kalır, cadde içindeyse yalnız raylar görünür) + raylar en üstte
  for (const r of trams) {
    const [p] = terr ? densify(r.pts, undefined, 8) : [r.pts];
    const tz = terr ? new Float32Array(p.length / 2).map((_, i) => H(p[i * 2], p[i * 2 + 1]) + 0.08) : undefined;
    ribbon(roads, p, 1.6, 0.05, BALLAST, 0, tz);
    for (let i = 0; i < p.length / 2 - 1; i++) {
      const x0 = p[i * 2], z0 = p[i * 2 + 1], dx = p[i * 2 + 2] - x0, dz = p[i * 2 + 3] - z0, L = Math.hypot(dx, dz);
      if (L < 0.01) continue;
      const ux = dx / L, uz = dz / L;
      for (let s2 = 0.4; s2 < L; s2 += 1.4) {
        const cx = x0 + ux * s2, cz = z0 + uz * s2, base = roads.n;
        for (const [a, b] of [[-0.12, -1.15], [-0.12, 1.15], [0.12, 1.15], [0.12, -1.15]])
          roads.v(cx + ux * a - uz * b, 0.052 + (tz ? tz[i] + (tz[i + 1] - tz[i]) * s2 / L : 0), -(cz + uz * a + ux * b));
        roads.idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
        for (let k = 0; k < 4; k++) roads.col.push(...SLEEPER);
      }
    }
    for (const o of [-0.72, 0.72]) ribbon(dash, p, 0.07, 0.205, STEEL, o, tz);
  }

  // yol üstünde ağaç/lamba olmasın: segmentleri 32 m'lik kovalara dağıt, yakınlık sorgusu
  const B = 32, buckets = new Map<number, number[]>();
  for (let i = 0; i < segs.length; i += SEG) {
    const r = segs[i + 4] + 3;
    const bx0 = Math.floor((Math.min(segs[i], segs[i + 2]) - r) / B), bx1 = Math.floor((Math.max(segs[i], segs[i + 2]) + r) / B);
    const by0 = Math.floor((Math.min(segs[i + 1], segs[i + 3]) - r) / B), by1 = Math.floor((Math.max(segs[i + 1], segs[i + 3]) + r) / B);
    for (let bx = bx0; bx <= bx1; bx++) for (let by = by0; by <= by1; by++) {
      const k = bx * 100003 + by; let a = buckets.get(k); if (!a) buckets.set(k, a = []); a.push(i);
    }
  }
  const onRoad = (x: number, y: number, margin: number, maxCls = 99) => {
    const a = buckets.get(Math.floor(x / B) * 100003 + Math.floor(y / B));
    if (!a) return false;
    for (const i of a) {
      const ax = segs[i], ay = segs[i + 1], dx = segs[i + 2] - ax, dy = segs[i + 3] - ay;
      const L2 = dx * dx + dy * dy || 1, t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / L2));
      if (segs[i + 5] > maxCls) continue;
      if (segs[i + 6] > 2.6 && segs[i + 7] > 2.6) continue; // köprü altı: zemin serbest
      if (Math.hypot(ax + dx * t - x, ay + dy * t - y) < segs[i + 4] + margin) return true;
    }
    return false;
  };

  // Binalar
  const bPts: number[] = [], bOff: number[] = [], bBox: number[] = [];
  d.buildings.forEach((b, bi) => {
    const p = b.pts, n = p.length / 2;
    let cx = 0, cy = 0, minX = 1e9, minY = 1e9, maxX = -1e9, maxY = -1e9;
    for (let i = 0; i < n; i++) {
      const x = p[i * 2], y = p[i * 2 + 1]; cx += x; cy += y;
      minX = Math.min(minX, x); maxX = Math.max(maxX, x); minY = Math.min(minY, y); maxY = Math.max(maxY, y);
    }
    cx /= n; cy /= n;
    if (req.dropRadius.some(c => Math.hypot(cx - c.x, cy - c.y) < c.r)) return;
    if (req.dropContain.some(c => c.x > minX && c.x < maxX && c.y > minY && c.y < maxY && pointInPoly(c.x, c.y, p))) return;

    const br = rng((req.tx * 7919 + req.ty * 104729 + bi * 31) >>> 0);
    // yokuşta bina en alçak köşesine oturur; duvar zemin altına 0,6 m iner (boşluk kalmaz)
    let base = 0; if (terr) { base = Infinity; for (let i = 0; i < n; i++) base = Math.min(base, H(p[i * 2], p[i * 2 + 1])); }
    const foot = terr ? -0.6 : 0;
    const half = req.tileSize / 2, deco = decos[(cx - req.tx * req.tileSize > half ? 1 : 0) + (cy - req.ty * req.tileSize > half ? 2 : 0)];
    const h = b.h, kind = b.kind, area = Math.abs(polyArea(p));
    const pal = PALETTES[kind] ?? PALETTES[0];
    let wall = pal[Math.floor(br() * pal.length)];
    // cephe stili (facade.ts atlası)
    const APT = [0, 1, 13, 14];
    let style = kind === 1 ? 6 : kind === 3 ? 5 : kind === 4 ? 3 : kind === 5 ? 7 : kind === 6 ? (br() < 0.5 ? 7 : 1)
      : kind === 2 ? (h > 14 || br() < 0.35 ? 2 : APT[Math.floor(br() * 4)])
      : kind === 7 ? (br() < 0.3 ? 15 : 8) : kind === 8 ? 10 : kind === 9 ? (br() < 0.5 ? 11 : 2) : kind === 10 ? 12
      : kind === 11 ? (br() < 0.75 ? 9 : 14) : APT[Math.floor(br() * 4)];
    // briket gecekondu sıvasız: gri-bej
    if (style === 15) wall = hex(br() < 0.5 ? '#d9d4ca' : '#cfc8bb');
    if (kind === 0 && h > 28 && br() < 0.3) style = 2;
    if (style === 2) wall = GLASS[Math.floor(br() * GLASS.length)];
    const seed = Math.floor(br() * 80) / 89, sty = style + seed;
    // ana caddeye bakan apartman/ticari binanın zemin katı dükkân
    const flatBlock = (kind === 0 || kind === 2 || kind === 11) && h > 5, side = br() < 0.2; // side: ara sokakta da dükkân
    /** Duvar bir yola bakıyor mu? Dışa doğru yoklar; 2 cadde, 1 ara sokak, 0 hiçbiri. */
    const facing = (mx: number, my: number, uy: number, ux: number) => {
      for (const d2 of [3, 6.5, 10, 14, 18]) { const x = mx + uy * d2, y = my - ux * d2; if (onRoad(x, y, 2, 8)) return onRoad(x, y, 2, 5) ? 2 : 1; }
      return 0;
    };
    // apartmanlarda zemin kat koyu taban (iki renkli cephe)
    const plinth = (kind === 0 || kind === 11) && h > 7 && br() < 0.6 ? wall.map(c => c * (0.55 + br() * 0.2)) : null;
    let u = 0;
    const quadTo = (g: Geo, ax: number, ay: number, bx: number, by: number, nx: number, nz: number, y0: number, y1: number, u0: number, u1: number, v0: number, v1: number, rgb: number[], st: number) => {
      const vi = g.n;
      g.v(ax, base + y0, -ay, nx, 0, nz); g.v(bx, base + y0, -by, nx, 0, nz); g.v(bx, base + y1, -by, nx, 0, nz); g.v(ax, base + y1, -ay, nx, 0, nz);
      g.uv.push(u0, v0, u1, v0, u1, v1, u0, v1);
      if (st >= 0) for (let k = 0; k < 4; k++) { g.col.push(...rgb); g.sty.push(st); }
      g.idx.push(vi, vi + 1, vi + 2, vi, vi + 2, vi + 3);
    };
    const quad = (ax: number, ay: number, bx: number, by: number, nx: number, nz: number, y0: number, y1: number, u0: number, u1: number, rgb: number[], st: number) =>
      quadTo(walls, ax, ay, bx, by, nx, nz, y0, y1, u0, u1, y0 / 3.1, y1 / 3.1, rgb, st);
    const floors = Math.floor(h / 3.1 + 0.05), slabRgb = wall.map(c => c * 0.85 + 0.1), balc = style === 9 ? 19 : br() < 0.55 ? 16 : 18, acs = kind === 0 || kind === 2 || kind === 7;
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      const ax = p[i * 2], ay = p[i * 2 + 1], bx = p[j * 2], by = p[j * 2 + 1];
      const dx = bx - ax, dy = by - ay, L = Math.hypot(dx, dy);
      if (L < 0.05) continue;
      const nx = dy / L, nz = dx / L, ux = dx / L, uy = dy / L; // dışa bakan normal (CCW çokgen); düzlemde dışarısı (uy, -ux)
      // pencere aralığı duvara tam otursun: kenar boyunca tam sayıda hücre
      const cells = Math.max(1, Math.round(L / 4.2)), u0 = u, u1 = u + cells, cw = L / cells;
      const f = kind === 0 || kind === 2 || kind === 7 || kind === 11 ? facing(ax + dx / 2, ay + dy / 2, uy, ux) : 0;
      // yola bakmayan yüzde balkon yok; çok dar duvar sağır
      const st = L < 2.2 && style !== 2 ? 18 + seed : !f && (style === 0 || style === 13) ? 1 + seed : sty;
      const shop = flatBlock && L > 3 && (f === 2 || (f === 1 && side)), ground = shop ? 3.1 : foot;
      if (shop) quad(ax, ay, bx, by, nx, nz, foot, 0, u0, u1, slabRgb, 18 + seed);
      else if (plinth) quad(ax, ay, bx, by, nx, nz, foot, 3.1, u0, u1, plinth, (st | 0) === 0 || (st | 0) === 13 ? 1 + seed : st);
      quad(ax, ay, bx, by, nx, nz, plinth && !shop ? 3.1 : ground, h, u0, u1, wall, st);
      /** Duvara takılı kutu: ön, iki yan, alt (üst yalnız istenirse). s duvar boyunca, o dışa doğru metre. */
      const bump = (g: Geo, s0: number, s1: number, o: number, y0: number, y1: number, rgb: number[], front: number, uv: number[], sideSt: number, top: boolean) => {
        const X = (s: number, q: number) => ax + ux * s + uy * q, Y = (s: number, q: number) => ay + uy * s - ux * q;
        quadTo(g, X(s0, o), Y(s0, o), X(s1, o), Y(s1, o), nx, nz, y0, y1, uv[0], uv[1], uv[2], uv[3], rgb, front);
        const su = sideSt >= 0 ? [0, 0.3, uv[2], uv[3]] : [uv[0], uv[0] + 0.004, uv[2], uv[3]];
        quadTo(g, X(s0, 0), Y(s0, 0), X(s0, o), Y(s0, o), -ux, uy, y0, y1, su[0], su[1], su[2], su[3], rgb, sideSt);
        quadTo(g, X(s1, o), Y(s1, o), X(s1, 0), Y(s1, 0), ux, -uy, y0, y1, su[0], su[1], su[2], su[3], rgb, sideSt);
        for (const [yy, ny] of top ? [[y0, -1], [y1, 1]] : [[y0, -1]]) {
          const vi = g.n;
          for (const [s, q] of [[s0, 0], [s1, 0], [s1, o], [s0, o]]) g.v(X(s, q), base + yy, -Y(s, q), 0, ny, 0);
          if (sideSt >= 0) { g.uv.push(0.1, 0.1, 0.4, 0.1, 0.4, 0.3, 0.1, 0.3); for (let k = 0; k < 4; k++) { g.col.push(...rgb); g.sty.push(18.25); } }
          else for (let k = 0; k < 4; k++) g.uv.push(uv[0] + 0.004, uv[2] + 0.004);
          if (ny < 0) g.idx.push(vi, vi + 2, vi + 1, vi, vi + 3, vi + 2); else g.idx.push(vi, vi + 1, vi + 2, vi, vi + 2, vi + 3);
        }
      };
      if (shop) for (let c = 0; c < cells;) {
        const w = Math.min(cells - c, br() < 0.45 ? 2 : 1), s0 = c * cw, s1 = (c + w) * cw, P = (s: number) => [ax + ux * s, ay + uy * s] as const, [qx, qy] = P(s0), [rx, ry] = P(s1);
        quad(qx, qy, rx, ry, nx, nz, 0, 3.1, u0 + c, u0 + c + w, slabRgb, (br() < 0.14 ? 17 : 4) + seed);
        if (deco.n < 30000) {
          const k = Math.floor(br() * 42), cu = (k % 3) / 3, cv = 1 - (Math.floor(k / 3) + 1) / 14;
          bump(signs, s0 + 0.12, s1 - 0.12, 0.28, 2.5, 3.2, slabRgb, -1, [cu + 0.002, cu + 0.331, cv + 0.002, cv + 0.069], -1, true);
          if (br() < 0.45) { // eğik tente
            const rgb = SHOP_RGB[Math.floor(br() * SHOP_RGB.length)], a0 = s0 + 0.15, a1 = s1 - 0.15, m = Math.max(2, Math.round((a1 - a0) / 0.5));
            for (let q = 0; q < m; q++) {
              const e0 = a0 + (a1 - a0) * q / m, e1 = a0 + (a1 - a0) * (q + 1) / m, vi = deco.n, cc = q % 2 ? rgb : hex('#efe9dc');
              for (const [s, o, y] of [[e0, 0.05, 2.62], [e1, 0.05, 2.62], [e1, 1.25, 2.2], [e0, 1.25, 2.2]]) { deco.v(ax + ux * s + uy * o, base + y, -(ay + uy * s - ux * o), nx * 0.4, 0.9, nz * 0.4); deco.col.push(...cc); deco.sty.push(18.25); }
              deco.uv.push(0.1, 0.9, 0.4, 0.9, 0.4, 0.5, 0.1, 0.5); deco.idx.push(vi, vi + 3, vi + 2, vi, vi + 2, vi + 1, vi, vi + 2, vi + 3, vi, vi + 1, vi + 2);
            }
          }
        }
        c += w;
      }
      // balkon, cumba, klima: yola bakan yüzde gerçek çıkıntı
      if (f && deco.n < 30000 && L > 3 && st < 17) {
        const cell = Math.floor(st);
        for (let c = 0; c < cells; c++) {
          const s = c * cw;
          if (cell === 13) { if (floors > 1) bump(deco, s + cw * 0.2, s + cw * 0.8, 0.75, 3.1, Math.min(h, floors * 3.1), wall, st, [u0 + c + 0.2, u0 + c + 0.8, 1, Math.min(h / 3.1, floors)], 18 + seed, true); continue; }
          for (let fl = 1; fl < floors && fl < 9; fl++) {
            if (cell === 0) bump(deco, s + cw * 0.15, s + cw * 0.86, 1.15, fl * 3.1 - 0.02, fl * 3.1 + 1.08, slabRgb, balc + 0.25, [0.02, 0.98, 0.02, 0.98], balc + 0.25, fl < 3);
            else if (cell === 9) bump(deco, s + cw * 0.04, s + cw * 0.67, 1.25, fl * 3.1 - 0.02, fl * 3.1 + 1.08, slabRgb, 19.25, [0.02, 0.98, 0.02, 0.98], 19.25, fl < 3);
            else if (acs && (cell === 1 || cell === 8) && br() < 0.4) bump(deco, s + cw * 0.73, s + cw * 0.9, 0.34, fl * 3.1 + 1.0, fl * 3.1 + 1.55, AC_RGB, 18.25, [0.1, 0.4, 0.1, 0.3], 18.25, false);
          }
        }
      }
      u = u1;
    }
    // çatı: küçük dörtgen ev/bina → kiremit beşik çatı, diğerleri düz (taş binada açık taş)
    const gable = n === 4 && h <= 9 && kind < 8 && (kind === 1 || (kind === 7 ? br() < 0.35 : area < 220 && kind !== 3 && kind !== 5 && br() < 0.7));
    // gecekondu çatısı: çoğu düz beton, bazısı paslı/gri sac
    const gRoof = kind === 7 ? (br() < 0.5 ? TIN_RGB[Math.floor(br() * TIN_RGB.length)] : TILE_RGB[Math.floor(br() * TILE_RGB.length)]) : TILE_RGB[Math.floor(br() * TILE_RGB.length)];
    if (gable) gableRoof(roofs, p, base + h, gRoof, wall);
    else {
      const roof = kind === 4 || kind === 5 ? hex('#e4d8bd') : ROOF_RGB[Math.floor(br() * ROOF_RGB.length)];
      flatPoly(roofs, p, base + h, roof);
      if (h > 6 && kind !== 3 && kind !== 7) parapet(roofs, p, base + h, wall);
    }
    // Çatı üstü: su deposu + güneş paneli
    if (!gable && area > 60 && h < 45) {
      const k = Math.floor(br() * 3);
      for (let t = 0; t < k; t++) for (let tries = 0; tries < 6; tries++) {
        const x = minX + br() * (maxX - minX), y = minY + br() * (maxY - minY);
        if (pointInPoly(x, y, p)) { tanks.push(x, base + h, -y, br() * Math.PI); break; }
      }
    }
    for (let i = 0; i < n * 2; i++) bPts.push(p[i]);
    bOff.push(bPts.length);
    bBox.push(minX, minY, maxX, maxY);
  });

  const bPtsF = new Float32Array(bPts), bOffU = new Uint32Array(bOff), bBoxF = new Float32Array(bBox);
  const inBuilding = (x: number, y: number) => {
    for (let i = 0, s = 0; i < bOffU.length; s = bOffU[i++]) {
      if (x < bBoxF[i * 4] || y < bBoxF[i * 4 + 1] || x > bBoxF[i * 4 + 2] || y > bBoxF[i * 4 + 3]) continue;
      if (pointInPoly(x, y, bPtsF, s, (bOffU[i] - s) / 2)) return true;
    }
    return false;
  };

  if (req.trees) {
    const pick = (w: number[]) => { let k = R() * w.reduce((a, b) => a + b, 0), i = 0; while (i < w.length - 1 && (k -= w[i]) > 0) i++; return i; };
    // Park/orman ağaçları
    for (const a of d.areas) {
      if (a.k !== 0 && a.k !== 1) continue;
      const p = a.pts; let minX = 1e9, minY = 1e9, maxX = -1e9, maxY = -1e9;
      for (let i = 0; i < p.length; i += 2) { minX = Math.min(minX, p[i]); maxX = Math.max(maxX, p[i]); minY = Math.min(minY, p[i + 1]); maxY = Math.max(maxY, p[i + 1]); }
      const count = Math.min(300, Math.floor(Math.abs(polyArea(p)) / (a.k === 1 ? 70 : 140)));
      for (let t = 0; t < count * 2 && trees.length / 6 < 1800; t++) {
        const x = minX + R() * (maxX - minX), y = minY + R() * (maxY - minY);
        if (pointInPoly(x, y, p) && !inBuilding(x, y) && !onRoad(x, y, 2)) trees.push(x, H(x, y), -y, 0.8 + R() * 0.55, Math.floor(R() * 4), pick(req.flora[1]));
        if (t >= count * 2) break;
      }
    }
    // Kaldırım ağaçları
    for (const r of d.roads) {
      if (r.cls < 3 || r.cls > 6) continue;
      const p = r.pts, off = r.w / 2 + 2.2;
      for (let i = 0; i < p.length / 2 - 1; i++) {
        const x0 = p[i * 2], y0 = p[i * 2 + 1], dx = p[i * 2 + 2] - x0, dy = p[i * 2 + 3] - y0, L = Math.hypot(dx, dy);
        if (L < 1) continue;
        const ux = dx / L, uy = dy / L;
        const kind = pick(req.flora[0]); // bir sokak boyunca aynı tür: gerçek ağaçlandırma gibi
        for (let s = 6; s < L - 4; s += 13) for (const side of [-1, 1]) {
          if (R() > 0.35) continue;
          const x = x0 + ux * s - uy * off * side, y = y0 + uy * s + ux * off * side;
          if (!inBuilding(x, y) && !onRoad(x, y, 1.6)) trees.push(x, H(x, y), -y, 0.75 + R() * 0.4, Math.floor(R() * 4), kind);
        }
      }
    }
  }

  // Sokak lambaları: ana yollarda, sağ kaldırımda her ~35 m
  const lamps: number[] = [];
  for (const r of d.roads) {
    if (r.cls > 5) continue;
    const p = r.pts, off = r.w / 2 + 1.0;
    let carry = 10;
    for (let i = 0; i < p.length / 2 - 1; i++) {
      const x0 = p[i * 2], y0 = p[i * 2 + 1], dx = p[i * 2 + 2] - x0, dy = p[i * 2 + 3] - y0, L = Math.hypot(dx, dy);
      if (L < 0.5) continue;
      const ux = dx / L, uy = dy / L;
      let s = carry;
      for (; s < L; s += 35) {
        const x = x0 + ux * s + uy * off, y = y0 + uy * s - ux * off;
        if (!inBuilding(x, y) && !onRoad(x, y, 0.6)) lamps.push(x, H(x, y), -y, Math.atan2(ux, -uy));
      }
      carry = s - L;
    }
  }

  return {
    id: req.id, tx: req.tx, ty: req.ty,
    roads: roads.out(false, true), dashes: dash.out(false, true), areas: areas.out(false, true),
    walls: walls.out(true, true), roofs: roofs.out(false, true), deco: decos.flatMap((g, i) => { const m = g.out(true, true); return m ? [{ m, x: (req.tx + 0.25 + (i & 1) * 0.5) * req.tileSize, y: (req.ty + 0.25 + (i >> 1) * 0.5) * req.tileSize }] : []; }), signs: signs.out(true),
    trees: new Float32Array(trees), tanks: new Float32Array(tanks), lamps: new Float32Array(lamps),
    col: { bPts: bPtsF, bOff: bOffU, bBox: bBoxF, segs: new Float32Array(segs) },
  };
}

function transferables(r: TileResult): Transferable[] {
  const out: Transferable[] = [];
  for (const m of [r.roads, r.dashes, r.areas, r.walls, r.roofs, r.signs, ...(r.deco ?? []).map(d => d.m)]) {
    if (!m) continue;
    for (const a of [m.pos, m.nor, m.uv, m.col, m.sty, m.idx]) if (a) out.push(a.buffer);
  }
  if (r.trees) out.push(r.trees.buffer);
  if (r.tanks) out.push(r.tanks.buffer);
  if (r.lamps) out.push(r.lamps.buffer);
  if (r.col) out.push(r.col.bPts.buffer, r.col.bOff.buffer, r.col.bBox.buffer, r.col.segs.buffer);
  return out;
}

self.onmessage = async (e: MessageEvent<TileRequest>) => {
  const req = e.data;
  try {
    await loadHeight(req.heightUrl);
    const data = parseTile(await fetchBinary(req.url));
    const res = build(req, data);
    (self as unknown as Worker).postMessage(res, transferables(res));
  } catch (err) {
    (self as unknown as Worker).postMessage({ id: req.id, tx: req.tx, ty: req.ty, error: String(err) } satisfies TileResult);
  }
};

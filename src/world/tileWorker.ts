// Karo işçisi: indir → aç → çözümle → mesh dizileri + çarpışma verisi üret.
// Ana iş parçacığı yalnızca BufferGeometry oluşturur.
import { ShapeUtils, Vector2 } from 'three';
import { fetchBinary, parseTile, pointInPoly, rng, type TileData } from './format';

export interface MeshArrays { pos: Float32Array; nor?: Float32Array; uv?: Float32Array; col?: Float32Array; idx: Uint32Array }
export interface TileRequest {
  id: number; url: string; tx: number; ty: number;
  dropRadius: { x: number; y: number; r: number }[];   // merkezi bu dairede kalan binaları at
  dropContain: { x: number; y: number }[];             // bu noktayı içeren binayı at
  trees: boolean;
}
export interface TileResult {
  id: number; tx: number; ty: number; error?: string;
  roads?: MeshArrays; dashes?: MeshArrays; areas?: MeshArrays; walls?: MeshArrays; roofs?: MeshArrays;
  trees?: Float32Array;  // x, z, ölçek, renk indeksi
  tanks?: Float32Array;  // x, y, z, açı
  lamps?: Float32Array;  // x, z, açı (direk yola bakar)
  col?: { bPts: Float32Array; bOff: Uint32Array; bBox: Float32Array; segs: Float32Array };
}

const WALL_COLORS = ['#eadfca', '#e2d2b4', '#f1ebe0', '#d8c6a6', '#e9e4da', '#d6cbb8', '#efd9c0', '#e4d7c9', '#e8d6bd', '#ded8cc'];
const ROOF_COLORS = ['#d9d4cc', '#cfc8bb', '#d4cbbb', '#c9c2b6'];
const AREA_COLORS = ['#93b060', '#6f9148', '#5d93c2', '#86b066', '#a9a68c', '#a3a3a3'];
const hex = (h: string) => [parseInt(h.slice(1, 3), 16) / 255, parseInt(h.slice(3, 5), 16) / 255, parseInt(h.slice(5, 7), 16) / 255].map(c => Math.pow(c, 2.2));
// Yol sınıfına göre asfalt tonu: otoyol koyu, ara sokak açık, servis yolu beton
const ROAD_RGB = ['#3f4247', '#43464b', '#4a4d52', '#505357', '#56595d', '#5d6064', '#62656a', '#6d6f72', '#77786f', '#4a4d52'].map(hex);
const WHITE = hex('#f1f1ea'), YELLOW = hex('#f2c230'), STEEL = hex('#b9bec4');
const SIDEWALK = hex('#b8b2a6'), BALLAST = hex('#6e6458'), SLEEPER = hex('#4a3b2c');
const WALL_RGB = WALL_COLORS.map(hex), ROOF_RGB = ROOF_COLORS.map(hex), AREA_RGB = AREA_COLORS.map(hex);

// Yol yüksekliği: büyük yol üstte kalsın (z-çakışmasını önler)
export const roadY = (cls: number) => 0.06 + (10 - cls) * 0.012;

class Geo {
  pos: number[] = []; nor: number[] = []; uv: number[] = []; col: number[] = []; idx: number[] = [];
  get n() { return this.pos.length / 3; }
  v(x: number, y: number, z: number, nx = 0, ny = 1, nz = 0) { this.pos.push(x, y, z); this.nor.push(nx, ny, nz); }
  out(withUv = false, withCol = false): MeshArrays | undefined {
    if (!this.idx.length) return undefined;
    const r: MeshArrays = { pos: new Float32Array(this.pos), nor: new Float32Array(this.nor), idx: new Uint32Array(this.idx) };
    if (withUv) r.uv = new Float32Array(this.uv);
    if (withCol) r.col = new Float32Array(this.col);
    return r;
  }
}

/** Düz çokgen (yükseklik h): üçgenleri yukarı bakacak şekilde ekler. */
function flatPoly(g: Geo, pts: Float32Array, h: number, rgb?: number[]) {
  const n = pts.length / 2;
  if (n < 3) return;
  const contour: Vector2[] = [];
  for (let i = 0; i < n; i++) contour.push(new Vector2(pts[i * 2], pts[i * 2 + 1]));
  let faces: number[][];
  try { faces = ShapeUtils.triangulateShape(contour, []); } catch { return; }
  const base = g.n;
  for (let i = 0; i < n; i++) { g.v(pts[i * 2], h, -pts[i * 2 + 1]); if (rgb) g.col.push(...rgb); }
  for (const [a, b, c] of faces) {
    const cross = (pts[b * 2] - pts[a * 2]) * (pts[c * 2 + 1] - pts[a * 2 + 1]) - (pts[b * 2 + 1] - pts[a * 2 + 1]) * (pts[c * 2] - pts[a * 2]);
    if (cross >= 0) g.idx.push(base + a, base + b, base + c); else g.idx.push(base + a, base + c, base + b);
  }
}

/** Şerit: merkez çizgiden `off` kadar kaydırılmış, yarı genişliği hw. rgb verilirse köşe rengi yazar. */
function ribbon(g: Geo, p: Float32Array, hw: number, y: number, rgb?: number[], off = 0) {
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
    g.v(x + nx * a, y, -(z + ny * a));
    g.v(x + nx * b, y, -(z + ny * b));
    if (rgb) g.col.push(...rgb, ...rgb);
  }
  for (let i = 0; i < n - 1; i++) {
    const a = base + i * 2;
    g.idx.push(a, a + 1, a + 3, a, a + 3, a + 2);
  }
}

function disc(g: Geo, x: number, z: number, r: number, y: number, rgb?: number[]) {
  const base = g.n, k = 10;
  g.v(x, y, -z);
  for (let i = 0; i < k; i++) { const a = (i / k) * Math.PI * 2; g.v(x + Math.cos(a) * r, y, -(z + Math.sin(a) * r)); }
  if (rgb) for (let i = 0; i <= k; i++) g.col.push(...rgb);
  for (let i = 0; i < k; i++) g.idx.push(base, base + 1 + i, base + 1 + ((i + 1) % k));
}

function dashes(g: Geo, p: Float32Array, y: number, rgb = WHITE, off = 0) {
  let carry = 0;
  for (let i = 0; i < p.length / 2 - 1; i++) {
    const x0 = p[i * 2], z0 = p[i * 2 + 1], dx = p[i * 2 + 2] - x0, dz = p[i * 2 + 3] - z0;
    const L = Math.hypot(dx, dz); if (L < 0.01) continue;
    const ux = dx / L, uz = dz / L, w = 0.12;
    for (let s = carry; s < L - 3; s += 9) {
      const ax = x0 + ux * s + uz * off, az = z0 + uz * s - ux * off, bx = ax + ux * 3, bz = az + uz * 3;
      const base = g.n;
      g.v(ax - uz * w, y, -(az + ux * w)); g.v(ax + uz * w, y, -(az - ux * w));
      g.v(bx - uz * w, y, -(bz + ux * w)); g.v(bx + uz * w, y, -(bz - ux * w));
      g.idx.push(base, base + 1, base + 3, base, base + 3, base + 2);
      for (let k = 0; k < 4; k++) g.col.push(...rgb);
      carry = s + 9 - L;
    }
    carry = Math.max(0, carry);
  }
}

function polyArea(p: Float32Array) {
  let a = 0; const n = p.length / 2;
  for (let i = 0, j = n - 1; i < n; j = i++) a += p[j * 2] * p[i * 2 + 1] - p[i * 2] * p[j * 2 + 1];
  return a / 2;
}

function build(req: TileRequest, d: TileData): TileResult {
  const R = rng(((req.tx * 73856093) ^ (req.ty * 19349663)) >>> 0);
  const roads = new Geo(), dash = new Geo(), areas = new Geo(), walls = new Geo(), roofs = new Geo();
  const trees: number[] = [], tanks: number[] = [];
  const segs: number[] = [];

  // Alanlar
  for (const a of d.areas) flatPoly(areas, a.pts, 0.02 + (a.k === 2 ? 0.005 : 0), AREA_RGB[a.k] ?? AREA_RGB[0]);

  // Yollar (büyük sınıf en son ki üstte görünsün)
  const sorted = d.roads.slice().sort((a, b) => b.cls - a.cls);
  const trams = sorted.filter(r => r.cls === 10);
  for (const r of sorted) {
    if (r.cls === 10) continue;
    const hw = r.w / 2, y = roadY(r.cls), p = r.pts, rgb = ROAD_RGB[r.cls] ?? ROAD_RGB[6];
    // kaldırım: tüm yolların altında, ara sokaklar ve ana caddelerde
    if (r.cls >= 2 && r.cls <= 7) ribbon(roads, p, hw + 1.7, 0.045, SIDEWALK);
    ribbon(roads, p, hw, y, rgb);
    disc(roads, p[0], p[1], hw, y - 0.001, rgb);
    disc(roads, p[p.length - 2], p[p.length - 1], hw, y - 0.001, rgb);
    const ly = y + 0.01;
    if (r.cls <= 3 && r.w >= 9) {                       // ana yol: kenar çizgileri
      ribbon(dash, p, 0.1, ly, WHITE, hw - 0.45); ribbon(dash, p, 0.1, ly, WHITE, -(hw - 0.45));
    }
    if (!r.ow && r.cls <= 2 && r.w >= 10) {             // bölünmemiş ana yol: çift sarı orta çizgi
      ribbon(dash, p, 0.08, ly, YELLOW, 0.2); ribbon(dash, p, 0.08, ly, YELLOW, -0.2);
    } else if (r.w >= 6 && !r.ow && r.cls <= 6) dashes(dash, p, ly);
    else if (r.ow && r.w >= 9 && r.cls <= 4) { dashes(dash, p, ly, WHITE, r.w / 4); dashes(dash, p, ly, WHITE, -r.w / 4); }
    for (let i = 0; i < p.length / 2 - 1; i++) segs.push(p[i * 2], p[i * 2 + 1], p[i * 2 + 2], p[i * 2 + 3], hw, r.cls);
  }

  // Tramvay: balast + travers (yolun altında kalır, cadde içindeyse yalnız raylar görünür) + raylar en üstte
  for (const r of trams) {
    const p = r.pts;
    ribbon(roads, p, 1.6, 0.05, BALLAST);
    for (let i = 0; i < p.length / 2 - 1; i++) {
      const x0 = p[i * 2], z0 = p[i * 2 + 1], dx = p[i * 2 + 2] - x0, dz = p[i * 2 + 3] - z0, L = Math.hypot(dx, dz);
      if (L < 0.01) continue;
      const ux = dx / L, uz = dz / L;
      for (let s2 = 0.4; s2 < L; s2 += 1.4) {
        const cx = x0 + ux * s2, cz = z0 + uz * s2, base = roads.n;
        for (const [a, b] of [[-0.12, -1.15], [-0.12, 1.15], [0.12, 1.15], [0.12, -1.15]])
          roads.v(cx + ux * a - uz * b, 0.052, -(cz + uz * a + ux * b));
        roads.idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
        for (let k = 0; k < 4; k++) roads.col.push(...SLEEPER);
      }
    }
    for (const o of [-0.72, 0.72]) ribbon(dash, p, 0.07, 0.205, STEEL, o);
  }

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
    const wall = WALL_RGB[Math.floor(br() * WALL_RGB.length)], roof = ROOF_RGB[Math.floor(br() * ROOF_RGB.length)];
    const h = b.h;
    let u = 0;
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      const ax = p[i * 2], ay = p[i * 2 + 1], bx = p[j * 2], by = p[j * 2 + 1];
      const dx = bx - ax, dy = by - ay, L = Math.hypot(dx, dy);
      if (L < 0.05) continue;
      const nx = dy / L, nz = dx / L; // dışa bakan normal (CCW çokgen)
      const base = walls.n;
      walls.v(ax, 0, -ay, nx, 0, nz); walls.v(bx, 0, -by, nx, 0, nz);
      walls.v(bx, h, -by, nx, 0, nz); walls.v(ax, h, -ay, nx, 0, nz);
      const u0 = u / 4.2, u1 = (u + L) / 4.2, v1 = h / 3.1;
      walls.uv.push(u0, 0, u1, 0, u1, v1, u0, v1);
      for (let k = 0; k < 4; k++) walls.col.push(...wall);
      walls.idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
      u += L;
    }
    flatPoly(roofs, p, h, roof);
    const area = polyArea(p);
    // Çatı üstü: su deposu + güneş paneli
    if (area > 60 && h < 45) {
      const k = Math.floor(br() * 3);
      for (let t = 0; t < k; t++) for (let tries = 0; tries < 6; tries++) {
        const x = minX + br() * (maxX - minX), y = minY + br() * (maxY - minY);
        if (pointInPoly(x, y, p)) { tanks.push(x, h, -y, br() * Math.PI); break; }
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

  // yol üstünde ağaç/lamba olmasın: segmentleri 32 m'lik kovalara dağıt, yakınlık sorgusu
  const B = 32, buckets = new Map<number, number[]>();
  for (let i = 0; i < segs.length; i += 6) {
    const r = segs[i + 4] + 3;
    const bx0 = Math.floor((Math.min(segs[i], segs[i + 2]) - r) / B), bx1 = Math.floor((Math.max(segs[i], segs[i + 2]) + r) / B);
    const by0 = Math.floor((Math.min(segs[i + 1], segs[i + 3]) - r) / B), by1 = Math.floor((Math.max(segs[i + 1], segs[i + 3]) + r) / B);
    for (let bx = bx0; bx <= bx1; bx++) for (let by = by0; by <= by1; by++) {
      const k = bx * 100003 + by; let a = buckets.get(k); if (!a) buckets.set(k, a = []); a.push(i);
    }
  }
  const onRoad = (x: number, y: number, margin: number) => {
    const a = buckets.get(Math.floor(x / B) * 100003 + Math.floor(y / B));
    if (!a) return false;
    for (const i of a) {
      const ax = segs[i], ay = segs[i + 1], dx = segs[i + 2] - ax, dy = segs[i + 3] - ay;
      const L2 = dx * dx + dy * dy || 1, t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / L2));
      if (Math.hypot(ax + dx * t - x, ay + dy * t - y) < segs[i + 4] + margin) return true;
    }
    return false;
  };

  if (req.trees) {
    // Park/orman ağaçları
    for (const a of d.areas) {
      if (a.k !== 0 && a.k !== 1) continue;
      const p = a.pts; let minX = 1e9, minY = 1e9, maxX = -1e9, maxY = -1e9;
      for (let i = 0; i < p.length; i += 2) { minX = Math.min(minX, p[i]); maxX = Math.max(maxX, p[i]); minY = Math.min(minY, p[i + 1]); maxY = Math.max(maxY, p[i + 1]); }
      const count = Math.min(300, Math.floor(Math.abs(polyArea(p)) / (a.k === 1 ? 70 : 140)));
      for (let t = 0; t < count * 2 && trees.length / 4 < 1800; t++) {
        const x = minX + R() * (maxX - minX), y = minY + R() * (maxY - minY);
        if (pointInPoly(x, y, p) && !inBuilding(x, y) && !onRoad(x, y, 2)) trees.push(x, -y, 0.8 + R() * 0.5, Math.floor(R() * 4));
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
        for (let s = 6; s < L - 4; s += 13) for (const side of [-1, 1]) {
          if (R() > 0.35) continue;
          const x = x0 + ux * s - uy * off * side, y = y0 + uy * s + ux * off * side;
          if (!inBuilding(x, y) && !onRoad(x, y, 1.6)) trees.push(x, -y, 0.75 + R() * 0.4, Math.floor(R() * 4));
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
        if (!inBuilding(x, y) && !onRoad(x, y, 0.6)) lamps.push(x, -y, Math.atan2(ux, -uy));
      }
      carry = s - L;
    }
  }

  return {
    id: req.id, tx: req.tx, ty: req.ty,
    roads: roads.out(false, true), dashes: dash.out(false, true), areas: areas.out(false, true),
    walls: walls.out(true, true), roofs: roofs.out(false, true),
    trees: new Float32Array(trees), tanks: new Float32Array(tanks), lamps: new Float32Array(lamps),
    col: { bPts: bPtsF, bOff: bOffU, bBox: bBoxF, segs: new Float32Array(segs) },
  };
}

function transferables(r: TileResult): Transferable[] {
  const out: Transferable[] = [];
  for (const m of [r.roads, r.dashes, r.areas, r.walls, r.roofs]) {
    if (!m) continue;
    for (const a of [m.pos, m.nor, m.uv, m.col, m.idx]) if (a) out.push(a.buffer);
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
    const data = parseTile(await fetchBinary(req.url));
    const res = build(req, data);
    (self as unknown as Worker).postMessage(res, transferables(res));
  } catch (err) {
    (self as unknown as Worker).postMessage({ id: req.id, tx: req.tx, ty: req.ty, error: String(err) } satisfies TileResult);
  }
};

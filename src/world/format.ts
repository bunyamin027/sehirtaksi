// Şehir paketi okuyucu. Biçim: pipeline/FORMAT.md
// Paket koordinatı (x doğu, y kuzey) → Three.js: (x, yükseklik, -y)

/** z: nokta başına yükseklik (köprü/rampa), yoksa düz zemin. bridge: köprü tablası (korkuluk, ayak). */
export interface RoadRec { cls: number; ow: boolean; w: number; pts: Float32Array; z?: Float32Array; bridge?: boolean }
/** kind: 0 apartman, 1 ev, 2 ticari, 3 sanayi, 4 eski taş, 5 ibadet, 6 kamu */
export interface BuildingRec { h: number; pts: Float32Array; kind: number }
/** Karo çarpışma verisindeki yol parçası kaydı: x0 y0 x1 y1 yarıGenişlik sınıf z0 z1 */
export const SEG = 8;
export interface AreaRec { k: number; pts: Float32Array }
export interface TileData { roads: RoadRec[]; buildings: BuildingRec[]; areas: AreaRec[] }
export interface GraphEdge { a: number; b: number; cls: number; ow: boolean; len: number; pts: Float32Array; z?: Float32Array }
export interface Graph { nodes: Float32Array; edges: GraphEdge[] }

/** sign: çatı tabelası [binaX, binaY, binaYüksekliği, genişlik, yola bakış açısı] */
export interface Poi { name: string; type: string; x: number; y: number; node: number; nodeDist: number; osm: string; sign?: number[] }
export interface Manifest {
  city: string; name: string; version: number; attribution: string; tileSize: number;
  center: [number, number];                                   // boylam, enlem
  places?: { name: string; x: number; y: number; k: string }[]; // mahalle/semt noktaları
  districts?: { name: string; pts: number[] }[];
  terrain?: string;                                            // arazi yüksekliği dosyası (height.bin)
  streetNames?: string[]; edgeNames?: number[];                 // sokak adları, grafik kenarı başına indeks (-1 adsız)              // mahalle + ilçe sınırları (x,y düz dizi)
  bounds: { minX: number; minY: number; maxX: number; maxY: number };
  tiles: [number, number, number, number, number][];
  pois: Poi[];
}

/** İndirilmiş şehir paketleri Cache Storage'da (cityStore.ts); önce oraya bak. Pencere ve worker'da çalışır. */
export async function cachedFetch(url: string): Promise<Response> {
  if (typeof caches !== 'undefined') {
    try {
      const hit = await (await caches.open('sehir-taksi-cities')).match(url);
      if (hit) return hit;
    } catch { /* önbellek yok: ağdan */ }
  }
  return fetch(url);
}

export async function fetchBinary(url: string): Promise<ArrayBuffer> {
  const res = await cachedFetch(url);
  if (!res.ok) throw new Error(`${url}: ${res.status}`);
  const buf = await res.arrayBuffer();
  const u8 = new Uint8Array(buf, 0, 2);
  if (u8[0] === 0x1f && u8[1] === 0x8b) {
    const stream = new Blob([buf]).stream().pipeThrough(new DecompressionStream('gzip'));
    return new Response(stream).arrayBuffer();
  }
  return buf;
}

class Reader {
  o = 4; // sihirli sözcüğü atla
  constructor(private dv: DataView) {}
  u8() { return this.dv.getUint8(this.o++); }
  u16() { const v = this.dv.getUint16(this.o, true); this.o += 2; return v; }
  u32() { const v = this.dv.getUint32(this.o, true); this.o += 4; return v; }
  f32() { const v = this.dv.getFloat32(this.o, true); this.o += 4; return v; }
  pts() {
    const n = this.u16();
    const a = new Float32Array(n * 2);
    for (let i = 0; i < n * 2; i++) a[i] = this.f32();
    return a;
  }
}

function magic(dv: DataView, ...want: string[]) {
  const got = String.fromCharCode(dv.getUint8(0), dv.getUint8(1), dv.getUint8(2), dv.getUint8(3));
  if (!want.includes(got)) throw new Error(`Beklenen ${want.join('/')}, gelen ${got}`);
  return got;
}
function floats(r: Reader, n: number) { const a = new Float32Array(n); for (let i = 0; i < n; i++) a[i] = r.f32(); return a; }

export function parseTile(buf: ArrayBuffer): TileData {
  const dv = new DataView(buf); const v2 = magic(dv, 'CTT1', 'CTT2') === 'CTT2';
  const r = new Reader(dv);
  const roads: RoadRec[] = [], buildings: BuildingRec[] = [], areas: AreaRec[] = [];
  for (let n = r.u32(); n--;) {
    const cls = r.u8(), ow = r.u8() === 1, w = r.f32(), fl = v2 ? r.u8() : 0, pts = r.pts();
    roads.push({ cls, ow, w, pts, bridge: (fl & 1) === 1, z: fl & 2 ? floats(r, pts.length / 2) : undefined });
  }
  for (let n = r.u32(); n--;) { const h = r.f32(), kind = v2 ? r.u8() : 0; buildings.push({ h, kind, pts: r.pts() }); }
  for (let n = r.u32(); n--;) { const k = r.u8(); areas.push({ k, pts: r.pts() }); }
  return { roads, buildings, areas };
}

export function parseGraph(buf: ArrayBuffer): Graph {
  const dv = new DataView(buf); const v2 = magic(dv, 'CTG1', 'CTG2') === 'CTG2';
  const r = new Reader(dv);
  const n = r.u32();
  const nodes = new Float32Array(n * 2);
  for (let i = 0; i < n * 2; i++) nodes[i] = r.f32();
  const edges: GraphEdge[] = [];
  for (let m = r.u32(); m--;) {
    const a = r.u32(), b = r.u32(), cls = r.u8(), ow = r.u8() === 1, len = r.f32(), hz = v2 ? r.u8() : 0, pts = r.pts();
    edges.push({ a, b, cls, ow, len, pts, z: hz ? floats(r, pts.length / 2) : undefined });
  }
  return { nodes, edges };
}

/** Tohumlu rastgele (mulberry32): aynı tohum → aynı dizi. */
export function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function pointInPoly(px: number, py: number, p: Float32Array, off = 0, n = p.length / 2): boolean {
  let inside = false;
  for (let i = 0, j = n - 1; i < n; j = i++) {
    const xi = p[off + i * 2], yi = p[off + i * 2 + 1], xj = p[off + j * 2], yj = p[off + j * 2 + 1];
    if ((yi > py) !== (yj > py) && px < ((xj - xi) * (py - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

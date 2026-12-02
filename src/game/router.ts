// Yol grafiğinde A* rota: tek yönlere uyar. Paket koordinatı (x doğu, y kuzey).
import type { Graph } from '../world/format';

export interface Route { pts: number[]; cum: number[]; length: number }
export interface EdgeHit { edge: number; seg: number; t: number; x: number; y: number; d: number }

const CELL = 80;

export class Router {
  private adjStart: Int32Array;
  private adjTo: Int32Array;
  private adjEdge: Int32Array;
  private adjFwd: Uint8Array;
  private grid = new Map<number, number[]>(); // hücre → (kenar<<12 | segment) listesi

  constructor(readonly g: Graph) {
    const n = g.nodes.length / 2;
    const deg = new Int32Array(n + 1);
    for (const e of g.edges) { deg[e.a]++; if (!e.ow) deg[e.b]++; }
    this.adjStart = new Int32Array(n + 1);
    for (let i = 0; i < n; i++) this.adjStart[i + 1] = this.adjStart[i] + deg[i];
    const m = this.adjStart[n];
    this.adjTo = new Int32Array(m); this.adjEdge = new Int32Array(m); this.adjFwd = new Uint8Array(m);
    const fill = this.adjStart.slice();
    g.edges.forEach((e, i) => {
      let k = fill[e.a]++; this.adjTo[k] = e.b; this.adjEdge[k] = i; this.adjFwd[k] = 1;
      if (!e.ow) { k = fill[e.b]++; this.adjTo[k] = e.a; this.adjEdge[k] = i; this.adjFwd[k] = 0; }
    });
    // segment ızgarası (en yakın kenar sorgusu için)
    g.edges.forEach((e, i) => {
      const p = e.pts;
      for (let s = 0; s < p.length / 2 - 1; s++) {
        const x0 = Math.floor(Math.min(p[s * 2], p[s * 2 + 2]) / CELL), x1 = Math.floor(Math.max(p[s * 2], p[s * 2 + 2]) / CELL);
        const y0 = Math.floor(Math.min(p[s * 2 + 1], p[s * 2 + 3]) / CELL), y1 = Math.floor(Math.max(p[s * 2 + 1], p[s * 2 + 3]) / CELL);
        for (let gx = x0; gx <= x1; gx++) for (let gy = y0; gy <= y1; gy++) {
          const k = gx * 100003 + gy;
          let arr = this.grid.get(k); if (!arr) this.grid.set(k, (arr = []));
          arr.push(i * 4096 + s);
        }
      }
    });
  }

  nodeXY(i: number): [number, number] { return [this.g.nodes[i * 2], this.g.nodes[i * 2 + 1]]; }

  /** Düğümden çıkılabilen kenarlar (tek yöne uyar). */
  outgoing(node: number): { edge: number; fwd: boolean; to: number }[] {
    const out = [];
    for (let k = this.adjStart[node]; k < this.adjStart[node + 1]; k++) out.push({ edge: this.adjEdge[k], fwd: this.adjFwd[k] === 1, to: this.adjTo[k] });
    return out;
  }

  /** En yakın kenar noktası (yarıçap içinde). */
  nearestEdge(x: number, y: number, radius = 120): EdgeHit | null {
    let best: EdgeHit | null = null;
    const r = Math.ceil(radius / CELL), cx = Math.floor(x / CELL), cy = Math.floor(y / CELL);
    const seen = new Set<number>();
    for (let gx = cx - r; gx <= cx + r; gx++) for (let gy = cy - r; gy <= cy + r; gy++) {
      for (const code of this.grid.get(gx * 100003 + gy) ?? []) {
        if (seen.has(code)) continue; seen.add(code);
        const ei = Math.floor(code / 4096), s = code % 4096, p = this.g.edges[ei].pts;
        const ax = p[s * 2], ay = p[s * 2 + 1], dx = p[s * 2 + 2] - ax, dy = p[s * 2 + 3] - ay;
        const L2 = dx * dx + dy * dy || 1;
        const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / L2));
        const px = ax + dx * t, py = ay + dy * t, d = Math.hypot(x - px, y - py);
        if (d <= radius && (!best || d < best.d)) best = { edge: ei, seg: s, t, x: px, y: py, d };
      }
    }
    return best;
  }

  /** Bir kenar parçasının (seg) yön vektörü. */
  segDir(hit: EdgeHit): [number, number] {
    const p = this.g.edges[hit.edge].pts, s = hit.seg;
    const dx = p[s * 2 + 2] - p[s * 2], dy = p[s * 2 + 3] - p[s * 2 + 1], L = Math.hypot(dx, dy) || 1;
    return [dx / L, dy / L];
  }

  /**
   * (x,y) konumundan hedef düğüme rota. heading verilirse aracın baktığı yöne gitmek biraz ödüllendirilir
   * (U dönüşü yerine ileri gitmeyi seçer).
   */
  route(x: number, y: number, target: number, heading?: number): Route | null {
    const hit = this.nearestEdge(x, y, 250);
    if (!hit) return null;
    const e = this.g.edges[hit.edge], p = e.pts, nPts = p.length / 2;
    // kenar üzerinde başlangıçtan uçlara kalan uzunluklar ve geometri
    const fwdPts: number[] = [hit.x, hit.y], bwdPts: number[] = [hit.x, hit.y];
    let fwdLen = 0, bwdLen = 0, px = hit.x, py = hit.y;
    for (let i = hit.seg + 1; i < nPts; i++) { fwdLen += Math.hypot(p[i * 2] - px, p[i * 2 + 1] - py); px = p[i * 2]; py = p[i * 2 + 1]; fwdPts.push(px, py); }
    px = hit.x; py = hit.y;
    for (let i = hit.seg; i >= 0; i--) { bwdLen += Math.hypot(p[i * 2] - px, p[i * 2 + 1] - py); px = p[i * 2]; py = p[i * 2 + 1]; bwdPts.push(px, py); }
    let fwdPenalty = 0, bwdPenalty = 0;
    if (heading !== undefined) {
      const [dx, dy] = this.segDir(hit);
      const dot = Math.cos(heading) * dx + Math.sin(heading) * dy;
      if (dot < 0) fwdPenalty = 60; else bwdPenalty = 60; // U dönüşü maliyeti
    }

    const n = this.g.nodes.length / 2;
    const dist = new Float64Array(n).fill(Infinity);
    const prevK = new Int32Array(n).fill(-1);   // adj indeksi; -2 = başlangıç ileri, -3 = başlangıç geri
    const [tx, ty] = this.nodeXY(target);
    const heap = new Heap();
    const h = (i: number) => Math.hypot(this.g.nodes[i * 2] - tx, this.g.nodes[i * 2 + 1] - ty);
    const seed = (node: number, cost: number, tag: number) => {
      if (cost < dist[node]) { dist[node] = cost; prevK[node] = tag; heap.push(node, cost + h(node)); }
    };
    seed(e.b, fwdLen + fwdPenalty, -2);
    if (!e.ow) seed(e.a, bwdLen + bwdPenalty, -3);
    const closed = new Uint8Array(n);
    while (heap.size) {
      const u = heap.pop();
      if (closed[u]) continue; closed[u] = 1;
      if (u === target) break;
      for (let k = this.adjStart[u]; k < this.adjStart[u + 1]; k++) {
        const v = this.adjTo[k];
        const nd = dist[u] + this.g.edges[this.adjEdge[k]].len;
        if (nd < dist[v]) { dist[v] = nd; prevK[v] = k; heap.push(v, nd + h(v)); }
      }
    }
    if (!isFinite(dist[target])) return null;

    // geri izle
    const chain: number[] = [];
    let cur = target;
    while (prevK[cur] >= 0) { const k = prevK[cur]; chain.push(k); const ed = this.g.edges[this.adjEdge[k]]; cur = this.adjFwd[k] ? ed.a : ed.b; }
    const pts: number[] = prevK[cur] === -2 ? fwdPts.slice() : bwdPts.slice();
    for (let i = chain.length - 1; i >= 0; i--) {
      const k = chain[i], ep = this.g.edges[this.adjEdge[k]].pts, m = ep.length / 2;
      if (this.adjFwd[k]) for (let j = 1; j < m; j++) pts.push(ep[j * 2], ep[j * 2 + 1]);
      else for (let j = m - 2; j >= 0; j--) pts.push(ep[j * 2], ep[j * 2 + 1]);
    }
    const cum = [0];
    for (let i = 1; i < pts.length / 2; i++) cum.push(cum[i - 1] + Math.hypot(pts[i * 2] - pts[i * 2 - 2], pts[i * 2 + 1] - pts[i * 2 - 1]));
    return { pts, cum, length: cum[cum.length - 1] };
  }
}

class Heap {
  private ids: number[] = []; private keys: number[] = [];
  get size() { return this.ids.length; }
  push(id: number, key: number) {
    const a = this.ids, k = this.keys; let i = a.length; a.push(id); k.push(key);
    while (i > 0) { const p = (i - 1) >> 1; if (k[p] <= key) break; a[i] = a[p]; k[i] = k[p]; i = p; }
    a[i] = id; k[i] = key;
  }
  pop(): number {
    const a = this.ids, k = this.keys, top = a[0], lastId = a.pop()!, lastK = k.pop()!;
    if (a.length) {
      let i = 0; const n = a.length;
      for (;;) {
        const l = i * 2 + 1, r = l + 1; let m = i, mk = lastK;
        if (l < n && k[l] < mk) { m = l; mk = k[l]; }
        if (r < n && k[r] < mk) { m = r; }
        if (m === i) break;
        a[i] = a[m]; k[i] = k[m]; i = m;
      }
      a[i] = lastId; k[i] = lastK;
    }
    return top;
  }
}

/** Rota üzerinde araca en yakın nokta (ilerleme). from: önceki segment indeksi. */
export function projectOnRoute(r: Route, x: number, y: number, from = 0, window = 60) {
  let best = { seg: from, d: Infinity, along: 0 };
  const n = r.pts.length / 2;
  for (let s = Math.max(0, from - 2); s < Math.min(n - 1, from + window); s++) {
    const ax = r.pts[s * 2], ay = r.pts[s * 2 + 1], dx = r.pts[s * 2 + 2] - ax, dy = r.pts[s * 2 + 3] - ay;
    const L2 = dx * dx + dy * dy || 1;
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / L2));
    const d = Math.hypot(x - ax - dx * t, y - ay - dy * t);
    if (d < best.d) best = { seg: s, d, along: r.cum[s] + Math.sqrt(L2) * t };
  }
  return best;
}

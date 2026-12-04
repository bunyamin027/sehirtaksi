// Trafik ve yayalar: yol grafiğinde dolaşan araçlar (instanced), kaldırımda yürüyen yayalar.
import * as THREE from 'three';
import { heightAt } from '../world/terrain';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { Car } from '../car/physics';
import type { Router } from './router';

const HALF_W = [7, 6, 5.5, 4.5, 4, 3, 3, 2.5, 2, 3.25];        // sınıf → yol yarı genişliği (paketle uyumlu)
const CRUISE = [22, 19, 15, 13, 11, 8.5, 8, 6, 5, 11];          // sınıf → seyir hızı (m/sn)
const COLORS = ['#e9e9e9', '#2b2f36', '#8b939b', '#b8231f', '#1f3f73', '#f2f2f2', '#5a5f66', '#7a1f1f', '#d9d9d9', '#2f5a3a', '#f5c400', '#c9c3b5'];

interface Path { pts: Float32Array; cum: Float32Array; len: number }
interface TCar {
  edge: number; fwd: boolean; s: number; speed: number;
  x: number; y: number; h: number; z?: number; color: number; blocked: number; overlap?: number; stuckT?: number;
}
interface Ped { x0: number; y0: number; dx: number; dy: number; len: number; s: number; dir: number; speed: number; side: number; nx: number; ny: number; push: number; color: number; x: number; y: number; h: number }

export class Traffic {
  readonly cars: TCar[] = [];
  readonly peds: Ped[] = [];
  private paths = new Map<number, Path>();
  private candidates: number[] = [];
  private candT = 0;
  private body: THREE.InstancedMesh; private dark: THREE.InstancedMesh; private lights: THREE.InstancedMesh;
  private pedBody: THREE.InstancedMesh; private pedHead: THREE.InstancedMesh;
  readonly lightMat: THREE.MeshBasicMaterial;
  onHonk?: (x: number, y: number) => void;
  private rand = Math.random;
  private m4 = new THREE.Matrix4(); private q = new THREE.Quaternion(); private v = new THREE.Vector3(); private one = new THREE.Vector3(1, 1, 1);
  private up = new THREE.Vector3(0, 1, 0);

  constructor(scene: THREE.Scene, private router: Router, private player: Car, private maxCars = 60, private maxPeds = 50) {
    const bodyG = mergeGeometries([
      new THREE.BoxGeometry(1.85, 0.75, 4.5).translate(0, 0.72, 0),
      new THREE.BoxGeometry(1.6, 0.08, 2.0).translate(0, 1.72, -0.1),
    ]);
    const wheel = (x: number, z: number) => new THREE.CylinderGeometry(0.36, 0.36, 0.3, 10).rotateZ(Math.PI / 2).translate(x, 0.36, z);
    const darkG = mergeGeometries([
      new THREE.BoxGeometry(1.65, 0.62, 2.3).translate(0, 1.38, -0.1),
      wheel(-0.86, 1.4), wheel(0.86, 1.4), wheel(-0.86, -1.45), wheel(0.86, -1.45),
    ]);
    const lightG = mergeGeometries([
      new THREE.BoxGeometry(0.4, 0.16, 0.06).translate(-0.6, 0.85, 2.26), new THREE.BoxGeometry(0.4, 0.16, 0.06).translate(0.6, 0.85, 2.26),
    ]);
    this.body = new THREE.InstancedMesh(bodyG, new THREE.MeshStandardMaterial({ roughness: 0.35, metalness: 0.25 }), maxCars);
    this.dark = new THREE.InstancedMesh(darkG, new THREE.MeshStandardMaterial({ color: '#1d2630', roughness: 0.3, metalness: 0.5 }), maxCars);
    this.lightMat = new THREE.MeshBasicMaterial({ color: '#fffbe8' });
    this.lights = new THREE.InstancedMesh(lightG, this.lightMat, maxCars);
    for (const m of [this.body, this.dark, this.lights]) { m.count = 0; m.frustumCulled = false; m.castShadow = m !== this.lights; scene.add(m); }
    const col = new THREE.Color();
    for (let i = 0; i < maxCars; i++) this.body.setColorAt(i, col.set(COLORS[0]));

    this.pedBody = new THREE.InstancedMesh(new THREE.CapsuleGeometry(0.28, 0.85, 3, 8).translate(0, 0.95, 0), new THREE.MeshStandardMaterial({ roughness: 0.9 }), maxPeds);
    this.pedHead = new THREE.InstancedMesh(new THREE.SphereGeometry(0.2, 10, 6).translate(0, 1.78, 0), new THREE.MeshStandardMaterial({ color: '#d9a066' }), maxPeds);
    for (const m of [this.pedBody, this.pedHead]) { m.count = 0; m.frustumCulled = false; m.castShadow = true; scene.add(m); }
    for (let i = 0; i < maxPeds; i++) this.pedBody.setColorAt(i, col.set('#555'));
  }

  private path(e: number): Path {
    let p = this.paths.get(e);
    if (!p) {
      const pts = this.router.g.edges[e].pts, n = pts.length / 2, cum = new Float32Array(n);
      for (let i = 1; i < n; i++) cum[i] = cum[i - 1] + Math.hypot(pts[i * 2] - pts[i * 2 - 2], pts[i * 2 + 1] - pts[i * 2 - 1]);
      p = { pts, cum, len: cum[n - 1] };
      this.paths.set(e, p);
    }
    return p;
  }

  /** Kenar üzerinde yol yönünde s mesafesindeki konum ve yön (sağ şeride kaydırılmış). */
  private pose(edge: number, fwd: boolean, s: number, out: { x: number; y: number; h: number; z?: number }) {
    const p = this.path(edge), e = this.router.g.edges[edge];
    const d = Math.max(0, Math.min(p.len, fwd ? s : p.len - s));
    let i = 1; while (i < p.cum.length - 1 && p.cum[i] < d) i++;
    const t = (d - p.cum[i - 1]) / ((p.cum[i] - p.cum[i - 1]) || 1);
    const ax = p.pts[i * 2 - 2], ay = p.pts[i * 2 - 1], bx = p.pts[i * 2], by = p.pts[i * 2 + 1];
    let dx = bx - ax, dy = by - ay; const L = Math.hypot(dx, dy) || 1; dx /= L; dy /= L;
    if (!fwd) { dx = -dx; dy = -dy; }
    const lane = e.ow ? 0 : Math.min(HALF_W[e.cls] * 0.5, 2.2);
    out.x = ax + (bx - ax) * t + dy * lane; out.y = ay + (by - ay) * t - dx * lane; out.h = Math.atan2(dy, dx);
    out.z = e.z ? e.z[i - 1] + (e.z[i] - e.z[i - 1]) * t : 0;
  }

  private refreshCandidates() {
    const px = this.player.x, py = this.player.y, g = this.router.g;
    this.candidates = [];
    g.edges.forEach((e, i) => {
      if (e.cls > 7 || e.len < 15) return;
      const d = Math.hypot(e.pts[0] - px, e.pts[1] - py);
      if (d > 60 && d < 420) this.candidates.push(i);
    });
  }

  private spawnCar() {
    if (!this.candidates.length) return;
    const edge = this.candidates[Math.floor(this.rand() * this.candidates.length)];
    const e = this.router.g.edges[edge];
    const fwd = e.ow ? true : this.rand() < 0.5;
    const c: TCar = { edge, fwd, s: this.rand() * e.len, speed: CRUISE[e.cls] * 0.6, x: 0, y: 0, h: 0, color: Math.floor(this.rand() * COLORS.length), blocked: 0 };
    this.pose(edge, fwd, c.s, c);
    if (this.cars.some(o => Math.hypot(o.x - c.x, o.y - c.y) < 12)) return;
    // görüş alanında, çok yakında aniden belirmesin
    const dP = Math.hypot(c.x - this.player.x, c.y - this.player.y);
    if (dP < 90 && (c.x - this.player.x) * Math.cos(this.player.heading) + (c.y - this.player.y) * Math.sin(this.player.heading) > 0) return;
    this.cars.push(c);
  }

  private spawnPed() {
    if (!this.candidates.length) return;
    const edge = this.candidates[Math.floor(this.rand() * this.candidates.length)];
    const e = this.router.g.edges[edge];
    if (e.cls < 3 || e.cls > 7) return;
    const seg = Math.floor(this.rand() * (e.pts.length / 2 - 1));
    const x0 = e.pts[seg * 2], y0 = e.pts[seg * 2 + 1], x1 = e.pts[seg * 2 + 2], y1 = e.pts[seg * 2 + 3];
    const len = Math.hypot(x1 - x0, y1 - y0); if (len < 8) return;
    const dx = (x1 - x0) / len, dy = (y1 - y0) / len, side = this.rand() < 0.5 ? 1 : -1;
    const off = HALF_W[e.cls] + 1.6;
    this.peds.push({ x0: x0 + dy * off * side, y0: y0 - dx * off * side, dx, dy, len, s: this.rand() * len, dir: this.rand() < 0.5 ? 1 : -1,
      speed: 1.1 + this.rand() * 0.5, side, nx: dy * side, ny: -dx * side, push: 0, color: Math.floor(this.rand() * COLORS.length), x: 0, y: 0, h: 0 });
  }

  /** Oyuncu aracı için: nokta bir trafik aracının içinde mi? */
  /** (x,y) çevresindeki trafik araçlarını kaldır (oyuncu sıkıştığında). */
  clearNear(x: number, y: number, r: number) {
    for (let i = this.cars.length - 1; i >= 0; i--) if (Math.hypot(this.cars[i].x - x, this.cars[i].y - y) < r) this.cars.splice(i, 1);
  }

  solidAt(x: number, y: number, z = 0) {
    for (const c of this.cars) {
      if (Math.abs((c.z ?? 0) - z) > 2) continue; // köprü altı/üstü
      const dx = x - c.x, dy = y - c.y;
      if (dx * dx + dy * dy > 9) continue;
      const along = dx * Math.cos(c.h) + dy * Math.sin(c.h), lat = -dx * Math.sin(c.h) + dy * Math.cos(c.h);
      if (Math.abs(along) < 2.25 && Math.abs(lat) < 0.95) return true;
    }
    return false;
  }

  update(dt: number) {
    const P = this.player;
    this.candT -= dt;
    if (this.candT <= 0) { this.refreshCandidates(); this.candT = 2; }
    // çıkar / ekle
    for (let i = this.cars.length - 1; i >= 0; i--) if (Math.hypot(this.cars[i].x - P.x, this.cars[i].y - P.y) > 520) this.cars.splice(i, 1);
    for (let i = this.peds.length - 1; i >= 0; i--) if (Math.hypot(this.peds[i].x - P.x, this.peds[i].y - P.y) > 300) this.peds.splice(i, 1);
    for (let k = 0; k < 3 && this.cars.length < this.maxCars; k++) this.spawnCar();
    for (let k = 0; k < 3 && this.peds.length < this.maxPeds; k++) this.spawnPed();

    // araçlar
    for (const c of this.cars) {
      const e = this.router.g.edges[c.edge], p = this.path(c.edge);
      let target = CRUISE[e.cls];
      const rem = p.len - c.s;
      if (rem < 25) target = Math.min(target, 4 + rem * 0.35);           // kavşağa yaklaşırken yavaşla
      // öndeki engel: diğer araçlar + oyuncu
      const fx = Math.cos(c.h), fy = Math.sin(c.h);
      let gap = Infinity, playerAhead = false;
      const check = (ox: number, oy: number, isPlayer: boolean) => {
        const dx = ox - c.x, dy = oy - c.y;
        if (Math.abs(dx) > 30 || Math.abs(dy) > 30) return;
        const along = dx * fx + dy * fy, lat = Math.abs(-dx * fy + dy * fx);
        if (along > 0.5 && along < 30 && lat < 2.4 && along < gap) { gap = along; playerAhead = isPlayer; }
      };
      for (const o of this.cars) if (o !== c && Math.abs((o.z ?? 0) - (c.z ?? 0)) < 2) check(o.x, o.y, false);
      if (Math.abs(P.z - (c.z ?? 0)) < 2) check(P.x, P.y, true);
      if (gap < 30) target = Math.min(target, Math.max(0, (gap - 7) * 1.1));
      const acc = target > c.speed ? 3 : 7;
      c.speed += Math.sign(target - c.speed) * Math.min(Math.abs(target - c.speed), acc * dt);
      if (playerAhead && c.speed < 0.5) {
        c.blocked += dt; c.stuckT = (c.stuckT ?? 0) + dt;
        if (c.blocked > 2.5) { this.onHonk?.(c.x, c.y); c.blocked = -4; }
      } else if (!playerAhead) { c.blocked = 0; c.stuckT = 0; }
      c.s += c.speed * dt;
      // kenar sonu → sonraki kenarı seç
      while (c.s >= this.path(c.edge).len) {
        c.s -= this.path(c.edge).len;
        const cur = this.router.g.edges[c.edge], node = c.fwd ? cur.b : cur.a;
        let opts = this.router.outgoing(node).filter(o => o.edge !== c.edge);
        if (!opts.length) opts = this.router.outgoing(node);
        if (!opts.length) { c.s = 0; c.fwd = !c.fwd; break; }
        // büyük yolları biraz tercih et, servis yollarından kaçın
        const w = opts.map(o => { const cl = this.router.g.edges[o.edge].cls; return cl === 8 ? 0.1 : cl <= 4 ? 2 : 1; });
        let r = this.rand() * w.reduce((a, b) => a + b, 0), k = 0;
        while (k < w.length - 1 && (r -= w[k]) > 0) k++;
        c.edge = opts[k].edge; c.fwd = opts[k].fwd;
      }
      this.pose(c.edge, c.fwd, c.s, c);
      // oyuncuyla iç içe kaldıysa (yandan çarpma vb.) bir saniye sonra ortadan kalksın: kimse sıkışmasın
      if (Math.hypot(c.x - P.x, c.y - P.y) < 2.6) { c.overlap = (c.overlap ?? 0) + dt; c.speed = 0; } else c.overlap = 0;
    }
    // oyuncuyla iç içe ya da oyuncu yüzünden 3 sn'den uzun duran araç kaldırılır (kimse sıkışmasın)
    for (let i = this.cars.length - 1; i >= 0; i--) {
      const c = this.cars[i];
      if ((c.overlap ?? 0) > 1 || ((c.stuckT ?? 0) > 3 && Math.hypot(c.x - P.x, c.y - P.y) < 9)) this.cars.splice(i, 1);
    }

    // yayalar: kaldırımda ileri geri; araç yaklaşınca kenara çekil
    for (const p of this.peds) {
      p.s += p.dir * p.speed * dt;
      if (p.s < 0 || p.s > p.len) { p.dir = -p.dir; p.s = Math.max(0, Math.min(p.len, p.s)); }
      const bx = p.x0 + p.dx * p.s, by = p.y0 + p.dy * p.s;
      const near = Math.hypot(P.x - bx, P.y - by) < 5 + Math.abs(P.speed) * 0.3;
      p.push = Math.max(0, Math.min(3, p.push + (near ? 6 : -1) * dt));
      p.x = bx + p.nx * p.push; p.y = by + p.ny * p.push;
      p.h = Math.atan2(p.dy * p.dir, p.dx * p.dir);
    }
    this.render();
  }

  private render() {
    const col = new THREE.Color();
    this.body.count = this.dark.count = this.lights.count = this.cars.length;
    this.cars.forEach((c, i) => {
      this.q.setFromAxisAngle(this.up, c.h + Math.PI / 2);
      this.m4.compose(this.v.set(c.x, 0.18 + heightAt(c.x, c.y) + (c.z ?? 0), -c.y), this.q, this.one);
      this.body.setMatrixAt(i, this.m4); this.dark.setMatrixAt(i, this.m4); this.lights.setMatrixAt(i, this.m4);
      this.body.setColorAt(i, col.set(COLORS[c.color]));
    });
    for (const m of [this.body, this.dark, this.lights]) m.instanceMatrix.needsUpdate = true;
    if (this.body.instanceColor) this.body.instanceColor.needsUpdate = true;

    this.pedBody.count = this.pedHead.count = this.peds.length;
    const t = performance.now() / 1000;
    this.peds.forEach((p, i) => {
      const bob = Math.abs(Math.sin(t * 7 + i)) * 0.06;
      this.q.setFromAxisAngle(this.up, p.h + Math.PI / 2);
      this.m4.compose(this.v.set(p.x, heightAt(p.x, p.y) + bob, -p.y), this.q, this.one);
      this.pedBody.setMatrixAt(i, this.m4); this.pedHead.setMatrixAt(i, this.m4);
      this.pedBody.setColorAt(i, col.set(COLORS[p.color]));
    });
    this.pedBody.instanceMatrix.needsUpdate = this.pedHead.instanceMatrix.needsUpdate = true;
    if (this.pedBody.instanceColor) this.pedBody.instanceColor.needsUpdate = true;
  }
}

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
  /** kavşakta gidilecek sonraki kenar (önceden seçilir: dönüşten önce yavaşlamak için) */
  next?: { edge: number; fwd: boolean; turn: number };
  init?: boolean;
}
interface Ped {
  x0: number; y0: number; dx: number; dy: number; len: number; s: number; dir: number; speed: number; nx: number; ny: number;
  push: number; shirt: number; pants: number; skin: number; x: number; y: number; h: number;
  phase: number; wait: number; idle: boolean; walk: number;
}
// yaya renkleri: gündelik kıyafet tonları
const SHIRTS = ['#2f4b7c', '#8c2d2d', '#3f6b4a', '#d9d4c7', '#1f1f22', '#6b4f8a', '#c77d2e', '#5b7f9e', '#9a9a9a', '#e3c06b', '#7a3b52', '#f0ece4'];
const PANTS = ['#2a2d35', '#3b4a63', '#4a3f35', '#1d1d20', '#5c6470', '#6e5a43'];
const SKINS = ['#e8c09a', '#d9a878', '#c18b62', '#a8754e', '#f0cfae'];

export class Traffic {
  readonly cars: TCar[] = [];
  readonly peds: Ped[] = [];
  private paths = new Map<number, Path>();
  private candidates: number[] = [];
  private candT = 0;
  private body: THREE.InstancedMesh; private dark: THREE.InstancedMesh; private lights: THREE.InstancedMesh;
  private pedBody: THREE.InstancedMesh; private pedHead: THREE.InstancedMesh; private pedLeg: THREE.InstancedMesh; private pedArm: THREE.InstancedMesh;
  private raw = { x: 0, y: 0, h: 0, z: 0 }; private lm = new THREE.Matrix4(); private wm = new THREE.Matrix4();
  readonly lightMat: THREE.MeshBasicMaterial;
  onHonk?: (x: number, y: number) => void;
  private rand = Math.random;
  private m4 = new THREE.Matrix4(); private q = new THREE.Quaternion(); private v = new THREE.Vector3(); private one = new THREE.Vector3(1, 1, 1);
  private up = new THREE.Vector3(0, 1, 0);

  constructor(scene: THREE.Scene, private router: Router, private player: Car, private maxCars = 60, private maxPeds = 50) {
    // yan profil (z: ön +) → genişliğe çekilir: kaput, eğik ön cam, tavan, arka cam, bagaj
    const side = (pts: number[][], w: number) => {
      const sh = new THREE.Shape(pts.map(([z, y]) => new THREE.Vector2(z, y)));
      return new THREE.ExtrudeGeometry(sh, { depth: w, bevelEnabled: false }).rotateY(-Math.PI / 2).translate(w / 2, 0, 0).toNonIndexed();
    };
    const bodyG = mergeGeometries([
      side([[2.25, 0.35], [2.3, 0.75], [2.15, 0.98], [0.95, 1.05], [-1.55, 1.05], [-2.2, 0.98], [-2.27, 0.7], [-2.22, 0.35]], 1.8),
      side([[0.85, 1.05], [0.15, 1.47], [-1.0, 1.49], [-1.55, 1.05]], 1.5),     // tavan (gövde renginde, camların arası)
    ].map(g => { g.deleteAttribute('uv'); return g; }));
    const wheel = (x: number, z: number) => new THREE.CylinderGeometry(0.34, 0.34, 0.24, 12).rotateZ(Math.PI / 2).translate(x, 0.34, z).toNonIndexed();
    const darkG = mergeGeometries([
      side([[0.9, 1.04], [0.18, 1.45], [-0.98, 1.47], [-1.6, 1.04]], 1.6),        // camlar (gövdeden biraz geniş)
      side([[2.32, 0.3], [2.32, 0.46], [-2.24, 0.46], [-2.24, 0.3]], 1.84),      // tampon/eşik
      wheel(-0.82, 1.38), wheel(0.82, 1.38), wheel(-0.82, -1.42), wheel(0.82, -1.42),
    ].map(g => { g.deleteAttribute('uv'); return g; }));
    const lightG = mergeGeometries([
      new THREE.BoxGeometry(0.42, 0.13, 0.06).translate(-0.6, 0.82, 2.29), new THREE.BoxGeometry(0.42, 0.13, 0.06).translate(0.6, 0.82, 2.29),
    ]);
    this.body = new THREE.InstancedMesh(bodyG, new THREE.MeshStandardMaterial({ roughness: 0.35, metalness: 0.25 }), maxCars);
    this.dark = new THREE.InstancedMesh(darkG, new THREE.MeshStandardMaterial({ color: '#1d2630', roughness: 0.3, metalness: 0.5 }), maxCars);
    this.lightMat = new THREE.MeshBasicMaterial({ color: '#fffbe8' });
    this.lights = new THREE.InstancedMesh(lightG, this.lightMat, maxCars);
    for (const m of [this.body, this.dark, this.lights]) { m.count = 0; m.frustumCulled = false; m.castShadow = m !== this.lights; scene.add(m); }
    const col = new THREE.Color();
    for (let i = 0; i < maxCars; i++) this.body.setColorAt(i, col.set(COLORS[0]));

    // yaya: gövde + baş + iki bacak + iki kol (bacak/kol omuz-kalçadan sallanır)
    const cloth = () => new THREE.MeshStandardMaterial({ roughness: 0.9 });
    this.pedBody = new THREE.InstancedMesh(new THREE.CapsuleGeometry(0.19, 0.42, 3, 8).translate(0, 1.22, 0), cloth(), maxPeds);
    this.pedHead = new THREE.InstancedMesh(new THREE.SphereGeometry(0.115, 10, 8).translate(0, 1.62, 0), cloth(), maxPeds);
    this.pedLeg = new THREE.InstancedMesh(new THREE.CapsuleGeometry(0.075, 0.68, 3, 6).translate(0, -0.42, 0), cloth(), maxPeds * 2);
    this.pedArm = new THREE.InstancedMesh(new THREE.CapsuleGeometry(0.055, 0.5, 3, 6).translate(0, -0.3, 0), cloth(), maxPeds * 2);
    for (const m of [this.pedBody, this.pedHead, this.pedLeg, this.pedArm]) { m.count = 0; m.frustumCulled = false; m.castShadow = true; scene.add(m); }
    for (let i = 0; i < maxPeds; i++) { this.pedBody.setColorAt(i, col.set('#555')); this.pedHead.setColorAt(i, col); }
    for (let i = 0; i < maxPeds * 2; i++) { this.pedLeg.setColorAt(i, col); this.pedArm.setColorAt(i, col); }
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

  /** Kenar sonundaki düğümde gidilecek yolu seç; dönüş açısını (radyan) da döndür. */
  private chooseNext(c: TCar): { edge: number; fwd: boolean; turn: number } | undefined {
    const cur = this.router.g.edges[c.edge], node = c.fwd ? cur.b : cur.a;
    let opts = this.router.outgoing(node).filter(o => o.edge !== c.edge);
    if (!opts.length) opts = this.router.outgoing(node);
    if (!opts.length) return undefined;
    const pc = this.path(c.edge).pts, n = pc.length / 2;
    const [ax, ay, bx, by] = c.fwd ? [pc[n * 2 - 4], pc[n * 2 - 3], pc[n * 2 - 2], pc[n * 2 - 1]] : [pc[2], pc[3], pc[0], pc[1]];
    const inH = Math.atan2(by - ay, bx - ax);
    const turnOf = (o: { edge: number; fwd: boolean }) => {
      const q = this.path(o.edge).pts, m = q.length / 2;
      const [cx, cy, dx, dy] = o.fwd ? [q[0], q[1], q[2], q[3]] : [q[m * 2 - 2], q[m * 2 - 1], q[m * 2 - 4], q[m * 2 - 3]];
      const d = Math.atan2(dy - cy, dx - cx) - inH; return Math.atan2(Math.sin(d), Math.cos(d));
    };
    // büyük yolları biraz tercih et, servis yollarından ve geri dönüşten kaçın; düz gitmek daha olası
    const w = opts.map(o => {
      const cl = this.router.g.edges[o.edge].cls, t = Math.abs(turnOf(o));
      return (cl === 8 ? 0.1 : cl <= 4 ? 2 : 1) * (t > 2.6 ? 0.05 : t < 0.5 ? 2 : 1);
    });
    let r = this.rand() * w.reduce((a, b) => a + b, 0), k = 0;
    while (k < w.length - 1 && (r -= w[k]) > 0) k++;
    return { edge: opts[k].edge, fwd: opts[k].fwd, turn: turnOf(opts[k]) };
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
    this.pose(edge, fwd, c.s, c); c.init = true;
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
    const R = this.rand, idle = R() < 0.2, dir = R() < 0.5 ? 1 : -1;
    this.peds.push({ x0: x0 + dy * off * side, y0: y0 - dx * off * side, dx, dy, len, s: R() * len, dir,
      speed: 1.15 + R() * 0.35, nx: dy * side, ny: -dx * side, push: 0,
      shirt: Math.floor(R() * SHIRTS.length), pants: Math.floor(R() * PANTS.length), skin: Math.floor(R() * SKINS.length),
      x: 0, y: 0, h: idle ? Math.atan2(-dx * side, dy * side) + (R() - 0.5) : Math.atan2(dy * dir, dx * dir), phase: R() * 6, wait: 0, idle, walk: idle ? 0 : 1 });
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
      // kavşağa yaklaşınca sonraki yolu seç; dönüş keskinse önceden yavaşla (90° ≈ 13 km/sa)
      if (rem < 35 && !c.next) c.next = this.chooseNext(c);
      if (c.next && rem < 35) {
        const vt = Math.max(3, 13 - Math.abs(c.next.turn) * 6);
        target = Math.min(target, Math.sqrt(vt * vt + 2 * 3.5 * Math.max(0, rem - 4)));
      }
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
        const nx = c.next ?? this.chooseNext(c); c.next = undefined;
        if (!nx) { c.s = 0; c.fwd = !c.fwd; break; }
        c.edge = nx.edge; c.fwd = nx.fwd;
      }
      // çizim/çarpışma konumu ham yol pozunu yumuşak izler: kavşakta köşe kesilir, ani dönüş olmaz
      const raw = this.raw;
      this.pose(c.edge, c.fwd, c.s, raw);
      if (c.init) {
        const k = 1 - Math.exp(-dt * 7);
        c.x += (raw.x - c.x) * k; c.y += (raw.y - c.y) * k; c.z = (c.z ?? 0) + ((raw.z ?? 0) - (c.z ?? 0)) * k;
        let dh = raw.h - c.h; dh = Math.atan2(Math.sin(dh), Math.cos(dh));
        const maxRate = 0.5 + Math.abs(c.speed) * 0.22;                     // rad/sn: hızla artan dönüş kabiliyeti
        c.h += Math.max(-maxRate * dt, Math.min(maxRate * dt, dh * Math.min(1, dt * 6)));
        // çok geride kaldıysa (ışınlanma, kenar değişimi hatası) doğrudan otur
        if (Math.hypot(raw.x - c.x, raw.y - c.y) > 12) { c.x = raw.x; c.y = raw.y; c.h = raw.h; }
      } else { c.x = raw.x; c.y = raw.y; c.h = raw.h; c.z = raw.z; c.init = true; }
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
      const bx0 = p.x0 + p.dx * p.s, by0 = p.y0 + p.dy * p.s;
      const near = Math.hypot(P.x - bx0, P.y - by0) < 5 + Math.abs(P.speed) * 0.3;
      // araç yaklaşınca dur ve kenara çekil; sonra yürümeye devam
      p.push = Math.max(0, Math.min(2.5, p.push + (near ? 3 : -0.8) * dt));
      let want = p.idle || near ? 0 : 1;
      if (!p.idle && !near) {
        if (p.wait > 0) { p.wait -= dt; want = 0; if (p.wait <= 0) p.dir = -p.dir; }
        else {
          p.s += p.dir * p.speed * p.walk * dt;
          if (p.s < 0 || p.s > p.len) { p.s = Math.max(0, Math.min(p.len, p.s)); p.wait = 0.8 + this.rand() * 2.5; }
        }
      }
      p.walk += (want - p.walk) * Math.min(1, dt * 4);
      p.phase += dt * p.walk * p.speed * 5.2;                 // adım sıklığı yürüme hızıyla
      const bx = p.x0 + p.dx * p.s, by = p.y0 + p.dy * p.s;
      p.x = bx + p.nx * p.push; p.y = by + p.ny * p.push;
      if (!p.idle) { // yöne yavaşça dön (ani 180° yok)
        const th = Math.atan2(p.dy * p.dir, p.dx * p.dir); let dh = th - p.h; dh = Math.atan2(Math.sin(dh), Math.cos(dh));
        p.h += dh * Math.min(1, dt * 5);
      }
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
    this.pedLeg.count = this.pedArm.count = this.peds.length * 2;
    this.peds.forEach((p, i) => {
      const sw = Math.sin(p.phase) * 0.5 * p.walk, bob = Math.abs(Math.cos(p.phase)) * 0.035 * p.walk;
      this.q.setFromAxisAngle(this.up, p.h + Math.PI / 2);
      this.wm.compose(this.v.set(p.x, heightAt(p.x, p.y) + bob, -p.y), this.q, this.one);
      this.pedBody.setMatrixAt(i, this.wm); this.pedHead.setMatrixAt(i, this.wm);
      this.pedBody.setColorAt(i, col.set(SHIRTS[p.shirt])); this.pedHead.setColorAt(i, col.set(SKINS[p.skin]));
      for (const k of [0, 1]) {
        const sg = k ? 1 : -1;
        this.lm.makeRotationX(sg * sw).setPosition(sg * 0.1, 0.9, 0);
        this.m4.multiplyMatrices(this.wm, this.lm); this.pedLeg.setMatrixAt(i * 2 + k, this.m4);
        this.pedLeg.setColorAt(i * 2 + k, col.set(PANTS[p.pants]));
        this.lm.makeRotationX(-sg * sw * 0.8).setPosition(sg * 0.25, 1.42, 0);
        this.m4.multiplyMatrices(this.wm, this.lm); this.pedArm.setMatrixAt(i * 2 + k, this.m4);
        this.pedArm.setColorAt(i * 2 + k, col.set(SHIRTS[p.shirt]));
      }
    });
    for (const m of [this.pedBody, this.pedHead, this.pedLeg, this.pedArm]) { m.instanceMatrix.needsUpdate = true; if (m.instanceColor) m.instanceColor.needsUpdate = true; }
  }
}

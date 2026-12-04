// Araca yakın karoları yükler, uzaklaşanları boşaltır. Çarpışma ve yol sorguları da buradan.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { Manifest } from './format';
import { SEG, pointInPoly } from './format';
import { landmarksFor } from './landmarks';
import { facadeAtlas } from './textures';
import type { MeshArrays, TileRequest, TileResult } from './tileWorker';

export interface TileCollision { bPts: Float32Array; bOff: Uint32Array; bBox: Float32Array; segs: Float32Array; circles: { x: number; y: number; r: number }[] }
interface LoadedTile { group: THREE.Group; col: TileCollision; disposables: { dispose(): void }[]; detail: THREE.Object3D[]; cx: number; cy: number }

const TREE_COLORS = ['#6f8f3e', '#5f8236', '#7d9a47', '#86a04f'].map(c => new THREE.Color(c));

export class TileManager {
  readonly tiles = new Map<string, LoadedTile>();
  private pending = new Map<string, number>();
  private workers: Worker[] = [];
  private busy: number[] = [];
  private queue: TileRequest[] = [];
  private nextId = 1;
  private available: Set<string>;
  private poisByTile = new Map<string, Manifest['pois']>();
  private mats: Record<string, THREE.Material>;
  private trunkGeo = new THREE.CylinderGeometry(0.18, 0.25, 2.4, 6).translate(0, 1.2, 0);
  private crownGeo = new THREE.IcosahedronGeometry(1.9, 1).translate(0, 3.6, 0);
  private tankGeo = new THREE.CylinderGeometry(0.5, 0.5, 1.6, 8).rotateZ(Math.PI / 2).translate(0, 0.75, 0);
  private poleGeo = (() => {
    const pole = new THREE.CylinderGeometry(0.07, 0.1, 6.5, 6).translate(0, 3.25, 0);
    const arm = new THREE.BoxGeometry(1.7, 0.08, 0.08).translate(0.85, 6.4, 0);
    const head = new THREE.BoxGeometry(0.55, 0.12, 0.25).translate(1.6, 6.3, 0);
    return mergeGeometries([pole.toNonIndexed(), arm.toNonIndexed(), head.toNonIndexed()]);
  })();
  private bulbGeo = new THREE.PlaneGeometry(0.45, 0.18).rotateX(Math.PI / 2).translate(1.6, 6.23, 0);
  private poolGeo = new THREE.CircleGeometry(7, 20).rotateX(-Math.PI / 2).translate(2.5, 0.3, 0);
  readonly lampMat = new THREE.MeshBasicMaterial({ color: '#555048' });
  readonly poolMat = new THREE.MeshBasicMaterial({ color: '#ffcf7a', transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending });
  shadows = true;
  /** Bu mesafenin ötesindeki karolarda ağaç, depo, lamba gizlenir (LOD). */
  detailRadius = 600;

  constructor(private scene: THREE.Scene, private base: string, private manifest: Manifest, public radius = 1500, workerCount = 2) {
    this.available = new Set(manifest.tiles.map(([x, y]) => `${x}_${y}`));
    const T = manifest.tileSize;
    for (const p of manifest.pois) {
      const k = `${Math.floor(p.x / T)}_${Math.floor(p.y / T)}`;
      if (!this.poisByTile.has(k)) this.poisByTile.set(k, []);
      this.poisByTile.get(k)!.push(p);
    }
    const atlas = facadeAtlas();
    this.mats = {
      roads: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.92 }),
      dashes: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, metalness: 0.2 }),
      areas: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1 }),
      walls: facadeMaterial(atlas.map, atlas.lit),
      pole: new THREE.MeshStandardMaterial({ color: '#4a4d52', roughness: 0.6, metalness: 0.4 }),
      roofs: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9 }),
      trunk: new THREE.MeshStandardMaterial({ color: '#6b5235' }),
      crown: new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.9, flatShading: true }),
      tank: new THREE.MeshStandardMaterial({ color: '#d9d4cc', roughness: 0.6 }),
    };
    for (let i = 0; i < workerCount; i++) {
      const w = new Worker(new URL('./tileWorker.ts', import.meta.url), { type: 'module' });
      w.onmessage = (e: MessageEvent<TileResult>) => { this.busy[i] = 0; this.results.push(e.data); this.pump(); };
      w.onerror = e => { this.lastError = 'worker: ' + (e.message || 'yüklenemedi'); };
      this.workers.push(w); this.busy.push(0);
    }
  }

  lastError = '';
  get loadingCount() { return this.pending.size; }

  /** Araç konumuna göre (paket koordinatı) karo kümesini güncelle. */
  update(x: number, y: number) {
    const T = this.manifest.tileSize;
    const want: { k: string; tx: number; ty: number; d: number }[] = [];
    const r = Math.ceil(this.radius / T) + 1, cx = Math.floor(x / T), cy = Math.floor(y / T);
    for (let tx = cx - r; tx <= cx + r; tx++) for (let ty = cy - r; ty <= cy + r; ty++) {
      const k = `${tx}_${ty}`;
      if (!this.available.has(k)) continue;
      const d = Math.hypot((tx + 0.5) * T - x, (ty + 0.5) * T - y);
      if (d < this.radius + T * 0.71) want.push({ k, tx, ty, d });
    }
    want.sort((a, b) => a.d - b.d);
    for (const w of want) {
      if (this.tiles.has(w.k) || this.pending.has(w.k)) continue;
      const pois = this.poisByTile.get(w.k) ?? [];
      const lm = landmarksFor(pois);
      const id = this.nextId++;
      this.pending.set(w.k, id);
      this.queue.push({ id, url: `${this.base}tiles/${w.k}.bin`, tx: w.tx, ty: w.ty, tileSize: this.manifest.tileSize, heightUrl: this.manifest.terrain ? `${this.base}${this.manifest.terrain}` : undefined, dropRadius: lm.dropRadius, dropContain: lm.dropContain, trees: true });
    }
    // sıra: yakın önce
    this.queue.sort((a, b) => Math.hypot((a.tx + 0.5) * T - x, (a.ty + 0.5) * T - y) - Math.hypot((b.tx + 0.5) * T - x, (b.ty + 0.5) * T - y));
    // boşalt
    // detay mesafesi
    for (const t of this.tiles.values()) {
      const vis = Math.hypot(t.cx - x, t.cy - y) < this.detailRadius + T * 0.71;
      if (t.detail.length && t.detail[0].visible !== vis) for (const o of t.detail) o.visible = vis;
    }
    const unloadR = this.radius + T * 1.5;
    for (const [k, t] of this.tiles) {
      const [tx, ty] = k.split('_').map(Number);
      if (Math.hypot((tx + 0.5) * T - x, (ty + 0.5) * T - y) > unloadR) this.unload(k, t);
    }
    for (const [k] of this.pending) {
      const [tx, ty] = k.split('_').map(Number);
      if (Math.hypot((tx + 0.5) * T - x, (ty + 0.5) * T - y) > unloadR) {
        this.pending.delete(k); this.queue = this.queue.filter(q => `${q.tx}_${q.ty}` !== k);
      }
    }
    this.pump();
  }

  private pump() {
    for (let i = 0; i < this.workers.length && this.queue.length; i++) {
      if (this.busy[i]) continue;
      const req = this.queue.shift()!;
      this.busy[i] = 1; this.workers[i].postMessage(req);
    }
  }

  private unload(k: string, t: LoadedTile) {
    this.scene.remove(t.group);
    for (const d of t.disposables) d.dispose();
    this.tiles.delete(k);
  }

  private geo(m: MeshArrays) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(m.pos, 3));
    if (m.nor) g.setAttribute('normal', new THREE.BufferAttribute(m.nor, 3));
    if (m.uv) g.setAttribute('uv', new THREE.BufferAttribute(m.uv, 2));
    if (m.col) g.setAttribute('color', new THREE.BufferAttribute(m.col, 3));
    if (m.sty) g.setAttribute('sty', new THREE.BufferAttribute(m.sty, 1));
    g.setIndex(new THREE.BufferAttribute(m.idx, 1));
    g.computeBoundingSphere();
    return g;
  }

  private results: TileResult[] = [];
  /** Her karede en fazla bir karo sahneye eklenir (birden çok karo aynı karede takılma yapıyordu). */
  flush() { const r = this.results.shift(); if (r) this.onResult(r); }

  private onResult(r: TileResult) {
    const k = `${r.tx}_${r.ty}`;
    if (this.pending.get(k) !== r.id) return; // bu arada iptal edildi
    this.pending.delete(k);
    if (r.error) { console.warn('karo', k, r.error); this.lastError = r.error; return; }
    const group = new THREE.Group();
    const disposables: { dispose(): void }[] = [];
    const detail: THREE.Object3D[] = [];
    const add = (m: MeshArrays | undefined, mat: string, cast: boolean, recv: boolean) => {
      if (!m) return;
      const g = this.geo(m); disposables.push(g);
      const mesh = new THREE.Mesh(g, this.mats[mat]);
      mesh.castShadow = cast && this.shadows; mesh.receiveShadow = recv;
      mesh.matrixAutoUpdate = false;
      group.add(mesh);
    };
    add(r.areas, 'areas', false, true);
    add(r.roads, 'roads', false, true);
    add(r.dashes, 'dashes', false, true);
    add(r.walls, 'walls', true, true);
    add(r.roofs, 'roofs', true, true);

    const m4 = new THREE.Matrix4();
    if (r.trees && r.trees.length) {
      const n = r.trees.length / 5;
      const trunk = new THREE.InstancedMesh(this.trunkGeo, this.mats.trunk, n);
      const crown = new THREE.InstancedMesh(this.crownGeo, this.mats.crown, n);
      for (let i = 0; i < n; i++) {
        const s = r.trees[i * 5 + 3];
        m4.makeScale(s, s, s).setPosition(r.trees[i * 5], r.trees[i * 5 + 1], r.trees[i * 5 + 2]);
        trunk.setMatrixAt(i, m4); crown.setMatrixAt(i, m4);
        crown.setColorAt(i, TREE_COLORS[r.trees[i * 5 + 4]]);
      }
      trunk.castShadow = crown.castShadow = this.shadows;
      crown.computeBoundingSphere(); trunk.computeBoundingSphere();
      group.add(trunk, crown); disposables.push(trunk, crown); detail.push(trunk, crown);
    }
    if (r.tanks && r.tanks.length) {
      const n = r.tanks.length / 4;
      const tank = new THREE.InstancedMesh(this.tankGeo, this.mats.tank, n);
      const q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), one = new THREE.Vector3(1, 1, 1), p = new THREE.Vector3();
      for (let i = 0; i < n; i++) {
        q.setFromAxisAngle(up, r.tanks[i * 4 + 3]);
        m4.compose(p.set(r.tanks[i * 4], r.tanks[i * 4 + 1], r.tanks[i * 4 + 2]), q, one);
        tank.setMatrixAt(i, m4);
      }
      tank.computeBoundingSphere();
      group.add(tank); disposables.push(tank); detail.push(tank);
    }
    if (r.lamps && r.lamps.length) {
      const n = r.lamps.length / 4;
      const pole = new THREE.InstancedMesh(this.poleGeo, this.mats.pole, n);
      const bulb = new THREE.InstancedMesh(this.bulbGeo, this.lampMat, n);
      const pool = new THREE.InstancedMesh(this.poolGeo, this.poolMat, n);
      const q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), one = new THREE.Vector3(1, 1, 1), p = new THREE.Vector3();
      for (let i = 0; i < n; i++) {
        q.setFromAxisAngle(up, r.lamps[i * 4 + 3]);
        m4.compose(p.set(r.lamps[i * 4], r.lamps[i * 4 + 1], r.lamps[i * 4 + 2]), q, one);
        pole.setMatrixAt(i, m4); bulb.setMatrixAt(i, m4); pool.setMatrixAt(i, m4);
      }
      pole.castShadow = this.shadows; pool.renderOrder = 1;
      for (const m of [pole, bulb, pool]) { m.computeBoundingSphere(); group.add(m); disposables.push(m); detail.push(m); }
    }
    const lm = landmarksFor(this.poisByTile.get(k) ?? []);
    for (const o of lm.objects) group.add(o);

    this.scene.add(group);
    const T = this.manifest.tileSize;
    this.tiles.set(k, { group, disposables, detail, cx: (r.tx + 0.5) * T, cy: (r.ty + 0.5) * T, col: { ...r.col!, circles: lm.circles } });
  }

  /** Gece oranı (0 gündüz … 1 gece): pencere ışıkları, lambalar. */
  setNight(n: number) {
    (this.mats.walls as THREE.MeshStandardMaterial).emissiveIntensity = n * 0.9;
    this.lampMat.color.set(n > 0.3 ? '#fff1c4' : '#555048');
    this.poolMat.opacity = n * 0.28;
  }

  private near(x: number, y: number, fn: (c: TileCollision) => boolean | void) {
    const T = this.manifest.tileSize, cx = Math.floor(x / T), cy = Math.floor(y / T);
    for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) {
      const t = this.tiles.get(`${cx + dx}_${cy + dy}`);
      if (t && fn(t.col)) return;
    }
  }

  /** Nokta bir binanın ya da simge yapının içinde mi? */
  solidAt(x: number, y: number): boolean {
    let hit = false;
    this.near(x, y, c => {
      for (const ci of c.circles) if (Math.hypot(x - ci.x, y - ci.y) < ci.r) return (hit = true);
      const { bBox, bOff, bPts } = c;
      for (let i = 0, s = 0; i < bOff.length; s = bOff[i++]) {
        if (x < bBox[i * 4] || y < bBox[i * 4 + 1] || x > bBox[i * 4 + 2] || y > bBox[i * 4 + 3]) continue;
        if (pointInPoly(x, y, bPts, s, (bOff[i] - s) / 2)) return (hit = true);
      }
    });
    return hit;
  }

  /** Yol kenarına uzaklık (yol içindeyse ≤ 0). Yakında yol yoksa Infinity. z: aracın yüksekliği (köprü katmanı). */
  roadDistance(x: number, y: number, z = 0): number {
    return this.surface(x, y, z).d;
  }

  /** En yakın yol yüzeyi: kenara uzaklık ve o noktadaki yol yüksekliği. Yalnız aracın katmanına (±2,5 m) bakar. */
  surface(x: number, y: number, z = 0): { d: number; z: number } {
    let best = Infinity, bz = 0;
    this.near(x, y, c => {
      const s = c.segs;
      for (let i = 0; i < s.length; i += SEG) {
        const ax = s[i], ay = s[i + 1], bx = s[i + 2], by = s[i + 3];
        if (Math.min(ax, bx) - 30 > x || Math.max(ax, bx) + 30 < x || Math.min(ay, by) - 30 > y || Math.max(ay, by) + 30 < y) continue;
        const dx = bx - ax, dy = by - ay, L2 = dx * dx + dy * dy || 1;
        const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / L2));
        const sz = s[i + 6] + (s[i + 7] - s[i + 6]) * t;
        if (Math.abs(sz - z) > 2.5) continue;
        const d = Math.hypot(x - ax - dx * t, y - ay - dy * t) - s[i + 4];
        // içindeyken birden çok yol örtüşür: yüksekliği araca en yakın olanı seç (rampada süreklilik)
        if (d <= 0 && best <= 0) { if (Math.abs(sz - z) < Math.abs(bz - z)) bz = sz; best = Math.min(d, best); }
        else if (d < best) { best = d; bz = sz; }
      }
    });
    return { d: best, z: bz };
  }

  /** Mini harita için çevredeki yol parçalarını gez. */
  forEachSegment(x: number, y: number, r: number, fn: (ax: number, ay: number, bx: number, by: number, hw: number, cls: number) => void) {
    const T = this.manifest.tileSize, n = Math.ceil(r / T);
    const cx = Math.floor(x / T), cy = Math.floor(y / T);
    for (let dx = -n; dx <= n; dx++) for (let dy = -n; dy <= n; dy++) {
      const t = this.tiles.get(`${cx + dx}_${cy + dy}`); if (!t) continue;
      const s = t.col.segs;
      for (let i = 0; i < s.length; i += SEG) {
        if (Math.abs(s[i] - x) > r && Math.abs(s[i + 2] - x) > r) continue;
        if (Math.abs(s[i + 1] - y) > r && Math.abs(s[i + 3] - y) > r) continue;
        fn(s[i], s[i + 1], s[i + 2], s[i + 3], s[i + 4], s[i + 5]);
      }
    }
  }
}

/** Cephe malzemesi: köşe başına `sty` (tam kısım atlas hücresi, kesir bina tohumu).
 *  uv metre/hücre; fract ile hücre içinde tekrarlanır. Gece pencereleri tohuma göre rastgele yanar. */
function facadeMaterial(map: THREE.Texture, lit: THREE.Texture) {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, map, roughness: 0.85,
    emissiveMap: lit, emissive: new THREE.Color('#ffd28a'), emissiveIntensity: 0 });
  m.onBeforeCompile = sh => {
    sh.vertexShader = 'attribute float sty;\nvarying float vSty;\n' + sh.vertexShader.replace('#include <uv_vertex>', '#include <uv_vertex>\nvSty = sty;');
    sh.fragmentShader = 'varying float vSty;\nfloat fHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }\n' + sh.fragmentShader
      .replace('#include <map_fragment>', `
        float st = floor(vSty + 0.001);
        vec2 cellO = vec2(mod(st, 4.0), floor(st / 4.0));
        const vec2 CS = vec2(0.97 / 4.0, 0.97 / 2.0);
        vec2 auv = (cellO + 0.015) / vec2(4.0, 2.0) + fract(vMapUv) * CS;
        vec2 gdx = dFdx(vMapUv) * CS, gdy = dFdy(vMapUv) * CS;
        diffuseColor *= textureGrad(map, auv, gdx, gdy);`)
      .replace('#include <emissivemap_fragment>', `
        float litOn = st > 3.5 && st < 4.5 ? 1.0 : step(0.55, fHash(floor(vMapUv) + fract(vSty) * 97.0));
        totalEmissiveRadiance *= textureGrad(emissiveMap, auv, gdx, gdy).rgb * litOn;`);
  };
  return m;
}

// Görev işaretleri: ışık sütunu, yolcu figürü, yol üstü GPS çizgisi.
import * as THREE from 'three';

type Walk = { fx: number; fy: number; tx: number; ty: number; t: number; dur: number; fade: boolean; done?: () => void };

export class Beacon {
  readonly group = new THREE.Group();
  private beam: THREE.Mesh;
  private ring: THREE.Mesh;
  /** Yolcu figürü dünyada ayrı durur: ışık sütunu kalksa da yürüyebilir. */
  readonly person = new THREE.Group();
  private legs: THREE.Mesh[] = [];
  private arm: THREE.Mesh;
  private mats: THREE.MeshStandardMaterial[] = [];
  private walk: Walk | null = null;
  private waiting = false;

  constructor(scene: THREE.Scene) {
    this.beam = new THREE.Mesh(
      new THREE.CylinderGeometry(3.5, 3.5, 70, 24, 1, true).translate(0, 35, 0),
      new THREE.MeshBasicMaterial({ color: '#3ccf7a', transparent: true, opacity: 0.28, depthWrite: false, side: THREE.DoubleSide, fog: false }),
    );
    this.ring = new THREE.Mesh(
      new THREE.RingGeometry(9, 11, 40).rotateX(-Math.PI / 2).translate(0, 0.4, 0),
      new THREE.MeshBasicMaterial({ color: '#3ccf7a', transparent: true, opacity: 0.85, depthWrite: false }),
    );
    const mk = (c: string) => { const m = new THREE.MeshStandardMaterial({ color: c, transparent: true }); this.mats.push(m); return m; };
    const skin = mk('#d9a066'), cloth = mk('#2f5fa8'), pants = mk('#2b2f38');
    const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.3, 0.55, 4, 8), cloth); body.position.y = 1.25;
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.21, 12, 8), skin); head.position.y = 1.86;
    for (const sx of [-0.13, 0.13]) {
      const leg = new THREE.Mesh(new THREE.CapsuleGeometry(0.1, 0.6, 3, 6).translate(0, -0.4, 0), pants);
      leg.position.set(sx, 0.85, 0); this.legs.push(leg); this.person.add(leg);
    }
    this.arm = new THREE.Mesh(new THREE.CapsuleGeometry(0.08, 0.55, 3, 6).translate(0, -0.3, 0), cloth); this.arm.position.set(0.38, 1.55, 0);
    const bag = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.55, 0.28), mk('#6b4a2e')); bag.position.set(-0.5, 0.45, 0);
    this.person.add(body, head, this.arm, bag);
    this.person.traverse(o => { o.castShadow = true; });
    this.person.visible = false;
    scene.add(this.person);
    this.group.add(this.beam, this.ring);
    this.group.visible = false;
    scene.add(this.group);
  }

  private opacity(v: number) { for (const m of this.mats) m.opacity = v; }

  show(x: number, y: number, color: string, withPerson: boolean, personAt?: { x: number; y: number }) {
    this.group.position.set(x, 0, -y);
    (this.beam.material as THREE.MeshBasicMaterial).color.set(color);
    (this.ring.material as THREE.MeshBasicMaterial).color.set(color);
    this.group.visible = true;
    if (withPerson) {
      const p = personAt ?? { x, y };
      this.walk = null; this.waiting = true; this.opacity(1);
      this.person.position.set(p.x, 0, -p.y); this.person.visible = true;
    }
  }
  hide() { this.group.visible = false; if (!this.walk) { this.person.visible = false; this.waiting = false; } }

  /** Yolcu (x,y)'ye yürüsün. fade: varınca kaybolsun (araca bindi / uzaklaştı). */
  walkTo(x: number, y: number, speed: number, fade: boolean, done?: () => void) {
    const fx = this.person.position.x, fy = -this.person.position.z;
    const dur = Math.max(0.6, Math.hypot(x - fx, y - fy) / speed);
    this.walk = { fx, fy, tx: x, ty: y, t: 0, dur, fade, done };
    this.waiting = false; this.person.visible = true; this.opacity(1);
  }
  /** Yürüyüşü yarıda kes: yolcu olduğu yerde beklemeye döner. */
  stopWalk() { if (this.walk) { this.walk = null; this.waiting = true; } }
  /** Yolcuyu araç kapısında belirt (iniş). */
  placePerson(x: number, y: number) { this.walk = null; this.waiting = false; this.person.position.set(x, 0, -y); this.person.visible = true; this.opacity(1); }
  get walking() { return !!this.walk; }

  update(t: number, carPos?: THREE.Vector3, dt = 1 / 60) {
    if (this.group.visible) this.ring.scale.setScalar(1 + Math.sin(t * 3) * 0.06);
    if (!this.person.visible) return;
    const w = this.walk;
    if (w) {
      w.t += dt;
      const k = Math.min(1, w.t / w.dur);
      const x = w.fx + (w.tx - w.fx) * k, y = w.fy + (w.ty - w.fy) * k;
      this.person.position.set(x, Math.abs(Math.sin(t * 9)) * 0.05, -y);
      this.person.rotation.y = Math.atan2(w.tx - w.fx, -(w.ty - w.fy)) + Math.PI; // yürüme yönüne bak
      const sw = Math.sin(t * 9) * 0.55;
      this.legs[0].rotation.x = sw; this.legs[1].rotation.x = -sw; this.arm.rotation.set(-sw * 0.6, 0, 0);
      if (w.fade && k > 0.75) this.opacity(1 - (k - 0.75) / 0.25);
      if (k >= 1) {
        this.walk = null;
        this.legs.forEach(l => l.rotation.x = 0);
        if (w.fade) this.person.visible = false; else this.waiting = true;
        w.done?.();
      }
    } else if (this.waiting) {
      this.arm.rotation.set(Math.PI, 0, -0.3 - Math.abs(Math.sin(t * 5)) * 0.5); // el sallıyor
      if (carPos) this.person.lookAt(carPos.x, 0, carPos.z);
    }
  }
}

/** Rota boyunca yol üstüne çizilen sarı şerit. */
export class GpsLine {
  private mesh: THREE.Mesh;
  constructor(scene: THREE.Scene) {
    this.mesh = new THREE.Mesh(new THREE.BufferGeometry(),
      new THREE.MeshBasicMaterial({ color: '#f7c600', transparent: true, opacity: 0.75, depthWrite: false }));
    this.mesh.renderOrder = 2;
    this.mesh.frustumCulled = false;
    scene.add(this.mesh);
  }

  /** pts: paket koordinatı [x0,y0,x1,y1,…]; from: çizime başlanacak nokta indeksi */
  /** GPS'siz sürüş: çizgi hiç gösterilmez */
  hidden = false;
  set(pts: number[] | null, from = 0, start?: { x: number; y: number }) {
    const g = this.mesh.geometry;
    if (!pts || pts.length < 4 || this.hidden) { g.setDrawRange(0, 0); this.mesh.visible = false; return; }
    const P: number[] = [];
    let i0 = from;
    if (start) {
      // aracın rotadaki izdüşümünü bul, çizgi aracın önünden (6 m ileriden) başlasın; arkada kalan parça çizilmez
      let best = Infinity, bi = from, bt = 0;
      for (let i = from; i < pts.length / 2 - 1; i++) {
        const ax = pts[i * 2], ay = pts[i * 2 + 1], dx = pts[i * 2 + 2] - ax, dy = pts[i * 2 + 3] - ay;
        const L2 = dx * dx + dy * dy || 1, t = Math.max(0, Math.min(1, ((start.x - ax) * dx + (start.y - ay) * dy) / L2));
        const d = Math.hypot(ax + dx * t - start.x, ay + dy * t - start.y);
        if (d < best) { best = d; bi = i; bt = t; }
      }
      let need = 2.6, i = bi, t = bt; // aracın burnu kadar ileriden başla
      while (i < pts.length / 2 - 1) {
        const dx = pts[i * 2 + 2] - pts[i * 2], dy = pts[i * 2 + 3] - pts[i * 2 + 1], L = Math.hypot(dx, dy);
        const rest = L * (1 - t);
        if (rest >= need) { t += need / (L || 1); break; }
        need -= rest; i++; t = 0;
      }
      if (i >= pts.length / 2 - 1) { g.setDrawRange(0, 0); this.mesh.visible = false; return; }
      P.push(pts[i * 2] + (pts[i * 2 + 2] - pts[i * 2]) * t, pts[i * 2 + 1] + (pts[i * 2 + 3] - pts[i * 2 + 1]) * t);
      i0 = i + 1;
    }
    for (let i = i0 * 2; i < pts.length; i += 2) P.push(pts[i], pts[i + 1]);
    if (P.length < 4) { g.setDrawRange(0, 0); this.mesh.visible = false; return; }
    const n = P.length / 2, hw = 0.7, y = 0.32;
    const pos = new Float32Array(n * 6), idx: number[] = [];
    for (let i = 0; i < n; i++) {
      const a = Math.max(0, i - 1), b = Math.min(n - 1, i + 1);
      let dx = P[b * 2] - P[a * 2], dy = P[b * 2 + 1] - P[a * 2 + 1];
      const L = Math.hypot(dx, dy) || 1; dx /= L; dy /= L;
      const x = P[i * 2], z = P[i * 2 + 1];
      pos.set([x - dy * hw, y, -(z + dx * hw), x + dy * hw, y, -(z - dx * hw)], i * 6);
      if (i < n - 1) { const k = i * 2; idx.push(k, k + 1, k + 3, k, k + 3, k + 2); }
    }
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setIndex(idx);
    g.setDrawRange(0, Infinity);
    this.mesh.visible = true;
    (this.mesh.material as THREE.Material).side = THREE.DoubleSide;
  }
}

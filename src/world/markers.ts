// Görev işaretleri: ışık sütunu, yolcu figürü, yol üstü GPS çizgisi.
import * as THREE from 'three';

export class Beacon {
  readonly group = new THREE.Group();
  private beam: THREE.Mesh;
  private ring: THREE.Mesh;
  private person: THREE.Group;

  constructor(scene: THREE.Scene) {
    this.beam = new THREE.Mesh(
      new THREE.CylinderGeometry(3.5, 3.5, 70, 24, 1, true).translate(0, 35, 0),
      new THREE.MeshBasicMaterial({ color: '#3ccf7a', transparent: true, opacity: 0.28, depthWrite: false, side: THREE.DoubleSide, fog: false }),
    );
    this.ring = new THREE.Mesh(
      new THREE.RingGeometry(9, 11, 40).rotateX(-Math.PI / 2).translate(0, 0.4, 0),
      new THREE.MeshBasicMaterial({ color: '#3ccf7a', transparent: true, opacity: 0.85, depthWrite: false }),
    );
    // basit yolcu figürü
    this.person = new THREE.Group();
    const skin = new THREE.MeshStandardMaterial({ color: '#d9a066' });
    const cloth = new THREE.MeshStandardMaterial({ color: '#2f5fa8' });
    const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.32, 0.9, 4, 8), cloth); body.position.y = 1.0;
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.22, 12, 8), skin); head.position.y = 1.85;
    const arm = new THREE.Mesh(new THREE.CapsuleGeometry(0.09, 0.6, 3, 6), cloth); arm.position.set(0.42, 1.75, 0); arm.rotation.z = -0.4;
    const bag = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.6, 0.3), new THREE.MeshStandardMaterial({ color: '#6b4a2e' })); bag.position.set(-0.55, 0.35, 0);
    this.person.add(body, head, arm, bag);
    this.person.traverse(o => { o.castShadow = true; });
    this.person.userData.arm = arm;
    this.group.add(this.beam, this.ring, this.person);
    this.group.visible = false;
    scene.add(this.group);
  }

  show(x: number, y: number, color: string, withPerson: boolean, personAt?: { x: number; y: number }) {
    this.group.position.set(x, 0, -y);
    (this.beam.material as THREE.MeshBasicMaterial).color.set(color);
    (this.ring.material as THREE.MeshBasicMaterial).color.set(color);
    this.person.visible = withPerson;
    if (personAt) this.person.position.set(personAt.x - x, 0, -(personAt.y - y));
    else this.person.position.set(0, 0, 0);
    this.group.visible = true;
  }
  hide() { this.group.visible = false; }

  update(t: number, carPos?: THREE.Vector3) {
    if (!this.group.visible) return;
    this.ring.scale.setScalar(1 + Math.sin(t * 3) * 0.06);
    const arm = this.person.userData.arm as THREE.Mesh;
    arm.rotation.z = -0.4 - Math.abs(Math.sin(t * 5)) * 0.5; // el sallıyor
    if (carPos) this.person.lookAt(carPos.x, 0, carPos.z);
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
  set(pts: number[] | null, from = 0, start?: { x: number; y: number }) {
    const g = this.mesh.geometry;
    if (!pts || pts.length < 4) { g.setDrawRange(0, 0); this.mesh.visible = false; return; }
    const P: number[] = [];
    if (start) P.push(start.x, start.y);
    for (let i = from * 2; i < pts.length; i += 2) P.push(pts[i], pts[i + 1]);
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

// Elle yapılmış low-poly simge yapılar: Kale, camiler, Zeugma Müzesi.
import * as THREE from 'three';
import { heightAt } from './terrain';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { Poi } from './format';
import { textTexture } from './textures';

export const CASTLE_R = 62; // çarpışma yarıçapı (höyük tabanı)

const stone = new THREE.MeshStandardMaterial({ color: '#e7dcc6', roughness: 0.85 });
const lead = new THREE.MeshStandardMaterial({ color: '#8d9aa3', roughness: 0.45, metalness: 0.3 });
const castleWall = new THREE.MeshStandardMaterial({ color: '#c2a777', roughness: 0.95 });
const mound = new THREE.MeshStandardMaterial({ color: '#b59a6c', roughness: 1 });

// Çatı tabelası: AVM, hastane, üniversite. Yola bakan iki yüzlü pano, iki ayak.
const SIGN_STYLE: Record<string, { bg: string; fg: string; prefix: string }> = {
  avm: { bg: '#1f2a36', fg: '#ffffff', prefix: '' },
  hastane: { bg: '#ffffff', fg: '#d0262f', prefix: 'H  ' },
  universite: { bg: '#1d3f7a', fg: '#ffffff', prefix: '' },
};
const signTex = new Map<string, THREE.Texture>();
function signTexture(text: string, bg: string, fg: string) {
  const k = text + bg;
  let t = signTex.get(k);
  if (!t) {
    const w = 1024, h = 160, size = Math.min(110, Math.floor((w * 1.7) / Math.max(6, text.length)));
    t = textTexture(text, w, h, bg, fg, size); t.userData.aspect = w / h; signTex.set(k, t);
  }
  return t;
}
const legMat = new THREE.MeshStandardMaterial({ color: '#6b7075', metalness: 0.4, roughness: 0.5 });
function roofSign(p: Poi) {
  const [bx, by, h, w, ang] = p.sign!;
  const st = SIGN_STYLE[p.type] ?? SIGN_STYLE.avm;
  const tex = signTexture((st.prefix + p.name).toLocaleUpperCase('tr'), st.bg, st.fg);
  const bh = w / 6.4, face = new THREE.MeshBasicMaterial({ map: tex, toneMapped: false });
  const side = new THREE.MeshStandardMaterial({ color: st.bg });
  const g = new THREE.Group();
  const board = new THREE.Mesh(new THREE.BoxGeometry(w, bh, 0.35), [side, side, side, side, face, face]);
  board.position.y = 1.6 + bh / 2; g.add(board);
  for (const sx of [-0.35, 0.35]) { const l = new THREE.Mesh(new THREE.BoxGeometry(0.25, 1.7, 0.25), legMat); l.position.set(sx * w, 0.85, 0); g.add(l); }
  g.position.set(bx, heightAt(bx, by) + h, -by);
  g.rotation.y = ang + Math.PI / 2; // pano +z yüzü yol yönüne bakar
  return g;
}
const parkGreen = new THREE.MeshStandardMaterial({ color: '#2f6b3a' });
function parkSign(p: Poi) {
  const tex = signTexture(p.name, '#2f6b3a', '#ffffff');
  const w = Math.min(7, 2 + p.name.length * 0.22), bh = w / 6.4 * 1.4;
  const g = new THREE.Group(), face = new THREE.MeshBasicMaterial({ map: tex });
  const board = new THREE.Mesh(new THREE.BoxGeometry(w, bh, 0.12), [parkGreen, parkGreen, parkGreen, parkGreen, face, face]);
  board.position.y = 1.5 + bh / 2; g.add(board);
  for (const sx of [-0.45, 0.45]) { const l = new THREE.Mesh(new THREE.BoxGeometry(0.12, 1.6, 0.12), legMat); l.position.set(sx * w, 0.8, 0); g.add(l); }
  g.position.set(p.x, heightAt(p.x, p.y), -p.y);
  g.rotation.y = (p.x * 7 + p.y * 3) % Math.PI;
  return g;
}

let mosqueGeo: THREE.BufferGeometry | null = null;
function getMosqueGeo() {
  if (mosqueGeo) return mosqueGeo;
  const s: THREE.BufferGeometry[] = [], l: THREE.BufferGeometry[] = [];
  const body = new THREE.BoxGeometry(20, 10, 20); body.translate(0, 5, 0); s.push(body);
  const drum = new THREE.CylinderGeometry(7.5, 7.5, 2.5, 20); drum.translate(0, 11.25, 0); s.push(drum);
  const dome = new THREE.SphereGeometry(7.5, 20, 10, 0, Math.PI * 2, 0, Math.PI / 2); dome.translate(0, 12.5, 0); l.push(dome);
  for (const sx of [-1, 1]) {
    const m = new THREE.CylinderGeometry(0.9, 1.1, 26, 10); m.translate(sx * 12, 13, -12); s.push(m);
    const b = new THREE.CylinderGeometry(1.6, 1.6, 0.6, 10); b.translate(sx * 12, 21, -12); s.push(b);
    const c = new THREE.ConeGeometry(1.0, 5, 10); c.translate(sx * 12, 28.5, -12); l.push(c);
  }
  // toIndexed tutarlılığı için hepsi indeksli; iki malzeme grubu
  mosqueGeo = mergeGeometries([mergeGeometries(s), mergeGeometries(l)], true);
  return mosqueGeo;
}

function castle(): THREE.Group {
  const g = new THREE.Group();
  const m = new THREE.Mesh(new THREE.CylinderGeometry(48, CASTLE_R, 24, 40), mound); m.position.y = 12;
  const top = new THREE.Mesh(new THREE.CylinderGeometry(44, 44, 1, 40), new THREE.MeshStandardMaterial({ color: '#a99068' })); top.position.y = 24.5;
  const wallMat = castleWall.clone(); wallMat.side = THREE.DoubleSide;
  const wall = new THREE.Mesh(new THREE.CylinderGeometry(42, 44, 12, 48, 1, true), wallMat); wall.position.y = 30;
  g.add(m, top, wall);
  const towers: THREE.BufferGeometry[] = [];
  for (let k = 0; k < 12; k++) {
    const a = (k / 12) * Math.PI * 2;
    const t = new THREE.CylinderGeometry(4.8, 5.4, 17, 14); t.translate(Math.cos(a) * 43, 32, Math.sin(a) * 43); towers.push(t);
    for (let q = 0; q < 6; q++) {
      const b = (q / 6) * Math.PI * 2;
      const mer = new THREE.BoxGeometry(1.3, 1.5, 1.3); mer.translate(Math.cos(a) * 43 + Math.cos(b) * 4.4, 41.2, Math.sin(a) * 43 + Math.sin(b) * 4.4);
      towers.push(mer);
    }
  }
  const ramp = new THREE.BoxGeometry(9, 2, 44); ramp.rotateX(0.5); ramp.translate(0, 13, 58); towers.push(ramp);
  g.add(new THREE.Mesh(mergeGeometries(towers), castleWall));
  return g;
}

function museum(name: string): THREE.Group {
  const g = new THREE.Group();
  const m1 = new THREE.Mesh(new THREE.BoxGeometry(40, 13, 30), new THREE.MeshStandardMaterial({ color: '#ece6da', roughness: 0.7 })); m1.position.y = 6.5;
  const glass = new THREE.Mesh(new THREE.BoxGeometry(30, 7, 0.4), new THREE.MeshStandardMaterial({ color: '#3d5366', roughness: 0.15, metalness: 0.6 }));
  glass.position.set(0, 4.2, 15.1);
  const sign = new THREE.Mesh(new THREE.PlaneGeometry(30, 3.2),
    new THREE.MeshBasicMaterial({ map: textTexture(name.toLocaleUpperCase('tr'), 1600, 170, '#ece6da', '#3a3a3a', 96), toneMapped: false }));
  sign.position.set(0, 10.4, 15.06);
  const canopy = new THREE.Mesh(new THREE.BoxGeometry(32, 0.5, 3), new THREE.MeshStandardMaterial({ color: '#9a7a55' })); canopy.position.set(0, 8, 16.5);
  g.add(m1, glass, sign, canopy);
  return g;
}

export interface LandmarkSet {
  objects: THREE.Object3D[];
  circles: { x: number; y: number; r: number }[];  // çarpışma (paket koordinatı)
  dropRadius: { x: number; y: number; r: number }[];
  dropContain: { x: number; y: number }[];
}

/** Bir karodaki POI'ler için simge yapıları oluştur. */
export function landmarksFor(pois: Poi[]): LandmarkSet {
  const set: LandmarkSet = { objects: [], circles: [], dropRadius: [], dropContain: [] };
  for (const p of pois) {
    if (p.type === 'kale') {
      const o = castle(); o.position.set(p.x, heightAt(p.x, p.y) - 0.3, -p.y); set.objects.push(o);
      set.circles.push({ x: p.x, y: p.y, r: CASTLE_R });
      set.dropRadius.push({ x: p.x, y: p.y, r: CASTLE_R + 4 });
    } else if (p.type === 'cami' && p.osm[0] !== 'n' && /cami|mescit/i.test(p.name)) {
      // yalnız bina poligonundan gelen camiler (nokta POI yolun ortasında olabilir)
      const o = new THREE.Mesh(getMosqueGeo(), [stone, lead]);
      o.position.set(p.x, heightAt(p.x, p.y) - 0.3, -p.y); o.rotation.y = (p.x * 13 + p.y * 7) % (Math.PI * 2);
      set.objects.push(o);
      set.circles.push({ x: p.x, y: p.y, r: 13 });
      set.dropContain.push({ x: p.x, y: p.y });
    } else if (p.type === 'muze' && /zeugma/i.test(p.name)) {
      const o = museum(p.name); o.position.set(p.x, heightAt(p.x, p.y) - 0.3, -p.y); set.objects.push(o);
      set.circles.push({ x: p.x, y: p.y, r: 22 });
      set.dropRadius.push({ x: p.x, y: p.y, r: 30 });
    }
  }
  for (const p of pois) {
    if (p.sign) set.objects.push(roofSign(p));
    else if (p.type === 'park' && /park|bahçe/i.test(p.name)) set.objects.push(parkSign(p));
  }
  for (const o of set.objects) o.traverse(m => { if ((m as THREE.Mesh).isMesh) { m.castShadow = true; m.receiveShadow = true; } });
  return set;
}

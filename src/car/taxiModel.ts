// Taksi modeli (önizlemeden). Ön = +z yönü.
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { useEnv } from '../world/env';
import { carGeometry, carMaterial, contactGeometry, contactShadow, wheelGeometry, type BodySpec } from './carBody';
import { textTexture } from '../world/textures';
import type { BodyStyle, CarDims } from '../game/catalog';

const DEFAULT_DIMS: CarDims = { l: 4.35, w: 1.7, h: 0.72, cabL: 2.0, cabH: 0.66, style: 'sahin' };
// Gövde stilleri: kabinin nerede başlayıp bittiği ve cam eğimleri (m)
//  rear: arka uçtan kabin başlangıcı, rRake: arka cam yatıklığı, hood: kaput boyu, fRake: ön cam yatıklığı,
//  nose: burun düşüşü, tail: bagaj kapağı düşüşü, wr: tekerlek yarıçapı, y0: gövde alt yüksekliği, round: hatların yumuşaklığı
type Style = Pick<BodySpec, 'rear' | 'rRake' | 'hood' | 'fRake' | 'nose' | 'tail' | 'wr' | 'y0' | 'round' | 'classic'>;
const STYLE: Record<BodyStyle, Style> = {
  sahin: { rear: 0.95, rRake: 0.42, hood: 1.15, fRake: 0.55, round: 0.18, nose: 0.07, tail: 0.04, wr: 0.31, y0: 0.24, classic: true },
  sedan: { rear: 0.8, rRake: 0.7, hood: 1.0, fRake: 0.9, round: 0.75, nose: 0.2, tail: 0.06, wr: 0.34, y0: 0.24 },
  hatch: { rear: 0.14, rRake: 0.34, hood: 0.92, fRake: 0.75, round: 0.8, nose: 0.17, tail: 0.02, wr: 0.32, y0: 0.24 },
  wagon: { rear: 0.12, rRake: 0.26, hood: 1.02, fRake: 0.78, round: 0.6, nose: 0.17, tail: 0.02, wr: 0.34, y0: 0.24 },
  van: { rear: 0.08, rRake: 0.1, hood: 0.6, fRake: 0.6, round: 0.5, nose: 0.25, tail: 0.02, wr: 0.34, y0: 0.26 },
  suv: { rear: 0.14, rRake: 0.28, hood: 1.05, fRake: 0.7, round: 0.7, nose: 0.17, tail: 0.03, wr: 0.4, y0: 0.36 },
  retro: { rear: 1.1, rRake: 0.5, hood: 1.4, fRake: 0.55, round: 0.4, nose: 0.1, tail: 0.06, wr: 0.33, y0: 0.24, classic: true },
};
export function bodySpec(d: CarDims): BodySpec {
  const st = STYLE[d.style ?? 'sedan'];
  return { l: d.l, w: d.w, h: d.h, cabH: d.cabH, wz: d.l / 2 - (d.style === 'van' ? 0.78 : d.style === 'hatch' ? 0.7 : 0.82), ...st };
}

let plateNo = '27';
/** Şehrin plaka kodu: arka plakada görünür. */
export function setPlateCode(n: number) { plateNo = String(n).padStart(2, '0'); }
function plateTexture() {
  const c = document.createElement('canvas'); c.width = 256; c.height = 56; const g = c.getContext('2d')!;
  g.fillStyle = '#f4f4f0'; g.fillRect(0, 0, 256, 56); g.fillStyle = '#123a9c'; g.fillRect(0, 0, 26, 56);
  g.fillStyle = '#fff'; g.font = '700 15px system-ui, sans-serif'; g.textAlign = 'center'; g.fillText('TR', 13, 48);
  g.fillStyle = '#111'; g.font = '800 40px system-ui, sans-serif'; g.textBaseline = 'middle'; g.fillText(`${plateNo} T 0000`, 141, 30, 218);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t;
}

/** Tavan tabelası: yuvarlak köşeli, içten aydınlık. */
function roofSign(y: number, z: number) {
  const g = new THREE.Group(), face = new THREE.MeshBasicMaterial({ map: textTexture('TAKSİ', 256, 72, '#ffd21a', '#141414', 54) });
  const box = new THREE.Mesh(new RoundedBoxGeometry(0.78, 0.23, 0.2, 3, 0.05), new THREE.MeshStandardMaterial({ color: '#f2bd00', roughness: 0.35 }));
  const base = new THREE.Mesh(new RoundedBoxGeometry(0.86, 0.05, 0.26, 2, 0.02), new THREE.MeshStandardMaterial({ color: '#17181a', roughness: 0.6 })); base.position.y = -0.125;
  g.add(box, base);
  for (const s of [-1, 1]) { const p = new THREE.Mesh(new THREE.PlaneGeometry(0.68, 0.17), face); p.position.z = s * 0.102; if (s < 0) p.rotation.y = Math.PI; g.add(p); }
  g.position.set(0, y + 0.15, z);
  return g;
}

function wrapTexture(wrap: string): THREE.Texture | null {
  const c = document.createElement('canvas'); c.width = 256; c.height = 16; const g = c.getContext('2d')!;
  if (wrap === 'dama') {
    for (let k = 0; k < 32; k++) for (let r = 0; r < 2; r++) { g.fillStyle = (k + r) % 2 ? '#111' : '#f7c600'; g.fillRect(k * 8, r * 8, 8, 8); }
  } else if (wrap === 'cift') {
    g.fillStyle = 'rgba(0,0,0,0)'; g.clearRect(0, 0, 256, 16);
    g.fillStyle = '#111'; g.fillRect(0, 1, 256, 5); g.fillStyle = '#f7c600'; g.fillRect(0, 10, 256, 5);
  } else if (wrap === 'antep') {
    c.height = 48; g.fillStyle = '#111'; g.fillRect(0, 0, 256, 48);
    g.fillStyle = '#f7c600'; g.font = '900 34px system-ui, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('ANTEP', 128, 26);
  } else return null;
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}

export function makeCar(color: string, taxi = false, d: CarDims = DEFAULT_DIMS, wrap = 'dama'): THREE.Group {
  const g = new THREE.Group();
  // gövde ayrı grup: virajda yatar, frende öne eğilir (tekerlekler yerde kalır)
  const bodyG = new THREE.Group();
  g.add(bodyG); g.userData.dims = d; g.userData.body = bodyG;
  const s = bodySpec(d), L = d.l / 2, belt = s.y0 + 0.045 + d.h, wt = taxi ? wrapTexture(wrap) : null;
  const { mat, tail, head } = carMaterial(s, color, wt, wrap === 'antep' ? 2 : 1);
  const body = new THREE.Mesh(carGeometry(s, { fine: true, wheels: false }), mat); bodyG.add(body);
  g.userData.tail = { color: tail.value }; g.userData.head = { color: head.value };
  // plaka
  const pm = new THREE.MeshStandardMaterial({ map: plateTexture(), roughness: 0.5 }), pg = new THREE.PlaneGeometry(0.5, 0.108);
  const pr = new THREE.Mesh(pg, pm); pr.position.set(0, belt - s.tail - 0.27, -L - 0.024); pr.rotation.y = Math.PI;
  const pf = new THREE.Mesh(pg, pm); pf.position.set(0, s.y0 + 0.13, L + 0.082); bodyG.add(pr, pf);
  if (d.style === 'suv' || d.style === 'wagon') { // tavan rayları
    const t0 = -L + s.rear + s.rRake, t1 = L - s.hood - s.fRake, rm = new THREE.MeshStandardMaterial({ color: '#1b1c1f', roughness: 0.5 });
    for (const sd of [-1, 1]) { const rail = new THREE.Mesh(new RoundedBoxGeometry(0.045, 0.045, (t1 - t0) * 0.9, 2, 0.02), rm); rail.position.set(sd * (d.w / 2 - 0.33), belt + d.cabH + 0.035, (t0 + t1) / 2); bodyG.add(rail); }
  }
  const wheels: THREE.Object3D[] = [], wx = d.w / 2 - 0.13;
  const wg = { [-1]: wheelGeometry(s.wr, -1), 1: wheelGeometry(s.wr, 1) } as Record<number, THREE.BufferGeometry>;
  for (const [x, z] of [[-1, s.wz], [1, s.wz], [-1, -s.wz], [1, -s.wz]]) {
    const pivot = new THREE.Group(); pivot.position.set(x * wx, s.wr, z);
    const spin = new THREE.Group(); spin.add(new THREE.Mesh(wg[x], mat));
    pivot.add(spin); g.add(pivot); wheels.push(pivot);
  }
  g.userData.wheels = wheels;
  if (taxi) bodyG.add(roofSign(belt + d.cabH + 0.03, (-L + s.rear + s.rRake + L - s.hood - s.fRake) / 2));
  g.traverse(o => { if ((o as THREE.Mesh).isMesh) { o.castShadow = true; o.receiveShadow = false; } });
  g.add(new THREE.Mesh(contactGeometry(d.l, d.w), contactShadow()));
  return g;
}

// ---------------------------------------------------------------- gerçekçi modeller (glb)
// Sketchfab CC-BY modelleri, pipeline/cars.mjs ile logosuz ve sadeleştirilmiş. Ön = +z.
const glbCache = new Map<string, THREE.Object3D>();

/** Oyun başında bir kez: modelleri yükle. */
export async function loadCarModels(ids: string[]) {
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  await Promise.all(ids.map(id => loader.loadAsync(`${import.meta.env.BASE_URL}models/cars/${id}.glb`)
    .then(g => { glbCache.set(id, g.scene); })
    .catch(e => console.warn('araç modeli', id, e))));
}

const PAINT_RE = /paint|body_color|prim|sec_env/i;
const TAIL_RE = /glass_red|lights_rear|_RR|tail/i;

function makeGlbCar(src: THREE.Object3D, color: string, taxi: boolean, d: CarDims): THREE.Group {
  const g = new THREE.Group(), bodyG = new THREE.Group();
  g.add(bodyG); g.userData.dims = d; g.userData.body = bodyG;
  const m = src.clone(true);
  // boyutlandır: uzunluk = d.l, yere otur, ortala
  const box = new THREE.Box3().setFromObject(m), size = box.getSize(new THREE.Vector3());
  const k = d.l / size.z;
  m.scale.setScalar(k);
  const c = box.getCenter(new THREE.Vector3());
  m.position.set(-c.x * k, -box.min.y * k, -c.z * k);
  bodyG.add(m);
  const paint = useEnv(new THREE.MeshStandardMaterial({ color, metalness: 0.4, roughness: 0.26 }), 1);
  let tail: THREE.Material | null = null;
  const mats = new Map<THREE.Material, THREE.Material>();
  m.traverse(o => {
    const mesh = o as THREE.Mesh; if (!mesh.isMesh) return;
    mesh.castShadow = true; mesh.receiveShadow = false;
    const swap = (mt: THREE.Material) => {
      if (PAINT_RE.test(mt.name)) return paint;
      let n = mats.get(mt);
      if (!n) {
        n = useEnv(mt.clone() as THREE.MeshStandardMaterial, 0.9);
        if (TAIL_RE.test(mt.name) && !tail) tail = n;
        mats.set(mt, n);
      }
      return n;
    };
    mesh.material = Array.isArray(mesh.material) ? mesh.material.map(swap) : swap(mesh.material);
  });
  const topY = size.y * k;
  // fren lambası: modelde bulunamazsa arkaya ince kırmızı şerit
  if (!tail) {
    const tm = new THREE.MeshBasicMaterial({ color: '#8a1712' });
    const strip = new THREE.Mesh(new THREE.BoxGeometry(d.w * 0.8, 0.06, 0.03), tm); strip.position.set(0, topY * 0.62, -d.l / 2 + 0.02); bodyG.add(strip);
    tail = tm;
  }
  g.userData.tail = tail;
  // tekerlekler modelin içinde (dönmez); arayüz için boş pivotlar
  const wheels: THREE.Object3D[] = [];
  for (let i = 0; i < 4; i++) { const p = new THREE.Group(); p.add(new THREE.Group()); g.add(p); wheels.push(p); }
  g.userData.wheels = wheels;
  if (taxi) bodyG.add(roofSign(topY, -0.25));
  g.add(new THREE.Mesh(contactGeometry(d.l, d.w), contactShadow()));
  return g;
}

/** Katalogdaki aracın modeli: glb yüklüyse gerçekçi model, yoksa kod içi gövde. */
export function buildCar(color: string, taxi: boolean, d: CarDims, wrap: string, glb?: string) {
  const src = glb ? glbCache.get(glb) : undefined;
  return src ? makeGlbCar(src, color, taxi, d) : makeCar(color, taxi, d, wrap);
}

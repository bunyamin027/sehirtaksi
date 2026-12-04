// Taksi modeli (önizlemeden). Ön = +z yönü.
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { textTexture } from '../world/textures';
import type { BodyStyle, CarDims } from '../game/catalog';

const DEFAULT_DIMS: CarDims = { l: 4.35, w: 1.7, h: 0.72, cabL: 2.0, cabH: 0.66, style: 'sahin' };
// Gövde stilleri: kabinin nerede başlayıp bittiği ve cam eğimleri (m)
//  rear: arka uçtan kabin başlangıcı, rRake: arka cam yatıklığı, hood: kaput boyu, fRake: ön cam yatıklığı,
//  R: kenar yuvarlatma, nose: burun düşüşü, tail: bagaj kapağı düşüşü, wr: tekerlek yarıçapı, y0: gövde alt yüksekliği
const STYLE: Record<BodyStyle, { rear: number; rRake: number; hood: number; fRake: number; R: number; nose: number; tail: number; wr: number; y0: number; chrome?: boolean }> = {
  sahin: { rear: 0.95, rRake: 0.38, hood: 1.15, fRake: 0.48, R: 0.035, nose: 0.06, tail: 0.04, wr: 0.33, y0: 0.3, chrome: true },
  sedan: { rear: 0.95, rRake: 0.55, hood: 1.0, fRake: 0.85, R: 0.08, nose: 0.26, tail: 0.16, wr: 0.36, y0: 0.3 },
  hatch: { rear: 0.18, rRake: 0.32, hood: 0.95, fRake: 0.7, R: 0.07, nose: 0.2, tail: 0.1, wr: 0.33, y0: 0.3 },
  wagon: { rear: 0.15, rRake: 0.14, hood: 1.05, fRake: 0.7, R: 0.06, nose: 0.18, tail: 0.08, wr: 0.35, y0: 0.3 },
  van: { rear: 0.08, rRake: 0.06, hood: 0.55, fRake: 0.5, R: 0.07, nose: 0.25, tail: 0.04, wr: 0.36, y0: 0.32 },
  suv: { rear: 0.15, rRake: 0.2, hood: 1.05, fRake: 0.65, R: 0.1, nose: 0.2, tail: 0.08, wr: 0.43, y0: 0.42 },
  retro: { rear: 1.1, rRake: 0.45, hood: 1.4, fRake: 0.5, R: 0.05, nose: 0.1, tail: 0.05, wr: 0.34, y0: 0.3, chrome: true },
};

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
  g.add(bodyG);
  g.userData.dims = d;
  g.userData.body = bodyG;
  const bodyM = new THREE.MeshStandardMaterial({ color, roughness: 0.32, metalness: 0.3 });
  const glassM = new THREE.MeshStandardMaterial({ color: '#25313d', roughness: 0.08, metalness: 0.7 });
  const trimM = new THREE.MeshStandardMaterial({ color: '#1b1c1f', roughness: 0.7 });
  const chromeM = new THREE.MeshStandardMaterial({ color: '#c9ccd1', roughness: 0.25, metalness: 0.9 });
  const wz = d.l / 2 - (d.style === 'van' ? 0.75 : d.style === 'hatch' ? 0.7 : 0.85);
  const st = STYLE[d.style ?? 'sedan'];
  const y0 = st.y0, R = st.R, wr = st.wr;
  const by = y0 + 0.045 + d.h / 2, top = y0 + 0.045 + d.h;
  const L = d.l / 2;
  // Yan profil (z, y) → genişlik boyunca çekilir, kenarları pahlı: kutu yerine gerçek sedan silueti
  const extrude = (pts: [number, number][], width: number, bevel = R) => {
    const sh = new THREE.Shape(pts.map(([z, y]) => new THREE.Vector2(z, y)));
    const geo = new THREE.ExtrudeGeometry(sh, { depth: width - bevel * 2, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel * 0.9, bevelSegments: 3, curveSegments: 4 });
    geo.translate(0, 0, -(width - bevel * 2) / 2);
    geo.rotateY(-Math.PI / 2); // şekil x → dünya z (ön = +z)
    geo.computeVertexNormals();
    return geo;
  };
  const belt = top, c1 = L - st.hood, hoodZ = c1 - 0.05;
  // alt gövde: arka tampon → bagaj → bel çizgisi → kaput (öne doğru alçalır) → burun
  const body = new THREE.Mesh(extrude([
    [-L + R, y0 + 0.1], [-L + R, belt - st.tail], [-L + Math.min(0.25, st.rear * 0.5), belt - 0.01], [-L + st.rear, belt],
    [hoodZ, belt], [L - 0.3, belt - st.nose * 0.35], [L - R, belt - st.nose], [L - R, y0 + 0.14], [L - 0.25, y0],
    [-L + 0.3, y0],
  ], d.w), bodyM);
  // kabin: eğik ön cam (uzun), kısa düz tavan, eğik arka cam
  const c0 = -L + st.rear;
  const t0 = c0 + st.rRake, t1 = c1 - st.fRake, ctop = belt + d.cabH;
  const cab = new THREE.Mesh(extrude([[c0, belt - 0.02], [c1, belt - 0.02], [t1, ctop], [t0, ctop]], d.w - 0.2, 0.06), bodyM);
  // camlar: kabinin üstüne çok az dışarıda ince paneller
  const glass = (a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, e: THREE.Vector3) => {
    const geo = new THREE.BufferGeometry().setFromPoints([a, b, c, a, c, e]); geo.computeVertexNormals();
    return new THREE.Mesh(geo, glassM);
  };
  const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
  const hw = (d.w - 0.2) / 2 + 0.012, inset = 0.07;
  const lerp = (p: number, q: number, k: number) => p + (q - p) * k;
  const ws = hw - 0.08, wy0 = belt + 0.03, wy1 = ctop - 0.04;
  const zAt = (zb: number, zt: number, y: number) => lerp(zb, zt, (y - belt) / d.cabH);
  // ön cam (normal dışa bakmalı: sıra önemli)
  const fN = 0.012;
  bodyG.add(glass(V(-ws, wy0, zAt(c1, t1, wy0) + fN), V(ws, wy0, zAt(c1, t1, wy0) + fN), V(ws, wy1, zAt(c1, t1, wy1) + fN), V(-ws, wy1, zAt(c1, t1, wy1) + fN)));
  bodyG.add(glass(V(ws, wy0, zAt(c0, t0, wy0) - fN), V(-ws, wy0, zAt(c0, t0, wy0) - fN), V(-ws, wy1, zAt(c0, t0, wy1) - fN), V(ws, wy1, zAt(c0, t0, wy1) - fN)));
  for (const s of [-1, 1]) {
    // yan camlar, ortada B direği
    const yb = belt + 0.05, yt = ctop - 0.06, x = s * hw;
    const zb0 = zAt(c0, t0, yb) + inset, zt0 = zAt(c0, t0, yt) + inset, zb1 = zAt(c1, t1, yb) - inset, zt1 = zAt(c1, t1, yt) - inset;
    const mid = (t0 + t1) / 2 - 0.05, gap = 0.06;
    const quads: [number, number, number, number][] = [[zb0, zt0, mid - gap, mid - gap], [mid + gap, mid + gap, zb1, zt1]];
    for (const [ab, at, bb, bt] of quads) {
      const p1 = V(x, yb, ab), p2 = V(x, yb, bb), p3 = V(x, yt, bt), p4 = V(x, yt, at);
      bodyG.add(s > 0 ? glass(p1, p4, p3, p2) : glass(p1, p2, p3, p4));
    }
  }
  // tamponlar, alt etek, ızgara
  const bumpF = new THREE.Mesh(new THREE.BoxGeometry(d.w - 0.06, 0.2, 0.14), st.chrome ? chromeM : trimM); bumpF.position.set(0, y0 + 0.12, L - 0.04);
  const bumpR = bumpF.clone(); bumpR.position.z = -L + 0.04;
  const grille = new THREE.Mesh(new THREE.BoxGeometry(0.75, 0.13, 0.04), trimM); grille.position.set(0, belt - 0.2, L - 0.06);
  const plateF = new THREE.Mesh(new THREE.BoxGeometry(0.52, 0.12, 0.02), new THREE.MeshStandardMaterial({ color: '#f4f4f4' })); plateF.position.set(0, y0 + 0.12, L + 0.04);
  const plateR = plateF.clone(); plateR.position.z = -L - 0.04;
  bodyG.add(body, cab, bumpF, bumpR, grille, plateF, plateR);
  for (const s of [-1, 1]) {
    const sill = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.1, d.l - 2.3), trimM); sill.position.set(s * (d.w / 2 - 0.01), y0 + 0.08, 0); bodyG.add(sill);
    // çamurluk kemerleri (koyu yarım halka): tekerlek gövdeye gömülü görünür
    for (const z of [wz, -wz]) {
      const arch = new THREE.Mesh(new THREE.RingGeometry(wr + 0.04, wr + 0.11, 14, 1, 0, Math.PI), trimM);
      arch.position.set(s * (d.w / 2 + 0.005), wr, z); arch.rotation.y = s * Math.PI / 2; bodyG.add(arch);
      const well = new THREE.Mesh(new THREE.CircleGeometry(wr + 0.04, 14, 0, Math.PI), new THREE.MeshBasicMaterial({ color: '#0b0b0c' }));
      well.position.set(s * (d.w / 2 - 0.004), wr, z); well.rotation.y = s * Math.PI / 2; bodyG.add(well);
    }
    const mirror = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.12, 0.09), bodyM); mirror.position.set(s * (d.w / 2 + 0.08), belt + 0.06, c1 - 0.25); bodyG.add(mirror);
    const handle = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.035, 0.16), chromeM);
    for (const z of [(t0 + t1) / 2 + 0.3, (t0 + t1) / 2 - 0.75]) { const h = handle.clone(); h.position.set(s * (d.w / 2 + 0.005), belt - 0.12, z); bodyG.add(h); }
  }
  const roofY = ctop + 0.06, roofZ = (t0 + t1) / 2;
  if (st.chrome) for (const s of [-1, 1]) { // kromlu bel çıtası (Şahin/retro)
    const tr = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.035, d.l - 0.5), chromeM); tr.position.set(s * (d.w / 2 + 0.004), belt - 0.06, 0); bodyG.add(tr);
  }
  if (d.style === 'suv' || d.style === 'wagon') for (const s of [-1, 1]) { // tavan rayları
    const rail = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.05, (t1 - t0) * 0.9), trimM); rail.position.set(s * ((d.w - 0.2) / 2 - 0.08), ctop + 0.03, roofZ); bodyG.add(rail);
  }
  const wheelG = new THREE.CylinderGeometry(wr, wr, 0.26, 18); wheelG.rotateZ(Math.PI / 2);
  const rimG = new THREE.CylinderGeometry(wr * 0.6, wr * 0.6, 0.28, 10); rimG.rotateZ(Math.PI / 2);
  const wheelM = new THREE.MeshStandardMaterial({ color: '#1a1a1a', roughness: 0.85 });
  const wheels: THREE.Object3D[] = [];
  const wx = d.w / 2 - 0.16;
  for (const [x, z] of [[-wx, wz], [wx, wz], [-wx, -wz], [wx, -wz]]) {
    const pivot = new THREE.Group(); pivot.position.set(x, wr, z);
    const spin = new THREE.Group(); spin.add(new THREE.Mesh(wheelG, wheelM), new THREE.Mesh(rimG, chromeM));
    pivot.add(spin); g.add(pivot); wheels.push(pivot);
  }
  g.userData.wheels = wheels;
  const lightM = new THREE.MeshBasicMaterial({ color: '#fffbe8' });
  const tailM = new THREE.MeshBasicMaterial({ color: '#8a1712' });
  g.userData.tail = tailM;
  for (const s of [-1, 1]) {
    const hl = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.15, 0.05), lightM); hl.position.set(s * (d.w / 2 - 0.3), belt - 0.2, L - 0.07); hl.rotation.x = -0.25; bodyG.add(hl);
    const tl = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.16, 0.05), tailM); tl.position.set(s * (d.w / 2 - 0.3), belt - 0.12, -L + 0.06); bodyG.add(tl);
  }
  if (taxi) {
    const st = textTexture('TAKSİ', 256, 64, '#141414', '#ffd21a', 46);
    const dark = new THREE.MeshStandardMaterial({ color: '#141414' });
    const face = new THREE.MeshBasicMaterial({ map: st, toneMapped: false });
    const sign = new THREE.Mesh(new THREE.BoxGeometry(1.0, 0.32, 0.3), [dark, dark, dark, dark, face, face]);
    sign.position.set(0, roofY + 0.14, roofZ); bodyG.add(sign);
    const ct = wrapTexture(wrap);
    if (ct) for (const sd of [-1, 1]) {
      const strip = new THREE.Mesh(new THREE.PlaneGeometry(d.l - 2.4, wrap === 'antep' ? 0.45 : 0.2),
        new THREE.MeshStandardMaterial({ map: ct, transparent: wrap === 'cift' }));
      strip.position.set(sd * (d.w / 2 + 0.006), belt - 0.22, 0); strip.rotation.y = sd * Math.PI / 2; bodyG.add(strip);
    }
  }
  g.traverse(o => { if ((o as THREE.Mesh).isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  return g;
}

// ---------------------------------------------------------------- gerçekçi modeller (glb)
// Sketchfab CC-BY modelleri, pipeline/cars.mjs ile logosuz ve sadeleştirilmiş. Ön = +z.
const glbCache = new Map<string, THREE.Object3D>();
let carEnv: THREE.Texture | null = null;

/** Oyun başında bir kez: modelleri yükle, boyaya yansıma için ortam dokusu hazırla. */
export async function loadCarModels(renderer: THREE.WebGLRenderer, ids: string[]) {
  const pm = new THREE.PMREMGenerator(renderer);
  carEnv = pm.fromScene(new RoomEnvironment(), 0.04).texture; pm.dispose();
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
  const paint = new THREE.MeshStandardMaterial({ color, metalness: 0.55, roughness: 0.28, envMap: carEnv, envMapIntensity: 1.1 });
  let tail: THREE.Material | null = null;
  const mats = new Map<THREE.Material, THREE.Material>();
  m.traverse(o => {
    const mesh = o as THREE.Mesh; if (!mesh.isMesh) return;
    mesh.castShadow = true; mesh.receiveShadow = false;
    const swap = (mt: THREE.Material) => {
      if (PAINT_RE.test(mt.name)) return paint;
      let n = mats.get(mt);
      if (!n) {
        n = mt.clone(); (n as THREE.MeshStandardMaterial).envMap = carEnv; (n as THREE.MeshStandardMaterial).envMapIntensity = 0.9;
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
  if (taxi) {
    const st = textTexture('TAKSİ', 256, 64, '#141414', '#ffd21a', 46);
    const dark = new THREE.MeshStandardMaterial({ color: '#141414' });
    const face = new THREE.MeshBasicMaterial({ map: st, toneMapped: false });
    const sign = new THREE.Mesh(new THREE.BoxGeometry(0.85, 0.26, 0.26), [dark, dark, dark, dark, face, face]);
    sign.position.set(0, topY + 0.11, -0.25); bodyG.add(sign);
  }
  return g;
}

/** Katalogdaki aracın modeli: glb yüklüyse gerçekçi model, yoksa kod içi gövde. */
export function buildCar(color: string, taxi: boolean, d: CarDims, wrap: string, glb?: string) {
  const src = glb ? glbCache.get(glb) : undefined;
  return src ? makeGlbCar(src, color, taxi, d) : makeCar(color, taxi, d, wrap);
}

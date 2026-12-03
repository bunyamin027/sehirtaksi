// Taksi modeli (önizlemeden). Ön = +z yönü.
import * as THREE from 'three';
import { textTexture } from '../world/textures';
import type { CarDims } from '../game/catalog';

const DEFAULT_DIMS: CarDims = { l: 4.5, w: 1.85, h: 0.75, cabL: 2.3, cabH: 0.62 };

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
  const by = 0.345 + d.h / 2, top = 0.345 + d.h;
  const body = new THREE.Mesh(new THREE.BoxGeometry(d.w, d.h, d.l), bodyM); body.position.y = by;
  // kabin: camlar + direkler (ön/arka cam eğik görünsün diye yamuk)
  const cabG = new THREE.BoxGeometry(d.w - 0.2, d.cabH, d.cabL);
  const cp = cabG.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < cp.count; i++) if (cp.getY(i) > 0) cp.setZ(i, cp.getZ(i) * 0.78 + (cp.getZ(i) > 0 ? -0.05 : 0.02));
  cabG.computeVertexNormals();
  const cab = new THREE.Mesh(cabG, glassM); cab.position.set(0, top + d.cabH / 2, -0.1);
  const pillarG = new THREE.BoxGeometry(d.w - 0.16, d.cabH * 0.98, 0.12);
  const pillar = new THREE.Mesh(pillarG, bodyM); pillar.position.set(0, top + d.cabH / 2, -0.1);
  const roof = new THREE.Mesh(new THREE.BoxGeometry(d.w - 0.24, 0.07, d.cabL * 0.78 - 0.05), bodyM); roof.position.set(0, top + d.cabH + 0.03, -0.12);
  // tamponlar, eşik, aynalar
  const bumpF = new THREE.Mesh(new THREE.BoxGeometry(d.w + 0.04, 0.22, 0.18), trimM); bumpF.position.set(0, 0.42, d.l / 2 + 0.03);
  const bumpR = bumpF.clone(); bumpR.position.z = -d.l / 2 - 0.03;
  const grille = new THREE.Mesh(new THREE.BoxGeometry(0.8, 0.14, 0.04), chromeM); grille.position.set(0, by + 0.08, d.l / 2 + 0.01);
  bodyG.add(body, cab, pillar, roof, bumpF, bumpR, grille);
  for (const s of [-1, 1]) {
    const sill = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.12, d.l - 1.9), trimM); sill.position.set(s * (d.w / 2 + 0.02), 0.42, 0); bodyG.add(sill);
    const mirror = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.13, 0.08), bodyM); mirror.position.set(s * (d.w / 2 + 0.12), top + 0.08, d.cabL / 2 - 0.25); bodyG.add(mirror);
    const handle = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.04, 0.18), chromeM);
    for (const z of [0.35, -0.75]) { const h = handle.clone(); h.position.set(s * (d.w / 2 + 0.01), by + 0.22, z); bodyG.add(h); }
  }
  const wheelG = new THREE.CylinderGeometry(0.36, 0.36, 0.3, 16); wheelG.rotateZ(Math.PI / 2);
  const rimG = new THREE.CylinderGeometry(0.2, 0.2, 0.32, 8); rimG.rotateZ(Math.PI / 2);
  const wheelM = new THREE.MeshStandardMaterial({ color: '#1a1a1a', roughness: 0.85 });
  const wheels: THREE.Object3D[] = [];
  const wx = d.w / 2 - 0.06, wz = d.l / 2 - 0.85;
  for (const [x, z] of [[-wx, wz], [wx, wz], [-wx, -wz], [wx, -wz]]) {
    const pivot = new THREE.Group(); pivot.position.set(x, 0.36, z);
    const spin = new THREE.Group(); spin.add(new THREE.Mesh(wheelG, wheelM), new THREE.Mesh(rimG, chromeM));
    pivot.add(spin); g.add(pivot); wheels.push(pivot);
  }
  g.userData.wheels = wheels;
  const lightM = new THREE.MeshBasicMaterial({ color: '#fffbe8' });
  const tailM = new THREE.MeshBasicMaterial({ color: '#8a1712' });
  g.userData.tail = tailM;
  for (const s of [-1, 1]) {
    const hl = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.15, 0.05), lightM); hl.position.set(s * 0.62, by + 0.1, d.l / 2 + 0.01); bodyG.add(hl);
    const tl = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.16, 0.05), tailM); tl.position.set(s * 0.62, by + 0.13, -d.l / 2 - 0.01); bodyG.add(tl);
  }
  if (taxi) {
    const st = textTexture('TAKSİ', 256, 64, '#141414', '#ffd21a', 46);
    const dark = new THREE.MeshStandardMaterial({ color: '#141414' });
    const face = new THREE.MeshBasicMaterial({ map: st, toneMapped: false });
    const sign = new THREE.Mesh(new THREE.BoxGeometry(1.0, 0.32, 0.3), [dark, dark, dark, dark, face, face]);
    sign.position.set(0, top + d.cabH + 0.22, -0.1); bodyG.add(sign);
    const ct = wrapTexture(wrap);
    if (ct) for (const sd of [-1, 1]) {
      const strip = new THREE.Mesh(new THREE.PlaneGeometry(d.l - 0.3, wrap === 'antep' ? 0.45 : 0.2),
        new THREE.MeshStandardMaterial({ map: ct, transparent: wrap === 'cift' }));
      strip.position.set(sd * (d.w / 2 + 0.01), by + 0.05, 0); strip.rotation.y = sd * Math.PI / 2; bodyG.add(strip);
    }
  }
  g.traverse(o => { if ((o as THREE.Mesh).isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  return g;
}

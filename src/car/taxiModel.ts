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
  const L = d.l / 2, y0 = 0.3, R = 0.08; // R: kenar yuvarlatma
  // Yan profil (z, y) → genişlik boyunca çekilir, kenarları pahlı: kutu yerine gerçek sedan silueti
  const extrude = (pts: [number, number][], width: number, bevel = R) => {
    const sh = new THREE.Shape(pts.map(([z, y]) => new THREE.Vector2(z, y)));
    const geo = new THREE.ExtrudeGeometry(sh, { depth: width - bevel * 2, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel * 0.9, bevelSegments: 3, curveSegments: 4 });
    geo.translate(0, 0, -(width - bevel * 2) / 2);
    geo.rotateY(-Math.PI / 2); // şekil x → dünya z (ön = +z)
    geo.computeVertexNormals();
    return geo;
  };
  const hoodZ = L - 1.05, belt = top;
  // alt gövde: arka tampon → bagaj → bel çizgisi → kaput (öne doğru alçalır) → burun
  const body = new THREE.Mesh(extrude([
    [-L + R, y0 + 0.1], [-L + R, belt - 0.16], [-L + 0.25, belt - 0.02], [-L + 0.9, belt],
    [hoodZ, belt], [L - 0.35, belt - 0.1], [L - R, belt - 0.26], [L - R, y0 + 0.14], [L - 0.25, y0],
    [-L + 0.3, y0],
  ], d.w), bodyM);
  // kabin: eğik ön cam (uzun), kısa düz tavan, eğik arka cam
  const c0 = -L + 0.95, c1 = Math.min(hoodZ + 0.05, c0 + d.cabL + 0.85);
  const t0 = c0 + 0.55, t1 = c1 - 0.85, ctop = belt + d.cabH;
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
  const bumpF = new THREE.Mesh(new THREE.BoxGeometry(d.w - 0.06, 0.2, 0.14), trimM); bumpF.position.set(0, y0 + 0.12, L - 0.04);
  const bumpR = bumpF.clone(); bumpR.position.z = -L + 0.04;
  const grille = new THREE.Mesh(new THREE.BoxGeometry(0.75, 0.13, 0.04), trimM); grille.position.set(0, belt - 0.2, L - 0.06);
  const plateF = new THREE.Mesh(new THREE.BoxGeometry(0.52, 0.12, 0.02), new THREE.MeshStandardMaterial({ color: '#f4f4f4' })); plateF.position.set(0, y0 + 0.12, L + 0.04);
  const plateR = plateF.clone(); plateR.position.z = -L - 0.04;
  bodyG.add(body, cab, bumpF, bumpR, grille, plateF, plateR);
  for (const s of [-1, 1]) {
    const sill = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.1, d.l - 2.3), trimM); sill.position.set(s * (d.w / 2 - 0.01), y0 + 0.08, 0); bodyG.add(sill);
    // çamurluk kemerleri (koyu yarım halka): tekerlek gövdeye gömülü görünür
    for (const z of [L - 0.85, -L + 0.85]) {
      const arch = new THREE.Mesh(new THREE.RingGeometry(0.4, 0.47, 14, 1, 0, Math.PI), trimM);
      arch.position.set(s * (d.w / 2 + 0.005), 0.36, z); arch.rotation.y = s * Math.PI / 2; bodyG.add(arch);
      const well = new THREE.Mesh(new THREE.CircleGeometry(0.4, 14, 0, Math.PI), new THREE.MeshBasicMaterial({ color: '#0b0b0c' }));
      well.position.set(s * (d.w / 2 - 0.004), 0.36, z); well.rotation.y = s * Math.PI / 2; bodyG.add(well);
    }
    const mirror = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.12, 0.09), bodyM); mirror.position.set(s * (d.w / 2 + 0.08), belt + 0.06, c1 - 0.25); bodyG.add(mirror);
    const handle = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.035, 0.16), chromeM);
    for (const z of [(t0 + t1) / 2 + 0.3, (t0 + t1) / 2 - 0.75]) { const h = handle.clone(); h.position.set(s * (d.w / 2 + 0.005), belt - 0.12, z); bodyG.add(h); }
  }
  const roofY = ctop + 0.06, roofZ = (t0 + t1) / 2;
  const wheelG = new THREE.CylinderGeometry(0.36, 0.36, 0.26, 18); wheelG.rotateZ(Math.PI / 2);
  const rimG = new THREE.CylinderGeometry(0.22, 0.22, 0.28, 10); rimG.rotateZ(Math.PI / 2);
  const wheelM = new THREE.MeshStandardMaterial({ color: '#1a1a1a', roughness: 0.85 });
  const wheels: THREE.Object3D[] = [];
  const wx = d.w / 2 - 0.16, wz = d.l / 2 - 0.85;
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

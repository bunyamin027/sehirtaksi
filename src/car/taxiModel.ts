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
  g.userData.dims = d;
  const bodyM = new THREE.MeshStandardMaterial({ color, roughness: 0.35, metalness: 0.25 });
  const glassM = new THREE.MeshStandardMaterial({ color: '#1d2630', roughness: 0.1, metalness: 0.6 });
  const by = 0.345 + d.h / 2, top = 0.345 + d.h;
  const body = new THREE.Mesh(new THREE.BoxGeometry(d.w, d.h, d.l), bodyM); body.position.y = by;
  const cab = new THREE.Mesh(new THREE.BoxGeometry(d.w - 0.2, d.cabH, d.cabL), glassM); cab.position.set(0, top + d.cabH / 2, -0.1);
  const roof = new THREE.Mesh(new THREE.BoxGeometry(d.w - 0.25, 0.08, d.cabL - 0.3), bodyM); roof.position.set(0, top + d.cabH + 0.04, -0.1);
  g.add(body, cab, roof);
  const wheelG = new THREE.CylinderGeometry(0.36, 0.36, 0.3, 14); wheelG.rotateZ(Math.PI / 2);
  const wheelM = new THREE.MeshStandardMaterial({ color: '#1a1a1a', roughness: 0.8 });
  const wheels: THREE.Object3D[] = [];
  const wx = d.w / 2 - 0.06, wz = d.l / 2 - 0.85;
  for (const [x, z] of [[-wx, wz], [wx, wz], [-wx, -wz], [wx, -wz]]) {
    const pivot = new THREE.Group(); pivot.position.set(x, 0.36, z);
    pivot.add(new THREE.Mesh(wheelG, wheelM)); g.add(pivot); wheels.push(pivot);
  }
  g.userData.wheels = wheels;
  const lightM = new THREE.MeshBasicMaterial({ color: '#fffbe8' });
  const tailM = new THREE.MeshBasicMaterial({ color: '#c0221c' });
  for (const s of [-1, 1]) {
    const hl = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.16, 0.05), lightM); hl.position.set(s * 0.6, by + 0.1, d.l / 2 + 0.01); g.add(hl);
    const tl = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.16, 0.05), tailM); tl.position.set(s * 0.6, by + 0.13, -d.l / 2 - 0.01); g.add(tl);
  }
  if (taxi) {
    const st = textTexture('TAKSİ', 256, 64, '#141414', '#ffd21a', 46);
    const dark = new THREE.MeshStandardMaterial({ color: '#141414' });
    const face = new THREE.MeshBasicMaterial({ map: st, toneMapped: false });
    const sign = new THREE.Mesh(new THREE.BoxGeometry(1.0, 0.32, 0.3), [dark, dark, dark, dark, face, face]);
    sign.position.set(0, top + d.cabH + 0.24, -0.1); g.add(sign);
    const ct = wrapTexture(wrap);
    if (ct) for (const sd of [-1, 1]) {
      const strip = new THREE.Mesh(new THREE.PlaneGeometry(d.l - 0.3, wrap === 'antep' ? 0.45 : 0.2),
        new THREE.MeshStandardMaterial({ map: ct, transparent: wrap === 'cift' }));
      strip.position.set(sd * (d.w / 2 + 0.01), by + 0.05, 0); strip.rotation.y = sd * Math.PI / 2; g.add(strip);
    }
  }
  g.traverse(o => { if ((o as THREE.Mesh).isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  return g;
}

// Taksi modeli (önizlemeden). Ön = +z yönü.
import * as THREE from 'three';
import { textTexture } from '../world/textures';

export function makeCar(color: string, taxi = false): THREE.Group {
  const g = new THREE.Group();
  const bodyM = new THREE.MeshStandardMaterial({ color, roughness: 0.35, metalness: 0.25 });
  const glassM = new THREE.MeshStandardMaterial({ color: '#1d2630', roughness: 0.1, metalness: 0.6 });
  const body = new THREE.Mesh(new THREE.BoxGeometry(1.85, 0.75, 4.5), bodyM); body.position.y = 0.72;
  const cab = new THREE.Mesh(new THREE.BoxGeometry(1.65, 0.62, 2.3), glassM); cab.position.set(0, 1.38, -0.1);
  const roof = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.08, 2.0), bodyM); roof.position.set(0, 1.72, -0.1);
  g.add(body, cab, roof);
  const wheelG = new THREE.CylinderGeometry(0.36, 0.36, 0.3, 14); wheelG.rotateZ(Math.PI / 2);
  const wheelM = new THREE.MeshStandardMaterial({ color: '#1a1a1a', roughness: 0.8 });
  const wheels: THREE.Object3D[] = [];
  for (const [x, z] of [[-0.86, 1.4], [0.86, 1.4], [-0.86, -1.45], [0.86, -1.45]]) {
    const pivot = new THREE.Group(); pivot.position.set(x, 0.36, z);
    pivot.add(new THREE.Mesh(wheelG, wheelM)); g.add(pivot); wheels.push(pivot);
  }
  g.userData.wheels = wheels;
  const lightM = new THREE.MeshBasicMaterial({ color: '#fffbe8' });
  const tailM = new THREE.MeshBasicMaterial({ color: '#c0221c' });
  for (const s of [-1, 1]) {
    const hl = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.16, 0.05), lightM); hl.position.set(s * 0.6, 0.85, 2.26); g.add(hl);
    const tl = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.16, 0.05), tailM); tl.position.set(s * 0.6, 0.88, -2.26); g.add(tl);
  }
  if (taxi) {
    const st = textTexture('TAKSİ', 256, 64, '#141414', '#ffd21a', 46);
    const dark = new THREE.MeshStandardMaterial({ color: '#141414' });
    const face = new THREE.MeshBasicMaterial({ map: st, toneMapped: false });
    const sign = new THREE.Mesh(new THREE.BoxGeometry(1.0, 0.32, 0.3), [dark, dark, dark, dark, face, face]);
    sign.position.set(0, 1.92, -0.1); g.add(sign);
    const c = document.createElement('canvas'); c.width = 256; c.height = 16; const gg = c.getContext('2d')!;
    for (let k = 0; k < 32; k++) for (let r = 0; r < 2; r++) { gg.fillStyle = (k + r) % 2 ? '#111' : '#f7c600'; gg.fillRect(k * 8, r * 8, 8, 8); }
    const ct = new THREE.CanvasTexture(c); ct.colorSpace = THREE.SRGBColorSpace;
    for (const s of [-1, 1]) {
      const strip = new THREE.Mesh(new THREE.PlaneGeometry(4.2, 0.2), new THREE.MeshStandardMaterial({ map: ct }));
      strip.position.set(s * 0.93, 0.78, 0); strip.rotation.y = s * Math.PI / 2; g.add(strip);
    }
  }
  g.traverse(o => { if ((o as THREE.Mesh).isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  return g;
}

// Araç boyası ve camı için ortam yansıması: gökyüzü + ufukta şehir silüeti + asfalt (küçük, elde çizilmiş panorama).
import * as THREE from 'three';
import { rng } from './format';

export type EnvKind = 'day' | 'dusk' | 'night';
const LOOK: Record<EnvKind, { zen: string; hor: string; town: string[]; road: string; near: string; win: string }> = {
  day: { zen: '#7ea3c9', hor: '#f3f4f2', town: ['#b9ad98', '#a79c8a', '#c8bda8', '#8f8a80'], road: '#4b4c4f', near: '#77736a', win: '#6d6a63' },
  dusk: { zen: '#4d5f93', hor: '#ffc18a', town: ['#7a6558', '#69584f', '#8a7060', '#584c49'], road: '#3a3638', near: '#5d5049', win: '#ffd08a' },
  night: { zen: '#070c1a', hor: '#1d2742', town: ['#141826', '#10131e', '#1a2032', '#0d101a'], road: '#0c0d11', near: '#15171d', win: '#ffcf80' },
};
/** Bina camlarının yansıttığı gök/şehir renkleri (cephe gölgelendiricisi okur). */
export const SKY_UNIFORMS = { uSkyZen: { value: new THREE.Color() }, uSkyHor: { value: new THREE.Color() }, uSkyTown: { value: new THREE.Color() } };
const cache = new Map<EnvKind, THREE.Texture>();
const users = new Set<THREE.MeshStandardMaterial>();
let current: THREE.Texture | null = null, kind: EnvKind | null = null, pm: THREE.PMREMGenerator | null = null;

function build(k: EnvKind): THREE.Texture {
  const c = document.createElement('canvas'); c.width = 512; c.height = 256; const g = c.getContext('2d')!, q = LOOK[k], r = rng(27);
  const sky = g.createLinearGradient(0, 0, 0, 128); sky.addColorStop(0, q.zen); sky.addColorStop(0.55, q.zen); sky.addColorStop(1, q.hor);
  g.fillStyle = sky; g.fillRect(0, 0, 512, 128);
  const road = g.createLinearGradient(0, 128, 0, 256); road.addColorStop(0, q.near); road.addColorStop(0.35, q.road); road.addColorStop(1, q.road);
  g.fillStyle = road; g.fillRect(0, 128, 512, 128);
  for (let x = 0; x < 512;) {
    const w = 14 + r() * 26, h = 8 + r() * 24;
    if (r() < 0.8) {
      g.fillStyle = q.town[Math.floor(r() * 4)]; g.fillRect(x, 130 - h, w, h);
      g.fillStyle = q.win; for (let yy = 130 - h + 4; yy < 126; yy += 6) for (let xx = x + 3; xx < x + w - 3; xx += 6) if (k !== 'night' || r() < 0.4) g.fillRect(xx, yy, 2.5, 3);
    }
    x += w + r() * 10;
  }
  const t = new THREE.CanvasTexture(c); t.mapping = THREE.EquirectangularReflectionMapping; t.colorSpace = THREE.SRGBColorSpace;
  const out = pm!.fromEquirectangular(t).texture; t.dispose();
  return out;
}

export function initEnv(renderer: THREE.WebGLRenderer) { pm = new THREE.PMREMGenerator(renderer); setEnv('day'); }

/** Günün saatine göre yansımayı değiştir (yalnız değişince iş yapar). */
export function setEnv(k: EnvKind) {
  if (k === kind || !pm) return;
  kind = k;
  SKY_UNIFORMS.uSkyZen.value.set(LOOK[k].zen); SKY_UNIFORMS.uSkyHor.value.set(LOOK[k].hor); SKY_UNIFORMS.uSkyTown.value.set(LOOK[k].town[1]).multiplyScalar(0.6);
  if (!cache.has(k)) cache.set(k, build(k));
  current = cache.get(k)!;
  for (const m of users) m.envMap = current;
}

/** Malzemeye yansıma bağla. Yalnız araçlar kullanır: yol/bina için telefonda pahalı. */
export function useEnv<T extends THREE.MeshStandardMaterial>(m: T, intensity = 1): T {
  m.envMap = current; m.envMapIntensity = intensity; users.add(m);
  m.addEventListener('dispose', () => users.delete(m));
  return m;
}

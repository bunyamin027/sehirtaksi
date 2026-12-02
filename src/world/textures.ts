import * as THREE from 'three';

/** Cephe dokusu: tek pencere + kat silmesi (önizlemeden). 4,2 m × 3,1 m'de bir tekrarlar. */
export function windowTexture(): THREE.Texture {
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const g = c.getContext('2d')!;
  g.fillStyle = '#ffffff'; g.fillRect(0, 0, 128, 128);
  g.fillStyle = '#e9e9e9'; g.fillRect(0, 118, 128, 10);
  const gr = g.createLinearGradient(0, 24, 0, 96);
  gr.addColorStop(0, '#5f7385'); gr.addColorStop(1, '#3b4855');
  g.fillStyle = gr; g.fillRect(32, 24, 64, 70);
  g.fillStyle = '#d7d7d7'; g.fillRect(62, 24, 4, 70); g.fillRect(28, 94, 72, 6);
  g.fillStyle = 'rgba(255,255,255,.18)'; g.fillRect(34, 26, 26, 30);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  t.generateMipmaps = true;
  return t;
}

export function textTexture(text: string, w: number, h: number, bg: string, fg: string, size: number): THREE.Texture {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const g = c.getContext('2d')!;
  g.fillStyle = bg; g.fillRect(0, 0, w, h);
  g.fillStyle = fg; g.font = `800 ${size}px system-ui, sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText(text, w / 2, h / 2 + 2);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  return t;
}

/** Gece pencere ışıkları: 4×4 pencerelik rastgele yanan/sönük desen (emissiveMap, tekrar 1/4). */
export function litWindowTexture(): THREE.Texture {
  const c = document.createElement('canvas'); c.width = c.height = 512;
  const g = c.getContext('2d')!;
  g.fillStyle = '#000'; g.fillRect(0, 0, 512, 512);
  let seed = 12345;
  const r = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
  for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) {
    if (r() < 0.45) continue;
    const warm = r();
    g.fillStyle = warm < 0.7 ? `rgb(255,${200 + Math.floor(r() * 40)},${120 + Math.floor(r() * 50)})` : 'rgb(200,225,255)';
    g.fillRect(i * 128 + 32, j * 128 + 24, 64, 70);
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(0.25, 0.25); t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

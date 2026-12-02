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

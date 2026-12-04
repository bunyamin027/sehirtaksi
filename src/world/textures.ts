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

/**
 * Cephe atlası: 4×4 hücre, her hücre bir pencere aralığı × bir kat (4,2 m × 3,1 m).
 * 0 balkonlu apartman · 1 panjurlu apartman · 2 cam ofis · 3 Antep taşı (kemerli)
 * 4 dükkân (zemin kat) · 5 sanayi sacı · 6 müstakil ev · 7 düz taş (cami/kamu)
 * 8 gecekondu · 9 site apartmanı · 10 hastane · 11 AVM · 12 okul · 13 cumbalı apartman · 14 Fransız balkonlu · 15 briket gecekondu
 * Doku açık tonlu: binanın rengi köşe rengiyle gelir. lit: gece yanan pencere maskesi.
 */
export function facadeAtlas(): { map: THREE.Texture; lit: THREE.Texture } {
  const S = 256, mk = () => { const c = document.createElement('canvas'); c.width = S * 4; c.height = S * 4; return c; };
  const cm = mk(), cl = mk(), g = cm.getContext('2d')!, l = cl.getContext('2d')!;
  l.fillStyle = '#000'; l.fillRect(0, 0, S * 4, S * 4);
  const cell = (i: number) => [(i % 4) * S, (3 - Math.floor(i / 4)) * S] as const; // satır 0 tuvalin altında (flipY)
  const glass = (x: number, y: number, w: number, h: number, a = '#5f7385', b = '#33404c') => {
    const gr = g.createLinearGradient(0, y, 0, y + h); gr.addColorStop(0, a); gr.addColorStop(1, b);
    g.fillStyle = gr; g.fillRect(x, y, w, h);
    g.fillStyle = 'rgba(255,255,255,.16)'; g.fillRect(x + 3, y + 3, w * 0.4, h * 0.45);
  };
  const lit = (x: number, y: number, w: number, h: number) => { l.fillStyle = '#fff'; l.fillRect(x, y, w, h); };
  const noise = (x: number, y: number, n: number, a: number) => {
    for (let k = 0; k < n; k++) { g.fillStyle = `rgba(0,0,0,${Math.random() * a})`; g.fillRect(x + Math.random() * S, y + Math.random() * S, 2 + Math.random() * 6, 2 + Math.random() * 4); }
  };
  let x: number, y: number;

  // 0 balkonlu apartman
  [x, y] = cell(0); g.fillStyle = '#fff'; g.fillRect(x, y, S, S);
  glass(x + 70, y + 40, 116, 140); lit(x + 70, y + 40, 116, 140);
  g.fillStyle = '#f2f2f2'; g.fillRect(x + 40, y + 180, 176, 14);            // balkon döşemesi
  g.fillStyle = '#7d8288'; for (let k = 0; k < 12; k++) g.fillRect(x + 44 + k * 15, y + 140, 3, 42);
  g.fillRect(x + 40, y + 138, 176, 5);
  g.fillStyle = '#e4e4e4'; g.fillRect(x, y + 236, S, 20);                    // kat silmesi

  // 1 panjurlu apartman
  [x, y] = cell(1); g.fillStyle = '#fff'; g.fillRect(x, y, S, S);
  glass(x + 84, y + 50, 88, 120); lit(x + 84, y + 50, 88, 120);
  g.fillStyle = '#d8d8d8'; g.fillRect(x + 84, y + 50, 88, 26);              // yarı inik panjur
  g.fillStyle = '#c4c4c4'; for (let k = 0; k < 5; k++) g.fillRect(x + 84, y + 52 + k * 5, 88, 1.5);
  g.fillStyle = '#ececec'; g.fillRect(x + 74, y + 170, 108, 10); g.fillRect(x + 76, y + 44, 104, 8);
  g.fillStyle = '#9aa0a6'; g.fillRect(x + 186, y + 120, 34, 26);            // klima
  g.fillStyle = '#e6e6e6'; g.fillRect(x, y + 240, S, 16);

  // 2 cam ofis
  [x, y] = cell(2); glass(x, y, S, S, '#7f9db2', '#3f5869'); lit(x + 8, y + 8, S - 16, S - 40);
  g.fillStyle = '#c9cfd4'; g.fillRect(x, y, 8, S); g.fillRect(x + S / 2 - 3, y, 6, S); g.fillRect(x, y + S - 32, S, 32);

  // 3 Antep taşı: kesme taş sıraları, kemerli pencere
  [x, y] = cell(3); g.fillStyle = '#fbf6ea'; g.fillRect(x, y, S, S);
  g.strokeStyle = 'rgba(120,100,70,.35)'; g.lineWidth = 2;
  for (let r = 0; r < 8; r++) { g.beginPath(); g.moveTo(x, y + r * 32); g.lineTo(x + S, y + r * 32); g.stroke();
    for (let k = 0; k < 5; k++) { const bx = x + ((k * 64 + (r % 2) * 32) % S); g.beginPath(); g.moveTo(bx, y + r * 32); g.lineTo(bx, y + r * 32 + 32); g.stroke(); } }
  noise(x, y, 220, 0.08);
  g.fillStyle = '#efe4cc'; g.beginPath(); g.moveTo(x + 76, y + 200); g.lineTo(x + 76, y + 100); g.arc(x + 128, y + 100, 52, Math.PI, 0); g.lineTo(x + 180, y + 200); g.fill();
  g.fillStyle = '#3c3a36'; g.beginPath(); g.moveTo(x + 88, y + 196); g.lineTo(x + 88, y + 104); g.arc(x + 128, y + 104, 40, Math.PI, 0); g.lineTo(x + 168, y + 196); g.fill();
  l.fillStyle = '#fff'; l.beginPath(); l.moveTo(x + 88, y + 196); l.lineTo(x + 88, y + 104); l.arc(x + 128, y + 104, 40, Math.PI, 0); l.lineTo(x + 168, y + 196); l.fill();
  g.fillStyle = '#6b4a2f'; g.fillRect(x + 126, y + 64, 4, 132); g.fillRect(x + 88, y + 140, 80, 4); // ahşap kayıt

  // 4 dükkân: tabela bandı, tente, vitrin
  [x, y] = cell(4); g.fillStyle = '#fff'; g.fillRect(x, y, S, S);
  g.fillStyle = '#cfcfcf'; g.fillRect(x, y, S, 46);                         // tabela (köşe rengiyle boyanır)
  g.fillStyle = 'rgba(0,0,0,.55)'; for (let k = 0; k < 6; k++) g.fillRect(x + 40 + k * 30, y + 16, 18, 14);
  for (let k = 0; k < 8; k++) { g.fillStyle = k % 2 ? '#c0392b' : '#f4efe6'; g.fillRect(x + k * 32, y + 46, 32, 26); }
  glass(x + 12, y + 76, 232, 170, '#8fa6b4', '#46576a'); lit(x + 12, y + 76, 232, 170);
  g.fillStyle = '#5d5d5d'; g.fillRect(x + 128, y + 76, 4, 170); g.fillRect(x, y + 246, S, 10);

  // 5 sanayi sacı
  [x, y] = cell(5); g.fillStyle = '#f0f0f0'; g.fillRect(x, y, S, S);
  for (let k = 0; k < 32; k++) { g.fillStyle = k % 2 ? 'rgba(0,0,0,.10)' : 'rgba(255,255,255,.5)'; g.fillRect(x + k * 8, y, 4, S); }
  glass(x + 30, y + 30, 196, 34, '#93a3ad', '#5e6b74'); lit(x + 30, y + 30, 196, 34);

  // 6 müstakil ev: sıva, çerçeveli küçük pencere
  [x, y] = cell(6); g.fillStyle = '#fff'; g.fillRect(x, y, S, S); noise(x, y, 120, 0.05);
  g.fillStyle = '#8a5a3a'; g.fillRect(x + 82, y + 66, 92, 116);
  glass(x + 90, y + 74, 76, 100, '#6d7f8c', '#3d4852'); lit(x + 90, y + 74, 76, 100);
  g.fillStyle = '#8a5a3a'; g.fillRect(x + 126, y + 74, 4, 100); g.fillRect(x + 90, y + 118, 76, 4);
  g.fillStyle = '#e8e0d4'; g.fillRect(x + 76, y + 182, 104, 10);

  // 7 düz taş (cami/kamu): iri bloklar, dar kemerli pencere
  [x, y] = cell(7); g.fillStyle = '#fbf8f0'; g.fillRect(x, y, S, S);
  g.strokeStyle = 'rgba(110,100,80,.28)'; g.lineWidth = 2;
  for (let r = 0; r < 4; r++) { g.beginPath(); g.moveTo(x, y + r * 64); g.lineTo(x + S, y + r * 64); g.stroke();
    for (let k = 0; k < 3; k++) { const bx = x + ((k * 96 + (r % 2) * 48) % S); g.beginPath(); g.moveTo(bx, y + r * 64); g.lineTo(bx, y + r * 64 + 64); g.stroke(); } }
  noise(x, y, 120, 0.06);
  g.fillStyle = '#34414c'; g.beginPath(); g.moveTo(x + 106, y + 200); g.lineTo(x + 106, y + 100); g.arc(x + 128, y + 100, 22, Math.PI, 0); g.lineTo(x + 150, y + 200); g.fill();
  l.fillStyle = '#fff'; l.fillRect(x + 106, y + 90, 44, 110);

  const grill = (x: number, y: number, w: number, h: number) => {
    g.fillStyle = '#3a3a3a'; for (let k = 1; k < 5; k++) g.fillRect(x + (w * k) / 5 - 1, y, 2.5, h);
    g.fillRect(x, y + h / 2 - 1, w, 2.5);
  };

  // 8 gecekondu: sıvası dökük, demir parmaklıklı küçük pencere
  [x, y] = cell(8); g.fillStyle = '#fff'; g.fillRect(x, y, S, S); noise(x, y, 260, 0.09);
  for (let k = 0; k < 6; k++) { g.fillStyle = 'rgba(150,140,125,.35)'; g.fillRect(x + Math.random() * 200, y + 120 + Math.random() * 120, 30 + Math.random() * 40, 14 + Math.random() * 20); }
  g.fillStyle = '#dcd6cc'; g.fillRect(x + 86, y + 76, 92, 92);
  glass(x + 94, y + 84, 76, 76, '#5d6c76', '#2f3a42'); lit(x + 94, y + 84, 76, 76); grill(x + 94, y + 84, 76, 76);
  g.fillStyle = '#a09888'; g.fillRect(x, y + 246, S, 10);

  // 9 site apartmanı: renkli panel bantları, geniş pencere, cam balkon
  [x, y] = cell(9); g.fillStyle = '#fff'; g.fillRect(x, y, S, S);
  g.fillStyle = '#c9cdd2'; g.fillRect(x, y + 214, S, 42);
  glass(x + 18, y + 40, 140, 150, '#6f8798', '#3a4a56'); lit(x + 18, y + 40, 140, 150);
  g.fillStyle = 'rgba(190,215,230,.55)'; g.fillRect(x + 10, y + 150, 160, 56); g.fillStyle = '#8c949b'; g.fillRect(x + 10, y + 148, 160, 4);
  g.fillStyle = '#d0d0d0'; g.fillRect(x + 184, y + 0, 72, 214);   // renk paneli (köşe rengiyle tonlanır)
  glass(x + 196, y + 60, 46, 90); lit(x + 196, y + 60, 46, 90);

  // 10 hastane: beyaz, yatay mavi pencere bandı
  [x, y] = cell(10); g.fillStyle = '#fff'; g.fillRect(x, y, S, S);
  glass(x, y + 70, S, 100, '#7aa7cf', '#3c6890'); lit(x, y + 70, S, 100);
  g.fillStyle = '#e8eef3'; for (let k = 0; k < 4; k++) g.fillRect(x + k * 64, y + 70, 5, 100);
  g.fillStyle = '#d7dde2'; g.fillRect(x, y + 236, S, 20);

  // 11 AVM: büyük kompozit paneller, ince ışık bandı
  [x, y] = cell(11); g.fillStyle = '#f3f3f3'; g.fillRect(x, y, S, S);
  g.strokeStyle = 'rgba(0,0,0,.18)'; g.lineWidth = 2;
  for (let k = 0; k <= 4; k++) { g.beginPath(); g.moveTo(x + k * 64, y); g.lineTo(x + k * 64, y + S); g.stroke(); }
  for (let k = 0; k <= 2; k++) { g.beginPath(); g.moveTo(x, y + k * 128); g.lineTo(x + S, y + k * 128); g.stroke(); }
  g.fillStyle = '#2b3138'; g.fillRect(x, y + 120, S, 16); l.fillStyle = '#fff'; l.fillRect(x, y + 122, S, 12);

  // 12 okul: büyük pencere ızgarası, kat bandı
  [x, y] = cell(12); g.fillStyle = '#fff'; g.fillRect(x, y, S, S);
  for (const ox of [20, 136]) { glass(x + ox, y + 50, 100, 130, '#6a8394', '#38495a'); lit(x + ox, y + 50, 100, 130);
    g.fillStyle = '#eeeeee'; g.fillRect(x + ox + 48, y + 50, 4, 130); g.fillRect(x + ox, y + 110, 100, 4); }
  g.fillStyle = '#d4d4d4'; g.fillRect(x, y + 214, S, 42);

  // 13 cumbalı apartman: çıkıntılı pencere, ahşap çerçeve
  [x, y] = cell(13); g.fillStyle = '#fff'; g.fillRect(x, y, S, S);
  g.fillStyle = '#e3e3e3'; g.fillRect(x + 50, y + 30, 156, 176);
  g.fillStyle = 'rgba(0,0,0,.15)'; g.fillRect(x + 200, y + 34, 8, 172);
  for (const ox of [60, 106, 152]) { glass(x + ox, y + 46, 40, 130); lit(x + ox, y + 46, 40, 130); }
  g.fillStyle = '#7a5235'; g.fillRect(x + 56, y + 40, 144, 6); g.fillRect(x + 56, y + 176, 144, 6);
  g.fillStyle = '#e6e6e6'; g.fillRect(x, y + 240, S, 16);

  // 14 Fransız balkonlu apartman + klima
  [x, y] = cell(14); g.fillStyle = '#fff'; g.fillRect(x, y, S, S);
  glass(x + 40, y + 36, 70, 170); lit(x + 40, y + 36, 70, 170);
  glass(x + 146, y + 36, 70, 170); lit(x + 146, y + 36, 70, 170);
  g.fillStyle = '#545a60'; for (const ox of [36, 142]) { g.fillRect(x + ox, y + 150, 78, 4); for (let k = 0; k < 7; k++) g.fillRect(x + ox + k * 12.5, y + 150, 2, 56); }
  g.fillStyle = '#a3a9ae'; g.fillRect(x + 118, y + 172, 22, 18);
  g.fillStyle = '#e4e4e4'; g.fillRect(x, y + 238, S, 18);

  // 15 briket gecekondu: sıvasız briket, küçük pencere
  [x, y] = cell(15); g.fillStyle = '#e6e2da'; g.fillRect(x, y, S, S);
  g.strokeStyle = 'rgba(90,85,75,.35)'; g.lineWidth = 2;
  for (let r = 0; r < 13; r++) { g.beginPath(); g.moveTo(x, y + r * 20); g.lineTo(x + S, y + r * 20); g.stroke();
    for (let k = 0; k < 7; k++) { const bx = x + ((k * 40 + (r % 2) * 20) % S); g.beginPath(); g.moveTo(bx, y + r * 20); g.lineTo(bx, y + r * 20 + 20); g.stroke(); } }
  noise(x, y, 180, 0.1);
  glass(x + 150, y + 80, 60, 60, '#56646e', '#2c363e'); lit(x + 150, y + 80, 60, 60); grill(x + 150, y + 80, 60, 60);
  g.fillStyle = '#6c4f3a'; g.fillRect(x + 40, y + 110, 70, 146);   // kapı

  const tex = (c: HTMLCanvasElement, srgb: boolean) => {
    const t = new THREE.CanvasTexture(c); t.anisotropy = 4; t.generateMipmaps = true;
    if (srgb) t.colorSpace = THREE.SRGBColorSpace; return t;
  };
  return { map: tex(cm, true), lit: tex(cl, false) };
}

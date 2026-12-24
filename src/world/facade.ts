// Bina cepheleri: elde çizilmiş atlas + pencereyi duvara gömen, camı göğü yansıtan gölgelendirici + dükkân tabelaları.
import * as THREE from 'three';
import { rng } from './format';
import { SKY_UNIFORMS } from './env';

/**
 * 4×5 hücre; her hücre bir pencere aralığı × bir kat (4,2 m × 3,1 m).
 * 0 balkonlu · 1 panjurlu · 2 cam ofis · 3 Antep taşı · 4 dükkân · 5 sanayi sacı · 6 müstakil · 7 kesme taş (cami/kamu)
 * 8 gecekondu · 9 site · 10 hastane · 11 AVM · 12 okul · 13 cumbalı · 14 Fransız balkon · 15 briket
 * 16 demir korkuluk · 17 kapalı kepenk · 18 düz sıva · 19 cam korkuluk
 * mask: kırmızı gece yanar, yeşil duvara gömülü boşluk, mavi yansıtan cam.
 */
function atlas() {
  const S = 256, F = 1.5, R = rng(77);
  const mk = () => { const c = document.createElement('canvas'); c.width = S * 4 * F; c.height = S * 5 * F; const g = c.getContext('2d')!; g.scale(F, F); return [c, g] as const; };
  const [cm, g] = mk(), [ck, k] = mk();
  k.fillStyle = '#000'; k.fillRect(0, 0, S * 4, S * 5);
  const cell = (i: number, wall: string, paint: () => void) => {
    const x = (i % 4) * S, y = (4 - Math.floor(i / 4)) * S;
    for (const c of [g, k]) { c.save(); c.beginPath(); c.rect(x, y, S, S); c.clip(); c.translate(x, y); }
    g.fillStyle = wall; g.fillRect(0, 0, S, S); paint(); g.restore(); k.restore();
  };
  const box = (c: string, x: number, y: number, w: number, h: number) => { g.fillStyle = c; g.fillRect(x, y, w, h); };
  const stain = (n: number, a: number) => { for (let i = 0; i < n; i++) { const w = 10 + R() * 60, h = 8 + R() * 50, x = R() * S - 20, y = R() * S - 20; const q = g.createRadialGradient(x, y, 0, x, y, w); q.addColorStop(0, `rgba(70,60,50,${a * R()})`); q.addColorStop(1, 'rgba(70,60,50,0)'); g.fillStyle = q; g.fillRect(x - w, y - h, w * 2, h * 2); } };
  const speck = (n: number, a: number) => { for (let i = 0; i < n; i++) box(R() < 0.6 ? `rgba(40,30,20,${R() * a})` : `rgba(255,255,255,${R() * a})`, R() * S, R() * S, 1 + R() * 3, 1 + R() * 3); };
  /** Yumuşak gölge: aşağı doğru sönen. */
  const under = (x: number, y: number, w: number, h: number, a = 0.35) => { const q = g.createLinearGradient(0, y, 0, y + h); q.addColorStop(0, `rgba(25,20,18,${a})`); q.addColorStop(1, 'rgba(25,20,18,0)'); g.fillStyle = q; g.fillRect(x, y, w, h); };
  const shape = (c: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, arch: boolean) => { c.beginPath(); if (arch) { c.moveTo(x, y + h); c.lineTo(x, y + w / 2); c.arc(x + w / 2, y + w / 2, w / 2, Math.PI, 0); c.lineTo(x + w, y + h); c.closePath(); } else c.rect(x, y, w, h); };
  /** Pencere/kapı: doğrama, kanatlar, içeride karanlık oda. mull: dikey kayıt sayısı, trans: yatay kayıt oranları. */
  const win = (x: number, y: number, w: number, h: number, o: { arch?: boolean; mull?: number; trans?: number[]; frame?: string; fw?: number; sill?: string; head?: string; flat?: boolean; deep?: string } = {}) => {
    const fw = o.fw ?? 5, fr = o.frame ?? '#f1efe9';
    if (o.head) { shape(g, x - 9, y - 9, w + 18, h + 9, !!o.arch); g.fillStyle = o.head; g.fill(); }
    if (!o.flat) { shape(k, x, y, w, h, !!o.arch); k.fillStyle = '#0f0'; k.fill(); }
    shape(g, x, y, w, h, !!o.arch); g.fillStyle = fr; g.fill();
    g.save(); k.save(); shape(g, x + fw, y + fw, w - fw * 2, h - fw * 2, !!o.arch); g.clip(); shape(k, x + fw, y + fw, w - fw * 2, h - fw * 2, !!o.arch); k.clip();
    const q = g.createLinearGradient(0, y, 0, y + h); q.addColorStop(0, '#171c21'); q.addColorStop(0.35, o.deep ?? '#2a323a'); q.addColorStop(1, '#3b444c'); g.fillStyle = q; g.fillRect(x, y, w, h);
    k.fillStyle = o.flat ? '#f0f' : '#fff'; k.fillRect(x, y, w, h);
    const bar = (bx: number, by: number, bw: number, bh: number) => { box(fr, bx, by, bw, bh); box('rgba(0,0,0,.28)', bx + bw, by, 1.5, bh); k.fillStyle = o.flat ? '#000' : '#0f0'; k.fillRect(bx, by, bw, bh); };
    for (let i = 1; i <= (o.mull ?? 1); i++) bar(x + w * i / ((o.mull ?? 1) + 1) - fw * 0.55, y, fw * 1.1, h);
    for (const t of o.trans ?? []) bar(x, y + h * t - fw / 2, w, fw);
    g.restore(); k.restore();
    if (o.sill) { box(o.sill, x - 9, y + h, w + 18, 8); box('rgba(255,255,255,.4)', x - 9, y + h, w + 18, 1.5); under(x - 9, y + h + 8, w + 18, 22, 0.3); }
  };
  const slab = (c = '#dedbd4') => { box(c, 0, 0, S, 9); under(0, 9, S, 20, 0.28); }; // kat silmesi ve altındaki gölge
  const stones = (h: number, w: number, a: number) => {
    for (let r = 0; r * h < S; r++) for (let i = -1; i * w < S; i++) {
      const x = i * w + (r % 2) * w / 2; box(`rgba(${R() < 0.5 ? '120,88,48' : '255,248,226'},${R() * a})`, x, r * h, w, h);
      box('rgba(84,64,40,.42)', x, r * h, w, 1.6); box('rgba(84,64,40,.34)', x, r * h, 1.6, h); box('rgba(255,255,255,.3)', x + 1.6, r * h + 1.6, w - 2, 1.3);
    }
  };
  const bars = (x: number, y: number, w: number, h: number, n: number, c: string) => { for (let i = 0; i <= n; i++) box(c, x + w * i / n - 1.3, y, 2.6, h); box(c, x - 1, y, w + 2, 5); box(c, x - 1, y + h - 4, w + 2, 4); };

  cell(0, '#fff', () => { stain(5, 0.12); speck(160, 0.07); slab(); win(48, 46, 160, 210, { mull: 2, trans: [0.24] }); box('rgba(20,18,18,.35)', 40, 164, 176, 80); bars(40, 164, 176, 82, 15, '#5b5f63'); box('#e2dfd8', 36, 244, 184, 12); });
  cell(1, '#fff', () => { stain(5, 0.13); speck(160, 0.07); slab(); win(62, 58, 104, 130, { mull: 1, trans: [0.28], sill: '#e9e5dc' }); });
  cell(2, '#9fb0bc', () => { win(0, 0, S, 206, { mull: 3, frame: '#aab3b9', fw: 4, flat: true, deep: '#25313b' }); box('#6f8391', 0, 206, S, 50); box('#b8c0c5', 0, 204, S, 4); });
  cell(3, '#fbf4e2', () => { stones(32, 64, 0.16); stain(4, 0.12); win(86, 60, 84, 140, { arch: true, mull: 1, trans: [0.42], frame: '#6b4a2f', head: '#f4e8cc', sill: '#efe3c6' }); });
  cell(4, '#cfcac0', () => { win(8, 52, 164, 176, { mull: 1, frame: '#3b3e42', deep: '#4b4a44' }); win(180, 52, 68, 204, { mull: 0, trans: [0.2], frame: '#3b3e42', deep: '#4b4a44' }); box('#8c877c', 0, 232, 176, 24); for (let i = 0; i < 9; i++) box(['#b5483a', '#d9a43b', '#4f7f5a', '#4b6f94', '#d8d2c4'][i % 5], 20 + i * 16, 180 - R() * 30, 12, 46); });
  cell(5, '#eceeee', () => { for (let i = 0; i < 32; i++) { box('rgba(0,0,0,.13)', i * 8, 0, 3, S); box('rgba(255,255,255,.5)', i * 8 + 4, 0, 2, S); } stain(6, 0.2); win(28, 30, 200, 46, { mull: 4, frame: '#8d9498' }); });
  cell(6, '#fff', () => { stain(6, 0.12); speck(200, 0.07); win(82, 64, 92, 116, { mull: 1, trans: [0.3], frame: '#80553a', fw: 7, sill: '#e8e0d4', head: '#f4efe6' }); });
  cell(7, '#fbf7ec', () => { stones(43, 86, 0.1); win(102, 62, 52, 150, { arch: true, mull: 1, trans: [0.4, 0.7], frame: '#6d7276', head: '#f2ead6', sill: '#ece3ce' }); });
  cell(8, '#fff', () => { stain(12, 0.26); speck(300, 0.1); for (let i = 0; i < 4; i++) box(`rgba(150,132,112,${0.3 + R() * 0.3})`, R() * 200, 150 + R() * 80, 24 + R() * 40, 10 + R() * 22); win(86, 78, 88, 88, { mull: 1, frame: '#dcd6cc', sill: '#cfc8bb' }); bars(86, 78, 88, 88, 6, '#3b3b3b'); });
  cell(9, '#fff', () => { speck(100, 0.05); box('rgba(90,96,104,.34)', 184, 0, 72, S); slab('#d4d6d8'); win(18, 44, 144, 212, { mull: 2, frame: '#4d5358' }); win(200, 70, 40, 104, { mull: 0, trans: [0.3], frame: '#4d5358', sill: '#d5d7d9' }); box('rgba(176,204,218,.55)', 10, 164, 160, 80); box('#8c949b', 10, 162, 160, 4); box('#dadcde', 8, 244, 164, 12); });
  cell(10, '#fff', () => { speck(60, 0.04); for (const y of [40, 214]) box('rgba(90,100,110,.3)', 0, y, S, 1.6); win(0, 66, S, 112, { mull: 3, frame: '#dfe5ea', flat: true, deep: '#26455f' }); under(0, 178, S, 16, 0.2); });
  cell(11, '#f3f3f2', () => { for (let i = 0; i < 4; i++) box('rgba(40,44,50,.3)', i * 64, 0, 1.8, S); for (const y of [0, 128]) box('rgba(40,44,50,.3)', 0, y, S, 1.8); box('#2b3138', 0, 118, S, 18); k.fillStyle = '#f00'; k.fillRect(0, 122, S, 10); });
  cell(12, '#fff', () => { stain(4, 0.1); slab('#cfcdc8'); for (const x of [18, 136]) win(x, 52, 102, 134, { mull: 1, trans: [0.3], sill: '#e4e1da' }); });
  cell(13, '#fff', () => { stain(4, 0.1); speck(140, 0.06); box('rgba(70,60,52,.2)', 44, 0, 6, S); box('rgba(70,60,52,.2)', 206, 0, 6, S); box('#dcd8d0', 50, 0, 156, 12); under(50, 12, 156, 14, 0.25); win(62, 50, 132, 132, { mull: 2, trans: [0.26], frame: '#855c3e', sill: '#eae6de' }); });
  cell(14, '#fff', () => { stain(4, 0.12); speck(140, 0.06); slab(); for (const x of [34, 144]) { win(x, 44, 76, 186, { mull: 1, trans: [0.2] }); bars(x - 3, 156, 82, 74, 8, '#42474b'); } });
  cell(15, '#e6e0d5', () => { for (let r = 0; r < 13; r++) for (let i = -1; i < 7; i++) { const x = i * 40 + (r % 2) * 20; box(`rgba(${R() < 0.5 ? '120,100,80' : '255,250,240'},${R() * 0.16})`, x, r * 20, 40, 20); box('rgba(90,82,70,.42)', x, r * 20, 40, 2); box('rgba(90,82,70,.36)', x, r * 20, 2, 20); } stain(8, 0.22); win(150, 76, 68, 68, { mull: 1, frame: '#b9b2a5', sill: '#c9c2b5' }); bars(150, 76, 68, 68, 5, '#3b3b3b'); });
  cell(16, '#a8a29a', () => { under(0, 0, S, 224, 0.3); bars(3, 8, 250, 222, 13, '#3c4044'); box('#e2dfd8', 0, 224, S, 32); });
  cell(17, '#c3c5c5', () => { for (let y = 40; y < 250; y += 9) { box('rgba(30,34,38,.35)', 8, y, 240, 2.5); box('rgba(255,255,255,.4)', 8, y + 3, 240, 2); } box('#8c877c', 0, 0, 8, S); box('#8c877c', 248, 0, 8, S); box('#5f6467', 8, 240, 240, 12); stain(5, 0.2); });
  cell(18, '#fff', () => { stain(7, 0.12); speck(220, 0.07); });
  cell(19, '#a9c1cc', () => { for (let i = 0; i < 4; i++) box('#8b959b', i * 85, 0, 3, S); box('#dfe3e5', 0, 0, S, 14); box('#dcdcda', 0, 224, S, 32); k.fillStyle = '#00f'; k.fillRect(0, 14, S, 210); });

  const tex = (c: HTMLCanvasElement, srgb: boolean) => { const t = new THREE.CanvasTexture(c); t.anisotropy = 4; if (srgb) t.colorSpace = THREE.SRGBColorSpace; return t; };
  return { map: tex(cm, true), mask: tex(ck, false) };
}

/** Köşe başına `sty` (tam kısım hücre, kesir bina tohumu). uv hücre/kat biriminde tekrarlanır. */
export function facadeMaterial() {
  const { map, mask } = atlas();
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, map, roughness: 0.88, emissiveMap: mask, emissive: new THREE.Color('#ffffff'), emissiveIntensity: 0 });
  const night = { value: 0 }; m.userData.night = night;
  m.onBeforeCompile = sh => {
    Object.assign(sh.uniforms, SKY_UNIFORMS, { uNight: night });
    sh.vertexShader = 'attribute float sty;\nvarying float vSty; varying vec3 vWp, vWn;\n' + sh.vertexShader
      .replace('#include <uv_vertex>', '#include <uv_vertex>\nvSty = sty; vWn = normal;')
      .replace('#include <project_vertex>', '#include <project_vertex>\nvWp = (modelMatrix * vec4(transformed, 1.)).xyz;');
    sh.fragmentShader = `varying float vSty; varying vec3 vWp, vWn; uniform float uNight; uniform vec3 uSkyZen, uSkyHor, uSkyTown;
float fHash(vec2 p) { p = mod(p, 977.); return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
` + sh.fragmentShader
      .replace('#include <map_fragment>', `
        float st = floor(vSty + .001), sd = floor(fract(vSty) * 89. + .5); // tam sayı: telefonda ara değer titremesi benek yapmasın
        vec2 cellO = vec2(mod(st, 4.), floor(st / 4.)), CS = vec2(.97 / 4., .97 / 5.), org = (cellO + .015) / vec2(4., 5.);
        vec2 gdx = dFdx(vMapUv) * CS, gdy = dFdy(vMapUv) * CS, fu = fract(vMapUv), id = floor(vMapUv);
        vec3 msk = textureGrad(emissiveMap, org + fu * CS, gdx, gdy).rgb;
        vec3 V = vWp - cameraPosition; float dist = length(V); V /= dist;
        vec3 Nw = normalize(vWn), Tw = vec3(Nw.z, 0., -Nw.x);
        float jamb = 0.;
        if (msk.g > .5 && dist < 110.) { // pencere duvara 22 cm gömülü: bakış açısına göre kenarı görünür
          float t = .22 * (1. - smoothstep(60., 110., dist)) / max(.22, -dot(V, Nw));
          vec2 f2 = clamp(fu + vec2(dot(V, Tw) / 4.2, V.y / 3.1) * t, .004, .996);
          vec3 m2 = textureGrad(emissiveMap, org + f2 * CS, gdx, gdy).rgb;
          if (m2.g > .5) { fu = f2; msk = m2; } else { jamb = 1.; msk = vec3(0.); }
        }
        vec4 tx = textureGrad(map, org + fu * CS, gdx, gdy);
        bool home = st < 1.5 || st == 6. || st == 8. || st == 9. || st == 12. || st == 13. || st == 14.;
        float h1 = fHash(id + sd), h2 = fHash(id * 1.7 + sd + 31.), glassy = msk.b * step(.5, msk.b);
        if (jamb > .5) diffuseColor.rgb *= vec3(.60, .57, .55);
        else if (msk.g > .4 && st != 16.) diffuseColor.rgb = tx.rgb;           // doğrama ve cam duvar rengini almaz
        else diffuseColor.rgb *= tx.rgb;
        float cloth = 0.;
        if (home && glassy > .5) {                                             // perde ya da yarı inik stor: her dairede farklı
          float side = h2 < .5 ? fu.x : 1. - fu.x;
          cloth = h1 < .5 ? step(side, .2 + h1 * .8) : step(1.12 - h2 * .75, fu.y);
          float fold = h1 < .5 ? .92 + .08 * sin(fu.x * 150.) : .9 + .1 * step(.5, fract(fu.y * 26.));
          diffuseColor.rgb = mix(diffuseColor.rgb, mix(vec3(.62, .57, .48), vec3(.50, .47, .44), step(.5, fract(h2 * 7.))) * fold, cloth * .8);
        }
        if (st < 15.5 || st == 17.) diffuseColor.rgb *= mix(vec3(.62, .6, .62), vec3(1.), smoothstep(-.05, .75, vMapUv.y)) * (.94 + .06 * smoothstep(.5, 4., vMapUv.y)); // duvar dibi koyu`)
      .replace('#include <emissivemap_fragment>', `
        totalEmissiveRadiance = vec3(0.);
        if (glassy > 0.) {
          vec3 rn = normalize(Nw + Tw * (h1 - .5) * .09 + vec3(0., (h2 - .5) * .07, 0.)), rr = reflect(V, rn); // her cam biraz farklı açıda
          float az = atan(rr.z, rr.x) * 9., sky = smoothstep(-.03, .03, rr.y - (.06 + .2 * fHash(vec2(floor(az), 3.))));
          float fr = .16 + .74 * pow(1. - max(0., -dot(V, Nw)), 3.);
          vec3 rc = mix(uSkyTown, mix(uSkyHor, uSkyZen, clamp(rr.y * 1.7, 0., 1.)), sky);
          diffuseColor.rgb *= 1. - fr * .7; totalEmissiveRadiance += rc * fr * glassy * .75;
        }
        float on = st == 4. ? step(.12, h1) : st == 2. || st > 9.5 && st < 12.5 ? step(.55, h1) : step(.5, h1);
        vec3 lamp = h2 > .82 ? vec3(.62, .74, .95) : mix(vec3(1., .56, .22), vec3(1., .74, .42), h2);
        totalEmissiveRadiance += lamp * msk.r * on * uNight * (.55 + .45 * fu.y) * mix(1., .62, cloth);`);
  };
  return m;
}

/** Tabela dokusu: 3 sütun × 14 satır. Uydurma, genel dükkân adları; gerçek marka yok. */
export const SIGN_COLS = 3, SIGN_ROWS = 14;
export function signMaterial() {
  const N = ['BAKKAL', 'ECZANE', 'FIRIN', 'KEBAP SALONU', 'KUAFÖR', 'KIRTASİYE', 'MANAV', 'KASAP', 'ÇAY OCAĞI', 'LOKANTA', 'TERZİ', 'BERBER', 'OPTİK', 'ÇİÇEKÇİ', 'EMLAK', 'BAKLAVACI', 'KURUYEMİŞ', 'ELEKTRİKÇİ', 'NALBUR', 'MARKET', 'PASTANE', 'KAHVEHANE', 'AYAKKABI', 'GİYİM', 'MOBİLYA', 'HALI', 'KUYUMCU', 'TELEFON TAMİR', 'BÜFE', 'DÖNER', 'PİDE LAHMACUN', 'ŞARKÜTERİ', 'OYUNCAK', 'KİTAPÇI', 'ZÜCCACİYE', 'PERDE', 'OTO YEDEK', 'KURU TEMİZLEME', 'ÇİĞ KÖFTE', 'TATLICI', 'BALIKÇI', 'SPOR'];
  const C = [['#b3261e', '#fff'], ['#f3f1ea', '#1e7a3c'], ['#7a3d1c', '#ffe3a8'], ['#1f3f77', '#fff'], ['#262626', '#f3c74a'], ['#f2c230', '#1b1b1b'], ['#2c6b45', '#fff'], ['#efe9dc', '#a3261e'], ['#5a2350', '#fff'], ['#0f6f78', '#fff']];
  const W = 1024, w = W / SIGN_COLS, h = 64, c = document.createElement('canvas'); c.width = W; c.height = h * SIGN_ROWS; const g = c.getContext('2d')!;
  g.textAlign = 'center'; g.textBaseline = 'middle';
  N.forEach((t, i) => {
    const x = (i % SIGN_COLS) * w, y = Math.floor(i / SIGN_COLS) * h, [bg, fg] = t === 'ECZANE' ? C[1] : C[(i * 7 + 3) % C.length];
    g.fillStyle = bg; g.fillRect(x, y, w, h); g.fillStyle = 'rgba(0,0,0,.2)'; g.fillRect(x, y + h - 5, w, 5); g.fillStyle = 'rgba(255,255,255,.16)'; g.fillRect(x, y, w, 4);
    let px = 40; do g.font = `800 ${px--}px "Helvetica Neue", Arial, sans-serif`; while (g.measureText(t).width > w - 34);
    g.fillStyle = fg; g.fillText(t, x + w / 2, y + h / 2 + 1);
  });
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  return new THREE.MeshStandardMaterial({ map: t, roughness: 0.6, emissive: new THREE.Color('#ffffff'), emissiveMap: t, emissiveIntensity: 0.06 });
}

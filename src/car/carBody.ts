// Araç gövdesi: enine kesitleri boyunca örülmüş yuvarlak hatlı kabuk + tek malzeme.
// Cam, kapı çizgisi, far, stop, ızgara, jant gölgelendiricide çizilir: araç başına tek çizim, her uzaklıkta keskin.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { useEnv } from '../world/env';

export interface BodySpec {
  l: number; w: number; h: number; cabH: number;
  rear: number; rRake: number; hood: number; fRake: number; // kabin başlangıç/bitişleri ve cam yatıklıkları
  nose: number; tail: number; wr: number; y0: number; wz: number;
  round: number;      // 0 köşeli … 1 yuvarlak
  classic?: boolean;  // kromlu, dikdörtgen farlı eski kasa
}
/** Köşe başına parça numarası; gölgelendirici buna göre boya/cam/lastik… seçer. */
const P = { body: 0, cabin: 1, black: 2, chrome: 3, tyre: 4, rim: 5, plate: 6, paint: 7 } as const;

/** Gövdeden türeyen ölçüler (geometri ve gölgelendirici aynı sayıları kullanır). */
function derive(s: BodySpec) {
  const L = s.l / 2, W = s.w / 2, belt = s.y0 + 0.045 + s.h, c0 = -L + s.rear, c1 = L - s.hood, t0 = c0 + s.rRake, t1 = c1 - s.fRake;
  return { L, W, belt, c0, c1, t0, t1, hwB: W - 0.07, hwT: W - 0.2 - s.round * 0.05, re: 0.09 + s.round * 0.2, rs: 0.05 + s.round * 0.09, rc: 0.1 + s.round * 0.1, zB: (t0 + t1) / 2 - 0.05 };
}

function tag(g: THREE.BufferGeometry, part: number, puv?: (x: number, y: number, z: number) => [number, number]) {
  const n = g.attributes.position.count, a = new Float32Array(n).fill(part), u = new Float32Array(n * 2), p = g.attributes.position;
  if (puv) for (let i = 0; i < n; i++) { const [a0, b0] = puv(p.getX(i), p.getY(i), p.getZ(i)); u[i * 2] = a0; u[i * 2 + 1] = b0; }
  g.setAttribute('part', new THREE.BufferAttribute(a, 1)); g.setAttribute('puv', new THREE.BufferAttribute(u, 2));
  g.deleteAttribute('uv');
  if (!g.index) g.setIndex([...Array(n).keys()]);
  g.clearGroups();
  return g;
}

/** Kapalı halkaları birbirine örer; üçgen yönünü hacim işaretinden bulup dışa çevirir. */
function loft(rings: number[][][], capped = true): THREE.BufferGeometry {
  const n = rings[0].length, pos: number[] = [], idx: number[] = [];
  for (const r of rings) for (const p of r) pos.push(p[0], p[1], p[2]);
  for (let i = 0; i + 1 < rings.length; i++) for (let j = 0; j < n; j++) {
    const a = i * n + j, b = i * n + (j + 1) % n, c = a + n, d = b + n; idx.push(a, b, d, a, d, c);
  }
  if (capped) for (const [ri, flip] of [[0, true], [rings.length - 1, false]] as const) {
    const base = pos.length / 3; for (const p of rings[ri]) pos.push(p[0], p[1], p[2]);
    // halka x'e göre simetrik: karşılıklı noktalar şerit olur
    for (let j = 0; j < n / 2 - 1; j++) { const a = base + j, b = base + j + 1, c = base + n - 1 - j, d = base + n - 2 - j; idx.push(...(flip ? [a, c, b, b, c, d] : [a, b, c, b, d, c])); }
  }
  let vol = 0;
  for (let i = 0; i < rings.length * n && i < idx.length; i += 3) {
    const [a, b, c] = [idx[i] * 3, idx[i + 1] * 3, idx[i + 2] * 3];
    vol += pos[a] * (pos[b + 1] * pos[c + 2] - pos[b + 2] * pos[c + 1]) - pos[a + 1] * (pos[b] * pos[c + 2] - pos[b + 2] * pos[c]) + pos[a + 2] * (pos[b] * pos[c + 1] - pos[b + 1] * pos[c]);
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  if (vol < 0) for (let i = 0; i < idx.length; i += 3) [idx[i + 1], idx[i + 2]] = [idx[i + 2], idx[i + 1]];
  g.setIndex(idx); g.computeVertexNormals();
  // orta çizgide iki kopya köşe var: simetrik normal, dikiş görünmesin
  const N = g.attributes.normal, v = new THREE.Vector3();
  for (let i = 0; i < N.count; i++) if (pos[i * 3] === 0) { v.fromBufferAttribute(N, i).setX(0).normalize(); N.setXYZ(i, v.x, v.y, v.z); }
  return g;
}

function shell(s: BodySpec, fine: boolean) {
  const d = derive(s), { L, W, belt, re, rs } = d, na = fine ? 5 : 3, ns = fine ? 5 : 2;
  const top = (z: number) => {
    const lerp = (a: number, b: number, t: number) => a + (b - a) * Math.max(0, Math.min(1, t));
    if (z < d.c0) return lerp(belt - s.tail, belt, (z + L) / Math.max(0.2, s.rear));
    if (z > d.c1) { const t = (z - d.c1) / s.hood; return belt - s.nose * (0.3 * t + 0.7 * t * t * t); }
    return belt;
  };
  const ring = (z: number, k: number, end: number) => { // k: uçta içeri çekilme (m)
    const wz = W * (1 - (0.03 + 0.09 * s.round) * Math.pow(Math.abs(z) / L, 4)) - k * 0.9, yt = top(z) - k * (end > 0 ? 0.9 : 0.6), yb = s.y0 + 0.07 * Math.pow(Math.abs(z) / L, 6) + k * 0.5;
    const h = yt - yb, r = Math.min(rs, h * 0.3), cr = 0.02 + 0.02 * s.round;
    const half: number[][] = [[0, yb], [wz - 0.16, yb], [wz - 0.045, yb + 0.05], [wz - 0.012, yb + 0.16], [wz, yb + h * 0.55], [wz - 0.014, yt - r - 0.03]];
    for (let i = 0; i <= ns; i++) { const a = (0.12 + 0.88 * i / ns) * Math.PI / 2; half.push([wz - 0.016 - r + r * Math.cos(a), yt - r + r * Math.sin(a)]); }
    half.push([wz * 0.5, yt + cr * 0.75], [0, yt + cr]);
    const o = half.map(([x, y]) => [x, y, z]);
    for (let i = half.length - 1; i >= 0; i--) o.push([-half[i][0], half[i][1], z]);
    return o;
  };
  const rings: number[][][] = [];
  for (let i = 0; i <= na; i++) { const a = Math.PI / 2 * (1 - i / na); rings.push(ring(-L + re - re * Math.sin(a), re * (1 - Math.cos(a)), -1)); }
  const mids = fine ? 18 : 9;
  for (let i = 1; i < mids; i++) rings.push(ring(-L + re + (s.l - 2 * re) * i / mids, 0, 0));
  for (let i = 0; i <= na; i++) { const a = Math.PI / 2 * i / na; rings.push(ring(L - re + re * Math.sin(a), re * (1 - Math.cos(a)), 1)); }
  return tag(loft(rings), P.body);
}

function cabin(s: BodySpec, fine: boolean) {
  const d = derive(s), nc = fine ? 5 : 3, side = fine ? 4 : 2, rr = 0.07 + 0.06 * s.round;
  const layer = (v: number, k: number, y: number) => { // yatay kesit: köşeleri yuvarlatılmış dikdörtgen, camlar hafif bombeli
    const za = d.c0 + (d.t0 - d.c0) * v + k, zb = d.c1 + (d.t1 - d.c1) * v - k, hw = d.hwB + (d.hwT - d.hwB) * v - k, rc = Math.min(d.rc, hw * 0.5);
    const right: number[][] = [], bow = (x: number) => 0.07 * (1 - (x / hw) ** 2);
    right.push([0, y, za - bow(0)], [hw * 0.5, y, za - bow(hw * 0.5)]);
    for (let i = 0; i <= nc; i++) { const a = Math.PI / 2 * i / nc; right.push([hw - rc + rc * Math.sin(a), y, za + rc - rc * Math.cos(a) - bow(hw - rc + rc * Math.sin(a))]); }
    for (let i = 1; i < side; i++) right.push([hw + 0.012 * Math.sin(Math.PI * i / side), y, za + rc + (zb - za - 2 * rc) * i / side]);
    for (let i = 0; i <= nc; i++) { const a = Math.PI / 2 * (1 - i / nc); right.push([hw - rc + rc * Math.sin(a), y, zb - rc + rc * Math.cos(a) + bow(hw - rc + rc * Math.sin(a))]); }
    right.push([hw * 0.5, y, zb + bow(hw * 0.5)], [0, y, zb + bow(0)]);
    return [...right, ...right.slice().reverse().map(([x, yy, z]) => [-x, yy, z])];
  };
  const ls: number[][][] = [], nv = fine ? 5 : 3, vt = 1 - rr / s.cabH;
  for (let i = 0; i <= nv; i++) { const v = -0.05 + (vt + 0.05) * i / nv; ls.push(layer(v, 0, d.belt + s.cabH * v)); }
  const nr = fine ? 4 : 2;
  for (let i = 1; i <= nr; i++) { const a = Math.PI / 2 * i / nr; ls.push(layer(vt + (1 - vt) * Math.sin(a), rr * (1 - Math.cos(a)), d.belt + s.cabH * vt + rr * Math.sin(a))); }
  // tavan: ortaya doğru hafif bombe
  const y1 = d.belt + s.cabH, last = ls[ls.length - 1];
  const cz = last.reduce((a, p) => a + p[2], 0) / last.length;
  for (const [f, dy] of [[0.7, 0.016], [0.35, 0.026], [0.02, 0.03]]) ls.push(last.map(([x, , z]) => [x * f, y1 + dy, cz + (z - cz) * f]));
  return tag(loft(ls, false), P.cabin);
}

/** Tek tekerlek; dış yüzü side yönünde (+1/-1). Merkez başlangıç noktasında. */
export function wheelGeometry(wr: number, side: number, fine = true) {
  const seg = fine ? 28 : 14, rr = wr * 0.66;
  const prof = [[rr * 0.96, -0.1], [wr * 0.93, -0.105], [wr, -0.07], [wr, 0.07], [wr * 0.93, 0.108], [rr * 1.05, 0.112], [rr * 0.97, 0.085]].map(([r, x]) => new THREE.Vector2(r, x));
  const tyre = tag(new THREE.LatheGeometry(prof, seg).rotateZ(-Math.PI / 2), P.tyre);
  const rim = tag(new THREE.LatheGeometry([[rr, 0.09], [rr * 0.9, 0.07], [rr * 0.45, 0.06], [rr * 0.2, 0.085], [0.001, 0.09]].map(([r, x]) => new THREE.Vector2(r, x)), seg).rotateZ(-Math.PI / 2), P.rim, (_x, y, z) => [y / rr, z / rr]);
  const g = mergeGeometries([tyre, rim])!;
  g.computeVertexNormals();
  // Lathe'in yüz yönü profile bağlı: dışa bakmayanı çevir
  const nx = g.attributes.normal.getX(g.attributes.position.count - 1);
  const idx = g.index!.array; if (nx < 0) for (let i = 0; i < idx.length; i += 3) { const t = idx[i + 1]; idx[i + 1] = idx[i + 2]; idx[i + 2] = t; }
  if (nx < 0) g.computeVertexNormals();
  if (side < 0) g.rotateY(Math.PI);
  return g;
}

/** Tüm gövde (isteğe bağlı sabit tekerleklerle) tek geometri. */
export function carGeometry(s: BodySpec, o: { fine: boolean; wheels: boolean }) {
  const d = derive(s), { L, W, belt } = d, parts = [shell(s, o.fine), cabin(s, o.fine)], seg = o.fine ? 3 : 1;
  const rb = (w: number, h: number, dd: number, r: number, part: number, x: number, y: number, z: number) => { const g = tag(new RoundedBoxGeometry(w, h, dd, seg, r), part); g.translate(x, y, z); parts.push(g); return g; };
  // tekerlek boşluğunun içi ve alt tabla
  parts.push(tag(new THREE.BoxGeometry(s.w - 0.62, belt - s.y0 - 0.14, s.l - 0.4).translate(0, (belt + s.y0) / 2 - 0.05, 0), P.black));
  // tamponlar
  const bh = s.classic ? 0.15 : 0.2, bw = s.w - (s.classic ? 0.07 : 0.12), by = s.y0 + 0.13;
  for (const e of [1, -1]) {
    rb(bw, bh, 0.24, 0.05, P.black, 0, by, e * (L - 0.06));
    if (s.classic) rb(bw + 0.006, 0.035, 0.245, 0.015, P.chrome, 0, by + 0.03, e * (L - 0.058));
  }
  for (const e of [1, -1]) { const g = tag(new RoundedBoxGeometry(0.52, 0.115, 0.02, 1, 0.006), P.plate, (x, y) => [x / 0.26, y / 0.0575]); g.translate(0, e > 0 ? by : belt - s.tail - 0.27, e * (e > 0 ? L + 0.07 : L + 0.012)); parts.push(g); }
  for (const sd of [-1, 1]) {
    rb(0.2, 0.125, 0.1, 0.04, P.paint, sd * (W + 0.07), belt + 0.1, d.c1 - 0.3 - s.fRake * 0.12);
    rb(0.14, 0.03, 0.05, 0.012, P.black, sd * (W - 0.02), belt + 0.045, d.c1 - 0.28 - s.fRake * 0.12);
  }
  if (o.wheels) for (const sd of [-1, 1]) for (const z of [s.wz, -s.wz]) parts.push(wheelGeometry(s.wr, sd, false).translate(sd * (W - 0.13), s.wr, z));
  const g = mergeGeometries(parts)!; for (const p of parts) p.dispose();
  g.computeBoundingSphere();
  return g;
}

const GLSL_HEAD = /* glsl */`
varying vec3 vCP; varying vec3 vCN; varying float vPart; varying vec2 vPuv;
uniform float uL, uW, uBelt, uY0, uC0, uC1, uT0, uT1, uCab, uHwB, uHwT, uZB, uWz, uWr, uClassic, uTailY, uNoseY, uWrapOn;
uniform vec3 uTail, uHead; uniform sampler2D uWrap;
float aaS(float d) { return clamp(d / (fwidth(d) + 1e-5) + .5, 0., 1.); }
float ln(float d, float w) { float f = fwidth(d) + 1e-5; return clamp((w - abs(d)) / f + .5, 0., 1.) * min(1., 2. * w / f); }
float bx(vec2 p, vec2 c, vec2 h, float r) { vec2 q = abs(p - c) - h + r; return r - length(max(q, 0.)) - min(max(q.x, q.y), 0.); }
`;
const GLSL_MAIN = /* glsl */`
float cR = .24, cM = .12; vec3 cE = vec3(0.);
{
  vec3 paint = diffuseColor.rgb, c = paint, N = normalize(vCN); float ax = abs(vCP.x), y = vCP.y, z = vCP.z, a = 1.;
  const vec3 BLK = vec3(.022, .023, .026), CHR = vec3(.72, .74, .77);
  if (vPart < .5) {
    float sideF = step(uW - .22, ax) * step(abs(N.y), .75) * step(abs(N.z), .7);
    // çamurluk boşluğu
    float dA = length(vec2(abs(abs(z) - uWz), y - uWr)) - (uWr + .05);
    if (ax > uW - .4) a = aaS(dA);
    c = mix(c, BLK, sideF * (1. - aaS(dA - .022)));
    // kapılar
    float zR = uC0 + .16, yb = uY0 + .13;
    float inY = step(yb, y) * step(y, uBelt - .012);
    float seam = max(max(ln(z - (uC1 - .1), .005), ln(z - uZB, .005)), ln(z - zR, .005) * step(0., dA - .03)) * inY;
    seam = max(seam, ln(y - yb, .005) * step(zR, z) * step(z, uC1 - .1));
    c = mix(c, c * .12, seam * sideF);
    vec2 zy = vec2(z, y); float hy = uBelt - .13;
    float hd = max(bx(zy, vec2(uZB + .17, hy), vec2(.085, .02), .018), bx(zy, vec2(zR + .2, hy), vec2(.085, .02), .018));
    c = mix(c, c * .25, aaS(hd + .014) * sideF);
    float hOn = aaS(hd) * sideF; c = mix(c, uClassic > .5 ? CHR : paint, hOn); cM = mix(cM, uClassic > .5 ? .9 : cM, hOn);
    // etek ve koruma çıtası
    float sill = (1. - aaS(y - (uY0 + .1))); c = mix(c, BLK, sill); cR = mix(cR, .7, sill);
    float rub = aaS(.022 - abs(y - (uY0 + .27))) * sideF * uClassic; c = mix(c, BLK, rub); cR = mix(cR, .5, rub);
    // taksi şeridi
    if (uWrapOn > .5) {
      float hh = uWrapOn > 1.5 ? .34 : .15, yc = uBelt - .28, v = (y - yc) / hh + .5, u = -z * sign(vCP.x) / (uWrapOn > 1.5 ? 1.8 : 2.4) + .5;
      float on = sideF * step(0., v) * step(v, 1.) * step(abs(z), uWz - uWr - .1);
      vec4 t = texture2D(uWrap, vec2(u, v)); c = mix(c, t.rgb * mix(1., .15, seam), on * t.a); 
    }
    // arka yüz: stoplar, bagaj kapağı
    vec2 xy = vec2(ax, y);
    if (z < -uL + .2 && N.z < -.35) {
      float yl = uTailY - .165; vec2 h = uClassic > .5 ? vec2(.2, .07) : vec2(.23, .06), o = vec2(uW - .27 - (uClassic > .5 ? .0 : .03), yl);
      float dl = bx(xy, o, h, uClassic > .5 ? .015 : .045), on = aaS(dl);
      c = mix(c, BLK, aaS(dl + .014));
      float t = (ax - (o.x - h.x)) / (2. * h.x);
      vec3 lens = t > .7 ? vec3(.85, .3, .03) : t < .24 ? vec3(.8, .8, .78) : uTail;
      lens *= .75 + .25 * sin(y * 520.); c = mix(c, lens, on); cR = mix(cR, .12, on); cM = mix(cM, 0., on);
      cE += uTail * uTail.r * on * step(.24, t) * step(t, .7) * .9;
      float lid = ln(bx(xy, vec2(0., uTailY - .05), vec2(uW - .075, .33), .04), .005); c = mix(c, c * .12, lid * (1. - on));
      float pl = aaS(bx(xy, vec2(0., uTailY - .265), vec2(.31, .085), .02)); c = mix(c, c * .45, pl);
      float bar = aaS(bx(xy, vec2(0., uTailY - .165), vec2(.33, .016), .008)); c = mix(c, uClassic > .5 ? CHR : BLK, bar); cM = mix(cM, .8, bar);
    }
    // ön yüz: ızgara, farlar, sinyaller
    if (z > uL - .24 && N.z > .3) {
      float yl = uNoseY - .15; vec2 gh = uClassic > .5 ? vec2(uW - .5, .075) : vec2(uW - .55, .05);
      float dg = bx(xy, vec2(0., yl), gh, .012), g = aaS(dg);
      c = mix(c, uClassic > .5 ? CHR : BLK, aaS(dg + .016)); cM = mix(cM, .8, aaS(dg + .016) * uClassic);
      c = mix(c, mix(BLK, vec3(.16), smoothstep(.2, .9, sin((y - yl) * 260.))), g); cR = mix(cR, .45, g);
      vec2 o = vec2(uW - .3, yl), h = uClassic > .5 ? vec2(.16, .075) : vec2(.19, .058); float dh = bx(xy, o, h, uClassic > .5 ? .02 : .05), on = aaS(dh);
      c = mix(c, uClassic > .5 ? CHR : BLK, aaS(dh + .014) * (1. - on));
      float rr = length((xy - o) * vec2(.8, 1.)); vec3 lens = mix(vec3(.62, .66, .7), vec3(.95), smoothstep(.06, .02, rr)) * (.86 + .14 * sin(ax * 300.));
      c = mix(c, lens, on); cR = mix(cR, .06, on); cM = mix(cM, .35, on); cE += uHead * on * (.25 + smoothstep(.09, .0, rr));
      float sg = aaS(bx(xy, vec2(uW - .085, yl), vec2(.035, h.y), .012)); c = mix(c, vec3(.9, .36, .04), sg); 
      c = mix(c, c * .12, ln(y - (uNoseY - .035), .005));
    }
    // kaput / bagaj birleşimleri, ön cam altı
    if (N.y > .72) {
      float hood = step(uC1, z) * step(z, uL - .1), trunk = step(z, uC0) * step(-uL + .1, z);
      c = mix(c, c * .12, max(ln(ax - (uW - .13), .005) * (hood + trunk), 0.));
      float cowl = aaS(.075 - abs(z - uC1 - .03)); c = mix(c, BLK, cowl); cR = mix(cR, .6, cowl);
    }
  } else if (vPart < 1.5) {
    float v = (y - uBelt) / uCab, za = mix(uC0, uT0, v), zb = mix(uC1, uT1, v), hw = mix(uHwB, uHwT, v), d, isS = step(abs(N.z), abs(N.x) * 1.15);
    float yLo = y - uBelt - .045, yHi = uBelt + uCab - .1 - y;
    if (isS > .5) { d = min(min(z - za - .16, zb - .14 - z), min(yLo, yHi)); d = min(d, abs(z - uZB) - .032); }
    else d = min(hw - .085 - ax, min(yLo - .01, yHi + .012));
    if (N.y > .82) d = -1.; // tavan
    float rub = aaS(d + .018), gl = aaS(d);
    if (isS > .5 && uClassic > .5) { float t = aaS(d + .034) * (1. - rub) * step(N.y, .8); c = mix(c, CHR, t); cM = mix(cM, .9, t); }
    c = mix(c, BLK, rub); cR = mix(cR, .6, rub);
    // cam: gökyüzünü yansıtır, arkasında koltuk başlıkları seçilir
    vec3 g = vec3(.24, .25, .25) * (.75 + .4 * clamp(v, 0., 1.));
    vec2 p = isS > .5 ? vec2(abs(z - uZB - .02) , y) : vec2(ax, y);
    float seat = aaS(bx(p, isS > .5 ? vec2(.34, uBelt + .16) : vec2(uW * .43, uBelt + .15), vec2(.12, .17), .07)); g *= 1. - .5 * seat;
    if (isS < .5 && z < uZB) g = mix(g, g * 1.35, .5 * ln(fract((y - uBelt) / .055) - .5, .05));
    c = mix(c, g, gl); cR = mix(cR, .04, gl); cM = mix(cM, .92, gl);
  } else if (vPart < 2.5) { c = BLK; cR = .62; cM = 0.; }
  else if (vPart < 3.5) { c = CHR; cR = .16; cM = .95; }
  else if (vPart < 4.5) { c = vec3(.017); cR = .85; cM = 0.; }
  else if (vPart < 5.5) {
    float r = length(vPuv), t = atan(vPuv.y, vPuv.x); c = vec3(.55, .57, .6); cR = .3; cM = .85;
    float hole = uClassic > .5 ? aaS(.085 - length(vec2(r - .68, (abs(fract(t / 6.2832 * 10.) - .5)) * r * .628)))
      : aaS(min(min(r - .3, .86 - r), abs(fract(t / 6.2832 * 5.) - .5) * r * 1.2566 - .1));
    c = mix(c, vec3(.015), hole); cM = mix(cM, 0., hole);
    c = mix(c, uClassic > .5 ? CHR : BLK, aaS(.2 - r)); c = mix(c, c * .3, ln(r - .9, .02));
  } else if (vPart < 6.5) {
    c = vec3(.86); cR = .45; cM = 0.;
    c = mix(c, vec3(.02, .1, .5), aaS(-.86 - vPuv.x));
    float ch = step(abs(vPuv.y), .55) * step(abs(vPuv.x + .02), .74) * step(.32, fract(vPuv.x * 5.)) * step(.22, abs(fract(vPuv.x * 1.2 + .1) - .5) + .1);
    c = mix(c, vec3(.03), ch);
  }
  diffuseColor.rgb = c; diffuseColor.a *= a;
}
if (diffuseColor.a < .02) discard;
`;

export interface CarMat { mat: THREE.MeshStandardMaterial; tail: { value: THREE.Color }; head: { value: THREE.Color } }
/** Gövde malzemesi. wrap: 0 yok, 1 şerit, 2 yazı. */
export function carMaterial(s: BodySpec, color: THREE.ColorRepresentation, wrap: THREE.Texture | null = null, wrapMode = 0): CarMat {
  const d = derive(s), tail = { value: new THREE.Color('#8a1712') }, head = { value: new THREE.Color('#000') };
  const f = (value: number) => ({ value });
  const u = { uL: f(d.L), uW: f(d.W), uBelt: f(d.belt), uY0: f(s.y0), uC0: f(d.c0), uC1: f(d.c1), uT0: f(d.t0), uT1: f(d.t1), uCab: f(s.cabH), uHwB: f(d.hwB), uHwT: f(d.hwT), uZB: f(d.zB),
    uWz: f(s.wz), uWr: f(s.wr), uClassic: f(s.classic ? 1 : 0), uTailY: f(d.belt - s.tail), uNoseY: f(d.belt - s.nose), uWrapOn: f(wrap ? wrapMode : 0), uTail: tail, uHead: head, uWrap: { value: wrap } };
  const mat = useEnv(new THREE.MeshStandardMaterial({ color, roughness: 0.25, metalness: 0.1, alphaToCoverage: true }), 0.8);
  mat.onBeforeCompile = sh => {
    Object.assign(sh.uniforms, u);
    sh.vertexShader = 'attribute float part; attribute vec2 puv;\nvarying vec3 vCP; varying vec3 vCN; varying float vPart; varying vec2 vPuv;\n' + sh.vertexShader
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvCP = position; vCN = normal; vPart = part; vPuv = puv;');
    sh.fragmentShader = GLSL_HEAD + sh.fragmentShader
      .replace('#include <color_fragment>', '#include <color_fragment>\n' + GLSL_MAIN)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = cR;')
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = cM;')
      .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance += cE;');
  };
  mat.customProgramCacheKey = () => 'carbody';
  return { mat, tail, head };
}

let blobTex: THREE.Texture | null = null;
/** Aracın altındaki yumuşak temas gölgesi. */
export function contactShadow() {
  if (!blobTex) {
    const c = document.createElement('canvas'); c.width = 64; c.height = 128; const g = c.getContext('2d')!, im = g.createImageData(64, 128);
    for (let y = 0; y < 128; y++) for (let x = 0; x < 64; x++) {
      const dx = Math.max(0, Math.abs(x - 31.5) - 12) / 19, dy = Math.max(0, Math.abs(y - 63.5) - 42) / 21, k = Math.max(0, 1 - Math.hypot(dx, dy));
      im.data[(y * 64 + x) * 4 + 3] = k * k * (3 - 2 * k) * 255;
    }
    g.putImageData(im, 0, 0); blobTex = new THREE.CanvasTexture(c);
  }
  return new THREE.MeshBasicMaterial({ map: blobTex, color: '#000', transparent: true, opacity: 0.62, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 });
}
export const contactGeometry = (l: number, w: number) => new THREE.PlaneGeometry(w * 1.55, l * 1.28).rotateX(-Math.PI / 2).translate(0, 0.07, 0);

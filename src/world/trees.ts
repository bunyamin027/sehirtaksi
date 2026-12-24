// Ağaçlar: gövde + küre üstüne dizilmiş yaprak kümesi kartları. Normaller tacın merkezinden dışa bakar, ışık yumuşak düşer.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { rng } from './format';

/** Tür sırası tileWorker'daki numaralarla aynı: 0 çınar, 1 kızılçam, 2 servi, 3 palmiye. */
export const SPECIES = 4;
/** Şehir → [sokak, park] tür ağırlıkları. İklime göre: İzmir'de palmiye, Ankara'da çam ağır basar. */
export function floraFor(city: string): [number[], number[]] {
  if (city === 'izmir') return [[0.45, 0.05, 0.05, 0.45], [0.4, 0.35, 0.12, 0.13]];
  if (city === 'ankara') return [[0.75, 0.2, 0.05, 0], [0.4, 0.5, 0.1, 0]];
  if (city === 'istanbul') return [[0.88, 0.04, 0.08, 0], [0.55, 0.28, 0.17, 0]];
  return [[0.85, 0.07, 0.08, 0], [0.5, 0.38, 0.12, 0]];
}

// atlas: sol üst geniş yaprak, sağ üst iğne yaprak, sol alt palmiye dalı, sağ alt gövde kabuğu
function atlas() {
  const S = 256, c = document.createElement('canvas'); c.width = c.height = S * 2; const g = c.getContext('2d', { willReadFrequently: true })!, r = rng(5);
  const clip = (x: number, y: number, f: () => void) => { g.save(); g.beginPath(); g.rect(x, y, S, S); g.clip(); g.translate(x + S / 2, y + S / 2); f(); g.restore(); };
  clip(0, 0, () => { // çınar: arkadan öne koyudan açığa yapraklar
    for (let i = 0; i < 420; i++) {
      const t = i / 420, a = r() * 6.283, d = Math.pow(r(), 0.6) * 104 * (0.86 + 0.14 * Math.sin(a * 5 + 1)), L = 34 + t * 34 + r() * 14;
      g.save(); g.translate(Math.cos(a) * d, Math.sin(a) * d); g.rotate(r() * 6.283); g.fillStyle = `hsl(${84 + r() * 18},${44 + r() * 14}%,${L * 0.72}%)`;
      g.beginPath(); g.moveTo(-13, 0); g.quadraticCurveTo(-3, -9, 13, 0); g.quadraticCurveTo(-3, 9, -13, 0); g.fill(); g.restore();
    }
  });
  clip(S, 0, () => { // çam: demet demet iğneler
    for (let i = 0; i < 95; i++) {
      const a = r() * 6.283, d = Math.pow(r(), 0.6) * 92, x = Math.cos(a) * d, y = Math.sin(a) * d, L = 20 + i / 95 * 22;
      for (let k = 0; k < 15; k++) { const b = k / 15 * 6.283 + r(), l = 16 + r() * 12; g.strokeStyle = `hsl(${92 + r() * 20},${36 + r() * 10}%,${L + r() * 7}%)`; g.lineWidth = 3; g.beginPath(); g.moveTo(x, y); g.lineTo(x + Math.cos(b) * l, y + Math.sin(b) * l); g.stroke(); }
    }
  });
  clip(0, S, () => { // palmiye dalı: orta damar + yan yaprakçıklar
    for (let k = 0; k < 46; k++) for (const s of [-1, 1]) {
      const y = 124 - k * 5.3, w = 104 * Math.sin(Math.PI * Math.min(1, (k + 7) / 52)) + 8;
      g.strokeStyle = `hsl(${82 + r() * 14},${42 + r() * 10}%,${28 + r() * 16}%)`; g.lineWidth = 3.4; g.beginPath(); g.moveTo(0, y); g.quadraticCurveTo(s * w * 0.55, y - 20, s * w, y - 14 - r() * 10); g.stroke();
    }
    g.strokeStyle = '#8d9450'; g.lineWidth = 7; g.beginPath(); g.moveTo(0, 126); g.lineTo(0, -122); g.stroke();
  });
  clip(S, S, () => {
    g.fillStyle = '#8b7355'; g.fillRect(-S / 2, -S / 2, S, S);
    for (let i = 0; i < 420; i++) { g.fillStyle = r() < 0.5 ? 'rgba(50,36,22,.28)' : 'rgba(205,190,160,.2)'; g.fillRect(-S / 2 + r() * S, -S / 2 + r() * S, 3 + r() * 6, 10 + r() * 46); }
  });
  // saydam piksellere yeşil ver: uzakta kenarlar siyaha dönmesin
  const im = g.getImageData(0, 0, S * 2, S * 2), px = im.data;
  for (let i = 0; i < px.length; i += 4) if (px[i + 3] < 40) { px[i] = 62; px[i + 1] = 84; px[i + 2] = 36; }
  const flip = new Uint8Array(px.length), row = S * 8; for (let y = 0; y < S * 2; y++) flip.set(px.subarray(y * row, (y + 1) * row), (S * 2 - 1 - y) * row);
  const t = new THREE.DataTexture(flip, S * 2, S * 2, THREE.RGBAFormat); t.colorSpace = THREE.SRGBColorSpace;
  t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.anisotropy = 2; t.needsUpdate = true;
  return t;
}

class Builder {
  pos: number[] = []; nor: number[] = []; uv: number[] = []; col: number[] = []; idx: number[] = [];
  r: () => number;
  constructor(seed: number) { this.r = rng(seed); }
  /** Yaprak kümesi: elipsoidin yüzeyine yakın, dışa bakan ama rastgele yatırılmış kartlar. */
  clump(c: THREE.Vector3, rad: THREE.Vector3, n: number, size: number, cell: [number, number], centre: THREE.Vector3, tint = 1) {
    const d = new THREE.Vector3(), p = new THREE.Vector3(), ax = new THREE.Vector3(), ay = new THREE.Vector3(), nn = new THREE.Vector3(), v = new THREE.Vector3();
    for (let i = 0; i < n; i++) {
      const y = 1 - 2 * (i + 0.5) / n, a = i * 2.39996 + this.r() * 0.5, q = Math.sqrt(1 - y * y);
      d.set(Math.cos(a) * q, y, Math.sin(a) * q); p.copy(d).multiply(rad).multiplyScalar(0.72 + this.r() * 0.22).add(c);
      nn.copy(d).add(v.set(this.r() - 0.5, this.r() - 0.5, this.r() - 0.5).multiplyScalar(0.9)).normalize();
      ax.set(0, 1, 0).cross(nn); if (ax.lengthSq() < 0.01) ax.set(1, 0, 0); ax.normalize(); ay.copy(nn).cross(ax);
      const t = this.r() * 6.283, cs = Math.cos(t), sn = Math.sin(t), s = size * (0.85 + this.r() * 0.35) / 2, b = this.pos.length / 3;
      for (const [u, w] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
        const k = u * cs - w * sn, m = u * sn + w * cs;
        v.copy(p).addScaledVector(ax, k * s).addScaledVector(ay, m * s); this.pos.push(v.x, v.y, v.z);
        const sh = tint * (0.76 + 0.3 * THREE.MathUtils.clamp((v.y - c.y) / rad.y * 0.5 + 0.55, 0, 1)); // tacın altı ve içi koyu
        v.sub(centre).normalize(); v.y += 0.25; v.normalize(); this.nor.push(v.x, v.y, v.z);
        this.uv.push((cell[0] + 0.5 + u * 0.49) / 2, (cell[1] + 0.5 + w * 0.49) / 2); this.col.push(sh, sh, sh);
      }
      this.idx.push(b, b + 1, b + 2, b, b + 2, b + 3);
    }
  }
  geometry() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2)); g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3)); g.setIndex(this.idx); return g;
  }
}
/** Kabuk dokulu dal/gövde. */
function limb(a: THREE.Vector3, b: THREE.Vector3, r0: number, r1: number, seg = 6) {
  const g = new THREE.CylinderGeometry(r1, r0, a.distanceTo(b), seg, 1, true), uv = g.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, 0.52 + uv.getX(i) * 0.46, 0.02 + uv.getY(i) * 0.46);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize())); g.translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2);
  g.setAttribute('color', new THREE.Float32BufferAttribute(new Float32Array(g.attributes.position.count * 3).fill(0.9), 3));
  return g;
}

export function treeGeometries(): THREE.BufferGeometry[] {
  const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z), LEAF: [number, number] = [0, 1], PINE: [number, number] = [1, 1];
  // çınar: gövdeden üç dal, üst üste üç yaprak kümesi
  const a = new Builder(11), ca = V(0, 4.3, 0);
  a.clump(V(0, 4.7, 0), V(2.0, 1.7, 2.0), 15, 2.5, LEAF, ca); a.clump(V(1.05, 3.8, 0.4), V(1.35, 1.1, 1.35), 7, 2.1, LEAF, ca, 0.95); a.clump(V(-0.9, 3.7, -0.6), V(1.4, 1.1, 1.4), 7, 2.1, LEAF, ca, 0.92);
  const plane = mergeGeometries([limb(V(0, -0.2, 0), V(0.05, 2.5, 0), 0.23, 0.16, 7), limb(V(0.05, 2.3, 0), V(1.0, 3.9, 0.4), 0.11, 0.05, 5), limb(V(0.05, 2.3, 0), V(-0.9, 3.9, -0.5), 0.11, 0.05, 5), limb(V(0.05, 2.4, 0), V(0.1, 4.7, 0.1), 0.13, 0.05, 5), a.geometry()])!;
  // kızılçam: uzun gövde, basık yastık yastık taç
  const b = new Builder(23), cb = V(0, 4.6, 0);
  b.clump(V(0.1, 6.3, 0), V(1.5, 0.8, 1.5), 9, 2.1, PINE, cb); b.clump(V(-0.75, 5.2, 0.35), V(1.5, 0.7, 1.4), 8, 2.0, PINE, cb, 0.92); b.clump(V(0.85, 4.4, -0.35), V(1.5, 0.65, 1.4), 8, 2.0, PINE, cb, 0.85);
  const pine = mergeGeometries([limb(V(0, -0.2, 0), V(0.15, 3.4, 0.05), 0.2, 0.15), limb(V(0.15, 3.4, 0.05), V(0.05, 6.2, 0), 0.15, 0.06), limb(V(0.12, 3.6, 0), V(0.9, 4.4, -0.3), 0.08, 0.04, 4), limb(V(0.1, 4.3, 0), V(-0.8, 5.2, 0.35), 0.08, 0.04, 4), b.geometry()])!;
  // servi: ince uzun
  const c = new Builder(37), cc = V(0, 3.6, 0);
  c.clump(V(0, 2.4, 0), V(0.72, 1.6, 0.72), 12, 1.35, PINE, V(0, 2.2, 0), 0.8); c.clump(V(0, 4.4, 0), V(0.6, 1.7, 0.6), 11, 1.2, PINE, cc, 0.85); c.clump(V(0, 6.2, 0), V(0.2, 0.7, 0.2), 6, 0.8, PINE, V(0, 5, 0), 0.9);
  const cypress = mergeGeometries([limb(V(0, -0.2, 0), V(0, 1.6, 0), 0.14, 0.11, 5), c.geometry()])!;
  // palmiye: hafif eğik gövde, aşağı kıvrılan dallar
  const p = new Builder(51), top = V(0.35, 5.6, 0);
  for (let i = 0; i < 15; i++) {
    const an = i * 2.39996, up = i < 6 ? 0.95 : i < 11 ? 0.45 : -0.05, len = 2.7, wd = 0.62, dx = Math.cos(an), dz = Math.sin(an), base = p.pos.length / 3;
    for (let k = 0; k <= 4; k++) {
      const t = k / 4, out = len * (t - 0.12 * t * t), y = top.y + up * len * t * 0.8 - 1.75 * t * t, sh = i < 11 ? 0.8 + 0.25 * t : 0.62;
      for (const s of [-1, 1]) { p.pos.push(top.x + dx * out - dz * wd * s, y - 0.16, top.z + dz * out + dx * wd * s); p.nor.push(dx * 0.35, 0.93, dz * 0.35); p.uv.push(0.25 + s * 0.235, 0.01 + t * 0.48); p.col.push(sh, sh, sh); }
      if (k) p.idx.push(base + k * 2 - 2, base + k * 2 - 1, base + k * 2, base + k * 2 - 1, base + k * 2 + 1, base + k * 2);
    }
  }
  const palm = mergeGeometries([limb(V(0, -0.2, 0), V(0.12, 2.8, 0), 0.22, 0.17), limb(V(0.12, 2.8, 0), V(0.35, 5.65, 0), 0.17, 0.15), p.geometry()])!;
  return [plane, pine, cypress, palm];
}

const TINTS = [['#ffffff', '#eef2d2', '#dfeccb', '#fff3cf'], ['#eef3e6', '#dfe8dc', '#ffffff', '#e6ecd2'], ['#d7e2d2', '#e6ecdc', '#cfdccb', '#e0e6d2'], ['#ffffff', '#f6f2dc', '#ecf2dc', '#fff6dc']].map(r => r.map(c => new THREE.Color(c)));
export const treeTint = (species: number, k: number) => TINTS[species][k];

/** Tek malzeme, tüm türler. Rüzgâr köşe gölgelendiricide; yapraklar iki yüzlü ama normal ters çevrilmez. */
export function treeMaterial(time: { value: number }): THREE.Material {
  const m = new THREE.MeshLambertMaterial({ map: atlas(), vertexColors: true, side: THREE.DoubleSide, alphaTest: 0.4, emissive: '#1c2612' });
  m.onBeforeCompile = sh => {
    sh.uniforms.uTime = time;
    sh.vertexShader = 'uniform float uTime;\n' + sh.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
      float wk = max(0., position.y - 1.6); vec2 wo = vec2(instanceMatrix[3].x, instanceMatrix[3].z);
      transformed.x += wk * .014 * sin(uTime * 1.3 + wo.x * .21 + wo.y * .13) + wk * .006 * sin(uTime * 3.7 + position.z * 2.1 + wo.x);
      transformed.z += wk * .011 * sin(uTime * 1.1 + wo.y * .19 + position.x);`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <alphatest_fragment>', 'if (vMapUv.x < .5 || vMapUv.y > .5) { float gz = vMapUv.y > .5 ? smoothstep(.12, .42, abs(dot(normalize(cross(dFdx(vViewPosition), dFdy(vViewPosition))), normalize(vViewPosition)))) : 1.; if (gz * diffuseColor.a * (1. + min(1.2, .35 * max(0., log2(max(length(dFdx(vMapUv)), length(dFdy(vMapUv))) * 512.)))) < .4) discard; } diffuseColor.a = 1.;')
      .replace('#include <normal_fragment_begin>', 'float faceDirection = 1.; vec3 normal = normalize(vNormal); vec3 nonPerturbedNormal = normal;');
  };
  return m;
}

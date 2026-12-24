// Gün/gece: oyuncu Gündüz / Akşam / Gece seçer, seçmezse her oturumda rastgele.
import { EN } from '../i18n';
import { rng } from './format';
// Seçilen saatten itibaren oyun saati gerçek zamanla akar; güneş konumu şehrin enlem/boylamından hesaplanır.
import * as THREE from 'three';
import { setEnv } from './env';

const DAY = new THREE.Color('#bfd8ef'), DUSK = new THREE.Color('#e9a873'), NIGHT = new THREE.Color('#0c1324');
const FOG_DAY = new THREE.Color('#d3dfe9'), FOG_NIGHT = new THREE.Color('#0e1528');
const SUN_DAY = new THREE.Color('#ffe9c4'), SUN_DUSK = new THREE.Color('#ffb070'), MOON = new THREE.Color('#9fb4ff');
const HEMI_DAY = new THREE.Color('#d6e8ff');
const RAD = Math.PI / 180;

/** Güneşin yüksekliği ve azimutu (radyan). NOAA'nın sadeleştirilmiş formülü, ±1° yeterli. */
export function sunPosition(date: Date, lat: number, lon: number) {
  const d = date.getTime() / 86400000 + 2440587.5 - 2451545.0;           // J2000'den gün
  const g = (357.529 + 0.98560028 * d) * RAD;                          // ortalama anomali
  const q = 280.459 + 0.98564736 * d;                                  // ortalama boylam
  const L = (q + 1.915 * Math.sin(g) + 0.020 * Math.sin(2 * g)) * RAD; // ekliptik boylam
  const e = (23.439 - 0.00000036 * d) * RAD;
  const ra = Math.atan2(Math.cos(e) * Math.sin(L), Math.cos(L));
  const dec = Math.asin(Math.sin(e) * Math.sin(L));
  const gmst = (18.697374558 + 24.06570982441908 * d) % 24;
  const ha = ((gmst * 15 + lon) * RAD) - ra;                           // saat açısı
  const la = lat * RAD;
  const el = Math.asin(Math.sin(la) * Math.sin(dec) + Math.cos(la) * Math.cos(dec) * Math.cos(ha));
  const az = Math.atan2(-Math.sin(ha), Math.tan(dec) * Math.cos(la) - Math.sin(la) * Math.cos(ha)); // kuzeyden doğuya
  return { el, az };
}

const ZEN_DAY = new THREE.Color('#4f8fd2'), ZEN_DUSK = new THREE.Color('#56649c'), ZEN_NIGHT = new THREE.Color('#050a18');
const CLOUD_DAY = new THREE.Color('#ffffff'), CLOUD_DUSK = new THREE.Color('#ffc39a'), CLOUD_NIGHT = new THREE.Color('#1a2338');

/** Bulut dokusu: döşenebilir, katmanlı yumuşak gürültü. */
function cloudTexture() {
  const N = 256, r = rng(81), v = new Float32Array(N * N);
  for (let o = 0, f = 4, amp = 0.55; o < 5; o++, f *= 2, amp *= 0.5) {
    const g = Float32Array.from({ length: f * f }, () => r());
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      const fx = x / N * f, fy = y / N * f, x0 = Math.floor(fx), y0 = Math.floor(fy), s = (t: number) => t * t * (3 - 2 * t), u = s(fx - x0), w = s(fy - y0);
      const at = (a: number, b: number) => g[(b % f) * f + (a % f)];
      v[y * N + x] += amp * ((at(x0, y0) * (1 - u) + at(x0 + 1, y0) * u) * (1 - w) + (at(x0, y0 + 1) * (1 - u) + at(x0 + 1, y0 + 1) * u) * w);
    }
  }
  const t = new THREE.DataTexture(Uint8Array.from(v, a => Math.max(0, Math.min(255, a * 240))), N, N, THREE.RedFormat);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.needsUpdate = true;
  return t;
}
/** Gökkubbe: ufukta sis rengi, tepede mavi, güneş parıltısı ve bulutlar. En son çizilir, yalnız boş kalan pikseller boyanır. */
function makeDome() {
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: { uHor: { value: new THREE.Color() }, uZen: { value: new THREE.Color() }, uGlow: { value: new THREE.Color() }, uCloud: { value: new THREE.Color() }, uSun: { value: new THREE.Vector3(0, 1, 0) }, uMap: { value: cloudTexture() } },
    vertexShader: 'varying vec3 vD; void main() { vD = position; vec4 p = projectionMatrix * vec4(mat3(viewMatrix) * position, 1.); gl_Position = p.xyww; }',
    fragmentShader: `uniform vec3 uHor, uZen, uGlow, uCloud, uSun; uniform sampler2D uMap; varying vec3 vD;
      void main() {
        vec3 d = normalize(vD); float h = max(d.y, 0.);
        vec3 c = mix(uHor, uZen, 1. - pow(1. - min(1., h * 1.35), 2.2));
        float s = max(dot(d, uSun), 0.); c += uGlow * (pow(s, 6.) * .12 + pow(s, 90.) * .35 + smoothstep(.9994, .9998, s) * 2.);
        vec2 p = d.xz / (h + .18); float n = texture2D(uMap, p * .11).r * .65 + texture2D(uMap, p * .31 + .37).r * .35;
        float k = smoothstep(.5, .72, n) * smoothstep(.04, .2, h);
        c = mix(c, uCloud * (1.02 - .22 * smoothstep(.6, .85, n)), k * .85);
        gl_FragColor = vec4(c, 1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }` });
  const m = new THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>(new THREE.SphereGeometry(10, 24, 12), mat); m.frustumCulled = false; m.renderOrder = 5;
  return m;
}

export type TimeMode = 'random' | 'day' | 'dusk' | 'night';
export const TIME_LABEL: Record<TimeMode, string> = EN ? { random: 'Random', day: 'Day', dusk: 'Dusk', night: 'Night' } : { random: 'Rastgele', day: 'Gündüz', dusk: 'Akşam', night: 'Gece' };

export class Sky {
  /** Yerel saat (0–24), gösterim ve günlük görevler için. */
  hour = 12;
  /** Test için saat kaydırma (N tuşu), saat cinsinden. */
  offsetH = 0;
  mode: TimeMode = 'random';
  /** oyun saatinin başladığı an (ms) ve gerçek başlangıç */
  private base = Date.now(); private t0 = Date.now();
  night = 0;
  readonly sunDir = new THREE.Vector3();
  private tmp = new THREE.Color();
  private dome: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private acc = 1;

  constructor(private scene: THREE.Scene, private hemi: THREE.HemisphereLight, private sun: THREE.DirectionalLight,
    private renderer: THREE.WebGLRenderer, private lat: number, private lon: number) { scene.add(this.dome = makeDome()); }

  /** Saat dilimini kur. random: gündüz %50, akşam %20, gece %30. */
  setMode(mode: TimeMode) {
    this.mode = mode;
    let m: TimeMode = mode;
    if (m === 'random') { const r = Math.random(); m = r < 0.5 ? 'day' : r < 0.7 ? 'dusk' : 'night'; }
    const d = new Date(); d.setMinutes(0, 0, 0);
    const at = (h: number) => { const t = new Date(d); t.setHours(0, 0, 0, 0); return t.getTime() + h * 3600_000; };
    if (m === 'day') this.base = at(10 + Math.random() * 5);
    else if (m === 'night') this.base = at(22.5 + Math.random() * 3);
    else {
      // akşam: bugün güneşin ufkun 2° üstünde olduğu an (mevsime göre değişir)
      let best = at(19), bd = 9;
      for (let h = 15; h <= 21; h += 1 / 30) { const e = sunPosition(new Date(at(h)), this.lat, this.lon).el / RAD; if (Math.abs(e - 2) < bd) { bd = Math.abs(e - 2); best = at(h); } }
      this.base = best;
    }
    this.t0 = Date.now(); this.offsetH = 0; this.acc = 1;
  }

  /** Gece tarifesi saatleri (22:00–06:00). */
  get nightTariff() { return this.hour >= 22 || this.hour < 6; }

  update(dt: number) {
    this.acc += dt;
    if (this.acc < 0.5) return; // ışık yarım saniyede bir güncellenir, gözle fark edilmez
    this.acc = 0;
    const now = new Date(this.base + (Date.now() - this.t0) + this.offsetH * 3600_000);
    this.hour = now.getHours() + now.getMinutes() / 60 + now.getSeconds() / 3600;
    const { el: elRad, az } = sunPosition(now, this.lat, this.lon);
    const el = Math.sin(elRad); // -1..1, eski eğrilerle aynı ölçek
    // sahne: x = doğu, -z = kuzey. Güneş ufkun altındaysa ay ışığı aynı yönden ama yukarıdan gelir.
    const h = Math.max(0.12, Math.abs(el));
    this.sunDir.set(Math.sin(az) * Math.cos(elRad), h, -Math.cos(az) * Math.cos(elRad)).normalize();
    const day = THREE.MathUtils.smoothstep(el, -0.1, 0.2);
    const dusk = Math.max(0, 1 - Math.abs(el) / 0.25) * (el > -0.15 ? 1 : 0);
    this.night = 1 - THREE.MathUtils.smoothstep(el, -0.17, 0.04);

    const sky = this.tmp.copy(NIGHT).lerp(DAY, day);
    sky.lerp(DUSK, dusk * 0.55);
    (this.scene.background as THREE.Color).copy(sky);
    (this.scene.fog as THREE.Fog).color.copy(FOG_NIGHT).lerp(FOG_DAY, day).lerp(DUSK, dusk * 0.65);

    const u = this.dome.material.uniforms;
    u.uHor.value.copy((this.scene.fog as THREE.Fog).color);
    u.uZen.value.copy(ZEN_NIGHT).lerp(ZEN_DAY, day).lerp(ZEN_DUSK, dusk * 0.6);
    u.uSun.value.copy(el > -0.04 ? this.sunDir : u.uSun.value.set(0, -1, 0));
    u.uGlow.value.copy(SUN_DUSK).lerp(SUN_DAY, THREE.MathUtils.smoothstep(el, 0, 0.35)).multiplyScalar(day);
    u.uCloud.value.copy(CLOUD_NIGHT).lerp(CLOUD_DAY, day).lerp(CLOUD_DUSK, dusk * 0.6);
    setEnv(this.night > 0.6 ? 'night' : dusk > 0.35 ? 'dusk' : 'day');

    this.hemi.intensity = 0.7 + 0.55 * day + 0.45 * dusk;
    this.hemi.color.set('#7f93c9').lerp(HEMI_DAY, day).lerp(DUSK, dusk * 0.45);
    if (el > -0.04) { this.sun.color.copy(SUN_DUSK).lerp(SUN_DAY, THREE.MathUtils.smoothstep(el, 0, 0.35)); this.sun.intensity = 2.6 * day + 0.9 * dusk; }
    else { this.sun.color.copy(MOON); this.sun.intensity = 0.35; }
    this.renderer.toneMappingExposure = 1.05 - this.night * 0.1 + dusk * 0.15;
  }

  get clock() {
    const h = Math.floor(this.hour), m = Math.floor((this.hour - h) * 60);
    return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
  }
}

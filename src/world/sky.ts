// Gün/gece: oyuncu Gündüz / Akşam / Gece seçer, seçmezse her oturumda rastgele.
import { EN } from '../i18n';
// Seçilen saatten itibaren oyun saati gerçek zamanla akar; güneş konumu şehrin enlem/boylamından hesaplanır.
import * as THREE from 'three';

const DAY = new THREE.Color('#bfd8ef'), DUSK = new THREE.Color('#e9a873'), NIGHT = new THREE.Color('#0c1324');
const FOG_DAY = new THREE.Color('#d3dfe9'), FOG_NIGHT = new THREE.Color('#0e1528');
const SUN_DAY = new THREE.Color('#fff0d8'), SUN_DUSK = new THREE.Color('#ffb070'), MOON = new THREE.Color('#9fb4ff');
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
  private acc = 1;

  constructor(private scene: THREE.Scene, private hemi: THREE.HemisphereLight, private sun: THREE.DirectionalLight,
    private renderer: THREE.WebGLRenderer, private lat: number, private lon: number) {}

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
    (this.scene.fog as THREE.Fog).color.copy(FOG_NIGHT).lerp(FOG_DAY, day).lerp(DUSK, dusk * 0.4);

    this.hemi.intensity = 0.3 + 0.95 * day;
    this.hemi.color.set(day > 0.5 ? '#d6e8ff' : '#7f93c9');
    if (el > -0.04) { this.sun.color.copy(SUN_DUSK).lerp(SUN_DAY, THREE.MathUtils.smoothstep(el, 0, 0.35)); this.sun.intensity = 2.6 * day; }
    else { this.sun.color.copy(MOON); this.sun.intensity = 0.35; }
    this.renderer.toneMappingExposure = 1.05 - this.night * 0.15;
  }

  get clock() {
    const h = Math.floor(this.hour), m = Math.floor((this.hour - h) * 60);
    return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
  }
}

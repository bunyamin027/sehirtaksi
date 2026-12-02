// Gün/gece döngüsü: güneş konumu, ışık şiddetleri, gök/sis rengi, gece oranı.
import * as THREE from 'three';

const DAY = new THREE.Color('#bfd8ef'), DUSK = new THREE.Color('#e9a873'), NIGHT = new THREE.Color('#0c1324');
const FOG_DAY = new THREE.Color('#d3dfe9'), FOG_NIGHT = new THREE.Color('#0e1528');
const SUN_DAY = new THREE.Color('#fff0d8'), SUN_DUSK = new THREE.Color('#ffb070'), MOON = new THREE.Color('#9fb4ff');

export class Sky {
  /** Saat (0–24). Gerçek 1 dakika = oyunda 1 saat. */
  hour = 17.5;
  speed = 1 / 60;
  night = 0;
  readonly sunDir = new THREE.Vector3();
  private tmp = new THREE.Color();

  constructor(private scene: THREE.Scene, private hemi: THREE.HemisphereLight, private sun: THREE.DirectionalLight, private renderer: THREE.WebGLRenderer) {}

  update(dt: number) {
    this.hour = (this.hour + dt * this.speed) % 24;
    // güneş: 6'da doğar, 18'de batar
    const a = ((this.hour - 6) / 12) * Math.PI;
    const el = Math.sin(a);                          // yükseklik (-1..1)
    this.sunDir.set(-Math.cos(a) * 0.8, Math.max(0.08, Math.abs(el)), 0.45).normalize();
    const day = THREE.MathUtils.smoothstep(el, -0.12, 0.25);
    const dusk = Math.max(0, 1 - Math.abs(el) / 0.3) * (el > -0.2 ? 1 : 0);
    this.night = 1 - THREE.MathUtils.smoothstep(el, -0.2, 0.05);

    const sky = this.tmp.copy(NIGHT).lerp(DAY, day);
    sky.lerp(DUSK, dusk * 0.55);
    (this.scene.background as THREE.Color).copy(sky);
    (this.scene.fog as THREE.Fog).color.copy(FOG_NIGHT).lerp(FOG_DAY, day).lerp(DUSK, dusk * 0.4);

    this.hemi.intensity = 0.3 + 0.95 * day;
    this.hemi.color.set(day > 0.5 ? '#d6e8ff' : '#7f93c9');
    if (el > -0.05) { this.sun.color.copy(SUN_DUSK).lerp(SUN_DAY, THREE.MathUtils.smoothstep(el, 0, 0.35)); this.sun.intensity = 2.6 * day; }
    else { this.sun.color.copy(MOON); this.sun.intensity = 0.35; }
    this.renderer.toneMappingExposure = 1.05 - this.night * 0.15;
  }

  get clock() {
    const h = Math.floor(this.hour), m = Math.floor((this.hour - h) * 60);
    return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
  }
}

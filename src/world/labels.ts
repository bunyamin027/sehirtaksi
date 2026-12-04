// Simge yapı etiketleri (üniversite, teknopark, müze, cami, park, havalimanı…) ve
// aracın bulunduğu mahalle/ilçe.
import * as THREE from 'three';
import { heightAt } from './terrain';
import { pointInPoly, type Manifest, type Poi } from './format';

export const POI_ICON: Record<string, { icon: string; color: string; weight: number }> = {
  havalimani: { icon: '✈️', color: '#2f80ed', weight: 0.35 },
  universite: { icon: '🎓', color: '#6c4fd8', weight: 0.45 },
  teknopark: { icon: '🔬', color: '#00a3a3', weight: 0.45 },
  muze: { icon: '🏛️', color: '#b5651d', weight: 0.45 },
  kale: { icon: '🏰', color: '#9c6b30', weight: 0.4 },
  stadyum: { icon: '🏟️', color: '#2e9e4f', weight: 0.5 },
  cami: { icon: '🕌', color: '#1f8a70', weight: 1.2 },
  park: { icon: '🌳', color: '#3a9d3a', weight: 1.1 },
  hastane: { icon: '🏥', color: '#e04646', weight: 0.8 },
  avm: { icon: '🛍️', color: '#d6408f', weight: 0.8 },
  carsi: { icon: '🧺', color: '#c27a1a', weight: 0.7 },
  istasyon: { icon: '🚉', color: '#4a5a6a', weight: 0.8 },
  otogar: { icon: '🚌', color: '#4a5a6a', weight: 0.7 },
  turistik: { icon: '⭐', color: '#c9a400', weight: 0.9 },
};
const MAX = 9, RANGE = 750;

export class LandmarkLabels {
  private pool: THREE.Sprite[] = [];
  private tex = new Map<string, THREE.CanvasTexture>();
  private cand: Poi[];
  private acc = 1;

  constructor(private scene: THREE.Scene, pois: Poi[]) {
    this.cand = pois.filter(p => POI_ICON[p.type]);
    for (let i = 0; i < MAX; i++) {
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ depthTest: false, transparent: true, sizeAttenuation: false, fog: false }));
      s.renderOrder = 10; s.visible = false; s.center.set(0.5, 0);
      scene.add(s); this.pool.push(s);
    }
  }

  private texture(p: Poi) {
    let t = this.tex.get(p.name);
    if (t) return t;
    const info = POI_ICON[p.type];
    const c = document.createElement('canvas'), g = c.getContext('2d')!;
    const name = p.name.length > 28 ? p.name.slice(0, 27) + '…' : p.name;
    g.font = '700 30px system-ui, -apple-system, sans-serif';
    const w = Math.ceil(g.measureText(name).width) + 96;
    c.width = w; c.height = 96;
    g.font = '700 30px system-ui, -apple-system, sans-serif';
    // kart + iğne
    g.fillStyle = 'rgba(21,22,26,.86)';
    g.beginPath(); g.roundRect(0, 0, w, 64, 32); g.fill();
    g.beginPath(); g.moveTo(w / 2 - 10, 63); g.lineTo(w / 2 + 10, 63); g.lineTo(w / 2, 90); g.fill();
    g.fillStyle = info.color; g.beginPath(); g.arc(32, 32, 26, 0, Math.PI * 2); g.fill();
    g.font = '28px system-ui, "Apple Color Emoji", sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText(info.icon, 32, 34);
    g.font = '700 30px system-ui, -apple-system, sans-serif'; g.textAlign = 'left'; g.fillStyle = '#fff';
    g.fillText(name, 70, 34);
    t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
    t.userData = { aspect: w / 96 };
    if (this.tex.size > 120) { const k = this.tex.keys().next().value!; this.tex.get(k)!.dispose(); this.tex.delete(k); }
    this.tex.set(p.name, t);
    return t;
  }

  /** Yarım saniyede bir yakındaki en önemli yapıları seç. Ölçek ekranda sabit. */
  update(dt: number, x: number, y: number, hidden: Set<string>) {
    this.acc += dt;
    if (this.acc < 0.5) return;
    this.acc = 0;
    const near = this.cand
      .map(p => ({ p, d: Math.hypot(p.x - x, p.y - y) }))
      .filter(o => o.d < RANGE && o.d > 18 && !hidden.has(o.p.name))
      .sort((a, b) => a.d * POI_ICON[a.p.type].weight - b.d * POI_ICON[b.p.type].weight)
      .slice(0, MAX);
    this.pool.forEach((s, i) => {
      const o = near[i];
      if (!o) { s.visible = false; return; }
      const t = this.texture(o.p), m = s.material;
      if (m.map !== t) { m.map = t; m.needsUpdate = true; }
      const k = THREE.MathUtils.clamp(1.15 - o.d / RANGE, 0.6, 1) * 0.1; // uzaktakiler biraz küçük
      s.scale.set(k * t.userData.aspect, k, 1);
      m.opacity = THREE.MathUtils.clamp((RANGE - o.d) / 150, 0, 1);
      const big = ['havalimani', 'universite', 'teknopark', 'stadyum', 'kale'].includes(o.p.type);
      s.position.set(o.p.x, heightAt(o.p.x, o.p.y) + (big ? 26 : 15), -o.p.y);
      s.visible = true;
    });
  }
}

/** Araç hangi mahallede/ilçede? Sınır çokgenleri (admin_level=6 ve mahalle noktaları). */
export class Locator {
  private polys: { name: string; pts: Float32Array; box: number[]; mahalle: boolean; area: number }[] = [];
  private acc = 1;
  mahalle = ''; ilce = '';

  constructor(private m: Manifest) {
    for (const d of m.districts ?? []) {
      const pts = new Float32Array(d.pts);
      let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9, a = 0;
      for (let i = 0; i < pts.length; i += 2) {
        x0 = Math.min(x0, pts[i]); x1 = Math.max(x1, pts[i]); y0 = Math.min(y0, pts[i + 1]); y1 = Math.max(y1, pts[i + 1]);
        const j = (i + 2) % pts.length; a += pts[i] * pts[j + 1] - pts[j] * pts[i + 1];
      }
      this.polys.push({ name: d.name, pts, box: [x0, y0, x1, y1], mahalle: /mahalle|mahalesi/i.test(d.name), area: Math.abs(a / 2) });
    }
    this.polys.sort((a, b) => a.area - b.area); // en küçük (en özel) sınır önce
  }

  /** Değiştiyse true döner. */
  update(dt: number, x: number, y: number): boolean {
    this.acc += dt;
    if (this.acc < 0.6) return false;
    this.acc = 0;
    const { mahalle: mah, ilce } = this.at(x, y);
    const changed = mah !== this.mahalle || ilce !== this.ilce;
    this.mahalle = mah; this.ilce = ilce;
    return changed;
  }

  /** Herhangi bir noktanın mahallesi/ilçesi (görev hedefini tarif etmek için). */
  at(x: number, y: number) {
    let mah = '', ilce = '';
    for (const p of this.polys) {
      if (x < p.box[0] || x > p.box[2] || y < p.box[1] || y > p.box[3]) continue;
      if (!pointInPoly(x, y, p.pts)) continue;
      if (p.mahalle && !mah) mah = p.name.replace(/\s*Mahalle(si)?$|\s*Mahalesi$/i, '');
      else if (!p.mahalle && !ilce) ilce = p.name;
      if (mah && ilce) break;
    }
    if (!mah) { // sınır yoksa en yakın mahalle/semt noktası
      let bd = 900;
      for (const p of this.m.places ?? []) { const d = Math.hypot(p.x - x, p.y - y); if (d < bd) { bd = d; mah = p.name; } }
    }
    return { mahalle: mah, ilce };
  }
}

// HUD: hız göstergesi + mini harita (önizlemedeki tasarım).
import type { Poi } from '../world/format';
import type { TileManager } from '../world/TileManager';
import { L } from '../i18n';

const MAJOR = new Set(['kale', 'muze', 'carsi', 'avm', 'otogar', 'hastane', 'universite', 'havalimani']);

export class Hud {
  private sp: CanvasRenderingContext2D;
  private mm: CanvasRenderingContext2D;
  private lastKmh = -1;
  private fpsEl = document.getElementById('fps')!;
  private frames = 0; private fpsT = performance.now();

  constructor(private pois: Poi[]) {
    this.sp = (document.getElementById('speedo') as HTMLCanvasElement).getContext('2d')!;
    this.mm = (document.getElementById('miniC') as HTMLCanvasElement).getContext('2d')!;
  }

  speed(kmh: number, fuel = 1, reverse = false) {
    const v = Math.round(kmh), f = Math.round(fuel * 100);
    const key = v * 1000 + f * 2 + (reverse ? 1 : 0);
    if (key === this.lastKmh) return;
    this.lastKmh = key;
    const g = this.sp; g.clearRect(0, 0, 250, 250);
    g.beginPath(); g.arc(125, 125, 118, 0, Math.PI * 2); g.fillStyle = 'rgba(18,20,26,.86)'; g.fill();
    const a0 = Math.PI * 0.75, a1 = Math.PI * 2.25;
    g.lineWidth = 14; g.lineCap = 'round';
    g.beginPath(); g.arc(125, 125, 92, a0, a1); g.strokeStyle = 'rgba(255,255,255,.12)'; g.stroke();
    if (v > 0) { g.beginPath(); g.arc(125, 125, 92, a0, a0 + (a1 - a0) * Math.min(1, v / 140)); g.strokeStyle = '#f7c600'; g.stroke(); }
    g.fillStyle = '#fff'; g.font = '800 72px system-ui, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText(String(v), 125, 112);
    g.font = '700 22px system-ui, sans-serif'; g.fillStyle = reverse ? '#ff5a4f' : 'rgba(255,255,255,.6)';
    g.fillText(reverse ? L('GERİ', 'REV') : L('km/sa', 'km/h'), 125, 154);
    // yakıt çubuğu
    const low = fuel < 0.15;
    g.fillStyle = 'rgba(255,255,255,.14)'; g.beginPath(); g.roundRect(98, 190, 78, 14, 7); g.fill();
    g.fillStyle = low ? '#ff5a4f' : '#3ccf7a'; g.beginPath(); g.roundRect(98, 190, Math.max(8, 78 * fuel), 14, 7); g.fill();
    g.font = '20px system-ui, "Apple Color Emoji", sans-serif'; g.fillText('⛽', 83, 198);
  }

  /** Araç yönü yukarı bakan mini harita. x,y paket koordinatı; heading radyan (doğudan CCW). */
  minimap(tiles: TileManager, x: number, y: number, heading: number, route?: number[] | null, target?: { x: number; y: number; color: string } | null) {
    const g = this.mm, S = 280, R = 140, sc = 0.55, range = 300;
    g.save();
    g.fillStyle = '#e8e2d6'; g.fillRect(0, 0, S, S);
    g.translate(R, R + 40);
    g.rotate(heading - Math.PI / 2);
    g.scale(sc, -sc);  // paket y kuzey → ekran yukarı
    g.translate(-x, -y);
    g.lineCap = 'round';
    for (const pass of [0, 1]) {
      tiles.forEachSegment(x, y, range, (ax, ay, bx, by, hw, cls) => {
        if ((cls <= 4) !== (pass === 1)) return;
        g.strokeStyle = cls <= 4 ? '#ffd98a' : '#ffffff';
        g.lineWidth = Math.max(hw * 2, 4);
        g.beginPath(); g.moveTo(ax, ay); g.lineTo(bx, by); g.stroke();
      });
    }
    for (const p of this.pois) {
      if (!MAJOR.has(p.type) || Math.abs(p.x - x) > range || Math.abs(p.y - y) > range) continue;
      g.fillStyle = p.type === 'kale' ? '#c9b28a' : '#3ccf7a';
      g.beginPath(); g.arc(p.x, p.y, p.type === 'kale' ? 60 : 9, 0, Math.PI * 2); g.fill();
    }
    if (route && route.length >= 4) {
      g.strokeStyle = '#f7c600'; g.lineWidth = 9; g.lineJoin = 'round';
      g.beginPath(); g.moveTo(x, y);
      for (let i = 0; i < route.length; i += 2) g.lineTo(route[i], route[i + 1]);
      g.stroke();
    }
    g.restore();
    if (target) {
      // hedef: harita içindeyse nokta, dışındaysa kenarda ok
      const rel = Math.atan2(target.y - y, target.x - x) - heading; // + = sol
      const d = Math.hypot(target.x - x, target.y - y) * sc;
      let cx = R - Math.sin(rel) * d, cy = R + 40 - Math.cos(rel) * d;
      const ox = cx - R, oy = cy - R, od = Math.hypot(ox, oy), lim = R - 20;
      if (od > lim) { cx = R + ox / od * lim; cy = R + oy / od * lim; }
      g.fillStyle = target.color; g.strokeStyle = '#15161a'; g.lineWidth = 3;
      g.beginPath(); g.arc(cx, cy, 11, 0, Math.PI * 2); g.fill(); g.stroke();
    }
    g.fillStyle = '#15161a'; g.beginPath(); g.moveTo(R, R + 40 - 16); g.lineTo(R - 11, R + 40 + 12); g.lineTo(R + 11, R + 40 + 12); g.closePath(); g.fill();
    g.strokeStyle = '#f7c600'; g.lineWidth = 3; g.stroke();
  }

  tick(extra: string) {
    this.frames++;
    const now = performance.now();
    if (now - this.fpsT > 500) {
      this.fpsEl.textContent = `${Math.round(this.frames * 1000 / (now - this.fpsT))} FPS · ${extra}`;
      this.frames = 0; this.fpsT = now;
    }
  }
}

// Yakıt: 50 litrelik depo ≈ 500 km (10 L/100 km). Sert gaz daha çok, rölanti az yakar.
// Azalınca en yakın benzinliğe yol tarifi; benzinlikte durunca depo doldurulur.
import type { Car } from '../car/physics';

export const TANK_L = 50;
export const RANGE_KM = 500;                 // tam depo ortalama menzil
export const PRICE_PER_L = 47.5;             // ₺/L (benzin, yaklaşık)
const L_PER_M = TANK_L / (RANGE_KM * 1000);  // ortalama sürüşte metre başına litre
const IDLE_L_PER_S = 0.8 / 3600;             // rölanti: ~0,8 L/sa
export const LOW = 0.15;                     // %15 altı: uyarı + yol tarifi
const RESERVE_SPEED = 4;                     // yakıt bitince "yedek": en fazla ~15 km/sa

export interface FuelStation { name: string; x: number; y: number; node: number }

export class Fuel {
  constructor(private car: Car, private get: () => number, private set: (l: number) => void) {}

  get liters() { return this.get(); }
  get ratio() { return this.get() / TANK_L; }
  get rangeKm() { return this.get() / TANK_L * RANGE_KM; }
  get empty() { return this.get() <= 0.001; }

  /** Her fizik adımından sonra: gidilen yola ve gaza göre yak. */
  burn(dt: number, throttle: number) {
    const v = Math.abs(this.car.speed);
    const load = 0.55 + 0.9 * throttle;        // hafif gazla ~%35 tasarruf, sert gazla ~%45 fazla
    const used = v * dt * L_PER_M * load + IDLE_L_PER_S * dt;
    this.set(Math.max(0, this.get() - used));
    this.car.speedCap = this.empty ? RESERVE_SPEED : Infinity;
  }

  /** Depoyu doldurmak için gereken litre ve tutar (paraya göre kısmi dolum). */
  quote(money: number) {
    const need = TANK_L - this.get();
    const affordable = Math.min(need, money / PRICE_PER_L);
    return { need, liters: affordable, cost: Math.round(affordable * PRICE_PER_L) };
  }

  add(l: number) { this.set(Math.min(TANK_L, this.get() + l)); this.car.speedCap = Infinity; }
}

export function nearestStation(list: FuelStation[], x: number, y: number) {
  let best: FuelStation | null = null, bd = Infinity;
  for (const s of list) { const d = Math.hypot(s.x - x, s.y - y); if (d < bd) { bd = d; best = s; } }
  return best ? { station: best, dist: bd } : null;
}

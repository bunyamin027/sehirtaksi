// Garaj kataloğu: taksiler, boyalar, kaplamalar, yükseltmeler. Fiyatlar oyun parası (₺).

export interface CarStats { speed: number; accel: number; brake: number; steer: number }
export interface CarDims { l: number; w: number; h: number; cabL: number; cabH: number }
export interface CarModel {
  id: string; name: string; desc: string; price: number;
  iap?: string;            // yalnız gerçek satın alma ile açılır
  level?: number;          // gereken seviye
  dims: CarDims; stats: CarStats;
  perk?: 'tough' | 'vip';  // tough: çarpma cezası toleransı ×2; vip: VIP işlerde +%20
}

export const CARS: CarModel[] = [
  { id: 'klasik', name: 'Klasik Taksi', desc: 'Güvenilir sarı sedan. Her işi görür.', price: 0,
    dims: { l: 4.5, w: 1.85, h: 0.75, cabL: 2.3, cabH: 0.62 }, stats: { speed: 1, accel: 1, brake: 1, steer: 1 } },
  { id: 'sahin', name: 'Şahin 1.6', desc: 'Kısa ve çevik. Dar sokakların ustası.', price: 6000, level: 2,
    dims: { l: 4.2, w: 1.7, h: 0.7, cabL: 2.0, cabH: 0.6 }, stats: { speed: 0.95, accel: 1.05, brake: 0.95, steer: 1.2 } },
  { id: 'van', name: 'Dolmuş Van', desc: 'Geniş ve sağlam: çarpmalar daha az yıldız götürür.', price: 15000, level: 4, perk: 'tough',
    dims: { l: 4.9, w: 1.95, h: 1.05, cabL: 3.3, cabH: 0.75 }, stats: { speed: 0.92, accel: 0.9, brake: 1.0, steer: 0.9 } },
  { id: 'elektrik', name: 'Elektrikli', desc: 'Sessiz ve hızlı kalkış.', price: 40000, level: 7,
    dims: { l: 4.6, w: 1.85, h: 0.72, cabL: 2.5, cabH: 0.6 }, stats: { speed: 1.1, accel: 1.35, brake: 1.1, steer: 1.05 } },
  { id: 'vip', name: 'VIP Siyah', desc: 'Lüks sedan. VIP işlerde %20 fazla kazanç.', price: 0, iap: 'vip_taxi', perk: 'vip',
    dims: { l: 4.9, w: 1.9, h: 0.75, cabL: 2.6, cabH: 0.6 }, stats: { speed: 1.15, accel: 1.2, brake: 1.2, steer: 1.1 } },
];

export interface Paint { id: string; name: string; hex: string; price: number }
export const PAINTS: Paint[] = [
  { id: 'sari', name: 'Taksi Sarısı', hex: '#f5c400', price: 0 },
  { id: 'beyaz', name: 'Beyaz', hex: '#efefef', price: 500 },
  { id: 'kirmizi', name: 'Kırmızı', hex: '#c0262b', price: 1000 },
  { id: 'mavi', name: 'Lacivert', hex: '#1f3f73', price: 1000 },
  { id: 'turuncu', name: 'Turuncu', hex: '#f07c1b', price: 1500 },
  { id: 'yesil', name: 'Fıstık Yeşili', hex: '#7ea83a', price: 1500 },
  { id: 'siyah', name: 'Gece Siyahı', hex: '#1b1c20', price: 2500 },
];

export interface Wrap { id: string; name: string; price: number }
export const WRAPS: Wrap[] = [
  { id: 'dama', name: 'Dama şerit', price: 0 },
  { id: 'duz', name: 'Düz', price: 0 },
  { id: 'cift', name: 'Çift şerit', price: 800 },
  { id: 'antep', name: '“ANTEP” yazısı', price: 2000 },
];

export const UPGRADES = {
  engine: { name: 'Motor', desc: 'Her seviye: +%6 azami hız, +%10 hızlanma', costs: [1500, 4000, 9000] },
  brake: { name: 'Fren', desc: 'Her seviye: +%15 fren gücü', costs: [1000, 3000, 7000] },
} as const;
export type UpgradeKind = keyof typeof UPGRADES;

/** Model + yükseltmeler → fizik çarpanları. */
export function effectiveStats(model: CarModel, up: { engine: number; brake: number }): CarStats {
  return {
    speed: model.stats.speed * (1 + 0.06 * up.engine),
    accel: model.stats.accel * (1 + 0.1 * up.engine),
    brake: model.stats.brake * (1 + 0.15 * up.brake),
    steer: model.stats.steer,
  };
}

/** Mağaza ürünleri (gerçek para). Fiyatlar mağazadan gelir; buradakiler test modu içindir. */
export const PRODUCTS = [
  { id: 'coins_small', title: '₺5.000 oyun parası', kind: 'consumable', amount: 5000, testPrice: '29,99 TL' },
  { id: 'coins_large', title: '₺30.000 oyun parası', kind: 'consumable', amount: 30000, testPrice: '99,99 TL' },
  { id: 'no_ads', title: 'Reklamsız', kind: 'non_consumable', desc: 'Reklam izlemeden 2× ödüller', testPrice: '79,99 TL' },
  { id: 'vip_taxi', title: 'VIP Siyah Taksi', kind: 'non_consumable', desc: 'Özel taksi + VIP işlerde %20', testPrice: '59,99 TL' },
] as const;
export type ProductId = (typeof PRODUCTS)[number]['id'];

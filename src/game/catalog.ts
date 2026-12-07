// Garaj kataloğu: taksiler, boyalar, kaplamalar, yükseltmeler. Fiyatlar oyun parası (₺).

export interface CarStats { speed: number; accel: number; brake: number; steer: number }
export type BodyStyle = 'sahin' | 'sedan' | 'hatch' | 'wagon' | 'van' | 'suv' | 'retro';
export interface CarDims { l: number; w: number; h: number; cabL: number; cabH: number; style?: BodyStyle }
export interface CarModel {
  id: string; name: string; desc: string; price: number;
  iap?: string;            // yalnız gerçek satın alma ile açılır
  level?: number;          // gereken seviye
  dims: CarDims; stats: CarStats;
  glb?: string;            // gerçekçi model (public/models/cars/<glb>.glb)
  offroad?: boolean;       // yol dışında yavaşlamaz
  perk?: 'tough' | 'vip';  // tough: çarpma cezası toleransı ×2; vip: VIP işlerde +%20
}

export const CARS: CarModel[] = [
  // (id'ler kayıtlarla uyumlu kalsın diye değişmedi: 'sahin' artık hatchback yuvası)
  { id: 'klasik', name: 'Şahin Taksi', desc: "Türkiye'nin klasik sarı taksisi. Köşeli, sağlam, her işi görür.", price: 0,
    dims: { l: 4.35, w: 1.7, h: 0.72, cabL: 2.0, cabH: 0.66, style: 'sahin' }, stats: { speed: 1, accel: 1, brake: 1, steer: 1 } },
  { id: 'sahin', name: 'Mini Hatchback', desc: 'Kısa ve çevik. Dar sokakların ustası.', price: 48000, level: 2,
    dims: { l: 3.9, w: 1.68, h: 0.72, cabL: 2.0, cabH: 0.68, style: 'hatch' }, stats: { speed: 0.95, accel: 1.08, brake: 1.0, steer: 1.25 } },
  { id: 'retro', name: 'Retro 70\'ler', desc: 'Kromlu, uzun burunlu nostalji. Turistler bayılır.', price: 72000, level: 3,
    dims: { l: 4.6, w: 1.75, h: 0.7, cabL: 2.1, cabH: 0.62, style: 'retro' }, stats: { speed: 0.98, accel: 0.95, brake: 0.95, steer: 1.0 } },
  { id: 'vagon', name: 'Station Vagon', desc: 'Uzun tavan, kocaman bagaj. Havalimanı işlerinin favorisi.', price: 88000, level: 3,
    dims: { l: 4.6, w: 1.78, h: 0.74, cabL: 2.6, cabH: 0.66, style: 'wagon' }, stats: { speed: 1.02, accel: 0.98, brake: 1.0, steer: 1.0 } },
  { id: 'van', name: 'Dolmuş Van', desc: 'Geniş ve sağlam: çarpmalar daha az yıldız götürür.', price: 120000, level: 4, perk: 'tough',
    dims: { l: 4.9, w: 1.95, h: 1.05, cabL: 3.3, cabH: 0.8, style: 'van' }, stats: { speed: 0.92, accel: 0.9, brake: 1.0, steer: 0.9 } },
  { id: 'suv', name: 'SUV Taksi', desc: 'Yüksek ve güçlü: kaldırımda, toprakta yavaşlamaz; çarpmalar daha az yıldız götürür.', price: 192000, level: 5, perk: 'tough', offroad: true,
    dims: { l: 4.6, w: 1.9, h: 0.9, cabL: 2.5, cabH: 0.68, style: 'suv' }, stats: { speed: 1.05, accel: 1.1, brake: 1.05, steer: 0.95 } },
  { id: 'elektrik', name: 'Elektrikli', desc: 'Sessiz ve hızlı kalkış.', price: 320000, level: 7, glb: 'elektrik',
    dims: { l: 4.6, w: 1.85, h: 0.72, cabL: 2.5, cabH: 0.6, style: 'sedan' }, stats: { speed: 1.1, accel: 1.35, brake: 1.1, steer: 1.05 } },
  { id: 'vip', name: 'VIP Siyah', desc: 'Lüks sedan. VIP işlerde %20 fazla kazanç.', price: 0, iap: 'vip_taxi', perk: 'vip', glb: 'luks',
    dims: { l: 4.9, w: 1.9, h: 0.75, cabL: 2.6, cabH: 0.6, style: 'sedan' }, stats: { speed: 1.15, accel: 1.2, brake: 1.2, steer: 1.1 } },
];

export interface Paint { id: string; name: string; hex: string; price: number }
export const PAINTS: Paint[] = [
  { id: 'sari', name: 'Taksi Sarısı', hex: '#f5c400', price: 0 },
  { id: 'beyaz', name: 'Beyaz', hex: '#efefef', price: 4000 },
  { id: 'kirmizi', name: 'Kırmızı', hex: '#c0262b', price: 8000 },
  { id: 'mavi', name: 'Lacivert', hex: '#1f3f73', price: 8000 },
  { id: 'turuncu', name: 'Turuncu', hex: '#f07c1b', price: 12000 },
  { id: 'yesil', name: 'Fıstık Yeşili', hex: '#7ea83a', price: 12000 },
  { id: 'siyah', name: 'Gece Siyahı', hex: '#1b1c20', price: 20000 },
];

export interface Wrap { id: string; name: string; price: number }
export const WRAPS: Wrap[] = [
  { id: 'dama', name: 'Dama şerit', price: 0 },
  { id: 'duz', name: 'Düz', price: 0 },
  { id: 'cift', name: 'Çift şerit', price: 6400 },
  { id: 'antep', name: '“ANTEP” yazısı', price: 16000 },
];

export const UPGRADES = {
  engine: { name: 'Motor', desc: 'Her seviye: +%6 azami hız, +%10 hızlanma', costs: [12000, 32000, 72000] },
  brake: { name: 'Fren', desc: 'Her seviye: +%15 fren gücü', costs: [8000, 24000, 56000] },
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
  { id: 'coins_small', title: '₺40.000 oyun parası', kind: 'consumable', amount: 40000, testPrice: '29,99 TL' },
  { id: 'coins_medium', title: '₺100.000 oyun parası', kind: 'consumable', amount: 100000, testPrice: '59,99 TL' },
  { id: 'coins_large', title: '₺250.000 oyun parası', kind: 'consumable', amount: 250000, testPrice: '99,99 TL' },
  { id: 'no_ads', title: 'Reklamsız', kind: 'non_consumable', desc: 'Reklam izlemeden 2× ödüller', testPrice: '79,99 TL' },
  { id: 'vip_taxi', title: 'VIP Siyah Taksi', kind: 'non_consumable', desc: 'Özel taksi + VIP işlerde %20', testPrice: '59,99 TL' },
  { id: 'starter_pack', title: 'Başlangıç Paketi', kind: 'non_consumable', amount: 100000, desc: 'VIP Siyah Taksi + ₺100.000 + reklamsız · tek seferlik', testPrice: '89,99 TL' },
] as const;
export type ProductId = (typeof PRODUCTS)[number]['id'];

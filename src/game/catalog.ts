// Garaj kataloğu: taksiler, boyalar, kaplamalar, yükseltmeler. Fiyatlar oyun parası (₺).
import { L } from '../i18n';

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
  { id: 'klasik', name: L('Şahin Taksi', 'Classic Cab'), desc: L("Türkiye'nin klasik sarı taksisi. Köşeli, sağlam, her işi görür.", "Türkiye's classic yellow cab. Boxy, tough, does every job."), price: 0,
    dims: { l: 4.35, w: 1.7, h: 0.72, cabL: 2.0, cabH: 0.66, style: 'sahin' }, stats: { speed: 1, accel: 1, brake: 1, steer: 1 } },
  { id: 'sahin', name: 'Mini Hatchback', desc: L('Kısa ve çevik. Dar sokakların ustası.', 'Short and nimble. Master of narrow streets.'), price: 48000, level: 2,
    dims: { l: 3.9, w: 1.68, h: 0.72, cabL: 2.0, cabH: 0.68, style: 'hatch' }, stats: { speed: 0.95, accel: 1.08, brake: 1.0, steer: 1.25 } },
  { id: 'retro', name: L('Retro 70\'ler', 'Retro 70s'), desc: L('Kromlu, uzun burunlu nostalji. Turistler bayılır.', 'Chrome, long-nosed nostalgia. Tourists love it.'), price: 72000, level: 3,
    dims: { l: 4.6, w: 1.75, h: 0.7, cabL: 2.1, cabH: 0.62, style: 'retro' }, stats: { speed: 0.98, accel: 0.95, brake: 0.95, steer: 1.0 } },
  { id: 'vagon', name: L('Station Vagon', 'Station Wagon'), desc: L('Uzun tavan, kocaman bagaj. Havalimanı işlerinin favorisi.', 'Long roof, huge trunk. The airport-run favorite.'), price: 88000, level: 3,
    dims: { l: 4.6, w: 1.78, h: 0.74, cabL: 2.6, cabH: 0.66, style: 'wagon' }, stats: { speed: 1.02, accel: 0.98, brake: 1.0, steer: 1.0 } },
  { id: 'van', name: L('Dolmuş Van', 'Shuttle Van'), desc: L('Geniş ve sağlam: çarpmalar daha az yıldız götürür.', 'Wide and sturdy: crashes cost fewer stars.'), price: 120000, level: 4, perk: 'tough',
    dims: { l: 4.9, w: 1.95, h: 1.05, cabL: 3.3, cabH: 0.8, style: 'van' }, stats: { speed: 0.92, accel: 0.9, brake: 1.0, steer: 0.9 } },
  { id: 'suv', name: L('SUV Taksi', 'SUV Cab'), desc: L('Yüksek ve güçlü: kaldırımda, toprakta yavaşlamaz; çarpmalar daha az yıldız götürür.', "Tall and strong: doesn't slow down off-road; crashes cost fewer stars."), price: 192000, level: 5, perk: 'tough', offroad: true,
    dims: { l: 4.6, w: 1.9, h: 0.9, cabL: 2.5, cabH: 0.68, style: 'suv' }, stats: { speed: 1.05, accel: 1.1, brake: 1.05, steer: 0.95 } },
  { id: 'elektrik', name: L('Elektrikli', 'Electric'), desc: L('Sessiz ve hızlı kalkış.', 'Silent, quick off the line.'), price: 320000, level: 7, glb: 'elektrik',
    dims: { l: 4.6, w: 1.85, h: 0.72, cabL: 2.5, cabH: 0.6, style: 'sedan' }, stats: { speed: 1.1, accel: 1.35, brake: 1.1, steer: 1.05 } },
  { id: 'vip', name: L('VIP Siyah', 'VIP Black'), desc: L('Lüks sedan. VIP işlerde %20 fazla kazanç.', 'Luxury sedan. +20% earnings on VIP jobs.'), price: 0, iap: 'vip_taxi', perk: 'vip', glb: 'luks',
    dims: { l: 4.9, w: 1.9, h: 0.75, cabL: 2.6, cabH: 0.6, style: 'sedan' }, stats: { speed: 1.15, accel: 1.2, brake: 1.2, steer: 1.1 } },
];

export interface Paint { id: string; name: string; hex: string; price: number }
export const PAINTS: Paint[] = [
  { id: 'sari', name: L('Taksi Sarısı', 'Taxi Yellow'), hex: '#f5b400', price: 0 },
  { id: 'beyaz', name: L('Beyaz', 'White'), hex: '#efefef', price: 4000 },
  { id: 'kirmizi', name: L('Kırmızı', 'Red'), hex: '#c0262b', price: 8000 },
  { id: 'mavi', name: L('Lacivert', 'Navy'), hex: '#1f3f73', price: 8000 },
  { id: 'turuncu', name: L('Turuncu', 'Orange'), hex: '#f07c1b', price: 12000 },
  { id: 'yesil', name: L('Fıstık Yeşili', 'Pistachio Green'), hex: '#7ea83a', price: 12000 },
  { id: 'siyah', name: L('Gece Siyahı', 'Night Black'), hex: '#1b1c20', price: 20000 },
];

export interface Wrap { id: string; name: string; price: number }
export const WRAPS: Wrap[] = [
  { id: 'dama', name: L('Dama şerit', 'Checker stripe'), price: 0 },
  { id: 'duz', name: L('Düz', 'Plain'), price: 0 },
  { id: 'cift', name: L('Çift şerit', 'Double stripe'), price: 6400 },
  { id: 'antep', name: L('“ANTEP” yazısı', '“ANTEP” lettering'), price: 16000 },
];

export const UPGRADES = {
  engine: { name: L('Motor', 'Engine'), desc: L('Her seviye: +%6 azami hız, +%10 hızlanma', 'Each level: +6% top speed, +10% acceleration'), costs: [12000, 32000, 72000] },
  brake: { name: L('Fren', 'Brakes'), desc: L('Her seviye: +%15 fren gücü', 'Each level: +15% braking'), costs: [8000, 24000, 56000] },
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
  { id: 'coins_small', title: L('₺40.000 oyun parası', '₺40,000 game cash'), kind: 'consumable', amount: 40000, testPrice: '29,99 TL' },
  { id: 'coins_medium', title: L('₺100.000 oyun parası', '₺100,000 game cash'), kind: 'consumable', amount: 100000, testPrice: '49,99 TL' },
  { id: 'coins_large', title: L('₺250.000 oyun parası', '₺250,000 game cash'), kind: 'consumable', amount: 250000, testPrice: '99,99 TL' },
  { id: 'no_ads', title: L('Reklamsız', 'No Ads'), kind: 'non_consumable', desc: L('Reklam izlemeden 2× ödüller', '2× rewards without watching ads'), testPrice: '79,99 TL' },
  { id: 'vip_taxi', title: L('VIP Siyah Taksi', 'VIP Black Cab'), kind: 'non_consumable', desc: L('Özel taksi + VIP işlerde %20', 'Exclusive cab + 20% on VIP jobs'), testPrice: '49,99 TL' },
  { id: 'starter_pack', title: L('Başlangıç Paketi', 'Starter Pack'), kind: 'non_consumable', amount: 100000, desc: L('VIP Siyah Taksi + ₺100.000 + reklamsız · tek seferlik', 'VIP Black Cab + ₺100,000 + no ads · one-time'), testPrice: '79,99 TL' },
] as const;
export type ProductId = (typeof PRODUCTS)[number]['id'];

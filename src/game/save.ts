// Oyuncu kaydı. Şimdilik localStorage; Faz 6'da Capacitor Preferences'a taşınacak (aynı arayüz).
import type { DailyState } from './daily';
import { Capacitor } from '@capacitor/core';
import { Preferences } from '@capacitor/preferences';

export interface SaveData {
  money: number; xp: number; trips: number; bestStreak: number; stars: number;
  // garaj
  car: string; ownedCars: string[];
  paint: string; ownedPaints: string[];
  wrap: string; ownedWraps: string[];
  upgrades: Record<string, { engine: number; brake: number }>;
  noAds: boolean;
  // günlük
  lastLogin: string; loginStreak: number; loginClaimed: string;
  daily: DailyState | null;
  totalKm: number;
  fuel: number;          // depodaki litre
}

const KEY = 'sehir-taksi-save-v1';
const DEFAULT: SaveData = {
  money: 0, xp: 0, trips: 0, bestStreak: 0, stars: 0,
  car: 'klasik', ownedCars: ['klasik'], paint: 'sari', ownedPaints: ['sari'], wrap: 'dama', ownedWraps: ['dama', 'duz'],
  upgrades: {}, noAds: false,
  lastLogin: '', loginStreak: 0, loginClaimed: '', daily: null, totalKm: 0, fuel: 24,
};

export function load(): SaveData {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) return { ...DEFAULT, ...JSON.parse(raw) };
  } catch { /* gizli pencere vb. */ }
  return structuredClone(DEFAULT);
}

export function save(d: SaveData) {
  const raw = JSON.stringify(d);
  try { localStorage.setItem(KEY, raw); } catch { /* yok say */ }
  // telefonda kalıcı depo: iOS WebView'ın localStorage'ı yer darlığında silinebilir
  if (Capacitor.isNativePlatform()) Preferences.set({ key: KEY, value: raw }).catch(() => {});
}

/** Açılışta bir kez: telefondaki kalıcı kaydı localStorage'a getir (load() senkron kalabilsin). */
export async function initStorage() {
  if (!Capacitor.isNativePlatform()) return;
  try {
    const { value } = await Preferences.get({ key: KEY });
    if (value) localStorage.setItem(KEY, value);
  } catch { /* yok say */ }
}

export function upgradesOf(d: SaveData, car = d.car) { return d.upgrades[car] ?? { engine: 0, brake: 0 }; }

/** Seviye: her seviye bir öncekinden biraz daha fazla XP ister. */
export function levelOf(xp: number) {
  let lvl = 1, need = 100, rest = xp;
  while (rest >= need) { rest -= need; lvl++; need = Math.round(need * 1.25); }
  return { level: lvl, progress: rest / need, need };
}

/** Yerel tarih anahtarı (YYYY-AA-GG). */
export function today(d = new Date()) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

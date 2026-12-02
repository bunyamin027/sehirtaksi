// Oyuncu kaydı. Şimdilik localStorage; Faz 6'da Capacitor Preferences'a taşınacak (aynı arayüz).
export interface SaveData { money: number; xp: number; trips: number; bestStreak: number; stars: number }

const KEY = 'sehir-taksi-save-v1';
const DEFAULT: SaveData = { money: 0, xp: 0, trips: 0, bestStreak: 0, stars: 0 };

export function load(): SaveData {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) return { ...DEFAULT, ...JSON.parse(raw) };
  } catch { /* gizli pencere vb. */ }
  return { ...DEFAULT };
}

export function save(d: SaveData) {
  try { localStorage.setItem(KEY, JSON.stringify(d)); } catch { /* yok say */ }
}

/** Seviye: her seviye bir öncekinden biraz daha fazla XP ister. */
export function levelOf(xp: number) {
  let lvl = 1, need = 100, rest = xp;
  while (rest >= need) { rest -= need; lvl++; need = Math.round(need * 1.25); }
  return { level: lvl, progress: rest / need, need };
}

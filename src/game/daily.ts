// Günlük görevler ve giriş serisi.
import { rng } from '../world/format';
import { today, type SaveData } from './save';
import type { JobType } from './missions';
import { L, num } from '../i18n';

export type TaskKind = 'trips' | 'stars3' | 'vip' | 'acil' | 'km' | 'earn' | 'airport' | 'night';
export interface Task { kind: TaskKind; goal: number; progress: number; reward: number; claimed: boolean }
export interface DailyState { date: string; tasks: Task[] }

const POOL: { kind: TaskKind; goal: [number, number]; reward: number; text: (g: number) => string }[] = [
  { kind: 'trips', goal: [3, 6], reward: 3000, text: g => L(`${g} yolculuk tamamla`, `Complete ${g} rides`) },
  { kind: 'stars3', goal: [2, 4], reward: 4000, text: g => L(`${g} tane 3 yıldızlı yolculuk yap`, `Get ${g} three-star rides`) },
  { kind: 'vip', goal: [1, 2], reward: 4500, text: g => L(`${g} VIP yolcu taşı`, `Drive ${g} VIP passengers`) },
  { kind: 'acil', goal: [1, 3], reward: 3500, text: g => L(`${g} acil yolcuyu zamanında yetiştir`, `Deliver ${g} urgent passengers on time`) },
  { kind: 'km', goal: [8, 20], reward: 3500, text: g => L(`Yolcularla toplam ${g} km yol yap`, `Drive ${g} km with passengers`) },
  { kind: 'earn', goal: [10000, 30000], reward: 4000, text: g => L(`Bugün ₺${num(g)} kazan`, `Earn ₺${num(g)} today`) },
  { kind: 'airport', goal: [1, 1], reward: 6000, text: () => L('Havalimanına yolcu götür', 'Take a passenger to the airport') },
  { kind: 'night', goal: [2, 3], reward: 3500, text: g => L(`Gece (20:00–06:00) ${g} yolculuk yap`, `Complete ${g} rides at night (20:00–06:00)`) },
];
export const taskText = (t: Task) => POOL.find(p => p.kind === t.kind)!.text(t.goal);

export const STREAK_REWARDS = [1000, 1500, 2000, 2500, 4000, 5000, 10000];

/** Bugünün görevlerini hazırla (tarih tohumlu: aynı gün herkes aynı görevi görür). */
let noAirport = false;
/** Şehirde havalimanı yoksa (İstanbul Avrupa yakası) havalimanı görevi yapılamaz: verme. */
export function setAirport(has: boolean) { noAirport = !has; }

export function ensureDaily(s: SaveData): DailyState {
  const date = today();
  if (s.daily?.date === date && !(noAirport && s.daily.tasks.some(t => t.kind === 'airport' && !t.claimed && t.progress < t.goal))) return s.daily;
  const seed = [...date].reduce((h, c) => Math.imul(h ^ c.charCodeAt(0), 16777619), 2166136261);
  const r = rng(seed >>> 0);
  // aynı gün havalimansız şehre geçildiyse yalnız yapılamayan görev değişir
  const keep = s.daily?.date === date ? s.daily.tasks.filter(t => t.kind !== 'airport') : [];
  const pool = POOL.filter(p => !(noAirport && p.kind === 'airport') && !keep.some(t => t.kind === p.kind)), tasks: Task[] = [...keep];
  while (tasks.length < 3) {
    const p = pool.splice(Math.floor(r() * pool.length), 1)[0];
    let goal = Math.round(p.goal[0] + r() * (p.goal[1] - p.goal[0]));
    if (p.kind === 'earn') goal = Math.round(goal / 500) * 500;
    tasks.push({ kind: p.kind, goal, progress: 0, reward: Math.round(p.reward * (0.8 + goal / p.goal[1] * 0.4) / 50) * 50, claimed: false });
  }
  s.daily = { date, tasks };
  return s.daily;
}

export interface TripInfo { type: JobType; stars: number; km: number; earned: number; hour: number; late: boolean }

/** Yolculuk bitince görev ilerlemesi. Yeni tamamlanan görev adlarını döndürür. */
export function trackTrip(s: SaveData, t: TripInfo): string[] {
  const d = ensureDaily(s), done: string[] = [];
  for (const task of d.tasks) {
    if (task.progress >= task.goal) continue;
    const add =
      task.kind === 'trips' ? 1 :
      task.kind === 'stars3' ? (t.stars === 3 ? 1 : 0) :
      task.kind === 'vip' ? (t.type === 'vip' ? 1 : 0) :
      task.kind === 'acil' ? (t.type === 'acil' && !t.late ? 1 : 0) :
      task.kind === 'km' ? t.km :
      task.kind === 'earn' ? t.earned :
      task.kind === 'airport' ? (t.type === 'havalimani' ? 1 : 0) :
      task.kind === 'night' ? (t.hour >= 20 || t.hour < 6 ? 1 : 0) : 0;
    task.progress = Math.min(task.goal, task.progress + add);
    if (add > 0 && task.progress >= task.goal) done.push(taskText(task));
  }
  return done;
}

/** Giriş serisi: bugün ilk açılışta çağır. Ödül hak edildiyse miktarı döndürür (henüz verilmez). */
export function checkLogin(s: SaveData): { day: number; reward: number } | null {
  const t = today();
  if (s.lastLogin !== t) {
    const y = new Date(); y.setDate(y.getDate() - 1);
    s.loginStreak = s.lastLogin === today(y) ? s.loginStreak + 1 : 1;
    s.lastLogin = t;
  }
  if (s.loginClaimed === t) return null;
  const day = ((s.loginStreak - 1) % 7) + 1;
  return { day, reward: STREAK_REWARDS[day - 1] };
}

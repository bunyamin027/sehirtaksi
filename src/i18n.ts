// Dil: Türkçe / İngilizce. Kayıtlı seçim → yoksa cihaz dili (tr* ise Türkçe, değilse İngilizce).
export type Lang = 'tr' | 'en';
const KEY = 'sehirtaksi.lang';

function detect(): Lang {
  try { const s = localStorage.getItem(KEY); if (s === 'tr' || s === 'en') return s; } catch { /* yok */ }
  const nav = (typeof navigator !== 'undefined' && (navigator.languages?.[0] || navigator.language)) || 'tr';
  return nav.toLowerCase().startsWith('tr') ? 'tr' : 'en';
}

export const LANG: Lang = detect();
export const EN = LANG === 'en';
export const LOCALE = EN ? 'en-US' : 'tr-TR';

/** Dokunmatik cihazda klavye kısayolu ipuçları gösterilmez. */
export const TOUCH = typeof window !== 'undefined' && (matchMedia('(pointer: coarse)').matches || 'ontouchstart' in window);
export const kb = (k: string) => (TOUCH ? '' : ` (${k})`);

/** Metni etkin dilde döndürür. */
export const L = (tr: string, en: string) => (EN ? en : tr);
/** Sayı biçimi (binlik ayracı dile göre). */
export const num = (n: number) => Math.round(n).toLocaleString(LOCALE);
/** Oyun parası. */
export const tl = (n: number) => '₺' + num(n);

export function setLang(l: Lang) {
  try { localStorage.setItem(KEY, l); } catch { /* yok */ }
  location.reload();
}

/** index.html'deki sabit metinler: data-en (innerHTML) ve data-en-label (aria-label/placeholder). */
export function applyStatic(root: ParentNode = document) {
  document.documentElement.lang = LANG;
  if (EN) root.querySelectorAll<HTMLElement>('[data-en]').forEach(el => { el.innerHTML = el.dataset.en!; });
  if (TOUCH) ['mEnd', 'nAccept', 'nDecline'].forEach(id => { const el = document.getElementById(id); if (el) el.textContent = el.textContent!.replace(/\s*\([A-Z]\)$/, ''); });
  if (!EN) return;
  root.querySelectorAll<HTMLElement>('[data-en-label]').forEach(el => { el.setAttribute('aria-label', el.dataset.enLabel!); });
}

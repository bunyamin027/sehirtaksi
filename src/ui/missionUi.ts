// Görev arayüzü (önizleme tasarımı): bildirim, görev kartı, süre, para, varış ekranı.
import { JOB_INFO, type Job, type MissionView, type Result } from '../game/missions';
import { levelOf, type SaveData } from '../game/save';

const $ = (id: string) => document.getElementById(id)!;
const esc = (t: string) => t.replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]!));
const tl = (n: number) => '₺' + Math.round(n).toLocaleString('tr-TR');
const mmss = (s: number) => { const v = Math.max(0, Math.ceil(s)); return `${String(Math.floor(v / 60)).padStart(2, '0')}:${String(v % 60).padStart(2, '0')}`; };
const dist = (m: number) => (m >= 1000 ? `${(m / 1000).toFixed(1).replace('.', ',')} km` : `${Math.round(m / 10) * 10} m`);

export class MissionUi implements MissionView {
  private toastT = 0;
  private lastActive = '';

  private doneT = 0;
  /** reklamsız ise düğme metni değişir */
  noAds = () => false;
  /** hedefin semti/sokağı (GPS'siz bulabilmek için) */
  describe: (p: { x: number; y: number }) => string = () => '';

  /** bitir düğmesinde gösterilecek ceza */
  penalty = () => 0;
  private endArm = 0;

  constructor(private h: { accept(): void; decline(): void; double(amount: number): void; retry(): void; giveUp(): void; end(): void }) {
    // iki dokunuşla bitir: önce cezayı göster, 3 sn içinde tekrar dokununca bitir
    const end = $('mEnd');
    end.addEventListener('click', () => {
      if (this.endArm && Date.now() < this.endArm) { this.endArm = 0; end.classList.remove('confirm'); h.end(); return; }
      const p = this.penalty();
      end.textContent = p ? `Emin misin? Ceza −${tl(p)}` : 'Emin misin?'; end.classList.add('confirm');
      this.endArm = Date.now() + 3000;
      setTimeout(() => { if (this.endArm && Date.now() >= this.endArm) { this.endArm = 0; end.classList.remove('confirm'); end.textContent = 'Yolculuğu bitir (X)'; } }, 3100);
    });
    $('nAccept').addEventListener('click', () => h.accept());
    $('nDecline').addEventListener('click', () => h.decline());
    $('fRetry').addEventListener('click', () => { $('failed').classList.remove('show'); h.retry(); });
    $('fGiveUp').addEventListener('click', () => { $('failed').classList.remove('show'); h.giveUp(); });
  }

  failed(j: Job) {
    $('fSub').textContent = `${j.from.name} → ${j.to.name}`;
    $('fRetry').textContent = this.noAds() ? '↻ Tekrar dene' : '📺 Reklam izle, tekrar dene';
    $('failed').classList.add('show');
  }

  offer(j: Job) {
    const info = JOB_INFO[j.type];
    $('nTitle').textContent = j.hail ? `${j.from.name} önünde yolcu el sallıyor` : `📞 Çağrı: ${j.from.name}`;
    const d = this.describe(j.toPt);
    $('nSub').textContent = `→ ${j.to.name}${d ? ` (${d})` : ''} · ${dist(j.tripLen)} · ${tl(j.fare)}${j.night ? ' · 🌙 gece tarifesi' : ''}`;
    const tag = $('nTag'); tag.textContent = info.label; tag.style.background = info.color;
    $('notif').classList.add('show');
  }
  hideOffer() { $('notif').classList.remove('show'); }

  active(j: Job, phase: 'pickup' | 'dropoff', remaining: number, timeLeft: number, warn: string) {
    const info = JOB_INFO[j.type];
    const key = `${j.from.name}|${phase}`;
    if (key !== this.lastActive) {
      this.lastActive = key;
      $('mLbl').textContent = phase === 'pickup' ? `YOLCUYU AL · ${info.label}` : `HEDEFE GÖTÜR · ${info.label}`;
      const sub = (pt: { x: number; y: number }) => { const d = this.describe(pt); return d ? `<small>${d}</small>` : ''; };
      $('mFrom').innerHTML = esc(j.from.name) + sub(j.fromPt); $('mTo').innerHTML = esc(j.to.name) + sub(j.toPt);
      $('mFromRow').style.opacity = phase === 'pickup' ? '1' : '.45';
      $('mFare').textContent = tl(j.fare) + (j.night ? ' 🌙' : '');
      $('mEnd').textContent = 'Yolculuğu bitir (X)'; $('mEnd').classList.remove('confirm');
      $('mission').classList.add('show'); $('timer').classList.add('show');
    }
    $('mDist').textContent = dist(remaining);
    $('mWarn').textContent = warn;
    const t = $('timer'); t.textContent = mmss(timeLeft);
    t.classList.toggle('late', timeLeft < 0);
    t.classList.toggle('low', timeLeft >= 0 && timeLeft < 30);
  }
  hideActive() { $('mission').classList.remove('show'); $('timer').classList.remove('show'); this.lastActive = ''; }

  toast(text: string) {
    const el = $('toast');
    if (el.textContent === text && el.classList.contains('show')) return;
    el.textContent = text; el.classList.add('show');
    clearTimeout(this.toastT); this.toastT = window.setTimeout(() => el.classList.remove('show'), 2200);
  }

  done(j: Job, r: Result) {
    $('dStars').textContent = '★'.repeat(r.stars) + '☆'.repeat(3 - r.stars);
    $('dBig').textContent = '+' + tl(r.total);
    $('dSub').textContent = `Yolculuk tamamlandı · ${j.to.name}`;
    const parts = [`Ücret ${tl(r.fare)}`];
    if (j.night) parts.push('gece tarifesi');
    if (r.bonus) parts.push(`bahşiş ${tl(r.bonus)}`);
    if (r.reasons.length) parts.push(r.reasons.join(', '));
    if (r.levelUp) parts.push('SEVİYE ATLADIN!');
    $('dInfo').textContent = parts.join(' · ');
    $('dTasks').textContent = r.tasksDone.length ? '✓ Günlük görev: ' + r.tasksDone.join(', ') : '';
    const d = $('done'); d.classList.add('show');
    const btn = $('dDouble') as HTMLButtonElement;
    btn.style.display = ''; btn.disabled = false;
    btn.textContent = this.noAds() ? `2× al (+${tl(r.total)})` : `📺 Reklam izle: 2× (+${tl(r.total)})`;
    btn.onclick = () => { btn.disabled = true; clearTimeout(this.doneT); d.classList.remove('show'); this.h.double(r.total); };
    clearTimeout(this.doneT);
    this.doneT = window.setTimeout(() => d.classList.remove('show'), 5600);
  }

  wallet(d: SaveData) {
    $('moneyV').textContent = Math.round(d.money).toLocaleString('tr-TR');
    const l = levelOf(d.xp);
    $('lvl').textContent = `Sv ${l.level}`;
    ($('lvlBar') as HTMLElement).style.width = `${Math.round(l.progress * 100)}%`;
  }
}

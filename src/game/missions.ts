// Taksi görev döngüsü: teklif → yolcuyu al → hedefe götür → ödeme.
import type { Car } from '../car/physics';
import type { Poi } from '../world/format';
import type { Beacon, GpsLine } from '../world/markers';
import { projectOnRoute, type Route, type Router } from './router';
import { levelOf, save, type SaveData } from './save';

export type JobType = 'normal' | 'acil' | 'vip' | 'havalimani';
export const JOB_INFO: Record<JobType, { label: string; mult: number; speed: number; color: string }> = {
  normal: { label: 'Normal', mult: 1, speed: 8.5, color: '#3ccf7a' },
  acil: { label: 'ACİL ×2', mult: 2, speed: 11, color: '#ff5a4f' },
  vip: { label: 'VIP ×3', mult: 3, speed: 8.5, color: '#b78cff' },
  havalimani: { label: 'HAVALİMANI', mult: 1.5, speed: 10, color: '#4fb3ff' },
};

export interface Job {
  type: JobType; from: Poi; to: Poi;
  fromPt: { x: number; y: number }; toPt: { x: number; y: number };
  tripLen: number; fare: number; timeLimit: number;
}
export interface Result { stars: number; total: number; fare: number; bonus: number; late: boolean; reasons: string[]; levelUp: boolean; tasksDone: string[] }

export interface MissionView {
  offer(job: Job): void;
  hideOffer(): void;
  active(job: Job, phase: 'pickup' | 'dropoff', remainingM: number, timeLeft: number, warn: string): void;
  hideActive(): void;
  toast(text: string): void;
  done(job: Job, r: Result): void;
  failed(job: Job): void;
  wallet(d: SaveData): void;
}

type Phase = 'idle' | 'offer' | 'pickup' | 'boarding' | 'dropoff' | 'done' | 'failed';

export class Missions {
  phase: Phase = 'idle';
  job: Job | null = null;
  route: Route | null = null;
  private progress = 0;          // rota segment indeksi
  private timer = 2;             // faz zamanlayıcısı
  private timeLeft = 0;
  private stopT = 0;
  private crashes0 = 0;
  private wrongWay = 0; private wrongWayEvents = 0; private inWrongWay = false;
  private offRoadT = 0;
  private rerouteCd = 0; private gpsCd = 0;
  private offT = 0; private backT = 0; private rerouteMsg = 0;
  private rand = Math.random;
  private streak = 0;
  onEvent?: (e: 'offer' | 'pickup' | 'paid' | 'failed' | 'reroute') => void;
  /** Garaj etkileri: ücret çarpanı (VIP taksi), çarpma toleransı (sağlam araç). */
  fareMul: (j: Job) => number = () => 1;
  crashTolerance = 1;
  /** Yolculuk bitince (günlük görev takibi): tamamlanan görev adlarını döndürür. */
  onTrip?: (info: { type: JobType; stars: number; km: number; earned: number; late: boolean }) => string[];
  paused = false;
  /** Petrole giderken yeni iş teklifi gelmesin. */
  noOffers = false;
  private lastJob: Job | null = null;

  constructor(
    private car: Car, private router: Router, private pois: Poi[], private data: SaveData,
    private view: MissionView, private beacon: Beacon, private gps: GpsLine,
  ) {
    view.wallet(data);
  }

  accept() {
    if (this.phase !== 'offer' || !this.job) return;
    this.view.hideOffer();
    this.phase = 'pickup';
    this.crashes0 = this.car.crashes; this.wrongWay = 0; this.wrongWayEvents = 0; this.offRoadT = 0;
    this.timeLeft = this.job.timeLimit;
    this.setTarget();
  }

  decline() {
    if (this.phase !== 'offer') return;
    this.view.hideOffer(); this.job = null; this.phase = 'idle'; this.timer = 2.5;
  }

  /** Aktif işi bırak (ceza yok, seri sıfırlanır). */
  abandon() {
    if (this.phase !== 'pickup' && this.phase !== 'dropoff' && this.phase !== 'boarding') return;
    this.streak = 0; this.clearTarget(); this.view.hideActive(); this.view.toast('Görev iptal edildi');
    this.job = null; this.phase = 'idle'; this.timer = 3;
  }

  private makeJob(): Job | null {
    const c = this.car;
    const near = this.pois.filter(p => { const d = Math.hypot(p.x - c.x, p.y - c.y); return d > 250 && d < 1300; });
    if (!near.length) return null;
    const from = near[Math.floor(this.rand() * near.length)];
    const airport = this.pois.find(p => p.type === 'havalimani');
    let type: JobType = 'normal';
    const r = this.rand();
    if (r < 0.08 && airport && airport !== from) type = 'havalimani';
    else if (r < 0.2) type = 'vip';
    else if (r < 0.4) type = 'acil';
    let to: Poi | undefined;
    if (type === 'havalimani') to = airport;
    else {
      const far = this.pois.filter(p => p !== from && p.type !== 'havalimani' && (d => d > 900 && d < 5000)(Math.hypot(p.x - from.x, p.y - from.y)));
      to = far[Math.floor(this.rand() * far.length)];
    }
    if (!to) return null;
    const [fx, fy] = this.router.nodeXY(from.node), [tx, ty] = this.router.nodeXY(to.node);
    const trip = this.router.route(fx, fy, to.node);
    const approach = this.router.route(c.x, c.y, from.node, c.heading);
    if (!trip || !approach) return null;
    const info = JOB_INFO[type];
    const km = trip.length / 1000;
    let fare = Math.round(((30 + km * 140) * info.mult + (type === 'havalimani' ? 150 : 0)) / 5) * 5;
    fare = Math.max(40, fare);
    const timeLimit = Math.ceil((approach.length + trip.length) / info.speed + 40);
    return { type, from, to, fromPt: { x: fx, y: fy }, toPt: { x: tx, y: ty }, tripLen: trip.length, fare, timeLimit };
  }

  private setTarget() {
    const j = this.job!;
    if (this.phase === 'pickup') {
      // yolcu yol kenarında, POI'ye doğru 5 m içeride beklesin
      const dx = j.from.x - j.fromPt.x, dy = j.from.y - j.fromPt.y, L = Math.hypot(dx, dy) || 1;
      const off = Math.min(6, L);
      this.beacon.show(j.fromPt.x, j.fromPt.y, JOB_INFO[j.type].color, true, { x: j.fromPt.x + dx / L * off, y: j.fromPt.y + dy / L * off });
    } else {
      this.beacon.show(j.toPt.x, j.toPt.y, '#f7c600', false);
    }
    this.reroute();
  }

  private clearTarget() { this.beacon.hide(); this.gps.set(null); this.route = null; }

  private target() { return this.phase === 'dropoff' ? this.job!.toPt : this.job!.fromPt; }
  private targetNode() { return this.phase === 'dropoff' ? this.job!.to.node : this.job!.from.node; }
  /** Yolcu kapısı (sağ arka), paket koordinatında. */
  private door() {
    const c = this.car, fx = Math.cos(c.heading), fy = Math.sin(c.heading);
    return { x: c.x + fy * (c.wid / 2 + 0.45) - fx * 0.5, y: c.y - fx * (c.wid / 2 + 0.45) - fy * 0.5 };
  }
  private boardFrom = { x: 0, y: 0 };

  private reroute() {
    this.route = this.router.route(this.car.x, this.car.y, this.targetNode(), this.car.heading);
    this.progress = 0; this.rerouteCd = 1.5;
    this.drawGps();
  }

  private drawGps() {
    if (!this.route) { this.gps.set(null); return; }
    this.gps.set(this.route.pts, this.progress + 1, { x: this.car.x, y: this.car.y });
  }

  /** Başarısız işi aynı yolcuyla yeniden başlat (ödüllü reklam sonrası). */
  retry() {
    if (this.phase !== 'failed' || !this.lastJob) return;
    const j = this.lastJob;
    const approach = this.router.route(this.car.x, this.car.y, j.from.node, this.car.heading);
    j.timeLimit = Math.ceil(((approach?.length ?? 1000) + j.tripLen) / JOB_INFO[j.type].speed + 60);
    this.job = j; this.phase = 'offer'; this.accept();
  }

  giveUp() { if (this.phase === 'failed') { this.phase = 'idle'; this.timer = 2; this.lastJob = null; } }

  /** Ödüllü reklam: son ödemeyi tekrar ver. */
  grantExtra(amount: number) {
    this.data.money += amount; save(this.data); this.view.wallet(this.data);
  }

  update(dt: number) {
    if (this.paused) return;
    const c = this.car;
    switch (this.phase) {
      case 'idle':
        if (this.noOffers) return;
        this.timer -= dt;
        if (this.timer <= 0) {
          this.job = this.makeJob();
          if (this.job) { this.phase = 'offer'; this.timer = 25; this.view.offer(this.job); this.onEvent?.('offer'); } else this.timer = 2;
        }
        return;
      case 'offer':
        this.timer -= dt;
        if (this.timer <= 0) { this.view.hideOffer(); this.phase = 'idle'; this.timer = 1; }
        return;
      case 'failed':
        return;
      case 'done':
        this.timer -= dt;
        if (this.timer <= 0) { this.phase = 'idle'; this.timer = 2; }
        return;
    }

    // aktif görev
    const j = this.job!;
    this.timeLeft -= dt;
    // kural ihlali: tek yönde ters
    const hit = this.router.nearestEdge(c.x, c.y, 10);
    let wrong = false;
    if (hit && this.router.g.edges[hit.edge].ow && c.speed > 3) {
      const [dx, dy] = this.router.segDir(hit);
      wrong = Math.cos(c.heading) * dx + Math.sin(c.heading) * dy < -0.4;
    }
    if (wrong) { this.wrongWay += dt; if (this.wrongWay > 1.5 && !this.inWrongWay) { this.inWrongWay = true; this.wrongWayEvents++; } }
    else { this.wrongWay = 0; this.inWrongWay = false; }
    if (c.offRoad && Math.abs(c.speed) > 2) this.offRoadT += dt;

    // rota ilerlemesi / yeniden hesap
    this.rerouteCd -= dt; this.gpsCd -= dt;
    let remaining = Math.hypot(this.target().x - c.x, this.target().y - c.y);
    if (this.route) {
      const pr = projectOnRoute(this.route, c.x, c.y, this.progress);
      // rotadan sapma: yanlış sokağa girince (15 m) ya da rotada ters yöne gidince yeni rota
      const p = this.route.pts, sg = Math.min(pr.seg, p.length / 2 - 2);
      const sdx = p[sg * 2 + 2] - p[sg * 2], sdy = p[sg * 2 + 3] - p[sg * 2 + 1], sl = Math.hypot(sdx, sdy) || 1;
      const dot = (Math.cos(c.heading) * sdx + Math.sin(c.heading) * sdy) / sl;
      this.offT = pr.d > 15 ? this.offT + dt : 0;
      this.backT = pr.d < 15 && dot < -0.5 && c.speed > 4 ? this.backT + dt : 0;
      if ((this.offT > 0.6 || this.backT > 1.5 || pr.d > 35) && this.rerouteCd <= 0) {
        this.reroute(); this.offT = this.backT = 0;
        if (!this.gps.hidden) { this.rerouteMsg = 3; this.view.toast('↻ Rotadan çıktın, yeni rota oluşturuldu'); this.onEvent?.('reroute'); }
      } else {
        if (pr.seg !== this.progress || this.gpsCd <= 0) { this.progress = pr.seg; this.drawGps(); this.gpsCd = 0.25; }
        remaining = Math.max(0, this.route.length - pr.along);
      }
    } else if (this.rerouteCd <= 0) this.reroute();

    // çok geç kalınca yolcu vazgeçer
    if (this.timeLeft < -Math.max(60, j.timeLimit * 0.5)) {
      this.clearTarget(); this.view.hideActive();
      this.lastJob = j; this.job = null; this.phase = 'failed'; this.streak = 0;
      this.view.failed(j); this.onEvent?.('failed');
      return;
    }
    this.rerouteMsg -= dt;
    const warn = this.inWrongWay ? 'TERS YÖN!' : this.backT > 0.5 ? 'Yanlış yön, geri dön' : this.rerouteMsg > 0 ? 'Yeni rota' : c.offRoad ? 'Yol dışı' : '';
    this.view.active(j, this.phase === 'dropoff' ? 'dropoff' : 'pickup', remaining, this.timeLeft, warn);

    // yolcu araca yürüyor: araç kıpırdarsa beklemeye döner
    if (this.phase === 'boarding') {
      if (c.kmh > 3 || Math.hypot(c.x - this.boardFrom.x, c.y - this.boardFrom.y) > 2) {
        this.beacon.stopWalk(); this.phase = 'pickup'; this.view.toast('Yolcu binmeden hareket ettin, dur');
      }
      return;
    }

    // varış: yakın + dur
    const t = this.target();
    const close = Math.hypot(t.x - c.x, t.y - c.y) < 16;
    if (close && c.kmh < 4) this.stopT += dt; else this.stopT = 0;
    if (close && this.stopT === 0 && c.kmh >= 4) this.view.toast(this.phase === 'pickup' ? 'Dur, yolcu gelsin' : 'Dur, yolcu insin');
    if (this.stopT > 0.5) {
      this.stopT = 0;
      if (this.phase === 'pickup') {
        // yolcu kaldırımdan kapıya yürür, sonra biner
        this.phase = 'boarding'; this.boardFrom = { x: c.x, y: c.y };
        const d = this.door();
        this.view.toast('Yolcu geliyor…');
        this.beacon.walkTo(d.x, d.y, 2.2, true, () => {
          if (this.phase !== 'boarding' || this.job !== j) return;
          this.phase = 'dropoff';
          this.view.toast(`Yolcu bindi → ${j.to.name}`); this.onEvent?.('pickup');
          this.setTarget();
        });
      } else {
        // iniş: kapıdan çıkıp hedefe doğru yürür
        const d = this.door();
        const dx = j.to.x - d.x, dy = j.to.y - d.y, L = Math.hypot(dx, dy) || 1, go = Math.min(10, Math.max(5, L));
        this.beacon.placePerson(d.x, d.y);
        this.beacon.walkTo(d.x + dx / L * go, d.y + dy / L * go, 1.6, true);
        this.finish();
      }
    }
  }

  private finish() {
    const j = this.job!, crashes = this.car.crashes - this.crashes0;
    const late = this.timeLeft < 0;
    const reasons: string[] = [];
    let stars = 3;
    if (late) { stars--; reasons.push('Geç kaldın'); }
    if (crashes >= (j.type === 'vip' ? 1 : 2) * this.crashTolerance) { stars--; reasons.push(`${crashes} çarpma`); }
    if (this.wrongWayEvents > 0 || this.offRoadT > 8) { stars--; reasons.push(this.wrongWayEvents ? 'Ters yön' : 'Yol dışı'); }
    stars = Math.max(1, stars);
    const bonus = late ? 0 : Math.round(j.fare * 0.25 * Math.min(1, this.timeLeft / j.timeLimit * 2) / 5) * 5;
    const base = late ? Math.round(j.fare * 0.6) : j.fare;
    const total = Math.round((base + bonus) * (0.7 + 0.1 * stars) * this.fareMul(j));
    const lvl0 = levelOf(this.data.xp).level;
    this.data.money += total;
    this.data.xp += stars * 20 + Math.round(total / 40);
    this.data.trips++; this.data.stars += stars;
    this.streak = stars === 3 ? this.streak + 1 : 0;
    this.data.bestStreak = Math.max(this.data.bestStreak, this.streak);
    const tasksDone = this.onTrip?.({ type: j.type, stars, km: j.tripLen / 1000, earned: total, late }) ?? [];
    this.data.totalKm += j.tripLen / 1000;
    save(this.data);
    const levelUp = levelOf(this.data.xp).level > lvl0;
    this.clearTarget(); this.view.hideActive();
    this.view.done(j, { stars, total, fare: base, bonus, late, reasons, levelUp, tasksDone });
    this.view.wallet(this.data);
    this.onEvent?.('paid');
    this.phase = 'done'; this.timer = 6;
    this.job = null;
  }
}

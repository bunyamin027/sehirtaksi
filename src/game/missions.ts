// Taksi görev döngüsü: teklif → yolcuyu al → hedefe götür → ödeme.
import type { Car } from '../car/physics';
import type { Poi } from '../world/format';
import type { Beacon, GpsLine } from '../world/markers';
import { projectOnRoute, type Route, type Router } from './router';
import { levelOf, save, type SaveData } from './save';
import { L, num } from '../i18n';

export type JobType = 'normal' | 'acil' | 'vip' | 'havalimani';
export const JOB_INFO: Record<JobType, { label: string; mult: number; speed: number; color: string }> = {
  normal: { label: 'Normal', mult: 1, speed: 8.5, color: '#3ccf7a' },
  acil: { label: L('ACİL +%30', 'URGENT +30%'), mult: 1.3, speed: 11, color: '#ff5a4f' },
  vip: { label: 'VIP ×2', mult: 2, speed: 8.5, color: '#b78cff' },
  havalimani: { label: L('HAVALİMANI', 'AIRPORT'), mult: 1, speed: 10, color: '#4fb3ff' },
};
/** Taksimetre: açılış + km başı (TL). Gece (22:00–06:00) tarifesi %50 fazla. Havalimanı ek ücreti. */
export const TARIFF = { open: 200, perKm: 100, night: 1.5, airport: 250 };
/** Yolculuğu yarıda bitirme cezası: yolcu almadan 100 TL, yolcu araçtayken ücretin %30'u. */
export const penaltyOf = (j: Job, aboard: boolean) => (aboard ? Math.max(150, Math.round(j.fare * 0.3 / 10) * 10) : 100);

export interface Job {
  type: JobType; from: Poi; to: Poi;
  fromPt: { x: number; y: number }; toPt: { x: number; y: number };
  tripLen: number; fare: number; timeLimit: number;
  /** gece tarifesi uygulandı */ night: boolean;
  /** yoğun semtte el sallayan yolcu (çağrı değil) */ hail: boolean;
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
  onEvent?: (e: 'offer' | 'pickup' | 'paid' | 'failed' | 'reroute' | 'hotspot') => void;
  /** gece tarifesi saati mi */
  isNight: () => boolean = () => false;
  /** yolcu yoğunluğu olan semt (serbest sürüşte oraya gidilir) */
  hot: { name: string; x: number; y: number } | null = null;
  private hotT = 20; private hotServed = 0;
  static readonly HOT_R = 700;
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
    private places: { name: string; x: number; y: number }[] = [],
  ) {
    view.wallet(data);
    this.timer = data.trips === 0 ? 6 : 35; // yeni oyuncu hemen iş alsın; sonra önce biraz serbest sürüş
  }

  get inHot() { return !!this.hot && Math.hypot(this.hot.x - this.car.x, this.hot.y - this.car.y) < Missions.HOT_R; }

  /** Yeni yoğun semt: araçtan 1,2–6 km uzakta bir mahalle; POI'si olan yerler tercih edilir. */
  private pickHot() {
    const c = this.car;
    const cand = this.places.filter(p => { const d = Math.hypot(p.x - c.x, p.y - c.y); return d > 1200 && d < 6000 && p.name !== this.hot?.name; })
      .filter(p => this.pois.some(q => Math.hypot(q.x - p.x, q.y - p.y) < 600));
    if (!cand.length) { this.hot = null; return; }
    const p = cand[Math.floor(this.rand() * cand.length)];
    this.hot = { name: p.name, x: p.x, y: p.y }; this.hotServed = 0;
    this.hotT = 240 + this.rand() * 120;
    this.onEvent?.('hotspot');
    if (this.phase === 'idle') this.view.toast(L(`📍 ${p.name} semtinde yolcu yoğunluğu var`, `📍 Busy area: ${p.name}`));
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
    this.view.hideOffer(); this.job = null; this.phase = 'idle'; this.timer = this.nextWait();
  }

  /** Bir sonraki teklife kadar süre: yoğun semtte 8–16 sn, dışarıda 60–120 sn sürüş. */
  private nextWait() { return this.inHot ? 8 + this.rand() * 8 : 60 + this.rand() * 60; }

  get active() { return this.phase === 'pickup' || this.phase === 'dropoff' || this.phase === 'boarding'; }
  /** Şu an bitirilirse kesilecek ceza (TL). */
  get penalty() { return this.job && this.active ? penaltyOf(this.job, this.phase === 'dropoff') : 0; }

  /** Yolculuğu yarıda bitir: ceza kazançtan düşer, seri sıfırlanır. */
  abandon() {
    if (!this.active || !this.job) return;
    const fee = Math.min(this.data.money, this.penalty);
    this.data.money -= fee; save(this.data); this.view.wallet(this.data);
    if (this.phase === 'dropoff') { const d = this.door(); this.beacon.placePerson(d.x, d.y); this.beacon.walkTo(d.x + 4, d.y + 4, 1.6, true); }
    this.streak = 0; this.clearTarget(); this.view.hideActive();
    this.view.toast(fee ? L(`Yolculuk bitirildi · ceza −₺${num(fee)}`, `Ride ended · penalty −₺${num(fee)}`) : L('Yolculuk bitirildi', 'Ride ended'));
    this.job = null; this.phase = 'idle'; this.timer = 40;
  }

  private makeJob(hail: boolean): Job | null {
    const c = this.car;
    // yoğun semtte yakındaki yolcu el sallar; dışarıda arada bir telsiz çağrısı gelir (daha uzaktan)
    const [lo, hi] = hail ? [60, 650] : [250, 1500];
    const near = this.pois.filter(p => { const d = Math.hypot(p.x - c.x, p.y - c.y); return d > lo && d < hi; });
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
    const night = this.isNight();
    const fare = Math.round(((TARIFF.open + km * TARIFF.perKm) * info.mult * (night ? TARIFF.night : 1) + (type === 'havalimani' ? TARIFF.airport : 0)) / 10) * 10;
    const timeLimit = Math.ceil((approach.length + trip.length) / info.speed + 40);
    return { type, from, to, fromPt: { x: fx, y: fy }, toPt: { x: tx, y: ty }, tripLen: trip.length, fare, timeLimit, night, hail };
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

  /** başarısız olup bekleyen iş (reklam açılmazsa kart yeniden gösterilir) */
  get failedJob() { return this.phase === 'failed' ? this.lastJob : null; }

  giveUp() { if (this.phase === 'failed') { this.phase = 'idle'; this.timer = this.nextWait(); this.lastJob = null; } }

  /** Ödüllü reklam: son ödemeyi tekrar ver. */
  grantExtra(amount: number) {
    this.data.money += amount; save(this.data); this.view.wallet(this.data);
  }

  update(dt: number) {
    if (this.paused) return;
    const c = this.car;
    this.hotT -= dt;
    if (this.hotT <= 0 || (this.hot && this.hotServed >= 3)) this.pickHot();
    switch (this.phase) {
      case 'idle': {
        if (this.noOffers) return;
        // yoğun semtte hızlı akar; dışarıda yalnız hareket ederken yavaş geri sayar (park edip beklemek iş getirmez)
        const hot = this.inHot;
        this.timer -= dt * (hot ? 1 : Math.abs(c.speed) > 2 ? 1 : 0.25);
        if (this.timer <= 0) {
          this.job = this.makeJob(hot);
          if (this.job) { this.phase = 'offer'; this.timer = 25; this.view.offer(this.job); this.onEvent?.('offer'); }
          else this.timer = 5;
        }
        return;
      }
      case 'offer':
        this.timer -= dt;
        if (this.timer <= 0) this.decline(); // süresi dolan teklif iş sayılmasın
        return;
      case 'failed':
        return;
      case 'done':
        this.timer -= dt;
        if (this.timer <= 0) {
          this.phase = 'idle'; this.timer = this.nextWait();
          if (this.hot && !this.inHot) this.view.toast(L(`📍 Yolcu yoğunluğu: ${this.hot.name}`, `📍 Busy area: ${this.hot.name}`));
        }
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
        if (!this.gps.hidden) { this.rerouteMsg = 3; this.view.toast(L('↻ Rotadan çıktın, yeni rota oluşturuldu', '↻ Off route, recalculating')); this.onEvent?.('reroute'); }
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
    const warn = this.inWrongWay ? L('TERS YÖN!', 'WRONG WAY!') : this.backT > 0.5 ? L('Yanlış yön, geri dön', 'Wrong direction, turn around') : this.rerouteMsg > 0 ? L('Yeni rota', 'New route') : c.offRoad ? L('Yol dışı', 'Off road') : '';
    this.view.active(j, this.phase === 'dropoff' ? 'dropoff' : 'pickup', remaining, this.timeLeft, warn);

    // yolcu araca yürüyor: araç kıpırdarsa beklemeye döner
    if (this.phase === 'boarding') {
      if (c.kmh > 3 || Math.hypot(c.x - this.boardFrom.x, c.y - this.boardFrom.y) > 2) {
        this.beacon.stopWalk(); this.phase = 'pickup'; this.view.toast(L('Yolcu binmeden hareket ettin, dur', 'You moved before the passenger got in, stop'));
      }
      return;
    }

    // varış: yakın + dur
    const t = this.target();
    const close = Math.hypot(t.x - c.x, t.y - c.y) < 16;
    if (close && c.kmh < 4) this.stopT += dt; else this.stopT = 0;
    if (close && this.stopT === 0 && c.kmh >= 4) this.view.toast(this.phase === 'pickup' ? L('Dur, yolcu gelsin', 'Stop for the passenger') : L('Dur, yolcu insin', 'Stop to let them out'));
    if (this.stopT > 0.5) {
      this.stopT = 0;
      if (this.phase === 'pickup') {
        // yolcu kaldırımdan kapıya yürür, sonra biner
        this.phase = 'boarding'; this.boardFrom = { x: c.x, y: c.y };
        const d = this.door();
        this.view.toast(L('Yolcu geliyor…', 'Passenger coming…'));
        this.beacon.walkTo(d.x, d.y, 2.2, true, () => {
          if (this.phase !== 'boarding' || this.job !== j) return;
          this.phase = 'dropoff';
          this.view.toast(L(`Yolcu bindi → ${j.to.name}`, `Passenger in → ${j.to.name}`)); this.onEvent?.('pickup');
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
    if (late) { stars--; reasons.push(L('Geç kaldın', 'Late')); }
    if (crashes >= (j.type === 'vip' ? 1 : 2) * this.crashTolerance) { stars--; reasons.push(L(`${crashes} çarpma`, `${crashes} crashes`)); }
    if (this.wrongWayEvents > 0 || this.offRoadT > 8) { stars--; reasons.push(this.wrongWayEvents ? L('Ters yön', 'Wrong way') : L('Yol dışı', 'Off road')); }
    stars = Math.max(1, stars);
    const bonus = late ? 0 : Math.round(j.fare * 0.25 * Math.min(1, this.timeLeft / j.timeLimit * 2) / 5) * 5;
    const base = late ? Math.round(j.fare * 0.6) : j.fare;
    const total = Math.round((base + bonus) * (0.7 + 0.1 * stars) * this.fareMul(j));
    const lvl0 = levelOf(this.data.xp).level;
    this.data.money += total;
    this.data.xp += stars * 20 + Math.round(total / 40);
    this.data.trips++; this.data.stars += stars;
    if (j.hail) this.hotServed++;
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

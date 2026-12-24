// Garaj: taksi seçimi/satın alma, boya, kaplama, yükseltme, günlük görevler, mağaza.
import { CARS, PAINTS, PRODUCTS, UPGRADES, WRAPS, type ProductId, type UpgradeKind } from '../game/catalog';
import { STREAK_REWARDS, ensureDaily, taskText } from '../game/daily';
import { levelOf, save, upgradesOf, type SaveData } from '../game/save';
import { TEST_MODE } from '../monetization';
import { L, tl } from '../i18n';

type Tab = 'cars' | 'paint' | 'upgrade' | 'daily' | 'shop';
const esc = (s: string) => s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

export interface GarageDeps {
  apply(): void;                                   // seçili araç/boya/yükseltmeyi oyuna uygula
  wallet(): void;                                  // para göstergesini tazele
  purchase(id: ProductId): Promise<boolean>;
  restore(): Promise<void>;
  refreshPrices(): Promise<boolean>;               // mağaza fiyatları gelince true
  privacyRequired(): boolean;
  showPrivacy(): Promise<void>;
  price(id: ProductId): string;
  ad(reason: string): Promise<boolean>;
  toast(t: string): void;
  onOpenChange(open: boolean): void;
}

export class Garage {
  isOpen = false;
  private tab: Tab = 'cars';
  private root = document.getElementById('garage')!;
  private body: HTMLElement;

  constructor(private s: SaveData, private d: GarageDeps) {
    this.root.innerHTML = `
      <div class="gHead"><b>${L('GARAJ', 'GARAGE')}</b><span id="gMoney"></span><button class="gX" data-act="close">✕</button></div>
      <div class="gTabs">
        <button data-tab="cars">${L('Taksiler', 'Cabs')}</button><button data-tab="paint">${L('Boya', 'Paint')}</button><button data-tab="upgrade">${L('Yükseltme', 'Upgrades')}</button>
        <button data-tab="daily">${L('Görevler', 'Tasks')}</button><button data-tab="shop">${L('Mağaza', 'Shop')}</button>
      </div>
      <div class="gBody"></div>`;
    this.body = this.root.querySelector('.gBody')!;
    this.root.addEventListener('click', e => this.onClick(e));
  }

  open(tab?: Tab) { if (tab) this.tab = tab; this.isOpen = true; this.root.classList.add('show'); this.render(); this.d.onOpenChange(true);
    this.d.refreshPrices().then(ok => { if (ok) this.render(); }); }
  close() { this.isOpen = false; this.root.classList.remove('show'); this.d.onOpenChange(false); }
  toggle() { this.isOpen ? this.close() : this.open(); }

  private persist() { save(this.s); this.d.wallet(); this.render(); }

  private spend(cost: number): boolean {
    if (this.s.money < cost) { this.d.toast(L(`Yetersiz para: ${tl(cost - this.s.money)} eksik`, `Not enough money: ${tl(cost - this.s.money)} short`)); return false; }
    this.s.money -= cost; return true;
  }

  private async onClick(e: MouseEvent) {
    const t = (e.target as HTMLElement).closest('button') as HTMLButtonElement | null;
    if (!t) return;
    const { tab, act, id } = t.dataset;
    if (tab) { this.tab = tab as Tab; this.render(); return; }
    if (act === 'close') { this.close(); return; }
    const lvl = levelOf(this.s.xp).level;
    switch (act) {
      case 'selCar': this.s.car = id!; this.d.apply(); this.persist(); break;
      case 'buyCar': {
        const m = CARS.find(c => c.id === id)!;
        if (m.iap) { if (await this.d.purchase(m.iap as ProductId)) this.persist(); return; }
        if (lvl < (m.level ?? 1)) { this.d.toast(L(`Seviye ${m.level} gerekir`, `Requires level ${m.level}`)); return; }
        if (this.spend(m.price)) { this.s.ownedCars.push(m.id); this.s.car = m.id; this.d.apply(); this.persist(); }
        break;
      }
      case 'paint': {
        const p = PAINTS.find(x => x.id === id)!;
        if (!this.s.ownedPaints.includes(p.id)) { if (!this.spend(p.price)) return; this.s.ownedPaints.push(p.id); }
        this.s.paint = p.id; this.d.apply(); this.persist(); break;
      }
      case 'wrap': {
        const w = WRAPS.find(x => x.id === id)!;
        if (!this.s.ownedWraps.includes(w.id)) { if (!this.spend(w.price)) return; this.s.ownedWraps.push(w.id); }
        this.s.wrap = w.id; this.d.apply(); this.persist(); break;
      }
      case 'upgrade': {
        const kind = id as UpgradeKind, up = { ...upgradesOf(this.s) }, lv = up[kind];
        const cost = UPGRADES[kind].costs[lv];
        if (cost === undefined || !this.spend(cost)) return;
        up[kind] = lv + 1; this.s.upgrades[this.s.car] = up; this.d.apply(); this.persist(); break;
      }
      case 'claim': {
        const task = ensureDaily(this.s).tasks[Number(id)];
        if (task.progress < task.goal || task.claimed) return;
        task.claimed = true; this.s.money += task.reward; this.d.toast(`+${tl(task.reward)}`); this.persist(); break;
      }
      case 'iap': if (await this.d.purchase(id as ProductId)) this.persist(); break;
      case 'restore': await this.d.restore(); this.persist(); break;
      case 'privacy': await this.d.showPrivacy(); break;
    }
  }

  render() {
    if (!this.isOpen) return;
    this.root.querySelector('#gMoney')!.textContent = `${tl(this.s.money)} · ${L('Sv', 'Lv')} ${levelOf(this.s.xp).level}`;
    this.root.querySelectorAll<HTMLElement>('[data-tab]').forEach(b => b.classList.toggle('on', b.dataset.tab === this.tab));
    const lvl = levelOf(this.s.xp).level;
    let h = '';
    if (this.tab === 'cars') {
      for (const m of CARS) {
        const owned = this.s.ownedCars.includes(m.id), sel = this.s.car === m.id;
        const st = m.stats, bar = (v: number) => `<i style="width:${Math.round(Math.min(1, v / 1.4) * 100)}%"></i>`;
        const btn = sel ? `<button disabled>${L('Seçili', 'Selected')}</button>`
          : owned ? `<button data-act="selCar" data-id="${m.id}">${L('Seç', 'Select')}</button>`
          : m.iap ? `<button class="p" data-act="buyCar" data-id="${m.id}">${this.d.price(m.iap as ProductId)}</button>`
          : lvl < (m.level ?? 1) ? `<button disabled>🔒 ${L('Sv', 'Lv')} ${m.level}</button>`
          : `<button class="p" data-act="buyCar" data-id="${m.id}">${tl(m.price)}</button>`;
        h += `<div class="gItem${sel ? ' sel' : ''}"><div class="gInfo"><b>${esc(m.name)}</b><small>${esc(m.desc)}</small>
          <div class="gStats"><span>${L('Hız', 'Speed')}</span><em>${bar(st.speed)}</em><span>${L('Hızlanma', 'Accel')}</span><em>${bar(st.accel)}</em><span>${L('Fren', 'Brakes')}</span><em>${bar(st.brake)}</em><span>${L('Yol tutuş', 'Handling')}</span><em>${bar(st.steer)}</em></div>
          </div>${btn}</div>`;
      }
    } else if (this.tab === 'paint') {
      h += `<div class="gSub">${L('Boya', 'Paint')}</div><div class="gGrid">`;
      for (const p of PAINTS) {
        const owned = this.s.ownedPaints.includes(p.id), sel = this.s.paint === p.id;
        h += `<button class="gSwatch${sel ? ' sel' : ''}" data-act="paint" data-id="${p.id}"><span style="background:${p.hex}"></span>${esc(p.name)}<small>${owned ? (sel ? L('Seçili', 'Selected') : L('Sahipsin', 'Owned')) : tl(p.price)}</small></button>`;
      }
      h += `</div><div class="gSub">${L('Kaplama', 'Livery')}</div><div class="gGrid">`;
      for (const w of WRAPS) {
        const owned = this.s.ownedWraps.includes(w.id), sel = this.s.wrap === w.id;
        h += `<button class="gSwatch${sel ? ' sel' : ''}" data-act="wrap" data-id="${w.id}">${esc(w.name)}<small>${owned ? (sel ? L('Seçili', 'Selected') : L('Sahipsin', 'Owned')) : tl(w.price)}</small></button>`;
      }
      h += '</div>';
    } else if (this.tab === 'upgrade') {
      const m = CARS.find(c => c.id === this.s.car)!, up = upgradesOf(this.s);
      h += `<div class="gSub">${L(`${esc(m.name)} için`, `For ${esc(m.name)}`)}</div>`;
      for (const k of Object.keys(UPGRADES) as UpgradeKind[]) {
        const u = UPGRADES[k], lv = up[k], cost = u.costs[lv];
        const pips = [0, 1, 2].map(i => `<i class="${i < lv ? 'on' : ''}"></i>`).join('');
        h += `<div class="gItem"><div class="gInfo"><b>${u.name}</b><small>${u.desc}</small><div class="gPips">${pips}</div></div>
          ${cost === undefined ? `<button disabled>${L('En üst', 'Maxed')}</button>` : `<button class="p" data-act="upgrade" data-id="${k}">${tl(cost)}</button>`}</div>`;
      }
    } else if (this.tab === 'daily') {
      const d = ensureDaily(this.s);
      h += `<div class="gSub">${L('Bugünün görevleri', "Today's tasks")}</div>`;
      d.tasks.forEach((t, i) => {
        const done = t.progress >= t.goal, pct = Math.round(t.progress / t.goal * 100);
        const prog = t.kind === 'km' ? `${t.progress.toFixed(1)} / ${t.goal} km` : t.kind === 'earn' ? `${tl(t.progress)} / ${tl(t.goal)}` : `${t.progress} / ${t.goal}`;
        h += `<div class="gItem"><div class="gInfo"><b>${esc(taskText(t))}</b><small>${prog} · ${L('ödül', 'reward')} ${tl(t.reward)}</small><div class="gBar"><i style="width:${pct}%"></i></div></div>
          ${t.claimed ? `<button disabled>${L('Alındı', 'Claimed')}</button>` : done ? `<button class="p" data-act="claim" data-id="${i}">${L('Al', 'Claim')}</button>` : `<button disabled>${L('Devam', 'In progress')}</button>`}</div>`;
      });
      h += `<div class="gSub">${L(`Giriş serisi: ${this.s.loginStreak}. gün`, `Login streak: day ${this.s.loginStreak}`)}</div><div class="gStreak">`;
      STREAK_REWARDS.forEach((r, i) => {
        const day = ((this.s.loginStreak - 1) % 7) + 1;
        h += `<div class="${i + 1 < day ? 'past' : i + 1 === day ? 'now' : ''}"><small>${L(`${i + 1}. gün`, `Day ${i + 1}`)}</small>${tl(r)}</div>`;
      });
      h += '</div>';
    } else {
      if (TEST_MODE) h += `<div class="gNote">${L('Test modu: satın almalar simüle edilir, ödeme alınmaz.', 'Test mode: purchases are simulated, no payment is taken.')}</div>`;
      for (const p of PRODUCTS) {
        const owned = p.kind === 'non_consumable' && (p.id === 'no_ads' ? this.s.noAds : p.id === 'vip_taxi' ? this.s.ownedCars.includes('vip') : this.s.noAds && this.s.ownedCars.includes('vip'));
        h += `<div class="gItem"><div class="gInfo"><b>${esc(p.title)}</b><small>${'desc' in p ? esc(p.desc) : L('Oyun paran hemen eklenir', 'Added to your game cash instantly')}</small></div>
          ${owned ? `<button disabled>${L('Sahipsin', 'Owned')}</button>` : `<button class="p" data-act="iap" data-id="${p.id}">${this.d.price(p.id)}</button>`}</div>`;
      }
      h += `<button class="gLink" data-act="restore">${L('Satın alımları geri yükle', 'Restore purchases')}</button>`;
      if (this.d.privacyRequired()) h += `<button class="gLink" data-act="privacy">${L('Gizlilik seçenekleri', 'Privacy options')}</button>`;
    }
    this.body.innerHTML = h;
  }
}

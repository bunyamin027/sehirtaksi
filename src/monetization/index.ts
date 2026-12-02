// Gelir katmanı: ödüllü reklam, uygulama içi satın alma, yerel bildirim.
// Şu an TEST MODU: tarayıcıda sahte reklam/satın alma ekranları. Gerçek para hareketi yok.
// Faz 6'da Capacitor ile değiştirilecek:
//   Ads    → @capacitor-community/admob (RewardedAd)       — AdMob uygulama + reklam birimi kimliği gerekir
//   Store  → @revenuecat/purchases-capacitor               — RevenueCat API anahtarı + mağaza ürünleri gerekir
//   Notify → @capacitor/local-notifications
import { PRODUCTS, type ProductId } from '../game/catalog';

export interface Ads { showRewarded(reason: string): Promise<boolean> }
export interface Store {
  price(id: ProductId): string;
  purchase(id: ProductId): Promise<boolean>;
  restore(): Promise<ProductId[]>;     // sahip olunan kalıcı ürünler
}
export interface Notify { scheduleComeback(text: string, afterHours: number): void; cancelAll(): void }

// ---------------------------------------------------------------- test modu
function modal(html: string, buttons: { label: string; value: string; primary?: boolean }[]): Promise<string> {
  return new Promise(resolve => {
    const el = document.createElement('div');
    el.className = 'tmodal';
    el.innerHTML = `<div class="tbox">${html}<div class="tbtns">${buttons.map(b => `<button data-v="${b.value}" class="${b.primary ? 'p' : ''}">${b.label}</button>`).join('')}</div></div>`;
    el.addEventListener('click', e => {
      const v = (e.target as HTMLElement).dataset?.v;
      if (v !== undefined) { el.remove(); resolve(v); }
    });
    document.body.appendChild(el);
  });
}

class TestAds implements Ads {
  showRewarded(reason: string): Promise<boolean> {
    return new Promise(resolve => {
      const el = document.createElement('div');
      el.className = 'tad';
      let n = 5;
      el.innerHTML = `<div class="tadT">REKLAM · TEST MODU</div><div class="tadN">${n}</div><div class="tadR">${reason}</div><button class="tadX" disabled>Kapat</button>`;
      document.body.appendChild(el);
      const btn = el.querySelector('button')!;
      const iv = setInterval(() => {
        n--; (el.querySelector('.tadN') as HTMLElement).textContent = n > 0 ? String(n) : '✓';
        if (n <= 0) { clearInterval(iv); btn.disabled = false; btn.textContent = 'Ödülü al'; }
      }, 1000);
      btn.onclick = () => { el.remove(); resolve(n <= 0); };
    });
  }
}

class TestStore implements Store {
  private key = 'sehir-taksi-test-iap';
  private owned(): ProductId[] { try { return JSON.parse(localStorage.getItem(this.key) ?? '[]'); } catch { return []; } }
  price(id: ProductId) { return PRODUCTS.find(p => p.id === id)!.testPrice; }
  async purchase(id: ProductId) {
    const p = PRODUCTS.find(x => x.id === id)!;
    const v = await modal(`<b>Test satın alma</b><p>${p.title} — ${p.testPrice}</p><p class="small">Test modu: gerçek ödeme alınmaz.</p>`,
      [{ label: 'İptal', value: 'no' }, { label: 'Satın al (test)', value: 'yes', primary: true }]);
    if (v !== 'yes') return false;
    if (p.kind === 'non_consumable') { try { localStorage.setItem(this.key, JSON.stringify([...new Set([...this.owned(), id])])); } catch { /* */ } }
    return true;
  }
  async restore() { return this.owned(); }
}

class TestNotify implements Notify {
  scheduleComeback(text: string, afterHours: number) { console.info(`[bildirim · test] ${afterHours} sa sonra: ${text}`); }
  cancelAll() { /* test modunda bir şey yok */ }
}

export const ads: Ads = new TestAds();
export const store: Store = new TestStore();
export const notify: Notify = new TestNotify();
export const TEST_MODE = true;
export { modal };

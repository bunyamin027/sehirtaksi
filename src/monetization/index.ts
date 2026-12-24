// Gelir katmanı: ödüllü reklam, uygulama içi satın alma, yerel bildirim.
// Şu an TEST MODU: tarayıcıda sahte reklam/satın alma ekranları. Gerçek para hareketi yok.
// Faz 6'da Capacitor ile değiştirilecek:
//   Ads    → @capacitor-community/admob (RewardedAd)       — AdMob uygulama + reklam birimi kimliği gerekir
//   Store  → @revenuecat/purchases-capacitor               — RevenueCat API anahtarı + mağaza ürünleri gerekir
//   Notify → @capacitor/local-notifications
import { PRODUCTS, type ProductId } from '../game/catalog';

export interface Ads {
  showRewarded(reason: string): Promise<boolean>;
  /** AB/İngiltere: reklam onayını değiştirme girişi gerekiyorsa true (UMP) */
  privacyRequired?(): boolean;
  showPrivacy?(): Promise<void>;
}
export interface Store {
  price(id: ProductId): string;
  purchase(id: ProductId): Promise<boolean>;
  restore(): Promise<ProductId[]>;     // sahip olunan kalıcı ürünler
}
export interface Notify { scheduleComeback(text: string, afterHours: number): void | Promise<void>; cancelAll(): void | Promise<void> }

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

// ---------------------------------------------------------------- gerçek (Capacitor)
import { Capacitor } from '@capacitor/core';

const IS_NATIVE = Capacitor.isNativePlatform();
const IS_IOS = Capacitor.getPlatform() === 'ios';
const env = import.meta.env as Record<string, string | undefined>;

// AdMob: .env dosyasında gerçek kimlikler yoksa Google'ın herkese açık TEST reklam birimleri kullanılır.
const ADMOB_REWARDED = IS_IOS
  ? env.VITE_ADMOB_REWARDED_IOS ?? 'ca-app-pub-3940256099942544/1712485313'
  : env.VITE_ADMOB_REWARDED_ANDROID ?? 'ca-app-pub-3940256099942544/5224354917';
const ADMOB_TESTING = !(IS_IOS ? env.VITE_ADMOB_REWARDED_IOS : env.VITE_ADMOB_REWARDED_ANDROID);
// RevenueCat: anahtar yoksa satın almalar test modunda kalır.
const RC_KEY = IS_IOS ? env.VITE_REVENUECAT_IOS : env.VITE_REVENUECAT_ANDROID;

class NativeAds implements Ads {
  private privacy = false;
  private npa = false;
  privacyRequired() { return this.privacy; }
  async showPrivacy() {
    const { AdMob } = await import('@capacitor-community/admob');
    await AdMob.showPrivacyOptionsForm().catch(e => console.warn('UMP', e));
  }
  /** Uygulama açılır açılmaz başlar: onay ve izin istemleri ilk reklamdan önce sorulur. */
  private ready = (async () => {
    const { AdMob, AdmobConsentStatus } = await import('@capacitor-community/admob');
    // iOS: önce izleme izni (ATT), sonra AB/İngiltere için Google UMP onay formu (gerekiyorsa)
    if (IS_IOS) {
      // iOS, uygulama henüz "active" değilken gelen isteği pencere göstermeden geri çevirir (notDetermined kalır);
      // açılışta tam bu oluyordu. Kullanıcı yanıtlayana kadar yeniden iste.
      const status = () => AdMob.trackingAuthorizationStatus().then(r => r.status as string, () => 'denied');
      let st = await status();
      for (let i = 0; st === 'notDetermined' && i < 60; i++) {
        if (i) await new Promise(r => setTimeout(r, 500));
        await AdMob.requestTrackingAuthorization().catch(() => {});
        st = await status();
      }
      this.npa = st !== 'authorized';
    }
    // İzleme reddedildiyse: onay formu gösterme, yalnızca kişiselleştirilmemiş reklam iste
    if (!this.npa) try {
      const info = await AdMob.requestConsentInfo();
      if (info.isConsentFormAvailable && info.status === AdmobConsentStatus.REQUIRED) await AdMob.showConsentForm();
      const after = await AdMob.requestConsentInfo();
      this.privacy = after.privacyOptionsRequirementStatus === 'REQUIRED';
    } catch (e) { console.warn('UMP', e); }
    await AdMob.initialize({ initializeForTesting: ADMOB_TESTING });
  })();
  async showRewarded(): Promise<boolean> {
    const { AdMob, RewardAdPluginEvents } = await import('@capacitor-community/admob');
    try {
      await this.ready;
      await AdMob.prepareRewardVideoAd({ adId: ADMOB_REWARDED, isTesting: ADMOB_TESTING, npa: this.npa });
    } catch { return false; }
    return new Promise(resolve => {
      let rewarded = false; const hs: { remove(): Promise<void> }[] = [];
      const done = (v: boolean) => { hs.forEach(h => h.remove()); resolve(v); };
      Promise.all([
        AdMob.addListener(RewardAdPluginEvents.Rewarded, () => { rewarded = true; }),
        AdMob.addListener(RewardAdPluginEvents.Dismissed, () => done(rewarded)),
        AdMob.addListener(RewardAdPluginEvents.FailedToShow, () => done(false)),
      ]).then(h => { hs.push(...h); AdMob.showRewardVideoAd().catch(() => done(false)); });
    });
  }
}

class NativeStore implements Store {
  private prices = new Map<string, string>();
  private ready = (async () => {
    const { Purchases, PRODUCT_CATEGORY } = await import('@revenuecat/purchases-capacitor');
    await Purchases.configure({ apiKey: RC_KEY! });
    const { products } = await Purchases.getProducts({ productIdentifiers: PRODUCTS.map(p => p.id), type: PRODUCT_CATEGORY.NON_SUBSCRIPTION });
    for (const p of products) this.prices.set(p.identifier, p.priceString);
  })().catch(e => console.warn('RevenueCat', e));
  price(id: ProductId) { return this.prices.get(id) ?? '…'; }
  async purchase(id: ProductId) {
    const { Purchases, PRODUCT_CATEGORY } = await import('@revenuecat/purchases-capacitor');
    await this.ready;
    try {
      const { products } = await Purchases.getProducts({ productIdentifiers: [id], type: PRODUCT_CATEGORY.NON_SUBSCRIPTION });
      if (!products[0]) return false;
      await Purchases.purchaseStoreProduct({ product: products[0] });
      return true;
    } catch { return false; } // kullanıcı iptal etti ya da hata
  }
  async restore() {
    const { Purchases } = await import('@revenuecat/purchases-capacitor');
    await this.ready;
    const { customerInfo } = await Purchases.restorePurchases();
    const owned = new Set(customerInfo.nonSubscriptionTransactions.map(t => t.productIdentifier));
    return PRODUCTS.filter(p => p.kind === 'non_consumable' && owned.has(p.id)).map(p => p.id);
  }
}

class NativeNotify implements Notify {
  async scheduleComeback(text: string, afterHours: number) {
    const { LocalNotifications } = await import('@capacitor/local-notifications');
    const perm = await LocalNotifications.checkPermissions();
    if (perm.display !== 'granted') return; // izin oyunun içinden, uygun anda istenir
    await LocalNotifications.cancel({ notifications: [{ id: 1 }] });
    await LocalNotifications.schedule({ notifications: [{
      id: 1, title: 'Şehir Taksi', body: text, schedule: { at: new Date(Date.now() + afterHours * 3600_000), allowWhileIdle: true },
    }] });
  }
  async cancelAll() {
    const { LocalNotifications } = await import('@capacitor/local-notifications');
    await LocalNotifications.cancel({ notifications: [{ id: 1 }] }).catch(() => {});
  }
}

/** Bildirim izni: ilk yolculuktan sonra bir kez sorulur (açılışta sormak reddedilme oranını artırır). */
export async function askNotificationPermission() {
  if (!IS_NATIVE) return;
  const { LocalNotifications } = await import('@capacitor/local-notifications');
  const p = await LocalNotifications.checkPermissions();
  if (p.display === 'prompt' || p.display === 'prompt-with-rationale') await LocalNotifications.requestPermissions();
}

export const ads: Ads = IS_NATIVE ? new NativeAds() : new TestAds();
export const store: Store = IS_NATIVE && RC_KEY ? new NativeStore() : new TestStore();
export const notify: Notify = IS_NATIVE ? new NativeNotify() : new TestNotify();
/** Satın almalar simüle mi? (Garajda uyarı gösterilir.) */
export const TEST_MODE = !(IS_NATIVE && RC_KEY);
export const ADS_TEST_MODE = !IS_NATIVE || ADMOB_TESTING;
export { modal };

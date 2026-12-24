// Telefon kabuğu: durum çubuğu, açılış ekranı, Android geri tuşu, uygulama ön/arka plan.
import { Capacitor } from '@capacitor/core';

/** İlk iş: durum çubuğu ve açılış ekranı (şehir seçimi de tam ekran olsun). */
export async function hideSplash() {
  if (!Capacitor.isNativePlatform()) return;
  const [{ StatusBar }, { SplashScreen }] = await Promise.all([import('@capacitor/status-bar'), import('@capacitor/splash-screen')]);
  StatusBar.hide().catch(() => {});
  SplashScreen.hide().catch(() => {});
}

export async function initNative(h: { back(): boolean }) {
  if (!Capacitor.isNativePlatform()) return;
  const { App } = await import('@capacitor/app');
  // Android geri tuşu: önce açık paneli kapat, yoksa uygulamayı arka plana al
  App.addListener('backButton', () => { if (!h.back()) App.minimizeApp(); });
}

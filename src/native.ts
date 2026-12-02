// Telefon kabuğu: durum çubuğu, açılış ekranı, Android geri tuşu, uygulama ön/arka plan.
import { Capacitor } from '@capacitor/core';

export async function initNative(h: { back(): boolean }) {
  if (!Capacitor.isNativePlatform()) return;
  const [{ StatusBar }, { SplashScreen }, { App }] = await Promise.all([
    import('@capacitor/status-bar'), import('@capacitor/splash-screen'), import('@capacitor/app'),
  ]);
  StatusBar.hide().catch(() => {});
  SplashScreen.hide().catch(() => {});
  // Android geri tuşu: önce açık paneli kapat, yoksa uygulamayı arka plana al
  App.addListener('backButton', () => { if (!h.back()) App.minimizeApp(); });
}

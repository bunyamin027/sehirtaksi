import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.kahramanapp.sehirtaksi',
  appName: 'Şehir Taksi',
  webDir: 'dist',
  backgroundColor: '#15161a',
  ios: { contentInset: 'never', scrollEnabled: false },
  android: { allowMixedContent: false },
  plugins: {
    // Android: durum ve gezinme çubuğu baştan gizli, harita kenardan kenara
    SystemBars: { hidden: true, initialViewportFitValueHint: 'cover' },
    SplashScreen: { launchShowDuration: 800, backgroundColor: '#15161a', showSpinner: false, launchAutoHide: true },
    LocalNotifications: { iconColor: '#f7c600' },
  },
};

export default config;

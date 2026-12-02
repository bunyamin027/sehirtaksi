import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.kahramanapp.sehirtaksi',
  appName: 'Şehir Taksi',
  webDir: 'dist',
  backgroundColor: '#15161a',
  ios: { contentInset: 'never', scrollEnabled: false },
  android: { allowMixedContent: false },
  plugins: {
    SplashScreen: { launchShowDuration: 800, backgroundColor: '#15161a', showSpinner: false, launchAutoHide: true },
    LocalNotifications: { iconColor: '#f7c600' },
  },
};

export default config;

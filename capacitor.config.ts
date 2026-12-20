import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.vow.app',
  appName: 'VOW',
  webDir: 'dist',
  plugins: {
    LocalNotifications: {
      smallIcon: 'ic_stat_vow',
    },
    SplashScreen: {
      launchShowDuration: 1400,
      launchAutoHide: false,
      androidScaleType: 'CENTER_INSIDE',
      showSpinner: false,
      launchFadeOutDuration: 180,
      splashFullScreen: true,
      splashImmersive: true,
    },
    StatusBar: {
      // VOW uses a light background, so Android should render dark icons/text.
      style: 'DARK',
      backgroundColor: '#F7F7F5',
    },
    Keyboard: {
      resize: 'body',
      resizeOnFullScreen: true,
    },
  },
  ios: {
    contentInset: 'automatic',
  },
};

export default config;

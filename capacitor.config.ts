import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'io.huellasvr.app',
  appName: 'Huellas VR',
  webDir: 'dist',
  server: {
    androidScheme: 'https',
    allowNavigation: ['fdoahch-glitch.github.io']
  },
  plugins: {
    SplashScreen: {
      launchShowDuration: 0
    }
  }
};

export default config;

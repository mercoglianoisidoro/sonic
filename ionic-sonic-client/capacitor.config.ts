import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'io.ionic.starter',
  appName: 'ionic-sonic-client',
  webDir: 'www',
  server: {
    hostname: 'localhost',
    androidScheme: 'http',
    iosScheme: 'https',
    cleartext: true
  }
};

export default config;

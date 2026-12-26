import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.smartcanteen.app',
  appName: 'Smart Canteen',
  webDir: 'dist',
  server: {
    androidScheme: 'https',
  },
};

export default config;

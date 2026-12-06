import type { CapacitorConfig } from '@capacitor/cli'

const androidApp = process.env.LIMITLESS_ANDROID_APP === '1'
const iosApp = process.env.LIMITLESS_IOS_APP === '1'
const mobileApp = androidApp || iosApp

const config: CapacitorConfig = {
  appId: mobileApp ? 'app.limitless.mobile' : 'app.limitless.telegramtest',
  appName: mobileApp ? 'Limitless' : 'Limitless Test Lab',
  webDir: mobileApp ? 'dist' : 'dist-telegram-lab',
  android: {
    path: androidApp ? 'android' : 'mobile-lab/android',
    ...(androidApp ? { webContentsDebuggingEnabled: false, loggingBehavior: 'none' } as const : {}),
  },
  ios: {
    path: iosApp ? 'ios' : 'mobile-lab/ios',
    ...(iosApp ? { webContentsDebuggingEnabled: false, loggingBehavior: 'none' } as const : {}),
  },
  server: {
    hostname: 'localhost',
    androidScheme: 'https',
  },
}

export default config

import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../', import.meta.url))
const cli = fileURLToPath(new URL('../node_modules/@capacitor/cli/bin/capacitor', import.meta.url))
const platform = process.argv[2]
if (platform !== 'android' && platform !== 'ios') throw new Error('Choose android or ios.')

execFileSync(process.execPath, [cli, 'sync', platform], {
  cwd: root,
  env: {
    ...process.env,
    LIMITLESS_ANDROID_APP: platform === 'android' ? '1' : '0',
    LIMITLESS_IOS_APP: platform === 'ios' ? '1' : '0',
  },
  stdio: 'inherit',
})

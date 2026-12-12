import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { MemoryStorage, TelegramClient, User, WebCryptoProvider, WebPlatform, tl } from '@mtcute/web'
import { initSync } from '@mtcute/wasm'

const require = createRequire(import.meta.url)
const wasmInput = readFileSync(require.resolve('@mtcute/wasm/mtcute.wasm'))

class NodeTelegramCrypto extends WebCryptoProvider {
  async initialize() { initSync(wasmInput) }
}

export function createCodeClient(config) {
  const platform = new WebPlatform()
  platform.isOnline = () => true
  platform.onNetworkChanged = () => () => {}
  return new TelegramClient({
    ...config,
    crypto: new NodeTelegramCrypto(),
    platform,
    storage: new MemoryStorage(),
    disableUpdates: true,
    logLevel: 0,
  })
}

export async function startTelegramCode(config, phone, signal) {
  const client = createCodeClient(config)
  try {
    const sent = await client.sendCode({ phone, abortSignal: signal })
    // A fresh connection should return a challenge. Never hand off an authorized session.
    if (sent instanceof User) throw new Error('Unexpected Telegram authorization')
    return { session: await client.exportSession(), code: {
      type: sent.type, phoneCodeHash: sent.phoneCodeHash, nextType: sent.nextType,
      timeout: sent.timeout, length: sent.length,
    } }
  } finally {
    await client.destroy()
  }
}

export function telegramCodeFailure(error) {
  if (tl.RpcError.is(error)) {
    const wait = /^FLOOD_WAIT_(\d+)$/.exec(error.text)
    if (wait) return { status: 429, message: `Telegram asks you to wait ${wait[1]} seconds before trying again.` }
    if (error.text === 'PHONE_NUMBER_INVALID') return { status: 400, message: 'Check the country code and phone number.' }
    if (error.text === 'PHONE_NUMBER_BANNED') return { status: 403, message: 'Telegram rejected this phone number.' }
  }
  return { status: 502, message: 'Telegram could not send a code. Try again shortly.' }
}

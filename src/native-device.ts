import { Capacitor, registerPlugin } from '@capacitor/core'

type TelegramConfig = { apiId: number; apiHash: string }
export type DeviceStatus = { configured: boolean; savedSession: boolean }

interface LimitlessDevice {
  status(): Promise<DeviceStatus>
  configure(config: TelegramConfig): Promise<void>
  readConfig(): Promise<TelegramConfig>
  readSession(): Promise<{ session?: string }>
  saveSession(options: { session: string }): Promise<void>
  clearSession(): Promise<void>
  beginFile(options: { name: string; mime: string; size: string }): Promise<{ key: string }>
  appendFile(options: { key: string; data: string }): Promise<void>
  saveFile(options: { key: string }): Promise<{ saved: boolean; location: string }>
  shareFile(options: { key: string }): Promise<{ shared: boolean } | void>
  openFile(options: { key: string }): Promise<void>
  discardFile(options: { key: string }): Promise<void>
}

const platform = Capacitor.getPlatform()
const isIOSApp = platform === 'ios'
export const isNativeApp = isIOSApp || platform === 'android'
export const isAndroidApp = platform === 'android'
export const deviceName = isIOSApp ? 'iOS' : 'Android'
export const deviceSaveLabel = isIOSApp ? 'Save to Files' : 'Save to Downloads'
export const nativeDevice = registerPlugin<LimitlessDevice>('LimitlessDevice')

export async function importDeviceSetup(file: File) {
  const invalidSetup = `Choose the Limitless ${deviceName} setup file.`
  if (file.size > 4096) throw new Error(invalidSetup)
  let data: (TelegramConfig & { format: string; version: number }) | undefined
  try { data = JSON.parse(await file.text()) } catch { /* The file is checked below. */ }
  if (data?.format !== 'limitless-android-setup' || data.version !== 1 || !Number.isInteger(data.apiId)
    || data.apiId < 1 || data.apiId > 2_147_483_647 || typeof data.apiHash !== 'string' || !/^[a-f\d]{32}$/i.test(data.apiHash)) {
    throw new Error(invalidSetup)
  }
  await nativeDevice.configure({ apiId: data.apiId, apiHash: data.apiHash })
}

function encodeChunk(bytes: Uint8Array) {
  let binary = ''
  for (let offset = 0; offset < bytes.length; offset += 8192) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + 8192))
  }
  return btoa(binary)
}

let exportingFile = false

export async function exportDeviceFile(file: Blob, name: string, action: 'save' | 'share' | 'open') {
  if (exportingFile) throw new Error('Finish saving or sharing the current file first.')
  exportingFile = true
  let key: string | undefined
  try {
    const transfer = await nativeDevice.beginFile({ name, mime: file.type, size: String(file.size) })
    key = transfer.key
    const chunkBytes = 256 * 1024
    for (let start = 0; start < file.size; start += chunkBytes) {
      const bytes = new Uint8Array(await file.slice(start, start + chunkBytes).arrayBuffer())
      await nativeDevice.appendFile({ key, data: encodeChunk(bytes) })
    }
    if (action === 'share') {
      const result = await nativeDevice.shareFile({ key })
      return result ? result.shared ? 'File shared.' : 'Share cancelled.' : 'Share sheet opened.'
    }
    if (action === 'open') {
      await nativeDevice.openFile({ key })
      return 'Opened in your PDF viewer.'
    }
    const result = await nativeDevice.saveFile({ key })
    return result.saved ? `Saved to ${result.location}.` : 'Save cancelled.'
  } finally {
    if (key !== undefined) await nativeDevice.discardFile({ key }).catch(() => {})
    exportingFile = false
  }
}

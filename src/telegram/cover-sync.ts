import { applySyncedCover, queueLegacyCover, readAlbumCovers, readCoverSync, type CoverChange } from '../storage'
import type { SavedSession } from './saved-client'

export const coverCaption = 'Limitless album cover sync v1'
export const coverFilePattern = /^limitless-cover-([0-9a-f]{64})-([0-9a-f-]{36})\.ltc$/
export const coverSizeLimit = 2 * 1024 * 1024

async function coverHash(key: string) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(key))
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('')
}

export async function makeCoverRecord(change: CoverChange) {
  const hash = await coverHash(change.key)
  return new File([JSON.stringify(change)], `limitless-cover-${hash}-${change.operation}.ltc`, { type: 'application/octet-stream' })
}

export async function parseCoverRecord(blob: Blob, name: string): Promise<CoverChange> {
  const match = coverFilePattern.exec(name)
  const record = JSON.parse(await blob.text()) as Partial<CoverChange> | null
  if (!match || !record || typeof record.key !== 'string' || record.operation !== match[2]
    || !/^(path:\[|chat:-?\d+$)/.test(record.key) || await coverHash(record.key) !== match[1]
    || (record.image !== null && (typeof record.image !== 'string' || !/^data:image\/jpeg;base64,\/9j\/[A-Za-z0-9+/]+={0,2}$/.test(record.image)))) {
    throw new Error('Telegram returned an invalid album cover.')
  }
  return { key: record.key, operation: record.operation, image: record.image }
}

export async function syncAlbumCovers(client: SavedSession, signal: AbortSignal) {
  const account = client.accountId
  const [remote, local] = await Promise.all([client.findCoverRecords(signal), readCoverSync(account)])
  const known = new Map(await Promise.all(local.map(async row => [await coverHash(row.key), row] as const)))
  for (const record of remote.latest.values()) {
    signal.throwIfAborted()
    if (record.id <= (known.get(record.hash)?.messageId ?? 0)) continue
    const change = await parseCoverRecord(await client.downloadCoverRecord(record.media, signal), record.name)
    signal.throwIfAborted()
    await applySyncedCover(account, change, record.id)
  }

  for (const cover of await readAlbumCovers(account)) {
    await queueLegacyCover(account, cover)
  }
  for (const { pending } of await readCoverSync(account)) {
    signal.throwIfAborted()
    if (!pending) continue
    const confirmed = remote.confirmed.get(pending.operation)
    const id = confirmed?.hash === await coverHash(pending.key)
      ? confirmed.id : await client.publishCoverRecord(await makeCoverRecord(pending), pending.operation, signal)
    signal.throwIfAborted()
    await applySyncedCover(account, pending, id)
    // A previously confirmed write can already have been superseded on another device.
    const latest = remote.latest.get(await coverHash(pending.key))
    if (latest && latest.id > id) {
      const change = await parseCoverRecord(await client.downloadCoverRecord(latest.media, signal), latest.name)
      signal.throwIfAborted()
      await applySyncedCover(account, change, latest.id)
    }
  }
}

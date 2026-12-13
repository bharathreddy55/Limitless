import { applySyncedCover, queueLegacyCover, readAlbumCovers, readCoverSync, type CoverChange } from '../storage'
import type { SavedCoverRecord, SavedSession } from './saved-client'
import { describeFailure, TelegramError } from './connection'
import { tl } from '@mtcute/web'

export const coverCaption = 'Limitless album cover sync v1'
export const coverFilePattern = /^limitless-cover-([0-9a-f]{64})-([0-9a-f-]{36})\.ltc$/
export const coverSizeLimit = 2 * 1024 * 1024

export function coverSyncError(reason: unknown, action: string, stage?: string) {
  const detail = describeFailure(reason, '', 'production')
  if (detail) return new TelegramError(`${action}. ${detail}`)
  const code = tl.RpcError.is(reason) ? String(reason.code)
    : reason instanceof TypeError ? 'TYPE' : reason instanceof RangeError ? 'RANGE' : 'UNKNOWN'
  return new TelegramError(stage ? `${action} (${stage}-${code}).` : `${action}.`)
}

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
    throw new TelegramError('Telegram returned an invalid album cover.')
  }
  return { key: record.key, operation: record.operation, image: record.image }
}

export async function syncAlbumCovers(client: SavedSession, signal: AbortSignal) {
  const account = client.accountId
  const [remote, local] = await Promise.all([
    client.findCoverRecords(signal).catch(reason => {
      if (reason instanceof TelegramError) throw reason
      throw coverSyncError(reason, 'Couldn’t find album covers in Saved Messages', 'COVER-LOOKUP')
    }),
    readCoverSync(account),
  ])
  const known = new Map(await Promise.all(local.map(async row => [await coverHash(row.key), row] as const)))
  let failure = remote.warning
  async function receive(record: SavedCoverRecord) {
    try {
      const change = await parseCoverRecord(await client.downloadCoverRecord(record.media, signal), record.name)
      signal.throwIfAborted()
      await applySyncedCover(account, change, record.id)
    } catch (reason) {
      signal.throwIfAborted()
      failure ??= coverSyncError(reason, 'Couldn’t download one or more album covers')
    }
  }
  for (const record of remote.latest.values()) {
    signal.throwIfAborted()
    if (record.id <= (known.get(record.hash)?.messageId ?? 0)) continue
    await receive(record)
  }

  if (!remote.warning) {
    for (const cover of await readAlbumCovers(account)) {
      if (!remote.latest.has(await coverHash(cover.key))) await queueLegacyCover(account, cover)
    }
  }
  for (const { pending } of await readCoverSync(account)) {
    signal.throwIfAborted()
    if (!pending) continue
    try {
      const hash = await coverHash(pending.key)
      const confirmed = remote.confirmed.get(pending.operation)
      const id = confirmed?.hash === hash
        ? confirmed.id : await client.publishCoverRecord(await makeCoverRecord(pending), pending.operation, signal)
      signal.throwIfAborted()
      await applySyncedCover(account, pending, id)
      // A previously confirmed write can already have been superseded on another device.
      const latest = remote.latest.get(hash)
      if (latest && latest.id > id) await receive(latest)
    } catch (reason) {
      signal.throwIfAborted()
      failure ??= coverSyncError(reason, 'Couldn’t save one or more album covers to Telegram')
    }
  }
  if (failure) throw failure
}

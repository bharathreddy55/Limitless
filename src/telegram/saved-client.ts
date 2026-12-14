import { FileLocation, Long, Message, PeersIndex, Photo, RawDocument, getMarkedPeerId, networkMiddlewares, tl, type Chat, type TelegramClient } from '@mtcute/web'
import { createConnection, describeFailure, isExpiredTelegramSession, telegramWaitSeconds, TelegramError } from './connection'
import { deviceName, nativeDevice, isNativeApp } from '../native-device'
import { fileKind, photoMime, type RemoteDisplayFile } from '../library'
import type { TelegramChatAddress } from '../storage'
import { encryptedIndexCaption, encryptedIndexFilename, encryptedIndexSizeLimit } from './encrypted-index'
import { canResumeUpload, createUploadParts } from './resumable-upload'
import type { PhotoCount } from './album-photo-counts'
import { coverCaption, coverFilePattern, coverSizeLimit, coverSyncError } from './cover-sync'

const PAGE_SIZE = 30
export const downloadLimit = 100 * 1024 * 1024
export const previewLimit = 16 * 1024 * 1024
const thumbnailLimit = 256 * 1024
const downloadPartKiB = 256
const downloadPartBytes = downloadPartKiB * 1024
export type HistoryOffset = { id: number; date: number }
export type ArchivedChat = { title: string; chatId: number; channelId?: number; archive: true }
type FileSource = TelegramChatAddress | ArchivedChat | null
export type UploadId = { low: number; high: number }
type UploadProgress = (sent: number, total: number) => void
export type StagedUpload = {
  readonly uploaded: number
  reset(): void
  checkpoint(): UploadCheckpoint
  run(signal: AbortSignal, onProgress: UploadProgress): Promise<SavedFile>
}
export type SavedFile = RemoteDisplayFile & {
  accountId: number
  messageId: number
  media: RawDocument | Photo
  source: FileSource
}
type DownloadBuffer = { parts: Uint8Array<ArrayBuffer>[]; received: number }
export type ResumableDownload = {
  readonly received: number
  run(signal: AbortSignal, onProgress: (received: number, total: number) => void): Promise<Blob>
}

const emptyDownload = (): DownloadBuffer => ({ parts: [], received: 0 })
const sameImage = (left: SavedFile, right: SavedFile) =>
  left.media.raw._ === right.media.raw._ && String(left.media.raw.id) === String(right.media.raw.id)

export function newUploadId(): UploadId {
  const [low, high] = crypto.getRandomValues(new Int32Array(2))
  return { low: low || (high ? 0 : 1), high }
}

export function isDuplicateUpload(error: unknown) {
  return tl.RpcError.is(error, 'RANDOM_ID_DUPLICATE')
}

export class UploadConfirmationPending extends TelegramError {}

type UploadReceipt = {
  document?: Pick<tl.RawDocument, 'id' | 'accessHash' | 'fileReference'>
  lastMessageId?: number
  messageId?: number
  attempted?: boolean
  accepted?: boolean
}

export type UploadCheckpoint = Omit<UploadReceipt, 'document'> & {
  document?: { id: string; accessHash: string; fileReference: Uint8Array }
}

async function uploadHistory(client: Pick<TelegramClient, 'call'>, peer: tl.TypeInputPeer, signal: AbortSignal, minId: number, limit: number) {
  const page = await client.call({
    _: 'messages.getHistory', peer, offsetId: 0, offsetDate: 0, addOffset: 0, maxId: 0, minId, limit, hash: Long.ZERO,
  }, { abortSignal: signal })
  return 'messages' in page ? page.messages : []
}

async function uploadMessage(client: Pick<TelegramClient, 'call'>, peer: tl.TypeInputPeer, messageId: number, signal: AbortSignal) {
  const id: tl.TypeInputMessage[] = [{ _: 'inputMessageID', id: messageId }]
  const options = { abortSignal: signal }
  const page = peer._ === 'inputPeerChannel'
    ? await client.call({ _: 'channels.getMessages', channel: { ...peer, _: 'inputChannel' }, id }, options)
    : peer._ === 'inputPeerChannelFromMessage'
      ? await client.call({ _: 'channels.getMessages', channel: { ...peer, _: 'inputChannelFromMessage' }, id }, options)
      : await client.call({ _: 'messages.getMessages', id }, options)
  return 'messages' in page ? page.messages.find(message => message.id === messageId) : undefined
}

export async function sendUploadedDocument(client: Pick<TelegramClient, 'call'>, file: File,
  stage: () => Promise<tl.TypeInputFile>, peer: tl.TypeInputPeer, destinationId: number,
  randomId: Long, caption: string, signal: AbortSignal, receipt: UploadReceipt) {
  function matches(raw: tl.TypeMessage): raw is tl.RawMessage {
    return raw._ === 'message' && getMarkedPeerId(raw.peerId) === destinationId && raw.message === caption &&
      raw.media?._ === 'messageMediaDocument' && raw.media.document?._ === 'document' &&
      raw.media.document.id.eq(receipt.document!.id) && raw.media.document.size === file.size
  }

  function ignoreUnavailableMessage(reason: unknown) {
    if (isExpiredTelegramSession(reason) || telegramWaitSeconds(reason) !== undefined) throw reason
  }

  async function recover() {
    if (receipt.messageId !== undefined) {
      const raw = await uploadMessage(client, peer, receipt.messageId, signal).catch(ignoreUnavailableMessage)
      signal.throwIfAborted()
      if (raw && matches(raw)) return new Message(raw, new PeersIndex())
    }
    const before = receipt.lastMessageId
    if (before === undefined) return
    const recent = await uploadHistory(client, peer, signal, before, PAGE_SIZE).catch(reason => {
      ignoreUnavailableMessage(reason)
      return []
    })
    signal.throwIfAborted()
    const candidates = recent.filter(matches).filter(raw => raw.id > before)
    if (candidates.length === 1) return new Message(candidates[0], new PeersIndex())
  }

  const pending = () => new UploadConfirmationPending('Telegram received the send request. The file is still awaiting verification.')
  if (receipt.attempted && receipt.document) {
    const message = await recover()
    if (message) return message
    if (receipt.accepted) throw pending()
  }
  if (!receipt.document) {
    const prepared = await client.call({
      _: 'messages.uploadMedia', peer,
      media: {
        _: 'inputMediaUploadedDocument', file: await stage(), forceFile: true,
        mimeType: file.type || 'application/octet-stream',
        attributes: [{ _: 'documentAttributeFilename', fileName: file.name }],
      },
    }, { abortSignal: signal })
    if (prepared._ !== 'messageMediaDocument' || prepared.document?._ !== 'document' || prepared.document.size !== file.size) {
      throw new TelegramError('Telegram returned an incomplete document when preparing this upload.')
    }
    receipt.document = prepared.document
  }
  if (!receipt.attempted) {
    const recent = await uploadHistory(client, peer, signal, 0, 1).catch(ignoreUnavailableMessage)
    signal.throwIfAborted()
    if (recent) receipt.lastMessageId = recent.reduce((latest, message) => Math.max(latest, message.id), 0)
    receipt.attempted = true
  }

  const { id, accessHash, fileReference } = receipt.document
  let result: tl.TypeUpdates
  try {
    result = await client.call({
      _: 'messages.sendMedia', peer, randomId, message: caption,
      media: { _: 'inputMediaDocument', id: { _: 'inputDocument', id, accessHash, fileReference } },
    }, { abortSignal: signal })
  } catch (reason) {
    signal.throwIfAborted()
    if (isExpiredTelegramSession(reason)) throw reason
    if (isDuplicateUpload(reason)) receipt.accepted = true
    if (!tl.RpcError.is(reason) || receipt.accepted) {
      const message = await recover()
      if (message) return message
      if (receipt.accepted) throw pending()
    }
    if (tl.RpcError.is(reason) && /^FILE_REFERENCE(?:_(?:\d+|%d))?_(?:EXPIRED|INVALID)$/.test(reason.text)) receipt.document = undefined
    throw reason
  }

  receipt.accepted = true
  if (result._ === 'updateShortSentMessage') receipt.messageId = result.id
  else if (result._ === 'updates' || result._ === 'updatesCombined' || result._ === 'updateShort') {
    const updates = result._ === 'updateShort' ? [result.update] : result.updates
    for (const update of updates) {
      if (update._ === 'updateMessageID' && update.randomId.eq(randomId)) receipt.messageId = update.id
    }
    const candidates = updates.flatMap(update => (update._ === 'updateNewMessage' || update._ === 'updateNewChannelMessage') &&
      (receipt.messageId === undefined || update.message.id === receipt.messageId) && matches(update.message) ? [update.message] : [])
    if (candidates.length === 1) {
      return new Message(candidates[0], result._ === 'updateShort' ? new PeersIndex() : PeersIndex.from(result))
    }
  }
  const message = await recover()
  if (message) return message
  throw pending()
}

function privateGroupPeer(chat: Chat): tl.RawInputPeerChannel | undefined {
  if (chat.raw._ !== 'channel' || !chat.raw.accessHash) return
  if (chat.chatType !== 'supergroup' || !chat.isCreator || chat.isMin || chat.username || chat.usernames?.some((name) => name.active)) return
  const peer = chat.inputPeer
  if (peer._ !== 'inputPeerChannel') return
  return peer
}

export function groupCreationRejected(error: unknown) {
  return tl.RpcError.is(error) && [400, 401, 403, 404, 406, 420].includes(error.code)
}

const groupDescription = (id: string) => `Limitless subgroup ${id}`

function isEncryptedIndexMessage(accountId: number, message: Message) {
  return getMarkedPeerId(message.raw.peerId) === accountId && message.text === encryptedIndexCaption &&
    message.media instanceof RawDocument && message.media.fileName === encryptedIndexFilename
}

function coverRecord(accountId: number, message: tl.TypeMessage) {
  if (message._ !== 'message' || message.peerId._ !== 'peerUser' || message.peerId.userId !== accountId
    || message.message !== coverCaption || message.media?._ !== 'messageMediaDocument') return
  const document = message.media.document
  if (document?._ !== 'document') return
  const name = document.attributes.find(attribute => attribute._ === 'documentAttributeFilename')?.fileName
  const match = name && coverFilePattern.exec(name)
  if (!match || !name) return
  const media = new FileLocation({
    _: 'inputDocumentFileLocation', id: document.id, accessHash: document.accessHash,
    fileReference: document.fileReference, thumbSize: '',
  }, document.size, document.dcId)
  return { id: message.id, hash: match[1], operation: match[2], name, media }
}

export type SavedCoverRecord = NonNullable<ReturnType<typeof coverRecord>>

export async function findSavedCoverRecords(client: Pick<TelegramClient, 'call'>, account: number, signal: AbortSignal) {
  const latest = new Map<string, SavedCoverRecord>()
  const confirmed = new Map<string, SavedCoverRecord>()
  function collect(messages: tl.TypeMessage[]) {
    for (const message of messages) {
      const record = coverRecord(account, message)
      if (!record) continue
      if (record.id > (latest.get(record.hash)?.id ?? 0)) latest.set(record.hash, record)
      if (record.id > (confirmed.get(record.operation)?.id ?? 0)) confirmed.set(record.operation, record)
    }
  }
  const peer = { _: 'inputPeerSelf' } as const
  async function scan(search: boolean, offsetId = 0, firstPageOnly = false): Promise<number> {
    for (;;) {
      signal.throwIfAborted()
      const paging = { peer, offsetId, addOffset: 0, limit: PAGE_SIZE, maxId: 0, minId: 0, hash: Long.ZERO }
      const options = { abortSignal: signal }
      const page = search
        ? await client.call({ _: 'messages.search', ...paging, q: coverCaption,
          filter: { _: 'inputMessagesFilterDocument' }, minDate: 0, maxDate: 0 }, options)
        : await client.call({ _: 'messages.getHistory', ...paging, offsetDate: 0 }, options)
      if (!('messages' in page) || !Array.isArray(page.messages)) throw new TelegramError('Telegram returned an incomplete history response.')
      collect(page.messages)
      if (page._ === 'messages.messages' || !page.messages.length) return 0
      const next = page.messages.reduce((oldest, message) => Math.min(oldest, message.id), Infinity)
      if (next <= 0 || next >= (offsetId || Infinity)) throw new TelegramError('Telegram didn’t advance through Saved Messages.')
      if (firstPageOnly) return next
      offsetId = next
    }
  }

  function checkBlockingError(reason: unknown) {
    signal.throwIfAborted()
    if (isExpiredTelegramSession(reason) || (tl.RpcError.is(reason) && reason.code === 420)) throw reason
  }

  let older: number
  try {
    older = await scan(false, 0, true)
  } catch (reason) {
    checkBlockingError(reason)
    const warning = coverSyncError(reason, 'Couldn’t read recent Saved Messages', 'COVER-HISTORY')
    // Search still recovers indexed covers when the history request fails.
    try {
      await scan(true)
    } catch (reason) {
      checkBlockingError(reason)
      if (!latest.size) throw coverSyncError(reason, 'Couldn’t read or search Saved Messages', 'COVER-LOOKUP')
    }
    return { latest, confirmed, warning }
  }
  if (older) {
    try {
      await scan(true)
    } catch (reason) {
      checkBlockingError(reason)
      try {
        await scan(false, older)
      } catch (reason) {
        checkBlockingError(reason)
        return { latest, confirmed, warning: coverSyncError(reason, 'Couldn’t finish reading older Saved Messages', 'COVER-OLDER') }
      }
    }
  }
  return { latest, confirmed, warning: undefined }
}

function savedFile(accountId: number, message: Message, source: FileSource): SavedFile | undefined {
  if (getMarkedPeerId(message.raw.peerId) !== (source?.chatId ?? accountId)) return
  const media = message.media
  if (!(media instanceof Photo || media instanceof RawDocument)) return
  return {
    id: `telegram:${accountId}:${source ? `group:${source.chatId}` : 'self'}:${message.id}`,
    accountId,
    messageId: message.id,
    media,
    source,
    name: media instanceof Photo ? `Photo ${message.id}.jpg` : media.fileName || `Attachment ${message.id}`,
    mime: media instanceof Photo ? 'image/jpeg' : media.mimeType || 'application/octet-stream',
    bytes: media.fileSize,
    addedAt: message.date.getTime(),
    favorite: false,
    folderId: null,
  }
}

async function appTelegramConfig(): Promise<{ apiId: number; apiHash: string } | { apiId: number; login: 'broker' }> {
  if (isNativeApp) {
    try {
      return await nativeDevice.readConfig()
    } catch {
      throw new TelegramError(`${deviceName} could not load the Telegram setup. Choose the setup file again.`)
    }
  }
  const response = await fetch('/__limitless/telegram-config', {
    cache: 'no-store',
    signal: AbortSignal.timeout(5000),
  })
  if (!response.ok || !response.headers.get('content-type')?.startsWith('application/json')) {
    throw new TelegramError('Telegram sign-in needs to be configured on this Limitless server.')
  }
  return response.json()
}

async function requestProductionCode(phone: string) {
  const response = await fetch('/api/telegram-request-code', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ phone }),
    cache: 'no-store', signal: AbortSignal.timeout(25000),
  })
  const payload = response.headers.get('Content-Type')?.startsWith('application/json') ? await response.json() : null
  if (!response.ok) {
    const fallback = response.status === 429 ? 'Too many code requests. Wait a few minutes before trying again.' : 'Could not request the Telegram sign-in code. Try again.'
    throw new TelegramError(typeof payload?.message === 'string' ? payload.message : fallback)
  }
  if (typeof payload?.session !== 'string' || typeof payload.code?.phoneCodeHash !== 'string') {
    throw new TelegramError('Telegram did not return a sign-in challenge. Try again.')
  }
  return payload
}

export async function createSavedSession() {
  const config = await appTelegramConfig()
  const broker = 'login' in config && config.login === 'broker'
  const { TelegramClient } = await import('./client-constructor')
  // Telegram only requires the app hash for the initial code request in this flow.
  const connection = createConnection(TelegramClient, 'production', config.apiId, 'apiHash' in config ? config.apiHash : '0'.repeat(32), {
    middlewares: [
      (ctx, next) => next({ ...ctx, params: {
        ...ctx.params,
        timeout: ctx.params?.timeout ?? 25000,
        abortSignal: ctx.params?.abortSignal ?? AbortSignal.timeout(25000),
        floodSleepThreshold: ctx.params?.floodSleepThreshold ?? 0,
        // Creating a group has no Telegram idempotency key.
        maxRetryCount: ctx.request._ === 'channels.createChannel' ? 0 : ctx.params?.maxRetryCount,
      } }),
      ...networkMiddlewares.basic(),
    ],
  }, broker ? requestProductionCode : undefined)
  const { client } = connection
  const groupPeers = new Map<number, tl.RawInputPeerChannel>()
  const coverReceipts = new Map<string, UploadReceipt>()
  const archivePeers = new Map<number, tl.TypeInputPeer | null>()
  const thumbnailCache = new Map<string, Blob>()

  function rememberGroup(chat: Chat, peer: tl.RawInputPeerChannel): TelegramChatAddress {
    groupPeers.set(chat.id, peer)
    return { chatId: chat.id, channelId: peer.channelId }
  }

  async function inputPeer(source: FileSource, signal?: AbortSignal): Promise<'self' | tl.TypeInputPeer> {
    signal?.throwIfAborted()
    if (!source) return 'self'
    if ('archive' in source) {
      const peer = archivePeers.get(source.chatId)
      if (peer === undefined) throw new TelegramError('This chat is no longer in the archive. Refresh your albums.')
      return peer ?? await client.resolvePeer(source.chatId)
    }
    const cached = groupPeers.get(source.chatId)
    if (cached) return cached
    // Access hashes belong to the current Telegram sign-in. Resolve the saved ID again after a new sign-in.
    for await (const { peer: chat } of client.iterDialogs({ archived: 'keep' })) {
      signal?.throwIfAborted()
      if (chat.type !== 'chat' || chat.raw._ !== 'channel' || chat.raw.id !== source.channelId) continue
      const peer = privateGroupPeer(chat)
      if (!peer || chat.id !== source.chatId) break
      rememberGroup(chat, peer)
      return peer
    }
    throw new TelegramError('This subgroup’s private chat is unavailable. Check the group in Telegram.')
  }

  function checkAccount(file: SavedFile) {
    if (file.accountId !== connection.accountId) throw new TelegramError('Reconnect the account that owns this file.')
  }

  async function downloadWithin(media: FileLocation, mime: string, limit: number, signal: AbortSignal,
    stallTimeout: number, onProgress?: (received: number, total: number) => void, checkpoint?: DownloadBuffer) {
    const buffer = checkpoint ?? emptyDownload()
    const size = media.fileSize
    if (size !== undefined && buffer.received) onProgress?.(buffer.received, size)
    if (size !== buffer.received) {
      const resume = checkpoint && { offset: buffer.received, partSize: downloadPartKiB }
      for await (const chunk of client.downloadAsIterable(media, { abortSignal: signal, stallTimeout, ...resume })) {
        if (signal.aborted) throw signal.reason
        const received = buffer.received + chunk.length
        if (received > limit) throw new TelegramError('This file exceeds the size limit for this action.')
        if (size !== undefined && (received > size || (checkpoint && chunk.length !== Math.min(downloadPartBytes, size - buffer.received)))) {
          throw new TelegramError('Telegram returned an incomplete file part. Try downloading again.')
        }
        buffer.parts.push(Uint8Array.from(chunk))
        buffer.received = received
        onProgress?.(received, size ?? Number.NaN)
      }
    }
    if (signal.aborted) throw signal.reason
    if (size !== undefined && size !== buffer.received) {
      throw new TelegramError('The download stopped before the complete file arrived. Try again.')
    }
    return new Blob(buffer.parts, { type: mime })
  }

  async function currentFile(file: SavedFile, signal: AbortSignal) {
    checkAccount(file)
    const [message] = await client.getMessages(await inputPeer(file.source), [file.messageId])
    if (signal.aborted) throw signal.reason
    return message ? savedFile(file.accountId, message, file.source) : undefined
  }

  function stageDocument(file: File) {
    if (!canResumeUpload(file)) return
    return createUploadParts(client, file, () => {
      const { low, high } = newUploadId()
      return Long.fromBits(low, high)
    })
  }

  async function sendDocument(file: File, id: UploadId, source: FileSource, signal: AbortSignal,
    { parts = stageDocument(file), progressCallback, caption = '', receipt = {} }: {
      parts?: ReturnType<typeof stageDocument>; progressCallback?: UploadProgress; caption?: string; receipt?: UploadReceipt
    } = {}) {
    const destination = await inputPeer(source)
    const peer = destination === 'self' ? { _: 'inputPeerSelf' } as const : destination
    const progress = progressCallback ?? (() => {})
    async function stage() {
      try {
        return parts ? await parts.send(signal, progress)
          : (await client.uploadFile({ file, abortSignal: signal, progressCallback })).inputFile
      } catch (error) {
        signal.throwIfAborted()
        if (isExpiredTelegramSession(error) || tl.RpcError.is(error)) throw error
        throw new TelegramError(describeFailure(error, 'Couldn’t upload the file bytes to Telegram. Retry to continue this transfer.', 'production'))
      }
    }
    signal.throwIfAborted()
    try {
      return await sendUploadedDocument(client, file, stage, peer, source?.chatId ?? connection.accountId,
        Long.fromBits(id.low, id.high), caption, signal, receipt)
    } catch (error) {
      signal.throwIfAborted()
      if (isExpiredTelegramSession(error) || tl.RpcError.is(error)) throw error
      if (error instanceof TelegramError) throw error
      const fallback = receipt.attempted ? 'Telegram’s send confirmation didn’t arrive. Retry the same transfer.'
        : 'Telegram couldn’t prepare the uploaded file for sending. Retry the same transfer.'
      throw new TelegramError(describeFailure(error, fallback, 'production'))
    }
  }

  return {
    requestCode: connection.requestCode,
    resendCode: connection.resendCode,
    submitCode: connection.submitCode,
    submitPassword: connection.submitPassword,
    get accountId() { return connection.accountId },
    get authorized() { return connection.authorized },
    close: connection.close,
    verifySession: connection.verifySession,
    reconnect: connection.reconnect,
    resume: connection.resume,
    exportSession: () => client.exportSession(),

    async archivedChats(signal: AbortSignal) {
      const chats = new Map<number, ArchivedChat>()
      const peers = new Map<number, tl.TypeInputPeer | null>()
      for await (const { peer: chat } of client.iterDialogs({ archived: 'only' })) {
        signal.throwIfAborted()
        if (chat.type !== 'chat') continue
        if (chat.raw._ !== 'chat' && chat.raw._ !== 'channel' && chat.raw._ !== 'community') continue
        const channel = chat.raw._ !== 'chat' ? chat.raw : undefined
        const peer = channel && (chat.isMin || !channel.accessHash) ? null : chat.inputPeer
        if (peer && peer._ !== 'inputPeerChannel' && peer._ !== 'inputPeerChat') continue
        peers.set(chat.id, peer)
        chats.set(chat.id, { archive: true, chatId: chat.id, title: chat.displayName, channelId: channel?.id })
      }
      signal.throwIfAborted()
      archivePeers.clear()
      for (const [id, peer] of peers) archivePeers.set(id, peer)
      return [...chats.values()]
    },

    async createSubgroup(title: string, id: string) {
      const chat = await client.createSupergroup({ title, description: groupDescription(id) })
      const peer = privateGroupPeer(chat)
      if (!peer) throw new TelegramError('Telegram did not confirm a private group. Use Find created chat to check again.')
      return rememberGroup(chat, peer)
    },

    async findSubgroup(title: string, id: string) {
      for await (const { peer: chat } of client.iterDialogs({ archived: 'keep' })) {
        if (chat.type !== 'chat' || chat.displayName !== title) continue
        const peer = privateGroupPeer(chat)
        if (peer && (await client.getFullChat(peer)).bio === groupDescription(id)) return rememberGroup(chat, peer)
      }
    },

    async archiveSubgroup(source: TelegramChatAddress) {
      await client.archiveChats(await inputPeer(source))
    },

    async renameAlbumChat(source: Exclude<FileSource, null>, title: string) {
      await client.setChatTitle(await inputPeer(source), title)
    },

    async copyAlbumImage(file: SavedFile, destination: Exclude<FileSource, null>, claim: () => Promise<void>) {
      checkAccount(file)
      const source = await inputPeer(file.source)
      const [message] = await client.getMessages(source, [file.messageId])
      const current = message && savedFile(connection.accountId, message, file.source)
      if (!current || fileKind(current) !== 'image' || !sameImage(current, file)) {
        throw new TelegramError('The original image changed. Refresh the album and select it again.')
      }
      const toChatId = await inputPeer(destination)
      await claim()
      const forwarded = await client.forwardMessagesById({
        fromChatId: source, toChatId, messages: [file.messageId], noAuthor: true, silent: true,
      })
      const copy = forwarded.map(item => savedFile(connection.accountId, item, destination)).find(item => item && sameImage(item, current))
      if (!copy) {
        throw new TelegramError('Telegram did not confirm the same image in the destination. Check the destination before trying again.')
      }
      return copy
    },

    async findAlbumImageCopy(file: SavedFile, destination: Exclude<FileSource, null>) {
      checkAccount(file)
      const messages = await client.getHistory(await inputPeer(destination), { limit: PAGE_SIZE })
      return messages.map(message => savedFile(connection.accountId, message, destination)).find(item => item && sameImage(item, file))
    },

    async verifyAlbumImageCopy(file: SavedFile, destination: Exclude<FileSource, null>, messageId: number) {
      checkAccount(file)
      const [message] = await client.getMessages(await inputPeer(destination), [messageId])
      const copy = message && savedFile(connection.accountId, message, destination)
      if (!copy || !sameImage(copy, file)) {
        throw new TelegramError('The destination copy is unavailable. The original image was kept.')
      }
    },

    findCoverRecords: (signal: AbortSignal) => findSavedCoverRecords(client, connection.accountId, signal),

    async publishCoverRecord(file: File, operation: string, signal: AbortSignal) {
      if (file.size > coverSizeLimit) throw new TelegramError('This cover is too large to sync.')
      const hex = operation.replaceAll('-', '')
      const id = { low: parseInt(hex.slice(0, 8), 16) | 0, high: parseInt(hex.slice(8, 16), 16) | 0 }
      const receipt = coverReceipts.get(operation) ?? {}
      coverReceipts.set(operation, receipt)
      const message = await sendDocument(file, id, null, signal, { caption: coverCaption, receipt })
      const record = coverRecord(connection.accountId, message.raw)
      if (record?.name !== file.name) throw new TelegramError('Telegram did not confirm the album cover.')
      coverReceipts.delete(operation)
      return record.id
    },

    downloadCoverRecord(media: FileLocation, signal: AbortSignal) {
      return downloadWithin(media, 'application/octet-stream', coverSizeLimit, signal, 30000)
    },

    async uploadEncryptedIndex(file: File, id: UploadId) {
      const message = await sendDocument(file, id, null, AbortSignal.timeout(120000), { caption: encryptedIndexCaption })
      if (!isEncryptedIndexMessage(connection.accountId, message)) {
        throw new TelegramError('Telegram did not confirm the encrypted backup in Saved Messages.')
      }
    },

    async latestEncryptedIndex() {
      const account = connection.accountId
      const recent = await client.getHistory('self', { limit: PAGE_SIZE })
      const stored = recent.find((message) => isEncryptedIndexMessage(account, message)) ??
        (await client.searchMessages({ chatId: 'self', query: encryptedIndexCaption, filter: { _: 'inputMessagesFilterDocument' }, limit: 100 }))
          .filter((message) => isEncryptedIndexMessage(account, message)).sort((a, b) => b.id - a.id)[0]
      if (!stored || !(stored.media instanceof RawDocument)) throw new TelegramError('No encrypted Limitless backup was found in Saved Messages.')
      const { media } = stored
      if (media.fileSize !== undefined && media.fileSize > encryptedIndexSizeLimit) throw new TelegramError('The encrypted backup exceeds the size limit.')
      return downloadWithin(media, 'application/octet-stream', encryptedIndexSizeLimit, AbortSignal.timeout(120000), 30000)
    },

    async deleteImages(files: SavedFile[], onRemoved: (ids: string[]) => void) {
      if (!files.length) return
      const source = files[0].source
      for (const file of files) {
        checkAccount(file)
        if (fileKind(file) !== 'image' || file.source?.chatId !== source?.chatId) {
          throw new TelegramError('Select images from one Telegram chat.')
        }
      }
      const peer = await inputPeer(source)
      for (let start = 0; start < files.length; start += 100) {
        const chunk = files.slice(start, start + 100)
        const ids = chunk.map(file => file.messageId)
        const messages = await client.getMessages(peer, ids)
        const current = new Map(messages.flatMap(message => message ? [[message.id, message] as const] : []))
        for (const file of chunk) {
          const message = current.get(file.messageId)
          if (!message) continue
          const attachment = savedFile(connection.accountId, message, source)
          if (!attachment || fileKind(attachment) !== 'image' || String(attachment.media.raw.id) !== String(file.media.raw.id)) {
            throw new TelegramError('A selected attachment changed in Telegram. Refresh the album and select the images again.')
          }
        }
        if (current.size) {
          try {
            await client.deleteMessagesById(peer, ids.filter(id => current.has(id)), { revoke: true })
          } catch (reason) {
            if (tl.RpcError.is(reason) && ['MESSAGE_DELETE_FORBIDDEN', 'CHAT_ADMIN_REQUIRED', 'CHAT_WRITE_FORBIDDEN'].includes(reason.text)) {
              throw new TelegramError('Telegram did not allow this account to delete the selected images.')
            }
            throw reason
          }
        }
        const remaining = current.size ? await client.getMessages(peer, ids) : []
        const remainingIds = new Set(remaining.flatMap(message => message ? [message.id] : []))
        const removed = chunk.filter(file => !remainingIds.has(file.messageId))
        if (removed.length) onRemoved(removed.map(file => file.id))
        if (removed.length !== chunk.length) throw new TelegramError('Telegram kept some images. Check your permissions and try again.')
      }
    },

    async countPhotos(source: Exclude<FileSource, null>, signal: AbortSignal): Promise<PhotoCount> {
      const peer = await inputPeer(source, signal)
      if (peer === 'self') throw new TelegramError('An album chat is required.')
      const photos = { _: 'inputMessagesFilterPhotos' } as const
      const documents = { _: 'inputMessagesFilterDocument' } as const
      const counters = await client.call({ _: 'messages.getSearchCounters', peer, filters: [photos, documents] }, { abortSignal: signal })
      const photoCounter = counters.find(counter => counter.filter._ === photos._)
      const documentCounter = counters.find(counter => counter.filter._ === documents._)
      if (!photoCounter) throw new TelegramError('Telegram did not return a photo count.')
      let count = photoCounter.count
      if (!documentCounter || documentCounter.count || documentCounter.inexact) {
        for await (const message of client.iterSearchMessages({ chatId: peer, filter: documents })) {
          signal.throwIfAborted()
          if (message.media instanceof RawDocument && photoMime(message.media.fileName ?? '', message.media.mimeType)) count++
        }
      }
      return { count, approximate: Boolean(photoCounter.inexact) }
    },

    async page(offset?: HistoryOffset, source: FileSource = null, signal?: AbortSignal) {
      const account = connection.accountId
      const peer = await inputPeer(source, signal)
      signal?.throwIfAborted()
      const page = await client.getHistory(peer, { limit: PAGE_SIZE, offset })
      signal?.throwIfAborted()
      const files = page.flatMap((message) => {
        if (!source && (coverRecord(account, message.raw) || isEncryptedIndexMessage(account, message))) return []
        const file = savedFile(account, message, source)
        return file ? [file] : []
      })
      return { files, next: page.length === PAGE_SIZE ? page.next : undefined }
    },

    async missingIndexedFiles(ids: number[], source: TelegramChatAddress | null) {
      if (!ids.length) return 0
      const peer = await inputPeer(source)
      const account = connection.accountId
      let missing = 0
      for (let start = 0; start < ids.length; start += 100) {
        const requested = ids.slice(start, start + 100)
        const messages = await client.getMessages(peer, requested)
        const found = new Set(messages.flatMap((message) => message && savedFile(account, message, source) ? [message.id] : []))
        missing += requested.filter((id) => !found.has(id)).length
      }
      return missing
    },

    createUpload(file: File, id: UploadId, source: FileSource, checkpoint?: UploadCheckpoint): StagedUpload {
      const account = connection.accountId
      const parts = stageDocument(file)
      const document = checkpoint?.document
      const receipt: UploadReceipt = {
        ...checkpoint, document: document && { ...document, id: Long.fromString(document.id), accessHash: Long.fromString(document.accessHash) },
      }
      return {
        get uploaded() { return parts?.uploaded ?? 0 },
        reset() { parts?.reset() },
        checkpoint() {
          const current = receipt.document
          return { ...receipt, document: current && { ...current, id: current.id.toString(), accessHash: current.accessHash.toString() } }
        },
        async run(signal, onProgress) {
          if (connection.accountId !== account) throw new TelegramError('Reconnect the account that started this upload.')
          try {
            const message = await sendDocument(file, id, source, signal, { parts, progressCallback: onProgress, receipt })
            const confirmed = savedFile(account, message, source)
            if (!confirmed) throw new TelegramError('Telegram returned an unexpected message. Refresh the current chat before sending again.')
            return confirmed
          } catch (error) {
            if (parts && tl.RpcError.is(error) && /^(?:FILE_PART_\d+_MISSING|FILE_ID_INVALID)$/.test(error.text)) {
              parts.reset()
              throw new TelegramError('Telegram lost the staged upload parts. Retry to upload the file from the beginning.')
            }
            throw error
          }
        },
      }
    },

    async download(file: SavedFile, limit: number, signal: AbortSignal, onProgress?: (received: number, total: number) => void) {
      const current = await currentFile(file, signal)
      if (!current) throw new TelegramError('This file is no longer available in the Telegram chat. Refresh the list.')
      if (current.bytes !== undefined && current.bytes > limit) {
        throw new TelegramError(`This action supports up to ${limit / 1048576} MiB. Open larger files in Telegram.`)
      }
      return downloadWithin(current.media, current.mime, limit, signal, 30000, onProgress)
    },

    createDownload(file: SavedFile): ResumableDownload {
      let buffer = emptyDownload()
      let version: string | undefined
      return {
        get received() { return buffer.received },
        async run(signal, onProgress) {
          const current = await currentFile(file, signal)
          if (!current) {
            buffer = emptyDownload()
            throw new TelegramError('This file is no longer available in the Telegram chat. Refresh the list.')
          }
          const { media, bytes } = current
          const nextVersion = `${media instanceof Photo ? 'photo' : 'document'}:${media.raw.id}:${bytes}`
          if (buffer.received && version !== nextVersion) {
            buffer = emptyDownload()
            throw new TelegramError('The Telegram attachment changed. The partial download was discarded. Refresh the list before downloading again.')
          }
          if (bytes !== undefined && bytes > downloadLimit) {
            throw new TelegramError('This action supports up to 100 MiB. Open larger files in Telegram.')
          }
          version = nextVersion
          // Only reuse full, aligned parts of an attachment with a known size.
          const content = await downloadWithin(media, current.mime, downloadLimit, signal, 30000, onProgress, bytes === undefined ? undefined : buffer)
          buffer = emptyDownload()
          return content
        },
      }
    },

    async thumbnail(file: SavedFile, signal: AbortSignal) {
      checkAccount(file)
      signal.throwIfAborted()
      const key = `${file.id}:${file.media.raw.id}`
      const cached = thumbnailCache.get(key)
      if (cached) return cached
      const preview = file.media.getThumbnail('m') ?? file.media.getThumbnail('b') ?? file.media.getThumbnail('s') ?? file.media.getThumbnail('i')
      if (!preview || (preview.fileSize !== undefined && preview.fileSize > thumbnailLimit)) return
      const thumbnail = await downloadWithin(preview, 'image/jpeg', thumbnailLimit, signal, 8000)
      thumbnailCache.set(key, thumbnail)
      if (thumbnailCache.size > 48) {
        const oldest = thumbnailCache.keys().next()
        if (!oldest.done) thumbnailCache.delete(oldest.value)
      }
      return thumbnail
    },
  }
}

export type SavedSession = Awaited<ReturnType<typeof createSavedSession>>

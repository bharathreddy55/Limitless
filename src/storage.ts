import { folderSegments, makeFolder, sampleFiles, sampleFolders, type Folder, type Library, type LibraryFile, type Theme } from './library'
import { albumLabel } from './telegram/album-title'
import type { SavedUploadBatch } from './telegram/upload-draft'

const stores = ['files', 'folders', 'preferences'] as const
type Store = typeof stores[number]

let database: Promise<IDBDatabase> | undefined

type AccountFolder = { account: number; id: string; folder: Folder }

function migrateFolders(tx: IDBTransaction) {
  const local = tx.objectStore('folders')
  const owned = tx.objectStore('telegramFolders')
  const rows = local.getAll()
  const accountRefs = new Map<number, Set<string>>()
  const localRefs = new Set(sampleFolders.map(folder => folder.id))
  let pending = 3

  function finish() {
    if (--pending > 0) return
    const folders: Folder[] = rows.result
    const lookup = new Map(folders.map(folder => [folder.id, folder]))
    function addAncestors(ids: Iterable<string>, scoped: Set<string>) {
      for (const id of ids) {
        let folder = lookup.get(id)
        while (folder && !scoped.has(folder.id)) {
          scoped.add(folder.id)
          folder = lookup.get(folder.parentId ?? '')
        }
      }
    }
    const telegramIds = new Set<string>()
    for (const [account, references] of accountRefs) {
      const scoped = new Set<string>()
      addAncestors(references, scoped)
      for (const id of scoped) {
        owned.add({ account, id, folder: lookup.get(id)! } satisfies AccountFolder)
        telegramIds.add(id)
      }
    }
    const localIds = new Set<string>()
    addAncestors(folders.filter(folder => !telegramIds.has(folder.id) || localRefs.has(folder.id)).map(folder => folder.id), localIds)
    for (const id of telegramIds) {
      if (!localIds.has(id)) local.delete(id)
    }
  }

  rows.onsuccess = finish
  const files = tx.objectStore('files').openCursor()
  files.onsuccess = () => {
    const cursor = files.result
    if (!cursor) { finish(); return }
    const file: LibraryFile = cursor.value
    if (file.folderId) localRefs.add(file.folderId)
    cursor.continue()
  }
  const preferences = tx.objectStore('preferences').openCursor()
  preferences.onsuccess = () => {
    const cursor = preferences.result
    if (!cursor) { finish(); return }
    const key = typeof cursor.key === 'string' ? /^(telegram|telegram-album|telegram-subgroup):(\d+):/.exec(cursor.key) : null
    if (key) {
      const account = Number(key[2])
      const folderId = key[1] === 'telegram-album' ? cursor.value
        : key[1] === 'telegram-subgroup' ? cursor.value?.albumId : cursor.value?.folderId
      if (Number.isSafeInteger(account) && account > 0 && typeof folderId === 'string') {
        const ids = accountRefs.get(account) ?? new Set<string>()
        ids.add(folderId)
        accountRefs.set(account, ids)
      }
    }
    cursor.continue()
  }
}

function openDatabase() {
  if (!database) {
    database = new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open('limitless-library', 2)
      request.onupgradeneeded = event => {
        if (event.oldVersion === 0) {
          request.result.createObjectStore('files', { keyPath: 'id' })
          request.result.createObjectStore('folders', { keyPath: 'id' })
          request.result.createObjectStore('preferences')
        }
        request.result.createObjectStore('telegramFolders', { keyPath: ['account', 'id'] }).createIndex('account', 'account')
        if (event.oldVersion === 1) migrateFolders(request.transaction!)
      }
      request.onsuccess = () => {
        request.result.onversionchange = () => request.result.close()
        resolve(request.result)
      }
      request.onerror = () => reject(request.error)
      request.onblocked = () => reject(new Error('Close other Limitless tabs and reload.'))
    })
  }
  return database
}

function committed(transaction: IDBTransaction) {
  return new Promise<void>((resolve, reject) => {
    transaction.oncomplete = () => resolve()
    transaction.onabort = () => reject(transaction.error ?? new Error('The storage transaction was interrupted.'))
  })
}

export async function loadLibrary(): Promise<Library> {
  const db = await openDatabase()
  const transaction = db.transaction(['folders', 'preferences'], 'readwrite')
  const done = committed(transaction)
  const preferences = transaction.objectStore('preferences')
  const initialization = preferences.get('initialized')
  const folderStore = transaction.objectStore('folders')
  initialization.onsuccess = () => {
    if (initialization.result) return
    sampleFolders.forEach(folder => folderStore.add(folder))
    preferences.put(true, 'initialized')
    preferences.put(true, 'pendingSampleFiles')
  }
  const folders = folderStore.getAll()
  const theme = preferences.get('theme')
  await done
  return { files: [], folders: initialization.result ? folders.result : [...folders.result, ...sampleFolders], theme: theme.result ?? 'system' }
}

let initialization: Promise<void> | undefined

function seedFiles(db: IDBDatabase) {
  initialization ??= (async () => {
    const samples = await sampleFiles()
    const transaction = db.transaction(['files', 'preferences'], 'readwrite')
    const done = committed(transaction)
    const preferences = transaction.objectStore('preferences')
    const pending = preferences.get('pendingSampleFiles')
    pending.onsuccess = () => {
      if (!pending.result) return
      const files = transaction.objectStore('files')
      samples.forEach((file) => files.add(file))
      preferences.delete('pendingSampleFiles')
    }
    await done
  })().finally(() => { initialization = undefined })
  return initialization
}

export async function loadLocalFiles(): Promise<LibraryFile[]> {
  const db = await openDatabase()
  const prefs = db.transaction('preferences')
  const pending = prefs.objectStore('preferences').get('pendingSampleFiles')
  await committed(prefs)
  if (pending.result) await seedFiles(db)
  const tx = db.transaction('files')
  const files = tx.objectStore('files').getAll()
  await committed(tx)
  return files.result
}

async function write(store: Store, operation: (store: IDBObjectStore) => void) {
  const db = await openDatabase()
  const transaction = db.transaction(store, 'readwrite')
  operation(transaction.objectStore(store))
  await committed(transaction)
}

const savedUploadKey = (account: number) => `telegram-saved-upload:${account}`

export async function readSavedUpload(account: number): Promise<SavedUploadBatch | undefined> {
  const db = await openDatabase()
  const tx = db.transaction('preferences')
  const request = tx.objectStore('preferences').get(savedUploadKey(account))
  await committed(tx)
  return request.result
}

export const saveUploadBatch = (account: number, batch: SavedUploadBatch) =>
  write('preferences', store => store.add(batch, savedUploadKey(account)))

export async function takeSavedUpload(account: number, batchId: string): Promise<SavedUploadBatch | undefined> {
  let found: SavedUploadBatch | undefined
  await write('preferences', store => {
    const key = savedUploadKey(account)
    const request = store.get(key)
    request.onsuccess = () => {
      if (request.result?.id !== batchId) return
      found = request.result
      store.delete(key)
    }
  })
  return found
}

export const addFiles = (files: LibraryFile[]) => write('files', (store) => files.forEach((file) => store.add(file)))
export const putFile = (file: LibraryFile) => write('files', (store) => store.put(file))
export async function moveLocalFiles(ids: string[], folderId: string) {
  const db = await openDatabase()
  const tx = db.transaction(['files', 'folders'], 'readwrite')
  const done = committed(tx)
  const files = tx.objectStore('files')
  const folder = tx.objectStore('folders').getKey(folderId)
  const moved = new Map<string, LibraryFile>()
  folder.onsuccess = () => {
    if (!folder.result) return
    for (const id of new Set(ids)) {
      const record = files.get(id)
      record.onsuccess = () => {
        if (!record.result) return
        const file: LibraryFile = { ...record.result, folderId }
        files.put(file)
        moved.set(id, file)
      }
    }
  }
  await done
  if (!folder.result) throw new Error('The destination album is unavailable.')
  return moved
}
export const removeFiles = (ids: string[]) => write('files', store => ids.forEach(id => store.delete(id)))
export const removeFile = (id: string) => removeFiles([id])
const albumNameOrder = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' })

export function albumEditError(folders: Folder[], id: string, parentId: string | null, name: string) {
  if (!name || name.length > 64) return 'Enter an album name of 1 to 64 characters.'
  if (!folders.some(folder => folder.id === id)) return 'This album is unavailable.'
  if (parentId && !folders.some(folder => folder.id === parentId)) return 'The destination album is unavailable.'
  const byId = new Map(folders.map(folder => [folder.id, folder]))
  const visited = new Set([id])
  for (let parent = parentId; parent; parent = byId.get(parent)?.parentId ?? null) {
    if (visited.has(parent)) return 'Choose a destination outside this album and its descendants.'
    visited.add(parent)
  }
  if (folders.some(folder => folder.id !== id && (folder.parentId ?? null) === parentId
    && albumNameOrder.compare(folder.name, name) === 0)) return 'An album with that name already exists here.'
}

export async function editFolder(id: string, parentId: string | null, name: string, account?: number,
  subgroupTitles: ReadonlyMap<string, string> = new Map()) {
  const db = await openDatabase()
  const tx = db.transaction(account === undefined ? ['folders'] : ['telegramFolders', 'preferences'], 'readwrite')
  const done = committed(tx)
  const store = tx.objectStore(account === undefined ? 'folders' : 'telegramFolders')
  const rows = account === undefined ? store.getAll() : store.index('account').getAll(account)
  let updated: Folder | undefined
  let error: string | undefined
  rows.onsuccess = () => {
    const folders: Folder[] = account === undefined ? rows.result : rows.result.map((row: AccountFolder) => row.folder)
    error = albumEditError(folders, id, parentId, name)
    if (error) return
    updated = { ...folders.find(folder => folder.id === id)!, name, parentId }
    if (account === undefined) {
      store.put(updated)
      return
    }
    const paths = folderSegments(folders)
    const before = paths.get(id)!.map(albumLabel)
    const after = [...(paths.get(parentId ?? '') ?? []), name].map(albumLabel)
    const prefs = tx.objectStore('preferences')
    rewriteAlbumPaths(prefs, account, before, after)
    if (subgroupTitles.size) {
      const groups = prefs.getAll(range(subgroupPrefix(account)))
      groups.onsuccess = () => {
        for (const group of groups.result as TelegramSubgroup[]) {
          const title = subgroupTitles.get(group.id)
          if (title && 'peer' in group) prefs.put({ ...group, title }, subgroupKey(account, group))
        }
      }
    }
    store.put({ account, id, folder: updated } satisfies AccountFolder)
  }
  await done
  if (!updated) throw new Error(error)
  return updated
}

export async function addFolder(folder: Folder) {
  const db = await openDatabase()
  const tx = db.transaction('folders', 'readwrite')
  const done = committed(tx)
  const folders = tx.objectStore('folders')
  const existing = folders.getAll()
  let added = false
  existing.onsuccess = () => {
    const siblings: Folder[] = existing.result
    if (siblings.some((item) => (item.parentId ?? null) === (folder.parentId ?? null)
      && albumNameOrder.compare(item.name, folder.name) === 0)) return
    folders.add(folder)
    added = true
  }
  await done
  return added
}
export async function createTelegramAlbum(account: number, parentId: string | null, ancestors: string[], name: string) {
  const db = await openDatabase()
  const tx = db.transaction(['telegramFolders', 'preferences'], 'readwrite')
  const done = committed(tx)
  const store = tx.objectStore('telegramFolders')
  const request = store.index('account').getAll(account)
  const path: Folder[] = []
  request.onsuccess = () => {
    const folders = (request.result as AccountFolder[]).map(row => row.folder)
    if (parentId && !folders.some(folder => folder.id === parentId)) return
    const sibling = (label: string) => folders.find(folder => (folder.parentId ?? null) === parentId && albumNameOrder.compare(folder.name, label) === 0)
    const missing: Folder[] = []
    for (const label of ancestors) {
      const existing = sibling(label)
      const folder = existing ?? makeFolder(label, folders.length + missing.length, parentId)
      if (!existing) missing.push(folder)
      path.push(folder)
      parentId = folder.id
    }
    if (sibling(name)) { path.length = 0; return }
    const child = makeFolder(name, folders.length + missing.length, parentId)
    path.push(child)
    for (const folder of [...missing, child]) store.add({ account, id: folder.id, folder } satisfies AccountFolder)
    for (const folder of path) tx.objectStore('preferences').put(folder.id, albumPrefix(account) + folder.id)
  }
  await done
  return path
}

export const putTheme = (theme: Theme) => write('preferences', (store) => store.put(theme, 'theme'))

export type TelegramMetadata = { id: string; folderId: string | null; favorite: boolean; tags?: string[] }
export type TelegramChatAddress = { chatId: number; channelId: number }
export type TelegramSubgroup = { id: string; albumId: string; name: string; purpose?: 'album-photos' } & (
  | { state: 'draft' }
  | { state: 'pending'; title: string }
  | { state: 'created' | 'archived'; title: string; peer: TelegramChatAddress }
)

export type TelegramIndexData = {
  folders: Folder[]
  albumIds: string[]
  metadata: TelegramMetadata[]
  subgroups: TelegramSubgroup[]
  covers: AlbumCover[]
  deletedAlbums: DeletedTelegramAlbum[]
}

const metadataPrefix = (account: number) => `telegram:${account}:`
const subgroupPrefix = (account: number) => `telegram-subgroup:${account}:`
const albumPrefix = (account: number) => `telegram-album:${account}:`
const range = (prefix: string) => IDBKeyRange.bound(prefix, prefix + '\uffff')

export function telegramMessageLocation(account: number, id: string) {
  const prefix = metadataPrefix(account)
  if (!id.startsWith(prefix)) return
  const match = /^(?:self|group:(-[1-9]\d*)):([1-9]\d*)$/.exec(id.slice(prefix.length))
  if (!match) return
  const chatId = match[1] ? Number(match[1]) : null
  const messageId = Number(match[2])
  if ((chatId !== null && !Number.isSafeInteger(chatId)) || messageId > 2_147_483_647) return
  return { chatId, messageId }
}

async function readPreferences<T>(prefix: string): Promise<T[]> {
  const db = await openDatabase()
  const tx = db.transaction('preferences')
  const done = committed(tx)
  const records = tx.objectStore('preferences').getAll(range(prefix))
  await done
  return records.result
}

export const readTelegramMetadata = (account: number) => readPreferences<TelegramMetadata>(metadataPrefix(account))

export const albumPathCoverKey = (segments: string[]) => 'path:' + JSON.stringify(segments)
export const albumChatCoverKey = (chatId: number) => 'chat:' + chatId
const albumCoverPrefix = (account: number) => `telegram-cover:${account}:`
type AlbumCover = { key: string; image: string }
export type CoverChange = { key: string; image: string | null; operation: string }
type CoverSync = { key: string; messageId: number; pending?: CoverChange }
const coverSyncPrefix = (account: number) => `telegram-cover-sync:${account}:`

function writeCover(store: IDBObjectStore, account: number, key: string, image: string | null) {
  const id = albumCoverPrefix(account) + key
  if (image) store.put({ key, image }, id)
  else store.delete(id)
}

function queueCover(store: IDBObjectStore, account: number, key: string, image: string | null) {
  const id = coverSyncPrefix(account) + key
  const row = store.get(id)
  row.onsuccess = () => store.put({
    key, messageId: row.result?.messageId ?? 0, pending: { key, image, operation: crypto.randomUUID() },
  } satisfies CoverSync, id)
  writeCover(store, account, key, image)
}

export function saveTelegramCover(account: number, key: string, image?: string) {
  return write('preferences', store => queueCover(store, account, key, image ?? null))
}

export const readCoverSync = (account: number) => readPreferences<CoverSync>(coverSyncPrefix(account))
export const readAlbumCovers = (account: number) => readPreferences<AlbumCover>(albumCoverPrefix(account))

export function applySyncedCover(account: number, change: CoverChange, messageId: number) {
  return write('preferences', store => {
    const id = coverSyncPrefix(account) + change.key
    const row = store.get(id)
    row.onsuccess = () => {
      const existing = row.result as CoverSync | undefined
      if (existing?.pending?.operation === change.operation) {
        store.put({ key: change.key, messageId: Math.max(messageId, existing.messageId) } satisfies CoverSync, id)
      } else if (!existing?.pending && messageId > (existing?.messageId ?? 0)) {
        writeCover(store, account, change.key, change.image)
        store.put({ key: change.key, messageId } satisfies CoverSync, id)
      }
    }
  })
}

export function queueLegacyCover(account: number, cover: AlbumCover) {
  return write('preferences', store => {
    const sync = store.get(coverSyncPrefix(account) + cover.key)
    const local = store.get(albumCoverPrefix(account) + cover.key)
    local.onsuccess = () => {
      if (!sync.result && local.result?.image === cover.image) queueCover(store, account, cover.key, cover.image)
    }
  })
}

export type DeletedTelegramAlbum = { key: string; label: string }
const deletedAlbumPrefix = (account: number) => `telegram-deleted-album:${account}:`

function rewriteAlbumPaths(prefs: IDBObjectStore, account: number, before: string[], after: string[]) {
  if (albumPathCoverKey(before) === albumPathCoverKey(after)) return
  for (const prefix of [albumCoverPrefix(account), deletedAlbumPrefix(account)]) {
    const rows = prefs.getAll(range(prefix + 'path:'))
    rows.onsuccess = () => {
      for (const record of rows.result as (AlbumCover | DeletedTelegramAlbum)[]) {
        const path: string[] = JSON.parse(record.key.slice(5))
        if (!before.every((part, index) => path[index] === part)) continue
        const next = [...after, ...path.slice(before.length)]
        const key = albumPathCoverKey(next)
        if (key === record.key) continue
        if ('label' in record) {
          prefs.delete(prefix + record.key)
          prefs.put({ key, label: next.join(' / ') }, prefix + key)
        } else {
          queueCover(prefs, account, record.key, null)
          queueCover(prefs, account, key, record.image)
        }
      }
    }
  }
}

export async function moveAlbumPath(account: number, before: string[], after: string[]) {
  return write('preferences', prefs => rewriteAlbumPaths(prefs, account, before, after))
}

export async function ensureTelegramAlbumPath(account: number, path: string[]) {
  const index = await readTelegramIndex(account)
  const paths = folderSegments(index.folders)
  const target = albumPathCoverKey(path.map(albumLabel))
  const existing = index.folders.find(folder => albumPathCoverKey(paths.get(folder.id)!.map(albumLabel)) === target)
  if (existing) return existing
  const created = await createTelegramAlbum(account, null, path.slice(0, -1), path.at(-1)!)
  if (created.length) return created.at(-1)!
  const refreshed = await readTelegramIndex(account)
  const updatedPaths = folderSegments(refreshed.folders)
  const resolved = refreshed.folders.find(folder => albumPathCoverKey(updatedPaths.get(folder.id)!.map(albumLabel)) === target)
  if (!resolved) throw new Error('Could not open the destination album.')
  return resolved
}

type ImageCopy = { id: string; messageId: number }
const imageCopyKey = (account: number, source: string, destination: number) =>
  `telegram-image-move:${account}:${destination}:${source}`

export async function readImageCopy(account: number, source: string, destination: number) {
  const db = await openDatabase()
  const tx = db.transaction('preferences')
  const done = committed(tx)
  const row = tx.objectStore('preferences').get(imageCopyKey(account, source, destination))
  await done
  return row.result as ImageCopy | null | undefined
}

export function claimImageCopy(account: number, source: string, destination: number) {
  return write('preferences', prefs => prefs.add(null, imageCopyKey(account, source, destination)))
}

export function clearImageCopy(account: number, source: string, destination: number) {
  return write('preferences', prefs => prefs.delete(imageCopyKey(account, source, destination)))
}

export async function rememberImageCopy(account: number, source: string, destination: number, copy: ImageCopy) {
  return write('preferences', prefs => prefs.put(copy, imageCopyKey(account, source, destination)))
}

export async function finishImageMove(account: number, source: string, destination: number) {
  return write('preferences', prefs => {
    prefs.delete(source)
    prefs.delete(imageCopyKey(account, source, destination))
  })
}

export function setTelegramAlbumDeleted(account: number, album: DeletedTelegramAlbum, deleted: boolean) {
  return write('preferences', store => {
    const key = deletedAlbumPrefix(account) + album.key
    if (deleted) store.put(album, key)
    else store.delete(key)
  })
}
const subgroupKey = (account: number, group: Pick<TelegramSubgroup, 'albumId' | 'name' | 'purpose'>) =>
  subgroupPrefix(account) + JSON.stringify(group.purpose === 'album-photos'
    ? [group.albumId, null] : [group.albumId, group.name.toLowerCase()])

export const readTelegramSubgroups = (account: number) => readPreferences<TelegramSubgroup>(subgroupPrefix(account))

export async function addTelegramSubgroup(account: number, group: TelegramSubgroup) {
  const db = await openDatabase()
  const tx = db.transaction(['telegramFolders', 'preferences'], 'readwrite')
  const done = committed(tx)
  const folder = tx.objectStore('telegramFolders').getKey([account, group.albumId])
  folder.onsuccess = () => {
    if (folder.result === undefined) tx.abort()
    else tx.objectStore('preferences').add(group, subgroupKey(account, group))
  }
  await done.catch(error => {
    if (folder.readyState === 'done' && !folder.error && folder.result === undefined) throw new Error('Choose an album owned by this Telegram account.')
    throw error
  })
}

export async function replaceTelegramSubgroup(account: number, before: TelegramSubgroup, next: TelegramSubgroup) {
  const db = await openDatabase()
  const tx = db.transaction('preferences', 'readwrite')
  const done = committed(tx)
  const store = tx.objectStore('preferences')
  const key = subgroupKey(account, before)
  const lookup = store.get(key)
  let replaced = false
  lookup.onsuccess = () => {
    const current: TelegramSubgroup | undefined = lookup.result
    if (current?.id !== before.id || current.state !== before.state) return
    store.put(next, key)
    replaced = true
  }
  await done
  return replaced
}

export async function editTelegramSubgroup(account: number, before: TelegramSubgroup, next: TelegramSubgroup) {
  const db = await openDatabase()
  const tx = db.transaction(['telegramFolders', 'preferences'], 'readwrite')
  const done = committed(tx)
  const store = tx.objectStore('preferences')
  const from = subgroupKey(account, before)
  const to = subgroupKey(account, next)
  const existing = store.get(from)
  const collision = store.get(to)
  const parent = tx.objectStore('telegramFolders').getKey([account, next.albumId])
  let changed = false
  parent.onsuccess = () => {
    if (!parent.result || existing.result?.id !== before.id || (from !== to && collision.result)) return
    if (from !== to) store.delete(from)
    store.put(next, to)
    changed = true
  }
  await done
  if (!changed) throw new Error('The destination or subgroup changed. Refresh and try again.')
}

export async function updateTelegramMetadata(account: number, ids: string[], defaultFolderId: string | null,
  change: (previous: TelegramMetadata) => TelegramMetadata) {
  if (ids.some(id => !telegramMessageLocation(account, id))) throw new Error('These files belong to a different Telegram account.')
  const db = await openDatabase()
  const tx = db.transaction(['telegramFolders', 'preferences'], 'readwrite')
  const done = committed(tx)
  const store = tx.objectStore('preferences')
  const folders = tx.objectStore('telegramFolders')
  const updated: TelegramMetadata[] = []
  let failure: unknown
  for (const id of new Set(ids)) {
    const lookup = store.get(id)
    lookup.onsuccess = () => {
      try {
        const record = change({ id, folderId: defaultFolderId, favorite: false, ...lookup.result })
        const save = () => {
          store.put(record, id)
          updated.push(record)
        }
        if (record.folderId === null) { save(); return }
        const folder = folders.getKey([account, record.folderId])
        folder.onsuccess = () => {
          if (folder.result !== undefined) save()
          else {
            failure = new Error('Choose an album owned by this Telegram account.')
            tx.abort()
          }
        }
      } catch (error) {
        failure = error
        tx.abort()
      }
    }
  }
  await done.catch((error) => { throw failure ?? error })
  return updated
}

function readIndexStores(tx: IDBTransaction, account: number) {
  const prefs = tx.objectStore('preferences')
  return {
    folders: tx.objectStore('telegramFolders').index('account').getAll(account) as IDBRequest<AccountFolder[]>,
    albumIds: prefs.getAll(range(albumPrefix(account))),
    metadata: prefs.getAll(range(metadataPrefix(account))),
    covers: prefs.getAll(range(albumCoverPrefix(account))),
    deletedAlbums: prefs.getAll(range(deletedAlbumPrefix(account))),
    subgroups: prefs.getAll(range(subgroupPrefix(account))),
  }
}

export async function readTelegramIndex(account: number): Promise<TelegramIndexData> {
  const db = await openDatabase()
  const tx = db.transaction(['telegramFolders', 'preferences'])
  const done = committed(tx)
  const rows = readIndexStores(tx, account)
  await done
  return {
    folders: rows.folders.result.map(row => row.folder), albumIds: rows.albumIds.result,
    metadata: rows.metadata.result, subgroups: rows.subgroups.result,
    covers: rows.covers.result, deletedAlbums: rows.deletedAlbums.result,
  }
}

export async function restoreTelegramIndex(account: number, backup: TelegramIndexData) {
  const db = await openDatabase()
  const tx = db.transaction(['telegramFolders', 'preferences'], 'readwrite')
  const done = committed(tx)
  const rows = readIndexStores(tx, account)
  const prefs = tx.objectStore('preferences')
  const folderStore = tx.objectStore('telegramFolders')
  const addedFolders: Folder[] = []
  let importedCount = 0

  rows.subgroups.onsuccess = () => {
    const folders = rows.folders.result.map(row => row.folder)
    const folderIds = new Set(folders.map(folder => folder.id))
    const folderKey = (folder: Folder) => JSON.stringify([folder.parentId ?? null, folder.name.toLowerCase()])
    const knownFolders = new Map(folders.map(folder => [folderKey(folder), folder]))
    const remap = new Map<string, string>()
    for (const original of backup.folders) {
      const folder = { ...original, parentId: original.parentId ? remap.get(original.parentId)! : null }
      const key = folderKey(folder)
      const existing = knownFolders.get(key)
      if (existing) {
        remap.set(original.id, existing.id)
        continue
      }
      if (folderIds.has(folder.id)) folder.id = crypto.randomUUID()
      folderIds.add(folder.id)
      knownFolders.set(key, folder)
      remap.set(original.id, folder.id)
      folderStore.add({ account, id: folder.id, folder } satisfies AccountFolder)
      addedFolders.push(folder)
    }
    for (const id of backup.albumIds) {
      const destination = remap.get(id)!
      prefs.put(destination, albumPrefix(account) + destination)
    }
    const existingGroups: TelegramSubgroup[] = rows.subgroups.result
    const keys = new Set(existingGroups.map((group) => subgroupKey(account, group)))
    const groupIds = new Set(existingGroups.map((group) => group.id))
    const chatIds = new Set(existingGroups.flatMap((group) => 'peer' in group ? [group.peer.chatId] : []))
    for (const original of backup.subgroups) {
      const group = { ...original, albumId: remap.get(original.albumId)! }
      const key = subgroupKey(account, group)
      if (keys.has(key) || groupIds.has(group.id) || ('peer' in group && chatIds.has(group.peer.chatId))) continue
      keys.add(key)
      groupIds.add(group.id)
      if ('peer' in group) chatIds.add(group.peer.chatId)
      prefs.add(group, key)
      importedCount++
    }
    const metadataIds = new Set(rows.metadata.result.map((record: TelegramMetadata) => record.id))
    for (const record of backup.metadata) {
      if (metadataIds.has(record.id)) continue
      const location = telegramMessageLocation(account, record.id)
      if (!location) continue
      prefs.add({ ...record, folderId: record.folderId ? remap.get(record.folderId)! : null }, record.id)
      importedCount++
    }
    const coverKeys = new Set(rows.covers.result.map((cover: AlbumCover) => cover.key))
    for (const cover of backup.covers) {
      if (coverKeys.has(cover.key)) continue
      const sync = prefs.get(coverSyncPrefix(account) + cover.key)
      sync.onsuccess = () => {
        // A locally known removal takes precedence over an older backup.
        if (sync.result) return
        prefs.add(cover, albumCoverPrefix(account) + cover.key)
        importedCount++
      }
    }
    const deletedKeys = new Set(rows.deletedAlbums.result.map((album: DeletedTelegramAlbum) => album.key))
    for (const album of backup.deletedAlbums) {
      if (deletedKeys.has(album.key)) continue
      prefs.add(album, deletedAlbumPrefix(account) + album.key)
      importedCount++
    }
  }

  await done
  const recordCount = backup.subgroups.length + backup.metadata.length + backup.covers.length + backup.deletedAlbums.length
  return { addedFolders, importedCount, skipped: recordCount - importedCount }
}

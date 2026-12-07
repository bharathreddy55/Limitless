import { makeFolder, sampleFiles, sampleFolders, type Folder, type Library, type LibraryFile, type Theme } from './library'

const stores = ['files', 'folders', 'preferences'] as const
type Store = typeof stores[number]

let database: Promise<IDBDatabase> | undefined

function openDatabase() {
  if (!database) {
    database = new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open('limitless-library', 1)
      request.onupgradeneeded = () => {
        request.result.createObjectStore('files', { keyPath: 'id' })
        request.result.createObjectStore('folders', { keyPath: 'id' })
        request.result.createObjectStore('preferences')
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

export const addFiles = (files: LibraryFile[]) => write('files', (store) => files.forEach((file) => store.add(file)))
export const putFile = (file: LibraryFile) => write('files', (store) => store.put(file))
export const removeFiles = (ids: string[]) => write('files', store => ids.forEach(id => store.delete(id)))
export const removeFile = (id: string) => removeFiles([id])
const albumNameOrder = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' })

export async function addFolder(folder: Folder, telegramAccount?: number) {
  const db = await openDatabase()
  const tx = db.transaction(telegramAccount === undefined ? ['folders'] : ['folders', 'preferences'], 'readwrite')
  const done = committed(tx)
  const folders = tx.objectStore('folders')
  const existing = folders.getAll()
  let added = false
  existing.onsuccess = () => {
    const siblings: Folder[] = existing.result
    if (siblings.some((item) => (item.parentId ?? null) === (folder.parentId ?? null)
      && albumNameOrder.compare(item.name, folder.name) === 0)) return
    folders.add(folder)
    if (telegramAccount !== undefined) tx.objectStore('preferences').add(folder.id, albumPrefix(telegramAccount) + folder.id)
    added = true
  }
  await done
  return added
}
export async function createTelegramAlbum(account: number, parentId: string | null, ancestors: string[], name: string) {
  const db = await openDatabase()
  const tx = db.transaction(['folders', 'preferences'], 'readwrite')
  const done = committed(tx)
  const store = tx.objectStore('folders')
  const request = store.getAll()
  const path: Folder[] = []
  request.onsuccess = () => {
    const folders: Folder[] = request.result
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
    for (const folder of [...missing, child]) store.add(folder)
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

export type TelegramIndexData = { folders: Folder[]; albumIds: string[]; metadata: TelegramMetadata[]; subgroups: TelegramSubgroup[] }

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

export async function readTelegramCovers(account: number) {
  const covers = await readPreferences<AlbumCover>(albumCoverPrefix(account))
  return new Map(covers.map(({ key, image }) => [key, image]))
}

export function saveTelegramCover(account: number, key: string, image?: string) {
  return write('preferences', store => {
    const id = albumCoverPrefix(account) + key
    if (image) store.put({ key, image }, id)
    else store.delete(id)
  })
}

export type DeletedTelegramAlbum = { key: string; label: string }
const deletedAlbumPrefix = (account: number) => `telegram-deleted-album:${account}:`

export const readDeletedTelegramAlbums = (account: number) => readPreferences<DeletedTelegramAlbum>(deletedAlbumPrefix(account))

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

export const addTelegramSubgroup = (account: number, group: TelegramSubgroup) =>
  write('preferences', (store) => store.add(group, subgroupKey(account, group)))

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

export async function updateTelegramMetadata(ids: string[], defaultFolderId: string | null,
  change: (previous: TelegramMetadata) => TelegramMetadata) {
  const db = await openDatabase()
  const tx = db.transaction('preferences', 'readwrite')
  const done = committed(tx)
  const store = tx.objectStore('preferences')
  const updated: TelegramMetadata[] = []
  let failure: unknown
  for (const id of new Set(ids)) {
    const lookup = store.get(id)
    lookup.onsuccess = () => {
      try {
        const record = change({ id, folderId: defaultFolderId, favorite: false, ...lookup.result })
        store.put(record, id)
        updated.push(record)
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
    folders: tx.objectStore('folders').getAll(),
    albumIds: prefs.getAll(range(albumPrefix(account))),
    metadata: prefs.getAll(range(metadataPrefix(account))),
    subgroups: prefs.getAll(range(subgroupPrefix(account))),
  }
}

export async function readTelegramIndex(account: number): Promise<TelegramIndexData> {
  const db = await openDatabase()
  const tx = db.transaction(['folders', 'preferences'])
  const done = committed(tx)
  const rows = readIndexStores(tx, account)
  await done
  return { folders: rows.folders.result, albumIds: rows.albumIds.result, metadata: rows.metadata.result, subgroups: rows.subgroups.result }
}

export async function restoreTelegramIndex(account: number, backup: TelegramIndexData) {
  const db = await openDatabase()
  const tx = db.transaction(['folders', 'preferences'], 'readwrite')
  const done = committed(tx)
  const rows = readIndexStores(tx, account)
  const prefs = tx.objectStore('preferences')
  const folderStore = tx.objectStore('folders')
  const addedFolders: Folder[] = []
  let importedCount = 0

  rows.subgroups.onsuccess = () => {
    const folderIds = new Set<string>(rows.folders.result.map((folder: Folder) => folder.id))
    const folderKey = (folder: Folder) => JSON.stringify([folder.parentId ?? null, folder.name.toLowerCase()])
    const knownFolders = new Map<string, Folder>(rows.folders.result.map((folder: Folder) => [folderKey(folder), folder]))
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
      folderStore.add(folder)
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
      if (!location || (location.chatId !== null && !chatIds.has(location.chatId))) continue
      prefs.add({ ...record, folderId: record.folderId ? remap.get(record.folderId)! : null }, record.id)
      importedCount++
    }
  }

  await done
  return { addedFolders, importedCount, skipped: backup.subgroups.length + backup.metadata.length - importedCount }
}

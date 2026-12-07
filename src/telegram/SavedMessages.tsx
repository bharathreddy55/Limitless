import { useEffect, useId, useMemo, useRef, useState, type FormEvent } from 'react'
import parsePhoneNumber, { getCountries, getCountryCallingCode, type CountryCode } from 'libphonenumber-js/min'
import { ArrowLeft, ArrowRight, Bookmark, ChevronRight, FileUp, FolderOpen, HardDrive, ImagePlus, Images, Infinity, LockKeyhole, LogOut, Moon, PanelLeftClose, PanelLeftOpen, Plus, RefreshCw, Search, Send, SlidersHorizontal, X } from 'lucide-react'
import { DeleteImagesDialog, FolderForm, ImageSelectionActions, Modal } from '../components'
import { FileList, MediaGallery } from '../Gallery'
import { deviceName, nativeDevice, exportDeviceFile, importDeviceSetup, isNativeApp, type DeviceStatus } from '../native-device'
import { fileKind, folderPaths, folderSegments, formatSize, isMedia, photoMime, type Folder, type Theme } from '../library'
import { albumChatCoverKey, albumPathCoverKey, createTelegramAlbum, addTelegramSubgroup, readTelegramIndex, readTelegramMetadata, readTelegramSubgroups, restoreTelegramIndex, saveTelegramCover, setTelegramAlbumDeleted, telegramMessageLocation,
  updateTelegramMetadata, type DeletedTelegramAlbum, type TelegramChatAddress, type TelegramIndexData, type TelegramMetadata, type TelegramSubgroup } from '../storage'
import { codeInstructions, describeFailure, isExpiredTelegramSession, TelegramError, type CodeChallenge } from './connection'
import { createSavedSession, isDuplicateUpload, newUploadId, type HistoryOffset, type SavedFile, type SavedSession, type StagedUpload, type UploadId } from './saved-client'
import { SavedDetails, SavedThumbnail } from './SavedDetails'
import { BatchDownload } from './BatchDownload'
import { LinkedSearch, type LinkedSearchMatch } from './LinkedSearch'
import { BatchActions, IndexBackup } from './SavedOrganization'
import { SubgroupSettings } from './SubgroupSettings'
import { TelegramAlbums } from './TelegramAlbums'
import { albumLabel, chatDisplayTitle, telegramAlbumPath } from './album-title'
import { makeAlbumCover } from './album-cover'
import { formatAlbumPhotos, type PhotoCount } from './album-photo-counts'
import type { ArchivedChat } from './saved-client'
import { albumPhotoChat, checkChatTitle, setUpAlbumPhotos, setUpSubgroup } from './subgroups'
import { createIndexBackup, openIndexBackup, parseTags } from './index-backup'
import { checkBackupPassphrase, encryptIndexBackup, openEncryptedIndex } from './encrypted-index'
import './saved.css'
import type { TabLogin } from './TabWorkspace'

type Challenge =
  | CodeChallenge
  | { kind: 'password' }
type Job = {
  id: UploadId
  file: File
  name: string
  transfer?: StagedUpload
  state: 'ready' | 'sending' | 'paused' | 'failed' | 'cancelled' | 'confirmed' | 'uncertain'
}
type UploadQueue = { jobs: Job[]; index: number; progress: number; source: TelegramChatAddress | null; photoAlbumId?: string }
type EncryptedUpload = { file: File; id: UploadId }

const pausedUpload = new DOMException('Upload paused', 'AbortError')
const uploadStateLabel: Record<Job['state'], string> = {
  ready: 'Waiting', sending: 'Sending', paused: 'Paused', failed: 'Retry needed',
  cancelled: 'Cancelled', confirmed: 'Confirmed', uncertain: 'Check in Telegram',
}

function RetryCode({ retryAt, busy, onRetry }: { retryAt: number; busy: boolean; onRetry: () => void }) {
  const [now, setNow] = useState(Date.now)
  const seconds = Math.max(0, Math.ceil((retryAt - now) / 1000))
  useEffect(() => {
    if (!seconds) return
    const timer = window.setTimeout(() => setNow(Date.now()), 1000)
    return () => window.clearTimeout(timer)
  }, [seconds, retryAt])
  return <button className="button" type="button" disabled={busy || seconds > 0} onClick={onRetry}>
    {seconds ? `Request another code in ${seconds}s` : 'Request another code'}
  </button>
}
const rpcFailure = (reason: unknown, fallback: string) => describeFailure(reason, fallback, 'production')
const subgroupFailure = 'Could not finish subgroup setup. If the subgroup was added, use the action next to it to continue.'
const regionNames = new Intl.DisplayNames('en', { type: 'region' })
const countries = getCountries().map((country) => ({
  country,
  name: regionNames.of(country) ?? country,
  code: getCountryCallingCode(country),
})).sort((left, right) => left.name.localeCompare(right.name, 'en'))

function mergeFiles(before: SavedFile[], after: SavedFile[]) {
  return [...new Map([...before, ...after].map((file) => [file.id, file])).values()]
    .sort((left, right) => right.messageId - left.messageId)
}

function uploadName({ file, name }: Job) {
  return name === file.name ? name : name.trim()
}

function uploadNameError(job: Job) {
  const name = uploadName(job)
  if (!name.trim() || name === '.' || name === '..') return 'Enter a filename.'
  if (name !== job.file.name && /[/\\\p{Cc}]/u.test(name)) return 'Remove slashes and control characters from the filename.'
  return ''
}

function UploadFilename({ job, label, disabled, onChange }: {
  job: Job
  label: string
  disabled: boolean
  onChange: (name: string) => void
}) {
  const errorId = useId()
  const error = uploadNameError(job)
  return <div className="saved-upload-filename">
    <label>{label}
      <input value={job.name} onChange={(event) => onChange(event.currentTarget.value)}
        autoComplete="off" spellCheck={false} disabled={disabled}
        aria-invalid={Boolean(error)} aria-describedby={error ? errorId : undefined} />
    </label>
    {error && <p id={errorId} className="error">{error}</p>}
  </div>
}

export default function SavedMessages({ theme, onTheme, themePending, onBack, sharedLogin, onTabLogin }: {
  theme: Theme
  onTheme: (theme: Theme) => void
  themePending: boolean
  onBack: () => void
  sharedLogin?: TabLogin | null
  onTabLogin?: (login: TabLogin | null) => void
}) {
  const [systemDark, setSystemDark] = useState(() => matchMedia('(prefers-color-scheme: dark)').matches)
  useEffect(() => {
    if (theme !== 'system') return
    const preference = matchMedia('(prefers-color-scheme: dark)')
    const update = () => setSystemDark(preference.matches)
    preference.addEventListener('change', update)
    update()
    return () => preference.removeEventListener('change', update)
  }, [theme])
  const dark = theme === 'system' ? systemDark : theme === 'dark'
  const [sidebarOpen, setSidebarOpen] = useState(() => !matchMedia('(max-width: 790px)').matches)
  const sidebarId = useId()
  const session = useRef<SavedSession | null>(null)
  const pending = useRef(false)
  const sendAbort = useRef<AbortController | null>(null)
  const photoPageRequest = useRef<AbortController | null>(null)
  const picker = useRef<HTMLInputElement>(null)
  const photoPicker = useRef<HTMLInputElement>(null)
  const coverPicker = useRef<HTMLInputElement>(null)
  const [covers, setCovers] = useState(new Map<string, string>())
  const heading = useRef<HTMLHeadingElement>(null)
  const contentPane = useRef<HTMLDivElement>(null)
  const answerField = useRef<HTMLInputElement>(null)
  const [connected, setConnected] = useState(false)
  const [restoring, setRestoring] = useState(Boolean(sharedLogin))
  const [restoreAttempt, setRestoreAttempt] = useState(0)
  const [sharedEnded, setSharedEnded] = useState(false)
  const alive = useRef(true)
  const [device, setDevice] = useState<DeviceStatus>()
  const [country, setCountry] = useState<CountryCode>('IN')
  const [challenge, setChallenge] = useState<Challenge>()
  const [files, setFiles] = useState<SavedFile[]>([])
  const [metadata, setMetadata] = useState<TelegramMetadata[]>([])
  const [storedGroups, setGroups] = useState<TelegramSubgroup[]>([])
  const [storedFolders, setStoredFolders] = useState<Folder[]>([])
  const [sourceId, setSourceId] = useState<string>()
  const [albumId, setAlbumId] = useState<string | null>(null)
  const [albumIds, setAlbumIds] = useState<string[]>([])
  const [creatingAlbum, setCreatingAlbum] = useState(false)
  const [offset, setOffset] = useState<HistoryOffset>()
  const [queue, setQueue] = useState<UploadQueue>()
  const [selection, setSelection] = useState<string>()
  const [photoNavigationMessage, setPhotoNavigationMessage] = useState('')
  const [linkedSearch, setLinkedSearch] = useState(false)
  const [linkedSelection, setLinkedSelection] = useState<{ file: SavedFile; chat: Pick<LinkedSearchMatch['chat'], 'title' | 'albumId'> }>()
  const [discoveredChats, setArchivedChats] = useState<ArchivedChat[]>([])
  const [deletedAlbums, setDeletedAlbums] = useState<DeletedTelegramAlbum[]>([])
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [photoCounts, setPhotoCounts] = useState(new Map<number, PhotoCount | null>())
  const photoCountCache = useRef(new Map<number, PhotoCount>())
  const photoCountRequest = useRef<AbortController | null>(null)
  const [photoRevision, setPhotoRevision] = useState(0)
  const [archiveStatus, setArchiveStatus] = useState('')
  const [archiveRevision, setArchiveRevision] = useState(0)
  const [archiveChat, setArchiveChat] = useState<ArchivedChat>()
  const [archivePath, setArchivePath] = useState<string[]>([])
  const insideArchive = Boolean(archiveChat || archivePath.length)
  const [batch, setBatch] = useState<Set<string>>()
  const [selectingImages, setSelectingImages] = useState(false)
  const [imagesToDelete, setImagesToDelete] = useState<SavedFile[]>()
  const [backup, setBackup] = useState<TelegramIndexData>()
  const [encryptedUpload, setEncryptedUpload] = useState<EncryptedUpload>()
  const [search, setSearch] = useState('')
  const [filter, setFilter] = useState('all')
  const [tagFilter, setTagFilter] = useState('')
  const [busy, setBusy] = useState('')
  const [notice, setNotice] = useState('')
  const [error, setError] = useState('')
  const { folders, groups, archivedChats } = useMemo(() => {
    if (!deletedAlbums.length) return { folders: storedFolders, groups: storedGroups, archivedChats: discoveredChats }
    const deletedKeys = new Set(deletedAlbums.map(item => item.key))
    const isDeletedPath = (path: string[]) => path.some((_, index) => deletedKeys.has(albumPathCoverKey(path.slice(0, index + 1))))
    const paths = folderSegments(storedFolders)
    const hiddenFolders = new Set(storedFolders.filter(folder => isDeletedPath((paths.get(folder.id) ?? [folder.name]).map(albumLabel))).map(folder => folder.id))
    const hiddenChats = new Set<number>()
    const groups = storedGroups.filter(group => {
      const hidden = hiddenFolders.has(group.albumId) || ('peer' in group && deletedKeys.has(albumChatCoverKey(group.peer.chatId)))
      if (hidden && 'peer' in group) hiddenChats.add(group.peer.chatId)
      return !hidden
    })
    const archivedChats = discoveredChats.filter(chat => !hiddenChats.has(chat.chatId)
      && !deletedKeys.has(albumChatCoverKey(chat.chatId)) && !isDeletedPath(telegramAlbumPath(chat.title)))
    return { folders: storedFolders.filter(folder => !hiddenFolders.has(folder.id)), groups, archivedChats }
  }, [storedFolders, storedGroups, discoveredChats, deletedAlbums])
  const source = groups.find((group) => group.id === sourceId && group.state === 'archived')
  const album = folders.find((folder) => folder.id === albumId)
  const albumPhotos = source?.purpose === 'album-photos'
  const sourceName = archiveChat ? telegramAlbumPath(archiveChat.title).at(-1)! : albumPhotos || queue?.photoAlbumId ? album?.name ?? 'Album photos' : source?.name ?? 'Saved Messages'
  const sourcePeer = source?.state === 'archived' ? source.peer : null
  const sourceDescription = source?.state === 'archived' ? chatDisplayTitle(source.title) : 'your Telegram account'
  const defaultFolderId = source?.albumId ?? null
  const browsingAlbums = sourceId === undefined && !archiveChat
  const showAlbums = browsingAlbums || albumPhotos
  const parentAlbum = folders.find((folder) => folder.id === album?.parentId)
  const sourceAlbum = folders.find((folder) => folder.id === source?.albumId)
  const job = queue?.jobs[queue.index]

  useEffect(() => {
    const client = session.current
    if (!connected || !client) return
    const request = new AbortController()
    setArchiveStatus('Checking Telegram’s Archived Chats…')
    void client.archivedChats(request.signal).then(chats => {
      if (request.signal.aborted) return
      setArchivedChats(chats)
      setArchiveStatus('')
    }).catch(reason => {
      if (!request.signal.aborted) setArchiveStatus(rpcFailure(reason, 'Could not read Archived Chats. Choose Refresh to try again.'))
    })
    return () => request.abort()
  }, [connected, archiveRevision])

  useEffect(() => {
    const client = session.current
    if (!connected || !client) return
    const request = new AbortController()
    photoCountRequest.current = request
    const sources = new Map<number, TelegramChatAddress | ArchivedChat>()
    for (const chat of archivedChats) sources.set(chat.chatId, chat)
    for (const group of groups) {
      if (group.state === 'archived') sources.set(group.peer.chatId, group.peer)
    }
    const cached = photoCountCache.current
    const queue = [...sources.values()].filter(source => !cached.has(source.chatId)).values()
    const countAvailablePhotos = async () => {
      for (const source of queue) {
        if (request.signal.aborted) return
        const count = await client.countPhotos(source, request.signal).catch(() => null)
        if (request.signal.aborted) return
        if (count) cached.set(source.chatId, count)
        setPhotoCounts(current => new Map(current).set(source.chatId, count))
      }
    }
    void countAvailablePhotos()
    void countAvailablePhotos()
    return () => request.abort()
  }, [connected, archivedChats, groups, photoRevision])

  function refreshPhotoCounts(chatIds?: ReadonlySet<number>) {
    photoCountRequest.current?.abort()
    if (chatIds) {
      for (const id of chatIds) photoCountCache.current.delete(id)
      setPhotoCounts(current => new Map([...current].filter(([id]) => !chatIds.has(id))))
    } else {
      photoCountCache.current.clear()
      setPhotoCounts(new Map())
    }
    setPhotoRevision(value => value + 1)
  }

  useEffect(() => {
    alive.current = true
    return () => {
      alive.current = false
      sendAbort.current?.abort()
      photoPageRequest.current?.abort()
      const client = session.current
      session.current = null
      void client?.close(false).catch(() => {})
    }
  }, [])

  useEffect(() => {
    if (!sharedLogin) return
    let active = true
    async function restore(login: TabLogin) {
      let client: SavedSession | undefined
      let adopted = false
      setRestoring(true)
      setError('')
      try {
        client = await createSavedSession()
        if (!active) return
        await client.resume(login.credential)
        if (!active) return
        if (client.accountId !== login.account) throw new TelegramError('The account changed. Sign in again.')
        session.current = client
        adopted = true
        await onAuthorized(client, true)
      } catch (reason) {
        if (!active) return
        if (isExpiredTelegramSession(reason)) {
          onTabLogin?.(null)
          setSharedEnded(true)
        }
        setError(rpcFailure(reason, 'Could not reconnect to Telegram. Check your connection and retry.'))
      } finally {
        if (client && !adopted) await client.close(false).catch(() => {})
        if (active) setRestoring(false)
      }
    }
    void restore(sharedLogin)
    return () => { active = false }
  }, [sharedLogin, restoreAttempt])

  useEffect(() => { if (challenge) answerField.current?.focus() }, [challenge])

  useEffect(() => {
    if (connected) heading.current?.focus({ preventScroll: true })
  }, [connected, sourceId, albumId, archivePath, archiveChat])

  useEffect(() => {
    if (!isNativeApp) return
    let active = true
    void nativeDevice.status().then((status) => {
      if (active) setDevice(status)
    }).catch(() => {
      if (!active) return
      setDevice({ configured: false, savedSession: false })
      setError(`${deviceName} could not read the local setup.`)
    })
    return () => { active = false }
  }, [])

  async function run(label: string, fallback: string, work: () => Promise<void>) {
    if (pending.current) return
    pending.current = true
    setBusy(label)
    setNotice('')
    setError('')
    try {
      await work()
    } catch (reason) {
      const client = session.current
      if (client?.authorized && isExpiredTelegramSession(reason)) await clearExpiredSession(client)
      else setError(rpcFailure(reason, fallback))
    } finally {
      pending.current = false
      setBusy('')
    }
  }

  async function refresh(client: SavedSession, nextSource: Parameters<SavedSession['page']>[1] = archiveChat ?? sourcePeer) {
    const [page, local] = await Promise.all([client.page(undefined, nextSource), readTelegramMetadata(client.accountId)])
    setFiles(mergeFiles([], page.files))
    setOffset(page.next)
    setMetadata(local)
    setBatch(undefined)
  }

  async function refreshOrganization(account: number) {
    const index = await readTelegramIndex(account)
    if (!alive.current) return index
    setStoredFolders(index.folders)
    setAlbumIds(index.albumIds)
    setMetadata(index.metadata)
    setGroups(index.subgroups)
    setCovers(new Map(index.covers.map(({ key, image }) => [key, image])))
    setDeletedAlbums(index.deletedAlbums)
    return index
  }

  async function onAuthorized(client: SavedSession, restored = false) {
    if (!alive.current) { await client.close(false); return }
    try {
      if (isNativeApp) {
        try {
          await nativeDevice.saveSession({ session: await client.exportSession() })
          setDevice({ configured: true, savedSession: true })
        } catch {
          setError(`Signed in. ${deviceName} could not save this sign-in for the next launch.`)
        }
      }
      if (!restored && onTabLogin) {
        try {
          const credential = await client.exportSession()
          if (alive.current && session.current === client) onTabLogin({ account: client.accountId, credential })
        } catch {
          setError('Signed in on this tab. Limitless could not share the sign-in with other tabs.')
        }
      }
      await refreshOrganization(client.accountId)
    } finally {
      setChallenge(undefined)
      setConnected(true)
    }
  }

  function requestCode(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (pending.current || session.current || (isNativeApp && (!device?.configured || device.savedSession))) return
    const number = String(new FormData(event.currentTarget).get('phone') ?? '')
    void run('Requesting a Telegram sign-in code…', 'Could not request the sign-in code.', async () => {
      const phone = parsePhoneNumber(number, { defaultCountry: country, extract: false })
      if (!phone?.isPossible() || phone.ext) throw new TelegramError('Enter a complete phone number.')
      if (phone.countryCallingCode !== getCountryCallingCode(country)) {
        throw new TelegramError('Choose the country code that matches your phone number.')
      }
      const client = await createSavedSession()
      try {
        const result = await client.requestCode(phone.number)
        if (!alive.current) { await client.close(false); return }
        session.current = client
        if (result.kind !== 'signed-in') {
          setChallenge(result)
          return
        }
      } catch (reason) {
        await client.close(false).catch(() => {})
        throw reason
      }
      await onAuthorized(client)
    })
  }

  function configureDevice(file: File) {
    void run(`Reading ${deviceName} setup…`, `Could not import the ${deviceName} setup file.`, async () => {
      try {
        await importDeviceSetup(file)
      } catch (error) {
        throw new TelegramError(error instanceof Error ? error.message : `Could not import the ${deviceName} setup file.`)
      }
      setDevice({ configured: true, savedSession: false })
      setNotice(`${deviceName} setup saved. Enter your phone number to sign in.`)
    })
  }

  function forgetSavedSession() {
    void run('Removing the saved sign-in…', `${deviceName} could not remove the saved sign-in.`, async () => {
      await clearSavedSignIn()
      setNotice('The saved sign-in was removed from this device.')
    })
  }

  function resumeSavedSession() {
    void run('Resuming Telegram sign-in…', 'Could not resume sign-in. Check your connection and try again.', async () => {
      const { session: savedSession } = await nativeDevice.readSession()
      if (!savedSession) {
        setDevice({ configured: true, savedSession: false })
        throw new TelegramError('The saved sign-in is unavailable. Sign in with your phone number.')
      }
      const client = await createSavedSession()
      try {
        await client.resume(savedSession)
      } catch (error) {
        await client.close(false).catch(() => {})
        if (isExpiredTelegramSession(error)) {
          await clearSavedSignIn()
          throw new TelegramError('The saved Telegram session expired. Sign in with your phone number.')
        }
        throw error
      }
      session.current = client
      await onAuthorized(client)
    })
  }

  function submitChallenge(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const client = session.current
    if (!client || !challenge || pending.current) return
    const form = event.currentTarget
    const answer = String(new FormData(form).get('answer') ?? '')
    form.reset()
    void run('Signing in to Telegram…', 'Could not complete sign-in or load your albums. Try refreshing if you are signed in.', async () => {
      if (challenge.kind === 'password') {
        await client.submitPassword(answer)
      } else if (await client.submitCode(answer.trim()) === 'password') {
        setChallenge({ kind: 'password' })
        return
      }
      await onAuthorized(client)
    })
  }

  function resetWorkspace() {
    setArchiveChat(undefined)
    setArchivePath([])
    setArchivedChats([])
    photoCountRequest.current?.abort()
    photoCountCache.current.clear()
    setPhotoCounts(new Map())
    setArchiveStatus('')
    if (session.current?.authorized) {
      onTabLogin?.(null)
      setSharedEnded(true)
    }
    session.current = null
    setConnected(false)
    setCovers(new Map())
    setDeletedAlbums([])
    setConfirmDelete(false)
    setChallenge(undefined)
    setFiles([])
    setMetadata([])
    setGroups([])
    setStoredFolders([])
    setSourceId(undefined)
    setAlbumId(null)
    setAlbumIds([])
    setCreatingAlbum(false)
    setOffset(undefined)
    setSelection(undefined)
    setLinkedSearch(false)
    setLinkedSelection(undefined)
    setBatch(undefined)
    setImagesToDelete(undefined)
    setBackup(undefined)
    setEncryptedUpload(undefined)
    setQueue(undefined)
    setSearch('')
    setFilter('all')
    setTagFilter('')
  }

  async function clearSavedSignIn() {
    await nativeDevice.clearSession()
    setDevice({ configured: true, savedSession: false })
  }

  async function clearExpiredSession(client: SavedSession) {
    resetWorkspace()
    try {
      if (isNativeApp) await clearSavedSignIn()
      setError('This Telegram session ended. Sign in again to continue.')
    } catch {
      setDevice({ configured: true, savedSession: true })
      setError(`This Telegram session ended. Use Forget saved sign-in to clear it from ${deviceName}.`)
    } finally {
      await client.close(false).catch(() => {})
    }
  }

  function signOut() {
    const client = session.current
    if (!client || pending.current) return
    const wasConnected = connected
    resetWorkspace()
    void run(wasConnected ? 'Signing out…' : 'Closing sign-in…', 'The local session was cleared. Telegram did not confirm sign-out.', async () => {
      if (isNativeApp && wasConnected) {
        try {
          await clearSavedSignIn()
        } catch {
          await client.close(true).catch(() => {})
          throw new TelegramError(`${deviceName} could not clear its saved sign-in. Use Forget saved sign-in to retry.`)
        }
      }
      await client.close(wasConnected)
      if (wasConnected) setNotice('Telegram confirmed sign-out. The local session was cleared.')
    })
  }

  function load(reconnect = false) {
    const client = session.current
    if (!client) return
    const name = showAlbums ? album?.name ?? 'Telegram albums' : sourceName
    void run(reconnect ? 'Reconnecting…' : `Refreshing ${name}…`, `Could not refresh ${name}.`, async () => {
      if (reconnect) await client.reconnect()
      if (showAlbums) setArchiveRevision(value => value + 1)
      const activeChat = archiveChat ?? sourcePeer
      if (activeChat) refreshPhotoCounts(new Set([activeChat.chatId]))
      else if (showAlbums) refreshPhotoCounts()
      if (browsingAlbums) {
        if (!reconnect) await client.verifySession()
        const index = await refreshOrganization(client.accountId)
        const photos = !insideArchive && albumPhotoChat(index.subgroups, albumId)
        if (photos && photos.state === 'archived') {
          await refresh(client, photos.peer)
          setSourceId(photos.id)
        }
      } else await refresh(client)
      setNotice(`${reconnect ? 'Reconnected to the same Telegram account. ' : ''}${name} refreshed.`)
    })
  }

  function navigateAlbum(id: string | null) {
    setArchivePath([])
    setArchiveChat(undefined)
    setAlbumId(id)
    setSourceId(undefined)
    setFiles([])
    setOffset(undefined)
    setSelection(undefined)
    setBatch(undefined)
    setSearch('')
    setFilter('all')
    setTagFilter('')
    setNotice('')
    setError('')
    contentPane.current?.scrollTo(0, 0)
  }

  function openAlbums(id: string | null) {
    if (pending.current || queue) return
    navigateAlbum(id)
    const client = session.current
    const photos = albumPhotoChat(groups, id)
    if (client && photos?.state === 'archived') {
      void run('Loading album photos…', 'Could not load album photos. Try refreshing.', async () => {
        await refresh(client, photos.peer)
        setSourceId(photos.id)
      })
    }
  }

  function openArchive(path: string[], chat?: ArchivedChat, anchor = albumId) {
    if (pending.current || queue) return
    if (!path.length && !chat) { openAlbums(anchor); return }
    navigateAlbum(anchor)
    setArchivePath(path)
    setArchiveChat(chat)
    const client = session.current
    if (chat && client) void run('Loading album files…', 'Could not load this album. Choose Refresh to retry.', () => refresh(client, chat))
  }

  const newAlbumParent = archiveChat ? sourceName : archivePath.at(-1) ?? album?.name
  function changeCover(coverKey: string, file?: File) {
    const client = session.current
    if (!client) return
    void run(file ? 'Preparing album cover…' : 'Removing album cover…', 'Could not change the album cover. Try again.', async () => {
      const image = file ? await makeAlbumCover(file) : undefined
      await saveTelegramCover(client.accountId, coverKey, image)
      if (session.current !== client) return
      setCovers(current => {
        const next = new Map(current)
        if (image) next.set(coverKey, image)
        else next.delete(coverKey)
        return next
      })
      setNotice(image ? 'Album cover saved on this device.' : 'Album cover removed.')
    })
  }

  function createAlbum(name: string) {
    const client = session.current
    if (!client || !name) return
    void run('Creating album…', 'Could not create this album. Try again.', async () => {
      const ancestors = archiveChat ? telegramAlbumPath(archiveChat.title) : archivePath
      const localPath = !archiveChat && albumId ? folderSegments(folders).get(albumId) ?? [] : []
      const key = albumPathCoverKey([...localPath, ...ancestors, name].map(albumLabel))
      if (deletedAlbums.some(item => item.key === key)) {
        throw new TelegramError('Restore the existing album from Deleted albums to use this name.')
      }
      const path = await createTelegramAlbum(client.accountId, archiveChat ? null : albumId, ancestors, name)
      const folder = path.at(-1)
      if (!folder) throw new TelegramError('An album with that name already exists here.')
      setStoredFolders(current => [...new Map([...current, ...path].map(item => [item.id, item])).values()])
      setAlbumIds(ids => [...new Set([...ids, ...path.map(item => item.id)])])
      setCreatingAlbum(false)
      navigateAlbum(folder.id)
    })
  }

  function changeSource(id: string) {
    const client = session.current
    if (!client || queue || id === sourceId) return
    const next = groups.find((group) => group.id === id)
    if (id && next?.state !== 'archived') return
    void run('Opening Telegram chat…', 'Could not open this Telegram chat.', async () => {
      await refresh(client, next?.state === 'archived' ? next.peer : null)
      setArchiveChat(undefined)
      setArchivePath([])
      setSourceId(id)
      setAlbumId(next?.albumId ?? null)
      setSelection(undefined)
      setSearch('')
      setFilter('all')
      setTagFilter('')
      contentPane.current?.scrollTo(0, 0)
    })
  }

  async function addSubgroup(albumId: string, name: string) {
    const client = session.current
    if (!client) return false
    let added = false
    await run('Adding subgroup and setting up its Telegram chat…', subgroupFailure, async () => {
      const folder = folders.find((folder) => folder.id === albumId)
      if (!folder || !name || name.length > 60) {
        throw new TelegramError('Choose an album and enter a subgroup name of up to 60 characters.')
      }
      checkChatTitle([...(folderSegments(folders).get(folder.id) ?? [folder.name]), name])
      const group = { id: crypto.randomUUID(), albumId, name, state: 'draft' } as const
      try {
        await addTelegramSubgroup(client.accountId, group)
      } catch (error) {
        if (error instanceof DOMException && error.name === 'ConstraintError') {
          await readTelegramSubgroups(client.accountId).then(setGroups)
          throw new TelegramError('This album already has a subgroup with that name.')
        }
        throw error
      }
      added = true
      await finishSubgroupSetup(client, folder, group)
    })
    return added
  }

  async function finishSubgroupSetup(client: SavedSession, folder: Folder, group: TelegramSubgroup) {
    try {
      await setUpSubgroup(client, folderSegments(folders).get(folder.id) ?? [folder.name], group)
    } finally {
      await readTelegramSubgroups(client.accountId).then(setGroups)
    }
    setNotice(`${group.name} is ready in Telegram Archive.`)
  }

  function retrySubgroupSetup(folder: Folder, group: TelegramSubgroup) {
    const client = session.current
    if (!client) return
    void run('Setting up Telegram subgroup…', subgroupFailure, () => finishSubgroupSetup(client, folder, group))
  }

  function loadMore() {
    const client = session.current
    if (!client || !offset) return
    void run('Loading older messages…', 'Could not load older messages.', async () => {
      const page = await client.page(offset, archiveChat ?? sourcePeer)
      setFiles((current) => mergeFiles(current, page.files))
      setOffset(page.next?.id === offset.id && page.next?.date === offset.date ? undefined : page.next)
      if (!page.files.length) setNotice(page.next ? 'No files on this page. You can load the next page.' : 'No more files.')
    })
  }

  function organize(ids: string[], change: (record: TelegramMetadata) => TelegramMetadata, folderId = defaultFolderId) {
    const client = session.current
    if (!client || !ids.length) return
    void run('Saving in Limitless…', 'Could not save these organization changes.', async () => {
      const records = await updateTelegramMetadata(client.accountId, ids, folderId, change)
      const updated = new Set(records.map((record) => record.id))
      setMetadata((previous) => [...previous.filter((item) => !updated.has(item.id)), ...records])
      if (batch) setNotice(`Updated ${records.length} selected files.`)
    })
  }

  function exportBackup() {
    const client = session.current
    if (!client) return
    void run('Preparing backup…', 'Could not export this backup.', async () => {
      const data = await readTelegramIndex(client.accountId)
      const backup = createIndexBackup(client.accountId, data)
      const name = `limitless-index-${new Date().toISOString().slice(0, 10)}.json`
      if (isNativeApp) {
        setNotice(await exportDeviceFile(backup, name, 'save'))
        return
      }
      const url = URL.createObjectURL(backup)
      const link = document.createElement('a')
      link.href = url
      link.download = name
      document.body.append(link)
      link.click()
      link.remove()
      setTimeout(() => URL.revokeObjectURL(url), 3000)
      setNotice('Organization backup exported.')
    })
  }

  function chooseBackup(file: File) {
    const client = session.current
    if (!client) return
    void run('Checking backup…', 'Could not open this backup.', async () => {
      setBackup(undefined)
      setBackup(await openIndexBackup(file, client.accountId))
    })
  }

  async function sendEncrypted(client: SavedSession, upload: EncryptedUpload) {
    try {
      await client.uploadEncryptedIndex(upload.file, upload.id)
      setNotice('Encrypted backup saved in Telegram Saved Messages.')
    } catch (reason) {
      if (!isDuplicateUpload(reason)) throw reason
      setNotice('Telegram already received this upload ID. Load the latest encrypted backup to verify it.')
    }
    setEncryptedUpload(undefined)
  }

  function saveEncrypted(passphrase: string) {
    const client = session.current
    if (!client || encryptedUpload) return
    void run('Encrypting and saving the organization backup…', 'Could not save this encrypted backup. Retry the pending upload if shown.', async () => {
      const data = await readTelegramIndex(client.accountId)
      const index = createIndexBackup(client.accountId, { ...data, subgroups: data.subgroups.filter((group) => 'peer' in group) })
      const upload = { file: await encryptIndexBackup(index, passphrase), id: newUploadId() }
      setEncryptedUpload(upload)
      await sendEncrypted(client, upload)
    })
  }

  function retryEncrypted() {
    const client = session.current
    if (!client || !encryptedUpload) return
    void run('Retrying the encrypted backup…', 'Could not retry the encrypted backup.', () => sendEncrypted(client, encryptedUpload))
  }

  function loadEncrypted(passphrase: string) {
    const client = session.current
    if (!client) return
    void run('Loading the encrypted backup from Saved Messages…', 'Could not load the encrypted backup.', async () => {
      setBackup(undefined)
      checkBackupPassphrase(passphrase)
      const encrypted = await client.latestEncryptedIndex()
      setBackup(await openEncryptedIndex(encrypted, passphrase, client.accountId))
      setNotice('Backup unlocked. Review its contents before restoring.')
    })
  }

  function restoreBackup() {
    const client = session.current
    if (!client || !backup) return
    void run('Restoring backup…', 'Could not restore organization from the backup.', async () => {
      const result = await restoreTelegramIndex(client.accountId, backup)
      await refreshOrganization(client.accountId)
      setBackup(undefined)
      setNotice(`Restored ${result.addedFolders.length} albums and ${result.importedCount} records. ${result.skipped} records skipped.`)
    })
  }

  function checkIndexedFiles() {
    const client = session.current
    if (!client || browsingAlbums) return
    void run('Checking indexed Telegram files…', 'Could not verify the indexed files in this chat.', async () => {
      const local = await readTelegramMetadata(client.accountId)
      const ids = local.flatMap((record) => {
        const location = telegramMessageLocation(client.accountId, record.id)
        return location?.chatId === (sourcePeer?.chatId ?? null) ? [location.messageId] : []
      })
      const missing = await client.missingIndexedFiles(ids, sourcePeer)
      setNotice(ids.length === 0 ? 'No files from this chat are in the organization index.'
        : `${ids.length - missing} of ${ids.length} indexed files are available in Telegram.${missing ? ' Missing files may have been deleted or had their attachments removed. Their organization records were kept.' : ''}`)
    })
  }

  function stageFiles(selectedFiles: FileList | null, photoAlbumId?: string) {
    if (!selectedFiles?.length || !session.current || pending.current || (queue && job?.state !== 'ready')) return
    setError('')
    setNotice('')
    const files = Array.from(selectedFiles).filter((file) => file.size > 0 &&
      (!photoAlbumId || photoMime(file.name, file.type)))
    if (files.length !== selectedFiles.length) {
      if (photoAlbumId) setError(files.length || queue ? 'Empty files and files that aren’t photos were skipped.' : 'Choose a photo that contains data.')
      else setError(files.length || queue ? 'Empty files were excluded. Review the files before sending.' : 'Choose a file that contains data.')
    }
    if (files.length) {
      const jobs = files.map((file): Job => ({ id: newUploadId(), file, name: file.name, state: 'ready' }))
      setQueue((current) => current
        ? { ...current, jobs: [...current.jobs, ...jobs] }
        : { jobs, index: 0, progress: 0, source: sourcePeer, photoAlbumId })
    }
  }

  function removeUpload(id: UploadId) {
    if (pending.current) return
    setQueue((current) => {
      if (current?.jobs[current.index]?.state !== 'ready') return current
      const jobs = current.jobs.filter((item) => item.id !== id)
      return jobs.length ? { ...current, jobs } : undefined
    })
  }

  function renameUpload(index: number, name: string) {
    if (pending.current) return
    setQueue((current) => {
      if (current?.jobs[index]?.state !== 'ready') return current
      const jobs = [...current.jobs]
      jobs[index] = { ...jobs[index], name }
      return { ...current, jobs }
    })
  }

  function sendFiles(startIndex: number) {
    const client = session.current
    if (!client || !queue || !queue.jobs[startIndex] || pending.current ||
      queue.jobs.slice(startIndex).some((item) => item.state === 'ready' && uploadNameError(item))) return
    const controller = new AbortController()
    sendAbort.current = controller
    const jobs = [...queue.jobs]
    void run(`Sending to ${sourceName}…`, 'Could not send the file. Retry the same transfer after checking your connection.', async () => {
      let changedChatId: number | undefined
      try {
        let target = queue.source
        if (queue.photoAlbumId && !target) {
          setBusy('Preparing the album’s Telegram chat…')
          const folder = folders.find((item) => item.id === queue.photoAlbumId)
          if (!folder) throw new TelegramError('This album is unavailable.')
          const photos = await setUpAlbumPhotos(client, folder.id, folderSegments(folders).get(folder.id) ?? [folder.name])
            .finally(() => readTelegramSubgroups(client.accountId).then(setGroups))
          await refresh(client, photos.peer)
          setSourceId(photos.id)
          target = photos.peer
          setBusy(`Sending to ${sourceName}…`)
        }
        for (let index = startIndex; index < jobs.length; index++) {
          const item = jobs[index]
          const name = uploadName(item)
          const transfer = item.transfer ?? client.createUpload(
            item.file.name === name ? item.file : new File([item.file], name, { type: item.file.type, lastModified: item.file.lastModified }),
            item.id, target,
          )
          function update(state: Job['state'], progress = 0) {
            jobs[index] = { ...item, name, transfer, state }
            setQueue({ ...queue, jobs: [...jobs], index, progress, source: target })
          }
          update('sending', Math.floor(100 * transfer.uploaded / item.file.size))
          try {
            controller.signal.throwIfAborted()
            const file = await transfer.run(controller.signal, (sent, total) => {
              if (controller.signal.aborted || total <= 0) return
              setQueue((current) => current?.index === index && current.jobs[index].state === 'sending'
                ? { ...current, progress: Math.min(100, Math.floor(sent * 100 / total)) } : current)
            })
            setFiles((current) => mergeFiles(current, [file]))
            if (target && fileKind(file) === 'image') changedChatId = target.chatId
            update('confirmed', 100)
            setSearch('')
            setFilter('all')
            setTagFilter('')
            if (jobs.length === 1) setNotice(`Telegram confirmed ${file.name} in ${sourceName} (#${file.messageId}).`)
          } catch (reason) {
            if (isDuplicateUpload(reason)) {
              update('uncertain')
              setNotice('Telegram has already seen this upload ID. Refresh the current chat to check for the file.')
            } else if (controller.signal.aborted) {
              if (controller.signal.reason === pausedUpload) {
                update('paused')
                setNotice('Upload paused. You can resume this transfer.')
              } else {
                transfer.reset()
                update('cancelled')
                setNotice('Transfer cancelled locally. Retry this transfer to reuse its upload ID.')
              }
            } else {
              update('failed')
              throw reason
            }
            return
          }
        }
        if (jobs.length > 1) {
          const confirmed = jobs.filter((item) => item.state === 'confirmed').length
          setNotice(`Telegram confirmed ${confirmed} of ${jobs.length} files in ${sourceName}.${confirmed < jobs.length ? ' Refresh the current chat to check the remaining files.' : ''}`)
        }
      } finally {
        sendAbort.current = null
        if (changedChatId !== undefined && session.current === client) refreshPhotoCounts(new Set([changedChatId]))
      }
    })
  }

  function hasPossibleDuplicate(jobs: Job[]) {
    const seen = new Set(files.map((file) => `${file.name}:${file.bytes}`))
    return jobs.some((item) => {
      const key = `${uploadName(item)}:${item.file.size}`
      if (seen.has(key)) return true
      seen.add(key)
      return false
    })
  }

  const client = session.current
  const paths = folderPaths(folders)
  const byId = new Map(metadata.map((item) => [item.id, item]))
  const archivedByAlbum = new Map<string, TelegramSubgroup[]>()
  for (const group of groups) {
    if (group.state !== 'archived' || group.purpose === 'album-photos') continue
    const album = archivedByAlbum.get(group.albumId)
    if (album) album.push(group)
    else archivedByAlbum.set(group.albumId, [group])
  }
  const withMetadata = (file: SavedFile) => ({ ...file, folderId: defaultFolderId, ...byId.get(file.id) })
  const items = files.map(withMetadata)
  const selected = linkedSelection
    ? { ...linkedSelection.file, folderId: linkedSelection.chat.albumId, ...byId.get(linkedSelection.file.id) }
    : items.find((file) => file.id === selection)
  const selectedDefaultFolder = linkedSelection ? linkedSelection.chat.albumId : defaultFolderId
  const multipleUploads = (queue?.jobs.length ?? 0) > 1
  const invalidUploadName = queue?.jobs.some((item) => item.state === 'ready' && uploadNameError(item))
  const possibleDuplicate = job?.state === 'ready' && queue && hasPossibleDuplicate(queue.jobs)
  const uploaded = job?.transfer?.uploaded ?? 0
  const tags = [...new Set([...items.flatMap((file) => file.tags ?? []), ...(tagFilter ? [tagFilter] : [])])].sort()
  const term = search.trim().toLocaleLowerCase()
  const matchesFilters = (file: ReturnType<typeof withMetadata>) => file.name.toLocaleLowerCase().includes(term) &&
    (filter === 'all' || (filter === 'favorites' ? file.favorite : file.folderId === filter)) &&
    (!tagFilter || file.tags?.includes(tagFilter))
  const visible = items.filter(matchesFilters)
  const imageBatch = batch && selectingImages
  const visibleImages = visible.filter(file => fileKind(file) === 'image')
  const selectedImages = imageBatch ? files.filter(file => batch.has(file.id) && fileKind(file) === 'image') : []
  const media = imageBatch ? visibleImages : visible.filter(isMedia)
  const documents = imageBatch ? [] : visible.filter((file) => !isMedia(file))
  const openFile = (file: SavedFile) => {
    if (batch) {
      const next = new Set(batch)
      if (next.has(file.id)) next.delete(file.id)
      else next.add(file.id)
      setBatch(next)
      return
    }
    setError('')
    setPhotoNavigationMessage('')
    setSelection(file.id)
  }
  const photos = selected && !linkedSelection && fileKind(selected) === 'image' ? visibleImages : []
  const photoIndex = selected ? photos.findIndex(file => file.id === selected.id) : -1
  const previousPhoto = photoIndex > 0 ? photos[photoIndex - 1] : undefined
  const nextPhoto = photoIndex >= 0 ? photos[photoIndex + 1] : undefined

  async function appendOlderPhotos(through: number, signal?: AbortSignal) {
    let matches = visibleImages
    if (!client) return matches
    let cursor = offset
    let loaded = files
    const visited = new Set<string>()
    while (cursor && matches.length < through) {
      const key = `${cursor.id}:${cursor.date}`
      if (visited.has(key)) { setOffset(undefined); break }
      visited.add(key)
      const page = await client.page(cursor, archiveChat ?? sourcePeer, signal)
      signal?.throwIfAborted()
      loaded = mergeFiles(loaded, page.files)
      matches = loaded.map(withMetadata).filter(file => fileKind(file) === 'image' && matchesFilters(file))
      setFiles(loaded)
      cursor = page.next
      setOffset(cursor)
    }
    return matches
  }

  async function fillPhotoPage(through: number) {
    let found = visibleImages.length
    if (!offset || pending.current) return found
    const request = new AbortController()
    photoPageRequest.current = request
    await run('Loading older photos…', 'Could not load older photos. Try again.', async () => {
      try {
        found = (await appendOlderPhotos(through, request.signal)).length
      } catch (reason) {
        if (!request.signal.aborted) throw reason
      } finally {
        if (photoPageRequest.current === request) photoPageRequest.current = null
      }
    })
    return found
  }

  function openOlderPhoto() {
    if (!client || !offset || pending.current) return
    const request = new AbortController()
    photoPageRequest.current = request
    setPhotoNavigationMessage('Loading older photos…')
    void run('Loading older photos…', 'Could not load older photos. Try Next photo again.', async () => {
      try {
        const older = await appendOlderPhotos(photoIndex + 2, request.signal)
        const current = older.findIndex(file => file.id === selection)
        const next = current >= 0 ? older[current + 1] : undefined
        if (next) openFile(next)
        else setPhotoNavigationMessage('No older photos in this view.')
      } catch (reason) {
        if (request.signal.aborted) return
        setPhotoNavigationMessage('Could not load older photos. Try Next photo again.')
        throw reason
      } finally {
        if (photoPageRequest.current === request) photoPageRequest.current = null
      }
    })
  }

  function askToDeleteImages(targets: SavedFile[]) {
    setError('')
    setImagesToDelete(targets)
  }

  function closeImageDeletion() {
    if (pending.current) return
    setImagesToDelete(undefined)
    setError('')
  }

  function deleteSelectedImages() {
    if (!client || !imagesToDelete?.length) return
    void run('Deleting images…', 'Could not confirm deletion in Telegram. Refresh the album or try again.', async () => {
      let removedCount = 0
      const changedChats = new Set<number>()
      try {
        await client.deleteImages(imagesToDelete, ids => {
          if (session.current !== client) return
          const removed = new Set(ids)
          removedCount += ids.length
          for (const file of imagesToDelete) {
            const chatId = file.source?.chatId
            if (chatId !== undefined && removed.has(file.id)) changedChats.add(chatId)
          }
          setFiles(current => current.filter(file => !removed.has(file.id)))
          setBatch(current => current && new Set([...current].filter(id => !removed.has(id))))
          setImagesToDelete(current => current?.filter(file => !removed.has(file.id)))
          if (selection && removed.has(selection)) setSelection(undefined)
          if (linkedSelection && removed.has(linkedSelection.file.id)) {
            setLinkedSelection(undefined)
            setLinkedSearch(false)
          }
        })
        if (session.current !== client) return
        setImagesToDelete(undefined)
        if (imageBatch) setBatch(undefined)
        setNotice(`${removedCount} ${removedCount === 1 ? 'image' : 'images'} removed from Telegram.`)
      } catch (reason) {
        if (!removedCount || isExpiredTelegramSession(reason)) throw reason
        const detail = rpcFailure(reason, 'Refresh the album before retrying.')
        throw new TelegramError(`Confirmed ${removedCount} of ${imagesToDelete.length} images were removed from Telegram. ${detail}`)
      } finally {
        if (changedChats.size && session.current === client) refreshPhotoCounts(changedChats)
      }
    })
  }
  const favorite = (file: SavedFile) => organize([file.id], (record) => ({ ...record, favorite: !record.favorite }))

  const themeToggle = <button className="button telegram-theme-toggle" type="button" role="switch" aria-checked={dark}
    disabled={themePending} onClick={() => onTheme(dark ? 'light' : 'dark')}>
    <Moon size={17} aria-hidden="true" /> Dark mode <span className="telegram-theme-track" aria-hidden="true" />
  </button>
  const navigation = <header className="saved-navigation">
    <div className="brand"><span className="brand-icon"><Infinity size={23} aria-hidden="true" /></span> Limitless</div>
    <div className="saved-actions">
      {themeToggle}
      <button className="button saved-local-link" onClick={onBack}><ArrowLeft size={17} aria-hidden="true" /> Local library</button>
    </div>
  </header>

  if (!connected) return <main className="saved-workspace sign-in-workspace">
    {navigation}
    <div className="sign-in-layout">
      <div className="sign-in-art">
        <div className="sign-in-art-caption">
          <span className="sign-in-art-icon"><Bookmark size={23} aria-hidden="true" /></span>
          <p>Your Telegram<br className="sign-in-art-break" /> file library.</p>
          <span>Browse Saved Messages and private subgroups in one library.</span>
        </div>
      </div>
      <section className="sign-in-panel" aria-labelledby="sign-in-title">
        <div className="sign-in-heading">
          <span className="sign-in-service-icon"><Send size={21} aria-hidden="true" /></span>
          <h1 id="sign-in-title">Sign in to Limitless</h1>
        </div>
        {busy || notice ? <p className="feedback saved-feedback" role="status">{busy || notice}</p> : null}
        {error && <p className="error banner saved-feedback" role="alert">{error}</p>}
        {sharedLogin && !sharedEnded ? <div className="saved-auth">
          {restoring ? <p role="status">Opening your Telegram albums…</p> : <>
            <button className="button primary" onClick={() => setRestoreAttempt(value => value + 1)}>Retry connection</button>
            <button className="button" onClick={() => { onTabLogin?.(null); setSharedEnded(true); setError('') }}>Clear browser sign-in</button>
          </>}
        </div> : challenge ? <form className="saved-auth" key={challenge.kind} method="post" onSubmit={submitChallenge}>
          <h2>{challenge.kind === 'code' ? 'Enter the Telegram code' : 'Two-step verification'}</h2>
          <p>{challenge.kind === 'code' ? codeInstructions[challenge.delivery] : 'Enter your Telegram two-step verification password.'}</p>
          {challenge.kind === 'code' && challenge.delivery === 'missed_call' && Boolean(challenge.length) && <p>Use the last {challenge.length} digits.</p>}
          {challenge.kind === 'code' && challenge.retryAt === undefined && <p>Telegram hasn’t offered another delivery method for this request.</p>}
          {challenge.kind === 'code'
            ? <label>Sign-in code<input ref={answerField} name="answer" inputMode={challenge.delivery.startsWith('sms_') ? 'text' : 'numeric'} autoComplete="one-time-code" required /></label>
            : <label>Two-step verification password<input ref={answerField} name="answer" type="password" autoComplete="current-password" required /></label>}
          <div className="saved-actions"><button className="button primary" disabled={Boolean(busy)}>Verify and sign in</button>
            {challenge.kind === 'code' && challenge.retryAt !== undefined && <RetryCode key={challenge.retryAt} retryAt={challenge.retryAt} busy={Boolean(busy)} onRetry={() => {
              const client = session.current
              if (client) void run('Requesting another code…', 'Could not request another code.', async () => {
                const next = await client.resendCode()
                if (answerField.current) answerField.current.value = ''
                setChallenge(next)
              })
            }} />}
            <button className="button" type="button" onClick={signOut} disabled={Boolean(busy)}>Start over</button></div>
        </form> : isNativeApp && (!device?.configured || device.savedSession) ? <section className="saved-auth">
          {!device ? <p role="status">Checking {deviceName} setup…</p> : device.configured && device.savedSession ? <>
            <h2>Continue with your saved sign-in</h2>
            <div className="saved-actions">
              <button className="button primary" disabled={Boolean(busy)} onClick={resumeSavedSession}>Resume saved sign-in</button>
              <button className="button" disabled={Boolean(busy)} onClick={forgetSavedSession}>Forget saved sign-in</button>
            </div>
          </> : <>
            <h2>Set up Telegram on this phone</h2>
            <p>Choose your Limitless {deviceName} setup file once. Then sign in with your phone number and Telegram code.</p>
            <div className="saved-actions"><label className="button primary saved-file-input">Choose {deviceName} setup file
              <input className="sr-only" type="file" accept="application/json,.json" disabled={Boolean(busy)} onChange={(event) => {
                const file = event.currentTarget.files?.[0]
                event.currentTarget.value = ''
                if (file) configureDevice(file)
              }} />
            </label></div>
          </>}
        </section> : <form className="saved-auth" method="post" onSubmit={requestCode}>
          <p>Enter the phone number linked to your Telegram account. Telegram will send you a sign-in code.</p>
          <div className="saved-phone-fields">
            <div>
              <label htmlFor="telegram-country">Country code</label>
              <select id="telegram-country" value={country} autoComplete="country" onChange={(event) => setCountry(event.currentTarget.value as CountryCode)}>
                {countries.map(({ country, name, code }) => <option key={country} value={country}>{name} (+{code})</option>)}
              </select>
            </div>
            <label>Phone number<input name="phone" type="tel" autoComplete="tel-national" inputMode="tel" required /></label>
          </div>
          <button className="button primary sign-in-submit" disabled={Boolean(busy)}>Request sign-in code <ArrowRight size={18} aria-hidden="true" /></button>
        </form>}
        <p className="sign-in-note"><LockKeyhole size={16} aria-hidden="true" /> Your Telegram files stay in your account.</p>
      </section>
    </div>
  </main>

  const ancestors: Folder[] = []
  const visited = new Set<string>()
  let ancestor = insideArchive ? album : showAlbums ? parentAlbum : sourceAlbum
  while (ancestor && !visited.has(ancestor.id)) {
    ancestors.unshift(ancestor)
    visited.add(ancestor.id)
    ancestor = folders.find(folder => folder.id === ancestor?.parentId)
  }
  const currentAlbum = showAlbums ? archivePath.at(-1) ?? album?.name ?? 'Telegram albums' : sourceName
  const coverKey = archiveChat ? albumChatCoverKey(archiveChat.chatId)
    : sourcePeer && !albumPhotos ? albumChatCoverKey(sourcePeer.chatId)
    : newAlbumParent ? albumPathCoverKey([...ancestors.map(folder => albumLabel(folder.name)),
      ...(archivePath.length ? archivePath : [albumLabel(newAlbumParent)])]) : undefined
  const cover = coverKey ? covers.get(coverKey) : undefined
  const breadcrumbs = [
    { key: 'home', name: 'All albums', open: () => openAlbums(null) },
    ...ancestors.map(folder => ({ key: folder.id, name: folder.name, open: () => openAlbums(folder.id) })),
    ...archivePath.slice(0, archiveChat ? undefined : -1).map((name, index) => ({
      key: `archive:${index}`, name, open: () => openArchive(archivePath.slice(0, index + 1)),
    })),
  ]
  const parent = breadcrumbs[breadcrumbs.length - 1]
  const canGoBack = !showAlbums || Boolean(album) || insideArchive
  const navigationDisabled = Boolean(busy || queue)
  const sidebarAction = sidebarOpen ? 'Hide sidebar' : 'Show sidebar'
  const currentChat = archiveChat ?? sourcePeer
  const currentPhotoCount = currentChat && photoCounts.get(currentChat.chatId)
  const libraryLinks = [
    { label: 'Albums', shortcut: 'Open albums', icon: FolderOpen, current: sourceId !== '', open: () => openAlbums(null) },
    { label: 'Saved Messages', shortcut: 'Open Saved Messages', icon: Bookmark, current: sourceId === '', open: () => changeSource('') },
    { label: 'Search linked chats', shortcut: 'Find linked files', icon: Search, current: false, open: () => setLinkedSearch(true) },
  ]

  async function updateDeletedAlbum(item: DeletedTelegramAlbum, deleted: boolean) {
    const client = session.current
    if (!client) return
    let saved = false
    await run(deleted ? 'Deleting album…' : 'Restoring album…', 'Could not update the album. Try again.', async () => {
      await setTelegramAlbumDeleted(client.accountId, item, deleted)
      if (session.current !== client) return
      setDeletedAlbums(current => deleted ? [...current.filter(album => album.key !== item.key), item] : current.filter(album => album.key !== item.key))
      setConfirmDelete(false)
      saved = true
    })
    if (saved && deleted) parent.open()
    if (saved) setNotice(deleted ? 'Album moved to Deleted albums.' : 'Album restored.')
  }

  return <main className={`saved-workspace telegram-library telegram-shell${sidebarOpen ? '' : ' telegram-shell-collapsed'}`}>
    <header className="telegram-sidebar-header">
      <div className="brand"><span className="brand-icon"><Infinity size={21} aria-hidden="true" /></span> Limitless</div>
      <button className="icon-button telegram-sidebar-toggle" type="button" aria-expanded={sidebarOpen} aria-controls={sidebarId}
        aria-label={sidebarAction} title={sidebarAction}
        onClick={() => setSidebarOpen(open => !open)}>
        {sidebarOpen ? <PanelLeftClose size={18} aria-hidden="true" /> : <PanelLeftOpen size={18} aria-hidden="true" />}
      </button>
    </header>
    <nav aria-label="Quick navigation" className="telegram-shortcuts">
      {libraryLinks.map(({ shortcut, icon: Icon, current, open }) => <button key={shortcut} className="icon-button"
        type="button" aria-label={shortcut} title={shortcut} aria-current={current ? 'page' : undefined}
        disabled={navigationDisabled} onClick={open}><Icon size={19} aria-hidden="true" /></button>)}
      <button className="icon-button telegram-shortcut-device" type="button" aria-label="Open local library" title="Open local library"
        onClick={onBack}><HardDrive size={19} aria-hidden="true" /></button>
    </nav>
    <aside id={sidebarId} className="telegram-sidebar" hidden={!sidebarOpen}>
      <div className="telegram-sidebar-library">
        <h2 className="telegram-sidebar-label">Library</h2>
        <nav aria-label="Telegram library" className="telegram-sidebar-nav">
          {libraryLinks.map(({ label, icon: Icon, current, open }) => <button key={label} type="button"
            aria-current={current ? 'page' : undefined} disabled={navigationDisabled} onClick={open}>
            <Icon size={18} aria-hidden="true" /> {label}
          </button>)}
        </nav>
      </div>
      <div className="telegram-sidebar-account">
        <h2 className="telegram-sidebar-label">Preferences</h2>
        {themeToggle}
        <button type="button" onClick={onBack}><HardDrive size={18} aria-hidden="true" /> Local library</button>
        <button type="button" disabled={navigationDisabled} onClick={signOut}><LogOut size={18} aria-hidden="true" /> Sign out</button>
      </div>
    </aside>
    <div ref={contentPane} className="telegram-main" role="region" aria-label="Telegram content" tabIndex={0}>
    {canGoBack && <div className="saved-album-navigation">
      <button className="button saved-album-back" type="button" disabled={navigationDisabled} onClick={parent.open}
        aria-label={`Back to ${parent.key === 'home' ? 'all albums' : parent.name}`}>
        <ArrowLeft size={17} aria-hidden="true" /> Back
      </button>
      <nav className="saved-breadcrumbs" aria-label="Album path">
        <ol>
          {breadcrumbs.map((crumb, index) => <li key={crumb.key}>
            {index > 0 && <ChevronRight size={14} aria-hidden="true" />}
            <button type="button" disabled={navigationDisabled} onClick={crumb.open}>{crumb.name}</button>
          </li>)}
          <li aria-current="page"><ChevronRight size={14} aria-hidden="true" /><span>{currentAlbum}</span></li>
        </ol>
      </nav>
    </div>}
    <div className={`page-head saved-heading${canGoBack ? '' : ' telegram-home-heading'}`}>
      <div className="saved-heading-title">
        {canGoBack && <span className="saved-heading-icon">{cover ? <img className="album-cover-image" src={cover} alt="" /> : showAlbums || archiveChat ? <FolderOpen size={25} aria-hidden="true" /> : <Bookmark size={25} aria-hidden="true" />}</span>}
        <div>
          <span className="saved-origin"><Send size={14} aria-hidden="true" /> Telegram Production</span>
          <h1 ref={heading} tabIndex={-1}>{currentAlbum}</h1>
          {!showAlbums && <p>{items.length} loaded from {archiveChat ? chatDisplayTitle(archiveChat.title) : sourceDescription}</p>}
          {!showAlbums && currentPhotoCount && <p>{formatAlbumPhotos(currentPhotoCount)}</p>}
        </div>
      </div>
      <div className="saved-actions saved-workspace-actions" role="group" aria-label="Workspace actions">
        {!canGoBack && <button className="button primary saved-new-album" type="button" disabled={navigationDisabled}
          onClick={() => { setError(''); setCreatingAlbum(true) }}><Plus size={18} aria-hidden="true" /> New album</button>}
        {!sidebarOpen && <button className="button" type="button" disabled={navigationDisabled} onClick={() => setLinkedSearch(true)}>
          <Search size={17} aria-hidden="true" /> Search linked chats
        </button>}
        <button className="button" onClick={() => load()} disabled={Boolean(busy)}><RefreshCw size={17} aria-hidden="true" /> Refresh</button>
        <details className="account-actions"><summary className="button">Account</summary>
          <div><button className="button" onClick={() => load(true)} disabled={Boolean(busy)}>Reconnect</button></div>
        </details>
      </div>
    </div>
    {busy || notice ? <p className="feedback saved-feedback" role="status">{busy || notice}</p> : null}
    {error && !selected && !creatingAlbum && !confirmDelete && !imagesToDelete && <p className="error banner saved-feedback" role="alert">{error}</p>}
    {coverKey && <section className="album-management-panel" aria-label="Manage album">
      <h2>Manage album</h2>
      <div className="saved-actions">
        <button className="button" type="button" disabled={Boolean(busy || queue)} onClick={() => coverPicker.current?.click()}>
          <ImagePlus size={18} aria-hidden="true" /> {cover ? 'Change cover' : 'Add cover'}
        </button>
        <input ref={coverPicker} type="file" accept="image/*" aria-label="Album cover image" hidden onChange={event => {
          const file = event.currentTarget.files?.[0]
          event.currentTarget.value = ''
          if (file) changeCover(coverKey, file)
        }} />
        {cover && <button className="button" type="button" disabled={Boolean(busy || queue)} onClick={() => changeCover(coverKey)}>Remove cover</button>}
        {showAlbums && !insideArchive && album && <>
          <button className="button primary saved-add-photos" type="button" disabled={Boolean(busy) || Boolean(queue)}
            onClick={() => photoPicker.current?.click()}><ImagePlus size={18} aria-hidden="true" /> Add photos</button>
          <input ref={photoPicker} type="file" accept="image/*" aria-label="Photos to add" multiple hidden onChange={(event) => {
            stageFiles(event.currentTarget.files, album.id)
            event.currentTarget.value = ''
          }} />
        </>}
        {newAlbumParent && (showAlbums || archiveChat) && <button className="button"
          disabled={Boolean(busy) || Boolean(queue)} onClick={() => { setError(''); setCreatingAlbum(true) }}>
          <Plus size={18} aria-hidden="true" /> New child album
        </button>}
        <button className="button quiet" type="button" disabled={navigationDisabled}
          onClick={() => { setError(''); setConfirmDelete(true) }}>Move to Deleted albums</button>
      </div>
    </section>}
    {showAlbums && <TelegramAlbums album={album} folders={folders} albumIds={albumIds} groups={groups} covers={covers} photoCounts={photoCounts} showingPhotos={albumPhotos || Boolean(queue)}
      archived={archivedChats} archiveStatus={archiveStatus} archivePath={archivePath}
      onFolder={name => openArchive([...archivePath, name])} onArchive={chat => openArchive(archivePath, chat)}
      onFindArchive={(anchor, path, chat) => openArchive(path, chat, anchor)}
      busy={Boolean(busy) || Boolean(queue)} onAlbum={openAlbums} onChat={changeSource} />}
    {!canGoBack && deletedAlbums.length > 0 && <details className="saved-card">
      <summary>Deleted albums</summary>
      <ul className="saved-subgroup-list">
        {deletedAlbums.map(item => <li key={item.key}><span>{item.label}</span>
          <button className="button" type="button" disabled={navigationDisabled}
            aria-label={`Restore ${item.label}`} onClick={() => void updateDeletedAlbum(item, false)}>Restore</button>
        </li>)}
      </ul>
    </details>}
    {!showAlbums && !archiveChat && archivedByAlbum.size > 0 && <div className="saved-tools saved-source">
      <label htmlFor="telegram-chat">Telegram chat</label>
      <select id="telegram-chat" value={sourceId} disabled={Boolean(busy) || Boolean(queue)} onChange={(event) => changeSource(event.currentTarget.value)}>
        <option value="">Saved Messages</option>
        {folders.map((folder) => {
          const archived = archivedByAlbum.get(folder.id)
          return archived && <optgroup key={folder.id} label={paths.get(folder.id)}>
            {archived.map((group) => <option key={group.id} value={group.id}>{group.name}</option>)}
          </optgroup>
        })}
      </select>
    </div>}
    {!archiveChat && (!showAlbums || job) && <section className="saved-card saved-transfer" aria-label={`Upload to ${sourceName}`}>
      <div className="saved-transfer-title">
        <span className="saved-transfer-icon"><FileUp size={21} aria-hidden="true" /></span>
        <div>
          <h2>{job?.state === 'ready' ? 'Review upload' : job?.name ?? 'Send files'}</h2>
          <p>{job ? formatSize(job.file.size) + (job.state === 'sending' && queue?.progress === 100 ? ' · Waiting for Telegram to confirm' : '')
            : `Choose files to send to ${sourceName}.`}</p>
          {job?.state === 'ready' && queue?.photoAlbumId && !queue.source &&
            <p>Sending sets up a private Telegram chat in Archived Chats for this album if needed.</p>}
          {possibleDuplicate && <p role="status">{multipleUploads
            ? 'Possible duplicates. Some files share a name and size with another selected file or a loaded file in this chat.'
            : 'Possible duplicate. A loaded file in this chat has the same name and size.'}</p>}
        </div>
      </div>
      {!queue?.photoAlbumId && <input ref={picker} type="file" multiple hidden onChange={(event) => {
        stageFiles(event.currentTarget.files)
        event.currentTarget.value = ''
      }} />}
      {!multipleUploads && job?.state === 'ready' && <UploadFilename job={job} label="Filename"
        disabled={Boolean(busy)} onChange={(name) => renameUpload(0, name)} />}
      {!queue || !job ? <button className="button primary" onClick={() => picker.current?.click()} disabled={Boolean(busy)}><FileUp size={17} /> Choose files</button>
        : job.state === 'sending' ? <div className="saved-progress">
          <progress aria-label="Upload progress" max={100} value={queue.progress} />
          {uploaded > 0 && uploaded < job.file.size &&
            <button className="button" onClick={() => sendAbort.current?.abort(pausedUpload)}>Pause upload</button>}
          <button className="button" onClick={() => sendAbort.current?.abort()}>Cancel upload</button>
        </div> : <div className="saved-actions">
          {job.state === 'ready' && <button className="button primary" disabled={Boolean(busy) || invalidUploadName} onClick={() => sendFiles(queue.index)}>
            {multipleUploads ? `Send ${queue.jobs.length} files${possibleDuplicate ? ' anyway' : ''} to` : possibleDuplicate ? 'Send anyway to' : 'Send to'} {sourceName}
          </button>}
          {job.state === 'ready' && <button className="button" disabled={Boolean(busy)}
            onClick={() => (queue.photoAlbumId ? photoPicker : picker).current?.click()}>{queue.photoAlbumId ? 'Add more photos' : 'Add more files'}</button>}
          {['paused', 'failed', 'cancelled'].includes(job.state) && <button className="button primary" disabled={Boolean(busy) || invalidUploadName} onClick={() => sendFiles(queue.index)}>
            {uploaded ? 'Resume upload' : 'Retry same transfer'}
          </button>}
          {job.state === 'uncertain' && queue.index + 1 < queue.jobs.length &&
            <button className="button primary" disabled={Boolean(busy) || invalidUploadName} onClick={() => sendFiles(queue.index + 1)}>Continue with remaining files</button>}
          <button className="button" disabled={Boolean(busy)} onClick={() => {
            setQueue(undefined); setError(''); setNotice('')
          }}>{job.state === 'confirmed' ? 'Done' : 'Dismiss'}</button>
        </div>}
      {multipleUploads && queue && <details className="saved-upload-queue" open={job?.state === 'ready'}>
        <summary>{queue.jobs.filter((item) => item.state === 'confirmed').length} of {queue.jobs.length} files confirmed</summary>
        <ol>
          {queue.jobs.map((item, index) => <li key={`${item.id.low}:${item.id.high}`}>
            {item.state === 'ready' && <div className="saved-upload-row">
              <UploadFilename job={item} label={`Filename for ${item.file.name}`}
                disabled={Boolean(busy)} onChange={(name) => renameUpload(index, name)} />
              {job?.state === 'ready' && <button className="button" disabled={Boolean(busy)}
                aria-label={`Remove ${uploadName(item) || item.file.name} from upload`} onClick={() => removeUpload(item.id)}>Remove</button>}
            </div>}
            {item.state === 'ready' ? '' : `${item.name} · `}{formatSize(item.file.size)} · {uploadStateLabel[item.state]}
          </li>)}
        </ol>
      </details>}
    </section>}

    {!browsingAlbums && <>
    {albumPhotos && <h2 className="saved-photo-heading">Photos</h2>}
    {client && <MediaGallery files={media} busy={Boolean(busy)} selection={batch} albumLayouts={Boolean(album || archiveChat || sourcePeer)}
      onOpen={openFile} onFavorite={favorite} loadOlderPhotos={offset ? fillPhotoPage : undefined}
      renderThumbnail={file => <SavedThumbnail session={client} file={file} />}
      renderToolbar={layoutControl => <section className="album-tools-panel" aria-label={coverKey ? 'Album tools' : 'Saved Messages tools'}>
        <h2><SlidersHorizontal size={17} aria-hidden="true" /> {coverKey ? 'Album tools' : 'Saved Messages tools'}</h2>
        <div className="saved-tools saved-filters">
          <div className="search saved-search">
            <Search size={19} aria-hidden="true" />
            <input type="search" placeholder={coverKey ? "Search this album" : "Search Saved Messages"} aria-label={`Search ${sourceName}`} value={search} onChange={(event) => setSearch(event.currentTarget.value)} />
            {search && <button className="icon-button" aria-label="Clear loaded-file search" onClick={() => setSearch('')}><X size={17} aria-hidden="true" /></button>}
          </div>
          <label>Show <select aria-label="Filter by album or favorites" value={filter} onChange={(event) => setFilter(event.currentTarget.value)}>
            <option value="all">All files</option><option value="favorites">Favorites</option>
            {[...paths].map(([id, path]) => <option key={id} value={id}>{path}</option>)}
          </select></label>
          {tags.length > 0 && <label>Tag <select aria-label="Filter by tag" value={tagFilter} onChange={(event) => setTagFilter(event.currentTarget.value)}>
            <option value="">All tags</option>
            {tags.map((tag) => <option key={tag}>{tag}</option>)}
          </select></label>}
          {!batch && <button className="button" disabled={Boolean(busy) || !visible.length}
            onClick={() => { setSelectingImages(false); setBatch(new Set()) }}>Select files</button>}
          {!batch && visibleImages.length > 0 && <button className="button" type="button"
            disabled={navigationDisabled} onClick={() => { setSelectingImages(true); setBatch(new Set()) }}>Select images</button>}
          {layoutControl}
        </div>
        {imageBatch && <ImageSelectionActions telegram count={selectedImages.length} busy={Boolean(busy)}
          onDelete={() => askToDeleteImages(selectedImages)} onDone={() => setBatch(undefined)}
          zip={<BatchDownload files={selectedImages} session={client} disabled={Boolean(busy)} zipOnly />} />}
        {batch && !imageBatch && <BatchActions count={batch.size} hasVisibleFiles={visible.length > 0} paths={paths} busy={Boolean(busy)}
          download={<BatchDownload files={files.filter((file) => batch.has(file.id))} session={client} disabled={Boolean(busy)} />}
          onAll={() => setBatch(new Set([...batch, ...visible.map((file) => file.id)]))} onDone={() => setBatch(undefined)}
          onMove={(folderId) => organize([...batch], (record) => ({ ...record, folderId }))}
          onFavorite={() => organize([...batch], (record) => ({ ...record, favorite: true }))}
          onTag={(input) => organize([...batch], (record) => ({ ...record, tags: parseTags([...(record.tags ?? []), input].join(',')) }))} />}
      </section>} />}
    {documents.length > 0 && <section className="documents saved-documents">
      {media.length > 0 && <h2>Other files</h2>}
      <FileList files={documents} folders={folders} busy={Boolean(busy)} selection={batch} onOpen={openFile} onFavorite={favorite} />
    </section>}
    {visible.length === 0 && <div className="empty">
      <span className="empty-icon"><Images size={25} aria-hidden="true" /></span>
      <h2>{term || tagFilter || filter !== 'all' ? 'No matching files' : albumPhotos ? 'No photos on this page' : 'No files on this page'}</h2>
      {term || tagFilter || filter !== 'all'
        ? <button className="button" onClick={() => { setSearch(''); setFilter('all'); setTagFilter('') }}>Clear filters</button>
        : <p>{offset ? 'Older messages may contain more files.' : archiveChat ? 'Refresh to check for files added in Telegram.' : albumPhotos ? 'Choose Add photos to upload here.' : 'Choose files above to add the first attachment to this chat.'}</p>}
    </div>}
    {offset && <button className="button saved-load" disabled={Boolean(busy)} onClick={loadMore}>Load older messages</button>}
    </>}
    {!insideArchive && <div className="saved-management" role="group" aria-label="Workspace settings">
      <SubgroupSettings folders={folders} preferredAlbumId={showAlbums ? album?.id : undefined}
        groups={groups} disabled={Boolean(busy)} onAdd={addSubgroup} onRetry={retrySubgroupSetup} />
      <IndexBackup draft={backup} busy={Boolean(busy)} onExport={exportBackup} onChoose={chooseBackup}
        onRestore={restoreBackup} onCancel={() => setBackup(undefined)} onCheck={browsingAlbums ? undefined : checkIndexedFiles} hasRetry={Boolean(encryptedUpload)}
        onSaveEncrypted={saveEncrypted} onLoadEncrypted={loadEncrypted} onRetryEncrypted={retryEncrypted}
        onDiscardEncrypted={() => setEncryptedUpload(undefined)} />
    </div>}
    {linkedSearch && client && <LinkedSearch session={client} groups={groups} hidden={Boolean(linkedSelection)}
      onOpen={(match) => { setError(''); setLinkedSelection(match) }} onClose={() => setLinkedSearch(false)} />}
    {creatingAlbum && <FolderForm parentName={newAlbumParent} busy={Boolean(busy)} error={error} onCreate={createAlbum}
      onClose={() => { if (!pending.current) { setCreatingAlbum(false); setError('') } }} />}
    {confirmDelete && coverKey && <Modal title={`Move ${currentAlbum} to Deleted albums?`}
      onClose={() => { if (!pending.current) { setConfirmDelete(false); setError('') } }}>
      <div className="dialog-body">
        <p>This moves the album and its contents to Deleted albums in Limitless. You can restore them from the Albums home. Telegram keeps the original files and chats.</p>
        {error && <p className="error" role="alert">{error}</p>}
        <div className="dialog-actions">
          <button className="button" type="button" data-initial-focus disabled={Boolean(busy)} onClick={() => { setConfirmDelete(false); setError('') }}>Cancel</button>
          <button className="button danger" type="button" disabled={Boolean(busy)}
            onClick={() => void updateDeletedAlbum({ key: coverKey, label: [...breadcrumbs.slice(1).map(crumb => crumb.name), currentAlbum].join(' / ') }, true)}>Move album</button>
        </div>
      </div>
    </Modal>}
    {selected && client && <SavedDetails key={selected.id} file={selected} folders={folders} session={client} sourceName={linkedSelection?.chat.title ?? sourceName}
      organizing={Boolean(busy)} organizeError={error} navigationMessage={photoNavigationMessage}
      onClose={() => { photoPageRequest.current?.abort(); setPhotoNavigationMessage(''); setSelection(undefined); setLinkedSelection(undefined); setError('') }}
      onPrevious={previousPhoto ? () => openFile(previousPhoto) : undefined}
      onNext={nextPhoto ? () => openFile(nextPhoto) : photoIndex >= 0 && offset ? openOlderPhoto : undefined}
      onFavorite={() => organize([selected.id], (record) => ({ ...record, favorite: !record.favorite }), selectedDefaultFolder)}
      onDelete={() => askToDeleteImages([selected])}
      onMove={(folderId) => organize([selected.id], (record) => ({ ...record, folderId }), selectedDefaultFolder)}
      onTags={(input) => organize([selected.id], (record) => ({ ...record, tags: parseTags(input) }), selectedDefaultFolder)} />}
    {imagesToDelete && imagesToDelete.length > 0 && <DeleteImagesDialog telegram names={imagesToDelete.map(file => file.name)}
      busy={Boolean(busy)} error={error} onConfirm={deleteSelectedImages} onClose={closeImageDeletion} />}
    </div>
  </main>
}

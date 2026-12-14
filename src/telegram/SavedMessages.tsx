import { useEffect, useId, useMemo, useRef, useState, type FormEvent } from 'react'
import parsePhoneNumber, { getCountries, getCountryCallingCode, type CountryCode } from 'libphonenumber-js/min'
import { ArrowLeft, ArrowRight, Bookmark, ChevronRight, FileUp, FolderOpen, HardDrive, ImagePlus, Images, Infinity, LockKeyhole, LogOut, Moon, PanelLeftClose, PanelLeftOpen, Plus, RefreshCw, Search, Send, SlidersHorizontal, X } from 'lucide-react'
import { AlbumChangeDialog, DeleteImagesDialog, FolderForm, ImageSelectionActions, Modal, usePhotoRotations } from '../components'
import { FileList, MediaGallery } from '../Gallery'
import { LockedAlbum, useAlbumLocks } from '../AlbumLock'
import { deviceName, nativeDevice, importDeviceSetup, isAndroidApp, isNativeApp, type DeviceStatus } from '../native-device'
import { fileKind, folderPaths, folderSegments, formatSize, isMedia, photoMime, videoMime, type Folder, type Theme } from '../library'
import { albumChatCoverKey, albumPathCoverKey, albumEditError, claimImageCopy, clearImageCopy, createTelegramAlbum, addTelegramSubgroup, editFolder, editTelegramSubgroup, ensureTelegramAlbumPath, finishImageMove, moveAlbumPath, readImageCopy, rememberImageCopy, readTelegramIndex, readTelegramMetadata, readTelegramSubgroups, saveTelegramCover, setTelegramAlbumDeleted, telegramMessageLocation,
  readAlbumCovers, readSavedUpload, saveUploadBatch, takeSavedUpload, updateTelegramMetadata,
  type DeletedTelegramAlbum, type TelegramMetadata, type TelegramSubgroup } from '../storage'
import { codeInstructions, describeFailure, isExpiredTelegramSession, TelegramError, type CodeChallenge } from './connection'
import { withUploadCooldown } from './upload-cooldown'
import type { SavedUploadBatch } from './upload-draft'
import { createSavedSession, groupCreationRejected, isDuplicateUpload, newUploadId, UploadConfirmationPending, type HistoryOffset, type SavedFile, type SavedSession, type StagedUpload, type UploadCheckpoint, type UploadId } from './saved-client'
import { SavedDetails, SavedThumbnail, SavedVideoHover } from './SavedDetails'
import { BatchDownload } from './BatchDownload'
import { LinkedSearch, type LinkedSearchMatch } from './LinkedSearch'
import { BatchActions, IndexBackup } from './SavedOrganization'
import { SubgroupSettings } from './SubgroupSettings'
import { TelegramAlbums } from './TelegramAlbums'
import { albumLabel, chatDisplayTitle, telegramAlbumPath } from './album-title'
import { albumDestinations, isAlbumPath, type AlbumDestination } from './album-destinations'
import { albumsHome, currentAlbumRoute, forgetAlbumRoute, recordAlbumRoute, type AlbumRoute } from './album-history'
import { makeAlbumCover } from './album-cover'
import { syncAlbumCovers } from './cover-sync'
import { formatAlbumPhotos } from './album-photo-counts'
import { useTelegramPhotoCounts } from './useTelegramPhotoCounts'
import type { ArchivedChat } from './saved-client'
import { albumPhotoChat, checkChatTitle, setUpAlbumPhotos, setUpSubgroup } from './subgroups'
import { parseTags } from './index-backup'
import { useOrganizationBackup } from './useOrganizationBackup'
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
  checkpoint?: UploadCheckpoint
  state: 'ready' | 'sending' | 'paused' | 'failed' | 'cancelled' | 'confirmed' | 'uncertain'
}
type UploadQueue = { jobs: Job[]; index: number; progress: number; waitUntil?: number; source: Parameters<SavedSession['createUpload']>[2]; mediaAlbumPath?: string[]; priorCount?: number; priorConfirmed?: number }

const pausedUpload = new DOMException('Upload paused', 'AbortError')
const savedUpload = new DOMException('Upload saved for later', 'AbortError')
const deferredCoverUpload = new DOMException('Cover sync deferred while files upload', 'AbortError')
const uploadStateLabel: Record<Job['state'], string> = {
  ready: 'Waiting', sending: 'Sending', paused: 'Paused', failed: 'Retry needed',
  cancelled: 'Cancelled', confirmed: 'Confirmed', uncertain: 'Check in Telegram',
}

function UploadCooldown({ deadline }: { deadline: number }) {
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000)
    return () => window.clearInterval(timer)
  }, [])
  const seconds = Math.max(0, Math.ceil((deadline - now) / 1000))
  const remaining = seconds >= 60 ? `${Math.floor(seconds / 60)}m ${seconds % 60}s` : `${seconds}s`
  return <p className="file-meta">Telegram rate-limited this batch. Resuming in <span aria-live="off">{remaining}</span>.</p>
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
  const uploadCooldown = useRef({ until: 0 })
  const coverSyncDeferred = useRef(false)
  const photoPageRequest = useRef<AbortController | null>(null)
  const picker = useRef<HTMLInputElement>(null)
  const mediaPicker = useRef<HTMLInputElement>(null)
  const coverPicker = useRef<HTMLInputElement>(null)
  const [covers, setCovers] = useState(new Map<string, string>())
  const [coverSyncFailure, setCoverSyncFailure] = useState('')
  const coverSyncTask = useRef<Promise<boolean>>(Promise.resolve(true))
  const coverSyncAbort = useRef<AbortController | undefined>(undefined)
  const heading = useRef<HTMLHeadingElement>(null)
  const contentPane = useRef<HTMLDivElement>(null)
  const answerField = useRef<HTMLInputElement>(null)
  const [connected, setConnected] = useState(false)
  const albumLocks = useAlbumLocks(connected ? `telegram:${session.current?.accountId}` : undefined)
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
  const [savedBatch, setSavedBatch] = useState<SavedUploadBatch>()
  const [selection, setSelection] = useState<string>()
  const [photoNavigationMessage, setPhotoNavigationMessage] = useState('')
  const { rotations, rotate } = usePhotoRotations()
  const [linkedSearch, setLinkedSearch] = useState(false)
  const [linkedSelection, setLinkedSelection] = useState<{ file: SavedFile; chat: Pick<LinkedSearchMatch['chat'], 'title' | 'albumId'> }>()
  const [discoveredChats, setArchivedChats] = useState<ArchivedChat[]>([])
  const [deletedAlbums, setDeletedAlbums] = useState<DeletedTelegramAlbum[]>([])
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [archiveStatus, setArchiveStatus] = useState('')
  const [archiveReady, setArchiveReady] = useState(false)
  const [routeToOpen, setRouteToOpen] = useState<AlbumRoute>()
  const [archiveRevision, setArchiveRevision] = useState(0)
  const [archiveChat, setArchiveChat] = useState<ArchivedChat>()
  const [archivePath, setArchivePath] = useState<string[]>([])
  const insideArchive = Boolean(archiveChat || archivePath.length)
  const [batch, setBatch] = useState<Set<string>>()
  const [selectingImages, setSelectingImages] = useState(false)
  const [imagesToDelete, setImagesToDelete] = useState<SavedFile[]>()
  const [albumChange, setAlbumChange] = useState<'rename' | 'move' | 'images'>()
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
  const destinations = useMemo(() => albumDestinations(folders, groups, archivedChats), [folders, groups, archivedChats])
  const albumPaths = useMemo(() => folderSegments(folders), [folders])
  const source = groups.find((group) => group.id === sourceId && group.state === 'archived')
  const album = folders.find((folder) => folder.id === albumId)
  const albumPhotos = source?.purpose === 'album-photos'
  const sourceName = queue?.mediaAlbumPath?.at(-1) ?? (archiveChat ? telegramAlbumPath(archiveChat.title).at(-1)!
    : albumPhotos ? album?.name ?? 'Album media' : source?.name ?? 'Saved Messages')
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
      setArchiveReady(true)
      setArchiveStatus('')
    }).catch(reason => {
      if (!request.signal.aborted) setArchiveStatus(rpcFailure(reason, 'Could not read Archived Chats. Choose Refresh to try again.'))
    })
    return () => request.abort()
  }, [connected, archiveRevision])

  useEffect(() => {
    const client = session.current
    if (!connected || !client) return
    const read = () => setRouteToOpen(currentAlbumRoute(client.accountId))
    read()
    window.addEventListener('popstate', read)
    return () => window.removeEventListener('popstate', read)
  }, [connected])

  useEffect(() => {
    const client = session.current
    if (!routeToOpen || !connected || !client || pending.current || queue) return
    if (routeToOpen.kind === 'archive' && !archiveReady) return
    setRouteToOpen(undefined)
    setConfirmDelete(false)
    setImagesToDelete(undefined)
    setAlbumChange(undefined)
    setCreatingAlbum(false)
    setLinkedSearch(false)
    setLinkedSelection(undefined)
    const fallback = () => {
      recordAlbumRoute(client.accountId, albumsHome, true)
      openAlbums(null, false)
    }
    if (routeToOpen.kind === 'chat') {
      if (routeToOpen.sourceId && !groups.some(group => group.id === routeToOpen.sourceId && group.state === 'archived')) fallback()
      else changeSource(routeToOpen.sourceId, false)
      return
    }
    const { albumId: targetId } = routeToOpen
    if (targetId && !folders.some(folder => folder.id === targetId)) { fallback(); return }
    if (routeToOpen.kind === 'albums') {
      if (targetId === null && albumId === null && !insideArchive && sourceId === undefined) return
      openAlbums(targetId, false)
      return
    }
    const { path, chatId } = routeToOpen
    const chat = archivedChats.find(item => item.chatId === chatId)
    const prefix = [...(targetId ? folderSegments(folders).get(targetId) ?? [] : []), ...path].map(albumLabel)
    const branchExists = chatId === undefined && archivedChats.some(item => {
      const names = telegramAlbumPath(item.title)
      return prefix.every((name, index) => name === names[index])
    })
    if (chat || branchExists) openArchive(path, chat, targetId, false)
    else fallback()
  })

  const organizationBackup = useOrganizationBackup({ session, run, refreshOrganization: async account => {
    const index = await refreshOrganization(account)
    const client = session.current
    if (client?.accountId === account) void syncCovers(client)
    return index
  }, setNotice })
  const { photoCounts, refreshPhotoCounts } = useTelegramPhotoCounts(session, connected, archivedChats, groups)

  useEffect(() => {
    alive.current = true
    return () => {
      alive.current = false
      sendAbort.current?.abort()
      photoPageRequest.current?.abort()
      coverSyncAbort.current?.abort()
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

  function syncCovers(client: SavedSession) {
    const previous = coverSyncTask.current
    const task = previous.then(async () => {
      if (!alive.current || session.current !== client) return false
      if (sendAbort.current || Date.now() < uploadCooldown.current.until) {
        coverSyncDeferred.current = true
        return false
      }
      coverSyncDeferred.current = false
      const controller = new AbortController()
      coverSyncAbort.current = controller
      const timeout = setTimeout(() => controller.abort(new DOMException('Cover sync timed out.', 'TimeoutError')), 120000)
      let failure = ''
      try {
        try {
          await syncAlbumCovers(client, controller.signal)
        } catch (reason) {
          if (controller.signal.reason === deferredCoverUpload) return false
          failure = rpcFailure(reason, 'Couldn’t sync album covers with Telegram.')
        }
        const updated = await readAlbumCovers(client.accountId)
        if (alive.current && session.current === client) {
          setCovers(new Map(updated.map(({ key, image }) => [key, image])))
          setCoverSyncFailure(failure)
        }
        return !failure
      } catch {
        if (alive.current && session.current === client) setCoverSyncFailure('Couldn’t read album covers from this device.')
        return false
      } finally {
        clearTimeout(timeout)
        if (coverSyncAbort.current === controller) coverSyncAbort.current = undefined
      }
    })
    coverSyncTask.current = task
    return task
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
      const batch = await readSavedUpload(client.accountId).catch(() => {
        setError('Couldn’t read saved uploads from this device.')
        return undefined
      })
      if (alive.current && session.current === client) {
        setSavedBatch(batch)
        uploadCooldown.current.until = Math.max(uploadCooldown.current.until, batch?.waitUntil ?? 0)
      }
      void syncCovers(client)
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
    albumLocks.clear()
    uploadCooldown.current.until = 0
    coverSyncDeferred.current = false
    coverSyncAbort.current?.abort()
    setCoverSyncFailure('')
    forgetAlbumRoute()
    setRouteToOpen(undefined)
    setAlbumChange(undefined)
    setArchiveChat(undefined)
    setArchivePath([])
    setArchivedChats([])
    refreshPhotoCounts()
    setArchiveStatus('')
    setArchiveReady(false)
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
    organizationBackup.reset()
    setQueue(undefined)
    setSavedBatch(undefined)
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
      void syncCovers(client)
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

  function pathFor(id: string | null | undefined) {
    return id ? (albumPaths.get(id) ?? []).map(albumLabel) : []
  }

  function lockKeys(path: string[], chatId?: number) {
    const keys = path.map((_, index) => albumPathCoverKey(path.slice(0, index + 1)))
    if (chatId !== undefined) keys.push(albumChatCoverKey(chatId))
    return keys
  }

  function groupLockKeys(group: TelegramSubgroup) {
    const path = pathFor(group.albumId)
    if (group.purpose !== 'album-photos') path.push(albumLabel(group.name))
    return lockKeys(path, group.state === 'archived' ? group.peer.chatId : undefined)
  }

  function openAlbums(id: string | null, track = true) {
    if (pending.current || queue) return
    const photos = albumPhotoChat(groups, id)
    const keys = lockKeys(pathFor(id), photos?.state === 'archived' ? photos.peer.chatId : undefined)
    if (albumLocks.blocked(keys)) {
      albumLocks.request(keys, () => openAlbums(id, track))
      return
    }
    albumLocks.clear(keys)
    navigateAlbum(id)
    const client = session.current
    if (client && track) recordAlbumRoute(client.accountId, { kind: 'albums', albumId: id })
    if (client && photos?.state === 'archived') {
      void run('Loading album photos…', 'Could not load album photos. Try refreshing.', async () => {
        await refresh(client, photos.peer)
        setSourceId(photos.id)
      })
    }
  }

  function openArchive(path: string[], chat?: ArchivedChat, anchor = albumId, track = true) {
    if (pending.current || queue) return
    if (!path.length && !chat) { openAlbums(anchor, track); return }
    const keys = lockKeys(chat ? telegramAlbumPath(chat.title) : [...pathFor(anchor), ...path], chat?.chatId)
    if (albumLocks.blocked(keys)) {
      albumLocks.request(keys, () => openArchive(path, chat, anchor, track))
      return
    }
    albumLocks.clear(keys)
    navigateAlbum(anchor)
    setArchivePath(path)
    setArchiveChat(chat)
    const client = session.current
    if (client && track) recordAlbumRoute(client.accountId, { kind: 'archive', albumId: anchor, path, chatId: chat?.chatId })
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
      setNotice(image ? 'Album cover saved.' : 'Album cover removed.')
      void syncCovers(client)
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
      recordAlbumRoute(client.accountId, { kind: 'albums', albumId: folder.id })
      navigateAlbum(folder.id)
    })
  }

  function changeSource(id: string, track = true) {
    const client = session.current
    if (!client || queue || id === sourceId) return
    const next = groups.find((group) => group.id === id)
    if (id && next?.state !== 'archived') return
    const keys = next ? groupLockKeys(next) : []
    if (albumLocks.blocked(keys)) {
      albumLocks.request(keys, () => changeSource(id, track))
      return
    }
    albumLocks.clear(keys)
    void run('Opening Telegram chat…', 'Could not open this Telegram chat.', async () => {
      await refresh(client, next?.state === 'archived' ? next.peer : null)
      if (track) recordAlbumRoute(client.accountId, { kind: 'chat', sourceId: id })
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

  function stageFiles(selectedFiles: FileList | null, mediaAlbumPath?: string[]) {
    if (!selectedFiles?.length || !session.current || pending.current || (queue && job?.state !== 'ready')) return
    setError('')
    setNotice('')
    const files = Array.from(selectedFiles).flatMap((file) => {
      if (!file.size) return []
      if (!mediaAlbumPath) return [file]
      const type = photoMime(file.name, file.type) ?? videoMime(file.name, file.type)
      if (!type) return []
      return [file.type === type ? file : new File([file], file.name, { type, lastModified: file.lastModified })]
    })
    if (files.length !== selectedFiles.length) {
      if (mediaAlbumPath) setError(files.length || queue ? 'Empty files and unsupported files were skipped.' : 'Choose a photo or video that contains data.')
      else setError(files.length || queue ? 'Empty files were excluded. Review the files before sending.' : 'Choose a file that contains data.')
    }
    if (files.length) {
      const jobs = files.map((file): Job => ({ id: newUploadId(), file, name: file.name, state: 'ready' }))
      setQueue((current) => current
        ? { ...current, jobs: [...current.jobs, ...jobs] }
        : { jobs, index: 0, progress: 0, source: archiveChat ?? sourcePeer, mediaAlbumPath })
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

  function uploadRoute(): AlbumRoute {
    if (archiveChat || archivePath.length) return { kind: 'archive', albumId, path: archivePath, chatId: archiveChat?.chatId }
    if (sourceId !== undefined && !albumPhotos) return { kind: 'chat', sourceId }
    return { kind: 'albums', albumId }
  }

  async function openSavedBatch(batch: SavedUploadBatch, discard = false) {
    const client = session.current
    if (!client || queue || pending.current) return
    if (!discard && JSON.stringify(uploadRoute()) !== JSON.stringify(batch.route)) {
      recordAlbumRoute(client.accountId, batch.route)
      setRouteToOpen(batch.route)
      return
    }
    let claimed: SavedUploadBatch | undefined
    await run(discard ? 'Removing saved upload…' : 'Loading saved upload…', 'Couldn’t open the saved upload on this device.', async () => {
      claimed = await takeSavedUpload(client.accountId, batch.id)
      setSavedBatch(undefined)
      if (!claimed) throw new TelegramError('This saved upload was already opened or removed in another tab.')
    })
    if (!claimed || discard || session.current !== client) return
    const restored: UploadQueue = {
      jobs: claimed.files.map(file => ({ ...file, state: 'ready' })),
      index: 0, progress: 0, source: claimed.source, mediaAlbumPath: claimed.mediaAlbumPath,
      priorCount: claimed.priorCount, priorConfirmed: claimed.priorConfirmed,
    }
    uploadCooldown.current.until = Math.max(uploadCooldown.current.until, claimed.waitUntil)
    setQueue(restored)
    sendFiles(0, restored)
  }

  function sendFiles(startIndex: number, batch = queue) {
    const client = session.current
    if (!client || !batch || !batch.jobs[startIndex] || pending.current ||
      batch.jobs.slice(startIndex).some((item) => item.state === 'ready' && uploadNameError(item))) return
    const controller = new AbortController()
    sendAbort.current = controller
    if (coverSyncAbort.current) {
      coverSyncDeferred.current = true
      coverSyncAbort.current.abort(deferredCoverUpload)
    }
    const jobs = [...batch.jobs]
    const { mediaAlbumPath, priorCount = 0, priorConfirmed = 0 } = batch
    const account = client.accountId
    let target = batch.source
    let route = uploadRoute()
    async function saveRemaining(index: number) {
      setBusy('Saving the remaining files on this device…')
      const snapshot: SavedUploadBatch = {
        id: crypto.randomUUID(), route, destination: sourceName, source: target, mediaAlbumPath,
        files: jobs.slice(index).map(item => ({
          id: item.id, name: uploadName(item), file: item.file, checkpoint: item.transfer?.checkpoint() ?? item.checkpoint,
        })),
        priorCount: priorCount + index,
        priorConfirmed: priorConfirmed + jobs.slice(0, index).filter(item => item.state === 'confirmed').length,
        waitUntil: uploadCooldown.current.until,
      }
      try {
        await saveUploadBatch(account, snapshot)
        setSavedBatch(snapshot)
        setQueue(undefined)
        setNotice('Upload saved on this device. You can close Limitless and resume later.')
      } catch (reason) {
        setError(reason instanceof DOMException && reason.name === 'QuotaExceededError'
          ? 'This device ran out of storage while saving the upload. The batch is still here.'
          : 'Couldn’t save the upload on this device. The batch is still here.')
      }
    }
    function withTelegramCooldown<T>(work: () => Promise<T>) {
      return withUploadCooldown(uploadCooldown.current, controller.signal, work, waitUntil => {
        setQueue(current => current && { ...current, waitUntil })
      })
    }
    void run(`Sending to ${sourceName}…`, 'Could not send the file. Retry the same transfer after checking your connection.', async () => {
      let changedChatId: number | undefined
      try {
        if (mediaAlbumPath && !target) {
          setBusy('Preparing the album’s Telegram chat…')
          const folder = await ensureTelegramAlbumPath(client.accountId, mediaAlbumPath)
          const photos = await withTelegramCooldown(() => setUpAlbumPhotos(client, folder.id, mediaAlbumPath))
            .finally(() => refreshOrganization(client.accountId))
          if (insideArchive || albumId !== folder.id) {
            navigateAlbum(folder.id)
            route = { kind: 'albums', albumId: folder.id }
            recordAlbumRoute(client.accountId, route)
          }
          target = photos.peer
          await withTelegramCooldown(() => refresh(client, photos.peer))
          setSourceId(photos.id)
          setBusy(`Sending to ${sourceName}…`)
        }
        for (let index = startIndex; index < jobs.length; index++) {
          const item = jobs[index]
          const name = uploadName(item)
          const transfer = item.transfer ?? client.createUpload(
            item.file.name === name ? item.file : new File([item.file], name, { type: item.file.type, lastModified: item.file.lastModified }),
            item.id, target, item.checkpoint,
          )
          function update(state: Job['state'], progress = 0) {
            jobs[index] = { ...item, name, transfer, state }
            setQueue({ ...batch, jobs: [...jobs], index, progress, source: target, waitUntil: undefined })
          }
          update('sending', Math.floor(100 * transfer.uploaded / item.file.size))
          try {
            controller.signal.throwIfAborted()
            const file = await withTelegramCooldown(() => transfer.run(controller.signal, (sent, total) => {
              if (controller.signal.aborted || total <= 0) return
              setQueue((current) => current?.index === index && current.jobs[index].state === 'sending'
                ? { ...current, progress: Math.min(100, Math.floor(sent * 100 / total)) } : current)
            }))
            setFiles((current) => mergeFiles(current, [file]))
            if (target && fileKind(file) === 'image') changedChatId = target.chatId
            update('confirmed', 100)
            setSearch('')
            setFilter('all')
            setTagFilter('')
            if (jobs.length === 1) setNotice(`Telegram confirmed ${file.name} in ${sourceName} (#${file.messageId}).`)
          } catch (reason) {
            if (isDuplicateUpload(reason) || reason instanceof UploadConfirmationPending) {
              update('uncertain')
              setNotice(reason instanceof UploadConfirmationPending ? reason.message
                : 'Telegram has already seen this upload ID. Refresh the current chat to check for the file.')
            } else if (controller.signal.aborted) {
              if (controller.signal.reason === savedUpload) {
                update('paused')
                await saveRemaining(index)
              } else if (controller.signal.reason === pausedUpload) {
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
        const total = priorCount + jobs.length
        if (total > 1) {
          const confirmed = priorConfirmed + jobs.filter((item) => item.state === 'confirmed').length
          setNotice(`Telegram confirmed ${confirmed} of ${total} files in ${sourceName}.${confirmed < total ? ' Refresh the current chat to check the remaining files.' : ''}`)
        }
      } catch (reason) {
        if (!controller.signal.aborted) throw reason
        setQueue(current => current && { ...current, waitUntil: undefined })
        if (controller.signal.reason === savedUpload) await saveRemaining(startIndex)
        else setNotice(controller.signal.reason === pausedUpload ? 'Upload paused. You can resume this transfer.' : 'Transfer cancelled locally.')
      } finally {
        sendAbort.current = null
        if (changedChatId !== undefined && session.current === client) refreshPhotoCounts(new Set([changedChatId]))
        if (coverSyncDeferred.current && session.current === client && Date.now() >= uploadCooldown.current.until) void syncCovers(client)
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
  const currentLockKeys = archiveChat ? lockKeys(telegramAlbumPath(archiveChat.title), archiveChat.chatId)
    : source ? groupLockKeys(source) : lockKeys([...pathFor(albumId), ...archivePath])
  const linkedGroups = groups.filter(group => !albumLocks.has(groupLockKeys(group)))
  const allowLinkedMatch = (file: SavedFile, folderId: string | null) => {
    if (file.source && !linkedGroups.some(group => group.state === 'archived' && group.peer.chatId === file.source?.chatId)) return false
    return !albumLocks.has(lockKeys(pathFor(byId.get(file.id)?.folderId ?? folderId)))
  }
  const items = files.map(withMetadata).filter(file => {
    const keys = lockKeys(pathFor(file.folderId))
    return archiveChat || sourcePeer ? !albumLocks.blocked(keys) : !albumLocks.has(keys)
  })
  const selected = linkedSelection
    ? allowLinkedMatch(linkedSelection.file, linkedSelection.chat.albumId)
      ? { ...linkedSelection.file, folderId: linkedSelection.chat.albumId, ...byId.get(linkedSelection.file.id) } : undefined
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
  const selectedImages = imageBatch ? items.filter(file => batch.has(file.id) && fileKind(file) === 'image') : []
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

  async function appendOlderMedia(through: number, signal: AbortSignal, imagesOnly: boolean) {
    let matches = imagesOnly ? visibleImages : media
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
      matches = loaded.map(withMetadata).filter(file =>
        matchesFilters(file) && (imagesOnly ? fileKind(file) === 'image' : isMedia(file)))
      setFiles(loaded)
      cursor = page.next
      setOffset(cursor)
    }
    return matches
  }

  async function fillMediaPage(through: number, inPhotoTimeline = false) {
    const imagesOnly = inPhotoTimeline || Boolean(imageBatch)
    let found = imagesOnly ? visibleImages.length : media.length
    if (!offset || pending.current) return found
    const request = new AbortController()
    photoPageRequest.current = request
    if (inPhotoTimeline) setPhotoNavigationMessage('Loading older photos…')
    await run(imagesOnly ? 'Loading older photos…' : 'Loading older media…', 'Could not load older items. Try again.', async () => {
      try {
        found = (await appendOlderMedia(through, request.signal, imagesOnly)).length
        if (inPhotoTimeline) setPhotoNavigationMessage(found > visibleImages.length ? '' : 'No older photos in this view.')
      } catch (reason) {
        if (!request.signal.aborted) {
          if (inPhotoTimeline) setPhotoNavigationMessage('Could not load older photos. Try again.')
          throw reason
        }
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
        const older = await appendOlderMedia(photoIndex + 2, request.signal, true)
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

  const reconnecting = Boolean(sharedLogin && !sharedEnded)
  if (!connected) return <main className="saved-workspace sign-in-workspace">
    {navigation}
    <div className="sign-in-layout">
      <section className={`sign-in-panel${reconnecting ? ' sign-in-panel-reconnect' : ''}`} aria-labelledby="sign-in-title">
        <div className="sign-in-heading">
          <span className="sign-in-service-icon"><Send size={22} aria-hidden="true" /></span>
          <h1 id="sign-in-title">{reconnecting ? restoring ? 'Opening your albums' : 'Reconnect to Limitless' : 'Sign in to Limitless'}</h1>
        </div>
        {busy || notice ? <p className="feedback saved-feedback" role="status">{busy || notice}</p> : null}
        {error && <p className="error banner saved-feedback" role="alert">{error}</p>}
        {reconnecting ? <div className="saved-auth">
          {restoring ? <div className="sign-in-progress" role="status" aria-label="Reconnecting to Telegram"><span /></div> : <>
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
        {!reconnecting && <p className="sign-in-note"><LockKeyhole size={16} aria-hidden="true" /> Your Telegram files stay in your account.</p>}
      </section>
    </div>
  </main>

  if (albumLocks.blocked(currentLockKeys)) return <>
    <LockedAlbum onUnlock={() => albumLocks.request(currentLockKeys, () => {})} onBack={() => openAlbums(null)} />
    {albumLocks.dialog}
  </>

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
  const albumView = Boolean(album || insideArchive || sourcePeer)
  function cardLocked(key: string) {
    if (key.startsWith('chat:')) {
      const id = Number(key.slice(5))
      const group = groups.find(item => item.state === 'archived' && item.peer.chatId === id)
      const chat = archivedChats.find(item => item.chatId === id)
      return Boolean(albumLocks.blocked(group ? groupLockKeys(group) : lockKeys(chat ? telegramAlbumPath(chat.title) : [], id)))
    }
    return Boolean(albumLocks.blocked(lockKeys(JSON.parse(key.slice(5)))))
  }
  const albumGrid = showAlbums && <TelegramAlbums album={album} folders={folders} albumIds={albumIds} groups={groups} covers={covers} photoCounts={photoCounts} showingPhotos={albumPhotos || Boolean(queue)}
    archived={archivedChats} archiveStatus={archiveStatus} archivePath={archivePath} childSearch={albumView ? term : ''}
    onFolder={name => openArchive([...archivePath, name])} onArchive={chat => openArchive(archivePath, chat)}
    onFindArchive={(anchor, path, chat) => openArchive(path, chat, anchor)}
    busy={Boolean(busy) || Boolean(queue)} locked={cardLocked} onAlbum={openAlbums} onChat={changeSource} />
  const navigationDisabled = Boolean(busy || queue)
  const sidebarAction = sidebarOpen ? 'Hide sidebar' : 'Show sidebar'
  const currentChat = archiveChat ?? sourcePeer
  const editableFolder = showAlbums && !insideArchive ? album : undefined
  const editableGroup = !archiveChat && !albumPhotos && source?.state === 'archived' ? source : undefined
  const editablePath = archiveChat ? telegramAlbumPath(archiveChat.title) : [
    ...(album ? folderSegments(folders).get(album.id) ?? [] : []), ...archivePath,
    ...(editableGroup ? [editableGroup.name] : []),
  ].map(albumLabel)
  const albumLockKey = archiveChat || editableGroup ? currentLockKeys.at(-1)
    : editablePath.length ? albumPathCoverKey(editablePath) : undefined
  const albumMoveDestinations: AlbumDestination[] = [
    ...(!editableGroup ? [{ id: 'root', label: 'All albums', path: [] }] : []),
    ...destinations,
  ].filter(target => !isAlbumPath(editablePath, target.path)
    && JSON.stringify(target.path) !== JSON.stringify(editablePath.slice(0, -1)))
  const imageMoveDestinations = destinations.filter(target => target.peer
    ? target.peer.chatId !== currentChat?.chatId : !album || target.folderId !== album.id)

  function closeAlbumChange() {
    if (pending.current) return
    setAlbumChange(undefined)
    setError('')
  }

  function changeAlbum(name: string, destination?: AlbumDestination) {
    const client = session.current
    if (!client || !editablePath.length) return
    const account = client.accountId
    const parentPath = destination?.path ?? editablePath.slice(0, -1)
    const nextPath = [...parentPath, albumLabel(name)]
    void run('Updating album…', 'Could not update the album. Check your Telegram permissions and retry.', async () => {
      if (JSON.stringify(editablePath) === JSON.stringify(nextPath) && !editableFolder && !editableGroup) {
        setAlbumChange(undefined)
        return
      }
      if (destination && isAlbumPath(editablePath, parentPath)) throw new TelegramError('Choose a destination outside this album and its descendants.')
      const normalized = (path: string[]) => JSON.stringify(path.map(part => part.toLocaleLowerCase()))
      if (normalized(editablePath) !== normalized(nextPath) && destinations.some(target => normalized(target.path) === normalized(nextPath))) {
        throw new TelegramError('An album with that name already exists here.')
      }
      const parent = destination && (editableFolder || editableGroup) && parentPath.length
        ? await ensureTelegramAlbumPath(account, parentPath) : undefined
      const parentId = destination ? parent?.id ?? null : editableFolder?.parentId ?? editableGroup?.albumId ?? null
      if (editableFolder) {
        const error = albumEditError([...folders, ...(parent && !folders.some(folder => folder.id === parent.id) ? [parent] : [])],
          editableFolder.id, parentId, name)
        if (error) throw new TelegramError(error)
      }
      type ChatRename = { peer: NonNullable<typeof currentChat>; before: string; after: string }
      const remote = new Map<number, ChatRename>()
      const subgroupTitles = new Map<string, string>()
      if (editableGroup) {
        remote.set(editableGroup.peer.chatId, { peer: editableGroup.peer, before: editableGroup.title, after: checkChatTitle(nextPath) })
      } else {
        const linked = new Set(storedGroups.flatMap(group => 'peer' in group ? [group.peer.chatId] : []))
        for (const chat of discoveredChats) {
          const path = telegramAlbumPath(chat.title)
          if (archiveChat ? archiveChat.chatId === chat.chatId : !linked.has(chat.chatId) && isAlbumPath(editablePath, path)) {
            remote.set(chat.chatId, { peer: chat, before: chat.title, after: checkChatTitle([...nextPath, ...path.slice(editablePath.length)]) })
          }
        }
        if (editableFolder) {
          const paths = folderSegments(storedFolders)
          for (const group of storedGroups) {
            if (!('peer' in group)) continue
            const path = paths.get(group.albumId)?.map(albumLabel)
            if (!path || !isAlbumPath(editablePath, path)) continue
            const relocated = [...nextPath, ...path.slice(editablePath.length)]
            const after = checkChatTitle(group.purpose === 'album-photos' ? relocated : [...relocated, group.name])
            subgroupTitles.set(group.id, after)
            remote.set(group.peer.chatId, { peer: group.peer, before: group.title, after })
          }
        }
      }
      const changed: ChatRename[] = []
      try {
        for (const item of remote.values()) {
          if (item.before === item.after) continue
          await client.renameAlbumChat(item.peer, item.after)
          changed.push(item)
        }
        if (editableFolder) await editFolder(editableFolder.id, parentId, name, account, subgroupTitles)
        else if (editableGroup) {
          await editTelegramSubgroup(account, editableGroup, {
            ...editableGroup, albumId: parentId!, name, title: remote.get(editableGroup.peer.chatId)!.after,
          })
        } else await moveAlbumPath(account, editablePath, nextPath)
      } catch (reason) {
        const rollback = await Promise.allSettled(changed.reverse().map(item => client.renameAlbumChat(item.peer, item.before)))
        setArchiveRevision(value => value + 1)
        if (rollback.some(result => result.status === 'rejected')) {
          throw new TelegramError('Telegram applied part of this update. Refresh the album list to see the current names.')
        }
        throw reason
      }
      setArchivedChats(current => current.map(chat => {
        const edited = remote.get(chat.chatId)
        return edited ? { ...chat, title: edited.after } : chat
      }))
      albumLocks.movePaths(editablePath, nextPath)
      const index = await refreshOrganization(account)
      void syncCovers(client)
      if (!editableFolder && !editableGroup) {
        const absolutePath = archiveChat ? nextPath.slice(0, -1) : nextPath
        let anchor: { id: string | null; depth: number } = { id: null, depth: 0 }
        for (const [id, path] of folderSegments(index.folders)) {
          if (path.length > anchor.depth && isAlbumPath(path.map(albumLabel), absolutePath)) anchor = { id, depth: path.length }
        }
        const route: AlbumRoute = {
          kind: 'archive', albumId: anchor.id, path: absolutePath.slice(anchor.depth), chatId: archiveChat?.chatId,
        }
        recordAlbumRoute(account, route, true)
        setRouteToOpen(route)
      } else if (editableGroup) setAlbumId(parentId)
      setAlbumChange(undefined)
      setNotice(destination ? 'Album moved.' : 'Album renamed.')
    })
  }

  function moveSelectedImages(target: AlbumDestination) {
    const client = session.current
    if (!client || !selectedImages.length) return
    const account = client.accountId
    const selected = selectedImages.map(withMetadata)
    void run('Preparing the destination album…', 'Could not move the selected images. Check both albums before retrying.', async () => {
      let peer = target.peer
      let folderId = target.folderId ?? null
      if (!peer) {
        const folder = await ensureTelegramAlbumPath(account, target.path)
        folderId = folder.id
        const photoChat = await setUpAlbumPhotos(client, folder.id, target.path)
          .finally(() => refreshOrganization(account))
        peer = photoChat.peer
      }
      const changedChats = new Set([peer.chatId])
      let moved = 0
      try {
        for (const file of selected) {
          if (file.source?.chatId === peer.chatId) throw new TelegramError('Choose a different Telegram album.')
          setBusy(`Moving image ${moved + 1} of ${selected.length}…`)
          let copy = await readImageCopy(account, file.id, peer.chatId)
          if (copy === null) {
            copy = await client.findAlbumImageCopy(file, peer)
            if (!copy) throw new TelegramError('A previous copy could not be confirmed. Check both albums in Telegram before moving this image again.')
            await rememberImageCopy(account, file.id, peer.chatId, { id: copy.id, messageId: copy.messageId })
          } else if (!copy) {
            const destination = peer
            let claimed = false
            try {
              copy = await client.copyAlbumImage(file, destination, async () => {
                await claimImageCopy(account, file.id, destination.chatId)
                claimed = true
              })
            } catch (reason) {
              if (claimed && groupCreationRejected(reason) && !isDuplicateUpload(reason)) {
                await clearImageCopy(account, file.id, destination.chatId)
              }
              throw reason
            }
            await rememberImageCopy(account, file.id, peer.chatId, { id: copy.id, messageId: copy.messageId })
          }
          await client.verifyAlbumImageCopy(file, peer, copy.messageId)
          await updateTelegramMetadata(account, [copy.id], folderId, record => ({
            ...record, folderId, favorite: file.favorite, tags: file.tags,
          }))
          await client.deleteImages([file], () => {
            moved++
            if (file.source) changedChats.add(file.source.chatId)
            setFiles(current => current.filter(item => item.id !== file.id))
            setBatch(current => current && new Set([...current].filter(id => id !== file.id)))
          })
          await finishImageMove(account, file.id, peer.chatId)
        }
        setBatch(undefined)
        setAlbumChange(undefined)
        setNotice(`Moved ${moved} ${moved === 1 ? 'image' : 'images'} to ${target.label}.`)
      } catch (reason) {
        if (isExpiredTelegramSession(reason)) throw reason
        const detail = rpcFailure(reason, 'Check the source and destination albums before retrying.')
        throw new TelegramError(`Moved ${moved} of ${selected.length} images. ${detail}`)
      } finally {
        if (session.current === client) refreshPhotoCounts(changedChats)
      }
    })
  }
  const currentPhotoCount = currentChat && photoCounts.get(currentChat.chatId)
  const libraryLinks = [
    { label: 'Albums', mobileLabel: 'Albums', shortcut: 'Open albums', icon: FolderOpen, current: sourceId !== '', open: () => openAlbums(null) },
    { label: 'Saved Messages', mobileLabel: 'Saved', shortcut: 'Open Saved Messages', icon: Bookmark, current: sourceId === '', open: () => changeSource('') },
    { label: 'Search linked chats', mobileLabel: 'Search', shortcut: 'Find linked files', icon: Search, current: false, open: () => setLinkedSearch(true) },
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

  return <main className={`saved-workspace telegram-library telegram-shell${sidebarOpen ? '' : ' telegram-shell-collapsed'}${isAndroidApp ? ' telegram-shell-android' : ''}`}>
    <header className="telegram-sidebar-header">
      <div className="brand"><span className="brand-icon"><Infinity size={21} aria-hidden="true" /></span> Limitless</div>
      <button className="icon-button telegram-sidebar-toggle" type="button" aria-expanded={sidebarOpen} aria-controls={sidebarId}
        aria-label={sidebarAction} title={sidebarAction}
        onClick={() => setSidebarOpen(open => !open)}>
        {sidebarOpen ? <PanelLeftClose size={18} aria-hidden="true" /> : <PanelLeftOpen size={18} aria-hidden="true" />}
      </button>
    </header>
    <nav aria-label="Quick navigation" className="telegram-shortcuts">
      {libraryLinks.map(({ shortcut, mobileLabel, icon: Icon, current, open }) => <button key={shortcut} className="icon-button"
        type="button" aria-label={shortcut} title={shortcut} aria-current={current ? 'page' : undefined}
        disabled={navigationDisabled} onClick={open}><Icon size={19} aria-hidden="true" />{isAndroidApp && <span className="android-tab-label">{mobileLabel}</span>}</button>)}
      <button className="icon-button telegram-shortcut-device" type="button" aria-label="Open local library" title="Open local library"
        onClick={onBack}><HardDrive size={19} aria-hidden="true" />{isAndroidApp && <span className="android-tab-label">On device</span>}</button>
    </nav>
    <aside id={sidebarId} className="telegram-sidebar" hidden={!sidebarOpen} inert={!sidebarOpen}>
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
    <div className="telegram-content-body">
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
    {savedBatch && !queue && <section className="feedback saved-feedback" aria-label="Saved upload">
      <p><strong>{savedBatch.destination}</strong> · {savedBatch.files.length.toLocaleString()} files left</p>
      {savedBatch.waitUntil > Date.now() && <p className="file-meta">
        Telegram’s wait ends at {new Date(savedBatch.waitUntil).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}.
      </p>}
      <div className="saved-actions">
        <button className="button primary" disabled={Boolean(busy)} onClick={() => void openSavedBatch(savedBatch)}>
          {JSON.stringify(uploadRoute()) === JSON.stringify(savedBatch.route) ? 'Resume saved upload' : 'Open upload album'}
        </button>
        <button className="button" disabled={Boolean(busy)} onClick={() => void openSavedBatch(savedBatch, true)}>Discard saved upload</button>
      </div>
    </section>}
    {coverSyncFailure && <p className="feedback saved-feedback" role="status">
      {coverSyncFailure} Choose Refresh to retry. Cover changes are kept on this device.
    </p>}
    {error && !selected && !creatingAlbum && !confirmDelete && !imagesToDelete && !albumChange && <p className="error banner saved-feedback" role="alert">{error}</p>}
    {coverKey && <section className="album-management-panel" aria-label="Manage album">
      <h2>Manage album</h2>
      <div className="saved-actions">
        {albumLockKey && albumLocks.controls(albumLockKey, navigationDisabled)}
        {editablePath.length > 0 && <>
          <button className="button" type="button" disabled={navigationDisabled}
            onClick={() => { setError(''); setAlbumChange('rename') }}>Rename album</button>
          <button className="button" type="button" disabled={navigationDisabled}
            onClick={() => { setError(''); setAlbumChange('move') }}>Move album</button>
        </>}
        <button className="button" type="button" disabled={Boolean(busy || queue)} onClick={() => coverPicker.current?.click()}>
          <ImagePlus size={18} aria-hidden="true" /> {cover ? 'Change cover' : 'Add cover'}
        </button>
        <input ref={coverPicker} type="file" accept="image/*" aria-label="Album cover image" hidden onChange={event => {
          const file = event.currentTarget.files?.[0]
          event.currentTarget.value = ''
          if (file) changeCover(coverKey, file)
        }} />
        {cover && <button className="button" type="button" disabled={Boolean(busy || queue)} onClick={() => changeCover(coverKey)}>Remove cover</button>}
        {editablePath.length > 0 && <>
          <button className="button primary saved-add-photos" type="button" disabled={Boolean(busy) || Boolean(queue)}
            onClick={() => mediaPicker.current?.click()}><ImagePlus size={18} aria-hidden="true" /> Add photos or videos</button>
          <input ref={mediaPicker} type="file" accept="image/*,video/*,.mp4,.mov,.webm,.m4v,.mkv,.avi,.3gp,.3g2,.ogv,.mpg,.mpeg" aria-label="Photos or videos to add" multiple hidden onChange={(event) => {
            stageFiles(event.currentTarget.files, editablePath)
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
    {!albumView && albumGrid}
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
    {(job || (!archiveChat && !showAlbums)) && <section className="saved-card saved-transfer" aria-label={`Upload to ${sourceName}`}>
      <div className="saved-transfer-title">
        <span className="saved-transfer-icon"><FileUp size={21} aria-hidden="true" /></span>
        <div>
          <h2>{job?.state === 'ready' ? 'Review upload' : job?.name ?? 'Send files'}</h2>
          <p>{job ? formatSize(job.file.size) + (job.state === 'sending' && queue?.progress === 100 ? ' · Waiting for Telegram to confirm' : '')
            : `Choose files to send to ${sourceName}.`}</p>
          {job?.state === 'ready' && queue?.mediaAlbumPath && !queue.source &&
            <p>Sending sets up a private Telegram chat in Archived Chats for this album if needed.</p>}
          {possibleDuplicate && <p role="status">{multipleUploads
            ? 'Possible duplicates. Some files share a name and size with another selected file or a loaded file in this chat.'
            : 'Possible duplicate. A loaded file in this chat has the same name and size.'}</p>}
        </div>
      </div>
      {!queue?.mediaAlbumPath && <input ref={picker} type="file" multiple hidden onChange={(event) => {
        stageFiles(event.currentTarget.files)
        event.currentTarget.value = ''
      }} />}
      {!multipleUploads && job?.state === 'ready' && <UploadFilename job={job} label="Filename"
        disabled={Boolean(busy)} onChange={(name) => renameUpload(0, name)} />}
      {!queue || !job ? <button className="button primary" onClick={() => picker.current?.click()} disabled={Boolean(busy)}><FileUp size={17} /> Choose files</button>
        : queue.waitUntil ? <div className="saved-actions">
          <UploadCooldown deadline={queue.waitUntil} />
          <button className="button primary" disabled={Boolean(savedBatch) || Boolean(sendAbort.current?.signal.aborted)}
            onClick={() => sendAbort.current?.abort(savedUpload)}>Save for later</button>
          <button className="button" onClick={() => sendAbort.current?.abort(pausedUpload)}>Pause upload</button>
          <button className="button" onClick={() => sendAbort.current?.abort()}>Cancel upload</button>
        </div> : job.state === 'sending' ? <div className="saved-progress">
          <progress aria-label="Upload progress" max={100} value={queue.progress} />
          {uploaded > 0 && uploaded < job.file.size &&
            <button className="button" onClick={() => sendAbort.current?.abort(pausedUpload)}>Pause upload</button>}
          <button className="button" onClick={() => sendAbort.current?.abort()}>Cancel upload</button>
        </div> : <div className="saved-actions">
          {job.state === 'ready' && <button className="button primary" disabled={Boolean(busy) || invalidUploadName} onClick={() => sendFiles(queue.index)}>
            {multipleUploads ? `Send ${queue.jobs.length} files${possibleDuplicate ? ' anyway' : ''} to` : possibleDuplicate ? 'Send anyway to' : 'Send to'} {sourceName}
          </button>}
          {job.state === 'ready' && <button className="button" disabled={Boolean(busy)}
            onClick={() => (queue.mediaAlbumPath ? mediaPicker : picker).current?.click()}>{queue.mediaAlbumPath ? 'Add more photos or videos' : 'Add more files'}</button>}
          {['paused', 'failed', 'cancelled'].includes(job.state) && <button className="button primary" disabled={Boolean(busy) || invalidUploadName} onClick={() => sendFiles(queue.index)}>
            {uploaded ? 'Resume upload' : 'Retry same transfer'}
          </button>}
          {job.state === 'uncertain' && <button className="button primary" disabled={Boolean(busy)} onClick={() => sendFiles(queue.index)}>Check upload</button>}
          {job.state === 'uncertain' && queue.index + 1 < queue.jobs.length &&
            <button className="button primary" disabled={Boolean(busy) || invalidUploadName} onClick={() => sendFiles(queue.index + 1)}>Continue with remaining files</button>}
          <button className="button" disabled={Boolean(busy)} onClick={() => {
            setQueue(undefined); setError(''); setNotice('')
          }}>{job.state === 'confirmed' ? 'Done' : 'Dismiss'}</button>
        </div>}
      {multipleUploads && queue && <details className="saved-upload-queue" open={job?.state === 'ready'}>
        <summary>{(queue.priorConfirmed ?? 0) + queue.jobs.filter((item) => item.state === 'confirmed').length} of {(queue.priorCount ?? 0) + queue.jobs.length} files confirmed</summary>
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

    {client && (!browsingAlbums || albumView) && <MediaGallery files={media} busy={Boolean(busy)} selection={batch} albumLayouts={albumView} showEmptyLayout
      onOpen={openFile} onFavorite={favorite} viewKey={JSON.stringify([albumId, sourceId, archiveChat?.chatId, archivePath, search, filter, tagFilter, Boolean(imageBatch)])}
      loadOlderMedia={offset ? fillMediaPage : undefined} loadOlderFiles={offset ? loadMore : undefined}
      renderThumbnail={file => <SavedThumbnail session={client} file={file} />}
      renderVideoHover={file => <SavedVideoHover key={file.id} session={client} file={file} />}
      renderToolbar={layoutControl => <><section className="album-tools-panel" aria-label={albumView ? 'Album tools' : 'Saved Messages tools'}>
        <h2><SlidersHorizontal size={17} aria-hidden="true" /> {albumView ? 'Album tools' : 'Saved Messages tools'}</h2>
        <div className="saved-tools saved-filters">
          <div className="search saved-search">
            <Search size={19} aria-hidden="true" />
            <input type="search" placeholder={albumView ? 'Search this album' : 'Search Saved Messages'} aria-label={`Search ${currentAlbum}`} value={search} onChange={(event) => setSearch(event.currentTarget.value)} />
            {search && <button className="icon-button" aria-label="Clear loaded-file search" onClick={() => setSearch('')}><X size={17} aria-hidden="true" /></button>}
          </div>
          <label>Show <select aria-label="Filter by album or favorites" disabled={browsingAlbums} value={filter} onChange={(event) => setFilter(event.currentTarget.value)}>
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
          onMove={() => { setError(''); setAlbumChange('images') }}
          onDelete={() => askToDeleteImages(selectedImages)} onDone={() => setBatch(undefined)}
          zip={<BatchDownload files={selectedImages} session={client} disabled={Boolean(busy)} zipOnly />} />}
        {batch && !imageBatch && <BatchActions count={batch.size} hasVisibleFiles={visible.length > 0} paths={paths} busy={Boolean(busy)}
          download={<BatchDownload files={files.filter((file) => batch.has(file.id))} session={client} disabled={Boolean(busy)} />}
          onAll={() => setBatch(new Set([...batch, ...visible.map((file) => file.id)]))} onDone={() => setBatch(undefined)}
          onMove={(folderId) => organize([...batch], (record) => ({ ...record, folderId }))}
          onFavorite={() => organize([...batch], (record) => ({ ...record, favorite: true }))}
          onTag={(input) => organize([...batch], (record) => ({ ...record, tags: parseTags([...(record.tags ?? []), input].join(',')) }))} />}
      </section>
      {albumView && albumGrid}
      {albumPhotos && <h2 className="saved-photo-heading">Photos and videos</h2>}
      </>} />}
    {!browsingAlbums && <>
    {documents.length > 0 && <section className="documents saved-documents">
      {media.length > 0 && <h2>Other files</h2>}
      <FileList files={documents} folders={folders} busy={Boolean(busy)} selection={batch} onOpen={openFile} onFavorite={favorite} />
    </section>}
    {visible.length === 0 && <div className="empty">
      <span className="empty-icon"><Images size={25} aria-hidden="true" /></span>
      <h2>{term || tagFilter || filter !== 'all' ? 'No matching files' : albumPhotos ? 'No photos or videos on this page' : 'No files on this page'}</h2>
      {term || tagFilter || filter !== 'all'
        ? <button className="button" onClick={() => { setSearch(''); setFilter('all'); setTagFilter('') }}>Clear filters</button>
        : <p>{offset ? 'Older messages may contain more files.' : archiveChat ? 'Refresh to check for files added in Telegram.' : albumPhotos ? 'Choose Add photos or videos to upload here.' : 'Choose files above to add the first attachment to this chat.'}</p>}
    </div>}
    </>}
    </div>
    {!insideArchive && <div className="saved-management" role="group" aria-label="Workspace settings">
      {!canGoBack && deletedAlbums.length > 0 && <details className="saved-card saved-deleted-albums">
        <summary>Deleted albums</summary>
        <ul className="saved-subgroup-list">
          {deletedAlbums.map(item => <li key={item.key}><span>{item.label}</span>
            <button className="button" type="button" disabled={navigationDisabled}
              aria-label={`Restore ${item.label}`} onClick={() => void updateDeletedAlbum(item, false)}>Restore</button>
          </li>)}
        </ul>
      </details>}
      <SubgroupSettings folders={folders} preferredAlbumId={showAlbums ? album?.id : undefined}
        groups={groups} disabled={Boolean(busy)} onAdd={addSubgroup} onRetry={retrySubgroupSetup} />
      <IndexBackup {...organizationBackup.controls} busy={Boolean(busy)} onCheck={browsingAlbums ? undefined : checkIndexedFiles} />
    </div>}
    {albumLocks.dialog}
    {linkedSearch && client && <LinkedSearch session={client} groups={linkedGroups} hidden={Boolean(linkedSelection && selected)}
      include={match => allowLinkedMatch(match.file, match.chat.albumId)}
      onOpen={(match) => { setError(''); setLinkedSelection(match) }} onClose={() => setLinkedSearch(false)} />}
    {creatingAlbum && <FolderForm parentName={newAlbumParent} busy={Boolean(busy)} error={error} onCreate={createAlbum}
      onClose={() => { if (!pending.current) { setCreatingAlbum(false); setError('') } }} />}
    {albumChange === 'rename' && <AlbumChangeDialog title="Rename album" action="Save name" name={editableFolder?.name ?? editableGroup?.name ?? editablePath.at(-1)}
      busy={Boolean(busy)} error={error} onSave={name => changeAlbum(name)} onClose={closeAlbumChange} />}
    {albumChange === 'move' && <AlbumChangeDialog title="Move album" action="Move album" destinations={albumMoveDestinations}
      busy={Boolean(busy)} error={error} onClose={closeAlbumChange} onSave={id => {
        const target = albumMoveDestinations.find(item => item.id === id)
        if (target) changeAlbum(editableFolder?.name ?? editableGroup?.name ?? editablePath.at(-1)!, target)
      }} />}
    {albumChange === 'images' && <AlbumChangeDialog title="Move selected images" action="Move images" destinations={imageMoveDestinations}
      message="Telegram copies each image to the destination. Limitless removes an original after verifying its copy."
      busy={Boolean(busy)} error={error} onClose={closeAlbumChange} onSave={id => {
        const target = imageMoveDestinations.find(item => item.id === id)
        if (target) moveSelectedImages(target)
      }} />}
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
      photos={photos} onOpenPhoto={openFile}
      rotation={rotations.get(selected.id) ?? 0} onRotate={() => rotate(selected.id)}
      onLoadOlderPhotos={photoIndex >= 0 && offset ? () => void fillMediaPage(photos.length + 24, true) : undefined}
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

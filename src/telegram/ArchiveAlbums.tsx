import { useEffect, useRef, useState } from 'react'
import { FolderOpen, MessagesSquare } from 'lucide-react'
import { FileBadge, Modal } from '../components'
import { displaySize } from '../library'
import type { ArchiveBranch } from './archive-tree'
import { telegramAlbumPath } from './album-title'
import { describeFailure } from './connection'
import type { ArchivedChat, HistoryOffset, SavedFile, SavedSession } from './saved-client'

export function ArchiveAlbums({ branch, onOpen, busy }: { branch: ArchiveBranch; onOpen: (chat: ArchivedChat) => void; busy: boolean }) {
  const counts = new Map<string, number>()
  for (const { name } of branch.chats) counts.set(name, (counts.get(name) ?? 0) + 1)
  return <div className="archive-album-list">
    {[...branch.folders].sort(([a], [b]) => a.localeCompare(b)).map(([name, children]) =>
      <details key={name} className="archive-folder"><summary><FolderOpen size={19} aria-hidden="true" /> {name}</summary>
        <ArchiveAlbums branch={children} onOpen={onOpen} busy={busy} />
      </details>)}
    {[...branch.chats].sort((a, b) => a.name.localeCompare(b.name) || a.chat.chatId - b.chat.chatId).map(({ name, chat }) =>
      <button key={chat.chatId} className="telegram-chat-card" disabled={busy} onClick={() => onOpen(chat)}>
        <MessagesSquare size={19} aria-hidden="true" /><span><strong>{name}</strong>
          {counts.get(name)! > 1 && <small>Chat {chat.chatId}</small>}
        </span>
      </button>)}
  </div>
}

export function ArchiveFiles({ chat, session, onOpen, onClose }: {
  chat: ArchivedChat; session: SavedSession; onOpen: (file: SavedFile) => void; onClose: () => void
}) {
  const [files, setFiles] = useState<SavedFile[]>([])
  const [next, setNext] = useState<HistoryOffset>()
  const [busy, setBusy] = useState(true)
  const [error, setError] = useState('')
  const pending = useRef<AbortController | null>(null)
  async function load(offset?: HistoryOffset) {
    if (pending.current) return
    const request = new AbortController()
    pending.current = request
    setBusy(true)
    setError('')
    try {
      const page = await session.page(offset, chat, request.signal)
      if (request.signal.aborted) return
      setFiles(previous => [...new Map([...previous, ...page.files].map(file => [file.id, file])).values()])
      setNext(page.next)
    } catch (reason) {
      if (!request.signal.aborted) setError(describeFailure(reason, 'Could not load this archived chat.', 'production'))
    } finally {
      if (pending.current === request) { pending.current = null; setBusy(false) }
    }
  }
  useEffect(() => {
    void load()
    return () => { pending.current?.abort(); pending.current = null }
  }, [session, chat.chatId])
  return <Modal title={telegramAlbumPath(chat.title).at(-1)!} onClose={onClose} wide><div className="dialog-body">
    {files.map(file => <button key={file.id} className="telegram-chat-card" onClick={() => onOpen(file)}>
      <FileBadge file={file} /><span><strong>{file.name}</strong><small>{displaySize(file)}</small></span>
    </button>)}
    {busy && <p role="status">Loading files…</p>}
    {error && <p role="alert">{error}</p>}
    {!busy && !error && !files.length && <p>{next ? 'No files among these messages.' : 'No files in this chat.'}</p>}
    {!busy && (next || error) && <button className="button" onClick={() => void load(next)}>{error ? 'Retry' : 'Load older messages'}</button>}
  </div></Modal>
}

import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Search } from 'lucide-react'
import { Modal } from '../components'
import { chatDisplayTitle } from './album-title'
import { displaySize } from '../library'
import type { TelegramChatAddress, TelegramSubgroup } from '../storage'
import { describeFailure } from './connection'
import type { HistoryOffset, SavedFile, SavedSession } from './saved-client'

type Chat = {
  title: string
  albumId: string | null
  peer: TelegramChatAddress | null
}
type Cursor = Chat & { offset?: HistoryOffset }
export type LinkedSearchMatch = { file: SavedFile; chat: Chat }
type Results = { term: string; matches: LinkedSearchMatch[]; cursors: Cursor[] }

export function LinkedSearch({ session, groups, include, hidden, onOpen, onClose }: {
  session: SavedSession
  groups: TelegramSubgroup[]
  include: (match: LinkedSearchMatch) => boolean
  hidden: boolean
  onOpen: (match: LinkedSearchMatch) => void
  onClose: () => void
}) {
  const request = useRef<AbortController | null>(null)
  const [query, setQuery] = useState('')
  const [results, setResults] = useState<Results>()
  const [progress, setProgress] = useState('')
  const [error, setError] = useState('')

  useEffect(() => () => {
    request.current?.abort()
    request.current = null
  }, [])

  function start(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const term = query.trim().toLocaleLowerCase()
    if (!term || request.current) return
    const chats = new Map<number, Chat>()
    for (const group of groups) {
      if (group.state === 'archived' && !chats.has(group.peer.chatId)) {
        chats.set(group.peer.chatId, { title: chatDisplayTitle(group.title), albumId: group.albumId, peer: group.peer })
      }
    }
    const initial = { term, matches: [], cursors: [{ title: 'Saved Messages', albumId: null, peer: null }, ...chats.values()] }
    setResults(initial)
    void scan(initial)
  }

  async function scan({ term, matches, cursors }: Results) {
    if (request.current) return
    const controller = new AbortController()
    request.current = controller
    const next: Cursor[] = []
    const found = new Map(matches.map((match) => [match.file.id, match]))
    let index = 0
    setError('')

    try {
      for (; index < cursors.length; index++) {
        const { offset, ...chat } = cursors[index]
        controller.signal.throwIfAborted()
        setProgress(`Searching ${chat.title} (${index + 1} of ${cursors.length})…`)
        const page = await session.page(offset, chat.peer, controller.signal)
        for (const file of page.files) {
          if (file.name.toLocaleLowerCase().includes(term)) found.set(file.id, { file, chat })
        }
        if (page.next && (page.next.id !== offset?.id || page.next.date !== offset?.date)) {
          next.push({ ...chat, offset: page.next })
        }
      }
    } catch (reason) {
      if (!controller.signal.aborted) {
        const chat = cursors[index]
        const detail = describeFailure(reason, 'Telegram could not load this page.', 'production')
        setError(`Search paused at ${chat.title}. ${detail}`)
        // Give the other chats a turn before retrying an unavailable chat.
        next.unshift(...cursors.slice(index + 1), chat)
        index = cursors.length
      }
    } finally {
      if (request.current === controller) {
        request.current = null
        const ordered = [...found.values()].sort((a, b) => b.file.addedAt - a.file.addedAt || a.file.name.localeCompare(b.file.name))
        setResults({ term, matches: ordered, cursors: [...cursors.slice(index), ...next] })
        setProgress('')
      }
    }
  }

  if (hidden) return null
  const matches = results?.matches.filter(include) ?? []

  return <Modal title="Search linked chats" onClose={onClose} wide>
    <div className="dialog-body">
      <form className="saved-inline-form" onSubmit={start}>
        <label>Filename
          <input data-initial-focus type="search" value={query} onChange={(event) => setQuery(event.currentTarget.value)} disabled={Boolean(progress)} required />
        </label>
        <button className="button primary" disabled={Boolean(progress) || !query.trim()}><Search size={16} aria-hidden="true" /> Search</button>
      </form>
      <p className="file-meta">Searches one page at a time in Saved Messages and each linked subgroup. You can search older pages next.</p>
      {error && <p className="error" role="alert">{error}</p>}
      {progress ? <p className="file-meta" role="status">{progress}</p>
        : results && <p className="file-meta" role="status">{matches.length === 1 ? '1 matching file' : `${matches.length} matching files`}.
          {results.cursors.length === 0 && ' All available pages searched.'}</p>}
      {matches.length > 0 && <ul className="saved-search-results">
        {matches.map((match) => <li key={match.file.id}>
          <button className="button saved-search-result" disabled={Boolean(progress)} onClick={() => onOpen(match)}>
            <strong>{match.file.name}</strong>
            <span className="file-meta">{match.chat.title} · {displaySize(match.file)}</span>
          </button>
        </li>)}
      </ul>}
      {progress ? <div className="saved-actions"><button className="button" onClick={() => {
        request.current?.abort()
        setProgress('Stopping search…')
      }}>Stop search</button></div>
        : results && results.cursors.length > 0 && <div className="saved-actions">
          <button className="button" disabled={query.trim().toLocaleLowerCase() !== results.term} onClick={() => void scan(results)}>
            {error || results.cursors.some((cursor) => !cursor.offset) ? 'Continue search' : 'Search older pages'}
          </button>
        </div>}
    </div>
  </Modal>
}

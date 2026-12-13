import { useEffect, useRef, useState, type FormEvent } from 'react'
import { LockKeyhole } from 'lucide-react'
import { Modal } from './components'

type Verifier = { salt: number[]; hash: number[] }
type Mode = 'lock' | 'unlock' | 'change' | 'remove'
type Prompt = { key: string; mode: Mode; done?: () => void }

export function LockedAlbum({ onUnlock, onBack }: { onUnlock: () => void; onBack: () => void }) {
  return <main className="album-locked">
    <span className="empty-icon"><LockKeyhole size={23} aria-hidden="true" /></span>
    <h1>Album locked</h1>
    <p>Enter the passcode to view this album.</p>
    <div className="saved-actions">
      <button className="button" onClick={onBack}>Back to albums</button>
      <button className="button primary" onClick={onUnlock}>Unlock album</button>
    </div>
  </main>
}

async function derive(passcode: string, salt: Uint8Array<ArrayBuffer>) {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(passcode), 'PBKDF2', false, ['deriveBits'])
  return new Uint8Array(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: 600_000 }, key, 256))
}

export function useAlbumLocks(scope: string | undefined) {
  const prefix = scope ? `limitless:album-lock:${scope}:` : undefined
  const [, render] = useState(0)
  const access = useRef(new Map<string, string>())
  const [prompt, setPrompt] = useState<Prompt>()
  const openPrompt = useRef<Prompt | undefined>(undefined)

  useEffect(() => {
    function refresh(event: StorageEvent) {
      if (prefix && (event.key === null || event.key.startsWith(prefix))) render(value => value + 1)
    }
    window.addEventListener('storage', refresh)
    return () => window.removeEventListener('storage', refresh)
  }, [prefix])

  function read(key: string) {
    return prefix && key ? localStorage.getItem(prefix + key) : null
  }

  function blocked(keys: readonly string[]) {
    return keys.find(key => {
      const verifier = read(key)
      return verifier && verifier !== access.current.get(prefix + key)
    })
  }

  function show(next: Prompt | undefined) {
    openPrompt.current = next
    setPrompt(next)
  }

  function request(keys: readonly string[], done: () => void) {
    const key = blocked(keys)
    if (key) show({ key, mode: 'unlock', done: () => request(keys, done) })
    else done()
  }

  function clear(keep: readonly string[] = []) {
    const retained = new Set(keep.map(key => prefix + key))
    for (const key of access.current.keys()) if (!retained.has(key)) access.current.delete(key)
    show(undefined)
    render(value => value + 1)
  }

  function movePaths(before: string[], after: string[]) {
    if (!prefix || JSON.stringify(before) === JSON.stringify(after)) return
    const paths = Object.keys(localStorage).filter(key => key.startsWith(prefix + 'path:'))
    for (const fullKey of paths) {
      const path = JSON.parse(fullKey.slice(prefix.length + 5)) as string[]
      if (!before.every((part, index) => part === path[index])) continue
      const next = prefix + 'path:' + JSON.stringify([...after, ...path.slice(before.length)])
      const value = localStorage.getItem(fullKey)
      if (!value || localStorage.getItem(next)) continue
      localStorage.setItem(next, value)
      localStorage.removeItem(fullKey)
      if (access.current.delete(fullKey)) access.current.set(next, value)
    }
    render(value => value + 1)
  }

  async function submit(active: Prompt, passcode: string, nextPasscode: string) {
    if (!prefix) return
    const fullKey = prefix + active.key
    const existing = read(active.key)
    if (active.mode !== 'lock') {
      if (!existing) throw new Error('This album lock changed. Close this dialog and try again.')
      const { salt, hash } = JSON.parse(existing) as Verifier
      const attempt = await derive(passcode, Uint8Array.from(salt))
      if (hash.length !== attempt.length || attempt.reduce((difference, byte, i) => difference | (byte ^ hash[i]), 0)) {
        throw new Error('Incorrect passcode.')
      }
    }
    let next: string | undefined
    if (active.mode === 'lock' || active.mode === 'change') {
      const salt = crypto.getRandomValues(new Uint8Array(16))
      next = JSON.stringify({ salt: [...salt], hash: [...await derive(nextPasscode, salt)] } satisfies Verifier)
    }
    if (openPrompt.current !== active) return
    if (read(active.key) !== existing || (active.mode === 'lock' && existing)) {
      throw new Error('This album lock changed. Close this dialog and try again.')
    }
    if (next) {
      localStorage.setItem(fullKey, next)
      access.current.delete(fullKey)
    } else if (active.mode === 'remove') {
      localStorage.removeItem(fullKey)
      access.current.delete(fullKey)
    } else if (existing) access.current.set(fullKey, existing)
    show(undefined)
    render(value => value + 1)
    active.done?.()
  }

  return {
    blocked, request, clear, movePaths,
    has: (keys: readonly string[]) => keys.some(key => Boolean(read(key))),
    controls: (key: string, disabled = false) => read(key) ? <>
      <button className="button" disabled={disabled} onClick={() => clear()}>Lock now</button>
      <button className="button" disabled={disabled} onClick={() => show({ key, mode: 'change' })}>Change passcode</button>
      <button className="button" disabled={disabled} onClick={() => show({ key, mode: 'remove' })}>Remove passcode</button>
    </> : <button className="button" disabled={disabled} onClick={() => show({ key, mode: 'lock' })}>
      <LockKeyhole size={17} aria-hidden="true" /> Lock album
    </button>,
    dialog: prompt && <AlbumPasscode key={prompt.key + prompt.mode} mode={prompt.mode}
      onClose={() => show(undefined)} onSubmit={(passcode, next) => submit(prompt, passcode, next)} />,
  }
}

function AlbumPasscode({ mode, onClose, onSubmit }: {
  mode: Mode
  onClose: () => void
  onSubmit: (passcode: string, next: string) => Promise<void>
}) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const title = { lock: 'Lock album', unlock: 'Unlock album', change: 'Change passcode', remove: 'Remove passcode' }[mode]
  const setting = mode === 'lock' || mode === 'change'
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy) return
    const values = new FormData(event.currentTarget)
    const next = String(values.get('next') ?? '')
    if (setting && (next.trim().length < 6 || next !== values.get('confirmation'))) {
      setError(next.trim().length < 6 ? 'Use at least 6 characters.' : 'The passcodes don’t match.')
      return
    }
    setBusy(true)
    setError('')
    try {
      await onSubmit(String(values.get('current') ?? ''), next)
    } catch (reason) {
      setError(reason instanceof Error && !(reason instanceof DOMException) && reason.message ? reason.message : 'Couldn’t update the lock. Try again.')
    } finally {
      setBusy(false)
    }
  }

  return <Modal title={title} onClose={() => { if (!busy) onClose() }}>
    <form onSubmit={submit}>
      <div className="dialog-body album-passcode-fields">
        {mode === 'lock' && <p>This passcode controls access inside Limitless on this browser or app installation. The files remain accessible from Telegram or device storage.</p>}
        {mode !== 'lock' && <label>{mode === 'unlock' ? 'Passcode' : 'Current passcode'}
          <input data-initial-focus name="current" type="password" autoComplete="off" required maxLength={128} />
        </label>}
        {setting && <>
          <label>New passcode<input data-initial-focus={mode === 'lock' || undefined} name="next" type="password" autoComplete="new-password" required minLength={6} maxLength={128} /></label>
          <label>Confirm passcode<input name="confirmation" type="password" autoComplete="new-password" required maxLength={128} /></label>
        </>}
        {error && <p className="error" role="alert">{error}</p>}
      </div>
      <div className="dialog-actions">
        <button className="button" type="button" disabled={busy} onClick={onClose}>Cancel</button>
        <button className="button primary" disabled={busy}>{title}</button>
      </div>
    </form>
  </Modal>
}

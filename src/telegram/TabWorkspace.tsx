import { useEffect, useRef, useState, type ComponentProps } from 'react'
import SavedMessages from './SavedMessages'
import { isNativeApp } from '../native-device'

export type TabLogin = { account: number; credential: string }
type Snapshot = { version: string; session: TabLogin | null }
const empty: Snapshot = { version: 'empty', session: null }

export default function TabWorkspace(props: ComponentProps<typeof SavedMessages>) {
  const isolated = isNativeApp || typeof SharedWorker === 'undefined'
  const [snapshot, setSnapshot] = useState<Snapshot | null>(isolated ? empty : null)
  const port = useRef<MessagePort | null>(null)
  const version = useRef('empty')

  useEffect(() => {
    if (isolated) return
    let worker: SharedWorker
    try {
      worker = new SharedWorker(`${import.meta.env.BASE_URL}limitless-tab-session.js`, 'limitless-web-session-v1')
    } catch {
      setSnapshot(empty)
      return
    }
    port.current = worker.port
    worker.port.onmessage = ({ data }: MessageEvent<Snapshot>) => {
      if (data.version === version.current && data.version !== 'empty') return
      version.current = data.version
      setSnapshot(data)
    }
    worker.onerror = () => {
      port.current = null
      setSnapshot(empty)
    }
    const leave = () => worker.port.postMessage({ type: 'leave' })
    const pageHide = (event: PageTransitionEvent) => { if (!event.persisted) leave() }
    const pageShow = (event: PageTransitionEvent) => { if (event.persisted) worker.port.postMessage({ type: 'read' }) }
    window.addEventListener('pagehide', pageHide)
    window.addEventListener('pageshow', pageShow)
    return () => {
      window.removeEventListener('pagehide', pageHide)
      window.removeEventListener('pageshow', pageShow)
      worker.port.onmessage = null
      worker.onerror = null
      leave()
      worker.port.close()
      port.current = null
    }
  }, [isolated])

  if (!snapshot) return <p className="loading" role="status">Checking this browser’s sign-in…</p>
  return <SavedMessages {...props} key={snapshot.version} sharedLogin={snapshot.session}
    onTabLogin={port.current ? session => {
      const next = crypto.randomUUID()
      port.current?.postMessage({ type: 'replace', previous: version.current, version: next, session })
      version.current = next
    } : undefined} />
}

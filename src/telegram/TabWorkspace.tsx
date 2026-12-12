import { useEffect, useRef, useState, type ComponentProps } from 'react'
import SavedMessages from './SavedMessages'
import { isNativeApp } from '../native-device'

export type TabLogin = { account: number; credential: string }
type Snapshot = { version: string; session: TabLogin | null }
type TabMessage =
  | { type: 'read' }
  | { type: 'snapshot'; snapshot: Snapshot }
  | { type: 'replace'; previous: string; snapshot: Snapshot }
const empty: Snapshot = { version: 'empty', session: null }
const channelName = 'limitless-web-session'

export default function TabWorkspace(props: ComponentProps<typeof SavedMessages>) {
  const [snapshot, setSnapshot] = useState<Snapshot | null>(isNativeApp ? empty : null)
  const current = useRef(empty)
  const publish = useRef<(session: TabLogin | null) => void>(null)

  useEffect(() => {
    if (isNativeApp) return
    let worker: SharedWorker | undefined
    let channel: BroadcastChannel | undefined
    let ready = false
    try {
      if (typeof BroadcastChannel !== 'undefined') channel = new BroadcastChannel(channelName)
    } catch { /* Some browser contexts disable messaging. */ }
    try {
      if (typeof SharedWorker !== 'undefined') {
        worker = new SharedWorker(`${import.meta.env.BASE_URL}limitless-tab-session.js`, 'limitless-web-session-v1')
      }
    } catch { /* An open tab can still answer through the channel. */ }

    function adopt(next: Snapshot) {
      if (ready && current.current.version === next.version) return
      ready = true
      current.current = next
      setSnapshot(next)
    }

    const discover = () => channel?.postMessage({ type: 'read' } satisfies TabMessage)
    if (channel) channel.onmessage = ({ data }: MessageEvent<TabMessage>) => {
      if (data.type === 'read') {
        if (ready && current.current.version !== 'empty') {
          channel?.postMessage({ type: 'snapshot', snapshot: current.current } satisfies TabMessage)
        }
        return
      }
      const next = data.snapshot
      if (data.type === 'snapshot' ? current.current.version !== 'empty' || next.version === 'empty'
        : data.previous !== current.current.version) return
      const previous = current.current.version
      adopt(next)
      worker?.port.postMessage({ type: 'replace', previous, version: next.version, session: next.session })
    }

    if (worker) {
      worker.port.onmessage = ({ data }: MessageEvent<Snapshot>) => {
        // An empty worker can start while an open tab still holds the browser sign-in.
        if (data.version === 'empty' && channel) return
        adopt(data)
      }
      worker.onerror = () => {
        worker?.port.close()
        worker = undefined
        discover()
        if (!channel && !ready) adopt(empty)
      }
    }
    if (worker || channel) publish.current = session => {
      const previous = current.current.version
      const next = { version: crypto.randomUUID(), session }
      current.current = next
      worker?.port.postMessage({ type: 'replace', previous, version: next.version, session })
      channel?.postMessage({ type: 'replace', previous, snapshot: next } satisfies TabMessage)
    }
    discover()
    const discovery = window.setTimeout(() => { if (!ready) adopt(empty) }, worker || channel ? 350 : 0)
    const leave = () => worker?.port.postMessage({ type: 'leave' })
    const pageHide = (event: PageTransitionEvent) => { if (!event.persisted) leave() }
    const pageShow = (event: PageTransitionEvent) => {
      if (!event.persisted) return
      worker?.port.postMessage({ type: 'read' })
      discover()
    }
    window.addEventListener('pagehide', pageHide)
    window.addEventListener('pageshow', pageShow)
    return () => {
      window.removeEventListener('pagehide', pageHide)
      window.removeEventListener('pageshow', pageShow)
      window.clearTimeout(discovery)
      channel?.close()
      leave()
      if (worker) {
        worker.port.onmessage = null
        worker.onerror = null
        worker.port.close()
      }
      publish.current = null
    }
  }, [])

  if (!snapshot) return <p className="loading" role="status">Checking this browser’s sign-in…</p>
  return <SavedMessages {...props} key={snapshot.version} sharedLogin={snapshot.session}
    onTabLogin={publish.current ?? undefined} />
}

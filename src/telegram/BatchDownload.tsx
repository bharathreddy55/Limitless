import { useEffect, useRef, useState } from 'react'
import { Download } from 'lucide-react'
import { isAndroidApp } from '../android-device'
import { DeviceFileActions, Modal, useObjectUrl } from '../components'
import { describeFailure } from './connection'
import { createTelegramZip } from './create-zip'
import type { SavedFile, SavedSession } from './saved-client'

const archiveName = 'limitless-files.zip'

export function BatchDownload({ files, session, disabled }: { files: SavedFile[]; session: SavedSession; disabled: boolean }) {
  const transfer = useRef<AbortController | null>(null)
  const [open, setOpen] = useState(false)
  const [archive, setArchive] = useState<Blob>()
  const [status, setStatus] = useState('')
  const [error, setError] = useState('')
  const url = useObjectUrl(archive)

  useEffect(() => () => {
    transfer.current?.abort()
    transfer.current = null
  }, [])

  async function prepare() {
    if (!files.length || transfer.current) return
    const controller = new AbortController()
    transfer.current = controller
    setOpen(true)
    setError('')
    setArchive(undefined)
    setStatus('Preparing ZIP…')
    let filename = ''
    try {
      const content = await createTelegramZip(session, files, controller.signal, (index) => {
        filename = files[index].name
        setStatus(`Downloading ${index + 1} of ${files.length} · ${filename}`)
      })
      if (transfer.current === controller) setArchive(content)
    } catch (reason) {
      if (transfer.current === controller) {
        const detail = describeFailure(reason, 'Could not create the ZIP. Try again.', 'production')
        setError(filename ? `${filename} · ${detail}` : detail)
      }
    } finally {
      if (transfer.current === controller) {
        transfer.current = null
        setStatus('')
      }
    }
  }

  function close() {
    transfer.current?.abort()
    transfer.current = null
    setOpen(false)
    setArchive(undefined)
  }

  return <>
    <button className="button" disabled={disabled || !files.length} onClick={() => void prepare()}>
      <Download size={16} aria-hidden="true" /> Download ZIP
    </button>
    {open && <Modal title="Download selected files" onClose={close}>
      <div className="dialog-body">
        {status && <p className="file-meta" role="status">{status}</p>}
        {error && <p className="error" role="alert">{error}</p>}
        {archive && <p className="file-meta" role="status">ZIP ready with {files.length} {files.length === 1 ? 'file' : 'files'}.</p>}
        <div className="dialog-actions">
          {status && <button className="button" onClick={close}>Cancel download</button>}
          {error && <button className="button primary" onClick={() => void prepare()}>Retry ZIP</button>}
          {archive && (isAndroidApp ? <DeviceFileActions content={archive} name={archiveName} />
            : url && <a className="button primary" href={url} download={archiveName}><Download size={16} /> Save ZIP</a>)}
        </div>
      </div>
    </Modal>}
  </>
}

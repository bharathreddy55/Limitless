import { useEffect, useRef, useState } from 'react'
import { Archive } from 'lucide-react'
import { DeviceFileActions, Modal, useObjectUrl } from './components'
import type { LibraryFile } from './library'
import { isNativeApp } from './native-device'
import { createZip } from './telegram/create-zip'

const archiveName = 'limitless-images.zip'

export function LocalImageZip({ files, disabled }: { files: LibraryFile[]; disabled: boolean }) {
  const request = useRef<AbortController | null>(null)
  const [open, setOpen] = useState(false)
  const [archive, setArchive] = useState<Blob>()
  const [failed, setFailed] = useState(false)
  const url = useObjectUrl(isNativeApp ? undefined : archive)

  useEffect(() => () => request.current?.abort(), [])

  function close() {
    request.current?.abort()
    request.current = null
    setOpen(false)
    setArchive(undefined)
    setFailed(false)
  }

  async function generate() {
    if (request.current || !files.length) return
    const controller = new AbortController()
    request.current = controller
    setOpen(true)
    try {
      const zip = await createZip(files.map(file => ({ file, content: file.content })), controller.signal)
      if (!controller.signal.aborted) setArchive(zip)
    } catch {
      if (!controller.signal.aborted) setFailed(true)
    } finally {
      if (request.current === controller) request.current = null
    }
  }

  return <>
    <button className="button" type="button" disabled={disabled || !files.length} onClick={() => void generate()}>
      <Archive size={17} aria-hidden="true" /> Generate ZIP
    </button>
    {open && <Modal title="Download selected images" onClose={close}>
      <div className="dialog-body">
        {failed ? <p className="error" role="alert">Could not create the ZIP. Close this dialog and try again.</p>
          : archive ? <div className="dialog-actions">
            {isNativeApp ? <DeviceFileActions content={archive} name={archiveName} />
              : url && <a className="button primary" href={url} download={archiveName}>Save ZIP</a>}
          </div>
            : <p role="status">Preparing ZIP…</p>}
      </div>
    </Modal>}
  </>
}

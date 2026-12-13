import { Long, type TelegramClient, type tl } from '@mtcute/web'
import { TelegramError } from './connection'

const partSize = 512 * 1024
const workerCount = 3
const minSize = 10 * 1024 * 1024
const maxSize = 100 * 1024 * 1024

export function canResumeUpload(file: File) {
  return file.size > 0 && file.size <= maxSize
}

export function createUploadParts(client: TelegramClient, file: File, newFileId: () => Long) {
  const totalParts = Math.ceil(file.size / partSize)
  const acknowledged = new Set<number>()
  let fileId: Long | undefined
  let previousDc: number | undefined
  let uploaded = 0

  function reset() {
    acknowledged.clear()
    fileId = undefined
    uploaded = 0
  }

  return {
    get uploaded() { return uploaded },
    reset,
    async send(signal: AbortSignal, onProgress: (sent: number, total: number) => void): Promise<tl.RawInputFile | tl.RawInputFileBig> {
      const dcId = await client.getPrimaryDcId()
      signal.throwIfAborted()
      if (previousDc !== dcId) reset()
      previousDc = dcId
      const id = fileId ??= newFileId()
      onProgress(uploaded, file.size)

      let nextPart = 0
      const big = file.size > minSize
      const kind = file.size < 128 * 1024 ? 'main' : 'upload'
      const controller = new AbortController()
      const abort = () => controller.abort(signal.reason)
      const attempt = controller.signal
      signal.addEventListener('abort', abort, { once: true })
      async function worker() {
        try {
          while (nextPart < totalParts) {
            attempt.throwIfAborted()
            const part = nextPart++
            if (acknowledged.has(part)) continue
            const start = part * partSize
            const bytes = new Uint8Array(await file.slice(start, start + partSize).arrayBuffer())
            attempt.throwIfAborted()
            const request = big ? {
              _: 'upload.saveBigFilePart', fileId: id, filePart: part, fileTotalParts: totalParts, bytes,
            } as const : { _: 'upload.saveFilePart', fileId: id, filePart: part, bytes } as const
            const accepted = await client.call(request, { dcId, kind, abortSignal: attempt })
            if (!accepted) throw new TelegramError('Telegram did not acknowledge a file part. Retry the upload.')
            acknowledged.add(part)
            uploaded += bytes.length
            onProgress(uploaded, file.size)
          }
        } catch (error) {
          controller.abort(error)
        }
      }
      try {
        await Promise.all(Array.from({ length: workerCount }, worker))
        attempt.throwIfAborted()
      } finally {
        signal.removeEventListener('abort', abort)
      }
      return big ? { _: 'inputFileBig', id, parts: totalParts, name: file.name }
        : { _: 'inputFile', id, parts: totalParts, name: file.name, md5Checksum: '' }
    },
  }
}

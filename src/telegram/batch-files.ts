import { TelegramError } from './connection'
import { downloadLimit, type SavedFile, type SavedSession } from './saved-client'

export type DownloadedFile = { file: SavedFile; content: Blob }

export function createBatchDownload(session: SavedSession, files: SavedFile[]) {
  const knownSize = files.reduce((sum, file) => sum + (file.bytes ?? 0), 0)
  const completed: DownloadedFile[] = []
  let remaining = downloadLimit

  return {
    count: files.length,
    get completed() { return completed.length },
    async *run(signal: AbortSignal, onFile: (file: SavedFile, index: number) => void): AsyncGenerator<DownloadedFile> {
      if (knownSize > downloadLimit) throw new TelegramError('Batch downloads support up to 100 MiB of files combined. Select fewer files.')
      for (const [index, file] of files.entries()) {
        signal.throwIfAborted()
        const retained = completed[index]
        if (retained) {
          yield retained
          continue
        }
        onFile(file, index)
        const content = await session.download(file, remaining, signal)
        signal.throwIfAborted()
        const download = { file, content }
        completed.push(download)
        remaining -= content.size
        yield download
      }
    },
  }
}

export type BatchTransfer = ReturnType<typeof createBatchDownload>

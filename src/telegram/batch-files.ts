import { TelegramError } from './connection'
import { downloadLimit, type SavedFile, type SavedSession } from './saved-client'

export type DownloadedFile = { file: SavedFile; content: Blob }

export async function* downloadSelectedFiles(session: SavedSession, files: SavedFile[], signal: AbortSignal,
  onFile: (index: number) => void): AsyncGenerator<DownloadedFile> {
  const knownSize = files.reduce((sum, file) => sum + (file.bytes ?? 0), 0)
  if (knownSize > downloadLimit) throw new TelegramError('Batch downloads support up to 100 MiB of files combined. Select fewer files.')

  let remaining = downloadLimit
  for (const [index, file] of files.entries()) {
    signal.throwIfAborted()
    onFile(index)
    const content = await session.download(file, remaining, signal)
    signal.throwIfAborted()
    remaining -= content.size
    yield { file, content }
  }
}

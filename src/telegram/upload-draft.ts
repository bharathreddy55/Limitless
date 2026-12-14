import type { AlbumRoute } from './album-history'
import type { SavedSession, UploadCheckpoint, UploadId } from './saved-client'

export type SavedUploadBatch = {
  id: string
  route: AlbumRoute
  destination: string
  files: { id: UploadId; file: File; name: string; checkpoint?: UploadCheckpoint }[]
  source: Parameters<SavedSession['createUpload']>[2]
  mediaAlbumPath?: string[]
  priorCount: number
  priorConfirmed: number
  waitUntil: number
}

import { TelegramError } from './connection'

export async function makeAlbumCover(file: File) {
  if (!file.size || file.size > 20 * 1024 * 1024) {
    throw new TelegramError('Choose an image under 20 MB that contains data.')
  }
  const image = await createImageBitmap(file).catch(() => {
    throw new TelegramError('Choose a supported image such as a JPEG, PNG, or WebP.')
  })
  try {
    const canvas = document.createElement('canvas')
    const scale = Math.min(1, 768 / Math.max(image.width, image.height))
    canvas.width = Math.max(1, Math.round(image.width * scale))
    canvas.height = Math.max(1, Math.round(image.height * scale))
    const context = canvas.getContext('2d')
    if (!context) throw new TelegramError('This browser could not prepare the cover image.')
    context.fillStyle = '#f8fafc'
    context.fillRect(0, 0, canvas.width, canvas.height)
    context.drawImage(image, 0, 0, canvas.width, canvas.height)
    return canvas.toDataURL('image/jpeg', .86)
  } finally {
    image.close()
  }
}

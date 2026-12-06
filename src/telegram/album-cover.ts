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
    canvas.width = 768
    canvas.height = 432
    const context = canvas.getContext('2d')
    if (!context) throw new TelegramError('This browser could not prepare the cover image.')
    const scale = Math.max(canvas.width / image.width, canvas.height / image.height)
    const width = image.width * scale
    const height = image.height * scale
    context.fillStyle = '#f8fafc'
    context.fillRect(0, 0, canvas.width, canvas.height)
    context.drawImage(image, (canvas.width - width) / 2, (canvas.height - height) / 2, width, height)
    return canvas.toDataURL('image/jpeg', .86)
  } finally {
    image.close()
  }
}

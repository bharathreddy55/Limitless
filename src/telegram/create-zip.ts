type ZipEntry = { file: { name: string; messageId?: number }; content: Blob }

function entryName(file: ZipEntry['file'], used: Set<string>) {
  // Keep every entry at the archive root and give it a usable Windows filename.
  let name = file.name.replace(/[<>:"/\\|?*\p{Cc}]/gu, '_').trim().replace(/[. ]+$/u, '')
  if (!name) name = file.messageId === undefined ? 'file' : `file-${file.messageId}`
  if (/^(?:con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³]|conin\$|conout\$)(?:\.|$)/iu.test(name)) name = `_${name}`
  const dot = name.lastIndexOf('.')
  const base = dot > 0 ? name.slice(0, dot) : name
  const extension = dot > 0 ? name.slice(dot) : ''
  let candidate = name
  let suffix = 2
  while (used.has(candidate.normalize('NFC').toLowerCase())) {
    candidate = `${base} (${suffix++})${extension}`
  }
  used.add(candidate.normalize('NFC').toLowerCase())
  return candidate
}

export async function createZip(downloads: Iterable<ZipEntry> | AsyncIterable<ZipEntry>, signal: AbortSignal) {
  const { BlobReader, BlobWriter, ZipWriter } = await import('@zip.js/zip.js')
  signal.throwIfAborted()
  const archive = new ZipWriter(new BlobWriter('application/zip'), { level: 0, useWebWorkers: false })
  const names = new Set<string>()
  try {
    for await (const { file, content } of downloads) {
      await archive.add(entryName(file, names), new BlobReader(content), { signal })
    }
  } catch (error) {
    // Close the writer to release its resources. An incomplete archive is discarded.
    await archive.close().catch(() => {})
    throw error
  }
  const content = await archive.close()
  signal.throwIfAborted()
  return content
}

const tag = '::tgstorage'
const legacyTag = /:+\s*tgstorage\s*$/i
const months = /^(january|february|march|april|may|june|july|august|september|october|november|december)$/i

export function albumLabel(name: string) {
  return months.test(name) ? name[0].toUpperCase() + name.slice(1).toLowerCase() : name
}

export function telegramAlbumTitle(path: string[]) {
  const [leaf, ...parents] = [...path].reverse().map(name => name.replace(/[\\:]/g, '\\$&'))
  return leaf + (parents.length ? ':' + parents.join('::') : '') + tag
}

export function telegramAlbumPath(title: string): string[] {
  const trimmed = title.trim()
  const suffix = trimmed.match(/::\s*tgstorage$/i) ?? trimmed.match(legacyTag)
  if (suffix) {
    const body = trimmed.slice(0, -suffix[0].length)
    const parts = ['']
    for (let i = 0; i < body.length; i++) {
      const char = body[i]
      if (char === '\\' && (body[i + 1] === '\\' || body[i + 1] === ':')) parts[parts.length - 1] += body[++i]
      else if (char === ':') {
        if (body[i + 1] === ':') i++
        parts.push('')
      } else parts[parts.length - 1] += char
    }
    const names = parts.reverse().map(part => part.trim()).filter(Boolean)
    if (names.length) return names.map(albumLabel)
  }
  const divider = title.lastIndexOf(' · ')
  return divider < 0 ? [title] : [...title.slice(0, divider).split(' / ').map(albumLabel), title.slice(divider + 3)]
}

export function chatDisplayTitle(title: string) {
  return legacyTag.test(title) ? telegramAlbumPath(title).join(' / ') : title
}

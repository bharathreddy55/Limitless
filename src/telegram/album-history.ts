export type AlbumRoute =
  | { kind: 'albums'; albumId: string | null }
  | { kind: 'archive'; albumId: string | null; path: string[]; chatId?: number }
  | { kind: 'chat'; sourceId: string }

type Entry = { account: number; route: AlbumRoute }

const marker = '#telegram-album'
export const albumsHome: AlbumRoute = { kind: 'albums', albumId: null }

export function currentAlbumRoute(account: number): AlbumRoute {
  const entry: Entry | undefined = history.state?.limitlessAlbum
  if (entry?.account !== account) return albumsHome
  const route = entry.route
  switch (route?.kind) {
    case 'albums':
      if (route.albumId === null || typeof route.albumId === 'string') return route
      break
    case 'archive':
      if ((route.albumId === null || typeof route.albumId === 'string') && Array.isArray(route.path)
        && route.path.every(part => typeof part === 'string') && (route.chatId === undefined || Number.isSafeInteger(route.chatId))) return route
      break
    case 'chat':
      if (typeof route.sourceId === 'string') return route
      break
  }
  return albumsHome
}

export function recordAlbumRoute(account: number, route: AlbumRoute, replace = false) {
  const home = route.kind === 'albums' && route.albumId === null
  const url = new URL(location.href)
  if (!home) url.hash = marker
  else if (url.hash === marker) url.hash = ''
  const state = { ...history.state, limitlessAlbum: { account, route } satisfies Entry }
  if (replace) history.replaceState(state, '', url)
  else if (JSON.stringify(currentAlbumRoute(account)) !== JSON.stringify(route)) history.pushState(state, '', url)
}

export function forgetAlbumRoute() {
  const url = new URL(location.href)
  if (url.hash === marker) url.hash = ''
  const state = { ...history.state }
  delete state.limitlessAlbum
  history.replaceState(state, '', url)
}

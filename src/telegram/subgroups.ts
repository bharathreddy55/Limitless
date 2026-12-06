import { addTelegramSubgroup, readTelegramSubgroups, replaceTelegramSubgroup, type TelegramChatAddress, type TelegramSubgroup } from '../storage'
import { TelegramError } from './connection'
import { groupCreationRejected, type SavedSession } from './saved-client'
import { telegramAlbumTitle } from './album-title'

export function checkChatTitle(path: string[]) {
  const title = telegramAlbumTitle(path)
  if (title.length > 128) throw new TelegramError('This album path is too long for a Telegram chat title. Use a shorter album path.')
  return title
}

async function update(client: SavedSession, before: TelegramSubgroup, next: TelegramSubgroup) {
  if (!await replaceTelegramSubgroup(client.accountId, before, next)) {
    throw new TelegramError('This subgroup changed in another tab. Its status has been refreshed.')
  }
}

export async function setUpSubgroup(client: SavedSession, albumPath: string[], group: TelegramSubgroup) {
  if (group.state === 'archived') return group.peer
  let title: string
  let peer: TelegramChatAddress | undefined
  if (group.state === 'draft') {
    title = checkChatTitle(group.purpose === 'album-photos' ? albumPath : [...albumPath, group.name])
    const pending = { ...group, title, state: 'pending' } as const
    await update(client, group, pending)
    try {
      peer = await client.createSubgroup(title, group.id)
    } catch (error) {
      if (groupCreationRejected(error)) await update(client, pending, group)
      throw error
    }
    group = pending
  } else {
    title = group.title
  }
  if (group.state === 'pending') {
    peer ??= await client.findSubgroup(title, group.id)
    if (!peer) throw new TelegramError('No matching chat was found. If Telegram is still processing the request, try Find created chat again later.')
    const created = { ...group, peer, state: 'created' } as const
    await update(client, group, created)
    group = created
  }
  // Keep the confirmed chat address even when archiving fails.
  await client.archiveSubgroup(group.peer)
  await update(client, group, { ...group, state: 'archived' })
  return group.peer
}

export function albumPhotoChat(groups: TelegramSubgroup[], albumId: string | null) {
  return groups.find((group) => group.albumId === albumId && group.purpose === 'album-photos')
}

export async function setUpAlbumPhotos(client: SavedSession, albumId: string, albumPath: string[]) {
  const account = client.accountId
  let group = albumPhotoChat(await readTelegramSubgroups(account), albumId)
  if (!group) {
    checkChatTitle(albumPath)
    const draft = { id: crypto.randomUUID(), albumId, name: 'Album photos', purpose: 'album-photos', state: 'draft' } as const
    try {
      await addTelegramSubgroup(account, draft)
      group = draft
    } catch (error) {
      if (!(error instanceof DOMException && error.name === 'ConstraintError')) throw error
      group = albumPhotoChat(await readTelegramSubgroups(account), albumId)
      if (!group) throw error
    }
  }
  return { id: group.id, peer: await setUpSubgroup(client, albumPath, group) }
}

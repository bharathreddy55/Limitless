import { useState, type RefObject } from 'react'
import { exportDeviceFile, isNativeApp } from '../native-device'
import { readTelegramIndex, restoreTelegramIndex, type TelegramIndexData } from '../storage'
import { checkBackupPassphrase, encryptIndexBackup, openEncryptedIndex } from './encrypted-index'
import { createIndexBackup, openIndexBackup } from './index-backup'
import { isDuplicateUpload, newUploadId, type SavedSession, type UploadId } from './saved-client'

type EncryptedUpload = { file: File; id: UploadId }

export function useOrganizationBackup({ session, run, refreshOrganization, setNotice }: {
  session: RefObject<SavedSession | null>
  run: (label: string, fallback: string, work: () => Promise<void>) => Promise<void>
  refreshOrganization: (account: number) => Promise<TelegramIndexData>
  setNotice: (message: string) => void
}) {
  const [backup, setBackup] = useState<TelegramIndexData>()
  const [encryptedUpload, setEncryptedUpload] = useState<EncryptedUpload>()

  function exportBackup() {
    const client = session.current
    if (!client) return
    void run('Preparing backup…', 'Could not export this backup.', async () => {
      const data = await readTelegramIndex(client.accountId)
      const backup = createIndexBackup(client.accountId, data)
      const name = `limitless-index-${new Date().toISOString().slice(0, 10)}.json`
      if (isNativeApp) {
        setNotice(await exportDeviceFile(backup, name, 'save'))
        return
      }
      const url = URL.createObjectURL(backup)
      const link = document.createElement('a')
      link.href = url
      link.download = name
      document.body.append(link)
      link.click()
      link.remove()
      setTimeout(() => URL.revokeObjectURL(url), 3000)
      setNotice('Organization backup exported.')
    })
  }

  function chooseBackup(file: File) {
    const client = session.current
    if (!client) return
    void run('Checking backup…', 'Could not open this backup.', async () => {
      setBackup(undefined)
      setBackup(await openIndexBackup(file, client.accountId))
    })
  }

  async function sendEncrypted(client: SavedSession, upload: EncryptedUpload) {
    try {
      await client.uploadEncryptedIndex(upload.file, upload.id)
      setNotice('Encrypted backup saved in Telegram Saved Messages.')
    } catch (reason) {
      if (!isDuplicateUpload(reason)) throw reason
      setNotice('Telegram already received this upload ID. Load the latest encrypted backup to verify it.')
    }
    setEncryptedUpload(undefined)
  }

  function saveEncrypted(passphrase: string) {
    const client = session.current
    if (!client || encryptedUpload) return
    void run('Encrypting and saving the organization backup…', 'Could not save this encrypted backup. Retry the pending upload if shown.', async () => {
      const data = await readTelegramIndex(client.accountId)
      const index = createIndexBackup(client.accountId, { ...data, subgroups: data.subgroups.filter((group) => 'peer' in group) })
      const upload = { file: await encryptIndexBackup(index, passphrase), id: newUploadId() }
      setEncryptedUpload(upload)
      await sendEncrypted(client, upload)
    })
  }

  function retryEncrypted() {
    const client = session.current
    if (!client || !encryptedUpload) return
    void run('Retrying the encrypted backup…', 'Could not retry the encrypted backup.', () => sendEncrypted(client, encryptedUpload))
  }

  function loadEncrypted(passphrase: string) {
    const client = session.current
    if (!client) return
    void run('Loading the encrypted backup from Saved Messages…', 'Could not load the encrypted backup.', async () => {
      setBackup(undefined)
      checkBackupPassphrase(passphrase)
      const encrypted = await client.latestEncryptedIndex()
      setBackup(await openEncryptedIndex(encrypted, passphrase, client.accountId))
      setNotice('Backup unlocked. Review its contents before restoring.')
    })
  }

  function restoreBackup() {
    const client = session.current
    if (!client || !backup) return
    void run('Restoring backup…', 'Could not restore organization from the backup.', async () => {
      const result = await restoreTelegramIndex(client.accountId, backup)
      await refreshOrganization(client.accountId)
      setBackup(undefined)
      setNotice(`Restored ${result.addedFolders.length} albums and ${result.importedCount} records. ${result.skipped} records skipped.`)
    })
  }

  return {
    reset: () => { setBackup(undefined); setEncryptedUpload(undefined) },
    controls: {
      draft: backup, onExport: exportBackup, onChoose: chooseBackup, onRestore: restoreBackup,
      onCancel: () => setBackup(undefined), hasRetry: Boolean(encryptedUpload),
      onSaveEncrypted: saveEncrypted, onLoadEncrypted: loadEncrypted, onRetryEncrypted: retryEncrypted,
      onDiscardEncrypted: () => setEncryptedUpload(undefined),
    },
  }
}

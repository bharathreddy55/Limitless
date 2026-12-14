import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import { chromium } from 'playwright'
import { preview } from 'vite'
import { build } from 'esbuild'

test('migrates legacy albums, isolates account pickers, and restores organization backups', { timeout: 45000 }, async () => {
  const server = await preview({ configFile: false, preview: { host: '127.0.0.1', port: 0 } })
  let browser
  try {
    const origin = `http://127.0.0.1:${server.httpServer.address().port}`
    browser = await chromium.launch({ executablePath: process.env.LIMITLESS_TEST_CHROMIUM })
    const context = await browser.newContext()
    await context.route('**/__legacy-fixture', route => route.fulfill({ contentType: 'text/html', body: '<title>Legacy fixture</title>' }))
    await context.route('**/__limitless/telegram-config', route => route.fulfill({ json: { apiId: 1, apiHash: 'a'.repeat(32) } }))
    await context.route('**/assets/client-constructor-*.js', route => route.fulfill({
      contentType: 'text/javascript',
      body: `export class TelegramClient {
        async call(request) {
          if (request._ === 'help.getConfig') return { testMode: false }
          if (request._ === 'messages.getHistory') return { _: 'messages.messages', messages: [] }
          return []
        }
        async sendCode() { return { type: 'app', phoneCodeHash: 'fixture' } }
        async signIn() { return { id: window.fixtureAccount } }
        async getMe() { return { id: window.fixtureAccount } }
        async exportSession() { return 'fixture-session' }
        async *iterDialogs() {}
        async *iterSearchMessages() {}
        async getHistory() { return [] }
        async notifyLoggedOut() {}
        async destroy() {}
      }`,
    }))
    await context.routeWebSocket('**/*', socket => socket.close())
    const page = await context.newPage()
    await page.goto(origin + '/__legacy-fixture')
    await page.evaluate(() => new Promise((resolve, reject) => {
      const request = indexedDB.open('limitless-library', 1)
      request.onupgradeneeded = () => {
        const folders = request.result.createObjectStore('folders', { keyPath: 'id' })
        const files = request.result.createObjectStore('files', { keyPath: 'id' })
        const preferences = request.result.createObjectStore('preferences')
        const folder = (id, name, parentId = null) => folders.add({ id, name, parentId, color: 'mint' })
        folder('a', 'Account A album')
        folder('child', 'Account A child', 'a')
        folder('b', 'Account B album')
        folder('local', 'Device album')
        folder('shared', 'Previously shared album')
        files.add({ id: 'device-file', name: 'device.txt', folderId: 'shared', content: new Blob(['device']), addedAt: 1, favorite: false })
        preferences.put(true, 'initialized')
        preferences.put('child', 'telegram-album:17:child')
        preferences.put('b', 'telegram-album:29:b')
        preferences.put({ id: 'telegram:17:self:41', folderId: 'shared', favorite: true, tags: ['preserve'] }, 'telegram:17:self:41')
      }
      request.onsuccess = () => { request.result.close(); resolve() }
      request.onerror = () => reject(request.error)
    }))
    await page.goto(origin)

    async function signIn(id) {
      await page.evaluate(account => { window.fixtureAccount = account }, id)
      await page.getByLabel('Country code', { exact: true }).selectOption('US')
      await page.getByLabel('Phone number', { exact: true }).fill('5550100101')
      await page.getByRole('button', { name: 'Request sign-in code' }).click()
      await page.getByLabel('Sign-in code', { exact: true }).fill('12345')
      await page.getByRole('button', { name: 'Verify and sign in' }).click()
      await page.getByRole('heading', { name: 'Telegram albums', exact: true }).waitFor()
    }

    const card = name => page.locator('.telegram-album-grid').getByRole('button', { name, exact: true })
    async function folderOptions() {
      const settings = page.locator('.saved-subgroups').filter({ has: page.locator('summary', { hasText: /^Telegram subgroups$/ }) })
      await settings.locator('summary').click()
      return settings.locator('select[name=album] option').allTextContents()
    }
    await signIn(17)
    await card('Account A album').waitFor()
    assert.deepEqual((await folderOptions()).sort(), ['Account A album', 'Account A album / Account A child', 'Previously shared album'].sort())
    await card('Account A album').click()
    await page.getByRole('heading', { name: 'Account A album', exact: true }).waitFor()
    const previousAccountRoute = await page.evaluate(() => history.state)
    await page.getByRole('button', { name: 'Sign out', exact: true }).click()
    await page.evaluate(state => history.replaceState(state, '', '#telegram-album'), previousAccountRoute)
    await signIn(29)
    assert.deepEqual(await folderOptions(), ['Account B album'])
    assert.equal(await card('Account A album').count(), 0)

    const backupPanel = page.locator('details').filter({ has: page.locator('summary', { hasText: /^Organization backup$/ }) })
    await backupPanel.getByText('Organization backup', { exact: true }).click()
    const folder = { id: 'backup-album', name: 'Backup album', color: 'mint', parentId: null }
    const legacy = {
      format: 'limitless-telegram-index', version: 1, accountId: 29,
      folders: [folder], albumIds: [folder.id], metadata: [], subgroups: [],
    }
    async function restore(data) {
      await backupPanel.locator('input[accept="application/json,.json"]').setInputFiles({
        name: 'organization.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(data)),
      })
      await backupPanel.getByRole('button', { name: 'Restore backup' }).click()
    }
    await restore(legacy)
    await card(folder.name).waitFor()
    const cover = {
      key: 'path:' + JSON.stringify([folder.name]),
      image: await page.evaluate(() => document.createElement('canvas').toDataURL('image/jpeg')),
    }
    const deletedAlbum = { key: 'path:["Deleted fixture"]', label: 'Deleted fixture' }
    const current = { ...legacy, version: 2, covers: [cover], deletedAlbums: [deletedAlbum] }
    await restore(current)
    await card(folder.name).locator('img').waitFor()
    await page.getByText(deletedAlbum.label, { exact: true }).waitFor({ state: 'attached' })
    await restore(current)
    await page.getByText('Restored 0 albums and 0 records. 2 records skipped.').waitFor()
    const downloadPending = page.waitForEvent('download')
    await backupPanel.getByRole('button', { name: 'Export backup' }).click()
    const download = await downloadPending
    const exported = JSON.parse(await readFile(await download.path(), 'utf8'))
    assert.deepEqual(exported.covers, [cover])
    assert.deepEqual(exported.deletedAlbums, [deletedAlbum])

    await page.getByRole('button', { name: 'New album', exact: true }).click()
    await page.getByLabel('Album name').fill('Account A album')
    await page.getByRole('button', { name: 'Create album', exact: true }).click()
    await page.getByRole('heading', { name: 'Account A album', exact: true }).waitFor()
    assert.equal(await card('Account A child').count(), 0)
    await page.getByRole('button', { name: 'Local library', exact: true }).click()
    await page.getByRole('navigation', { name: 'Library navigation' }).getByRole('button', { name: 'Albums', exact: true }).click()
    await page.getByRole('button', { name: /^Device album/ }).waitFor()
    await page.getByRole('button', { name: /^Previously shared album/ }).waitFor()
    assert.equal(await page.getByRole('button', { name: /^Account [AB] album/ }).count(), 0)
  } finally {
    await browser?.close()
    await server.close()
  }
})

test('recovers covers across site addresses and resumes a rate-limited upload batch', async () => {
  const { outputFiles: [module] } = await build({
    stdin: {
      contents: `
        export * from './src/telegram/cover-sync'
        export * from './src/storage'
        export { findSavedCoverRecords } from './src/telegram/saved-client'
        export { withUploadCooldown } from './src/telegram/upload-cooldown'
        export { describeFailure, telegramWaitSeconds } from './src/telegram/connection'
        export { tl } from '@mtcute/web'
      `,
      resolveDir: process.cwd(),
    },
    bundle: true, write: false, format: 'esm', platform: 'browser',
  })
  const chromiumBrowser = await chromium.launch({ executablePath: process.env.LIMITLESS_TEST_CHROMIUM })
  try {
    const context = await chromiumBrowser.newContext()
    const messages = []
    await context.exposeBinding('coverCloud', async (_, action, parameter) => {
      if (action === 'list') return messages.map(({ payload, ...header }) => header)
      if (action === 'download') return messages.find(message => message.id === parameter).payload
      const id = messages.length + 1
      const [, hash, operation] = /^limitless-cover-(\w+)-([\w-]+)\.ltc$/.exec(parameter.name)
      messages.push({ id, name: parameter.name, hash, operation, payload: parameter.payload })
      if (id === 1) throw new Error('Network dropped after Telegram received the upload')
      return id
    })
    await context.route('https://*.limitless.test/**', route => route.request().url().endsWith('/cover.js')
      ? route.fulfill({ contentType: 'text/javascript', body: module.text })
      : route.fulfill({ contentType: 'text/html', body: '<title>Cover sync fixture</title>' }))
    const previewPage = await context.newPage()
    const productionPage = await context.newPage()
    await previewPage.goto('https://preview.limitless.test/')
    await productionPage.goto('https://production.limitless.test/')
    const key = 'path:["Family","Photos"]'
    const image = await previewPage.evaluate(async key => {
      const storage = await import('/cover.js')
      await storage.loadLibrary()
      const image = document.createElement('canvas').toDataURL('image/jpeg')
      const index = await storage.readTelegramIndex(17)
      await storage.restoreTelegramIndex(17, { ...index, covers: [{ key, image }] })
      return image
    }, key)
    async function sync(page, account = 17) {
      return page.evaluate(async account => {
        const { syncAlbumCovers, readAlbumCovers } = await import('/cover.js')
        await syncAlbumCovers({
          accountId: account,
          async findCoverRecords() {
            const latest = new Map()
            const confirmed = new Map()
            if (account === 17) for (const header of await window.coverCloud('list')) {
              latest.set(header.hash, { ...header, media: header.id })
              confirmed.set(header.operation, header)
            }
            return { latest, confirmed }
          },
          async downloadCoverRecord(id) { return new Blob([await window.coverCloud('download', id)]) },
          async publishCoverRecord(file) { return window.coverCloud('publish', { name: file.name, payload: await file.text() }) },
        }, new AbortController().signal)
        return readAlbumCovers(account)
      }, account)
    }
    await assert.rejects(() => sync(previewPage), /Couldn’t save one or more album covers to Telegram/)
    assert.deepEqual(await sync(previewPage), [{ key, image }])
    assert.equal(messages.length, 1)
    assert.deepEqual(await sync(productionPage), [{ key, image }])
    assert.deepEqual(await sync(productionPage, 29), [])
    await productionPage.evaluate(async key => (await import('/cover.js')).saveTelegramCover(17, key), key)
    assert.deepEqual(await sync(productionPage), [])
    assert.deepEqual(await sync(previewPage), [])
    assert.equal(messages.length, 2)

    const batch = await productionPage.evaluate(async () => {
      const { withUploadCooldown, describeFailure, telegramWaitSeconds, tl } = await import('/cover.js')
      const state = { until: 0 }
      const controller = new AbortController()
      const completed = []
      const retried = []
      const waits = []
      const flood = text => tl.RpcError.fromTl({ errorCode: 420, errorMessage: text })
      for (let image = 1; image <= 800; image++) {
        await withUploadCooldown(state, controller.signal, async () => {
          if ((image === 75 || image === 150) && !retried.includes(image)) {
            retried.push(image)
            throw flood(image === 75 ? 'FLOOD_WAIT_1' : 'FLOOD_PREMIUM_WAIT_1')
          }
          if (Date.now() < state.until) throw Error('Retried before the required wait')
          completed.push(image)
        }, deadline => { if (deadline) waits.push(image) })
      }
      const pause = new AbortController()
      state.until = Date.now() + 10000
      let paused = false
      await withUploadCooldown(state, pause.signal, async () => { throw Error('Paused upload sent early') }, deadline => {
        if (deadline) queueMicrotask(() => pause.abort())
      }).catch(error => { paused = error.name === 'AbortError' })
      return {
        first: completed[0], last: completed.at(-1), total: completed.length, unique: new Set(completed).size,
        retried, waits, paused, waitPreserved: state.until > Date.now(),
        slowMode: telegramWaitSeconds(flood('SLOWMODE_WAIT_4')),
        unknownHandled: telegramWaitSeconds(flood('FLOOD')) !== undefined,
        detail: describeFailure(flood('FLOOD_WAIT_13'), 'Upload failed.', 'production'),
      }
    })
    assert.deepEqual(batch, {
      first: 1, last: 800, total: 800, unique: 800, retried: [75, 150], waits: [75, 150],
      paused: true, waitPreserved: true, slowMode: 4, unknownHandled: false,
      detail: 'Telegram asks you to wait 13 seconds before trying again.',
    })

    const deadline = Date.now() + 35 * 60 * 1000
    await productionPage.evaluate(async waitUntil => {
      const { saveUploadBatch } = await import('/cover.js')
      await saveUploadBatch(17, {
        id: 'large-batch', destination: 'Nested album',
        route: { kind: 'archive', albumId: null, path: ['Trip'], chatId: -37 },
        source: { chatId: -37, title: 'Trip', archive: true },
        priorCount: 78, priorConfirmed: 78, waitUntil,
        files: [{ id: { low: 9, high: 17 }, name: 'remaining.jpg', file: new File(['real staged data'], 'remaining.jpg'), checkpoint: {
          accepted: true, messageId: 501, document: { id: '999', accessHash: '777', fileReference: new Uint8Array([4, 2]) },
        } }],
      })
    }, deadline)
    await productionPage.reload()
    const saved = await productionPage.evaluate(async () => {
      const { readSavedUpload, takeSavedUpload } = await import('/cover.js')
      const otherAccount = await readSavedUpload(29)
      const claims = await Promise.all([takeSavedUpload(17, 'large-batch'), takeSavedUpload(17, 'large-batch')])
      const claimed = claims.find(Boolean)
      const item = claimed.files[0]
      return {
        isolated: otherAccount === undefined, claimCount: claims.filter(Boolean).length,
        data: await item.file.text(), name: item.file.name, uploadId: item.id,
        documentId: item.checkpoint.document.id, reference: [...item.checkpoint.document.fileReference],
        alreadySent: item.checkpoint.accepted && item.checkpoint.messageId === 501,
        confirmed: claimed.priorConfirmed, waitUntil: claimed.waitUntil,
      }
    })
    assert.deepEqual(saved, {
      isolated: true, claimCount: 1, data: 'real staged data', name: 'remaining.jpg', uploadId: { low: 9, high: 17 },
      documentId: '999', reference: [4, 2], alreadySent: true, confirmed: 78, waitUntil: deadline,
    })

    const result = await productionPage.evaluate(async ({ name, operation }) => {
      const { coverCaption, findSavedCoverRecords } = await import('/cover.js')
      const document = { _: 'document', size: 100, attributes: [{ _: 'documentAttributeFilename', fileName: name }] }
      const record = (id, userId) => ({
        _: 'message', id, peerId: { _: 'peerUser', userId }, message: coverCaption,
        media: { _: 'messageMediaDocument', document }, date: 1,
      })
      const calls = []
      const matches = await findSavedCoverRecords({
        async call(request) {
          calls.push([request._, request.offsetId])
          if (request._ === 'messages.search') throw new Error('Search unavailable')
          if (request.offsetId) return { _: 'messages.messages', messages: [record(10, 17), record(11, 29)] }
          // Telegram can return a short slice with older messages still available.
          const recent = Array.from({ length: 5 }, (_, i) => ({
            _: 'message', id: 16 - i, peerId: { _: 'peerUser', userId: 17 }, message: `Ordinary message ${i}`,
            get media() { throw new Error('Unrelated media should not be parsed') },
          }))
          return { _: 'messages.messagesSlice', messages: recent }
        },
      }, 17, new AbortController().signal)
      const searchOnly = await findSavedCoverRecords({
        async call(request) {
          if (request._ === 'messages.getHistory') throw new TypeError('Unclassified local failure')
          return { _: 'messages.messages', messages: [record(10, 17)] }
        },
      }, 17, new AbortController().signal)
      return { calls, id: matches.confirmed.get(operation)?.id, count: matches.latest.size,
        recoveredFromSearch: searchOnly.latest.size, warning: searchOnly.warning?.message }
    }, messages[0])
    assert.deepEqual(result, {
      calls: [['messages.getHistory', 0], ['messages.search', 0], ['messages.getHistory', 12]],
      id: 10, count: 1, recoveredFromSearch: 1, warning: 'Couldn’t read recent Saved Messages (COVER-HISTORY-TYPE).',
    })
  } finally {
    await chromiumBrowser.close()
  }
})

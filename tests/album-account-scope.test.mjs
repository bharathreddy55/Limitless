import assert from 'node:assert/strict'
import test from 'node:test'
import { chromium } from 'playwright'
import { preview } from 'vite'

test('migrates legacy Telegram albums and isolates account pickers', { timeout: 45000 }, async () => {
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
        async call(request) { return request._ === 'help.getConfig' ? { testMode: false } : [] }
        async sendCode() { return { type: 'app', phoneCodeHash: 'fixture' } }
        async signIn() { return { id: window.fixtureAccount } }
        async getMe() { return { id: window.fixtureAccount } }
        async exportSession() { return 'fixture-session' }
        async *iterDialogs() {}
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
    await page.getByRole('button', { name: 'Sign out', exact: true }).click()
    await signIn(29)
    assert.deepEqual(await folderOptions(), ['Account B album'])
    assert.equal(await card('Account A album').count(), 0)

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

import assert from 'node:assert/strict'
import test from 'node:test'
import { chromium } from 'playwright'
import { preview } from 'vite'

test('web and native sign-in and narrow-screen library controls remain usable', { timeout: 90000 }, async () => {
  const server = await preview({ configFile: false, preview: { host: '127.0.0.1', port: 0, strictPort: true } })
  try {
    const { port } = server.httpServer.address()
    const origin = `http://127.0.0.1:${port}`
    const browser = await chromium.launch({ executablePath: process.env.LIMITLESS_TEST_CHROMIUM })
    try {
      const errors = []
      let configRequests = 0
      const open = async (width, platform) => {
        const context = await browser.newContext({ viewport: { width, height: 844 }, hasTouch: width < 500 })
        if (platform) await context.addInitScript((platform) => {
          let configured = false
          if (platform === 'ios') window.webkit = { messageHandlers: { bridge: {} } }
          else window.androidBridge = {}
          window.Capacitor = {
            PluginHeaders: [{
              name: 'LimitlessDevice',
              methods: ['status', 'configure'].map((name) => ({ name, rtype: 'promise' })),
            }],
            nativePromise: async (plugin, method, options) => {
              if (plugin === 'LimitlessDevice' && method === 'status') return { configured, savedSession: false }
              if (plugin === 'LimitlessDevice' && method === 'configure' && options.apiId === 1) {
                configured = true
                return
              }
              throw new Error('Unexpected request to the native bridge')
            },
          }
        }, platform)
        await context.route('**/*', async (route) => {
          const url = new URL(route.request().url())
          if (url.origin !== origin) return route.abort()
          if (url.pathname === '/__limitless/telegram-config') {
            configRequests++
            return route.fulfill({ status: 503, body: '' })
          }
          return route.continue()
        })
        await context.routeWebSocket('**/*', (socket) => socket.close())
        const page = await context.newPage()
        page.on('pageerror', (error) => errors.push(error.message))
        await page.goto(origin)
        await page.getByRole('heading', { name: 'Sign in to Limitless' }).waitFor()
        return page
      }

      const desktop = await open(1280)
      await desktop.getByLabel('Country code', { exact: true }).focus()
      await desktop.keyboard.press('Tab')
      assert.ok(await desktop.getByLabel('Phone number', { exact: true }).evaluate((input) => input === document.activeElement))
      await desktop.getByRole('button', { name: 'Local library' }).click()
      await desktop.getByRole('button', { name: 'Telegram', exact: true }).click()
      await desktop.getByRole('heading', { name: 'Sign in to Limitless' }).waitFor()

      const mobile = await open(390)
      assert.ok(await mobile.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
      await mobile.getByLabel('Country code', { exact: true }).selectOption('US')
      await mobile.getByLabel('Phone number', { exact: true }).fill('5550100101')
      await mobile.getByRole('button', { name: 'Request sign-in code' }).click()
      await mobile.getByRole('alert').filter({ hasText: 'Telegram sign-in needs to be configured on this Limitless server.' }).waitFor()

      const setupFile = {
        name: 'limitless-setup.json',
        mimeType: 'application/json',
        buffer: Buffer.from(JSON.stringify({
          format: 'limitless-android-setup', version: 1, apiId: 1, apiHash: '0'.repeat(32),
        })),
      }
      for (const [platform, name] of [['ios', 'iOS'], ['android', 'Android']]) {
        const phone = await open(320, platform)
        await phone.getByLabel(`Choose ${name} setup file`, { exact: true }).setInputFiles(setupFile)
        await phone.getByLabel('Phone number', { exact: true }).waitFor()
        assert.ok(await phone.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
        await phone.getByRole('button', { name: 'Local library' }).click()
        assert.ok(await phone.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
        await phone.setViewportSize({ width: 420, height: 844 })
        assert.ok(await phone.locator('.topbar').evaluate((header) =>
          header.querySelector('.brand').getBoundingClientRect().right <= header.querySelector('.top-actions').getBoundingClientRect().left))
        const nav = phone.getByRole('navigation', { name: 'Library navigation' })
        await nav.getByRole('button', { name: 'Albums' }).click()
        assert.equal(await nav.getByRole('button', { name: 'Albums' }).getAttribute('aria-current'), 'page')
        await phone.getByRole('button', { name: 'New album', exact: true }).click()
        const dialog = phone.getByRole('dialog', { name: 'New album' })
        await dialog.getByLabel('Album name').fill('Weekend')
        await dialog.getByRole('button', { name: 'Create album' }).click()
        await phone.getByRole('heading', { name: 'Weekend', exact: true }).waitFor()
      }

      assert.equal(configRequests, 1)
      assert.deepEqual(errors, [])
    } finally {
      await browser.close()
    }
  } finally {
    await server.close()
  }
})

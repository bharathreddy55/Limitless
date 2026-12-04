import assert from 'node:assert/strict'
import test from 'node:test'
import { chromium } from 'playwright'
import { preview } from 'vite'

test('the production bundle opens web sign-in and uses the iOS setup bridge', { timeout: 90000 }, async () => {
  const server = await preview({ configFile: false, preview: { host: '127.0.0.1', port: 0, strictPort: true } })
  try {
    const { port } = server.httpServer.address()
    const origin = `http://127.0.0.1:${port}`
    const browser = await chromium.launch({ executablePath: process.env.LIMITLESS_TEST_CHROMIUM })
    try {
      const errors = []
      let configRequests = 0
      const open = async (width, ios = false) => {
        const context = await browser.newContext({ viewport: { width, height: 844 } })
        if (ios) await context.addInitScript(() => {
          let configured = false
          window.webkit = { messageHandlers: { bridge: {} } }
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
              throw new Error('Unexpected request to the iOS bridge')
            },
          }
        })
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
      await desktop.getByRole('button', { name: 'Saved Messages' }).click()
      await desktop.getByRole('heading', { name: 'Sign in to Limitless' }).waitFor()

      const mobile = await open(390)
      assert.ok(await mobile.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
      await mobile.getByLabel('Country code', { exact: true }).selectOption('US')
      await mobile.getByLabel('Phone number', { exact: true }).fill('5550100101')
      await mobile.getByRole('button', { name: 'Request sign-in code' }).click()
      await mobile.getByRole('alert').filter({ hasText: 'Telegram sign-in needs to be configured on this Limitless server.' }).waitFor()

      const iphone = await open(390, true)
      const setup = iphone.getByLabel('Choose iOS setup file', { exact: true })
      await setup.setInputFiles({
        name: 'limitless-setup.json',
        mimeType: 'application/json',
        buffer: Buffer.from(JSON.stringify({
          format: 'limitless-android-setup', version: 1, apiId: 1, apiHash: '0'.repeat(32),
        })),
      })
      await iphone.getByLabel('Phone number', { exact: true }).waitFor()

      assert.equal(configRequests, 1)
      assert.deepEqual(errors, [])
    } finally {
      await browser.close()
    }
  } finally {
    await server.close()
  }
})

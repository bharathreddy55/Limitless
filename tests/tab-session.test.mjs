import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import { chromium, firefox, webkit } from 'playwright'
import { preview } from 'vite'

const browserTypes = { chromium, firefox, webkit }
const browserNames = (process.env.LIMITLESS_TEST_SESSION_BROWSERS ?? 'chromium').split(',')
const deployment = JSON.parse(await readFile('vercel.json', 'utf8'))
const headers = Object.fromEntries(deployment.headers[0].headers.map(({ key, value }) => [key, value]))

for (const name of browserNames) {
  test(`${name} restricts tab sign-in to its browser context`, { timeout: 30000 }, async () => {
    const server = await preview({ configFile: false, preview: { host: '127.0.0.1', port: 0, headers } })
    let browser
    try {
      browser = await browserTypes[name].launch({
        executablePath: name === 'chromium' ? process.env.LIMITLESS_TEST_CHROMIUM : undefined,
      })
      const origin = `http://127.0.0.1:${server.httpServer.address().port}`
      const response = await fetch(origin)
      assert.equal(response.headers.get('content-security-policy'), headers['Content-Security-Policy'])
      const shared = await browser.newContext()
      const isolated = await browser.newContext()
      async function open(context) {
        const page = await context.newPage()
        await page.goto(origin)
        await page.getByRole('heading', { name: 'Sign in to Limitless' }).waitFor()
        assert.equal(await page.evaluate(() => {
          const probe = document.createElement('script')
          probe.textContent = 'document.body.dataset.inlineProbe = "executed"'
          document.body.append(probe)
          probe.remove()
          return document.body.dataset.inlineProbe
        }), undefined)
        return page
      }
      const one = await open(shared)
      const two = await open(shared)
      const other = await open(isolated)
      if (!await one.evaluate(() => typeof SharedWorker !== 'undefined')) {
        await Promise.all([one, two, other].map(page => page.getByLabel('Phone number', { exact: true }).waitFor()))
        return
      }
      const attach = page => page.evaluate(() => new Promise((resolve, reject) => {
        const worker = new SharedWorker('/limitless-tab-session.js', 'limitless-test-session')
        worker.onerror = () => reject(new Error('Could not start the tab session worker.'))
        window.testSessionPort = worker.port
        worker.port.onmessage = ({ data }) => {
          window.testSessionSnapshot = data
          resolve(data)
        }
      }))
      const empty = { version: 'empty', session: null }
      assert.deepEqual(await attach(one), empty)
      assert.deepEqual(await attach(two), empty)
      assert.deepEqual(await attach(other), empty)
      const replace = (page, data) => page.evaluate(message => {
        window.testSessionPort.postMessage({ type: 'replace', ...message })
      }, data)
      const synthetic = { account: 17, credential: 'synthetic-test-session' }
      await replace(one, { previous: 'empty', version: 'signed-in', session: synthetic })
      await two.waitForFunction(() => window.testSessionSnapshot?.version === 'signed-in')
      assert.deepEqual(await two.evaluate(() => window.testSessionSnapshot.session), synthetic)
      assert.deepEqual(await other.evaluate(() => window.testSessionSnapshot), empty)
      await replace(two, { previous: 'signed-in', version: 'signed-out', session: null })
      await one.waitForFunction(() => window.testSessionSnapshot?.version === 'signed-out')
      assert.equal(await one.evaluate(() => window.testSessionSnapshot.session), null)
    } finally {
      await browser?.close()
      await server.close()
    }
  })
}

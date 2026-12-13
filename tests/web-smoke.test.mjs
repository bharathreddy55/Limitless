import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import { chromium } from 'playwright'
import { preview } from 'vite'

test('web and native sign-in and narrow-screen library controls remain usable', { timeout: 90000 }, async t => {
  const deployment = JSON.parse(await readFile('vercel.json', 'utf8'))
  const headers = Object.fromEntries(deployment.headers[0].headers.map(({ key, value }) => [key, value]))
  const server = await preview({ configFile: false, preview: { host: '127.0.0.1', port: 0, strictPort: true, headers } })
  try {
    const { port } = server.httpServer.address()
    const origin = `http://127.0.0.1:${port}`
    const browser = await chromium.launch({ executablePath: process.env.LIMITLESS_TEST_CHROMIUM })
    try {
      const sizes = [320, 375, 390, 430, 768, 1024, 1280, 1440, 1920]
      const checkReflow = async (page, screen) => {
        for (const width of sizes) {
          await page.setViewportSize({ width, height: 640 })
          assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${screen} overflow at ${width}px`)
        }
      }
      const checkSignInCenter = async (page, title) => {
        const panel = page.getByRole('region', { name: title, exact: true })
        await panel.waitFor()
        assert.ok(await panel.evaluate(element => {
          const card = element.getBoundingClientRect()
          const available = element.parentElement.getBoundingClientRect()
          return Math.abs(card.left + card.width / 2 - innerWidth / 2) < 2 &&
            Math.abs(card.top + card.height / 2 - (available.top + available.height / 2)) < 2
        }), `${title} is centered`)
      }

      await t.test('local library and native sign-in reflow', async () => {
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
              methods: ['status', 'configure', 'beginFile', 'appendFile', 'openFile', 'discardFile'].map((name) => ({ name, rtype: 'promise' })),
            }],
            nativePromise: async (plugin, method, options) => {
              if (plugin === 'LimitlessDevice' && method === 'status') return { configured, savedSession: false }
              if (plugin === 'LimitlessDevice' && method === 'configure' && options.apiId === 1) {
                configured = true
                return
              }
              if (platform === 'android' && plugin === 'LimitlessDevice') {
                if (method === 'beginFile' && options.mime === 'application/pdf') return { key: 'fixture-pdf' }
                if (options.key === 'fixture-pdf' && ['appendFile', 'discardFile'].includes(method)) return
                if (options.key === 'fixture-pdf' && method === 'openFile') { window.openedPdf = true; return }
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
        await desktop.setViewportSize({ width: 2400, height: 1100 })
        await checkSignInCenter(desktop, 'Sign in to Limitless')
        await checkReflow(desktop, 'Sign-in')
        await desktop.setViewportSize({ width: 320, height: 640 })
        const submit = desktop.getByRole('button', { name: 'Request sign-in code' })
        assert.ok(await submit.evaluate(el => el.getBoundingClientRect().bottom <= innerHeight))
        assert.ok(await desktop.evaluate(() => performance.getEntriesByType('resource')
        .every(entry => !entry.name.includes('client-constructor'))))
        assert.ok(await desktop.evaluate(() => performance.getEntriesByType('resource')
        .every(entry => !entry.name.includes('dolomites.jpg'))))
        await submit.click()
        assert.ok(await desktop.getByLabel('Phone number', { exact: true }).evaluate(input => input.validity.valueMissing))
        await desktop.getByLabel('Country code', { exact: true }).focus()
        await desktop.keyboard.press('Tab')
        assert.ok(await desktop.getByLabel('Phone number', { exact: true }).evaluate((input) => input === document.activeElement))
        await desktop.getByRole('button', { name: 'Local library' }).click()
        const navigation = desktop.getByRole('navigation', { name: 'Library navigation' })
        await desktop.getByRole('button', { name: 'Open Dolomites.jpg', exact: true }).waitFor()
        const favorite = desktop.getByRole('button', { name: 'Favorite Dolomites.jpg', exact: true })
        assert.equal(await favorite.getAttribute('aria-pressed'), 'true')
        await favorite.click()
        await desktop.waitForFunction(() => document.querySelector('[aria-label="Favorite Dolomites.jpg"]')?.getAttribute('aria-pressed') === 'false')
        await desktop.reload()
        await desktop.getByRole('button', { name: 'Local library' }).click()
        await favorite.waitFor()
        assert.equal(await favorite.getAttribute('aria-pressed'), 'false')
        assert.ok(await desktop.evaluate(() => performance.getEntriesByType('resource').every(entry => !entry.name.includes('dolomites.jpg'))))
        await desktop.getByRole('button', { name: 'Open Dolomites.jpg', exact: true }).click()
        const photo = desktop.getByRole('dialog', { name: 'Dolomites.jpg', exact: true })
        await photo.getByRole('img', { name: 'Dolomites.jpg', exact: true }).waitFor()
        await desktop.setViewportSize({ width: 360, height: 400 })
        await photo.locator('.photo-frame img.photo-ready').waitFor()
        const rotatePhoto = photo.getByRole('button', { name: 'Rotate clockwise 90 degrees', exact: true })
        for (let turns = 1; turns <= 5; turns++) {
          await rotatePhoto.click()
          assert.equal(await photo.getByRole('img', { name: 'Dolomites.jpg', exact: true }).getAttribute('data-rotation'), String(turns % 4))
        }
        assert.ok(await photo.evaluate(dialog => {
          const image = dialog.querySelector('.photo-frame img')
          const timeline = dialog.querySelector('.photo-timeline')
          const style = getComputedStyle(image)
          const rotation = new DOMMatrixReadOnly(style.transform)
          return style.objectFit === 'contain' && Math.abs(rotation.a) < .01 && Math.abs(rotation.b - 1) < .01 &&
            image.getBoundingClientRect().bottom <= timeline.getBoundingClientRect().top + 1 &&
            timeline.getBoundingClientRect().bottom <= dialog.getBoundingClientRect().bottom
        }))
        await desktop.setViewportSize({ width: 320, height: 640 })
        const photoTimeline = photo.getByRole('region', { name: 'Photo timeline' })
        assert.equal(await photoTimeline.getByRole('button', { name: 'View Dolomites.jpg' }).getAttribute('aria-current'), 'true')
        await photoTimeline.getByRole('button', { name: 'View Lakeside boats.jpg' }).click()
        const nextPhoto = desktop.getByRole('dialog', { name: 'Lakeside boats.jpg', exact: true })
        await nextPhoto.getByRole('img', { name: 'Lakeside boats.jpg', exact: true }).waitFor()
        assert.equal(await nextPhoto.getByRole('img', { name: 'Lakeside boats.jpg', exact: true }).getAttribute('data-rotation'), '0')
        await desktop.keyboard.press('ArrowLeft')
        await photo.getByRole('img', { name: 'Dolomites.jpg', exact: true }).waitFor()
        assert.equal(await photo.getByRole('img', { name: 'Dolomites.jpg', exact: true }).getAttribute('data-rotation'), '1')
        const photoActions = photo.getByRole('button', { name: 'Photo actions', exact: true })
        assert.equal(await photoActions.getAttribute('aria-expanded'), 'false')
        assert.equal(await photo.getByRole('link', { name: 'Download', exact: true }).count(), 0)
        await photoActions.click()
        await photo.getByRole('link', { name: 'Download', exact: true }).waitFor()
        assert.equal(await photo.getByRole('button', { name: 'Favorite', exact: true }).getAttribute('aria-pressed'), 'false')
        await photoActions.click()
        await photo.getByRole('link', { name: 'Download', exact: true }).waitFor({ state: 'hidden' })
        await photo.getByRole('button', { name: 'Next photo', exact: true }).click()
        await nextPhoto.getByRole('img', { name: 'Lakeside boats.jpg', exact: true }).waitFor()
        await desktop.keyboard.press('ArrowLeft')
        await photo.getByRole('img', { name: 'Dolomites.jpg', exact: true }).waitFor()
        await desktop.keyboard.press('ArrowRight')
        await nextPhoto.getByRole('button', { name: 'Previous photo', exact: true }).click()
        await photo.getByRole('img', { name: 'Dolomites.jpg', exact: true }).waitFor()
        await desktop.keyboard.press('Escape')
        for (const name of ['Gallery', 'Files', 'Favorites', 'Albums']) {
        await navigation.getByRole('button', { name, exact: true }).click()
        await desktop.getByRole('heading', { name, exact: true, level: 1 }).waitFor()
        await checkReflow(desktop, name)
        }
        await desktop.getByRole('button', { name: 'New album', exact: true }).click()
        const albumForm = desktop.getByRole('dialog', { name: 'New album' })
        await albumForm.getByLabel('Album name').fill('   ')
        assert.ok(await albumForm.getByRole('button', { name: 'Create album' }).isDisabled())
        await checkReflow(desktop, 'Album dialog')
        await desktop.keyboard.press('Escape')
        await desktop.getByRole('button', { name: 'Settings' }).click()
        await desktop.getByLabel('Dark', { exact: true }).click()
        await desktop.waitForFunction(() => document.documentElement.dataset.theme === 'dark')
        assert.ok(await desktop.getByLabel('Dark', { exact: true }).isChecked())
        await desktop.keyboard.press('Escape')
        await desktop.keyboard.press('Control+k')
        await desktop.keyboard.insertText('NoSuchFile<&>')
        await desktop.getByRole('heading', { name: 'No matching files' }).waitFor()
        await desktop.getByRole('banner').getByRole('button', { name: 'Clear search' }).click()
        await navigation.getByRole('button', { name: 'Albums', exact: true }).click()
        await desktop.getByRole('button', { name: /^Documents\b/ }).click()
        await desktop.getByRole('heading', { name: 'Documents', exact: true, level: 1 }).waitFor()
        assert.equal(await desktop.getByRole('button', { name: 'Select images', exact: true }).count(), 0)
        assert.equal(await desktop.getByRole('button', { name: /^Layout / }).count(), 0)
        await navigation.getByRole('button', { name: 'Albums', exact: true }).click()
        await desktop.getByRole('button', { name: /Into the mountains/ }).click()
        const photoLayout = desktop.getByRole('group', { name: 'Media layout' })
        const layoutButton = desktop.getByRole('button', { name: /^Layout / })
        const albumImages = desktop.getByRole('region', { name: 'Album media' })
        assert.equal(await layoutButton.getAttribute('aria-expanded'), 'false')
        assert.equal(await photoLayout.count(), 0)
        await layoutButton.press('Enter')
        assert.equal(await photoLayout.getByRole('button').count(), 7)
        await desktop.keyboard.press('Escape')
        assert.equal(await layoutButton.getAttribute('aria-expanded'), 'false')
        await layoutButton.click()
        await photoLayout.getByRole('button', { name: 'Large preview', exact: true }).click()
        assert.equal(await layoutButton.getAttribute('aria-expanded'), 'false')
        assert.equal(await albumImages.getByRole('button', { name: /^Open / }).count(), 1)
        const loadMore = desktop.getByRole('button', { name: 'Load more', exact: true })
        await loadMore.click()
        await albumImages.getByRole('button', { name: 'Open Lakeside boats.jpg', exact: true }).waitFor()
        assert.equal(await albumImages.getByRole('button', { name: /^Open / }).count(), 2)
        for (const option of ['3 × 3 (9 at a time)', '4 × 4 (16 at a time)', '5 × 5 (25 at a time)', '6 × 6 (36 at a time)', 'Names only']) {
        await layoutButton.click()
        const layout = photoLayout.getByRole('button', { name: option, exact: true })
        await layout.click()
        assert.equal((await layoutButton.innerText()).includes(option), true)
        assert.equal(await layoutButton.getAttribute('aria-expanded'), 'false')
        assert.equal(await albumImages.getByRole('button', { name: /^Open / }).count(), 3)
        }
        assert.equal(await albumImages.locator('img').count(), 0)
        await desktop.setViewportSize({ width: 320, height: 640 })
        await layoutButton.click()
        await photoLayout.getByRole('button', { name: '6 × 6 (36 at a time)', exact: true }).waitFor()
        assert.ok(await desktop.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
        await desktop.getByRole('heading', { name: 'Into the mountains', exact: true, level: 1 }).click()
        assert.equal(await layoutButton.getAttribute('aria-expanded'), 'false')
        await checkReflow(desktop, 'Album image layouts')
        await desktop.getByRole('button', { name: 'Select images', exact: true }).click()
        for (const name of ['Dolomites.jpg', 'Lakeside boats.jpg']) {
          const tile = desktop.getByRole('button', { name: `Select ${name}`, exact: true })
          const mark = tile.locator('.media-selection-mark')
          assert.equal(await mark.locator('svg').count(), 0)
          await tile.click()
          assert.equal(await tile.getAttribute('aria-pressed'), 'true')
          assert.equal(await mark.locator('svg').count(), 1)
          assert.equal(await mark.evaluate(element => getComputedStyle(element).backgroundColor), 'rgb(29, 78, 216)')
        }
        await desktop.getByRole('button', { name: 'Generate ZIP', exact: true }).click()
        const imageZip = desktop.getByRole('dialog', { name: 'Download selected images', exact: true })
        await imageZip.getByRole('link', { name: 'Save ZIP', exact: true }).waitFor()
        await imageZip.getByRole('button', { name: 'Close dialog' }).click()
        await desktop.getByRole('button', { name: 'Delete selected images', exact: true }).click()
        const confirmImages = desktop.getByRole('dialog', { name: 'Delete 2 images?', exact: true })
        await confirmImages.getByRole('button', { name: 'Cancel', exact: true }).click()
        assert.equal(await desktop.getByRole('button', { name: 'Select Dolomites.jpg', exact: true }).getAttribute('aria-pressed'), 'true')
        await desktop.getByRole('button', { name: 'Delete selected images', exact: true }).click()
        await confirmImages.getByRole('button', { name: 'Delete 2 images', exact: true }).click()
        await desktop.getByRole('button', { name: 'Open Alpine autumn.jpg', exact: true }).waitFor()
        assert.equal(await desktop.getByRole('button', { name: 'Open Dolomites.jpg', exact: true }).count(), 0)
        await navigation.getByRole('button', { name: 'Albums', exact: true }).click()
        await desktop.getByRole('button', { name: /^Documents\b/ }).click()
        await desktop.getByRole('button', { name: 'New child album', exact: true }).click()
        await desktop.getByLabel('Album name').fill('Move destination')
        await desktop.getByRole('button', { name: 'Create album', exact: true }).click()
        await desktop.getByRole('heading', { name: 'Move destination', exact: true }).waitFor()
        await navigation.getByRole('button', { name: 'Albums', exact: true }).click()
        await desktop.getByRole('button', { name: /Into the mountains/ }).click()
        await desktop.getByRole('button', { name: 'Select images', exact: true }).click()
        await desktop.getByRole('button', { name: 'Select Alpine autumn.jpg', exact: true }).click()
        await desktop.getByRole('button', { name: 'Move selected images', exact: true }).click()
        await desktop.getByLabel('Destination album').selectOption({ label: 'Documents / Move destination' })
        await desktop.getByRole('button', { name: 'Move images', exact: true }).click()
        await desktop.getByRole('status').filter({ hasText: 'Moved 1 image.' }).waitFor()
        await navigation.getByRole('button', { name: 'Albums', exact: true }).click()
        await desktop.getByRole('button', { name: /^Documents\b/ }).click()
        await desktop.getByRole('button', { name: /^Move destination\b/ }).click()
        await desktop.getByRole('button', { name: 'Open Alpine autumn.jpg', exact: true }).waitFor()
        await desktop.getByRole('button', { name: 'Rename album', exact: true }).click()
        await desktop.getByLabel('Album name').fill('Relocated photos')
        await desktop.getByRole('button', { name: 'Save name', exact: true }).click()
        await desktop.getByRole('heading', { name: 'Relocated photos', exact: true }).waitFor()
        await desktop.getByRole('button', { name: 'Move album', exact: true }).click()
        await desktop.getByLabel('Destination album').selectOption({ label: 'Into the mountains' })
        await desktop.getByRole('dialog', { name: 'Move album' }).getByRole('button', { name: 'Move album', exact: true }).click()
        await desktop.getByRole('button', { name: 'Into the mountains', exact: true }).click()
        await desktop.getByRole('button', { name: /^Relocated photos\b/ }).click()
        await desktop.getByRole('button', { name: 'Open Alpine autumn.jpg', exact: true }).waitFor()
        await desktop.getByRole('button', { name: 'New child album', exact: true }).click()
        await desktop.getByLabel('Album name').fill('Videos only')
        await desktop.getByRole('button', { name: 'Create album', exact: true }).click()
        await desktop.getByRole('heading', { name: 'Videos only', exact: true }).waitFor()
        const clip = await desktop.evaluate(async () => {
          const canvas = document.createElement('canvas')
          canvas.width = canvas.height = 32
          const painter = canvas.getContext('2d')
          const stream = canvas.captureStream(24)
          const recorder = new MediaRecorder(stream, { mimeType: 'video/webm' })
          const data = new Promise(resolve => recorder.addEventListener('dataavailable', event => resolve(event.data), { once: true }))
          recorder.start()
          let frame = 0
          const draw = setInterval(() => {
            painter.fillStyle = frame++ % 2 ? 'blue' : 'green'
            painter.fillRect(0, 0, 32, 32)
          }, 45)
          setTimeout(() => { clearInterval(draw); recorder.stop() }, 450)
          const blob = await data
          stream.getTracks().forEach(track => track.stop())
          return Array.from(new Uint8Array(await blob.arrayBuffer()))
        })
        const sampleVideos = Array.from({ length: 39 }, (_, index) => ({
          name: `Clip ${index + 1}.mp4`, mimeType: 'video/mp4', buffer: Buffer.from('fixture'),
        }))
        sampleVideos.push({ name: 'Hover.webm', mimeType: 'video/webm', buffer: Buffer.from(clip) })
        await desktop.locator('input[type=file][multiple]').setInputFiles(sampleVideos)
        await layoutButton.click()
        await photoLayout.getByRole('button', { name: '6 × 6 (36 at a time)', exact: true }).click()
        const videoGrid = albumImages.locator('.media-grid')
        assert.equal(await videoGrid.locator('.video-tile').count(), 36)
        assert.equal(await videoGrid.evaluate(element => getComputedStyle(element).gridTemplateColumns.split(' ').length), 6)
        const firstBatch = await videoGrid.locator('.video-tile .media-open').evaluateAll(tiles => tiles.map(tile => tile.getAttribute('aria-label')))
        await loadMore.click()
        const allVideos = await videoGrid.locator('.video-tile .media-open').evaluateAll(tiles => tiles.map(tile => tile.getAttribute('aria-label')))
        assert.equal(allVideos.length, 40)
        assert.deepEqual(allVideos.slice(0, 36), firstBatch)
        assert.equal(await loadMore.count(), 0)
        await desktop.setViewportSize({ width: 1280, height: 800 })
        await desktop.emulateMedia({ reducedMotion: 'no-preference' })
        const hoverTile = videoGrid.getByRole('button', { name: 'Open Hover.webm', exact: true })
        assert.equal(await videoGrid.locator('video').count(), 0)
        await hoverTile.hover()
        const hoverPreview = hoverTile.locator('video.is-playing')
        await hoverPreview.waitFor()
        assert.ok(await hoverPreview.evaluate(video => video.muted && !video.paused && video.playsInline))
        assert.notEqual(await hoverTile.evaluate(tile => getComputedStyle(tile).translate), 'none')
        await desktop.getByRole('heading', { name: 'Videos only', exact: true }).hover()
        await hoverTile.locator('video').waitFor({ state: 'detached' })
        await desktop.emulateMedia({ reducedMotion: 'reduce' })
        await hoverTile.hover()
        assert.equal(await hoverTile.evaluate(tile => tile.parentElement.classList.contains('video-hovered')), false)
        await desktop.emulateMedia({ reducedMotion: 'no-preference' })
        await desktop.locator('input[type=file][multiple]').setInputFiles({ name: 'Album photo.jpg', mimeType: 'image/jpeg', buffer: Buffer.from('fixture') })
        await videoGrid.getByRole('button', { name: 'Open Album photo.jpg', exact: true }).waitFor()
        assert.equal(await videoGrid.locator('.video-tile').count(), 39)
        await desktop.getByRole('button', { name: 'Lock album', exact: true }).click()
        const lockDialog = desktop.getByRole('dialog', { name: 'Lock album', exact: true })
        await lockDialog.getByLabel('New passcode', { exact: true }).fill('Album901')
        await lockDialog.getByLabel('Confirm passcode', { exact: true }).fill('Album901')
        await lockDialog.getByRole('button', { name: 'Lock album', exact: true }).click()
        await desktop.getByRole('heading', { name: 'Album locked' }).waitFor()
        assert.equal(await desktop.getByRole('button', { name: 'Open Hover.webm', exact: true }).count(), 0)
        await desktop.getByRole('button', { name: 'Unlock album', exact: true }).click()
        const unlockDialog = desktop.getByRole('dialog', { name: 'Unlock album', exact: true })
        await unlockDialog.getByLabel('Passcode', { exact: true }).fill('Wrong901')
        await unlockDialog.getByRole('button', { name: 'Unlock album', exact: true }).click()
        await unlockDialog.getByText('Incorrect passcode.').waitFor()
        await unlockDialog.getByLabel('Passcode', { exact: true }).fill('Album901')
        await unlockDialog.getByRole('button', { name: 'Unlock album', exact: true }).click()
        await desktop.getByRole('heading', { name: 'Videos only', exact: true }).waitFor()
        await desktop.getByRole('button', { name: 'Lock now', exact: true }).click()
        await desktop.getByRole('heading', { name: 'Album locked' }).waitFor()
        await desktop.getByRole('button', { name: 'Back to albums', exact: true }).click()
        await navigation.getByRole('button', { name: 'Files', exact: true }).click()
        assert.equal(await desktop.getByText('Hover.webm', { exact: true }).count(), 0)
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
        if (platform === 'android') {
          await phone.getByRole('button', { name: /^Documents\b/ }).click()
          await phone.getByRole('button', { name: /^Launch checklist\.pdf\b/ }).click()
          const pdf = phone.getByRole('dialog', { name: 'Launch checklist.pdf' })
          await pdf.getByRole('button', { name: 'Open PDF', exact: true }).click()
          await pdf.getByText('Opened in your PDF viewer.', { exact: true }).waitFor()
          assert.equal(await phone.evaluate(() => window.openedPdf), true)
          await pdf.getByRole('button', { name: 'Close dialog', exact: true }).click()
          await nav.getByRole('button', { name: 'Albums' }).click()
        }
        await phone.getByRole('button', { name: 'New album', exact: true }).click()
        const dialog = phone.getByRole('dialog', { name: 'New album' })
        await dialog.getByLabel('Album name').fill('Weekend')
        await dialog.getByRole('button', { name: 'Create album' }).click()
        await phone.getByRole('heading', { name: 'Weekend', exact: true }).waitFor()
        }

        assert.equal(configRequests, 1)
        assert.deepEqual(errors, [])
      })

      await t.test('Telegram albums, archived chats, and shared sign-in', async () => {
        // Exercise the production worker and transport adapter with a synthetic account.
        const shared = await browser.newContext()
        await shared.route('**/__limitless/telegram-config', route => route.fulfill({ json: { apiId: 1, login: 'broker' } }))
        let productionCodeRequests = 0
        await shared.route('**/api/telegram-request-code', route => {
          productionCodeRequests++
          assert.deepEqual(route.request().postDataJSON(), { phone: '+15550100101' })
          return route.fulfill({ json: { session: 'fixture-session', code: { type: 'app', phoneCodeHash: 'fixture', timeout: 0 } } })
        })
        await shared.route('**/assets/client-constructor-*.js', route => route.fulfill({
          contentType: 'text/javascript',
          body: `export class TelegramClient {
            async getPrimaryDcId() { return 2 }
            async call(request) {
              if (request._ === 'help.getConfig') return {testMode:false}
              const chat = request.peer?.chatId ?? request.peer?.channelId ?? 'self'
              if (request._ === 'messages.getHistory') {
                const messages = (window.fixtureSent ?? []).filter(entry => entry.chat === chat && entry.message.id > request.minId)
                  .map(entry => entry.message).reverse().slice(0, request.limit)
                return {_: 'messages.messages', messages}
              }
              if (request._ === 'messages.getMessages' || request._ === 'channels.getMessages') {
                return {_: 'messages.messages', messages: (window.fixtureSent ?? []).map(entry => entry.message)
                  .filter(message => request.id.some(item => item.id === message.id))}
              }
              if (request._ === 'upload.saveFilePart') {
                window.fixtureParts ??= new Map()
                const id = String(request.fileId)
                const parts = window.fixtureParts.get(id) ?? new Map()
                parts.set(request.filePart, request.bytes.length)
                window.fixtureParts.set(id, parts)
                parts.calls = (parts.calls ?? 0) + 1
                return true
              }
              if (request._ === 'messages.uploadMedia') {
                const media = request.media
                const parts = window.fixtureParts.get(String(media.file.id))
                if (!parts || parts.size !== media.file.parts) throw Error('Cannot prepare without acknowledged file parts')
                const size = [...parts.values()].reduce((total, bytes) => total + bytes, 0)
                const document = {
                  _: 'document', id: media.file.id.add(1), accessHash: media.file.id, fileReference: new Uint8Array(),
                  mimeType: media.mimeType, size, dcId: 2, attributes: media.attributes,
                }
                window.fixtureDocuments ??= new Map()
                window.fixtureDocuments.set(String(document.id), { document, partCalls: parts.calls })
                return { _: 'messageMediaDocument', document }
              }
              if (request._ === 'messages.sendMedia') {
                const { document, partCalls } = window.fixtureDocuments.get(String(request.media.id.id))
                if (chat !== 'self') {
                  window.uploadDestinations ??= []
                  window.uploadDestinations.push({ chat, mime: document.mimeType, randomId: String(request.randomId), partCalls, documentId: String(document.id) })
                  if (window.uploadDestinations.length === 1) throw Error('Fixture connection closed before confirmation')
                }
                window.fixtureSent ??= []
                const id = window.fixtureMessageId = (window.fixtureMessageId ?? 500) + 1
                const message = {
                  _: 'message', id, date: 1730000000, out: true, message: request.message,
                  peerId: chat === 'self' ? { _: 'peerUser', userId: 17 } : { _: 'peerChat', chatId: chat },
                  media: { _: 'messageMediaDocument', document },
                }
                window.fixtureSent.push({ chat, message })
                if (document.mimeType === 'image/png') throw Error('Fixture connection closed after Telegram stored the photo')
                return {
                  _: 'updateShortSentMessage', id, out: true, date: 1730000000,
                }
              }
              if (request._ === 'messages.getSearchCounters') {
                const id = request.peer.chatId ?? request.peer.channelId
                window.photoCountRequests ??= {}
                window.photoCountRequests[id] = (window.photoCountRequests[id] ?? 0) + 1
                return request.filters.map(filter => ({
                  filter,
                  count: filter._ === 'inputMessagesFilterPhotos' ? ({34:10,35:0,36:2,37:412,38:7}[id] ?? 0) : 0,
                  inexact: id === 38 && filter._ === 'inputMessagesFilterPhotos',
                }))
              }
              return {}
            }
            async sendCode() { window.codeRequests = (window.codeRequests || 0) + 1; return {type:'app', phoneCodeHash:'fixture'} }
            async signIn({phoneCode}) {
              if (phoneCode !== '12345') throw Error('Incorrect fixture code')
              return {id:17}
            }
            async exportSession() { return 'fixture-session' }
            async importSession(value) {
              if (value !== 'fixture-session') throw Error('Wrong session')
              if (window.holdSessionRestore) await new Promise(resolve => { window.releaseSessionRestore = resolve })
            }
            async getMe() { return {id:17} }
          async setChatTitle(peer, title) {
            window.archiveTitles ??= {}
            window.archiveTitles[peer.chatId ?? peer.channelId] = title
          }
            async *iterDialogs({archived}) {
              if (archived !== 'only') throw Error('Archive filter missing')
              yield {peer:{type:'user',displayName:'Personal conversation'}}
              for (const [id, original] of [[34,'Trips / Japan · Tokyo'],[35,'Old group'],[36,'Old group'],[37,'Kotitheerdham Temple:NOVEMBER::2026::tgstorage'],[38,'Prasanna:Nandu::::tgstorage ']]) {
                const title = window.archiveTitles?.[id] ?? original
                if (id === 34 && window.unarchivedTrip) continue
                if (id === 38) {
                  yield {peer:{type:'chat',id:-1000000000038,displayName:title,raw:{_:'channel',id},isMin:true}}
                  continue
                }
                yield {peer:{type:'chat',id:-id,displayName:title,raw:{_:'chat'},inputPeer:{_:'inputPeerChat',chatId:id}}}
              }
            }
            async resolvePeer(id) { if (id === -1000000000038) return {_:'inputPeerChannel',channelId:38}; throw Error('Unknown chat') }
            async getHistory(peer) { window.openedChat = peer.chatId ?? peer.channelId; return [] }
            async *iterSearchMessages() {}
            async notifyLoggedOut() {}
            async destroy() {}
          }`,
        }))
        await shared.routeWebSocket('**/*', socket => socket.close())
        const first = await shared.newPage()
        await first.goto(origin)
        await first.getByLabel('Country code', { exact: true }).selectOption('US')
        await first.getByLabel('Phone number', { exact: true }).fill('5550100101')
        await first.getByRole('button', { name: 'Request sign-in code' }).click()
        await first.getByLabel('Sign-in code', { exact: true }).fill('12345')
        await first.getByRole('button', { name: 'Verify and sign in' }).click()
        const albums = page => page.getByRole('heading', { name: 'Telegram albums', exact: true })
        await albums(first).waitFor()
        const themeSwitch = first.getByRole('switch', { name: 'Dark mode' })
        const thumbTransition = () => themeSwitch.locator('.telegram-theme-track').evaluate(track => getComputedStyle(track, '::after').transitionDuration)
        await first.emulateMedia({ reducedMotion: 'reduce' })
        assert.equal(await thumbTransition(), '0s')
        await first.emulateMedia({ reducedMotion: 'no-preference' })
        assert.match(await thumbTransition(), /0\.22s/)
        await first.emulateMedia({ colorScheme: 'dark' })
        await first.waitForFunction(() => document.querySelector('[role="switch"]')?.getAttribute('aria-checked') === 'true')
        await themeSwitch.click()
        await first.waitForFunction(() => document.documentElement.dataset.theme === 'light')
        assert.equal(await themeSwitch.getAttribute('aria-checked'), 'false')
        await themeSwitch.click()
        await first.waitForFunction(() => document.documentElement.dataset.theme === 'dark')
        await checkReflow(first, 'Telegram albums')
        const sidebarNav = first.getByRole('navigation', { name: 'Telegram library' })
        const shortcuts = first.getByRole('navigation', { name: 'Quick navigation' })
        const telegramContent = first.getByRole('region', { name: 'Telegram content' })
        await first.locator('.telegram-album-grid').getByRole('button', { name: 'Trips', exact: true }).waitFor()
        await first.setViewportSize({ width: 2400, height: 1000 })
        const checkWorkspaceWidth = async () => {
          const rail = await shortcuts.boundingBox()
          const pane = await telegramContent.boundingBox()
          assert.equal(rail.x, 0)
          assert.equal(pane.x + pane.width, 2400)
        }
        await checkWorkspaceWidth()
        await first.getByRole('button', { name: 'Hide sidebar' }).click()
        await checkWorkspaceWidth()
        await first.getByRole('button', { name: 'Show sidebar' }).click()
        for (const width of [1280, 320]) {
          await first.setViewportSize({ width, height: 420 })
          await first.waitForFunction(() => {
            const shell = document.querySelector('.telegram-shell')
            return !shell?.getAnimations().some(animation => animation.playState === 'running') &&
              !shell?.querySelector('.telegram-sidebar')?.getAnimations().some(animation => animation.playState === 'running')
          })
          await telegramContent.evaluate(pane => pane.scrollTo(0, 0))
          const hideSidebar = first.getByRole('button', { name: 'Hide sidebar' })
          const before = await sidebarNav.boundingBox()
          const toggleBefore = await hideSidebar.boundingBox()
          const brand = await first.locator('.telegram-sidebar-header .brand').boundingBox()
          const menuHeader = await first.locator('.telegram-sidebar-header').boundingBox()
          const sidebar = await first.locator('.telegram-sidebar').boundingBox()
          assert.equal(menuHeader.x, sidebar.x)
          assert.ok(toggleBefore.x >= brand.x + brand.width)
          const pane = await telegramContent.boundingBox()
          await first.mouse.move(pane.x + pane.width / 2, pane.y + pane.height / 2)
          await first.mouse.wheel(0, 250)
          await first.waitForFunction(() => document.querySelector('.telegram-main').scrollTop > 0)
          assert.equal(await first.evaluate(() => window.scrollY), 0)
          assert.equal((await sidebarNav.boundingBox()).y, before.y)
          assert.equal((await hideSidebar.boundingBox()).y, toggleBefore.y)
          await hideSidebar.click()
          await sidebarNav.waitFor({ state: 'hidden' })
          assert.ok(await shortcuts.getByRole('button', { name: 'Open albums', exact: true }).isVisible())
          const show = first.getByRole('button', { name: 'Show sidebar' })
          assert.equal(await show.getAttribute('aria-expanded'), 'false')
          assert.ok((await show.boundingBox()).width <= 48)
          assert.ok(await first.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
          await show.click()
          await sidebarNav.waitFor()
          assert.equal(await first.getByRole('button', { name: 'Hide sidebar' }).getAttribute('aria-expanded'), 'true')
        }
        await first.setViewportSize({ width: 1280, height: 800 })
        await first.getByRole('button', { name: 'Hide sidebar' }).click()
        const savedShortcut = shortcuts.getByRole('button', { name: 'Open Saved Messages', exact: true })
        await savedShortcut.click()
        await first.getByRole('heading', { name: 'Saved Messages', exact: true, level: 1 }).waitFor()
        assert.equal(await savedShortcut.getAttribute('aria-current'), 'page')
        await shortcuts.getByRole('button', { name: 'Open albums', exact: true }).click()
        await albums(first).waitFor()
        await first.getByRole('button', { name: 'Show sidebar' }).click()
        await telegramContent.evaluate(pane => pane.scrollTo(0, 0))
        const albumCard = name => first.locator('.telegram-album-grid').getByRole('button', { name, exact: true })
        const goBack = async parent => {
          const back = first.getByRole('button', { name: 'Back to ' + parent, exact: true })
          assert.equal((await back.innerText()).trim(), 'Back')
          await back.click()
        }
        const coverDimensions = image => image.evaluate(async element => {
          await element.decode()
          return [element.naturalWidth, element.naturalHeight, getComputedStyle(element).objectFit]
        })
        const addCover = async (width, height) => {
          const data = await first.evaluate(([width, height]) => {
            const canvas = document.createElement('canvas')
            canvas.width = width
            canvas.height = height
            const context = canvas.getContext('2d')
            context.fillStyle = '#336699'
            context.fillRect(0, 0, width, height)
            return canvas.toDataURL().split(',')[1]
          }, [width, height])
          await first.getByLabel('Album cover image').setInputFiles({
            name: 'cover.png', mimeType: 'image/png', buffer: Buffer.from(data, 'base64'),
          })
          await first.getByRole('button', { name: 'Change cover', exact: true }).waitFor()
          const scale = Math.min(1, 768 / Math.max(width, height))
          assert.deepEqual(await coverDimensions(first.locator('.saved-heading-icon img')),
            [Math.round(width * scale), Math.round(height * scale), 'cover'])
        }
        await first.getByRole('button', { name: 'New album', exact: true }).click()
        await first.getByLabel('Album name').fill('2026')
        await first.getByRole('button', { name: 'Create album' }).click()
        await addCover(384, 1024)
        await goBack('all albums')
        assert.equal(await albumCard('2026').count(), 1)
        await albumCard('2026').getByText('1 child album · 412 photos', { exact: true }).waitFor()
        await first.waitForFunction(() => document.querySelector('[data-testid="album-photo-summary"]')?.textContent === '5 albums · About 431 photos')
        assert.equal(await first.getByRole('region', { name: 'Album tools', exact: true }).count(), 0)
        const portraitCover = albumCard('2026').locator('img')
        assert.deepEqual(await coverDimensions(portraitCover), [288, 768, 'cover'])
        await albumCard('2026').click()
        await first.getByRole('button', { name: 'Lock album', exact: true }).click()
        const setAlbumLock = first.getByRole('dialog', { name: 'Lock album', exact: true })
        await setAlbumLock.getByLabel('New passcode', { exact: true }).fill('Photo901')
        await setAlbumLock.getByLabel('Confirm passcode', { exact: true }).fill('Photo901')
        await setAlbumLock.getByRole('button', { name: 'Lock album', exact: true }).click()
        await first.getByRole('heading', { name: 'Album locked' }).waitFor()
        await first.getByRole('button', { name: 'Back to albums', exact: true }).click()
        await albumCard('2026').getByText('Locked', { exact: true }).waitFor()
        assert.equal(await portraitCover.count(), 0)
        await albumCard('2026').click()
        const unlock2026 = first.getByRole('dialog', { name: 'Unlock album', exact: true })
        await unlock2026.getByLabel('Passcode', { exact: true }).fill('Photo901')
        await unlock2026.getByRole('button', { name: 'Unlock album', exact: true }).click()
        await first.getByRole('heading', { name: '2026', exact: true }).waitFor()
        await first.getByRole('button', { name: 'Remove passcode', exact: true }).click()
        const removeAlbumLock = first.getByRole('dialog', { name: 'Remove passcode', exact: true })
        await removeAlbumLock.getByLabel('Current passcode', { exact: true }).fill('Photo901')
        await removeAlbumLock.getByRole('button', { name: 'Remove passcode', exact: true }).click()
        await removeAlbumLock.waitFor({ state: 'hidden' })
        await goBack('all albums')
        await first.setViewportSize({ width: 390, height: 780 })
        assert.ok(await portraitCover.evaluate(image => {
          const frame = image.parentElement.getBoundingClientRect()
          const photo = image.getBoundingClientRect()
          return frame.width === photo.width && frame.height === photo.height
        }))
        await first.setViewportSize({ width: 1280, height: 800 })
        const origins = first.getByRole('group', { name: 'Album origin' })
        await origins.getByRole('button', { name: 'Created here', exact: true }).click()
        assert.equal(await albumCard('2026').count(), 1)
        assert.equal(await albumCard('Trips').count(), 0)
        await origins.getByRole('button', { name: 'From Telegram', exact: true }).click()
        await albumCard('Trips').waitFor()
        assert.equal(await albumCard('2026').count(), 1)
        await origins.getByRole('button', { name: 'All', exact: true }).click()
        for (const name of ['2026', 'November', 'Kotitheerdham Temple']) {
          await albumCard(name).getByText(/412 photos/).waitFor()
          await albumCard(name).click()
          await first.getByRole('heading', { name, exact: true, level: 1 }).waitFor()
        }
        await first.getByRole('heading', {name:'No files on this page'}).waitFor()
        await first.goBack()
        const parentHeading = first.getByRole('heading', { name: 'November', exact: true, level: 1 })
        await parentHeading.waitFor()
        assert.ok(await parentHeading.evaluate(element => document.activeElement === element))
        await first.goForward()
        await first.getByRole('heading', { name: 'Kotitheerdham Temple', exact: true, level: 1 }).waitFor()
        await first.getByRole('heading', { name: 'No files on this page' }).waitFor()
        await first.getByRole('button', { name: 'Rename album', exact: true }).click()
        await first.getByLabel('Album name').fill('Temple walkthrough')
        await first.getByRole('button', { name: 'Save name', exact: true }).click()
        await first.getByRole('heading', { name: 'Temple walkthrough', exact: true, level: 1 }).waitFor()
        assert.equal(await first.evaluate(() => window.archiveTitles[37]), 'Temple walkthrough:November::2026::tgstorage')
        await first.getByRole('button', { name: 'Rename album', exact: true }).click()
        await first.getByLabel('Album name').fill('Kotitheerdham Temple')
        await first.getByRole('button', { name: 'Save name', exact: true }).click()
        await first.getByRole('heading', { name: 'Kotitheerdham Temple', exact: true, level: 1 }).waitFor()
        await checkReflow(first, 'Nested Telegram album')
        await first.setViewportSize({ width: 1280, height: 800 })
        assert.equal(await first.evaluate(() => window.openedChat), 37)
        const countsBeforeRefresh = await first.evaluate(() => window.photoCountRequests)
        await first.getByRole('button', { name: 'Refresh', exact: true }).click()
        await first.waitForFunction(count => window.photoCountRequests[37] === count + 1, countsBeforeRefresh[37])
        assert.deepEqual(await first.evaluate(() => window.photoCountRequests), {
          ...countsBeforeRefresh, 37: countsBeforeRefresh[37] + 1,
        })
        assert.equal(await first.getByRole('button', { name: 'Select images', exact: true }).count(), 0)
        const albumTools = first.getByRole('region', { name: 'Album tools', exact: true })
        await albumTools.getByRole('searchbox', { name: 'Search Kotitheerdham Temple' }).waitFor()
        await albumTools.getByRole('button', { name: /^Layout / }).click()
        await albumTools.getByRole('button', { name: '6 × 6 (36 at a time)', exact: true }).waitFor()
        await albumTools.getByRole('button', { name: /^Layout / }).press('Escape')
        assert.ok(await albumTools.getByRole('combobox', { name: 'Filter by album or favorites' }).isVisible())
        assert.ok(await albumTools.getByRole('button', { name: 'Select files', exact: true }).isDisabled())
        assert.equal(await albumTools.getByRole('button', { name: 'Search linked chats', exact: true }).count(), 0)
        assert.ok(await first.getByRole('region', { name: 'Manage album', exact: true }).getByRole('button', { name: 'Move to Deleted albums', exact: true }).isVisible())
        const photoUpload = { name: 'holiday.png', mimeType: 'image/png', buffer: Buffer.from('fixture') }
        const videoUpload = { name: 'holiday.MOV', mimeType: 'application/octet-stream', buffer: Buffer.from('fixture video') }
        const manageAlbum = first.getByRole('region', { name: 'Manage album', exact: true })
        await manageAlbum.getByRole('button', { name: 'Add photos or videos', exact: true }).waitFor()
        const albumPicker = manageAlbum.getByLabel('Photos or videos to add')
        assert.match(await albumPicker.getAttribute('accept'), /video\/\*/)
        await albumPicker.setInputFiles([videoUpload, photoUpload])
        const importedUpload = first.getByRole('region', { name: 'Upload to Kotitheerdham Temple' })
        await importedUpload.getByRole('button', { name: 'Send 2 files to Kotitheerdham Temple', exact: true }).click()
        await importedUpload.getByRole('button', { name: 'Resume upload', exact: true }).click()
        await first.getByRole('status').filter({ hasText: 'Telegram confirmed 2 of 2 files' }).waitFor()
        const attempts = await first.evaluate(() => window.uploadDestinations)
        assert.deepEqual(attempts.map(({ chat, mime }) => [chat, mime]), [[37, 'video/quicktime'], [37, 'video/quicktime'], [37, 'image/png']])
        assert.equal(attempts[1].partCalls, attempts[0].partCalls)
        assert.equal(attempts[1].randomId, attempts[0].randomId)
        assert.equal(attempts[1].documentId, attempts[0].documentId)
        assert.notEqual(attempts[2].randomId, attempts[1].randomId)
        assert.equal(await first.evaluate(() => window.fixtureSent.filter(entry => entry.chat === 37 && entry.message.media.document.mimeType === 'image/png').length), 1)
        await importedUpload.getByRole('button', { name: 'Done', exact: true }).click()
        assert.ok(await first.getByRole('group', { name: 'Workspace actions' }).getByText('Account', { exact: true }).isVisible())
        await addCover(1024, 384)
        await goBack('November')
        assert.deepEqual(await coverDimensions(albumCard('Kotitheerdham Temple').locator('img')), [768, 288, 'cover'])
        await albumCard('Kotitheerdham Temple').click()
        const albumPath = first.getByRole('navigation', { name: 'Album path' })
        await albumPath.getByRole('button', { name: '2026', exact: true }).click()
        await first.getByRole('heading', { name: '2026', exact: true, level: 1 }).waitFor()
        const parentTools = first.getByRole('region', { name: 'Album tools', exact: true })
        const parentSearch = parentTools.getByRole('searchbox', { name: 'Search 2026', exact: true })
        assert.ok(await parentTools.getByRole('button', { name: 'Select files', exact: true }).isDisabled())
        await parentTools.getByRole('button', { name: /^Layout / }).waitFor()
        await parentSearch.fill('no such child')
        await first.getByText('No matching albums.', { exact: true }).waitFor()
        await parentSearch.fill('november')
        await albumCard('November').waitFor()
        await parentSearch.clear()
        await albumPicker.setInputFiles(videoUpload)
        const parentUpload = first.getByRole('region', { name: 'Upload to 2026', exact: true })
        await parentUpload.getByRole('button', { name: 'Send to 2026', exact: true }).waitFor()
        await parentUpload.getByText('Sending sets up a private Telegram chat in Archived Chats for this album if needed.').waitFor()
        await parentUpload.getByRole('button', { name: 'Dismiss', exact: true }).click()
        await goBack('all albums')
        await first.getByRole('searchbox', { name: 'Find albums' }).fill('prasanna')
        assert.equal(await albumCard('Prasanna').getByText('Nandu').count(), 1)
        await albumCard('Prasanna').click()
        const createChild = async name => {
          await first.getByRole('button', { name: 'New child album', exact: true }).click()
          await first.getByLabel('Album name').fill(name)
          await first.getByRole('button', { name: 'Create album', exact: true }).click()
          await first.getByRole('heading', { level: 1, name, exact: true }).waitFor()
        }
        await createChild('Family')
        await createChild('Reunion')
        await goBack('Family')
        await createChild('Birthdays')
        await goBack('Family')
        assert.equal(await albumCard('Reunion').count(), 1)
        await albumCard('Reunion').click()
        await first.getByRole('button', { name: 'Move album', exact: true }).click()
        const moveAlbum = first.getByRole('dialog', { name: 'Move album', exact: true })
        await moveAlbum.getByLabel('Destination album').selectOption({ label: 'Nandu / Prasanna / Family / Birthdays' })
        await moveAlbum.getByRole('button', { name: 'Move album', exact: true }).click()
        await first.getByRole('status').filter({ hasText: 'Album moved.' }).waitFor()
        await goBack('Birthdays')
        await albumCard('Reunion').click()
        await first.getByRole('button', { name: 'Move album', exact: true }).click()
        await moveAlbum.getByLabel('Destination album').selectOption({ label: 'Nandu / Prasanna / Family' })
        await moveAlbum.getByRole('button', { name: 'Move album', exact: true }).click()
        await first.getByRole('status').filter({ hasText: 'Album moved.' }).waitFor()
        await goBack('Family')
        await goBack('Prasanna')
        await albumCard('Photos and files').click()
        await first.getByRole('heading', {name:'No files on this page'}).waitFor()
        assert.equal(await first.evaluate(() => window.openedChat), 38)
        for (const parent of ['Prasanna', 'Nandu', 'all albums']) await goBack(parent)
        for (const name of ['Trips', 'Japan', 'Tokyo']) await albumCard(name).click()
        await first.getByRole('heading', {name:'No files on this page'}).waitFor()
        assert.equal(await first.evaluate(() => window.openedChat), 34)
        for (const parent of ['Japan', 'Trips', 'all albums']) await goBack(parent)
        assert.equal(await albumCard('Old group').count(), 2)
        assert.equal(await albumCard('Personal conversation').count(), 0)
        await first.evaluate(() => { window.unarchivedTrip = true })
        await first.getByRole('button', { name: 'Refresh', exact: true }).click()
        await albumCard('Trips').waitFor({ state: 'detached' })
        const second = await shared.newPage()
        await second.addInitScript(() => { window.holdSessionRestore = !sessionStorage.getItem('fixture-restore-checked') })
        await second.setViewportSize({ width: 390, height: 780 })
        await second.goto(origin)
        await checkSignInCenter(second, 'Opening your albums')
        assert.equal(await second.getByLabel('Phone number', { exact: true }).count(), 0)
        await second.waitForFunction(() => typeof window.releaseSessionRestore === 'function')
        await second.evaluate(() => {
          sessionStorage.setItem('fixture-restore-checked', 'true')
          window.holdSessionRestore = false
          window.releaseSessionRestore()
        })
        await albums(second).waitFor()
        assert.equal(await second.getByRole('navigation', { name: 'Telegram library' }).count(), 0)
        assert.ok(await second.getByRole('navigation', { name: 'Quick navigation' }).isVisible())
        await second.getByRole('button', { name: 'Show sidebar', exact: true }).click()
        await second.getByRole('navigation', { name: 'Telegram library' }).waitFor()
        await second.setViewportSize({ width: 1280, height: 800 })
        const secondCard = name => second.locator('.telegram-album-grid').getByRole('button', {name, exact:true})
        await secondCard('2026').locator('img').waitFor()
        await secondCard('2026').click()
        await secondCard('November').click()
        await secondCard('Kotitheerdham Temple').locator('img').waitFor()
        await secondCard('Kotitheerdham Temple').click()
        await second.getByRole('heading', { name: 'Kotitheerdham Temple', exact: true, level: 1 }).waitFor()
        await second.reload()
        await second.getByRole('heading', { name: 'Kotitheerdham Temple', exact: true, level: 1 }).waitFor()
        await second.getByRole('button', { name: 'Remove cover', exact: true }).click()
        await second.getByRole('button', { name: 'Add cover', exact: true }).waitFor()
        await second.getByRole('button', { name: 'Back to November', exact: true }).click()
        assert.equal(await secondCard('Kotitheerdham Temple').locator('img').count(), 0)
        await second.getByRole('button', { name: 'All albums', exact: true }).click()
        const sidebar = second.getByRole('navigation', { name: 'Telegram library' })
        await sidebar.getByRole('button', { name: 'Saved Messages', exact: true }).click()
        await second.getByRole('heading', { name: 'Saved Messages', exact: true, level: 1 }).waitFor()
        await sidebar.getByRole('button', { name: 'Albums', exact: true }).click()
        await albums(second).waitFor()
        for (const name of ['Nandu', 'Prasanna', 'Family']) await secondCard(name).click()
        assert.equal(await secondCard('Reunion').count(), 1)
        assert.equal(await secondCard('Birthdays').count(), 1)
        const deleteAlbum = async name => {
          const move = second.getByRole('button', { name: 'Move to Deleted albums', exact: true })
          const dialog = second.getByRole('dialog', { name: `Move ${name} to Deleted albums?`, exact: true })
          await move.click()
          await dialog.getByRole('button', { name: 'Cancel', exact: true }).click()
          await second.getByRole('heading', { name, exact: true, level: 1 }).waitFor()
          await move.click()
          await dialog.getByRole('button', { name: 'Move album', exact: true }).click()
        }
        await secondCard('Reunion').click()
        await deleteAlbum('Reunion')
        await secondCard('Birthdays').waitFor()
        assert.equal(await secondCard('Reunion').count(), 0)
        await sidebar.getByRole('button', { name: 'Albums', exact: true }).click()
        await secondCard('2026').click()
        await deleteAlbum('2026')
        await albums(second).waitFor()
        assert.equal(await secondCard('2026').count(), 0)
        await second.reload()
        await albums(second).waitFor()
        await secondCard('Trips').waitFor()
        assert.equal(await secondCard('2026').count(), 0)
        const albumSearch = second.getByRole('searchbox', { name: 'Find albums' })
        await albumSearch.fill('Kotitheerdham Temple')
        await second.getByText('No matching albums.').waitFor()
        await albumSearch.clear()
        await second.setViewportSize({ width: 2400, height: 1000 })
        const workspaceSettings = second.getByRole('group', { name: 'Workspace settings' })
        for (const name of ['Deleted albums', 'Telegram subgroups', 'Organization backup']) {
          await workspaceSettings.getByText(name, { exact: true }).waitFor()
        }
        assert.ok(await workspaceSettings.evaluate(footer => {
          const pane = footer.parentElement
          const content = pane.querySelector('.telegram-content-body')
          const paneBottom = pane.getBoundingClientRect().bottom - parseFloat(getComputedStyle(pane).paddingBottom)
          const footerBox = footer.getBoundingClientRect()
          return Math.abs(footerBox.bottom - paneBottom) < 2 && footerBox.top >= content.getBoundingClientRect().bottom
        }))
        await second.setViewportSize({ width: 1280, height: 800 })
        await second.getByText('Deleted albums', { exact: true }).click()
        await second.getByRole('button', { name: 'Restore 2026', exact: true }).click()
        await secondCard('2026').locator('img').waitFor()
        await second.getByRole('button', { name: 'Restore Nandu / Prasanna / Family / Reunion', exact: true }).click()
        for (const name of ['Nandu', 'Prasanna', 'Family']) await secondCard(name).click()
        await secondCard('Reunion').waitFor()
        await sidebar.getByRole('button', { name: 'Albums', exact: true }).click()
        await albums(second).waitFor()
        assert.equal(await second.getByRole('switch', { name: 'Dark mode' }).getAttribute('aria-checked'), 'true')
        assert.equal(productionCodeRequests, 1)
        assert.equal(await first.evaluate(() => window.codeRequests || 0), 0)
        assert.equal(await second.evaluate(() => window.codeRequests || 0), 0)
        await first.close()
        const third = await shared.newPage()
        await third.goto(origin)
        await albums(third).waitFor()
        await shared.addInitScript(() => {
          Object.defineProperty(window, 'SharedWorker', { configurable: true, value: undefined })
        })
        const newWindow = shared.waitForEvent('page')
        await third.evaluate(() => {
          window.open(location.href, '_blank', 'popup,noopener,width=900,height=760')
        })
        const fourth = await newWindow
        await albums(fourth).waitFor({ timeout: 5000 })
        assert.equal(await fourth.evaluate(() => window.codeRequests || 0), 0)
        const separateProfile = await browser.newPage()
        await separateProfile.goto(origin)
        await separateProfile.getByLabel('Phone number', { exact: true }).waitFor()
        await fourth.locator('.account-actions summary').click()
        await fourth.getByRole('button', { name: 'Sign out', exact: true }).click()
        await third.getByLabel('Phone number', { exact: true }).waitFor()
        await second.getByLabel('Phone number', { exact: true }).waitFor()
        await third.reload()
        await third.getByLabel('Phone number', { exact: true }).waitFor()
        const android = await shared.newPage()
        await android.setViewportSize({ width: 390, height: 780 })
        await android.addInitScript(() => {
          window.androidBridge = {}
          window.Capacitor = {
            PluginHeaders: [{ name: 'LimitlessDevice', methods: ['status', 'readConfig', 'saveSession'].map(name => ({ name, rtype: 'promise' })) }],
            nativePromise: async (_plugin, method) => {
              if (method === 'status') return { configured: true, savedSession: false }
              if (method === 'readConfig') return { apiId: 1, apiHash: 'a'.repeat(32) }
              if (method === 'saveSession') return
              throw new Error('Unexpected native request')
            },
          }
        })
        await android.goto(origin)
        await android.getByLabel('Country code', { exact: true }).selectOption('US')
        await android.getByLabel('Phone number', { exact: true }).fill('5550100101')
        await android.getByRole('button', { name: 'Request sign-in code' }).click()
        await android.getByLabel('Sign-in code', { exact: true }).fill('12345')
        await android.getByRole('button', { name: 'Verify and sign in' }).click()
        await albums(android).waitFor()
        const androidTabs = android.getByRole('navigation', { name: 'Quick navigation' })
        for (const label of ['Albums', 'Saved', 'Search', 'On device']) await androidTabs.getByText(label, { exact: true }).waitFor()
        assert.ok(await androidTabs.evaluate(nav => nav.getBoundingClientRect().bottom >= innerHeight - 1))
        await androidTabs.getByRole('button', { name: 'Open Saved Messages' }).click()
        await android.getByRole('heading', { name: 'Saved Messages', exact: true }).waitFor()
        await shared.close()
      })

      await t.test('local library opens when the Telegram chunk fails', async () => {
        const broken = await browser.newPage()
        await broken.route('**/assets/TabWorkspace-*.js', route => route.abort())
        await broken.goto(origin)
        await broken.getByRole('heading', { name: 'Couldn’t open Telegram' }).waitFor()
        await broken.getByRole('button', { name: 'Local library' }).click()
        await broken.getByRole('heading', { name: 'Gallery', exact: true }).waitFor()
      })
    } finally {
      await browser.close()
    }
  } finally {
    await server.close()
  }
})

import assert from 'node:assert/strict'
import { readdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import test from 'node:test'
import { loadEnv } from 'vite'
import endpoint from '../api/telegram-config.js'
import { readTelegramConfig } from '../server/telegram-config.mjs'

const preview = 'https://limitless-test.vercel.app'
const alias = 'https://limitless-branch-test.vercel.app'
const production = 'https://limitless-tan.vercel.app'
const syntheticHash = 'a'.repeat(32)
const buildConfig = readTelegramConfig(loadEnv('production', process.cwd(), 'LIMITLESS_TELEGRAM_'))

function request(host = preview, options) {
  return endpoint.fetch(new Request(host + '/__limitless/telegram-config', options))
}

test('the deployed configuration endpoint only serves eligible Preview and Production requests', async () => {
  Object.assign(process.env, {
    VERCEL_ENV: 'preview',
    VERCEL_URL: new URL(preview).host,
    VERCEL_BRANCH_URL: new URL(alias).host,
    LIMITLESS_TELEGRAM_API_ID: '1',
    LIMITLESS_TELEGRAM_API_HASH: syntheticHash,
  })
  for (const origin of [preview, alias]) {
    const result = request(origin, { headers: { Origin: origin, 'Sec-Fetch-Site': 'same-origin' } })
    assert.equal(result.status, 200)
    assert.equal(result.headers.get('Cache-Control'), 'private, no-store')
    assert.deepEqual(await result.json(), { apiId: 1, apiHash: syntheticHash })
  }
  assert.equal(request('https://unrelated-project.vercel.app').status, 404)
  assert.equal(request(preview.replace('https:', 'http:')).status, 404)
  assert.equal(request(preview, { headers: { Origin: 'https://other.example' } }).status, 403)
  assert.equal(request(preview, { headers: { 'Sec-Fetch-Site': 'cross-site' } }).status, 403)
  assert.equal(request(preview, { method: 'POST' }).status, 405)
  assert.equal(request(production).status, 404)
  process.env.VERCEL_ENV = 'production'
  assert.equal(request().status, 404)
  assert.equal(request(production, { headers: { 'Sec-Fetch-Site': 'cross-site' } }).status, 403)
  const live = request(production, { headers: { Origin: production, 'Sec-Fetch-Site': 'same-origin' } })
  assert.equal(live.status, 200)
  assert.equal(live.headers.get('Cache-Control'), 'private, no-store')
  assert.deepEqual(await live.json(), { apiId: 1, apiHash: syntheticHash })
  delete process.env.LIMITLESS_TELEGRAM_API_HASH
  assert.equal(request(production).status, 503)
  process.env.VERCEL_ENV = 'preview'
  assert.equal(request().status, 503)
})

test('the static build excludes local settings and separate test entry points', async () => {
  const files = (await readdir('dist', { recursive: true, withFileTypes: true })).filter((entry) => entry.isFile())
  assert.ok(files.some((entry) => entry.name === 'index.html'))
  for (const file of files) {
    assert.ok(!/^(?:\.env(?:\.|$)|telegram-(?:lab|pilot)\.html$|limitless-android-setup\.json$)/i.test(file.name),
      `Unexpected file in static build: ${file.name}`)
    if (buildConfig) {
      const content = await readFile(join(file.parentPath, file.name))
      assert.ok(!content.includes(buildConfig.apiHash), `Application configuration is embedded in ${file.name}`)
    }
  }
})

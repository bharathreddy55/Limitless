import assert from 'node:assert/strict'
import test from 'node:test'
import { SentCode } from '@mtcute/web'
import { createConnection } from '../src/telegram/connection.ts'

test('Telegram controls when a fallback is available and the replacement hash verifies the new code', async () => {
  let timeout = 60
  let retries = 0
  const phone = '+15550100101'
  class Client {
    async call() { return { testMode: false } }
    async sendCode() {
      return new SentCode({ type: { _: 'auth.sentCodeTypeApp', length: 5 }, phoneCodeHash: 'initial', nextType: { _: 'auth.codeTypeSms' }, timeout })
    }
    async resendCode(params) {
      assert.equal(params.phoneCodeHash, 'initial')
      assert.equal(params.phone, phone)
      retries++
      return new SentCode({ type: { _: 'auth.sentCodeTypeSmsPhrase' }, phoneCodeHash: 'replacement' })
    }
    async signIn(params) {
      assert.equal(params.phoneCodeHash, 'replacement')
      assert.equal(params.phoneCode, 'sample phrase')
      return { id: 1 }
    }
  }
  const open = () => createConnection(Client, 'production', 1, 'a'.repeat(32))
  const first = open()
  assert.equal((await first.requestCode(phone)).delivery, 'app')
  await assert.rejects(first.resendCode(), /not made another delivery method available/)
  assert.equal(retries, 0)
  timeout = 0
  const eligible = open()
  await eligible.requestCode(phone)
  const next = await eligible.resendCode()
  assert.equal(next.delivery, 'sms_phrase')
  assert.equal(next.retryAt, undefined)
  await assert.rejects(eligible.resendCode(), /not made another delivery method available/)
  assert.equal(retries, 1)
  assert.equal(await eligible.submitCode('sample phrase'), 'signed-in')
})

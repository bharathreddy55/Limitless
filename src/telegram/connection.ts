import { MemoryStorage, MtTimeoutError, MtUnsupportedError, type SentCode, type TelegramClient, User, tl, type BaseTelegramClientOptions } from '@mtcute/web'

export type TelegramEnvironment = 'test' | 'production'

export const codeInstructions = {
  app: 'Open Telegram on a device already signed in to this account. Look for the code in the verified Telegram service chat.',
  sms: 'Check your text messages for the Telegram code.',
  sms_word: 'Enter the word Telegram sent by text message.',
  sms_phrase: 'Enter the phrase Telegram sent by text message.',
  call: 'Answer the Telegram call and enter the code you hear.',
  email: 'Check your Telegram login email, including the spam folder.',
  missed_call: 'Enter the last digits of the phone number that called you.',
  fragment: 'Check the code for your anonymous Telegram number on Fragment.',
}

export type CodeChallenge = { kind: 'code'; delivery: keyof typeof codeInstructions; retryAt?: number; length?: number }
type SentChallenge = Pick<SentCode, 'type' | 'phoneCodeHash' | 'nextType' | 'timeout' | 'length'>
type StartCode = (phone: string) => Promise<{ session: string; code: SentChallenge }>

function isCodeDelivery(type: string): type is keyof typeof codeInstructions {
  return Object.hasOwn(codeInstructions, type)
}

export class TelegramError extends Error {}
class InvalidTelegramSession extends TelegramError {}

export function isExpiredTelegramSession(error: unknown) {
  return error instanceof InvalidTelegramSession || (tl.RpcError.is(error) &&
    (error.code === 401 || ['AUTH_KEY_DUPLICATED', 'SESSION_REVOKED', 'AUTH_KEY_UNREGISTERED', 'SESSION_EXPIRED'].includes(error.text)))
}

export function telegramWaitSeconds(error: unknown) {
  if (!tl.RpcError.is(error) || error.code !== tl.RpcError.FLOOD) return
  const wait = /^(?:FLOOD_WAIT|FLOOD_PREMIUM_WAIT|SLOWMODE_WAIT|FLOOD_TEST_PHONE_WAIT)_(\d+|%d)$/.exec(error.text)
  if (!wait) return
  // mtcute replaces the numeric suffix with %d and stores the actual delay on the error.
  const seconds = wait[1] === '%d' ? (error as { seconds?: number }).seconds : Number(wait[1])
  if (typeof seconds === 'number' && Number.isSafeInteger(seconds) && seconds >= 0 && seconds <= 2_147_483_647) {
    return Math.max(1, seconds)
  }
}

function normalizePhone(input: string) {
  const phone = input.trim().replace(/[\s().-]/g, '')
  if (!/^\+[1-9]\d{1,14}$/.test(phone)) {
    throw new TelegramError('Enter the complete phone number, starting with + and the country code.')
  }
  return phone
}

export function describeFailure(error: unknown, fallback: string, environment: TelegramEnvironment) {
  const server = environment === 'test' ? 'Telegram’s Test Server' : 'Telegram Production'
  const account = environment === 'test' ? 'Test Server account' : 'Telegram account'
  if (error instanceof TelegramError) return error.message
  if (error instanceof MtTimeoutError || (error instanceof DOMException && error.name === 'TimeoutError')) {
    return `${server} did not respond in time.`
  }
  if (error instanceof MtUnsupportedError && /signup/i.test(error.message)) {
    return `Use a phone number already registered for a ${account}.`
  }
  if (tl.RpcError.is(error)) {
    const wait = telegramWaitSeconds(error)
    if (wait !== undefined) return `Telegram asks you to wait ${wait} seconds before trying again.`
    if (error.code === tl.RpcError.FLOOD) return 'Telegram rate-limited this request without giving a retry time. Wait before resuming.'
    if (error.text === 'API_ID_INVALID') return 'Telegram rejected the API ID or API hash. Check them in API development tools.'
    if (['SESSION_REVOKED', 'AUTH_KEY_UNREGISTERED', 'SESSION_EXPIRED'].includes(error.text)) {
      return 'This session is no longer authorized. Sign out and sign in again.'
    }
    if (error.text === 'PHONE_NUMBER_BANNED') return `${server} rejected this phone number.`
    if (error.text === 'PHONE_NUMBER_INVALID') return `Check the country code and the phone number registered for your ${account}.`
    if (error.text === 'PHONE_NUMBER_APP_SIGNUP_FORBIDDEN' || error.text === 'PHONE_NUMBER_UNOCCUPIED') {
      return `Use a phone number already registered for a ${account}.`
    }
    if (error.text === 'SESSION_PASSWORD_NEEDED') return 'This account requires its two-step verification password.'
    if (error.text === 'PHONE_CODE_INVALID') return 'Telegram rejected that sign-in code.'
    if (error.text === 'PHONE_CODE_EXPIRED') return 'That code expired. Start over to request another.'
    if (error.text === 'PASSWORD_HASH_INVALID') return 'Telegram rejected the two-step verification password.'
    if (/^[A-Z][A-Z0-9_]{1,79}$/.test(error.text)) return `${server} returned ${error.text}.`
    return `${fallback} Telegram error ${error.code}.`
  }
  return fallback
}

export function createConnection(Client: typeof TelegramClient, environment: TelegramEnvironment, apiId: number, apiHash: string, network?: BaseTelegramClientOptions['network'], startCode?: StartCode) {
  if (!Number.isInteger(apiId) || apiId <= 0 || apiId > 2_147_483_647 || !/^[a-f\d]{32}$/i.test(apiHash)) {
    throw new TelegramError('Enter the numeric API ID and the 32-character API hash from Telegram.')
  }

  const testMode = environment === 'test'
  const client = new Client({
    apiId,
    apiHash,
    testMode,
    storage: new MemoryStorage(),
    disableUpdates: true,
    logLevel: 0,
    network,
  })
  let challenge: { phone: string; phoneCodeHash: string; retryAt?: number } | undefined
  let accountId: number | undefined

  function acceptCode(phone: string, sent: SentChallenge): CodeChallenge {
    const delivery = sent.type
    if (!isCodeDelivery(delivery)) {
      challenge = undefined
      throw new TelegramError('Telegram requires another verification method. Open the official Telegram app, complete any account verification there, then try Limitless again.')
    }
    const retryAt = sent.nextType && sent.nextType !== 'none' ? Date.now() + sent.timeout * 1000 : undefined
    challenge = { phone, phoneCodeHash: sent.phoneCodeHash, retryAt }
    return { kind: 'code', delivery, retryAt, length: sent.length }
  }

  async function verifySession() {
    const user = await client.getMe()
    if (user.id !== accountId) throw new InvalidTelegramSession('Telegram connected as a different account.')
  }

  return {
    client,
    async requestCode(phoneInput: string) {
      const phone = normalizePhone(phoneInput)
      if (startCode) {
        const { session, code } = await startCode(phone)
        await client.importSession(session)
        return acceptCode(phone, code)
      }
      const config = await client.call({ _: 'help.getConfig' }, {
        timeout: 15000, floodSleepThreshold: 0, abortSignal: AbortSignal.timeout(15000),
      })
      if (config.testMode !== testMode) throw new TelegramError('Telegram reported an unexpected server environment. Sign-in was stopped.')
      try {
        const sent = await client.sendCode({ phone, abortSignal: AbortSignal.timeout(20000) })
        if (sent instanceof User) {
          accountId = sent.id
          return { kind: 'signed-in' } as const
        }
        return acceptCode(phone, sent)
      } catch (error) {
        if (tl.RpcError.is(error, 'SESSION_PASSWORD_NEEDED')) return { kind: 'password' } as const
        throw error
      }
    },

    async resendCode() {
      if (!challenge || challenge.retryAt === undefined || Date.now() < challenge.retryAt) throw new TelegramError('Telegram has not made another delivery method available yet.')
      const { phone, phoneCodeHash } = challenge
      const sent = await client.resendCode({ phone, phoneCodeHash, abortSignal: AbortSignal.timeout(20000) })
      return acceptCode(phone, sent)
    },

    async submitCode(phoneCode: string) {
      if (!challenge) throw new TelegramError('Request a sign-in code first.')
      try {
        const user = await client.signIn({ phone: challenge.phone, phoneCodeHash: challenge.phoneCodeHash, phoneCode, abortSignal: AbortSignal.timeout(20000) })
        accountId = user.id
        challenge = undefined
        return 'signed-in' as const
      } catch (error) {
        if (tl.RpcError.is(error, 'SESSION_PASSWORD_NEEDED')) {
          challenge = undefined
          return 'password' as const
        }
        throw error
      }
    },

    async submitPassword(password: string) {
      const user = await client.checkPassword({ password, abortSignal: AbortSignal.timeout(20000) })
      accountId = user.id
    },

    get accountId() {
      if (accountId === undefined) throw new TelegramError('Sign in to your Telegram account first.')
      return accountId
    },
    get authorized() { return accountId !== undefined },

    async resume(session: string) {
      await client.importSession(session)
      const user = await client.getMe()
      accountId = user.id
    },

    verifySession,

    async reconnect() {
      await client.disconnect()
      await client.connect()
      await verifySession()
    },

    async close(signOut: boolean) {
      try {
        if (signOut) {
          await client.call({ _: 'auth.logOut' }, {
            timeout: 15000, abortSignal: AbortSignal.timeout(15000), floodSleepThreshold: 0,
          })
          await client.notifyLoggedOut()
        }
      } finally {
        await client.destroy()
      }
    },
  }
}

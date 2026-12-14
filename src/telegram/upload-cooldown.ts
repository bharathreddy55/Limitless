import { telegramWaitSeconds } from './connection'

export type UploadCooldownState = { until: number }

async function waitUntilReady(deadline: number, signal: AbortSignal) {
  while (Date.now() < deadline) {
    signal.throwIfAborted()
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => {
        signal.removeEventListener('abort', abort)
        resolve()
      }, Math.min(2_147_483_647, deadline - Date.now()))
      function abort() {
        clearTimeout(timer)
        reject(signal.reason)
      }
      signal.addEventListener('abort', abort, { once: true })
    })
  }
  signal.throwIfAborted()
}

export async function withUploadCooldown<T>(cooldown: UploadCooldownState, signal: AbortSignal,
  work: () => Promise<T>, update: (deadline: number | undefined) => void) {
  for (;;) {
    signal.throwIfAborted()
    if (Date.now() < cooldown.until) {
      update(cooldown.until)
      await waitUntilReady(cooldown.until, signal)
      update(undefined)
    }
    try {
      return await work()
    } catch (reason) {
      signal.throwIfAborted()
      const wait = telegramWaitSeconds(reason)
      if (wait === undefined) throw reason
      cooldown.until = Math.max(cooldown.until, Date.now() + wait * 1000)
    }
  }
}

import { readTelegramConfig } from '../server/telegram-config.mjs'
import { startTelegramCode, telegramCodeFailure } from '../server/telegram-code-client.mjs'

const origin = 'https://limitless-tan.vercel.app'
const headers = { 'Cache-Control': 'private, no-store' }

export function requestCodeHandler(start = startTelegramCode) {
  return async request => {
    const url = new URL(request.url)
    if (process.env.VERCEL_ENV !== 'production' || url.origin !== origin || url.pathname !== '/api/telegram-request-code') {
      return new Response(null, { status: 404, headers })
    }
    if (request.method !== 'POST') return new Response(null, { status: 405, headers: { ...headers, Allow: 'POST' } })
    if (request.headers.get('Origin') !== origin || (request.headers.has('Sec-Fetch-Site') && request.headers.get('Sec-Fetch-Site') !== 'same-origin')) {
      return new Response(null, { status: 403, headers })
    }
    if (request.headers.get('Content-Type')?.split(';', 1)[0].trim() !== 'application/json') {
      return new Response(null, { status: 415, headers })
    }
    let phone
    try {
      let input = ''
      const decoder = new TextDecoder()
      for await (const chunk of request.body) {
        if (chunk.byteLength > 128 || input.length + chunk.byteLength > 128) return new Response(null, { status: 413, headers })
        input += decoder.decode(chunk, { stream: true })
      }
      phone = JSON.parse(input + decoder.decode())?.phone
    } catch {
      return new Response(null, { status: 400, headers })
    }
    if (typeof phone !== 'string' || !/^\+[1-9]\d{1,14}$/.test(phone)) return new Response(null, { status: 400, headers })
    const config = readTelegramConfig(process.env)
    if (!config) return new Response(null, { status: 503, headers })
    try {
      const signal = AbortSignal.any([request.signal, AbortSignal.timeout(20000)])
      return Response.json(await start(config, phone, signal), { headers })
    } catch (error) {
      const { status, message } = telegramCodeFailure(error)
      return Response.json({ message }, { status, headers })
    }
  }
}

export default { fetch: requestCodeHandler() }

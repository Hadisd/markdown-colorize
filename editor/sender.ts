// Orca refuses more than 120 messages in 10 seconds from a plugin's pages, all its open tabs together.
// A page of many images or a big pasted one needs more, so they are sent at a pace Orca takes.

export type Request = (name: string, input: Record<string, unknown>) => Promise<unknown>

const WINDOW_MS = 10_000
const RETRIES = 12
const pause = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))

/** Sends at most `messages` in 10 seconds, waiting when they are used up, and tries again when Orca
 *  refuses one all the same (another tab may be using them). */
export function createSender(request: Request, { messages = 110, now = Date.now, wait = pause } = {}): Request {
  const sent: number[] = []
  return async (name, input) => {
    for (let refused = 0; ; ) {
      while (sent.length > 0 && sent[0] <= now() - WINDOW_MS) sent.shift()
      if (sent.length >= messages) {
        await wait(Math.max(1, sent[0] + WINDOW_MS - now()))
        continue
      }
      sent.push(now())
      try {
        return await request(name, input)
      } catch (error) {
        const { code, retryAfterMs } = (error ?? {}) as { code?: unknown; retryAfterMs?: unknown }
        if (code !== 'rate_limited' || ++refused > RETRIES) throw error
        await wait(typeof retryAfterMs === 'number' && retryAfterMs > 0 ? retryAfterMs : 1000)
      }
    }
  }
}

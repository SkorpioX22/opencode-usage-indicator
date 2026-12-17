import { Plugin } from "@opencode/plugin"
import { OPENAI_UNAVAILABLE, UsageRpc } from "./rpc.ts"

const CACHE_MS = 55_000

type Window = {
  limit_window_seconds?: number
  used_percent?: unknown
  reset_at?: unknown
  reset_after_seconds?: unknown
}
type Usage = { rate_limit?: { primary_window?: Window | null; secondary_window?: Window | null } | null }
type Reading = { text: string | null }

function resetCountdown(window: Window, now: number): string | undefined {
  const { reset_at, reset_after_seconds } = window
  let seconds: number
  if (typeof reset_at === "number" && Number.isFinite(reset_at) && reset_at > 0) {
    seconds = reset_at - now
  } else if (
    typeof reset_after_seconds === "number" && Number.isFinite(reset_after_seconds) && reset_after_seconds >= 0
  ) {
    seconds = reset_after_seconds
  } else {
    return
  }

  const minutes = Math.max(0, Math.ceil(seconds / 60))
  const hours = Math.floor(minutes / 60)
  if (hours >= 24) return `${Math.floor(hours / 24)}d ${hours % 24}h`
  if (hours > 0) return `${hours}h ${minutes % 60}m`
  return `${minutes}m`
}

function remaining(window: Window | null | undefined, now: number): string {
  const used = window?.used_percent
  if (typeof used !== "number" || !Number.isFinite(used) || used < 0) return "n/a"
  const percentage = `${Math.round(Math.max(0, 100 - used))}%`
  const countdown = window && resetCountdown(window, now)
  return countdown ? `${percentage} (${countdown})` : percentage
}

function accountFromToken(access: string): string | undefined {
  const payload = access.split(".")[1]
  if (!payload) return
  try {
    const claims = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"))
    const account = claims?.chatgpt_account_id ?? claims?.["https://api.openai.com/auth"]?.chatgpt_account_id
    if (typeof account === "string" && account) return account
  } catch {
    // Opaque tokens do not provide an account header.
  }
}

// Resolve OAuth on the server; only the formatted reading crosses the RPC.
export default Plugin.define({
  id: "openrouter-spend",
  async setup(ctx) {
    const { active, resolve } = ctx.integration.connection
    let cache: { id: string; expires: number; result: Promise<Reading> } | undefined

    const registration = await ctx.rpc.register(UsageRpc, {
      async openAIUsage(): Promise<Reading> {
        try {
          const connection = await active("openai")
          if (connection?.type !== "credential" || connection.method !== "oauth") {
            cache = undefined
            return { text: null }
          }
          if (cache?.id === connection.id && cache.expires > Date.now()) return cache.result

          const result = (async (): Promise<Reading> => {
            try {
              const credential = await resolve(connection)
              if (credential?.type !== "oauth" || !credential.access) return { text: OPENAI_UNAVAILABLE }

              const headers = new Headers({
                Authorization: `Bearer ${credential.access}`,
                Accept: "application/json",
              })
              const storedAccount = credential.metadata?.accountID
              const account = typeof storedAccount === "string" && storedAccount
                ? storedAccount
                : accountFromToken(credential.access)
              if (account) headers.set("ChatGPT-Account-Id", account)

              const response = await fetch("https://chatgpt.com/backend-api/wham/usage", {
                headers,
                redirect: "error",
                signal: AbortSignal.timeout(10_000),
              })
              if (!response.ok) return { text: OPENAI_UNAVAILABLE }
              const usage = (await response.json()) as Usage | null
              const windows = [usage?.rate_limit?.primary_window, usage?.rate_limit?.secondary_window]
              const now = Date.now() / 1000
              const fiveHour = windows.find((window) => window?.limit_window_seconds === 18_000)
              const weekly = windows.find((window) => window?.limit_window_seconds === 604_800)
              return { text: `5H: ${remaining(fiveHour, now)} | WK: ${remaining(weekly, now)}` }
            } catch {
              return { text: OPENAI_UNAVAILABLE }
            }
          })()
          cache = { id: connection.id, expires: Date.now() + CACHE_MS, result }
          return result
        } catch {
          return { text: OPENAI_UNAVAILABLE }
        }
      },
    })
    return () => registration.dispose()
  },
})

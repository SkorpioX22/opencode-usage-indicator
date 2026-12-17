import { Plugin } from "@opencode/plugin/tui"
import { createEffect, createMemo, createRoot, createSignal } from "solid-js"
import { readFileSync } from "node:fs"
import { homedir } from "node:os"
import { join } from "node:path"
import { OPENAI_UNAVAILABLE, readOpenAIUsage, UsageRpc } from "./rpc.ts"

// Weekly budget object returned by the OpenRouter key endpoint.
type Budget = {
  limit_usd?: number
  spend_usd?: number
  remaining_usd?: number
  reset_interval?: string
  resets_at?: string
}

// Payload of GET https://openrouter.ai/api/v1/auth/key.
type KeyInfo = {
  usage_weekly?: number
  limit?: number | null
  limit_reset?: string | null
  effective_budget?: Budget | null
  budgets?: Budget[]
}

// Where the weekly spend number comes from.
type Reading = {
  spend: number
  limit: number | null
}

// Resolve the OpenRouter key: the OPENROUTER_API_KEY environment variable
// first, then the credential stored by `opencode auth login`.
const resolveKey = (): string | null => {
  const fromEnv = process.env.OPENROUTER_API_KEY
  if (fromEnv) return fromEnv
  try {
    const dataHome = process.env.XDG_DATA_HOME ?? join(homedir(), ".local", "share")
    const raw = readFileSync(join(dataHome, "opencode", "auth.json"), "utf8")
    const parsed = JSON.parse(raw) as { openrouter?: { key?: string } }
    const stored = parsed.openrouter?.key
    if (stored) return stored
  } catch {
    // Missing or unreadable auth file; treated as "no key configured".
  }
  return null
}

const REFRESH_MS = 60_000

const money = (value: number) => "$" + value.toFixed(2)

// Pick the weekly budget: the effective budget first, then any weekly budget
// in the list, then the key's own weekly usage counter, in that order.
const readWeekly = (info: KeyInfo): Reading | null => {
  const candidates = [info.effective_budget, ...(info.budgets ?? [])]
  const weekly = candidates.find((b) => b && b.reset_interval === "weekly")
  if (weekly && typeof weekly.spend_usd === "number" && typeof weekly.limit_usd === "number") {
    return { spend: weekly.spend_usd, limit: weekly.limit_usd }
  }
  if (info.limit_reset === "weekly" && typeof info.usage_weekly === "number" && typeof info.limit === "number") {
    return { spend: info.usage_weekly, limit: info.limit }
  }
  if (typeof info.usage_weekly === "number") {
    return { spend: info.usage_weekly, limit: typeof info.limit === "number" ? info.limit : null }
  }
  return null
}

export default Plugin.define({
  id: "openrouter-spend.tui",
  setup(context) {
    const [label, setLabel] = createSignal<string | null>(null)
    const [tone, setTone] = createSignal<"normal" | "warning" | "error">("normal")

    const [openAI, setOpenAI] = createSignal<string | null>(null)
    let openAIRequest: AbortController | undefined
    let key: string | null = null
    let inFlight = false
    let refreshedAt = 0

    // Fetch the key's current usage; try the documented /auth/key path first
    // and fall back to /key, which appears in the published OpenAPI spec.
    const refresh = async () => {
      key ??= resolveKey()
      if (!key || inFlight) return
      inFlight = true
      try {
        let response = await fetch("https://openrouter.ai/api/v1/auth/key", {
          headers: { Authorization: "Bearer " + key },
          signal: AbortSignal.timeout(10_000),
        })
        if (response.status === 404) {
          response = await fetch("https://openrouter.ai/api/v1/key", {
            headers: { Authorization: "Bearer " + key },
            signal: AbortSignal.timeout(10_000),
          })
        }
        if (!response.ok) {
          setLabel("wk n/a")
          setTone("error")
          return
        }
        const body = (await response.json()) as { data?: KeyInfo }
        const reading = body.data ? readWeekly(body.data) : null
        if (!reading) {
          setLabel("wk n/a")
          setTone("error")
          return
        }
        const text =
          reading.limit !== null
            ? "wk " + money(reading.spend) + "/" + money(reading.limit)
            : "wk " + money(reading.spend)
        const ratio = reading.limit !== null && reading.limit > 0 ? reading.spend / reading.limit : 0
        setLabel(text)
        setTone(ratio >= 1 ? "error" : ratio >= 0.8 ? "warning" : "normal")
      } catch {
        setLabel("wk n/a")
        setTone("error")
      } finally {
        refreshedAt = Date.now()
        inFlight = false
      }
    }

    const refreshOpenAI = async () => {
      if (openAIRequest) return
      const request = new AbortController()
      openAIRequest = request
      try {
        const text = await readOpenAIUsage(
          () => context.client.rpc(UsageRpc).openAIUsage({}, { signal: request.signal }) as Promise<{ text: string | null }>,
          request.signal,
        )
        if (!request.signal.aborted) setOpenAI(text)
      } catch {
        if (!request.signal.aborted) setOpenAI(OPENAI_UNAVAILABLE)
      } finally {
        if (openAIRequest === request) openAIRequest = undefined
      }
    }

    const { provider, dispose } = createRoot((dispose) => {
      const provider = createMemo(() => context.ui.model.current()?.providerID)
      createEffect(() => {
        const selected = provider()
        if (selected === "openai") {
          void refreshOpenAI()
          return
        }
        openAIRequest?.abort()
        openAIRequest = undefined
        setOpenAI(null)
        if (selected === "openrouter" && Date.now() - refreshedAt >= REFRESH_MS) void refresh()
      })
      return { provider, dispose }
    })

    const interval = setInterval(() => {
      if (provider() === "openrouter") void refresh()
      if (provider() === "openai") void refreshOpenAI()
    }, REFRESH_MS)

    // Refresh right after each completed turn so the number tracks live spend.
    const offExecution = context.data.on("session.execution.succeeded", () => {
      if (provider() === "openrouter") void refresh()
    })

    const color = () => {
      const current = tone()
      if (current === "error") return context.theme.text.feedback.error.base
      if (current === "warning") return context.theme.text.feedback.warning.base
      return context.theme.text.muted
    }

    const render = () => {
      const selected = provider()
      if (selected === "openai") {
        const text = openAI()
        return text ? <text fg={context.theme.text.muted}>{text}</text> : null
      }
      if (selected !== "openrouter") return null
      const text = label()
      if (!text) return null
      return <text fg={color()}>{text}</text>
    }

    const offHome = context.ui.slot({ append: "home.footer.status", render })
    const offPrompt = context.ui.slot({ append: "prompt.footer.status", render })

    return () => {
      clearInterval(interval)
      dispose()
      openAIRequest?.abort()
      offExecution()
      offHome()
      offPrompt()
    }
  },
})

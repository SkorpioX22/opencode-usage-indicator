import { Rpc } from "@opencode/plugin/rpc"
import { setTimeout as delay } from "node:timers/promises"

export const OPENAI_UNAVAILABLE = "5H: n/a | WK: n/a"

export async function readOpenAIUsage(
  read: () => Promise<{ text: string | null }>,
  signal: AbortSignal,
): Promise<string | null> {
  // On cold start, the server may accept RPC calls before registering the plugin.
  // Provider errors are returned as readings and do not trigger these retries.
  for (const wait of [0, 250, 750, 1_500]) {
    if (wait > 0) await delay(wait, undefined, { signal })
    signal.throwIfAborted()
    try {
      return (await read()).text
    } catch {
      signal.throwIfAborted()
    }
  }
  return OPENAI_UNAVAILABLE
}

export const UsageRpc = Rpc.define({
  id: "openrouter-spend",
  methods: {
    openAIUsage: {
      input: { type: "object", additionalProperties: false },
      output: {
        type: "object",
        properties: { text: { type: ["string", "null"] } },
        required: ["text"],
        additionalProperties: false,
      },
    },
  },
  events: {},
})

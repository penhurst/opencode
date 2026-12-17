import { explicitVariant } from "../model-options"
import type { ModelRef } from "../types"

export type SessionDefaults = {
  model?: ModelRef
  agent?: string
}

const STORAGE_KEY = "opencode-mobile-defaults-v1"

type StoredDefaults = {
  server: string
  defaults: SessionDefaults
}

function parseModel(value: unknown): ModelRef | undefined {
  if (!value || typeof value !== "object") return undefined
  const model = value as Record<string, unknown>
  if (typeof model.providerID !== "string" || !model.providerID) return undefined
  if (typeof model.id !== "string" || !model.id) return undefined
  const variant = typeof model.variant === "string" ? explicitVariant(model.variant) : undefined
  return {
    providerID: model.providerID,
    id: model.id,
    ...(variant ? { variant } : {}),
  }
}

// Defaults are device-local and tied to one server URL; they only affect sessions
// created from this mobile web client.
export function loadSessionDefaults(server: string): SessionDefaults {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY)
    if (!raw) return {}
    const parsed = JSON.parse(raw) as Partial<StoredDefaults>
    if (parsed.server !== server || !parsed.defaults || typeof parsed.defaults !== "object") return {}
    const model = parseModel(parsed.defaults.model)
    const agent =
      typeof parsed.defaults.agent === "string" && parsed.defaults.agent ? parsed.defaults.agent : undefined
    return {
      ...(model ? { model } : {}),
      ...(agent ? { agent } : {}),
    }
  } catch {
    return {}
  }
}

export function saveSessionDefaults(server: string, defaults: SessionDefaults): void {
  try {
    if (!defaults.model && !defaults.agent) {
      window.localStorage.removeItem(STORAGE_KEY)
      return
    }
    const stored: StoredDefaults = { server, defaults }
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(stored))
  } catch {
    // Private browsing or quota errors should not block using in-memory defaults.
  }
}

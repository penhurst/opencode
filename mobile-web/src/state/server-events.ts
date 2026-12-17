import { createSignal } from "solid-js"
import type { ConnectionState } from "../api/events"
import type { ServerEvent } from "../types"

type Listener = (event: ServerEvent) => void

const listeners = new Set<Listener>()

export const [connectionState, setConnectionState] = createSignal<ConnectionState>("disconnected")

export function emitServerEvent(event: ServerEvent): void {
  for (const listener of [...listeners]) listener(event)
}

export function onServerEvent(listener: Listener): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

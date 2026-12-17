import { AuthError, OpenCodeApi, TransportError } from "./client"
import type { ServerEvent } from "../types"

export type ConnectionState = "connecting" | "connected" | "disconnected"

export type SseMessage = {
  id?: string
  event?: string
  data: string
}

export class SseParser {
  private buffer = ""
  private dataLines: string[] = []
  private eventName: string | undefined
  private eventID: string | undefined

  push(chunk: string, final = false, onMessage?: (message: SseMessage) => void): void {
    if (chunk) this.buffer += chunk
    if (!final && this.buffer.endsWith("\r")) {
      const body = this.buffer.slice(0, -1).replaceAll("\r\n", "\n").replaceAll("\r", "\n")
      this.buffer = `${body}\r`
    } else {
      this.buffer = this.buffer.replaceAll("\r\n", "\n").replaceAll("\r", "\n")
    }
    let boundary = this.buffer.indexOf("\n\n")
    while (boundary >= 0) {
      const block = this.buffer.slice(0, boundary)
      this.buffer = this.buffer.slice(boundary + 2)
      this.consumeBlock(block, onMessage)
      boundary = this.buffer.indexOf("\n\n")
    }
    if (final && this.buffer.trim() !== "") {
      this.consumeBlock(this.buffer, onMessage)
      this.buffer = ""
    }
  }

  private consumeBlock(block: string, onMessage?: (message: SseMessage) => void): void {
    for (const line of block.split("\n")) {
      if (line.startsWith(":")) continue
      const separator = line.indexOf(":")
      const field = separator === -1 ? line : line.slice(0, separator)
      let value = separator === -1 ? "" : line.slice(separator + 1)
      if (value.startsWith(" ")) value = value.slice(1)
      if (field === "data") this.dataLines.push(value)
      else if (field === "event") this.eventName = value
      else if (field === "id") this.eventID = value
    }
    if (this.dataLines.length === 0) {
      this.eventName = undefined
      return
    }
    const message: SseMessage = {
      data: this.dataLines.join("\n"),
      ...(this.eventName ? { event: this.eventName } : {}),
      ...(this.eventID ? { id: this.eventID } : {}),
    }
    this.dataLines = []
    this.eventName = undefined
    onMessage?.(message)
  }

  reset(): void {
    this.buffer = ""
    this.dataLines = []
    this.eventName = undefined
    this.eventID = undefined
  }
}

function abortableSleep(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    if (signal.aborted) {
      resolve()
      return
    }
    const timer = setTimeout(finish, ms)
    function finish() {
      clearTimeout(timer)
      signal.removeEventListener("abort", finish)
      resolve()
    }
    signal.addEventListener("abort", finish, { once: true })
  })
}

export async function streamEvents(
  api: OpenCodeApi,
  options: {
    signal: AbortSignal
    onEvent: (event: ServerEvent) => void
    onStatus?: (state: ConnectionState) => void
    onAuthError?: (error: AuthError) => void
  },
): Promise<void> {
  const { signal, onEvent, onStatus, onAuthError } = options
  let attempt = 0
  while (!signal.aborted) {
    onStatus?.(attempt === 0 ? "connecting" : "disconnected")
    try {
      const response = await fetch(api.buildUrl("/api/event"), {
        method: "GET",
        headers: {
          Authorization: api.authHeader,
          Accept: "text/event-stream",
          "Cache-Control": "no-cache",
        },
        credentials: "omit",
        cache: "no-store",
        signal,
      })
      if (response.status === 401) {
        const error = new AuthError("Authentication required")
        onAuthError?.(error)
        return
      }
      if (!response.ok) {
        throw new TransportError(`Event stream failed with status ${response.status}`)
      }
      if (!response.body) throw new TransportError("Event stream has no response body")
      onStatus?.("connected")
      attempt = 0
      const reader = response.body.getReader()
      const decoder = new TextDecoder()
      const parser = new SseParser()
      try {
        while (!signal.aborted) {
          const { done, value } = await reader.read()
          if (done) {
            parser.push(decoder.decode(), true, (message) => {
              try {
                onEvent(JSON.parse(message.data) as ServerEvent)
              } catch {
                // Ignore malformed frames from an interrupted stream.
              }
            })
            break
          }
          parser.push(decoder.decode(value, { stream: true }), false, (message) => {
            try {
              const event = JSON.parse(message.data) as ServerEvent
              if (event.type === "server.connected") attempt = 0
              onEvent(event)
            } catch {
              // Keep the stream alive when a single frame cannot be decoded.
            }
          })
        }
      } finally {
        await reader.cancel().catch(() => undefined)
      }
    } catch (error) {
      if (signal.aborted) return
      if (error instanceof AuthError) {
        onAuthError?.(error)
        return
      }
    }
    if (signal.aborted) return
    onStatus?.("disconnected")
    attempt += 1
    const delay = Math.min(10_000, 500 * 2 ** Math.min(attempt, 5))
    await abortableSleep(delay, signal)
  }
}

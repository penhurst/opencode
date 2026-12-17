import { createSignal } from "solid-js"

export type Route =
  | { kind: "sessions" }
  | { kind: "session"; id: string }

function parseLocation(): Route {
  const path = window.location.pathname.replace(/\/+$/, "") || "/"
  const match = /^\/session\/([^/]+)$/.exec(path)
  if (!match) return { kind: "sessions" }
  try {
    return { kind: "session", id: decodeURIComponent(match[1]) }
  } catch {
    return { kind: "sessions" }
  }
}

export const [route, setRoute] = createSignal<Route>(parseLocation())

export function installRouter(): void {
  window.addEventListener("popstate", () => setRoute(parseLocation()))
}

export function navigate(path: string, replace = false): void {
  if (replace) window.history.replaceState(null, "", path)
  else window.history.pushState(null, "", path)
  setRoute(parseLocation())
}

export function sessionPath(sessionID: string): string {
  return `/session/${encodeURIComponent(sessionID)}`
}

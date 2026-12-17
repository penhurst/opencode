import { createMemo, createSignal, For, Show } from "solid-js"
import type { ConnectionState } from "../api/events"
import { explicitVariant } from "../model-options"
import type { ServerInfo, SessionActiveMap, SessionInfo } from "../types"
import { AlertIcon, BrandMark, PlusIcon, RefreshIcon, SettingsIcon, TrashIcon } from "./icons"

function basename(path: string): string {
  const clean = path.replace(/\/+$/, "")
  const parts = clean.split("/")
  return parts[parts.length - 1] || clean
}

function formatUpdated(timestamp: number): string {
  const date = new Date(timestamp)
  const now = new Date()
  const sameDay = date.toDateString() === now.toDateString()
  if (sameDay) return date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })
  return date.toLocaleDateString([], { month: "short", day: "numeric" })
}

export function SessionListView(props: {
  serverInfo: ServerInfo | null
  sessions: SessionInfo[]
  active: SessionActiveMap
  loading: boolean
  error: string | null
  connection: ConnectionState
  creating: boolean
  onCreate: () => void
  onRefresh: () => void
  onOpen: (session: SessionInfo) => void
  onDelete: (session: SessionInfo) => void
  onSettings: () => void
}) {
  const [query, setQuery] = createSignal("")

  const filtered = createMemo(() => {
    const needle = query().trim().toLowerCase()
    const list = [...props.sessions].sort((left, right) => {
      const leftRunning = Boolean(props.active[left.id])
      const rightRunning = Boolean(props.active[right.id])
      if (leftRunning !== rightRunning) return leftRunning ? -1 : 1
      return right.time.updated - left.time.updated
    })
    if (!needle) return list
    return list.filter((session) =>
      `${session.title ?? ""} ${session.location.directory} ${session.model?.providerID ?? ""} ${session.model?.id ?? ""} ${explicitVariant(session.model?.variant) ?? ""} ${session.agent ?? ""}`
        .toLowerCase()
        .includes(needle),
    )
  })

  return (
    <main class="scroll-page session-list-page">
      <header class="list-hero">
        <div class="hero-top">
          <div class="hero-brand">
            <BrandMark size={40} />
            <div>
              <h1>OpenCode</h1>
              <p>
                <span class={`connection-dot connection-${props.connection}`} />
                {props.connection === "connected"
                  ? `Connected${props.serverInfo ? ` · v${props.serverInfo.version}` : ""}`
                  : props.connection === "connecting"
                    ? "Connecting…"
                    : "Reconnecting…"}
              </p>
            </div>
          </div>
          <div class="hero-icons">
            <button class="icon-button" type="button" aria-label="Settings" onClick={props.onSettings}>
              <SettingsIcon />
            </button>
          </div>
        </div>
        <div class="hero-actions">
          <button class="primary-button new-session-button" type="button" disabled={props.creating} onClick={props.onCreate}>
            <PlusIcon size={18} />
            {props.creating ? "Creating…" : "New session"}
          </button>
          <button class="icon-button" type="button" aria-label="Refresh sessions" onClick={props.onRefresh}>
            <RefreshIcon />
          </button>
        </div>
        <input
          class="text-input search-input"
          type="search"
          placeholder="Search sessions"
          value={query()}
          onInput={(event) => setQuery(event.currentTarget.value)}
        />
      </header>

      <Show when={props.error}>
        <div class="inline-error" role="alert">
          <AlertIcon size={18} />
          <span>{props.error}</span>
          <button class="text-button" type="button" onClick={props.onRefresh}>
            Retry
          </button>
        </div>
      </Show>

      <Show
        when={!props.loading || props.sessions.length > 0}
        fallback={
          <div class="empty-state">
            <span class="spinner" />
            <span>Loading sessions…</span>
          </div>
        }
      >
        <Show
          when={filtered().length > 0}
          fallback={
            <div class="empty-state">
              <p>{props.sessions.length === 0 ? "No sessions yet." : "No sessions match your search."}</p>
              <Show when={props.sessions.length === 0}>
                <button class="secondary-button" type="button" disabled={props.creating} onClick={props.onCreate}>
                  Start a new session
                </button>
              </Show>
            </div>
          }
        >
          <section class="session-rows" aria-label="Sessions">
            <For each={filtered()}>
              {(session) => {
                const running = () => Boolean(props.active[session.id])
                return (
                  <div class="session-row-shell">
                    <button class="session-row" type="button" onClick={() => props.onOpen(session)}>
                      <div class="session-row-top">
                        <span class="session-row-title">{session.title || "Untitled session"}</span>
                        <span class="session-row-time">{formatUpdated(session.time.updated)}</span>
                      </div>
                      <div class="session-row-meta">
                        <span class="path-chip">{basename(session.location.directory)}</span>
                        <Show when={session.model}>
                          <span class="model-chip">
                            {session.model!.providerID}/{session.model!.id}
                            {explicitVariant(session.model!.variant)
                              ? ` · ${explicitVariant(session.model!.variant)}`
                              : ""}
                          </span>
                        </Show>
                        <Show when={session.agent}>
                          <span class="agent-chip">{session.agent}</span>
                        </Show>
                        <Show when={running()}>
                          <span class="running-chip">
                            <span class="pulse-dot" />
                            Running
                          </span>
                        </Show>
                      </div>
                    </button>
                    <button
                      class="session-delete-button"
                      type="button"
                      aria-label={`Delete ${session.title || "untitled session"}`}
                      onClick={() => props.onDelete(session)}
                    >
                      <TrashIcon size={22} />
                    </button>
                  </div>
                )
              }}
            </For>
          </section>
        </Show>
      </Show>
    </main>
  )
}

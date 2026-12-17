import { createEffect, createMemo, createSignal, Match, onCleanup, onMount, Show, Switch } from "solid-js"
import {
  ApiError,
  AuthError,
  OpenCodeApi,
  TransportError,
  normalizeServerUrl,
  type ApiConfig,
} from "./api/client"
import { streamEvents } from "./api/events"
import { LoginView, type LoginInput } from "./components/LoginView"
import { SettingsSheet } from "./components/SettingsSheet"
import { SessionListView } from "./components/SessionListView"
import { SessionView } from "./components/SessionView"
import { loadSessionDefaults, saveSessionDefaults, type SessionDefaults } from "./state/preferences"
import { navigate, route, sessionPath } from "./state/router"
import { connectionState, emitServerEvent, setConnectionState } from "./state/server-events"
import type {
  LocationInfo,
  ServerEvent,
  ServerInfo,
  SessionActiveMap,
  SessionInfo,
} from "./types"

const STORAGE_KEY = "opencode-mobile-auth-v1"

function loadStoredAuth(): ApiConfig | null {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as Partial<ApiConfig>
    if (
      typeof parsed.server !== "string" ||
      typeof parsed.username !== "string" ||
      typeof parsed.password !== "string"
    ) {
      return null
    }
    return {
      server: parsed.server,
      username: parsed.username || "opencode",
      password: parsed.password,
    }
  } catch {
    return null
  }
}

function storeAuth(auth: ApiConfig): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(auth))
  } catch {
    // Private browsing or quota errors should not block using the current session.
  }
}

function clearStoredAuth(): void {
  try {
    window.localStorage.removeItem(STORAGE_KEY)
  } catch {
    // Ignore storage access failures.
  }
}

export default function App() {
  const [auth, setAuth] = createSignal<ApiConfig | null>(null)
  const [booting, setBooting] = createSignal(true)
  const [loginBusy, setLoginBusy] = createSignal(false)
  const [loginError, setLoginError] = createSignal<string | null>(null)
  const [defaultServer, setDefaultServer] = createSignal(window.location.origin)
  const [serverInfo, setServerInfo] = createSignal<ServerInfo | null>(null)
  const [location, setLocation] = createSignal<LocationInfo | null>(null)
  const [sessions, setSessions] = createSignal<SessionInfo[]>([])
  const [active, setActive] = createSignal<SessionActiveMap>({})
  const [sessionsLoading, setSessionsLoading] = createSignal(false)
  const [sessionsError, setSessionsError] = createSignal<string | null>(null)
  const [creatingSession, setCreatingSession] = createSignal(false)
  const [showSettings, setShowSettings] = createSignal(false)
  const [sessionDefaults, setSessionDefaults] = createSignal<SessionDefaults>({})
  const [deleteTarget, setDeleteTarget] = createSignal<SessionInfo | null>(null)
  const [deleting, setDeleting] = createSignal(false)
  const [deleteError, setDeleteError] = createSignal<string | null>(null)

  const api = createMemo(() => {
    const config = auth()
    return config ? new OpenCodeApi(config) : null
  })

  let sessionReloadTimer: number | undefined
  let sessionsRequestId = 0
  let disposed = false

  function logout(message?: string) {
    clearStoredAuth()
    setAuth(null)
    setSessions([])
    setActive({})
    setServerInfo(null)
    setLocation(null)
    setShowSettings(false)
    setSessionDefaults({})
    setDeleteTarget(null)
    setDeleting(false)
    setDeleteError(null)
    setConnectionState("disconnected")
    setLoginError(message ?? null)
    navigate("/", true)
  }

  async function loadSessions() {
    const client = api()
    if (!client) return
    const requestId = ++sessionsRequestId
    setSessionsLoading(true)
    setSessionsError(null)
    try {
      const needsLocation = !location()
      const [page, activeMap, locationInfo] = await Promise.all([
        client.listSessions({ parentID: null, archived: false, order: "desc", limit: 200 }),
        client.activeSessions(),
        needsLocation ? client.location().catch(() => null) : Promise.resolve(location()),
      ])
      if (disposed || requestId !== sessionsRequestId) return
      setSessions(page.data.filter((session) => !session.parentID))
      setActive(activeMap)
      if (locationInfo) setLocation(locationInfo)
    } catch (error) {
      if (disposed || requestId !== sessionsRequestId) return
      if (error instanceof AuthError) logout("Authentication expired. Sign in again.")
      else setSessionsError(error instanceof Error ? error.message : String(error))
    } finally {
      if (!disposed && requestId === sessionsRequestId) setSessionsLoading(false)
    }
  }

  function scheduleSessionReload(delay = 200) {
    if (sessionReloadTimer !== undefined) window.clearTimeout(sessionReloadTimer)
    sessionReloadTimer = window.setTimeout(() => {
      sessionReloadTimer = undefined
      void loadSessions()
    }, delay)
  }

  function removeActive(sessionID: string) {
    setActive((current) => {
      if (!(sessionID in current)) return current
      const next = { ...current }
      delete next[sessionID]
      return next
    })
  }

  function handleGlobalEvent(event: ServerEvent) {
    if (event.type === "server.connected") {
      scheduleSessionReload()
      return
    }
    const sessionID =
      event.data && typeof event.data === "object" && typeof event.data.sessionID === "string"
        ? event.data.sessionID
        : undefined
    if (
      event.type === "session.created" ||
      event.type === "session.deleted" ||
      event.type === "session.renamed" ||
      event.type === "session.archived" ||
      event.type === "session.unarchived"
    ) {
      if (event.type === "session.deleted" && sessionID) {
        setSessions((current) => current.filter((session) => session.id !== sessionID))
        if (deleteTarget()?.id === sessionID && !deleting()) {
          setDeleteTarget(null)
          setDeleteError(null)
        }
        const currentRoute = route()
        if (currentRoute.kind === "session" && currentRoute.id === sessionID) navigate("/", true)
      }
      if (event.type === "session.renamed" && sessionID && typeof event.data?.title === "string") {
        setSessions((current) =>
          current.map((session) =>
            session.id === sessionID ? { ...session, title: event.data.title } : session,
          ),
        )
      }
      scheduleSessionReload()
      return
    }
    if (event.type === "session.model.selected" && sessionID && event.data?.model) {
      setSessions((current) =>
        current.map((session) =>
          session.id === sessionID ? { ...session, model: event.data.model } : session,
        ),
      )
      return
    }
    if (event.type === "session.agent.selected" && sessionID && typeof event.data?.agent === "string") {
      setSessions((current) =>
        current.map((session) =>
          session.id === sessionID ? { ...session, agent: event.data.agent } : session,
        ),
      )
      return
    }
    if (event.type === "session.execution.started" && sessionID) {
      setActive((current) => ({ ...current, [sessionID]: { type: "running" } }))
      return
    }
    if (
      (event.type === "session.execution.succeeded" ||
        event.type === "session.execution.failed" ||
        event.type === "session.execution.interrupted" ||
        event.type === "session.idle") &&
      sessionID
    ) {
      removeActive(sessionID)
      return
    }
    if (event.type === "session.status" && sessionID) {
      const status = event.data?.status
      if (status?.type === "idle") removeActive(sessionID)
      else if (status) setActive((current) => ({ ...current, [sessionID]: { type: "running" } }))
    }
  }

  async function login(input: LoginInput) {
    if (loginBusy()) return
    setLoginBusy(true)
    setLoginError(null)
    try {
      const server = normalizeServerUrl(input.server)
      const candidate: ApiConfig = {
        server,
        username: input.username.trim() || "opencode",
        password: input.password,
      }
      const client = new OpenCodeApi(candidate)
      const info = await client.info()
      const locationInfo = await client.location().catch(() => null)
      if (disposed) return
      storeAuth(candidate)
      setDefaultServer(server)
      setServerInfo(info)
      setLocation(locationInfo)
      setAuth(candidate)
      setSessionDefaults(loadSessionDefaults(server))
    } catch (error) {
      if (disposed) return
      if (error instanceof AuthError) setLoginError("Incorrect username or password.")
      else if (error instanceof ApiError || error instanceof TransportError) setLoginError(error.message)
      else setLoginError(error instanceof Error ? error.message : String(error))
    } finally {
      if (!disposed) setLoginBusy(false)
    }
  }

  async function createSession() {
    const client = api()
    if (!client || creatingSession()) return
    setCreatingSession(true)
    setSessionsError(null)
    try {
      let currentLocation = location()
      if (!currentLocation) {
        currentLocation = await client.location()
        if (!disposed) setLocation(currentLocation)
      }
      const defaults = sessionDefaults()
      const created = await client.createSession({
        ...(currentLocation ? { location: { directory: currentLocation.directory } } : {}),
        ...(defaults.model ? { model: defaults.model } : {}),
        ...(defaults.agent ? { agent: defaults.agent } : {}),
      })
      if (disposed) return
      setSessions((current) => [created, ...current.filter((session) => session.id !== created.id)])
      navigate(sessionPath(created.id))
    } catch (error) {
      if (disposed) return
      if (error instanceof AuthError) logout("Authentication expired. Sign in again.")
      else setSessionsError(error instanceof Error ? error.message : String(error))
    } finally {
      if (!disposed) setCreatingSession(false)
    }
  }

  function openSession(session: SessionInfo) {
    navigate(sessionPath(session.id))
  }

  function updateSessionDefaults(next: SessionDefaults) {
    setSessionDefaults(next)
    const server = auth()?.server
    if (server) saveSessionDefaults(server, next)
  }

  function requestDelete(session: SessionInfo) {
    setDeleteError(null)
    setDeleteTarget(session)
  }

  function closeDelete() {
    if (deleting()) return
    setDeleteTarget(null)
    setDeleteError(null)
  }

  async function confirmDelete() {
    const client = api()
    const target = deleteTarget()
    if (!client || !target || deleting()) return
    setDeleting(true)
    setDeleteError(null)
    try {
      await client.removeSession(target.id)
      if (disposed) return
      setSessions((current) => current.filter((session) => session.id !== target.id))
      removeActive(target.id)
      const currentRoute = route()
      if (currentRoute.kind === "session" && currentRoute.id === target.id) navigate("/", true)
      setDeleteTarget(null)
    } catch (error) {
      if (disposed) return
      if (error instanceof AuthError) logout("Authentication expired. Sign in again.")
      else setDeleteError(error instanceof Error ? error.message : String(error))
    } finally {
      if (!disposed) setDeleting(false)
    }
  }

  onMount(() => {
    const stored = loadStoredAuth()
    if (!stored) {
      setBooting(false)
      return
    }
    setDefaultServer(stored.server)
    const client = new OpenCodeApi(stored)
    void (async () => {
      try {
        const info = await client.info()
        const locationInfo = await client.location().catch(() => null)
        if (disposed) return
        setServerInfo(info)
        setLocation(locationInfo)
        setAuth(stored)
        setSessionDefaults(loadSessionDefaults(stored.server))
      } catch (error) {
        if (disposed) return
        if (error instanceof AuthError) {
          clearStoredAuth()
          setLoginError("Stored credentials were rejected. Sign in again.")
        } else if (error instanceof TransportError) {
          setLoginError("Could not reach the saved server. Check the address and try again.")
        } else {
          setLoginError(error instanceof Error ? error.message : String(error))
        }
      } finally {
        if (!disposed) setBooting(false)
      }
    })()
  })

  createEffect(() => {
    const client = api()
    if (!client) {
      setConnectionState("disconnected")
      return
    }
    setConnectionState("connecting")
    const controller = new AbortController()
    void streamEvents(client, {
      signal: controller.signal,
      onStatus: (state) => setConnectionState(state),
      onEvent: (event) => {
        emitServerEvent(event)
        handleGlobalEvent(event)
      },
      onAuthError: () => {
        if (!controller.signal.aborted) logout("Authentication expired. Sign in again.")
      },
    })
    onCleanup(() => controller.abort())
  })

  createEffect(() => {
    const client = api()
    if (client && route().kind === "sessions") void loadSessions()
  })

  onCleanup(() => {
    disposed = true
    if (sessionReloadTimer !== undefined) window.clearTimeout(sessionReloadTimer)
  })

  return (
    <>
      <Show
        when={!booting()}
        fallback={
          <div class="boot-screen">
            <span class="spinner" />
            <span>Loading…</span>
          </div>
        }
      >
        <Switch>
          <Match when={!auth()}>
            <LoginView
              defaultServer={defaultServer()}
              busy={loginBusy()}
              error={loginError()}
              onSubmit={login}
            />
          </Match>
          <Match when={route().kind === "session"}>
            <Show when={route().kind === "session" ? route() : undefined} keyed>
              {(current) => (
                <Show when={api()}>
                  {(client) => (
                    <SessionView
                      api={client()}
                      sessionID={current.kind === "session" ? current.id : ""}
                      connection={connectionState()}
                      onBack={() => navigate("/")}
                      onAuthError={() => logout("Authentication expired. Sign in again.")}
                    />
                  )}
                </Show>
              )}
            </Show>
          </Match>
          <Match when={auth()}>
            <SessionListView
              serverInfo={serverInfo()}
              sessions={sessions()}
              active={active()}
              loading={sessionsLoading()}
              error={sessionsError()}
              connection={connectionState()}
              creating={creatingSession()}
              onCreate={() => void createSession()}
              onRefresh={() => void loadSessions()}
              onOpen={openSession}
              onDelete={requestDelete}
              onSettings={() => setShowSettings(true)}
            />
          </Match>
        </Switch>
      </Show>

      <Show when={showSettings()}>
        <Show when={api()}>
          {(client) => (
            <SettingsSheet
              api={client()}
              serverUrl={auth()?.server ?? ""}
              serverInfo={serverInfo()}
              location={location()}
              defaults={sessionDefaults()}
              onChange={updateSessionDefaults}
              onSignOut={() => logout()}
              onClose={() => setShowSettings(false)}
            />
          )}
        </Show>
      </Show>

      <Show when={deleteTarget()}>
        {(target) => (
          <div class="sheet-backdrop" onClick={(event) => event.target === event.currentTarget && closeDelete()}>
            <section class="sheet confirm-sheet" role="dialog" aria-modal="true" aria-label="Delete session">
              <div class="sheet-handle" />
              <header class="sheet-header">
                <h2>Delete session?</h2>
              </header>
              <p class="confirm-message">
                Delete {target().title || "Untitled session"}? This cannot be undone.
              </p>
              <Show when={deleteError()}>
                <div class="form-error" role="alert">
                  {deleteError()}
                </div>
              </Show>
              <div class="pending-actions confirm-actions">
                <button class="secondary-button" type="button" disabled={deleting()} onClick={closeDelete}>
                  Cancel
                </button>
                <button
                  class="danger-button"
                  type="button"
                  disabled={deleting()}
                  onClick={() => void confirmDelete()}
                >
                  {deleting() ? "Deleting…" : "Delete"}
                </button>
              </div>
            </section>
          </div>
        )}
      </Show>
    </>
  )
}

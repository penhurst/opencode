import type {
  AgentInfo,
  FormAnswer,
  FormInfo,
  LocationInfo,
  MessageListResponse,
  ModelInfo,
  ModelRef,
  PermissionDecision,
  PermissionRequest,
  PromptResult,
  ServerInfo,
  SessionActiveMap,
  SessionInfo,
  SessionListResponse,
} from "../types"

export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly body?: unknown,
  ) {
    super(message)
    this.name = "ApiError"
  }
}

export class AuthError extends ApiError {
  constructor(message = "Authentication required", body?: unknown) {
    super(401, message, body)
    this.name = "AuthError"
  }
}

export class TransportError extends Error {
  constructor(
    message: string,
    readonly cause?: unknown,
  ) {
    super(message)
    this.name = "TransportError"
  }
}

export type ApiConfig = {
  server: string
  username: string
  password: string
}

export function normalizeServerUrl(value: string): string {
  const trimmed = value.trim()
  if (!trimmed) throw new Error("Server URL is required")
  const withScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(trimmed) ? trimmed : `http://${trimmed}`
  const url = new URL(withScheme)
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new Error("Server URL must use http or https")
  }
  return url.href.replace(/\/+$/, "")
}

export function encodeBasicAuth(username: string, password: string): string {
  const bytes = new TextEncoder().encode(`${username}:${password}`)
  let binary = ""
  for (const byte of bytes) binary += String.fromCharCode(byte)
  return `Basic ${btoa(binary)}`
}

export function appendQuery(params: URLSearchParams, key: string, value: unknown): void {
  if (value === undefined) return
  if (value === null) {
    params.append(key, "null")
    return
  }
  if (Array.isArray(value)) {
    for (const item of value) appendQuery(params, key, item)
    return
  }
  if (typeof value === "object") {
    for (const [child, item] of Object.entries(value as Record<string, unknown>)) {
      appendQuery(params, `${key}[${child}]`, item)
    }
    return
  }
  params.append(key, String(value))
}

type RequestOptions = {
  query?: Record<string, unknown>
  body?: unknown
  signal?: AbortSignal
  headers?: Record<string, string>
}

export class OpenCodeApi {
  readonly server: string
  readonly username: string
  readonly password: string
  readonly authHeader: string

  constructor(config: ApiConfig) {
    this.server = normalizeServerUrl(config.server)
    this.username = config.username || "opencode"
    this.password = config.password
    this.authHeader = encodeBasicAuth(this.username, this.password)
  }

  buildUrl(path: string, query?: Record<string, unknown>): string {
    const base = this.server.endsWith("/") ? this.server : `${this.server}/`
    const url = new URL(path.replace(/^\//, ""), base)
    for (const [key, value] of Object.entries(query ?? {})) appendQuery(url.searchParams, key, value)
    return url.toString()
  }

  async request<T>(method: string, path: string, options: RequestOptions = {}): Promise<T> {
    const url = this.buildUrl(path, options.query)
    const headers = new Headers(options.headers)
    headers.set("Authorization", this.authHeader)
    headers.set("Accept", "application/json")
    if (options.body !== undefined) headers.set("Content-Type", "application/json")
    let response: Response
    try {
      response = await fetch(url, {
        method,
        headers,
        body: options.body === undefined ? undefined : JSON.stringify(options.body),
        credentials: "omit",
        cache: "no-store",
        signal: options.signal,
      })
    } catch (cause) {
      if (options.signal?.aborted) throw cause
      throw new TransportError("Could not reach the OpenCode server", cause)
    }
    if (response.status === 401) {
      const body = await response.clone().json().catch(() => undefined)
      throw new AuthError("Authentication required", body)
    }
    if (!response.ok) {
      const text = await response.text().catch(() => "")
      let parsed: unknown
      try {
        parsed = text ? JSON.parse(text) : undefined
      } catch {
        parsed = undefined
      }
      let message = text || `Request failed with status ${response.status}`
      if (parsed && typeof parsed === "object" && "message" in parsed) {
        message = String((parsed as { message?: unknown }).message)
      }
      throw new ApiError(response.status, message, parsed)
    }
    if (response.status === 204) return undefined as T
    const text = await response.text()
    if (!text) return undefined as T
    return JSON.parse(text) as T
  }

  info(signal?: AbortSignal): Promise<ServerInfo> {
    return this.request<ServerInfo>("GET", "/api/info", { signal })
  }

  location(signal?: AbortSignal): Promise<LocationInfo> {
    return this.request<LocationInfo>("GET", "/api/location", { signal })
  }

  async listSessions(
    input: {
      limit?: number
      order?: "asc" | "desc"
      parentID?: string | null
      archived?: boolean
      directory?: string
      project?: string
      search?: string
      cursor?: string
    } = {},
    signal?: AbortSignal,
  ): Promise<SessionListResponse> {
    return this.request<SessionListResponse>("GET", "/api/session", {
      query: input,
      signal,
    })
  }

  activeSessions(signal?: AbortSignal): Promise<SessionActiveMap> {
    return this.request<SessionActiveMap>("GET", "/api/session/active", { signal })
  }

  getSession(sessionID: string, signal?: AbortSignal): Promise<SessionInfo> {
    return this.request<{ data: SessionInfo }>("GET", `/api/session/${encodeURIComponent(sessionID)}`, {
      signal,
    }).then((response) => response.data)
  }

  createSession(
    input: {
      title?: string
      location?: { directory: string }
      agent?: string
      model?: ModelRef
    } = {},
    signal?: AbortSignal,
  ): Promise<SessionInfo> {
    return this.request<{ data: SessionInfo }>("POST", "/api/session", {
      body: input,
      signal,
    }).then((response) => response.data)
  }

  updateSession(
    sessionID: string,
    input: { title?: string; archived?: boolean },
    signal?: AbortSignal,
  ): Promise<void> {
    return this.request<void>("PATCH", `/api/session/${encodeURIComponent(sessionID)}`, {
      body: input,
      signal,
    })
  }

  removeSession(sessionID: string, signal?: AbortSignal): Promise<void> {
    return this.request<void>("DELETE", `/api/session/${encodeURIComponent(sessionID)}`, { signal })
  }

  listMessages(
    sessionID: string,
    input: { limit?: number; order?: "asc" | "desc"; cursor?: string } = {},
    signal?: AbortSignal,
  ): Promise<MessageListResponse> {
    return this.request<MessageListResponse>("GET", `/api/session/${encodeURIComponent(sessionID)}/message`, {
      query: input,
      signal,
    })
  }

  prompt(sessionID: string, text: string, signal?: AbortSignal): Promise<PromptResult> {
    return this.request<{ data: PromptResult }>(
      "POST",
      `/api/session/${encodeURIComponent(sessionID)}/prompt`,
      { body: { text }, signal },
    ).then((response) => response.data)
  }

  interrupt(sessionID: string, signal?: AbortSignal): Promise<{ interrupted: boolean }> {
    return this.request<{ interrupted: boolean }>(
      "POST",
      `/api/session/${encodeURIComponent(sessionID)}/interrupt`,
      { signal },
    )
  }

  listAgents(location?: string, signal?: AbortSignal): Promise<AgentInfo[]> {
    return this.request<{ data: AgentInfo[] }>("GET", "/api/agent", {
      query: location ? { location: { directory: location } } : undefined,
      signal,
    }).then((response) => response.data)
  }

  listModels(location?: string, signal?: AbortSignal): Promise<ModelInfo[]> {
    return this.request<{ data: ModelInfo[] }>("GET", "/api/model", {
      query: location ? { location: { directory: location } } : undefined,
      signal,
    }).then((response) => response.data)
  }

  switchModel(sessionID: string, model: ModelRef, signal?: AbortSignal): Promise<void> {
    return this.request<void>("POST", `/api/session/${encodeURIComponent(sessionID)}/model`, {
      body: { model },
      signal,
    })
  }

  switchAgent(sessionID: string, agent: string, signal?: AbortSignal): Promise<void> {
    return this.request<void>("POST", `/api/session/${encodeURIComponent(sessionID)}/agent`, {
      body: { agent },
      signal,
    })
  }

  listPermissions(sessionID: string, signal?: AbortSignal): Promise<PermissionRequest[]> {
    return this.request<{ data: PermissionRequest[] }>(
      "GET",
      `/api/session/${encodeURIComponent(sessionID)}/permission`,
      { signal },
    ).then((response) => response.data)
  }

  replyPermission(
    sessionID: string,
    requestID: string,
    decision: PermissionDecision,
    message?: string,
    signal?: AbortSignal,
  ): Promise<void> {
    return this.request<void>(
      "POST",
      `/api/session/${encodeURIComponent(sessionID)}/permission/${encodeURIComponent(requestID)}/reply`,
      { body: { decision, ...(message ? { message } : {}) }, signal },
    )
  }

  listForms(sessionID: string, signal?: AbortSignal): Promise<FormInfo[]> {
    return this.request<{ data: FormInfo[] }>(
      "GET",
      `/api/session/${encodeURIComponent(sessionID)}/form`,
      { signal },
    ).then((response) => response.data)
  }

  replyForm(
    sessionID: string,
    formID: string,
    answer: FormAnswer,
    signal?: AbortSignal,
  ): Promise<void> {
    return this.request<void>(
      "POST",
      `/api/session/${encodeURIComponent(sessionID)}/form/${encodeURIComponent(formID)}/reply`,
      { body: { answer }, signal },
    )
  }

  cancelForm(sessionID: string, formID: string, message?: string, signal?: AbortSignal): Promise<void> {
    return this.request<void>(
      "DELETE",
      `/api/session/${encodeURIComponent(sessionID)}/form/${encodeURIComponent(formID)}`,
      { query: message ? { message } : undefined, signal },
    )
  }
}

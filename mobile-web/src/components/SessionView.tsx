import { createSignal, onCleanup, onMount, Show } from "solid-js"
import { AuthError, type OpenCodeApi } from "../api/client"
import type { ConnectionState } from "../api/events"
import { VARIANT_DEFAULT, explicitVariant, modelVariants } from "../model-options"
import { messageIDFromEvent, applyMessageEvent, appendUserMessage, type StreamIndex } from "../state/messageReducer"
import { onServerEvent } from "../state/server-events"
import {
  eventSessionID,
  type AgentInfo,
  type FormAnswer,
  type FormInfo,
  type ModelInfo,
  type PermissionDecision,
  type PermissionRequest,
  type ServerEvent,
  type SessionInfo,
  type SessionMessage,
  type SessionStatus,
  type UserMessage,
} from "../types"
import { PendingPanel } from "./PendingPanel"
import { PickerSheet, type PickerItem } from "./PickerSheet"
import { TranscriptView } from "./MessageView"
import { ArrowDownIcon, ChevronLeftIcon, HomeIcon, SendIcon, StopIcon } from "./icons"

const MESSAGE_PAGE_SIZE = 60

const MESSAGE_EVENT_TYPES = new Set([
  "session.step.started",
  "session.step.ended",
  "session.step.failed",
  "session.text.started",
  "session.text.delta",
  "session.text.ended",
  "session.reasoning.started",
  "session.reasoning.delta",
  "session.reasoning.ended",
  "session.tool.input.started",
  "session.tool.input.delta",
  "session.tool.input.ended",
  "session.tool.called",
  "session.tool.progress",
  "session.tool.durable",
  "session.tool.success",
  "session.tool.failed",
  "session.message.content.updated",
  "session.shell.started",
  "session.shell.ended",
  "session.synthetic",
  "session.skill.activated",
  "session.compaction.started",
  "session.compaction.delta",
  "session.compaction.ended",
  "session.compaction.failed",
  "session.retry.scheduled",
  "session.model.selected",
  "session.agent.selected",
  "session.moved",
])

function errorMessage(error: unknown): string {
  if (error instanceof Error) return error.message
  return String(error)
}

function modelLabel(model: SessionInfo["model"], hasVariants = false): string {
  if (!model) return "Default"
  const base = model.id || model.providerID || "Default"
  const variant = explicitVariant(model.variant)
  if (variant) return `${base} · ${variant}`
  return hasVariants ? `${base} · Default` : base
}

export function SessionView(props: {
  api: OpenCodeApi
  sessionID: string
  connection: ConnectionState
  onBack: () => void
  onAuthError: (error: AuthError) => void
}) {
  const [session, setSession] = createSignal<SessionInfo | null>(null)
  const [messages, setMessages] = createSignal<SessionMessage[]>([])
  const [olderCursor, setOlderCursor] = createSignal<string | null>(null)
  const [loading, setLoading] = createSignal(true)
  const [loadingOlder, setLoadingOlder] = createSignal(false)
  const [loadError, setLoadError] = createSignal<string | null>(null)
  const [running, setRunning] = createSignal(false)
  const [status, setStatus] = createSignal<SessionStatus>({ type: "idle" })
  const [permissions, setPermissions] = createSignal<PermissionRequest[]>([])
  const [forms, setForms] = createSignal<FormInfo[]>([])
  const [agents, setAgents] = createSignal<AgentInfo[]>([])
  const [models, setModels] = createSignal<ModelInfo[]>([])
  const [catalogLoading, setCatalogLoading] = createSignal(false)
  const [catalogError, setCatalogError] = createSignal<string | null>(null)
  const [catalogLoaded, setCatalogLoaded] = createSignal(false)
  const [picker, setPicker] = createSignal<"model" | "variant" | "agent" | null>(null)
  const [pendingModel, setPendingModel] = createSignal<ModelInfo | null>(null)
  const [draft, setDraft] = createSignal("")
  const [sending, setSending] = createSignal(false)
  const [actionError, setActionError] = createSignal<string | null>(null)
  const [busyPermission, setBusyPermission] = createSignal<string | null>(null)
  const [busyForm, setBusyForm] = createSignal<string | null>(null)
  const [showJump, setShowJump] = createSignal(false)
  const [scrollHidden, setScrollHidden] = createSignal(false)

  const streams: StreamIndex = new Map()
  let textareaEl: HTMLTextAreaElement | undefined
  let pendingEvents: ServerEvent[] = []
  let flushTimer: number | undefined
  let reloadTimer: number | undefined
  let resyncTimer: number | undefined
  let loadController: AbortController | undefined
  let programmaticScrollTimer: number | undefined
  let nearBottom = true
  let lastScrollY = 0
  let programmaticScroll = false
  let disposed = false

  const currentModelInfo = () => {
    const model = session()?.model
    if (!model) return undefined
    return models().find((item) => item.providerID === model.providerID && item.id === model.id)
  }

  function handleError(error: unknown): string {
    if (error instanceof AuthError) {
      props.onAuthError(error)
      return ""
    }
    return errorMessage(error)
  }

  function isAuthFailure(error: unknown): error is AuthError {
    return error instanceof AuthError
  }

  const composerHidden = () => scrollHidden() && permissions().length === 0 && forms().length === 0

  function scrollToBottom(smooth = false) {
    // The document is the only scroll container so iOS Safari can hide browser
    // chrome while scrolling and restore scroll-to-top from the status bar.
    const documentElement = document.scrollingElement ?? document.documentElement
    const top = documentElement.scrollHeight
    if (smooth && "scrollBehavior" in document.documentElement.style) {
      window.scrollTo({ top, behavior: "smooth" })
    } else {
      window.scrollTo(0, top)
    }
    setScrollHidden(false)
    nearBottom = true
    setShowJump(false)
    if (programmaticScrollTimer !== undefined) {
      window.clearTimeout(programmaticScrollTimer)
      programmaticScrollTimer = undefined
    }
    programmaticScroll = smooth
    if (smooth) {
      programmaticScrollTimer = window.setTimeout(() => {
        programmaticScroll = false
        programmaticScrollTimer = undefined
      }, 1000)
    }
  }

  function handleScroll() {
    const documentElement = document.scrollingElement ?? document.documentElement
    const scrollY = window.scrollY
    const distance = documentElement.scrollHeight - scrollY - window.innerHeight
    nearBottom = distance < 160
    setShowJump(!nearBottom)
    if (nearBottom) {
      programmaticScroll = false
      if (programmaticScrollTimer !== undefined) {
        window.clearTimeout(programmaticScrollTimer)
        programmaticScrollTimer = undefined
      }
      setScrollHidden(false)
      lastScrollY = scrollY
      return
    }
    if (programmaticScroll) {
      setScrollHidden(false)
      lastScrollY = scrollY
      return
    }
    const delta = scrollY - lastScrollY
    if (Math.abs(delta) < 8) return
    if (delta > 0) {
      const active = document.activeElement
      const editing =
        active instanceof HTMLElement &&
        active.closest(".composer-inner") !== null &&
        active.matches("input, textarea, select")
      if (!editing) setScrollHidden(true)
    } else {
      setScrollHidden(false)
    }
    lastScrollY = scrollY
  }

  function maybeAutoScroll() {
    if (nearBottom) scrollToBottom(false)
    else setShowJump(true)
  }

  function mergeRecent(fetchedDesc: SessionMessage[], existing: SessionMessage[]): SessionMessage[] {
    const fetched = [...fetchedDesc].reverse()
    const fetchedIds = new Set(fetched.map((message) => message.id))
    const oldestFetched = fetched[0]?.time.created ?? Number.POSITIVE_INFINITY
    const older = existing.filter((message) => !fetchedIds.has(message.id) && message.time.created < oldestFetched)
    const olderIds = new Set(older.map((message) => message.id))
    const recentLocalUsers = existing.filter(
      (message) =>
        message.type === "user" &&
        !fetchedIds.has(message.id) &&
        !olderIds.has(message.id) &&
        Date.now() - message.time.created < 30_000,
    )
    return [...older, ...fetched, ...recentLocalUsers].sort((left, right) => left.time.created - right.time.created)
  }

  async function loadAll(initial: boolean) {
    loadController?.abort()
    const controller = new AbortController()
    loadController = controller
    if (initial) setLoading(true)
    setLoadError(null)
    try {
      const [info, page, active, permissionList, formList] = await Promise.all([
        props.api.getSession(props.sessionID, controller.signal),
        props.api.listMessages(
          props.sessionID,
          { limit: MESSAGE_PAGE_SIZE, order: "desc" },
          controller.signal,
        ),
        props.api.activeSessions(controller.signal),
        props.api.listPermissions(props.sessionID, controller.signal),
        props.api.listForms(props.sessionID, controller.signal),
      ])
      if (disposed || controller.signal.aborted) return
      setSession(info)
      if (!catalogLoaded() && !catalogLoading()) void loadCatalogs()
      setMessages([...page.data].reverse())
      setOlderCursor(page.cursor.next ?? null)
      setRunning(Boolean(active[props.sessionID]))
      setStatus(active[props.sessionID] ? { type: "busy" } : { type: "idle" })
      setPermissions(permissionList)
      setForms(formList)
      requestAnimationFrame(() => scrollToBottom(false))
    } catch (error) {
      if (disposed || controller.signal.aborted) return
      if (isAuthFailure(error)) {
        props.onAuthError(error)
        return
      }
      setLoadError(handleError(error))
    } finally {
      if (!disposed && loadController === controller) setLoading(false)
    }
  }

  async function reloadRecent() {
    flushPendingEvents()
    try {
      const [page, active, permissionList, formList] = await Promise.all([
        props.api.listMessages(props.sessionID, { limit: MESSAGE_PAGE_SIZE, order: "desc" }),
        props.api.activeSessions(),
        props.api.listPermissions(props.sessionID),
        props.api.listForms(props.sessionID),
      ])
      if (disposed) return
      setMessages((current) => mergeRecent(page.data, current))
      setRunning(Boolean(active[props.sessionID]))
      setStatus(active[props.sessionID] ? { type: "busy" } : { type: "idle" })
      setPermissions(permissionList)
      setForms(formList)
      requestAnimationFrame(() => maybeAutoScroll())
    } catch (error) {
      if (disposed) return
      if (isAuthFailure(error)) {
        props.onAuthError(error)
        return
      }
      setActionError(handleError(error))
    }
  }

  function scheduleReload(delay = 120) {
    if (reloadTimer !== undefined) window.clearTimeout(reloadTimer)
    reloadTimer = window.setTimeout(() => {
      reloadTimer = undefined
      void reloadRecent()
    }, delay)
  }

  function scheduleResync() {
    if (resyncTimer !== undefined) window.clearTimeout(resyncTimer)
    resyncTimer = window.setTimeout(() => {
      resyncTimer = undefined
      void reloadRecent()
      if (!catalogLoaded() && !catalogLoading()) void loadCatalogs()
    }, 200)
  }

  function flushPendingEvents() {
    if (flushTimer !== undefined) {
      window.clearTimeout(flushTimer)
      flushTimer = undefined
    }
    if (pendingEvents.length === 0) return
    const batch = pendingEvents
    pendingEvents = []
    let next = messages()
    for (const event of batch) next = applyMessageEvent(next, event, streams)
    if (next !== messages()) {
      setMessages(next)
      requestAnimationFrame(() => maybeAutoScroll())
    }
  }

  function enqueueMessageEvent(event: ServerEvent) {
    pendingEvents.push(event)
    if (flushTimer !== undefined) return
    flushTimer = window.setTimeout(() => {
      flushTimer = undefined
      flushPendingEvents()
    }, 50)
  }

  function handleServerEvent(event: ServerEvent) {
    if (event.type === "server.connected") {
      scheduleResync()
      return
    }
    if (eventSessionID(event) !== props.sessionID) return

    if (event.type === "permission.asked") {
      const request = event.data as PermissionRequest
      setPermissions((current) =>
        current.some((item) => item.id === request.id) ? current : [...current, request],
      )
      return
    }
    if (event.type === "permission.replied") {
      const requestID = event.data?.requestID as string | undefined
      if (requestID) setPermissions((current) => current.filter((item) => item.id !== requestID))
      return
    }
    if (event.type === "form.created") {
      const form = event.data?.form as FormInfo | undefined
      if (form) setForms((current) => (current.some((item) => item.id === form.id) ? current : [...current, form]))
      return
    }
    if (event.type === "form.replied" || event.type === "form.cancelled") {
      const id = event.data?.id as string | undefined
      if (id) setForms((current) => current.filter((item) => item.id !== id))
      return
    }
    if (event.type === "session.renamed") {
      const title = event.data?.title as string | undefined
      if (title !== undefined) setSession((current) => (current ? { ...current, title } : current))
      return
    }
    if (event.type === "session.model.selected") {
      const model = event.data?.model
      if (model) setSession((current) => (current ? { ...current, model } : current))
      enqueueMessageEvent(event)
      return
    }
    if (event.type === "session.agent.selected") {
      const agent = event.data?.agent as string | undefined
      if (agent) setSession((current) => (current ? { ...current, agent } : current))
      enqueueMessageEvent(event)
      return
    }
    if (event.type === "session.execution.started") {
      setRunning(true)
      setStatus({ type: "busy" })
      return
    }
    if (event.type === "session.status") {
      const nextStatus = event.data?.status as SessionStatus | undefined
      if (nextStatus) {
        setStatus(nextStatus)
        setRunning(nextStatus.type !== "idle")
      }
      return
    }
    if (event.type === "session.idle") {
      setRunning(false)
      setStatus({ type: "idle" })
      scheduleReload()
      return
    }
    if (
      event.type === "session.execution.succeeded" ||
      event.type === "session.execution.failed" ||
      event.type === "session.execution.interrupted"
    ) {
      setRunning(false)
      setStatus({ type: "idle" })
      if (event.type === "session.execution.failed") {
        const message = event.data?.error?.message
        if (message) setActionError(message)
      }
      scheduleReload(100)
      return
    }
    if (MESSAGE_EVENT_TYPES.has(event.type)) enqueueMessageEvent(event)
  }

  onMount(() => {
    window.scrollTo(0, 0)
    lastScrollY = window.scrollY
    window.addEventListener("scroll", handleScroll, { passive: true })
    void loadAll(true)
  })

  onCleanup(() => {
    disposed = true
    window.removeEventListener("scroll", handleScroll)
    loadController?.abort()
    if (flushTimer !== undefined) window.clearTimeout(flushTimer)
    if (reloadTimer !== undefined) window.clearTimeout(reloadTimer)
    if (resyncTimer !== undefined) window.clearTimeout(resyncTimer)
    if (programmaticScrollTimer !== undefined) window.clearTimeout(programmaticScrollTimer)
  })

  onCleanup(onServerEvent(handleServerEvent))

  async function loadOlder() {
    const cursor = olderCursor()
    if (!cursor || loadingOlder()) return
    setLoadingOlder(true)
    try {
      const page = await props.api.listMessages(props.sessionID, { limit: MESSAGE_PAGE_SIZE, cursor })
      if (disposed) return
      const older = [...page.data].reverse()
      const current = messages()
      const ids = new Set(current.map((message) => message.id))
      const unique = older.filter((message) => !ids.has(message.id))
      const documentElement = document.scrollingElement ?? document.documentElement
      const previousHeight = documentElement.scrollHeight
      const previousTop = window.scrollY
      setMessages([...unique, ...current])
      setOlderCursor(page.cursor.next ?? null)
      requestAnimationFrame(() => {
        window.scrollTo(0, documentElement.scrollHeight - previousHeight + previousTop)
      })
    } catch (error) {
      if (isAuthFailure(error)) props.onAuthError(error)
      else setActionError(handleError(error))
    } finally {
      if (!disposed) setLoadingOlder(false)
    }
  }

  async function loadCatalogs() {
    setCatalogLoading(true)
    setCatalogError(null)
    const directory = session()?.location.directory
    const results = await Promise.allSettled([
      props.api.listAgents(directory),
      props.api.listModels(directory),
    ])
    if (disposed) return
    const agentResult = results[0]
    const modelResult = results[1]
    if (agentResult.status === "fulfilled") setAgents(agentResult.value)
    if (modelResult.status === "fulfilled") setModels(modelResult.value)
    const failures = results.flatMap((result) => (result.status === "rejected" ? [result.reason] : []))
    const auth = failures.find(isAuthFailure)
    if (auth) {
      props.onAuthError(auth)
    } else if (failures.length > 0) {
      setCatalogError(errorMessage(failures[0]))
    }
    if (agentResult.status === "fulfilled" && modelResult.status === "fulfilled") setCatalogLoaded(true)
    setCatalogLoading(false)
  }

  function openPicker(kind: "model" | "agent") {
    setCatalogError(null)
    setPendingModel(null)
    setPicker(kind)
    if (!catalogLoaded() && !catalogLoading()) void loadCatalogs()
  }

  function closePicker() {
    setPicker(null)
    setPendingModel(null)
    setCatalogError(null)
  }

  function modelPickerItems(): PickerItem[] {
    return models()
      .filter((model) => model.enabled !== false)
      .map((model) => {
        const selected =
          session()?.model?.providerID === model.providerID && session()?.model?.id === model.id
        const variants = modelVariants(model).map((variant) => variant.id)
        const base = `${model.providerID}/${model.id}`
        return {
          id: base,
          title: model.name || model.id,
          subtitle: variants.length > 0 ? `${base} · ${variants.join(" / ")}` : base,
          selected,
        }
      })
  }

  function variantPickerItems(model: ModelInfo | null | undefined): PickerItem[] {
    if (!model) return []
    const current = session()?.model
    const sameModel = current?.providerID === model.providerID && current?.id === model.id
    const activeVariant = sameModel ? current?.variant : undefined
    const variants = modelVariants(model)
    const activeAvailable = variants.some((variant) => variant.id === activeVariant)
    return [
      {
        id: VARIANT_DEFAULT,
        title: "Default",
        subtitle: "Use the model default",
        selected: !activeVariant || activeVariant === "default" || !activeAvailable,
      },
      ...variants.map((variant) => ({
        id: variant.id,
        title: variant.name || variant.id,
        subtitle: variant.name && variant.name !== variant.id ? variant.id : undefined,
        selected: activeVariant === variant.id,
      })),
    ]
  }

  function agentPickerItems(): PickerItem[] {
    return agents()
      .filter((agent) => !agent.hidden && agent.mode !== "subagent")
      .map((agent) => ({
        id: agent.id,
        title: agent.name || agent.id,
        subtitle: agent.description || agent.mode || agent.id,
        selected: session()?.agent === agent.id,
      }))
  }

  async function applyModelSelection(model: ModelInfo, variant?: string) {
    try {
      await props.api.switchModel(props.sessionID, {
        providerID: model.providerID,
        id: model.id,
        ...(variant ? { variant } : {}),
      })
      setSession((current) =>
        current
          ? {
              ...current,
              model: {
                providerID: model.providerID,
                id: model.id,
                ...(variant ? { variant } : {}),
              },
            }
          : current,
      )
      setPendingModel(null)
      setPicker(null)
    } catch (error) {
      if (isAuthFailure(error)) props.onAuthError(error)
      else setCatalogError(errorMessage(error))
    }
  }

  async function selectPickerItem(id: string) {
    const kind = picker()
    if (!kind) return
    if (kind === "model") {
      const model = models().find((item) => `${item.providerID}/${item.id}` === id)
      if (!model) return
      if (modelVariants(model).length > 0) {
        setCatalogError(null)
        setPendingModel(model)
        setPicker("variant")
        return
      }
      await applyModelSelection(model)
      return
    }
    if (kind === "variant") {
      const model = pendingModel()
      if (!model) return
      await applyModelSelection(model, id === VARIANT_DEFAULT ? undefined : id)
      return
    }
    try {
      await props.api.switchAgent(props.sessionID, id)
      setSession((current) => (current ? { ...current, agent: id } : current))
      setPicker(null)
    } catch (error) {
      if (isAuthFailure(error)) props.onAuthError(error)
      else setCatalogError(errorMessage(error))
    }
  }

  function resizeTextarea() {
    if (!textareaEl) return
    textareaEl.style.height = "auto"
    textareaEl.style.height = `${Math.min(160, Math.max(44, textareaEl.scrollHeight))}px`
  }

  async function send() {
    const text = draft().trim()
    if (!text || sending()) return
    setSending(true)
    setActionError(null)
    try {
      const result = await props.api.prompt(props.sessionID, text)
      const optimistic: UserMessage = {
        id: result.id || messageIDFromEvent({ type: "prompt" }),
        type: "user",
        text: result.payload?.text ?? text,
        time: result.time ?? { created: Date.now() },
      }
      setMessages((current) => appendUserMessage(current, optimistic))
      setDraft("")
      setRunning(true)
      setStatus({ type: "busy" })
      queueMicrotask(resizeTextarea)
      requestAnimationFrame(() => scrollToBottom(true))
    } catch (error) {
      if (isAuthFailure(error)) props.onAuthError(error)
      else setActionError(errorMessage(error))
    } finally {
      if (!disposed) setSending(false)
    }
  }

  async function stop() {
    if (sending()) return
    setSending(true)
    setActionError(null)
    try {
      await props.api.interrupt(props.sessionID)
      setRunning(false)
      setStatus({ type: "idle" })
    } catch (error) {
      if (isAuthFailure(error)) props.onAuthError(error)
      else setActionError(errorMessage(error))
    } finally {
      if (!disposed) setSending(false)
    }
  }

  async function replyPermission(request: PermissionRequest, decision: PermissionDecision) {
    setBusyPermission(request.id)
    setActionError(null)
    try {
      await props.api.replyPermission(props.sessionID, request.id, decision)
      setPermissions((current) => current.filter((item) => item.id !== request.id))
    } catch (error) {
      if (isAuthFailure(error)) props.onAuthError(error)
      else setActionError(errorMessage(error))
    } finally {
      if (!disposed) setBusyPermission(null)
    }
  }

  async function replyForm(form: FormInfo, answer: FormAnswer) {
    setBusyForm(form.id)
    setActionError(null)
    try {
      await props.api.replyForm(props.sessionID, form.id, answer)
      setForms((current) => current.filter((item) => item.id !== form.id))
    } catch (error) {
      if (isAuthFailure(error)) props.onAuthError(error)
      else setActionError(errorMessage(error))
    } finally {
      if (!disposed) setBusyForm(null)
    }
  }

  async function cancelForm(form: FormInfo) {
    setBusyForm(form.id)
    setActionError(null)
    try {
      await props.api.cancelForm(props.sessionID, form.id)
      setForms((current) => current.filter((item) => item.id !== form.id))
    } catch (error) {
      if (isAuthFailure(error)) props.onAuthError(error)
      else setActionError(errorMessage(error))
    } finally {
      if (!disposed) setBusyForm(null)
    }
  }

  const currentTitle = () => session()?.title || (loading() ? "Loading…" : "Untitled session")
  const currentDirectory = () => session()?.location.directory ?? ""
  const isRetrying = () => status().type === "retry"
  const retryMessage = () => {
    const current = status()
    return current.type === "retry" ? current.message : ""
  }

  return (
    <div class="session-screen">
      <main class="scroll-area chat-scroll">
        <header class="session-header">
          <div class="session-header-top">
            <button class="icon-button" type="button" aria-label="Back to sessions" onClick={props.onBack}>
              <ChevronLeftIcon />
            </button>
            <div class="session-title-wrap">
              <h1>{currentTitle()}</h1>
              <div class="session-subtitle">{currentDirectory()}</div>
            </div>
            <span
              class={`status-chip ${
                props.connection !== "connected"
                  ? "status-offline"
                  : isRetrying()
                    ? "status-warning"
                    : running()
                      ? "status-running"
                      : "status-idle"
              }`}
            >
              {props.connection !== "connected"
                ? "Offline"
                : isRetrying()
                  ? "Retrying"
                  : running()
                    ? "Running"
                    : "Idle"}
            </span>
          </div>
          <Show when={props.connection !== "connected"}>
            <div class="connection-banner">Reconnecting to the OpenCode server…</div>
          </Show>
          <Show when={isRetrying()}>
            <div class="inline-notice notice-warning">
              <span>{retryMessage()}</span>
            </div>
          </Show>
        </header>

        <Show when={loadError()}>
          <div class="inline-error" role="alert">
            <span>{loadError()}</span>
            <button class="text-button" type="button" onClick={() => void loadAll(true)}>
              Retry
            </button>
          </div>
        </Show>

        <Show
          when={!loading()}
          fallback={
            <div class="empty-state">
              <span class="spinner" />
              <span>Loading conversation…</span>
            </div>
          }
        >
          <Show when={olderCursor()}>
            <button class="load-older" type="button" disabled={loadingOlder()} onClick={() => void loadOlder()}>
              {loadingOlder() ? "Loading…" : "Load earlier messages"}
            </button>
          </Show>
          <Show
            when={messages().length > 0}
            fallback={
              <div class="empty-state">
                <p>Start the conversation from the input below.</p>
              </div>
            }
          >
            <TranscriptView messages={messages()} />
          </Show>
        </Show>
        <div class="scroll-tail" />
      </main>

      <footer class={`composer-dock${composerHidden() ? " composer-hidden" : ""}`}>
        <Show when={showJump()}>
          <button class="jump-button" type="button" onClick={() => scrollToBottom(true)}>
            <ArrowDownIcon size={16} />
            Latest
          </button>
        </Show>
        <div class="composer-inner">
          <PendingPanel
            permissions={permissions()}
            forms={forms()}
            busyPermission={busyPermission()}
            busyForm={busyForm()}
            onPermission={(request, decision) => void replyPermission(request, decision)}
            onFormReply={(form, answer) => void replyForm(form, answer)}
            onFormCancel={(form) => void cancelForm(form)}
          />
          <Show when={actionError()}>
            <div class="inline-error composer-error" role="alert">
              <span>{actionError()}</span>
              <button class="text-button" type="button" onClick={() => setActionError(null)}>
                Dismiss
              </button>
            </div>
          </Show>
          <div class="composer-toolbar">
            <button
              class="toolbar-button toolbar-home-button"
              type="button"
              aria-label="Main"
              onClick={props.onBack}
            >
              <HomeIcon size={18} />
            </button>
            <button class="toolbar-button" type="button" onClick={() => openPicker("model")}>
              <span class="toolbar-label">Model</span>
              <span class="toolbar-value">
                {modelLabel(session()?.model, modelVariants(currentModelInfo()).length > 0)}
              </span>
            </button>
            <button class="toolbar-button" type="button" onClick={() => openPicker("agent")}>
              <span class="toolbar-label">Agent</span>
              <span class="toolbar-value">{session()?.agent || "Default"}</span>
            </button>
            <span class="composer-status">
              <span class={`connection-dot connection-${props.connection}`} />
              {props.connection === "connected" ? (running() ? "Running" : "Ready") : "Offline"}
            </span>
          </div>
          <div class="composer-box">
            <textarea
              ref={(element) => (textareaEl = element)}
              class="composer-input"
              rows={1}
              value={draft()}
              placeholder="Message OpenCode…"
              enterkeyhint="enter"
              onInput={(event) => {
                setDraft(event.currentTarget.value)
                resizeTextarea()
              }}
              onKeyDown={(event) => {
                if ((event.metaKey || event.ctrlKey) && event.key === "Enter") {
                  event.preventDefault()
                  void send()
                }
              }}
            />
            <div class="composer-buttons">
              <Show when={running()}>
                <button
                  class="stop-button"
                  type="button"
                  aria-label="Stop session"
                  disabled={sending()}
                  onClick={() => void stop()}
                >
                  <StopIcon size={18} />
                </button>
              </Show>
              <button
                class="send-button"
                type="button"
                aria-label={running() ? "Queue message" : "Send message"}
                disabled={!draft().trim() || sending()}
                onClick={() => void send()}
              >
                <SendIcon size={18} />
              </button>
            </div>
          </div>
        </div>
      </footer>

      <Show when={picker()} keyed>
        {(kind) => (
          <PickerSheet
            title={kind === "model" ? "Choose model" : kind === "variant" ? "Choose effort" : "Choose agent"}
            loading={kind === "variant" ? false : catalogLoading()}
            error={catalogError()}
            items={
              kind === "model"
                ? modelPickerItems()
                : kind === "variant"
                  ? variantPickerItems(pendingModel())
                  : agentPickerItems()
            }
            onSelect={(id) => void selectPickerItem(id)}
            onClose={closePicker}
          />
        )}
      </Show>
    </div>
  )
}

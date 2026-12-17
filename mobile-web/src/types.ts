export type JsonValue = null | boolean | number | string | JsonValue[] | { [key: string]: JsonValue }

export type ModelRef = {
  providerID: string
  id: string
  variant?: string
}

export type TokenUsageInfo = {
  input: number
  output: number
  reasoning: number
  cache: { read: number; write: number }
}

export type SessionError = {
  type: string
  message: string
  status?: number
  response?: { body: string }
  retryAfterMs?: number
}

export type SessionInfo = {
  id: string
  parentID?: string
  projectID: string
  agent?: string
  model?: ModelRef
  title?: string
  location: { directory: string }
  time: {
    created: number
    updated: number
    busy?: number
    idle?: number
    viewed?: number
    archived?: number
  }
  cost?: number
  tokens?: TokenUsageInfo
  metadata?: Record<string, JsonValue>
}

export type LocationInfo = {
  directory: string
  project: {
    id: string
    directory: string
    canonical: string
  }
}

export type ServerInfo = {
  version: string
  pid: number
  hostname?: string
  urls: string[]
  paths?: { tmp: string }
  capabilities?: { persistentPty?: boolean }
}

export type SessionActiveMap = Record<string, { type: "running" }>

export type SessionStatus =
  | { type: "idle" }
  | {
      type: "retry"
      attempt: number
      message: string
      next: number
      action?: {
        reason: string
        provider: string
        title: string
        message: string
        label: string
        link?: string
      }
    }
  | { type: "busy" }

export type ToolTextContent = {
  type: "text"
  text: string
}

export type ToolFileContent = {
  type: "file"
  uri: string
  mime: string
  name?: string | null
}

export type ToolContent = ToolTextContent | ToolFileContent

export type AssistantTextPart = {
  type: "text"
  text: string
}

export type AssistantReasoningPart = {
  type: "reasoning"
  text: string
  time?: { created?: number; completed?: number }
}

export type AssistantToolState =
  | { status: "streaming"; input: string }
  | {
      status: "running"
      input: Record<string, JsonValue>
      metadata: Record<string, JsonValue>
      data?: JsonValue
    }
  | {
      status: "completed"
      input: Record<string, JsonValue>
      content: ToolContent[]
      metadata?: Record<string, JsonValue>
    }
  | {
      status: "error"
      input: Record<string, JsonValue>
      error: SessionError
      content?: ToolContent[]
      metadata?: Record<string, JsonValue>
    }

export type AssistantToolPart = {
  type: "tool"
  id: string
  name: string
  executed?: boolean
  state: AssistantToolState
  time: { created: number; ran?: number; completed?: number }
}

export type AssistantPart = AssistantTextPart | AssistantReasoningPart | AssistantToolPart

export type AssistantMessage = {
  id: string
  type: "assistant"
  time: { created: number; firstToken?: number; streamed?: number; completed?: number }
  agent: string
  model: ModelRef
  content: AssistantPart[]
  finish?: string
  rawFinish?: string
  error?: SessionError
  retry?: { attempt: number; at: number; error: SessionError }
  cost?: number
  tokens?: TokenUsageInfo
  metadata?: Record<string, JsonValue>
}

export type UserMessage = {
  id: string
  type: "user"
  time: { created: number }
  text: string
  metadata?: Record<string, JsonValue>
}

export type SystemMessage = {
  id: string
  type: "system" | "synthetic"
  time: { created: number }
  text: string
  description?: string
  metadata?: Record<string, JsonValue>
}

export type SkillMessage = {
  id: string
  type: "skill"
  time: { created: number }
  skill?: string
  name: string
  text: string
}

export type ShellMessage = {
  id: string
  type: "shell"
  time: { created: number; completed?: number }
  shellID?: string
  command: string
  status: "running" | "exited" | "timeout" | "killed"
  exit?: number | string
  output?: { output: string; cursor: number; size: number; truncated: boolean }
  metadata?: Record<string, JsonValue>
}

export type CompactionMessage = {
  id: string
  type: "compaction"
  time: { created: number }
  status: "running" | "completed" | "failed"
  reason?: "auto" | "manual"
  summary?: string
  error?: SessionError
  cost?: number
  tokens?: TokenUsageInfo
}

export type IdleMessage = {
  id: string
  type: "idle"
  time: { created: number }
  outcome: "succeeded" | "failed" | "interrupted"
  error?: SessionError
}

export type ModelSwitchedMessage = {
  id: string
  type: "model-switched"
  time: { created: number }
  model: ModelRef
  previous?: ModelRef
}

export type AgentSwitchedMessage = {
  id: string
  type: "agent-switched"
  time: { created: number }
  agent: string
  previous?: string
}

export type LocationSwitchedMessage = {
  id: string
  type: "location-switched"
  time: { created: number }
  location: { directory: string }
  projectID?: string
  subpath?: string
}

export type SessionMessage =
  | UserMessage
  | AssistantMessage
  | SystemMessage
  | SkillMessage
  | ShellMessage
  | CompactionMessage
  | IdleMessage
  | ModelSwitchedMessage
  | AgentSwitchedMessage
  | LocationSwitchedMessage

export type MessageListResponse = {
  data: SessionMessage[]
  cursor: { previous?: string | null; next?: string | null }
}

export type SessionListResponse = {
  data: SessionInfo[]
  cursor: { previous?: string | null; next?: string | null }
}

export type PromptResult = {
  id: string
  sessionID: string
  time: { created: number }
  type: "user"
  payload: { text: string }
  delivery: "steer" | "queue"
}

export type PermissionRequest = {
  id: string
  sessionID: string
  action: string
  resources: string[]
  save?: string[]
  metadata?: Record<string, JsonValue>
  source?: { type: "tool"; messageID: string; id: string }
  message?: string
}

export type PermissionDecision = "once" | "always" | "reject"

export type FormOption = {
  value: string
  label: string
  description?: string
}

export type FormWhen = {
  key: string
  op: "eq" | "neq"
  value: string | number | boolean
}

export type FormFieldBase = {
  key: string
  title?: string
  description?: string
  required?: boolean
  hidden?: boolean
  when?: FormWhen[]
}

export type FormField =
  | (FormFieldBase & {
      type: "string"
      format?: string
      placeholder?: string
      default?: string
      options?: FormOption[]
      custom?: boolean
    })
  | (FormFieldBase & {
      type: "number" | "integer"
      minimum?: number
      maximum?: number
      default?: number
    })
  | (FormFieldBase & {
      type: "boolean"
      default?: boolean
    })
  | (FormFieldBase & {
      type: "multiselect"
      options: FormOption[]
      minItems?: number
      maxItems?: number
      custom?: boolean
      default?: string[]
    })
  | (FormFieldBase & {
      type: "external"
      url: string
    })

export type FormInfo = {
  id: string
  sessionID: string
  title: string
  metadata?: Record<string, JsonValue>
  fields: FormField[]
}

export type FormValue = string | number | boolean | string[]
export type FormAnswer = Record<string, FormValue>

export type AgentInfo = {
  id: string
  name: string
  description?: string
  mode?: "subagent" | "primary" | "all"
  hidden?: boolean
  color?: string
}

export type ModelInfo = {
  id: string
  modelID?: string
  providerID: string
  name: string
  enabled?: boolean
  status?: string
  variants?: Array<{ id: string; name?: string }>
}

export type ServerEvent = {
  id?: string
  type: string
  created?: number
  metadata?: Record<string, unknown>
  location?: { directory: string; workspaceID?: string }
  data?: any
}

export type EventDataMap = {
  "server.connected": { stream?: string }
  "session.created": {
    sessionID: string
    projectID: string
    location: { directory: string; workspaceID?: string }
    title?: string
    parentID?: string
    agent?: string
    model?: ModelRef
  }
  "session.deleted": { sessionID: string }
  "session.renamed": { sessionID: string; title: string }
  "session.archived": { sessionID: string }
  "session.unarchived": { sessionID: string }
  "session.moved": {
    sessionID: string
    location: { directory: string; workspaceID?: string }
    projectID: string
    subpath?: string
  }
  "session.model.selected": { sessionID: string; model: ModelRef; previous?: ModelRef }
  "session.agent.selected": { sessionID: string; agent: string; previous?: string }
  "session.execution.started": { sessionID: string }
  "session.execution.succeeded": { sessionID: string }
  "session.execution.failed": { sessionID: string; error: SessionError }
  "session.execution.interrupted": { sessionID: string; reason: string }
  "session.status": { sessionID: string; status: SessionStatus }
  "session.idle": { sessionID: string }
  "session.step.started": {
    sessionID: string
    assistantMessageID: string
    agent: string
    model: ModelRef
    credentialID?: string
    snapshot?: string
    started: number
  }
  "session.step.ended": {
    sessionID: string
    assistantMessageID: string
    finish?: string
    rawFinish?: string
    cost?: number
    tokens?: TokenUsageInfo
  }
  "session.step.failed": {
    sessionID: string
    assistantMessageID: string
    error: SessionError
    finish?: string
    cost?: number
    tokens?: TokenUsageInfo
  }
  "session.text.started": { sessionID: string; assistantMessageID: string; ordinal: number }
  "session.text.delta": { sessionID: string; assistantMessageID: string; ordinal: number; delta: string }
  "session.text.ended": { sessionID: string; assistantMessageID: string; ordinal: number; text: string }
  "session.reasoning.started": { sessionID: string; assistantMessageID: string; ordinal: number }
  "session.reasoning.delta": { sessionID: string; assistantMessageID: string; ordinal: number; delta: string }
  "session.reasoning.ended": { sessionID: string; assistantMessageID: string; ordinal: number; text: string }
  "session.tool.input.started": {
    sessionID: string
    assistantMessageID: string
    id: string
    name: string
  }
  "session.tool.input.delta": { sessionID: string; assistantMessageID: string; id: string; delta: string }
  "session.tool.input.ended": { sessionID: string; assistantMessageID: string; id: string; text: string }
  "session.tool.called": {
    sessionID: string
    assistantMessageID: string
    id: string
    input: Record<string, JsonValue>
    executed: boolean
  }
  "session.tool.progress": {
    sessionID: string
    assistantMessageID: string
    id: string
    metadata: Record<string, JsonValue>
  }
  "session.tool.durable": {
    sessionID: string
    assistantMessageID: string
    id: string
    data: JsonValue
  }
  "session.tool.success": {
    sessionID: string
    assistantMessageID: string
    id: string
    content: ToolContent[]
    metadata?: Record<string, JsonValue>
    executed: boolean
  }
  "session.tool.failed": {
    sessionID: string
    assistantMessageID: string
    id: string
    error: SessionError
    content?: ToolContent[]
    metadata?: Record<string, JsonValue>
    executed: boolean
  }
  "session.message.content.updated": {
    sessionID: string
    messageID: string
    content: AssistantPart[]
  }
  "session.shell.started": {
    sessionID: string
    shell: {
      id: string
      command: string
      status: "running" | "exited" | "timeout" | "killed"
      exit?: number | string
      metadata?: Record<string, JsonValue>
    }
  }
  "session.shell.ended": {
    sessionID: string
    shell: {
      id: string
      command: string
      status: "running" | "exited" | "timeout" | "killed"
      exit?: number | string
    }
    output: { output: string; cursor: number; size: number; truncated: boolean }
  }
  "session.synthetic": { sessionID: string; text: string; description?: string }
  "session.skill.activated": { sessionID: string; id: string; name: string; text: string }
  "session.compaction.started": { sessionID: string; reason: "auto" | "manual"; inputID?: string }
  "session.compaction.delta": { sessionID: string; text: string }
  "session.compaction.ended": {
    sessionID: string
    reason: "auto" | "manual"
    text: string
    cost?: number
    tokens?: TokenUsageInfo
  }
  "session.compaction.failed": {
    sessionID: string
    reason: "auto" | "manual"
    error: SessionError
    inputID?: string
    cost?: number
    tokens?: TokenUsageInfo
  }
  "session.retry.scheduled": {
    sessionID: string
    assistantMessageID: string
    attempt: number
    at: number
    error: SessionError
  }
  "permission.asked": PermissionRequest
  "permission.replied": { sessionID: string; requestID: string; reply: PermissionDecision }
  "form.created": { form: FormInfo }
  "form.replied": { id: string; sessionID: string; answer: FormAnswer }
  "form.cancelled": { id: string; sessionID: string; message?: string }
}

export function eventData<T extends keyof EventDataMap>(
  event: ServerEvent,
  type: T,
): EventDataMap[T] | undefined {
  return event.type === type ? (event.data as EventDataMap[T]) : undefined
}

export function eventSessionID(event: ServerEvent): string | undefined {
  if (!event.data || typeof event.data !== "object") return undefined
  if (typeof event.data.sessionID === "string") return event.data.sessionID
  if (event.type === "form.created" && typeof event.data.form?.sessionID === "string") {
    return event.data.form.sessionID
  }
  return undefined
}

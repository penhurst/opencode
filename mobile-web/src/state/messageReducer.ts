import {
  eventData,
  type AssistantMessage,
  type AssistantPart,
  type AssistantToolPart,
  type CompactionMessage,
  type ModelSwitchedMessage,
  type ServerEvent,
  type SessionMessage,
  type SessionError,
  type ShellMessage,
  type SystemMessage,
  type UserMessage,
} from "../types"

export type StreamIndex = Map<string, number>

function randomID(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID()
  }
  if (typeof crypto !== "undefined" && typeof crypto.getRandomValues === "function") {
    const bytes = new Uint8Array(16)
    crypto.getRandomValues(bytes)
    return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("")
  }
  return `${Date.now().toString(36)}${Math.random().toString(36).slice(2)}`
}

export function messageIDFromEvent(event: ServerEvent): string {
  if (event.id) return event.id.replace(/^evt_/, "msg_")
  return `msg_${randomID()}`
}

function findAssistantIndex(messages: SessionMessage[], messageID: string): number {
  return messages.findIndex((message) => message.type === "assistant" && message.id === messageID)
}

function updateAssistant(
  messages: SessionMessage[],
  messageID: string,
  update: (assistant: AssistantMessage) => void,
): SessionMessage[] | undefined {
  const index = findAssistantIndex(messages, messageID)
  if (index < 0) return undefined
  const current = messages[index] as AssistantMessage
  const assistant: AssistantMessage = {
    ...current,
    time: { ...current.time },
    content: current.content.slice(),
  }
  update(assistant)
  const next = messages.slice()
  next[index] = assistant
  return next
}

function findPartIndex(assistant: AssistantMessage, predicate: (part: AssistantPart) => boolean): number {
  for (let index = assistant.content.length - 1; index >= 0; index -= 1) {
    if (predicate(assistant.content[index])) return index
  }
  return -1
}

function findToolIndex(assistant: AssistantMessage, callID: string): number {
  return assistant.content.findIndex((part) => part.type === "tool" && part.id === callID)
}

function streamKey(kind: "text" | "reasoning", messageID: string, ordinal: number): string {
  return `${messageID}:${kind}:${ordinal}`
}

function ensureTrailingText(assistant: AssistantMessage, streams: StreamIndex, key: string): number {
  const index = streams.get(key)
  if (index !== undefined && assistant.content[index]?.type === "text") return index
  const next = assistant.content.push({ type: "text", text: "" }) - 1
  streams.set(key, next)
  return next
}

function ensureTrailingReasoning(assistant: AssistantMessage, streams: StreamIndex, key: string): number {
  const index = streams.get(key)
  if (index !== undefined && assistant.content[index]?.type === "reasoning") return index
  const next = assistant.content.push({ type: "reasoning", text: "" }) - 1
  streams.set(key, next)
  return next
}

function appendMessage(messages: SessionMessage[], message: SessionMessage): SessionMessage[] {
  if (messages.some((item) => item.id === message.id)) return messages
  return [...messages, message]
}

function appendAssistant(
  messages: SessionMessage[],
  assistantMessageID: string,
  event: ServerEvent,
  fields?: { agent?: string; model?: AssistantMessage["model"]; started?: number },
): SessionMessage[] {
  const index = findAssistantIndex(messages, assistantMessageID)
  if (index >= 0) {
    const current = messages[index] as AssistantMessage
    const next = messages.slice()
    const assistant: AssistantMessage = {
      ...current,
      agent: fields?.agent ?? current.agent,
      model: fields?.model ?? current.model,
      time: {
        ...current.time,
        created: fields?.started ?? current.time.created,
        completed: undefined,
        streamed: undefined,
        firstToken: undefined,
      },
      error: undefined,
      retry: undefined,
      finish: undefined,
    }
    next[index] = assistant
    return next
  }
  const assistant: AssistantMessage = {
    id: assistantMessageID,
    type: "assistant",
    time: { created: fields?.started ?? event.created ?? Date.now() },
    agent: fields?.agent ?? "",
    model: fields?.model ?? { providerID: "", id: "" },
    content: [],
  }
  return [...messages, assistant]
}

function updateTool(
  messages: SessionMessage[],
  assistantMessageID: string,
  callID: string,
  update: (tool: AssistantToolPart) => void,
): SessionMessage[] | undefined {
  return updateAssistant(messages, assistantMessageID, (assistant) => {
    const index = findToolIndex(assistant, callID)
    if (index < 0) return
    const tool = assistant.content[index] as AssistantToolPart
    const nextTool: AssistantToolPart = {
      ...tool,
      time: { ...tool.time },
      state: { ...tool.state },
    }
    update(nextTool)
    assistant.content[index] = nextTool
  })
}

function ensureAssistantForPart(
  messages: SessionMessage[],
  assistantMessageID: string,
  event: ServerEvent,
): { messages: SessionMessage[]; assistant: AssistantMessage } | undefined {
  let next = messages
  if (findAssistantIndex(next, assistantMessageID) < 0) {
    next = appendAssistant(next, assistantMessageID, event)
  }
  const index = findAssistantIndex(next, assistantMessageID)
  if (index < 0) return undefined
  return { messages: next, assistant: next[index] as AssistantMessage }
}

function setAssistantContent(
  messages: SessionMessage[],
  assistantMessageID: string,
  content: AssistantPart[],
): SessionMessage[] | undefined {
  return updateAssistant(messages, assistantMessageID, (assistant) => {
    assistant.content = content.map((part) => {
      if (part.type === "tool") {
        return {
          ...part,
          time: { ...part.time },
          state: { ...part.state },
        }
      }
      if (part.type === "reasoning") {
        return { ...part, time: part.time ? { ...part.time } : undefined }
      }
      return { ...part }
    })
  })
}

function findCompactionIndex(messages: SessionMessage[]): number {
  for (let index = messages.length - 1; index >= 0; index -= 1) {
    const message = messages[index]
    if (message.type === "compaction" && message.status === "running") return index
  }
  return -1
}

export function applyMessageEvent(
  messages: SessionMessage[],
  event: ServerEvent,
  streams: StreamIndex = new Map(),
): SessionMessage[] {
  const modelSelected = eventData(event, "session.model.selected")
  if (modelSelected) {
    const id = messageIDFromEvent(event)
    const message: ModelSwitchedMessage = {
      id,
      type: "model-switched",
      model: modelSelected.model,
      previous: modelSelected.previous,
      time: { created: event.created ?? Date.now() },
    }
    return appendMessage(messages, message)
  }

  const agentSelected = eventData(event, "session.agent.selected")
  if (agentSelected) {
    return appendMessage(messages, {
      id: messageIDFromEvent(event),
      type: "agent-switched",
      agent: agentSelected.agent,
      previous: agentSelected.previous,
      time: { created: event.created ?? Date.now() },
    })
  }

  const moved = eventData(event, "session.moved")
  if (moved) {
    return appendMessage(messages, {
      id: messageIDFromEvent(event),
      type: "location-switched",
      location: { directory: moved.location.directory },
      projectID: moved.projectID,
      subpath: moved.subpath,
      time: { created: event.created ?? Date.now() },
    })
  }

  const stepStarted = eventData(event, "session.step.started")
  if (stepStarted) {
    return appendAssistant(messages, stepStarted.assistantMessageID, event, {
      agent: stepStarted.agent,
      model: stepStarted.model,
      started: stepStarted.started,
    })
  }

  const stepEnded = eventData(event, "session.step.ended")
  if (stepEnded) {
    return (
      updateAssistant(messages, stepEnded.assistantMessageID, (assistant) => {
        assistant.time.completed = event.created ?? Date.now()
        assistant.finish = stepEnded.finish
        assistant.rawFinish = stepEnded.rawFinish
        assistant.cost = stepEnded.cost
        assistant.tokens = stepEnded.tokens
      }) ?? messages
    )
  }

  const stepFailed = eventData(event, "session.step.failed")
  if (stepFailed) {
    return (
      updateAssistant(messages, stepFailed.assistantMessageID, (assistant) => {
        assistant.time.completed = event.created ?? Date.now()
        assistant.finish = stepFailed.finish ?? "error"
        assistant.error = stepFailed.error
        assistant.retry = undefined
        assistant.cost = stepFailed.cost
        assistant.tokens = stepFailed.tokens
      }) ?? messages
    )
  }

  const retry = eventData(event, "session.retry.scheduled")
  if (retry) {
    return (
      updateAssistant(messages, retry.assistantMessageID, (assistant) => {
        assistant.retry = { attempt: retry.attempt, at: retry.at, error: retry.error }
      }) ?? messages
    )
  }

  const contentUpdated = eventData(event, "session.message.content.updated")
  if (contentUpdated) {
    return setAssistantContent(messages, contentUpdated.messageID, contentUpdated.content as AssistantPart[]) ?? messages
  }

  const textStarted = eventData(event, "session.text.started")
  if (textStarted) {
    const ensured = ensureAssistantForPart(messages, textStarted.assistantMessageID, event)
    if (!ensured) return messages
    const key = streamKey("text", textStarted.assistantMessageID, textStarted.ordinal)
    const index = ensured.assistant.content.push({ type: "text", text: "" }) - 1
    streams.set(key, index)
    return ensured.messages
  }

  const textDelta = eventData(event, "session.text.delta")
  if (textDelta) {
    const key = streamKey("text", textDelta.assistantMessageID, textDelta.ordinal)
    return (
      updateAssistant(messages, textDelta.assistantMessageID, (assistant) => {
        const index = ensureTrailingText(assistant, streams, key)
        const part = assistant.content[index]
        if (part?.type === "text") {
          assistant.content[index] = { ...part, text: `${part.text}${textDelta.delta}` }
        }
      }) ?? messages
    )
  }

  const textEnded = eventData(event, "session.text.ended")
  if (textEnded) {
    const key = streamKey("text", textEnded.assistantMessageID, textEnded.ordinal)
    const next =
      updateAssistant(messages, textEnded.assistantMessageID, (assistant) => {
        const index = ensureTrailingText(assistant, streams, key)
        const part = assistant.content[index]
        if (part?.type === "text") {
          assistant.content[index] = { ...part, text: textEnded.text }
        }
      }) ?? messages
    streams.delete(key)
    return next
  }

  const reasoningStarted = eventData(event, "session.reasoning.started")
  if (reasoningStarted) {
    const ensured = ensureAssistantForPart(messages, reasoningStarted.assistantMessageID, event)
    if (!ensured) return messages
    const key = streamKey("reasoning", reasoningStarted.assistantMessageID, reasoningStarted.ordinal)
    const index = ensured.assistant.content.push({
      type: "reasoning",
      text: "",
      time: { created: event.created ?? Date.now() },
    }) - 1
    streams.set(key, index)
    return ensured.messages
  }

  const reasoningDelta = eventData(event, "session.reasoning.delta")
  if (reasoningDelta) {
    const key = streamKey("reasoning", reasoningDelta.assistantMessageID, reasoningDelta.ordinal)
    return (
      updateAssistant(messages, reasoningDelta.assistantMessageID, (assistant) => {
        const index = ensureTrailingReasoning(assistant, streams, key)
        const part = assistant.content[index]
        if (part?.type === "reasoning") {
          assistant.content[index] = { ...part, text: `${part.text}${reasoningDelta.delta}` }
        }
      }) ?? messages
    )
  }

  const reasoningEnded = eventData(event, "session.reasoning.ended")
  if (reasoningEnded) {
    const key = streamKey("reasoning", reasoningEnded.assistantMessageID, reasoningEnded.ordinal)
    const next =
      updateAssistant(messages, reasoningEnded.assistantMessageID, (assistant) => {
        const index = ensureTrailingReasoning(assistant, streams, key)
        const part = assistant.content[index]
        if (part?.type === "reasoning") {
          assistant.content[index] = {
            ...part,
            text: reasoningEnded.text,
            time: {
              created: part.time?.created ?? event.created ?? Date.now(),
              completed: event.created ?? Date.now(),
            },
          }
        }
      }) ?? messages
    streams.delete(key)
    return next
  }

  const toolStarted = eventData(event, "session.tool.input.started")
  if (toolStarted) {
    const ensured = ensureAssistantForPart(messages, toolStarted.assistantMessageID, event)
    if (!ensured) return messages
    const existing = findToolIndex(ensured.assistant, toolStarted.id)
    if (existing < 0) {
      ensured.assistant.content.push({
        type: "tool",
        id: toolStarted.id,
        name: toolStarted.name,
        state: { status: "streaming", input: "" },
        time: { created: event.created ?? Date.now() },
      })
    }
    return ensured.messages
  }

  const toolDelta = eventData(event, "session.tool.input.delta")
  if (toolDelta) {
    return (
      updateTool(messages, toolDelta.assistantMessageID, toolDelta.id, (tool) => {
        if (tool.state.status === "streaming") tool.state.input += toolDelta.delta
      }) ?? messages
    )
  }

  const toolInputEnded = eventData(event, "session.tool.input.ended")
  if (toolInputEnded) {
    return (
      updateTool(messages, toolInputEnded.assistantMessageID, toolInputEnded.id, (tool) => {
        if (tool.state.status === "streaming") tool.state.input = toolInputEnded.text
      }) ?? messages
    )
  }

  const toolCalled = eventData(event, "session.tool.called")
  if (toolCalled) {
    return (
      updateTool(messages, toolCalled.assistantMessageID, toolCalled.id, (tool) => {
        tool.executed = toolCalled.executed
        tool.time.ran = event.created ?? Date.now()
        tool.state = { status: "running", input: toolCalled.input, metadata: {} }
      }) ?? messages
    )
  }

  const toolProgress = eventData(event, "session.tool.progress")
  if (toolProgress) {
    return (
      updateTool(messages, toolProgress.assistantMessageID, toolProgress.id, (tool) => {
        if (tool.state.status === "running") tool.state.metadata = toolProgress.metadata
      }) ?? messages
    )
  }

  const toolDurable = eventData(event, "session.tool.durable")
  if (toolDurable) {
    return (
      updateTool(messages, toolDurable.assistantMessageID, toolDurable.id, (tool) => {
        if (tool.state.status === "running") tool.state.data = toolDurable.data
      }) ?? messages
    )
  }

  const toolSuccess = eventData(event, "session.tool.success")
  if (toolSuccess) {
    return (
      updateTool(messages, toolSuccess.assistantMessageID, toolSuccess.id, (tool) => {
        if (tool.state.status !== "streaming" && tool.state.status !== "running") return
        const input = tool.state.status === "running" ? tool.state.input : {}
        tool.state = {
          status: "completed",
          input,
          content: toolSuccess.content,
          metadata: toolSuccess.metadata,
        }
        tool.executed = toolSuccess.executed || tool.executed === true
        tool.time.completed = event.created ?? Date.now()
      }) ?? messages
    )
  }

  const toolFailed = eventData(event, "session.tool.failed")
  if (toolFailed) {
    return (
      updateTool(messages, toolFailed.assistantMessageID, toolFailed.id, (tool) => {
        if (tool.state.status !== "streaming" && tool.state.status !== "running") return
        const input = tool.state.status === "running" ? tool.state.input : {}
        tool.state = {
          status: "error",
          input,
          error: toolFailed.error,
          content: toolFailed.content,
          metadata: toolFailed.metadata,
        }
        tool.executed = toolFailed.executed || tool.executed === true
        tool.time.completed = event.created ?? Date.now()
      }) ?? messages
    )
  }

  const shellStarted = eventData(event, "session.shell.started")
  if (shellStarted) {
    const message: ShellMessage = {
      id: messageIDFromEvent(event),
      type: "shell",
      shellID: shellStarted.shell.id,
      command: shellStarted.shell.command,
      status: shellStarted.shell.status,
      exit: shellStarted.shell.exit,
      time: { created: event.created ?? Date.now() },
      metadata: shellStarted.shell.metadata,
    }
    return appendMessage(messages, message)
  }

  const shellEnded = eventData(event, "session.shell.ended")
  if (shellEnded) {
    const index = messages.findIndex(
      (message) => message.type === "shell" && message.shellID === shellEnded.shell.id,
    )
    if (index < 0) return messages
    const current = messages[index] as ShellMessage
    const next = messages.slice()
    next[index] = {
      ...current,
      status: shellEnded.shell.status,
      exit: shellEnded.shell.exit,
      output: shellEnded.output,
      time: { ...current.time, completed: event.created ?? Date.now() },
    }
    return next
  }

  const synthetic = eventData(event, "session.synthetic")
  if (synthetic) {
    const message: SystemMessage = {
      id: messageIDFromEvent(event),
      type: "synthetic",
      text: synthetic.text,
      description: synthetic.description,
      time: { created: event.created ?? Date.now() },
    }
    return appendMessage(messages, message)
  }

  const skill = eventData(event, "session.skill.activated")
  if (skill) {
    return appendMessage(messages, {
      id: messageIDFromEvent(event),
      type: "skill",
      skill: skill.id,
      name: skill.name,
      text: skill.text,
      time: { created: event.created ?? Date.now() },
    })
  }

  const compactionStarted = eventData(event, "session.compaction.started")
  if (compactionStarted) {
    const id = compactionStarted.inputID ?? messageIDFromEvent(event)
    if (messages.some((message) => message.id === id)) return messages
    const message: CompactionMessage = {
      id,
      type: "compaction",
      status: "running",
      reason: compactionStarted.reason,
      summary: "",
      time: { created: event.created ?? Date.now() },
    }
    return [...messages, message]
  }

  const compactionDelta = eventData(event, "session.compaction.delta")
  if (compactionDelta) {
    const index = findCompactionIndex(messages)
    if (index < 0) return messages
    const current = messages[index] as CompactionMessage
    const next = messages.slice()
    next[index] = { ...current, summary: `${current.summary ?? ""}${compactionDelta.text}` }
    return next
  }

  const compactionEnded = eventData(event, "session.compaction.ended")
  if (compactionEnded) {
    const index = findCompactionIndex(messages)
    if (index < 0) {
      const message: CompactionMessage = {
        id: messageIDFromEvent(event),
        type: "compaction",
        status: "completed",
        reason: compactionEnded.reason,
        summary: compactionEnded.text,
        cost: compactionEnded.cost,
        tokens: compactionEnded.tokens,
        time: { created: event.created ?? Date.now() },
      }
      return [...messages, message]
    }
    const current = messages[index] as CompactionMessage
    const next = messages.slice()
    next[index] = {
      ...current,
      status: "completed",
      summary: compactionEnded.text,
      cost: compactionEnded.cost,
      tokens: compactionEnded.tokens,
    }
    return next
  }

  const compactionFailed = eventData(event, "session.compaction.failed")
  if (compactionFailed) {
    const index = findCompactionIndex(messages)
    const current = index >= 0 ? (messages[index] as CompactionMessage) : undefined
    const failed: CompactionMessage = {
      id: current?.id ?? compactionFailed.inputID ?? messageIDFromEvent(event),
      type: "compaction",
      status: "failed",
      reason: compactionFailed.reason,
      error: compactionFailed.error as SessionError,
      cost: compactionFailed.cost,
      tokens: compactionFailed.tokens,
      time: current?.time ?? { created: event.created ?? Date.now() },
    }
    if (index < 0) return [...messages, failed]
    const next = messages.slice()
    next[index] = failed
    return next
  }

  return messages
}

export function appendUserMessage(
  messages: SessionMessage[],
  message: UserMessage,
): SessionMessage[] {
  if (messages.some((item) => item.id === message.id)) return messages
  return [...messages, message]
}

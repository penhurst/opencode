import { For, Index, Match, Show, Switch, createMemo, type JSX } from "solid-js"
import { explicitVariant } from "../model-options"
import { highlightCode } from "../render/highlight"
import { renderMarkdown, renderToolText } from "../render/markdown"
import type {
  AgentSwitchedMessage,
  AssistantMessage,
  AssistantReasoningPart,
  AssistantToolPart,
  CompactionMessage,
  IdleMessage,
  LocationSwitchedMessage,
  ModelSwitchedMessage,
  SessionMessage,
  ShellMessage,
  SkillMessage,
  SystemMessage,
  UserMessage,
} from "../types"
import { AlertIcon } from "./icons"

type NonAssistantMessage = Exclude<SessionMessage, AssistantMessage | ShellMessage>

type ActivityItem =
  | { kind: "reasoning"; part: AssistantReasoningPart }
  | { kind: "tool"; part: AssistantToolPart }
  | { kind: "shell"; message: ShellMessage }

type TranscriptBlock =
  | { kind: "message"; message: NonAssistantMessage }
  | { kind: "assistant-text"; message: AssistantMessage; text: string; showHeader: boolean }
  | { kind: "assistant-notice"; message: AssistantMessage; showHeader: boolean }
  | { kind: "assistant-thinking"; message: AssistantMessage; showHeader: boolean }
  | { kind: "assistant-empty"; message: AssistantMessage }
  | { kind: "activity"; items: ActivityItem[] }

function formatTime(timestamp: number | undefined): string {
  if (!timestamp) return ""
  return new Date(timestamp).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })
}

function modelLabel(model: { providerID: string; id: string; variant?: string } | undefined): string {
  if (!model) return ""
  if (!model.providerID && !model.id) return ""
  const base = `${model.providerID}/${model.id}`
  const variant = explicitVariant(model.variant)
  return variant ? `${base} · ${variant}` : base
}

function UserMessageView(props: { message: UserMessage }) {
  return (
    <article class="message message-user">
      <div class="message-meta">
        <span class="role role-user">You</span>
        <time>{formatTime(props.message.time.created)}</time>
      </div>
      <div class="md-content" innerHTML={renderMarkdown(props.message.text)} />
    </article>
  )
}

function AssistantMeta(props: { message: AssistantMessage }) {
  return (
    <div class="message-meta">
      <span class="role role-assistant">Assistant</span>
      <Show when={props.message.agent}>
        <span class="agent-chip">{props.message.agent}</span>
      </Show>
      <Show when={modelLabel(props.message.model)}>
        <span class="model-chip">{modelLabel(props.message.model)}</span>
      </Show>
      <time>{formatTime(props.message.time.created)}</time>
    </div>
  )
}

function ReasoningItemView(props: { part: AssistantReasoningPart }) {
  const streaming = () => props.part.time?.completed === undefined
  return (
    <section class="activity-item activity-reasoning">
      <div class="activity-item-head">
        <span class="reasoning-label">{streaming() ? "Reasoning…" : "Reasoning"}</span>
        <span class="reasoning-size">{props.part.text.length} chars</span>
      </div>
      <div class="reasoning-body md-content" innerHTML={renderMarkdown(props.part.text)} />
    </section>
  )
}

function ToolItemView(props: { part: AssistantToolPart }) {
  const status = () => props.part.state.status
  const statusLabel = () =>
    status() === "streaming"
      ? "Preparing"
      : status() === "running"
        ? "Running"
        : status() === "completed"
          ? "Completed"
          : "Failed"

  return (
    <section class={`activity-item activity-tool tool-${status()}`}>
      <div class="tool-head">
        <span class={`tool-status-dot tool-dot-${status()}`} />
        <span class="tool-name">{props.part.name}</span>
        <span class={`tool-status-label tool-label-${status()}`}>{statusLabel()}</span>
      </div>
      <div class="tool-body">
        <Show when={status() === "streaming" || status() === "running"}>
          <div class="tool-section-label">{status() === "streaming" ? "Input stream" : "Input"}</div>
          <div
            innerHTML={
              status() === "streaming"
                ? renderStreamingInput(props.part)
                : highlightCode(JSON.stringify(props.part.state.input, null, 2), "json")
            }
          />
          <Show
            when={
              status() === "running" &&
              "metadata" in props.part.state &&
              props.part.state.metadata != null &&
              Object.keys(props.part.state.metadata).length > 0
            }
          >
            <div class="tool-section-label">Progress</div>
            <div
              innerHTML={highlightCode(
                JSON.stringify("metadata" in props.part.state ? props.part.state.metadata : {}, null, 2),
                "json",
              )}
            />
          </Show>
        </Show>
        <Show when={status() === "completed" || status() === "error"}>
          <Show when={status() === "error" && "error" in props.part.state}>
            <div class="tool-error" role="alert">
              <AlertIcon size={18} />
              <div>
                <strong>{props.part.state.status === "error" ? props.part.state.error.type : "Error"}</strong>
                <p>{props.part.state.status === "error" ? props.part.state.error.message : ""}</p>
              </div>
            </div>
          </Show>
          <Show
            when={
              "content" in props.part.state &&
              props.part.state.content &&
              props.part.state.content.length > 0
            }
          >
            <div class="tool-section-label">Output</div>
            <For
              each={
                props.part.state.status === "completed" || props.part.state.status === "error"
                  ? props.part.state.content ?? []
                  : []
              }
            >
              {(content) => (
                <Switch>
                  <Match when={content.type === "text"}>
                    <div
                      class="tool-output"
                      innerHTML={renderToolText(content.type === "text" ? content.text : "")}
                    />
                  </Match>
                  <Match when={content.type === "file"}>
                    <div class="file-chip">
                      <span>{content.type === "file" ? content.name || "Attachment" : ""}</span>
                      <small>{content.type === "file" ? content.mime : ""}</small>
                    </div>
                  </Match>
                </Switch>
              )}
            </For>
          </Show>
          <Show
            when={
              "metadata" in props.part.state &&
              props.part.state.metadata &&
              Object.keys(props.part.state.metadata).length > 0
            }
          >
            <details class="tool-input-details">
              <summary>Metadata</summary>
              <div
                innerHTML={highlightCode(
                  JSON.stringify("metadata" in props.part.state ? props.part.state.metadata : {}, null, 2),
                  "json",
                )}
              />
            </details>
          </Show>
        </Show>
        <Show when={status() === "completed" || status() === "error"}>
          <details class="tool-input-details">
            <summary>Input</summary>
            <div innerHTML={highlightCode(JSON.stringify(props.part.state.input, null, 2), "json")} />
          </details>
        </Show>
      </div>
    </section>
  )
}

function renderStreamingInput(part: AssistantToolPart): string {
  if (part.state.status !== "streaming") return ""
  if (!part.state.input) return `<div class="empty-output">Waiting for tool input…</div>`
  return highlightCode(part.state.input, "json")
}

function ShellItemView(props: { message: ShellMessage }) {
  const output = () => props.message.output?.output ?? ""
  const tone = () =>
    props.message.status === "running" ? "running" : props.message.status === "exited" ? "completed" : "error"
  return (
    <section class="activity-item activity-shell">
      <div class="tool-head">
        <span class={`tool-status-dot tool-dot-${tone()}`} />
        <span class="tool-name">shell</span>
        <span class={`tool-status-label tool-label-${tone()}`}>{props.message.status}</span>
      </div>
      <div class="tool-body">
        <div class="shell-command">
          <span class="shell-prompt">$</span>
          <code>{props.message.command}</code>
        </div>
        <Show when={output()} fallback={<div class="empty-output">No output yet.</div>}>
          <div class="tool-output" innerHTML={renderToolText(output())} />
        </Show>
      </div>
    </section>
  )
}

function activitySummary(items: ActivityItem[]): string {
  let reasoning = 0
  let tools = 0
  let shells = 0
  for (const item of items) {
    if (item.kind === "reasoning") reasoning += 1
    else if (item.kind === "tool") tools += 1
    else shells += 1
  }
  return [
    reasoning > 0 ? `${reasoning} reasoning` : "",
    tools > 0 ? `${tools} ${tools === 1 ? "tool" : "tools"}` : "",
    shells > 0 ? `${shells} ${shells === 1 ? "shell" : "shells"}` : "",
  ]
    .filter(Boolean)
    .join(" · ")
}

function asReasoningItem(item: ActivityItem) {
  return item.kind === "reasoning" ? item : undefined
}

function asToolItem(item: ActivityItem) {
  return item.kind === "tool" ? item : undefined
}

function asShellItem(item: ActivityItem) {
  return item.kind === "shell" ? item : undefined
}

function ActivityGroupView(props: { items: ActivityItem[] }) {
  return (
    <details class="activity-group">
      <summary>
        <span class="activity-title">Activity</span>
        <span class="activity-summary">{activitySummary(props.items)}</span>
      </summary>
      <div class="activity-body">
        <Index each={props.items}>
          {(item) => (
            <Switch>
              <Match when={asReasoningItem(item())}>
                {(reasoning) => <ReasoningItemView part={reasoning().part} />}
              </Match>
              <Match when={asToolItem(item())}>
                {(tool) => <ToolItemView part={tool().part} />}
              </Match>
              <Match when={asShellItem(item())}>
                {(shell) => <ShellItemView message={shell().message} />}
              </Match>
            </Switch>
          )}
        </Index>
      </div>
    </details>
  )
}

function AssistantTextBlock(props: { message: AssistantMessage; text: string; showHeader: boolean }) {
  return (
    <article class="message message-assistant">
      <Show when={props.showHeader}>
        <AssistantMeta message={props.message} />
      </Show>
      <div class="md-content" innerHTML={renderMarkdown(props.text)} />
    </article>
  )
}

function AssistantNoticeBlock(props: { message: AssistantMessage; showHeader: boolean }) {
  return (
    <article class="message message-assistant">
      <Show when={props.showHeader}>
        <AssistantMeta message={props.message} />
      </Show>
      <Show when={props.message.retry}>
        <div class="inline-notice notice-warning">
          <AlertIcon size={18} />
          <span>
            Retrying (attempt {props.message.retry!.attempt}): {props.message.retry!.error.message}
          </span>
        </div>
      </Show>
      <Show when={props.message.error}>
        <div class="inline-notice notice-danger" role="alert">
          <AlertIcon size={18} />
          <span>
            {props.message.error!.type}: {props.message.error!.message}
          </span>
        </div>
      </Show>
    </article>
  )
}

function AssistantThinkingBlock(props: { message: AssistantMessage; showHeader: boolean }) {
  return (
    <article class="message message-assistant">
      <Show when={props.showHeader}>
        <AssistantMeta message={props.message} />
      </Show>
      <div class="thinking-row">
        <span class="spinner" />
        <span>Thinking…</span>
      </div>
    </article>
  )
}

function AssistantEmptyBlock(props: { message: AssistantMessage }) {
  return (
    <article class="message message-assistant">
      <AssistantMeta message={props.message} />
    </article>
  )
}

function NoticeCard(props: { tone: string; label: string; children: JSX.Element }) {
  return (
    <article class={`message message-notice notice-${props.tone}`}>
      <span class="notice-label">{props.label}</span>
      <div class="notice-body">{props.children}</div>
    </article>
  )
}

function SystemNotice(props: { message: SystemMessage | SkillMessage }) {
  const isSkill = () => props.message.type === "skill"
  const description = () => ("description" in props.message ? props.message.description : undefined)
  return (
    <NoticeCard
      tone={isSkill() ? "skill" : "system"}
      label={isSkill() && props.message.type === "skill" ? `Skill · ${props.message.name}` : "Notice"}
    >
      <Show when={description()}>
        <p class="notice-description">{description()}</p>
      </Show>
      <div class="md-content" innerHTML={renderMarkdown(props.message.text)} />
    </NoticeCard>
  )
}

function CompactionView(props: { message: CompactionMessage }) {
  const tone = () =>
    props.message.status === "failed" ? "danger" : props.message.status === "running" ? "warning" : "info"
  return (
    <NoticeCard tone={tone()} label={`Compaction · ${props.message.status}`}>
      <Show when={props.message.error}>
        <p class="form-error">{props.message.error!.message}</p>
      </Show>
      <Show when={props.message.summary}>
        <div class="md-content" innerHTML={renderMarkdown(props.message.summary ?? "")} />
      </Show>
    </NoticeCard>
  )
}

function IdleView(props: { message: IdleMessage }) {
  return (
    <Show when={props.message.outcome !== "succeeded"}>
      <NoticeCard
        tone={props.message.outcome === "failed" ? "danger" : "warning"}
        label={`Turn ${props.message.outcome}`}
      >
        <Show when={props.message.error}>
          <p>{props.message.error!.message}</p>
        </Show>
      </NoticeCard>
    </Show>
  )
}

function SwitchNotice(props: { message: ModelSwitchedMessage | AgentSwitchedMessage | LocationSwitchedMessage }) {
  const label = () =>
    props.message.type === "model-switched"
      ? `Model switched to ${modelLabel(props.message.model)}`
      : props.message.type === "agent-switched"
        ? `Agent switched to ${props.message.agent}`
        : `Location switched to ${props.message.location.directory}`
  return (
    <div class="switch-notice">
      <span class="switch-line" />
      <span>{label()}</span>
      <span class="switch-line" />
    </div>
  )
}

function FallbackMessage(props: { message: SessionMessage }) {
  return (
    <NoticeCard tone="system" label="Event">
      <pre class="fallback-json">{JSON.stringify(props.message, null, 2)}</pre>
    </NoticeCard>
  )
}

function asUserMessage(message: NonAssistantMessage) {
  return message.type === "user" ? message : undefined
}

function asSystemMessage(message: NonAssistantMessage) {
  return message.type === "system" || message.type === "synthetic" || message.type === "skill"
    ? message
    : undefined
}

function asCompactionMessage(message: NonAssistantMessage) {
  return message.type === "compaction" ? message : undefined
}

function asIdleMessage(message: NonAssistantMessage) {
  return message.type === "idle" ? message : undefined
}

function asSwitchMessage(message: NonAssistantMessage) {
  return message.type === "model-switched" ||
    message.type === "agent-switched" ||
    message.type === "location-switched"
    ? message
    : undefined
}

function StaticMessageView(props: { message: NonAssistantMessage }) {
  return (
    <Switch fallback={<FallbackMessage message={props.message} />}>
      <Match when={asUserMessage(props.message)}>
        {(message) => <UserMessageView message={message()} />}
      </Match>
      <Match when={asSystemMessage(props.message)}>
        {(message) => <SystemNotice message={message()} />}
      </Match>
      <Match when={asCompactionMessage(props.message)}>
        {(message) => <CompactionView message={message()} />}
      </Match>
      <Match when={asIdleMessage(props.message)}>
        {(message) => <IdleView message={message()} />}
      </Match>
      <Match when={asSwitchMessage(props.message)}>
        {(message) => <SwitchNotice message={message()} />}
      </Match>
    </Switch>
  )
}

// Flatten the transcript into visible content and merged activity groups.
// Adjacent reasoning, tool, and shell items share one disclosure even when they
// cross assistant/shell message boundaries, while visible text and notices split
// the groups so the reading order stays exact.
function buildTranscriptBlocks(messages: SessionMessage[]): TranscriptBlock[] {
  const blocks: TranscriptBlock[] = []
  let pendingActivity: ActivityItem[] = []

  const flushActivity = () => {
    if (pendingActivity.length === 0) return
    blocks.push({ kind: "activity", items: pendingActivity })
    pendingActivity = []
  }

  for (const message of messages) {
    if (message.type === "shell") {
      pendingActivity.push({ kind: "shell", message })
      continue
    }
    if (message.type !== "assistant") {
      flushActivity()
      blocks.push({ kind: "message", message })
      continue
    }

    let showHeader = true
    let sawActivity = false
    let sawVisible = false

    if (message.retry || message.error) {
      flushActivity()
      blocks.push({ kind: "assistant-notice", message, showHeader })
      showHeader = false
      sawVisible = true
    }

    for (const part of message.content) {
      if (part.type === "reasoning") {
        pendingActivity.push({ kind: "reasoning", part })
        sawActivity = true
        continue
      }
      if (part.type === "tool") {
        pendingActivity.push({ kind: "tool", part })
        sawActivity = true
        continue
      }
      if (!part.text) continue
      flushActivity()
      blocks.push({ kind: "assistant-text", message, text: part.text, showHeader })
      showHeader = false
      sawVisible = true
    }

    if (message.content.length === 0 && message.time.completed === undefined) {
      flushActivity()
      blocks.push({ kind: "assistant-thinking", message, showHeader })
      showHeader = false
      sawVisible = true
    }

    if (!sawVisible && !sawActivity) {
      flushActivity()
      blocks.push({ kind: "assistant-empty", message })
    }
  }

  flushActivity()
  return blocks
}

function asMessageBlock(block: TranscriptBlock) {
  return block.kind === "message" ? block : undefined
}

function asAssistantTextBlock(block: TranscriptBlock) {
  return block.kind === "assistant-text" ? block : undefined
}

function asAssistantNoticeBlock(block: TranscriptBlock) {
  return block.kind === "assistant-notice" ? block : undefined
}

function asAssistantThinkingBlock(block: TranscriptBlock) {
  return block.kind === "assistant-thinking" ? block : undefined
}

function asAssistantEmptyBlock(block: TranscriptBlock) {
  return block.kind === "assistant-empty" ? block : undefined
}

function asActivityBlock(block: TranscriptBlock) {
  return block.kind === "activity" ? block : undefined
}

export function TranscriptView(props: { messages: SessionMessage[] }) {
  const blocks = createMemo(() => buildTranscriptBlocks(props.messages))

  return (
    <section class="message-list" aria-label="Conversation">
      <Index each={blocks()}>
        {(block) => (
          <Switch>
            <Match when={asMessageBlock(block())}>
              {(messageBlock) => <StaticMessageView message={messageBlock().message} />}
            </Match>
            <Match when={asAssistantTextBlock(block())}>
              {(textBlock) => (
                <AssistantTextBlock
                  message={textBlock().message}
                  text={textBlock().text}
                  showHeader={textBlock().showHeader}
                />
              )}
            </Match>
            <Match when={asAssistantNoticeBlock(block())}>
              {(noticeBlock) => (
                <AssistantNoticeBlock
                  message={noticeBlock().message}
                  showHeader={noticeBlock().showHeader}
                />
              )}
            </Match>
            <Match when={asAssistantThinkingBlock(block())}>
              {(thinkingBlock) => (
                <AssistantThinkingBlock
                  message={thinkingBlock().message}
                  showHeader={thinkingBlock().showHeader}
                />
              )}
            </Match>
            <Match when={asAssistantEmptyBlock(block())}>
              {(emptyBlock) => <AssistantEmptyBlock message={emptyBlock().message} />}
            </Match>
            <Match when={asActivityBlock(block())}>
              {(activityBlock) => <ActivityGroupView items={activityBlock().items} />}
            </Match>
          </Switch>
        )}
      </Index>
    </section>
  )
}

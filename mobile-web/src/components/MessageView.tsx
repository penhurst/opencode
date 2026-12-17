import { For, Match, Show, Switch, type JSX } from "solid-js"
import { highlightCode } from "../render/highlight"
import { renderMarkdown, renderToolText } from "../render/markdown"
import type {
  AgentSwitchedMessage,
  AssistantMessage,
  AssistantPart,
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

function formatTime(timestamp: number | undefined): string {
  if (!timestamp) return ""
  return new Date(timestamp).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })
}

function modelLabel(model: { providerID: string; id: string } | undefined): string {
  if (!model) return ""
  if (!model.providerID && !model.id) return ""
  return `${model.providerID}/${model.id}`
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

function ReasoningPartView(props: { part: Extract<AssistantPart, { type: "reasoning" }> }) {
  const streaming = () => props.part.time?.completed === undefined
  return (
    <details class="reasoning-block" open>
      <summary>
        <span class="reasoning-label">{streaming() ? "Reasoning…" : "Reasoning"}</span>
        <span class="reasoning-size">{props.part.text.length} chars</span>
      </summary>
      <div class="reasoning-body md-content" innerHTML={renderMarkdown(props.part.text)} />
    </details>
  )
}

function ToolPartView(props: { part: AssistantToolPart }) {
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
    <details class={`tool-card tool-${status()}`} open>
      <summary class="tool-head">
        <span class={`tool-status-dot tool-dot-${status()}`} />
        <span class="tool-name">{props.part.name}</span>
        <span class={`tool-status-label tool-label-${status()}`}>{statusLabel()}</span>
      </summary>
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
    </details>
  )
}

function renderStreamingInput(part: AssistantToolPart): string {
  if (part.state.status !== "streaming") return ""
  if (!part.state.input) return `<div class="empty-output">Waiting for tool input…</div>`
  return highlightCode(part.state.input, "json")
}

function AssistantMessageView(props: { message: AssistantMessage }) {
  return (
    <article class="message message-assistant">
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
      <For each={props.message.content}>
        {(part) => (
          <Switch>
            <Match when={part.type === "text"}>
              <div class="md-content" innerHTML={renderMarkdown(part.type === "text" ? part.text : "")} />
            </Match>
            <Match when={part.type === "reasoning"}>
              <ReasoningPartView part={part as Extract<AssistantPart, { type: "reasoning" }>} />
            </Match>
            <Match when={part.type === "tool"}>
              <ToolPartView part={part as AssistantToolPart} />
            </Match>
          </Switch>
        )}
      </For>
      <Show when={props.message.content.length === 0 && props.message.time.completed === undefined}>
        <div class="thinking-row">
          <span class="spinner" />
          <span>Thinking…</span>
        </div>
      </Show>
    </article>
  )
}

function ShellView(props: { message: ShellMessage }) {
  const output = () => props.message.output?.output ?? ""
  return (
    <details class="tool-card tool-shell" open>
      <summary class="tool-head">
        <span class={`tool-status-dot ${props.message.status === "running" ? "tool-dot-running" : "tool-dot-completed"}`} />
        <span class="tool-name">shell</span>
        <span class="tool-status-label">{props.message.status}</span>
      </summary>
      <div class="tool-body">
        <div class="shell-command">
          <span class="shell-prompt">$</span>
          <code>{props.message.command}</code>
        </div>
        <Show when={output()} fallback={<div class="empty-output">No output yet.</div>}>
          <div class="tool-output" innerHTML={renderToolText(output())} />
        </Show>
      </div>
    </details>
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
  const tone = () => (props.message.status === "failed" ? "danger" : props.message.status === "running" ? "warning" : "info")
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
      <NoticeCard tone={props.message.outcome === "failed" ? "danger" : "warning"} label={`Turn ${props.message.outcome}`}>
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

export function MessageView(props: { message: SessionMessage }) {
  return (
    <Switch fallback={<FallbackMessage message={props.message} />}>
      <Match when={props.message.type === "user"}>
        <UserMessageView message={props.message as UserMessage} />
      </Match>
      <Match when={props.message.type === "assistant"}>
        <AssistantMessageView message={props.message as AssistantMessage} />
      </Match>
      <Match when={props.message.type === "shell"}>
        <ShellView message={props.message as ShellMessage} />
      </Match>
      <Match when={props.message.type === "system" || props.message.type === "synthetic" || props.message.type === "skill"}>
        <SystemNotice message={props.message as SystemMessage | SkillMessage} />
      </Match>
      <Match when={props.message.type === "compaction"}>
        <CompactionView message={props.message as CompactionMessage} />
      </Match>
      <Match when={props.message.type === "idle"}>
        <IdleView message={props.message as IdleMessage} />
      </Match>
      <Match
        when={
          props.message.type === "model-switched" ||
          props.message.type === "agent-switched" ||
          props.message.type === "location-switched"
        }
      >
        <SwitchNotice
          message={
            props.message as ModelSwitchedMessage | AgentSwitchedMessage | LocationSwitchedMessage
          }
        />
      </Match>
    </Switch>
  )
}

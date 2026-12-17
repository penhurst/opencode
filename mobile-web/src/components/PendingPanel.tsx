import { createSignal, For, Show } from "solid-js"
import type {
  FormAnswer,
  FormField,
  FormInfo,
  FormValue,
  PermissionDecision,
  PermissionRequest,
} from "../types"
import { AlertIcon } from "./icons"

function defaultAnswers(form: FormInfo): FormAnswer {
  const answer: FormAnswer = {}
  for (const field of form.fields) {
    if (field.type === "external") continue
    if (field.type === "boolean") answer[field.key] = field.default ?? false
    else if (field.type === "multiselect") answer[field.key] = field.default ? [...field.default] : []
    else if (field.type === "number" || field.type === "integer") answer[field.key] = field.default ?? ""
    else answer[field.key] = field.default ?? ""
  }
  return answer
}

function fieldVisible(field: FormField, answers: FormAnswer): boolean {
  if (field.hidden) return false
  return (field.when ?? []).every((condition) => {
    const actual = answers[condition.key]
    if (condition.op === "eq") return actual === condition.value
    return actual !== condition.value
  })
}

function FormCard(props: {
  form: FormInfo
  busy: boolean
  onSubmit: (form: FormInfo, answer: FormAnswer) => void
  onCancel: (form: FormInfo) => void
}) {
  const [answers, setAnswers] = createSignal<FormAnswer>(defaultAnswers(props.form))
  const [localError, setLocalError] = createSignal<string | null>(null)

  function setValue(key: string, value: FormValue) {
    setAnswers((current) => ({ ...current, [key]: value }))
  }

  function toggleOption(key: string, option: string, checked: boolean) {
    const current = answers()[key]
    const list = Array.isArray(current) ? current : []
    setValue(
      key,
      checked ? [...new Set([...list, option])] : list.filter((item) => item !== option),
    )
  }

  function submit(event: SubmitEvent) {
    event.preventDefault()
    setLocalError(null)
    const answer: FormAnswer = {}
    for (const field of props.form.fields) {
      if (!fieldVisible(field, answers()) || field.type === "external") continue
      const value = answers()[field.key]
      const missing =
        value === undefined ||
        value === "" ||
        (typeof value === "number" && !Number.isFinite(value)) ||
        (Array.isArray(value) && value.length === 0)
      if (field.required && missing) {
        setLocalError(`Please complete "${field.title || field.key}".`)
        return
      }
      if (missing && !field.required) continue
      answer[field.key] = value as FormValue
    }
    props.onSubmit(props.form, answer)
  }

  return (
    <form class="pending-card form-card" onSubmit={submit}>
      <div class="pending-card-head">
        <span class="pending-icon">
          <AlertIcon size={18} />
        </span>
        <div>
          <div class="pending-title">{props.form.title || "Input required"}</div>
          <div class="pending-subtitle">The session is waiting for your response.</div>
        </div>
      </div>
      <For each={props.form.fields}>
        {(field) => (
          <Show when={fieldVisible(field, answers())}>
            <div class="form-field">
              <Show when={field.type !== "external" && field.type !== "boolean"}>
                <label class="field-label" for={`${props.form.id}-${field.key}`}>
                  {field.title || field.key}
                  {field.required ? <span class="required-mark"> *</span> : null}
                </label>
              </Show>
              <Show when={field.description}>
                <p class="field-description">{field.description}</p>
              </Show>
              <Show when={field.type === "string"}>
                <Show
                  when={"options" in field && field.options && field.options.length > 0}
                  fallback={
                    <input
                      id={`${props.form.id}-${field.key}`}
                      class="text-input"
                      type="text"
                    inputmode={
                      field.type === "string" && field.format === "email"
                        ? "email"
                        : field.type === "string" && field.format === "uri"
                          ? "url"
                          : "text"
                    }
                      placeholder={"placeholder" in field ? field.placeholder : undefined}
                      value={String(answers()[field.key] ?? "")}
                      onInput={(event) => setValue(field.key, event.currentTarget.value)}
                    />
                  }
                >
                  <select
                    id={`${props.form.id}-${field.key}`}
                    class="text-input"
                    value={String(answers()[field.key] ?? "")}
                    onChange={(event) => setValue(field.key, event.currentTarget.value)}
                  >
                    <option value="">Select…</option>
                    <For each={"options" in field ? (field.options ?? []) : []}>
                      {(option) => <option value={option.value}>{option.label}</option>}
                    </For>
                  </select>
                </Show>
              </Show>
              <Show when={field.type === "number" || field.type === "integer"}>
                <input
                  id={`${props.form.id}-${field.key}`}
                  class="text-input"
                  type="number"
                  step={field.type === "integer" ? "1" : "any"}
                  min={"minimum" in field ? field.minimum : undefined}
                  max={"maximum" in field ? field.maximum : undefined}
                  value={String(answers()[field.key] ?? "")}
                  onInput={(event) => {
                    const raw = event.currentTarget.value
                    setValue(field.key, raw === "" ? "" : Number(raw))
                  }}
                />
              </Show>
              <Show when={field.type === "boolean"}>
                <label class="checkbox-row" for={`${props.form.id}-${field.key}`}>
                  <input
                    id={`${props.form.id}-${field.key}`}
                    type="checkbox"
                    checked={Boolean(answers()[field.key])}
                    onChange={(event) => setValue(field.key, event.currentTarget.checked)}
                  />
                  <span>{field.title || field.key}</span>
                </label>
              </Show>
              <Show when={field.type === "multiselect"}>
                <div class="checkbox-group">
                  <For each={field.type === "multiselect" ? field.options : []}>
                    {(option) => {
                      const current = () => answers()[field.key]
                      const checked = () => {
                        const value = current()
                        return Array.isArray(value) && value.includes(option.value)
                      }
                      return (
                        <label class="checkbox-row">
                          <input
                            type="checkbox"
                            checked={checked()}
                            onChange={(event) =>
                              toggleOption(field.key, option.value, event.currentTarget.checked)
                            }
                          />
                          <span>
                            {option.label}
                            <Show when={option.description}>
                              <small class="option-description">{option.description}</small>
                            </Show>
                          </span>
                        </label>
                      )
                    }}
                  </For>
                </div>
              </Show>
              <Show when={field.type === "external"}>
                <a
                  class="external-field-link"
                  href={field.type === "external" ? field.url : undefined}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  {field.title || "Open link"}
                </a>
              </Show>
            </div>
          </Show>
        )}
      </For>
      <Show when={localError()}>
        <div class="form-error" role="alert">
          {localError()}
        </div>
      </Show>
      <div class="pending-actions">
        <button class="secondary-button" type="button" disabled={props.busy} onClick={() => props.onCancel(props.form)}>
          Cancel
        </button>
        <button class="primary-button" type="submit" disabled={props.busy}>
          {props.busy ? "Submitting…" : "Submit"}
        </button>
      </div>
    </form>
  )
}

export function PendingPanel(props: {
  permissions: PermissionRequest[]
  forms: FormInfo[]
  busyPermission: string | null
  busyForm: string | null
  onPermission: (request: PermissionRequest, decision: PermissionDecision) => void
  onFormReply: (form: FormInfo, answer: FormAnswer) => void
  onFormCancel: (form: FormInfo) => void
}) {
  return (
    <Show when={props.permissions.length > 0 || props.forms.length > 0}>
      <section class="pending-panel" aria-label="Pending approvals and questions">
        <For each={props.permissions}>
          {(request) => (
            <div class="pending-card permission-card">
              <div class="pending-card-head">
                <span class="pending-icon">
                  <AlertIcon size={18} />
                </span>
                <div>
                  <div class="pending-title">Permission required</div>
                  <div class="pending-subtitle">
                    <code class="inline-code">{request.action}</code>
                  </div>
                </div>
              </div>
              <Show when={request.message}>
                <p class="pending-message">{request.message}</p>
              </Show>
              <Show when={request.resources.length > 0}>
                <div class="resource-list">
                  <For each={request.resources}>
                    {(resource) => <code class="resource-chip">{resource}</code>}
                  </For>
                </div>
              </Show>
              <div class="pending-actions">
                <button
                  class="danger-button"
                  type="button"
                  disabled={Boolean(props.busyPermission)}
                  onClick={() => props.onPermission(request, "reject")}
                >
                  Deny
                </button>
                <button
                  class="secondary-button"
                  type="button"
                  disabled={Boolean(props.busyPermission)}
                  onClick={() => props.onPermission(request, "always")}
                >
                  Always allow
                </button>
                <button
                  class="primary-button"
                  type="button"
                  disabled={Boolean(props.busyPermission)}
                  onClick={() => props.onPermission(request, "once")}
                >
                  {props.busyPermission ? "Sending…" : "Allow once"}
                </button>
              </div>
            </div>
          )}
        </For>
        <For each={props.forms}>
          {(form) => (
            <FormCard
              form={form}
              busy={props.busyForm === form.id}
              onSubmit={props.onFormReply}
              onCancel={props.onFormCancel}
            />
          )}
        </For>
      </section>
    </Show>
  )
}

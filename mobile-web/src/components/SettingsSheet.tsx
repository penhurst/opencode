import { createSignal, onCleanup, onMount, Show } from "solid-js"
import type { OpenCodeApi } from "../api/client"
import { VARIANT_DEFAULT, explicitVariant, modelVariants } from "../model-options"
import type { SessionDefaults } from "../state/preferences"
import type { AgentInfo, LocationInfo, ModelInfo, ServerInfo } from "../types"
import { PickerSheet, type PickerItem } from "./PickerSheet"
import { CloseIcon, LogOutIcon } from "./icons"

const SERVER_DEFAULT = "__server_default__"

export function SettingsSheet(props: {
  api: OpenCodeApi
  serverUrl: string
  serverInfo: ServerInfo | null
  location: LocationInfo | null
  defaults: SessionDefaults
  onChange: (defaults: SessionDefaults) => void
  onSignOut: () => void
  onClose: () => void
}) {
  const [models, setModels] = createSignal<ModelInfo[]>([])
  const [agents, setAgents] = createSignal<AgentInfo[]>([])
  const [loading, setLoading] = createSignal(true)
  const [error, setError] = createSignal<string | null>(null)
  const [picker, setPicker] = createSignal<"model" | "variant" | "agent" | null>(null)
  const [pendingModel, setPendingModel] = createSignal<ModelInfo | null>(null)
  let disposed = false

  onMount(() => {
    const directory = props.location?.directory
    void (async () => {
      const results = await Promise.allSettled([
        props.api.listModels(directory),
        props.api.listAgents(directory),
      ])
      if (disposed) return
      const modelResult = results[0]
      const agentResult = results[1]
      if (modelResult.status === "fulfilled") setModels(modelResult.value)
      if (agentResult.status === "fulfilled") setAgents(agentResult.value)
      const failure = results.find((result) => result.status === "rejected")
      if (failure && failure.status === "rejected") {
        setError(failure.reason instanceof Error ? failure.reason.message : String(failure.reason))
      }
      setLoading(false)
    })()
  })

  onCleanup(() => {
    disposed = true
  })

  const selectedModel = () => {
    const ref = props.defaults.model
    if (!ref) return undefined
    return models().find((model) => model.providerID === ref.providerID && model.id === ref.id)
  }

  const selectedVariants = () => modelVariants(selectedModel())

  const modelValue = () => {
    const ref = props.defaults.model
    if (!ref) return "Server default"
    return selectedModel()?.name || ref.id
  }

  const effortValue = () => {
    const ref = props.defaults.model
    if (!ref) return "Server default"
    if (loading()) return "Loading…"
    if (selectedVariants().length === 0) return "Not available"
    return explicitVariant(ref.variant) ?? "Default"
  }

  function modelItems(): PickerItem[] {
    return [
      {
        id: SERVER_DEFAULT,
        title: "Server default",
        subtitle: "Use the server's default model",
        selected: !props.defaults.model,
      },
      ...models()
        .filter((model) => model.enabled !== false)
        .map((model) => {
          const variants = modelVariants(model).map((variant) => variant.id)
          const base = `${model.providerID}/${model.id}`
          return {
            id: base,
            title: model.name || model.id,
            subtitle: variants.length > 0 ? `${base} · ${variants.join(" / ")}` : base,
            selected:
              props.defaults.model?.providerID === model.providerID && props.defaults.model?.id === model.id,
          }
        }),
    ]
  }

  function variantItems(model: ModelInfo | null | undefined): PickerItem[] {
    if (!model) return []
    const ref = props.defaults.model
    const sameModel = ref?.providerID === model.providerID && ref?.id === model.id
    const active = sameModel ? ref?.variant : undefined
    const variants = modelVariants(model)
    const activeAvailable = variants.some((variant) => variant.id === active)
    return [
      {
        id: VARIANT_DEFAULT,
        title: "Default",
        subtitle: "Use the model default",
        selected: !active || active === "default" || !activeAvailable,
      },
      ...variants.map((variant) => ({
        id: variant.id,
        title: variant.name || variant.id,
        subtitle: variant.name && variant.name !== variant.id ? variant.id : undefined,
        selected: active === variant.id,
      })),
    ]
  }

  function agentItems(): PickerItem[] {
    return [
      {
        id: SERVER_DEFAULT,
        title: "Server default",
        subtitle: "Use the server's default agent",
        selected: !props.defaults.agent,
      },
      ...agents()
        .filter((agent) => !agent.hidden && agent.mode !== "subagent")
        .map((agent) => ({
          id: agent.id,
          title: agent.name || agent.id,
          subtitle: agent.description || agent.mode || agent.id,
          selected: props.defaults.agent === agent.id,
        })),
    ]
  }

  function openVariantPicker() {
    const model = selectedModel()
    if (!model || modelVariants(model).length === 0) return
    setPendingModel(model)
    setPicker("variant")
  }

  function selectItem(id: string) {
    const activePicker = picker()
    if (activePicker === "model") {
      if (id === SERVER_DEFAULT) {
        props.onChange({ ...props.defaults, model: undefined })
        setPicker(null)
        return
      }
      const model = models().find((item) => `${item.providerID}/${item.id}` === id)
      if (!model) return
      if (modelVariants(model).length > 0) {
        setPendingModel(model)
        setPicker("variant")
        return
      }
      props.onChange({
        ...props.defaults,
        model: { providerID: model.providerID, id: model.id },
      })
      setPicker(null)
      return
    }
    if (activePicker === "variant") {
      const model = pendingModel()
      if (!model) return
      const variant = id === VARIANT_DEFAULT ? undefined : id
      props.onChange({
        ...props.defaults,
        model: {
          providerID: model.providerID,
          id: model.id,
          ...(variant ? { variant } : {}),
        },
      })
      setPendingModel(null)
      setPicker(null)
      return
    }
    if (activePicker === "agent") {
      props.onChange({
        ...props.defaults,
        agent: id === SERVER_DEFAULT ? undefined : id,
      })
      setPicker(null)
    }
  }

  return (
    <Show
      when={picker()}
      keyed
      fallback={
        <div class="sheet-backdrop" onClick={(event) => event.target === event.currentTarget && props.onClose()}>
          <section class="sheet settings-sheet" role="dialog" aria-modal="true" aria-label="Settings">
            <div class="sheet-handle" />
            <header class="sheet-header">
              <h2>Settings</h2>
              <button class="icon-button" type="button" aria-label="Close" onClick={props.onClose}>
                <CloseIcon />
              </button>
            </header>
            <div class="settings-group">
              <h3 class="settings-title">New session defaults</h3>
              <p class="settings-hint">
                Applied when creating a session from this device. Unset values use the server default.
              </p>
              <div class="settings-list">
                <button class="settings-row" type="button" onClick={() => setPicker("model")}>
                  <span class="settings-row-copy">
                    <span class="settings-row-label">Model</span>
                    <span class="settings-row-value">{modelValue()}</span>
                  </span>
                  <span class="settings-row-chevron" aria-hidden="true">›</span>
                </button>
                <button
                  class="settings-row"
                  type="button"
                  disabled={loading() || !selectedModel() || selectedVariants().length === 0}
                  onClick={openVariantPicker}
                >
                  <span class="settings-row-copy">
                    <span class="settings-row-label">Reasoning effort</span>
                    <span class="settings-row-value">{effortValue()}</span>
                  </span>
                  <span class="settings-row-chevron" aria-hidden="true">›</span>
                </button>
                <button class="settings-row" type="button" onClick={() => setPicker("agent")}>
                  <span class="settings-row-copy">
                    <span class="settings-row-label">Agent</span>
                    <span class="settings-row-value">{props.defaults.agent || "Server default"}</span>
                  </span>
                  <span class="settings-row-chevron" aria-hidden="true">›</span>
                </button>
              </div>
            </div>
            <Show when={loading()}>
              <div class="settings-status">Loading server models and agents…</div>
            </Show>
            <Show when={error()}>
              <div class="form-error" role="alert">
                {error()}
              </div>
            </Show>
            <div class="settings-connection">
              Server: {props.serverUrl}
              {props.serverInfo ? ` · v${props.serverInfo.version}` : ""}
            </div>
            <div class="settings-account">
              <button class="secondary-button settings-signout-button" type="button" onClick={props.onSignOut}>
                <LogOutIcon size={18} />
                Sign out
              </button>
            </div>
            <div class="settings-actions">
              <button
                class="secondary-button"
                type="button"
                disabled={!props.defaults.model && !props.defaults.agent}
                onClick={() => props.onChange({})}
              >
                Reset to server defaults
              </button>
              <button class="primary-button" type="button" onClick={props.onClose}>
                Done
              </button>
            </div>
          </section>
        </div>
      }
    >
      {(kind) => (
        <PickerSheet
          title={kind === "model" ? "Choose model" : kind === "variant" ? "Choose effort" : "Choose agent"}
          loading={loading()}
          error={error()}
          items={kind === "model" ? modelItems() : kind === "variant" ? variantItems(pendingModel()) : agentItems()}
          onSelect={selectItem}
          onClose={() => {
            setPicker(null)
            setPendingModel(null)
          }}
        />
      )}
    </Show>
  )
}

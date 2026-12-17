import { createSignal, For, Show } from "solid-js"
import { CheckIcon, CloseIcon } from "./icons"

export type PickerItem = {
  id: string
  title: string
  subtitle?: string
  accent?: string
  selected?: boolean
}

export function PickerSheet(props: {
  title: string
  loading: boolean
  error: string | null
  items: PickerItem[]
  onSelect: (id: string) => void
  onClose: () => void
}) {
  const [query, setQuery] = createSignal("")
  const filtered = () => {
    const needle = query().trim().toLowerCase()
    if (!needle) return props.items
    return props.items.filter((item) =>
      `${item.title} ${item.subtitle ?? ""}`.toLowerCase().includes(needle),
    )
  }

  return (
    <div class="sheet-backdrop" onClick={(event) => event.target === event.currentTarget && props.onClose()}>
      <section class="sheet" role="dialog" aria-modal="true" aria-label={props.title}>
        <div class="sheet-handle" />
        <header class="sheet-header">
          <h2>{props.title}</h2>
          <button class="icon-button" type="button" aria-label="Close" onClick={props.onClose}>
            <CloseIcon />
          </button>
        </header>
        <input
          class="text-input sheet-search"
          type="search"
          placeholder="Filter…"
          value={query()}
          onInput={(event) => setQuery(event.currentTarget.value)}
        />
        <div class="sheet-list">
          <Show
            when={!props.loading}
            fallback={
              <div class="sheet-state">
                <span class="spinner" />
                <span>Loading…</span>
              </div>
            }
          >
            <Show when={!props.error} fallback={<div class="sheet-state form-error">{props.error}</div>}>
              <Show
                when={filtered().length > 0}
                fallback={<div class="sheet-state">No matching choices.</div>}
              >
                <For each={filtered()}>
                  {(item) => (
                    <button
                      class={`picker-item ${item.selected ? "is-selected" : ""}`}
                      type="button"
                      onClick={() => props.onSelect(item.id)}
                    >
                      <span class="picker-accent" style={item.accent ? { color: item.accent } : undefined}>
                        {item.title.slice(0, 1).toUpperCase()}
                      </span>
                      <span class="picker-copy">
                        <span class="picker-title">{item.title}</span>
                        <Show when={item.subtitle}>
                          <span class="picker-subtitle">{item.subtitle}</span>
                        </Show>
                      </span>
                      <Show when={item.selected}>
                        <CheckIcon class="picker-check" />
                      </Show>
                    </button>
                  )}
                </For>
              </Show>
            </Show>
          </Show>
        </div>
      </section>
    </div>
  )
}

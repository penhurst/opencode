import type { ModelInfo } from "./types"

export const VARIANT_DEFAULT = "__default__"

// Missing and explicit "default" variants both mean that the provider chooses
// the model's default effort, so the UI treats them as the same state.
export function explicitVariant(variant: string | undefined): string | undefined {
  if (!variant || variant === "default") return undefined
  return variant
}

export function modelVariants(model: ModelInfo | undefined): Array<{ id: string; name?: string }> {
  if (!model) return []
  const seen = new Set<string>()
  return (model.variants ?? []).filter((variant) => {
    if (!explicitVariant(variant.id) || seen.has(variant.id)) return false
    seen.add(variant.id)
    return true
  })
}

// iOS 13 Safari lacks several standard runtime helpers used by the app and
// bundled syntax highlighter libraries. Install minimal fallbacks before the
// application modules execute so older Safari can parse and run the bundle.
// Delete the whole src/compat directory with `bun run remove:ios13-compat`.

function at<T>(this: ArrayLike<T>, index: number): T | undefined {
  const length = this.length
  if (length === 0) return undefined
  const relative = Math.trunc(index) || 0
  const target = relative < 0 ? length + relative : relative
  return target < 0 || target >= length ? undefined : this[target]
}

if (typeof Array.prototype.at !== "function") {
  Object.defineProperty(Array.prototype, "at", {
    value: at,
    writable: true,
    configurable: true,
  })
}

if (typeof String.prototype.at !== "function") {
  Object.defineProperty(String.prototype, "at", {
    value(this: string, index: number) {
      const chars = Array.from(this)
      const relative = Math.trunc(index) || 0
      const target = relative < 0 ? chars.length + relative : relative
      return target < 0 || target >= chars.length ? undefined : chars[target]
    },
    writable: true,
    configurable: true,
  })
}

if (typeof Uint8Array !== "undefined") {
  const typedArrayPrototype = Object.getPrototypeOf(Uint8Array.prototype) as ArrayLike<number>
  if (typedArrayPrototype && typeof (typedArrayPrototype as { at?: unknown }).at !== "function") {
    Object.defineProperty(typedArrayPrototype, "at", {
      value: at,
      writable: true,
      configurable: true,
    })
  }
}

if (typeof String.prototype.replaceAll !== "function") {
  Object.defineProperty(String.prototype, "replaceAll", {
    value(this: string, search: string | RegExp, replacement: string) {
      if (search instanceof RegExp) {
        if (!search.global) throw new TypeError("replaceAll must be called with a global RegExp")
        return this.replace(search, replacement)
      }
      const escaped = search.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
      return this.replace(new RegExp(escaped, "g"), replacement)
    },
    writable: true,
    configurable: true,
  })
}

if (typeof Object.hasOwn !== "function") {
  Object.defineProperty(Object, "hasOwn", {
    value(object: object, key: PropertyKey) {
      return Object.prototype.hasOwnProperty.call(object, key)
    },
    writable: true,
    configurable: true,
  })
}

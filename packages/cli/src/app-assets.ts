import { Effect, Option } from "effect"
import { readFileSync, statSync } from "node:fs"
import path from "node:path"
import { brotliDecompressSync } from "node:zlib"
import { AppArchive } from "./app-archive"
import { OPENCODE_LOCAL } from "./version"

export type AssetMap = Readonly<Record<string, string | Uint8Array>>
/** Each asset's brotli-compressed bytes, when the build embedded them. */
export type BrotliMap = Readonly<Record<string, Uint8Array>>

const DEFAULT_WEB_DIR = path.resolve(import.meta.dirname, "../../desktop/target/web")
// Installed by the Gentoo downstream ebuild when the CLI is built with `--skip-web-ui`.
const DOWNSTREAM_WEB_DIR = "/usr/share/opencode-mobile-web"

function hasWebIndex(root: string): boolean {
  try {
    return statSync(path.join(root, "index.html")).isFile()
  } catch {
    return false
  }
}

/**
 * Select the on-disk web root for downstream builds.
 *
 * `OPENCODE_WEB_DIR` remains an explicit override for local development. When it is unset, a CLI built without an
 * embedded web archive uses the mobile web bundle installed by the Gentoo ebuild. Keeping this fallback here means
 * `opencode serve --hostname 0.0.0.0` works unchanged without requiring an environment variable prefix.
 */
export function selectDownstreamWebDir(
  explicit = process.env.OPENCODE_WEB_DIR?.trim(),
  downstream = DOWNSTREAM_WEB_DIR,
): string | undefined {
  if (explicit) return path.resolve(explicit)
  const resolved = path.resolve(downstream)
  return hasWebIndex(resolved) ? resolved : undefined
}

export const load = Effect.fn("cli.app-assets.load")(function* () {
  const embedded = yield* Effect.tryPromise(() => import("virtual:opencode-app-assets")).pipe(
    Effect.map((module) => AppArchive.decode(module.default())),
    Effect.option,
  )
  if (Option.isSome(embedded) && Object.keys(embedded.value).length > 0)
    return {
      files: lazy(embedded.value, (key) => brotliDecompressSync(embedded.value[key]!)),
      brotli: embedded.value,
      immutable: true,
    }
  const selected = selectDownstreamWebDir()
  if (selected) return { files: diskAssets(selected), brotli: undefined, immutable: false }
  if (!OPENCODE_LOCAL) {
    // Explicit headless binaries (`--skip-web-ui`) embed an empty archive; keep API routes working cleanly.
    if (Option.isSome(embedded)) return { files: {} as AssetMap, brotli: undefined, immutable: true }
    return yield* Effect.fail(new Error("Web UI assets are missing from the CLI build"))
  }
  return { files: diskAssets(DEFAULT_WEB_DIR), brotli: undefined, immutable: false }
})

// Resolves disk-backed web assets on demand, so a running server picks up rebuilt files without restarting.
function diskAssets(root: string): AssetMap {
  const resolvedRoot = path.resolve(root)
  return new Proxy(
    {},
    {
      get: (_, key) => {
        if (typeof key !== "string" || key.length === 0 || key.endsWith(".br") || key.endsWith(".map")) return
        const target = path.resolve(resolvedRoot, key)
        if (!target.startsWith(resolvedRoot + path.sep)) return
        try {
          if (!statSync(target).isFile()) return
          const body = readFileSync(target)
          return isText(key) ? body.toString() : body
        } catch {
          return
        }
      },
    },
  )
}

function lazy(assets: Readonly<Record<string, unknown>>, load: (key: string) => Uint8Array): AssetMap {
  // ETag revalidation makes retaining decompressed copies in the server unnecessary.
  return new Proxy(
    {},
    {
      get: (_, key) => {
        if (typeof key !== "string" || assets[key] === undefined) return
        const body = load(key)
        return isText(key) ? Buffer.from(body).toString() : body
      },
    },
  )
}

function isText(file: string) {
  return file === "_headers" || /\.(?:css|html|js|json|svg|txt|webmanifest|xml)$/.test(file)
}

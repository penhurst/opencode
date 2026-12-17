#!/usr/bin/env node

// Remove every iOS 13 compatibility shim and restore the modern ES2022 build.
// Run from mobile-web with `bun run remove:ios13-compat`, or pass `--root <dir>`
// to operate on a copy of the package.

import { existsSync, readFileSync, readdirSync, rmdirSync, rmSync, writeFileSync } from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"

const args = process.argv.slice(2)
const rootIndex = args.indexOf("--root")
const root =
  rootIndex >= 0 && args[rootIndex + 1]
    ? path.resolve(args[rootIndex + 1])
    : path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")

if (!existsSync(path.join(root, "package.json"))) {
  throw new Error(`Not a mobile-web package root: ${root}`)
}

function stripBlocks(source, beginMarker, endMarker) {
  const output = []
  let skipping = false
  for (const line of source.split("\n")) {
    const trimmed = line.trim()
    if (trimmed.startsWith(beginMarker)) {
      skipping = true
      continue
    }
    if (trimmed.startsWith(endMarker)) {
      skipping = false
      continue
    }
    if (!skipping) output.push(line)
  }
  return output.join("\n").replace(/\n{3,}/g, "\n\n")
}

function edit(relativePath, transform) {
  const file = path.join(root, relativePath)
  if (!existsSync(file)) return
  const before = readFileSync(file, "utf8")
  const after = transform(before)
  if (after === before) return
  writeFileSync(file, after)
  console.log(`updated ${relativePath}`)
}

edit("vite.config.ts", (source) => {
  let next = stripBlocks(source, "// iOS13-COMPAT-BEGIN", "// iOS13-COMPAT-END")
  if (!/\btarget:\s*["']es2022["']/.test(next)) {
    next = next.replace(/(\bbuild:\s*\{\n)(\s*)/, '$1$2target: "es2022",\n$2')
  }
  if (!/\btarget:\s*["']es2022["']/.test(next)) {
    throw new Error("Could not restore build.target in vite.config.ts")
  }
  return next
})

edit("src/main.tsx", (source) =>
  stripBlocks(source, "// iOS13-COMPAT-BEGIN", "// iOS13-COMPAT-END"),
)

edit("src/render/highlight.ts", (source) => {
  const next = stripBlocks(source, "// iOS13-COMPAT-BEGIN", "// iOS13-COMPAT-END")
  return next.replace("engine: createRegexEngine(),", "engine: createJavaScriptRegexEngine(),")
})

edit("src/styles.css", (source) => {
  const next = stripBlocks(source, "/* iOS13-COMPAT-BEGIN */", "/* iOS13-COMPAT-END */")
  return next
    .split("\n")
    .filter((line) => {
      const trimmed = line.trim()
      return trimmed !== "position: -webkit-sticky;" && trimmed !== "overflow-wrap: break-word;"
    })
    .join("\n")
})

edit("tests/browser.test.ts", (source) =>
  stripBlocks(source, "// iOS13-COMPAT-BEGIN", "// iOS13-COMPAT-END"),
)

const compatFile = path.join(root, "src/compat/ios13.ts")
if (existsSync(compatFile)) {
  rmSync(compatFile)
  console.log("deleted src/compat/ios13.ts")
}
const compatDir = path.join(root, "src/compat")
if (existsSync(compatDir) && readdirSync(compatDir).length === 0) {
  rmdirSync(compatDir)
}

const packageFile = path.join(root, "package.json")
const packageJson = JSON.parse(readFileSync(packageFile, "utf8"))
if (packageJson.scripts && "remove:ios13-compat" in packageJson.scripts) {
  delete packageJson.scripts["remove:ios13-compat"]
  writeFileSync(packageFile, `${JSON.stringify(packageJson, null, 2)}\n`)
  console.log("updated package.json")
}

const scriptFile = path.join(root, "scripts/remove-ios13-compat.mjs")
if (existsSync(scriptFile)) {
  rmSync(scriptFile)
  console.log("deleted scripts/remove-ios13-compat.mjs")
}
const scriptsDir = path.join(root, "scripts")
if (existsSync(scriptsDir) && readdirSync(scriptsDir).length === 0) {
  rmdirSync(scriptsDir)
}

console.log("iOS 13 compatibility removed; mobile-web now builds for ES2022.")

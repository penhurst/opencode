import { createHighlighterCore } from "shiki/core"
import { createJavaScriptRegexEngine } from "shiki/engine/javascript"
// iOS13-COMPAT-BEGIN
import { defaultJavaScriptRegexConstructor } from "shiki/engine/javascript"
// iOS13-COMPAT-END
import bash from "shiki/langs/bash.mjs"
import css from "shiki/langs/css.mjs"
import diff from "shiki/langs/diff.mjs"
import go from "shiki/langs/go.mjs"
import html from "shiki/langs/html.mjs"
import javascript from "shiki/langs/javascript.mjs"
import json from "shiki/langs/json.mjs"
import jsx from "shiki/langs/jsx.mjs"
import markdown from "shiki/langs/markdown.mjs"
import python from "shiki/langs/python.mjs"
import rust from "shiki/langs/rust.mjs"
import shell from "shiki/langs/shell.mjs"
import sql from "shiki/langs/sql.mjs"
import toml from "shiki/langs/toml.mjs"
import tsx from "shiki/langs/tsx.mjs"
import typescript from "shiki/langs/typescript.mjs"
import xml from "shiki/langs/xml.mjs"
import yaml from "shiki/langs/yaml.mjs"
import githubDark from "shiki/themes/github-dark.mjs"
import githubLight from "shiki/themes/github-light.mjs"
import { escapeAttr, escapeHtml } from "./escape"

const THEME_LIGHT = "github-light"
const THEME_DARK = "github-dark"

// iOS13-COMPAT-BEGIN
// Safari 13 lacks the RegExp `d` flag and lookbehind assertions. Use the
// ES2018-compatible Shiki engine there and skip unsupported grammar patterns
// instead of failing the whole highlighter.
const supportsModernRegex = (() => {
  try {
    new RegExp("", "d")
    new RegExp("(?<=a)b")
    return true
  } catch {
    return false
  }
})()

function createRegexEngine() {
  if (supportsModernRegex) return createJavaScriptRegexEngine()
  return createJavaScriptRegexEngine({
    target: "ES2018",
    forgiving: true,
    regexConstructor: (pattern) =>
      defaultJavaScriptRegexConstructor(pattern, { target: "ES2018", hasIndices: false }),
  })
}
// iOS13-COMPAT-END

// Keep the initial grammar set focused on languages commonly produced by coding agents.
// Unsupported languages still receive colored tokenization from the fallback highlighter.
const INITIAL_LANGS = [
  bash,
  css,
  diff,
  go,
  html,
  javascript,
  json,
  jsx,
  markdown,
  python,
  rust,
  shell,
  sql,
  toml,
  tsx,
  typescript,
  xml,
  yaml,
]

const LANG_ALIASES: Record<string, string> = {
  cjs: "javascript",
  console: "bash",
  docker: "dockerfile",
  git: "diff",
  hs: "haskell",
  js: "javascript",
  jsx: "jsx",
  md: "markdown",
  mjs: "javascript",
  patch: "diff",
  plaintext: "text",
  py: "python",
  rb: "ruby",
  rs: "rust",
  sh: "bash",
  shellscript: "bash",
  text: "text",
  ts: "typescript",
  tsx: "tsx",
  txt: "text",
  yml: "yaml",
  zsh: "bash",
}

type CoreHighlighter = Awaited<ReturnType<typeof createHighlighterCore>>

let highlighter: CoreHighlighter | undefined
let loadedLanguages = new Set<string>()
let initializing: Promise<void> | undefined
const htmlCache = new Map<string, string>()
const lineCache = new Map<string, string>()
const HTML_CACHE_LIMIT = 180
const LINE_CACHE_LIMIT = 2500

function cacheSet(cache: Map<string, string>, key: string, value: string, limit: number) {
  if (cache.size >= limit) {
    const oldest = cache.keys().next().value
    if (oldest !== undefined) cache.delete(oldest)
  }
  cache.set(key, value)
}

export function initHighlighter(): Promise<void> {
  if (highlighter) return Promise.resolve()
  if (initializing) return initializing
  initializing = createHighlighterCore({
    themes: [githubLight, githubDark],
    langs: INITIAL_LANGS,
    engine: createRegexEngine(),
  })
    .then((instance) => {
      highlighter = instance
      loadedLanguages = new Set(instance.getLoadedLanguages())
    })
    .catch((error) => {
      // The UI remains usable with the generic colorizer if a grammar fails to load.
      console.error("Failed to initialize Shiki highlighter", error)
    })
    .finally(() => {
      initializing = undefined
    })
  return initializing
}

export function normalizeLanguage(input: string | undefined): string {
  const raw = (input ?? "").trim().split(/\s+/)[0]?.toLowerCase() ?? ""
  return LANG_ALIASES[raw] ?? raw
}

function languageSupported(lang: string): boolean {
  if (!highlighter || !lang || lang === "text") return false
  return loadedLanguages.has(lang)
}

const KEYWORDS = new Set([
  "abstract",
  "as",
  "async",
  "await",
  "break",
  "case",
  "catch",
  "class",
  "const",
  "continue",
  "def",
  "default",
  "delete",
  "do",
  "else",
  "enum",
  "export",
  "extends",
  "false",
  "finally",
  "fn",
  "for",
  "from",
  "function",
  "if",
  "impl",
  "import",
  "in",
  "interface",
  "let",
  "match",
  "mod",
  "mut",
  "new",
  "nil",
  "none",
  "null",
  "of",
  "package",
  "pub",
  "return",
  "self",
  "static",
  "struct",
  "super",
  "switch",
  "this",
  "throw",
  "trait",
  "true",
  "try",
  "type",
  "typeof",
  "undefined",
  "use",
  "var",
  "void",
  "while",
  "with",
  "yield",
])

function genericTokenize(code: string): string {
  const pattern =
    /(\/\/[^\n]*|#[^\n]*|<!--[\s\S]*?-->|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|`(?:\\.|[^`\\])*`|\b\d[\d_]*(?:\.\d+)?\b|\b[A-Za-z_$][\w$]*(?=\s*\()|\b[A-Za-z_$][\w$]*\b|=>|::|->|[{}[\]()<>.,;:+\-*/%=!?&|^~]+|\s+)/g
  let result = ""
  let last = 0
  for (const match of code.matchAll(pattern)) {
    const index = match.index ?? 0
    if (index > last) result += escapeHtml(code.slice(last, index))
    const token = match[0]
    if (token.startsWith("//") || token.startsWith("#") || token.startsWith("<!--")) {
      result += `<span class="tok-comment">${escapeHtml(token)}</span>`
    } else if (
      token.startsWith('"') ||
      token.startsWith("'") ||
      token.startsWith("`")
    ) {
      result += `<span class="tok-string">${escapeHtml(token)}</span>`
    } else if (/^\d/.test(token)) {
      result += `<span class="tok-number">${escapeHtml(token)}</span>`
    } else if (KEYWORDS.has(token.toLowerCase())) {
      result += `<span class="tok-keyword">${escapeHtml(token)}</span>`
    } else if (/^[A-Za-z_$][\w$]*$/.test(token)) {
      const next = code.slice(index + token.length).match(/^\s*\(/)
      result += `<span class="${next ? "tok-function" : "tok-ident"}">${escapeHtml(token)}</span>`
    } else if (/^[{}[\]()<>.,;:+\-*/%=!?&|^~]+$/.test(token)) {
      result += `<span class="tok-punct">${escapeHtml(token)}</span>`
    } else {
      result += escapeHtml(token)
    }
    last = index + token.length
  }
  if (last < code.length) result += escapeHtml(code.slice(last))
  return result
}

function genericCodeHtml(code: string): string {
  return `<pre class="generic-code"><code>${genericTokenize(code)}</code></pre>`
}

export function highlightCode(code: string, requestedLang?: string): string {
  const lang = normalizeLanguage(requestedLang)
  const cacheKey = `${lang}\u0000${code}`
  const cached = htmlCache.get(cacheKey)
  if (cached !== undefined) return cached

  const tooLarge = code.length > 180_000 || code.split("\n").length > 1200
  let inner: string
  if (!tooLarge && languageSupported(lang)) {
    try {
      inner = highlighter!.codeToHtml(code, {
        lang: lang as never,
        themes: { light: THEME_LIGHT, dark: THEME_DARK },
        defaultColor: false,
      })
    } catch {
      inner = genericCodeHtml(code)
    }
  } else {
    inner = genericCodeHtml(code)
  }
  const label = escapeHtml(lang || "text")
  const result = `<div class="code-block" data-language="${escapeAttr(lang || "text")}"><div class="code-toolbar"><span class="code-lang">${label}</span></div>${inner}</div>`
  cacheSet(htmlCache, cacheKey, result, HTML_CACHE_LIMIT)
  return result
}

export function highlightCodeLine(line: string, requestedLang?: string): string {
  const lang = normalizeLanguage(requestedLang)
  const cacheKey = `${lang}\u0000${line}`
  const cached = lineCache.get(cacheKey)
  if (cached !== undefined) return cached

  let result = ""
  if (languageSupported(lang) && line.length <= 2400) {
    try {
      const tokens = highlighter!.codeToTokens(line, {
        lang: lang as never,
        themes: { light: THEME_LIGHT, dark: THEME_DARK },
        defaultColor: false,
      })
      for (const token of tokens.tokens[0] ?? []) {
        const styleValue = token.htmlStyle
          ? Object.entries(token.htmlStyle)
              .map(([key, value]) => `${key}:${value}`)
              .join(";")
          : ""
        const style = styleValue ? ` style="${escapeAttr(styleValue)}"` : ""
        result += `<span class="token"${style}>${escapeHtml(token.content)}</span>`
      }
    } catch {
      result = genericTokenize(line)
    }
  } else {
    result = genericTokenize(line)
  }
  cacheSet(lineCache, cacheKey, result, LINE_CACHE_LIMIT)
  return result
}

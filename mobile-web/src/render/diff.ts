import { escapeAttr, escapeHtml } from "./escape"
import { highlightCodeLine, normalizeLanguage } from "./highlight"

type DiffKind = "file" | "meta" | "hunk" | "add" | "del" | "context" | "note"

type ParsedLine = {
  kind: DiffKind
  raw: string
  text: string
  oldLine?: number
  newLine?: number
  pair?: number
  emphasis?: { start: number; end: number }
}

const EXTENSIONS: Record<string, string> = {
  bash: "bash",
  c: "c",
  cc: "cpp",
  cpp: "cpp",
  cs: "csharp",
  css: "css",
  go: "go",
  h: "c",
  hpp: "cpp",
  html: "html",
  java: "java",
  js: "javascript",
  json: "json",
  jsx: "jsx",
  md: "markdown",
  php: "php",
  py: "python",
  rb: "ruby",
  rs: "rust",
  sh: "bash",
  sql: "sql",
  toml: "toml",
  ts: "typescript",
  tsx: "tsx",
  xml: "xml",
  yaml: "yaml",
  yml: "yaml",
  zsh: "bash",
}

function languageFromPath(path: string): string {
  const clean = path.replace(/^[ab]\//, "").split(/[?#]/)[0] ?? ""
  const ext = clean.includes(".") ? clean.split(".").pop()?.toLowerCase() ?? "" : ""
  return EXTENSIONS[ext] ?? ""
}

export function looksLikeDiff(text: string, lang?: string): boolean {
  if (normalizeLanguage(lang) === "diff") return true
  const normalized = text.replaceAll("\r\n", "\n")
  return (
    /^diff --git /m.test(normalized) ||
    /^@@ -\d+(?:,\d+)? \+\d+(?:,\d+)? @@/m.test(normalized) ||
    (/^--- /m.test(normalized) && /^\+\+\+ /m.test(normalized))
  )
}

function parseHunk(header: string): { oldLine: number; newLine: number } | undefined {
  const match = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/.exec(header)
  if (!match) return undefined
  return { oldLine: Number(match[1]), newLine: Number(match[2]) }
}

function emphasisRange(del: string, add: string): { del?: { start: number; end: number }; add?: { start: number; end: number } } {
  let prefix = 0
  const maxPrefix = Math.min(del.length, add.length)
  while (prefix < maxPrefix && del[prefix] === add[prefix]) prefix += 1
  let suffix = 0
  const maxSuffix = Math.min(del.length - prefix, add.length - prefix)
  while (suffix < maxSuffix && del[del.length - 1 - suffix] === add[add.length - 1 - suffix]) suffix += 1
  const delEnd = del.length - suffix
  const addEnd = add.length - suffix
  if (delEnd <= prefix && addEnd <= prefix) return {}
  return {
    del: delEnd > prefix ? { start: prefix, end: delEnd } : undefined,
    add: addEnd > prefix ? { start: prefix, end: addEnd } : undefined,
  }
}

function parseLines(text: string): { lines: ParsedLine[]; language: string } {
  const rawLines = text.replaceAll("\r\n", "\n").replaceAll("\r", "\n").split("\n")
  if (rawLines.length > 1 && rawLines[rawLines.length - 1] === "") rawLines.pop()

  const lines: ParsedLine[] = []
  let language = ""
  let inHunk = false
  let oldLine = 1
  let newLine = 1

  for (const raw of rawLines) {
    if (raw.startsWith("diff --git ")) {
      const match = / b\/(.+)$/.exec(raw)
      if (match) language = languageFromPath(match[1])
      lines.push({ kind: "file", raw, text: raw })
      inHunk = false
      continue
    }
    if (raw.startsWith("+++ ")) {
      const nextLanguage = languageFromPath(raw.slice(4).trim())
      if (nextLanguage) language = nextLanguage
      lines.push({ kind: "file", raw, text: raw })
      inHunk = false
      continue
    }
    if (raw.startsWith("--- ") || raw.startsWith("index ") || raw.startsWith("new file mode ") || raw.startsWith("deleted file mode ") || raw.startsWith("similarity index ") || raw.startsWith("rename ")) {
      lines.push({ kind: "meta", raw, text: raw })
      inHunk = false
      continue
    }
    const hunk = parseHunk(raw)
    if (hunk) {
      oldLine = hunk.oldLine
      newLine = hunk.newLine
      inHunk = true
      lines.push({ kind: "hunk", raw, text: raw })
      continue
    }
    if (!inHunk) {
      lines.push({ kind: "note", raw, text: raw })
      continue
    }
    if (raw.startsWith("+")) {
      lines.push({ kind: "add", raw, text: raw.slice(1), newLine })
      newLine += 1
    } else if (raw.startsWith("-")) {
      lines.push({ kind: "del", raw, text: raw.slice(1), oldLine })
      oldLine += 1
    } else if (raw.startsWith(" ")) {
      lines.push({ kind: "context", raw, text: raw.slice(1), oldLine, newLine })
      oldLine += 1
      newLine += 1
    } else if (raw.startsWith("\\")) {
      lines.push({ kind: "note", raw, text: raw })
    } else if (raw === "") {
      lines.push({ kind: "context", raw: " ", text: "", oldLine, newLine })
      oldLine += 1
      newLine += 1
    } else {
      lines.push({ kind: "note", raw, text: raw })
    }
  }

  // Pair adjacent blocks of deletions and additions to emphasize changed spans.
  let index = 0
  while (index < lines.length) {
    if (lines[index].kind !== "del") {
      index += 1
      continue
    }
    let delEnd = index
    while (delEnd < lines.length && lines[delEnd].kind === "del") delEnd += 1
    let addEnd = delEnd
    while (addEnd < lines.length && lines[addEnd].kind === "add") addEnd += 1
    if (addEnd > delEnd) {
      const count = Math.min(delEnd - index, addEnd - delEnd)
      for (let offset = 0; offset < count; offset += 1) {
        const del = lines[index + offset]
        const add = lines[delEnd + offset]
        if (!del || !add) continue
        const range = emphasisRange(del.text, add.text)
        del.emphasis = range.del
        add.emphasis = range.add
        del.pair = offset
        add.pair = offset
      }
    }
    index = Math.max(addEnd, index + 1)
  }

  return { lines, language }
}

function renderTokens(text: string, emphasis: { start: number; end: number } | undefined, lang: string): string {
  if (!emphasis || emphasis.start >= emphasis.end) return highlightCodeLine(text, lang)
  const before = text.slice(0, emphasis.start)
  const middle = text.slice(emphasis.start, emphasis.end)
  const after = text.slice(emphasis.end)
  return (
    highlightCodeLine(before, lang) +
    `<mark class="diff-word">${highlightCodeLine(middle, lang)}</mark>` +
    highlightCodeLine(after, lang)
  )
}

export function renderDiff(text: string): string {
  const { lines, language } = parseLines(text)
  const body = lines
    .map((line) => {
      if (line.kind === "file" || line.kind === "meta") {
        return `<div class="diff-line diff-${line.kind}"><span class="diff-text">${escapeHtml(line.raw)}</span></div>`
      }
      if (line.kind === "hunk") {
        return `<div class="diff-line diff-hunk"><span class="diff-text">${escapeHtml(line.raw)}</span></div>`
      }
      if (line.kind === "note") {
        return `<div class="diff-line diff-note"><span class="diff-text">${escapeHtml(line.raw)}</span></div>`
      }
      const sign = line.kind === "add" ? "+" : line.kind === "del" ? "-" : " "
      const oldNum = line.oldLine === undefined ? "" : String(line.oldLine)
      const newNum = line.newLine === undefined ? "" : String(line.newLine)
      const tokens = renderTokens(line.text, line.emphasis, language)
      return `<div class="diff-line diff-${line.kind}"><span class="diff-gutter"><span class="diff-num">${oldNum}</span><span class="diff-num">${newNum}</span></span><span class="diff-sign">${sign}</span><code class="diff-code">${tokens}</code></div>`
    })
    .join("")
  return `<div class="diff-block" data-diff-language="${escapeAttr(language || "text")}"><div class="diff-toolbar"><span class="diff-label">diff</span>${language ? `<span class="diff-lang">${escapeHtml(language)}</span>` : ""}</div><div class="diff-lines">${body}</div></div>`
}

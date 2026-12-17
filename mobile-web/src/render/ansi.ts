import { escapeHtml } from "./escape"

type AnsiState = {
  fg?: string
  bg?: string
  bold: boolean
  dim: boolean
  italic: boolean
  underline: boolean
}

const STANDARD_COLORS: Record<number, string> = {
  30: "ansi-black",
  31: "ansi-red",
  32: "ansi-green",
  33: "ansi-yellow",
  34: "ansi-blue",
  35: "ansi-magenta",
  36: "ansi-cyan",
  37: "ansi-white",
  90: "ansi-bright-black",
  91: "ansi-bright-red",
  92: "ansi-bright-green",
  93: "ansi-bright-yellow",
  94: "ansi-bright-blue",
  95: "ansi-bright-magenta",
  96: "ansi-bright-cyan",
  97: "ansi-bright-white",
}

const STANDARD_BACKGROUNDS: Record<number, string> = {
  40: "ansi-bg-black",
  41: "ansi-bg-red",
  42: "ansi-bg-green",
  43: "ansi-bg-yellow",
  44: "ansi-bg-blue",
  45: "ansi-bg-magenta",
  46: "ansi-bg-cyan",
  47: "ansi-bg-white",
  100: "ansi-bg-bright-black",
  101: "ansi-bg-bright-red",
  102: "ansi-bg-bright-green",
  103: "ansi-bg-bright-yellow",
  104: "ansi-bg-bright-blue",
  105: "ansi-bg-bright-magenta",
  106: "ansi-bg-bright-cyan",
  107: "ansi-bg-bright-white",
}

const ANSI_256: string[] = [
  "#1b1f27",
  "#ff6b72",
  "#6fd38a",
  "#ffd166",
  "#6cb6ff",
  "#d2a8ff",
  "#5ce1e6",
  "#e6edf3",
  "#6e7b8b",
  "#ff8b92",
  "#8be59d",
  "#ffe08a",
  "#87c5ff",
  "#dfb8ff",
  "#7fe8ec",
  "#ffffff",
]

for (let r = 0; r < 6; r += 1) {
  for (let g = 0; g < 6; g += 1) {
    for (let b = 0; b < 6; b += 1) {
      const component = (value: number) => (value === 0 ? 0 : 55 + value * 40)
      ANSI_256.push(`rgb(${component(r)},${component(g)},${component(b)})`)
    }
  }
}
for (let i = 0; i < 24; i += 1) {
  const level = 8 + i * 10
  ANSI_256.push(`rgb(${level},${level},${level})`)
}

export function hasAnsi(text: string): boolean {
  return /\x1b\[[0-9;]*m/.test(text)
}

function color256(index: number): string | undefined {
  if (index >= 0 && index < ANSI_256.length) return ANSI_256[index]
  return undefined
}

function applySgr(state: AnsiState, params: string[]) {
  const values = params.length === 0 ? [0] : params.map((value) => (value === "" ? 0 : Number(value)))
  for (let i = 0; i < values.length; i += 1) {
    const value = values[i]
    if (!Number.isFinite(value)) continue
    if (value === 0) {
      state.fg = undefined
      state.bg = undefined
      state.bold = false
      state.dim = false
      state.italic = false
      state.underline = false
    } else if (value === 1) state.bold = true
    else if (value === 2) state.dim = true
    else if (value === 3) state.italic = true
    else if (value === 4) state.underline = true
    else if (value === 22) {
      state.bold = false
      state.dim = false
    } else if (value === 23) state.italic = false
    else if (value === 24) state.underline = false
    else if (STANDARD_COLORS[value]) state.fg = `var(--${STANDARD_COLORS[value]})`
    else if (value === 39) state.fg = undefined
    else if (STANDARD_BACKGROUNDS[value]) state.bg = `var(--${STANDARD_BACKGROUNDS[value]})`
    else if (value === 49) state.bg = undefined
    else if (value === 38 || value === 48) {
      const isFg = value === 38
      const mode = values[i + 1]
      if (mode === 5) {
        const color = color256(values[i + 2] ?? -1)
        if (color) {
          if (isFg) state.fg = color
          else state.bg = color
        }
        i += 2
      } else if (mode === 2) {
        const r = Math.max(0, Math.min(255, values[i + 2] ?? 0))
        const g = Math.max(0, Math.min(255, values[i + 3] ?? 0))
        const b = Math.max(0, Math.min(255, values[i + 4] ?? 0))
        const color = `rgb(${r},${g},${b})`
        if (isFg) state.fg = color
        else state.bg = color
        i += 4
      }
    }
  }
}

function stateStyle(state: AnsiState): string {
  const styles: string[] = []
  if (state.fg) styles.push(`color:${state.fg}`)
  if (state.bg) styles.push(`background-color:${state.bg}`)
  if (state.bold) styles.push("font-weight:700")
  if (state.dim) styles.push("opacity:0.72")
  if (state.italic) styles.push("font-style:italic")
  if (state.underline) styles.push("text-decoration:underline")
  return styles.join(";")
}

function isDefaultState(state: AnsiState): boolean {
  return !state.fg && !state.bg && !state.bold && !state.dim && !state.italic && !state.underline
}

export function renderAnsi(input: string): string {
  const text = input
    .replaceAll("\r\n", "\n")
    .split("\n")
    .map((line) => (line.includes("\r") ? line.slice(line.lastIndexOf("\r") + 1) : line))
    .join("\n")
  const state: AnsiState = { bold: false, dim: false, italic: false, underline: false }
  let html = ""
  let buffer = ""
  const flush = () => {
    if (!buffer) return
    const style = stateStyle(state)
    const escaped = escapeHtml(buffer)
    html += style ? `<span class="ansi" style="${escapeHtml(style)}">${escaped}</span>` : escaped
    buffer = ""
  }
  const pattern = /\x1b\[([0-9;]*)m/g
  let last = 0
  for (const match of text.matchAll(pattern)) {
    const index = match.index ?? 0
    buffer += text.slice(last, index)
    flush()
    applySgr(state, match[1]?.split(";") ?? [])
    last = index + match[0].length
  }
  buffer += text.slice(last)
  flush()
  if (isDefaultState(state)) {
    return `<pre class="ansi-output">${html}</pre>`
  }
  return `<pre class="ansi-output">${html}</pre>`
}

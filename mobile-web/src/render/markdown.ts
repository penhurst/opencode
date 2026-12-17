import DOMPurify from "dompurify"
import MarkdownIt from "markdown-it"
import { renderAnsi, hasAnsi } from "./ansi"
import { looksLikeDiff, renderDiff } from "./diff"
import { escapeHtml } from "./escape"
import { highlightCode } from "./highlight"

const md = new MarkdownIt({
  html: false,
  linkify: true,
  breaks: true,
  typographer: false,
})

md.renderer.rules.fence = (tokens, index) => {
  const token = tokens[index]
  const info = token.info.trim()
  const lang = info.split(/\s+/)[0] ?? ""
  if (looksLikeDiff(token.content, lang)) return renderDiff(token.content)
  return highlightCode(token.content, lang)
}

md.renderer.rules.code_block = (tokens, index) => highlightCode(tokens[index].content, "")

const defaultLinkOpen = md.renderer.rules.link_open
md.renderer.rules.link_open = (tokens, index, options, env, self) => {
  const token = tokens[index]
  const href = String(token.attrGet("href") ?? "")
  if (/^https?:\/\//i.test(href)) {
    token.attrSet("target", "_blank")
    token.attrSet("rel", "noopener noreferrer")
  }
  if (defaultLinkOpen) return defaultLinkOpen(tokens, index, options, env, self)
  return self.renderToken(tokens, index, options)
}

export function sanitizeHtml(html: string): string {
  return DOMPurify.sanitize(html, {
    ADD_ATTR: ["target", "rel"],
    FORBID_TAGS: ["script", "style", "iframe", "object", "embed", "form", "input", "button"],
  }) as string
}

export function renderMarkdown(text: string): string {
  if (!text) return ""
  return sanitizeHtml(md.render(text))
}

function tryJson(text: string): string | undefined {
  const trimmed = text.trim()
  if (!trimmed || (trimmed[0] !== "{" && trimmed[0] !== "[")) return undefined
  try {
    const parsed = JSON.parse(trimmed) as unknown
    return highlightCode(JSON.stringify(parsed, null, 2), "json")
  } catch {
    return undefined
  }
}

export function renderToolText(text: string): string {
  if (!text) return ""
  if (hasAnsi(text)) return renderAnsi(text)
  if (looksLikeDiff(text)) return renderDiff(text)
  const json = tryJson(text)
  if (json) return json
  return renderMarkdown(text)
}

export function renderPlain(value: string): string {
  return escapeHtml(value)
}

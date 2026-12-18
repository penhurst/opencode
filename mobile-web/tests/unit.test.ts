import { describe, expect, test } from "bun:test"
import { readFileSync } from "node:fs"
import { SseParser } from "../src/api/events"
import { appendQuery, encodeBasicAuth, normalizeServerUrl } from "../src/api/client"
import { renderAnsi } from "../src/render/ansi"
import { looksLikeDiff, renderDiff } from "../src/render/diff"
import { highlightCode, initHighlighter } from "../src/render/highlight"
import { applyMessageEvent, type StreamIndex } from "../src/state/messageReducer"
import type { AssistantMessage, ServerEvent, SessionMessage } from "../src/types"

describe("API helpers", () => {
  test("normalizes server URLs and encodes UTF-8 Basic Auth", () => {
    expect(normalizeServerUrl("thinkt15.lan:4096/")).toBe("http://thinkt15.lan:4096")
    expect(normalizeServerUrl("https://example.invalid/base/")).toBe("https://example.invalid/base")
    expect(encodeBasicAuth("opencode", "secret")).toBe(`Basic ${btoa("opencode:secret")}`)
    expect(encodeBasicAuth("opencode", "pässwörd")).toStartWith("Basic ")
  })

  test("serializes nested query objects like the upstream client", () => {
    const params = new URLSearchParams()
    appendQuery(params, "location", { directory: "/tmp/project" })
    appendQuery(params, "types", ["a", "b"])
    appendQuery(params, "parentID", null)
    appendQuery(params, "limit", 20)
    expect(params.get("location[directory]")).toBe("/tmp/project")
    expect(params.getAll("types")).toEqual(["a", "b"])
    expect(params.get("parentID")).toBe("null")
    expect(params.get("limit")).toBe("20")
  })
})

describe("SSE parser", () => {
  test("handles comments, CRLF split across chunks, multiline data, and final flush", () => {
    const parser = new SseParser()
    const messages: string[] = []
    const onMessage = (message: { data: string }) => messages.push(message.data)
    parser.push(": heartbeat\n\n", false, onMessage)
    parser.push('data: {"type":"first"}\r', false, onMessage)
    parser.push("\n\r\n", false, onMessage)
    parser.push("data: line one\ndata: line two\n\n", false, onMessage)
    parser.push('data: {"type":"tail"}', true, onMessage)
    expect(messages).toEqual(['{"type":"first"}', "line one\nline two", '{"type":"tail"}'])
  })
})

describe("message reducer", () => {
  const streams: StreamIndex = new Map()
  const event = (type: string, data: unknown, extra: Partial<ServerEvent> = {}): ServerEvent => ({
    id: extra.id ?? `evt_${type.replaceAll(".", "_")}`,
    type,
    created: extra.created ?? 1000,
    data,
    ...extra,
  })

  test("builds assistant text from step and streaming events", () => {
    let messages: SessionMessage[] = []
    messages = applyMessageEvent(
      messages,
      event("session.step.started", {
        sessionID: "ses_test",
        assistantMessageID: "msg_assistant",
        agent: "build",
        model: { providerID: "opencode-go", id: "gpt-test" },
        started: 1000,
      }),
      streams,
    )
    messages = applyMessageEvent(
      messages,
      event("session.text.started", {
        sessionID: "ses_test",
        assistantMessageID: "msg_assistant",
        ordinal: 0,
      }),
      streams,
    )
    const before = messages[0] as AssistantMessage
    messages = applyMessageEvent(
      messages,
      event("session.text.delta", {
        sessionID: "ses_test",
        assistantMessageID: "msg_assistant",
        ordinal: 0,
        delta: "Hello ",
      }),
      streams,
    )
    messages = applyMessageEvent(
      messages,
      event("session.text.delta", {
        sessionID: "ses_test",
        assistantMessageID: "msg_assistant",
        ordinal: 0,
        delta: "world",
      }),
      streams,
    )
    messages = applyMessageEvent(
      messages,
      event("session.text.ended", {
        sessionID: "ses_test",
        assistantMessageID: "msg_assistant",
        ordinal: 0,
        text: "Hello world!",
      }),
      streams,
    )
    const assistant = messages[0] as AssistantMessage
    expect(assistant.content).toEqual([{ type: "text", text: "Hello world!" }])
    // Reducer updates must replace the changed part instead of mutating the previous snapshot.
    expect(before.content).toEqual([{ type: "text", text: "" }])
  })

  test("tracks tool streaming, completion, and authoritative content updates", () => {
    let messages: SessionMessage[] = [
      {
        id: "msg_assistant",
        type: "assistant",
        time: { created: 1000 },
        agent: "build",
        model: { providerID: "opencode-go", id: "gpt-test" },
        content: [],
      },
    ]
    const base = { sessionID: "ses_test", assistantMessageID: "msg_assistant", id: "call_1" }
    messages = applyMessageEvent(
      messages,
      event("session.tool.input.started", { ...base, name: "bash" }),
      streams,
    )
    messages = applyMessageEvent(
      messages,
      event("session.tool.input.delta", { ...base, delta: '{"command":' }),
      streams,
    )
    messages = applyMessageEvent(
      messages,
      event("session.tool.input.ended", { ...base, text: '{"command":"ls"}' }),
      streams,
    )
    messages = applyMessageEvent(
      messages,
      event("session.tool.called", { ...base, input: { command: "ls" }, executed: true }),
      streams,
    )
    messages = applyMessageEvent(
      messages,
      event("session.tool.success", {
        ...base,
        content: [{ type: "text", text: "\u001b[32mok\u001b[0m" }],
        executed: true,
      }),
      streams,
    )
    let assistant = messages[0] as AssistantMessage
    const tool = assistant.content[0]
    expect(tool?.type).toBe("tool")
    if (tool?.type === "tool") {
      expect(tool.state.status).toBe("completed")
      if (tool.state.status === "completed") {
        expect(tool.state.content[0]).toEqual({ type: "text", text: "\u001b[32mok\u001b[0m" })
      }
    }
    messages = applyMessageEvent(
      messages,
      event("session.message.content.updated", {
        sessionID: "ses_test",
        messageID: "msg_assistant",
        content: [{ type: "text", text: "Authoritative text" }],
      }),
      streams,
    )
    assistant = messages[0] as AssistantMessage
    expect(assistant.content).toEqual([{ type: "text", text: "Authoritative text" }])
  })
})

describe("syntax rendering", () => {
  test("highlights known languages with Shiki dual-theme tokens and colored fallback", async () => {
    await initHighlighter()
    const ts = highlightCode("const answer: number = 42\nconsole.log(answer)", "ts")
    expect(ts).toContain("shiki-themes github-light github-dark")
    expect(ts).toContain("--shiki-light")
    expect(ts).toContain("--shiki-dark")
    const unknown = highlightCode("function test() { return 'x' } // note", "unknown-lang")
    expect(unknown).toContain("tok-keyword")
    expect(unknown).toContain("tok-string")
    expect(unknown).toContain("tok-comment")
  })

  test("renders unified diffs with colored additions, deletions, line numbers, and word emphasis", async () => {
    await initHighlighter()
    const diff = [
      "diff --git a/src/demo.ts b/src/demo.ts",
      "--- a/src/demo.ts",
      "+++ b/src/demo.ts",
      "@@ -1,2 +1,2 @@",
      "-const value = oldValue",
      "+const value = newValue",
      " console.log(value)",
    ].join("\n")
    expect(looksLikeDiff(diff)).toBe(true)
    const html = renderDiff(diff)
    expect(html).toContain("diff-add")
    expect(html).toContain("diff-del")
    expect(html).toContain("diff-hunk")
    expect(html).toContain("diff-word")
    expect(html).toContain('data-diff-language="typescript"')
    expect(html).toContain('class="token"')
  })

  test("renders ANSI colors and escapes HTML", () => {
    const html = renderAnsi("\u001b[31mred\u001b[0m \u001b[1;38;2;1;2;3mtrue\u001b[0m <tag>")
    expect(html).toContain("var(--ansi-red)")
    expect(html).toContain("rgb(1,2,3)")
    expect(html).toContain("&lt;tag&gt;")
    expect(html).not.toContain("<tag>")
  })

  test("uses solid surfaces without gradients and a cache-busted favicon URL", () => {
    for (const relative of ["../src/styles.css", "../src/components/icons.tsx", "../public/favicon-mobile.svg"]) {
      const source = readFileSync(new URL(relative, import.meta.url), "utf8").toLowerCase()
      expect(source).not.toContain("gradient")
    }
    const html = readFileSync(new URL("../index.html", import.meta.url), "utf8")
    expect(html).toContain('href="/favicon-mobile.svg"')
    expect(html).not.toContain('href="/favicon.svg"')
  })
})

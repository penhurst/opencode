import { expect, test } from "bun:test"
import { ScrollBoxRenderable, type Renderable } from "@opentui/core"
import type { SessionMessageInfo } from "@opencode/client"
import { createAppFixture } from "./fixture/app"
import { tmpdir } from "./fixture/fixture"
import { directory, json } from "./fixture/tui-client"
import { waitForHighlightedFrame } from "./fixture/frame"

// Regression test for #69372 and opentui#1975: PageUp/PageDown move by the visible
// transcript height minus two overlapping rows (like Vim), and repeated presses at either
// edge must not bank overscroll that swallows a later reverse press.
test("page commands overlap two rows and clamp at transcript edges", async () => {
  await using state = await tmpdir()
  const session = {
    id: "ses_page_scroll",
    title: "Page scroll",
    projectID: "proj_test",
    location: { directory },
    cost: 0,
    tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
    time: { created: 0, updated: 0 },
  }
  const id = (turn: number, role: number) => `msg_${String(turn).padStart(6, "0")}_${role}`
  const messages: SessionMessageInfo[] = Array.from({ length: 20 }, (_, turn) => [
    { type: "user" as const, id: id(turn, 0), text: `Prompt ${turn}`, time: { created: turn * 10 } },
    {
      type: "assistant" as const,
      id: id(turn, 1),
      agent: "build",
      model: { providerID: "fixture", id: "fixture" },
      finish: "stop" as const,
      time: { created: turn * 10 + 1, completed: turn * 10 + 2 },
      content: [{ type: "text" as const, text: `Answer ${turn}` }],
    },
  ]).flat()
  await using app = await createAppFixture({
    width: 100,
    height: 30,
    state: state.path,
    args: { sessionID: session.id },
    config: {
      animations: false,
      tabs: { enabled: false },
      keybinds: {
        "session.page.up": "ctrl+shift+k",
        "session.page.down": "ctrl+shift+j",
        "session.half.page.up": "ctrl+shift+u",
        "session.half.page.down": "ctrl+shift+d",
      },
    },
    fetch: (url) => {
      if (url.pathname === "/api/session") return json({ data: [session], cursor: {} })
      if (url.pathname === `/api/session/${session.id}`) return json({ data: session })
      if (url.pathname === `/api/session/${session.id}/message`)
        return json({ data: messages.toReversed(), cursor: {} })
      if (url.pathname.endsWith("/inbox") || url.pathname.endsWith("/permission")) return json({ data: [] })
    },
  })
  const find = (node: Renderable): ScrollBoxRenderable | undefined =>
    node instanceof ScrollBoxRenderable && node.getRenderable(id(19, 0))
      ? node
      : node.getChildren().map(find).find(Boolean)

  await app.ready
  await waitForHighlightedFrame(app, (frame) => frame.includes("Answer 19"))
  await app.waitForVisualIdle({ quietFrames: 3 })
  const transcript = find(app.renderer.root)
  if (!transcript) throw new Error("Missing transcript")
  const move = async (key: string) => {
    const before = transcript.scrollTop
    app.mockInput.pressKey(key, { ctrl: true, shift: true })
    await app.renderOnce()
    await app.waitForVisualIdle({ quietFrames: 3 })
    return before - transcript.scrollTop
  }
  const viewport = transcript.height
  const page = Math.max(1, Math.floor(viewport) - 2)
  const half = Math.floor(viewport / 2)
  const maximum = () => Math.max(0, transcript.scrollHeight - transcript.viewport.height)
  // The first page-up from the bottom also clears the bottom navigation slack; measure
  // the page and half-page deltas after that initial adjustment.
  await move("k")
  expect(await move("k")).toBe(page)
  expect(await move("j")).toBe(-page)
  expect(await move("u")).toBe(half)
  expect(await move("d")).toBe(-half)

  // Extra PageUp presses at the top must not accumulate as negative overscroll. Press them
  // without rendering between keys, mirroring an idle TUI where a no-op scroll schedules no frame.
  for (let i = 0; i < 20 && transcript.scrollTop > 0; i++) await move("k")
  expect(transcript.scrollTop).toBe(0)
  for (let i = 0; i < 3; i++) app.mockInput.pressKey("k", { ctrl: true, shift: true })
  expect(transcript.scrollTop).toBe(0)
  app.mockInput.pressKey("j", { ctrl: true, shift: true })
  await app.renderOnce()
  await app.waitForVisualIdle({ quietFrames: 3 })
  expect(transcript.scrollTop).toBe(page)

  // The bottom edge must behave the same way: extra PageDown presses are idempotent and
  // the next PageUp moves immediately.
  for (let i = 0; i < 20 && transcript.scrollTop < maximum(); i++) await move("j")
  expect(transcript.scrollTop).toBe(maximum())
  const bottom = transcript.scrollTop
  for (let i = 0; i < 3; i++) app.mockInput.pressKey("j", { ctrl: true, shift: true })
  expect(transcript.scrollTop).toBe(bottom)
  app.mockInput.pressKey("k", { ctrl: true, shift: true })
  await app.renderOnce()
  await app.waitForVisualIdle({ quietFrames: 3 })
  expect(transcript.scrollTop).toBe(bottom - page)
})

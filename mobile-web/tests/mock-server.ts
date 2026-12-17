import { existsSync } from "node:fs"
import path from "node:path"
import type {
  AgentInfo,
  FormInfo,
  ModelInfo,
  ModelRef,
  PermissionRequest,
  ServerEvent,
  SessionInfo,
  SessionMessage,
} from "../src/types"

const DIST = path.resolve(import.meta.dir, "../dist")
const AUTH = `Basic ${btoa("opencode:secret")}`
const DIRECTORY = "/home/test/opencode-project"
const SESSION_ID = "ses_test"

const CSP =
  "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' data: https: blob:; font-src 'self' data:; media-src 'self' data: blob:; connect-src * data: blob:; worker-src 'self' blob:; frame-src 'self' blob:; object-src 'self' blob:"

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", "cache-control": "no-store" },
  })
}

function contentFor(pathname: string): string {
  if (pathname.endsWith(".html")) return "text/html; charset=utf-8"
  if (pathname.endsWith(".js")) return "text/javascript; charset=utf-8"
  if (pathname.endsWith(".css")) return "text/css; charset=utf-8"
  if (pathname.endsWith(".svg")) return "image/svg+xml"
  if (pathname.endsWith(".json")) return "application/json"
  return "application/octet-stream"
}

function richMessages(): SessionMessage[] {
  const created = Date.now() - 60_000
  return [
    {
      id: "msg_user_1",
      type: "user",
      time: { created },
      text: [
        "# Release Checklist",
        "",
        "This paragraph has **strong emphasis**, *italic emphasis*, a [link](https://example.com), and `inlineCode()`.",
        "",
        "> A quoted note.",
        "",
        "- First list item",
        "- Second list item",
        "",
        "1. First ordered item",
        "2. Second ordered item",
        "3. Third ordered item",
        "4. Fourth ordered item",
        "5. Fifth ordered item",
        "6. Sixth ordered item",
        "7. Seventh ordered item",
        "8. Eighth ordered item",
        "9. Ninth ordered item",
        "10. Tenth ordered item",
        "",
        'Escaped HTML attempt: <img src=x onerror="window.__xss=1">',
      ].join("\n"),
    },
    {
      id: "msg_assistant_1",
      type: "assistant",
      time: { created: created + 1000, completed: created + 3000 },
      agent: "build",
      model: { providerID: "opencode-go", id: "gpt-test" },
      content: [
        {
          type: "reasoning",
          text: "Inspecting the renderer and checking **streamed events**.",
          time: { created: created + 1100, completed: created + 1500 },
        },
        {
          type: "text",
          text: [
            "Here is the fix:",
            "",
            "```ts",
            "const answer: number = 42",
            "console.log(answer)",
            "```",
            "",
            "```diff",
            "--- a/src/demo.ts",
            "+++ b/src/demo.ts",
            "@@ -1,2 +1,2 @@",
            "-const value = oldValue",
            "+const value = newValue",
            " console.log(value)",
            "```",
            "",
            "| Name | Value |",
            "| --- | --- |",
            "| color | `#63c5ff` |",
          ].join("\n"),
        },
        {
          type: "tool",
          id: "call_1",
          name: "bash",
          executed: true,
          time: { created: created + 1600, ran: created + 1700, completed: created + 1900 },
          state: {
            status: "completed",
            input: { command: "printf '\\033[32mready\\033[0m'" },
            content: [
              {
                type: "text",
                text: "\u001b[32mready\u001b[0m\n\u001b[31mwarning\u001b[0m\n{\"status\":\"ok\",\"count\":2}",
              },
            ],
          },
        },
      ],
    },
    {
      id: "msg_shell_1",
      type: "shell",
      shellID: "shell_1",
      command: "git status --short",
      status: "exited",
      exit: 0,
      time: { created: created + 3200, completed: created + 3300 },
      output: {
        output: "\u001b[33m M src/demo.ts\u001b[0m",
        cursor: 19,
        size: 19,
        truncated: false,
      },
    },
    {
      id: "msg_user_2",
      type: "user",
      time: { created: created + 4000 },
      text: "Check the workspace status.",
    },
    {
      id: "msg_assistant_2",
      type: "assistant",
      time: { created: created + 4100, completed: created + 4400 },
      agent: "build",
      model: { providerID: "opencode-go", id: "gpt-test" },
      content: [
        {
          type: "reasoning",
          text: "Inspect the working tree before reporting back.",
          time: { created: created + 4150, completed: created + 4250 },
        },
        {
          type: "tool",
          id: "call_2",
          name: "read",
          executed: true,
          time: { created: created + 4300, ran: created + 4320, completed: created + 4380 },
          state: {
            status: "completed",
            input: { filePath: "README.md" },
            content: [{ type: "text", text: "OpenCode downstream build" }],
          },
        },
      ],
    },
    {
      id: "msg_shell_2",
      type: "shell",
      shellID: "shell_2",
      command: "pwd",
      status: "exited",
      exit: 0,
      time: { created: created + 4500, completed: created + 4600 },
      output: {
        output: "\u001b[32m/tmp/project\u001b[0m",
        cursor: 12,
        size: 12,
        truncated: false,
      },
    },
    {
      id: "msg_assistant_3",
      type: "assistant",
      time: { created: created + 4700, completed: created + 4900 },
      agent: "build",
      model: { providerID: "opencode-go", id: "gpt-test" },
      content: [{ type: "text", text: "The workspace is clean." }],
    },
  ]
}

export async function startMockServer() {
  const encoder = new TextEncoder()
  const sseClients = new Set<ReadableStreamDefaultController<Uint8Array>>()
  let session: SessionInfo = {
    id: SESSION_ID,
    projectID: "prj_test",
    title: "Mobile Review Session",
    agent: "build",
    model: { providerID: "opencode-go", id: "gpt-test", variant: "default" },
    location: { directory: DIRECTORY },
    time: { created: Date.now() - 120_000, updated: Date.now() },
    cost: 0,
  }
  const disposableSession: SessionInfo = {
    id: "ses_disposable",
    projectID: "prj_test",
    title: "Disposable Session",
    agent: "build",
    model: { providerID: "opencode-go", id: "gpt-fast" },
    location: { directory: DIRECTORY },
    time: { created: Date.now() - 600_000, updated: Date.now() - 600_000 },
    cost: 0,
  }
  const sessions = new Map<string, SessionInfo>([
    [SESSION_ID, session],
    [disposableSession.id, disposableSession],
  ])
  const updateSession = (next: SessionInfo) => {
    session = next
    sessions.set(next.id, next)
  }
  const messages = richMessages()
  let permissions: PermissionRequest[] = [
    {
      id: "perm_1",
      sessionID: SESSION_ID,
      action: "bash",
      resources: ["rm -rf build/"],
      message: "Allow cleaning the build directory?",
    },
  ]
  let forms: FormInfo[] = [
    {
      id: "form_1",
      sessionID: SESSION_ID,
      title: "Choose target",
      fields: [
        {
          key: "target",
          type: "string",
          title: "Target",
          required: true,
          options: [
            { value: "ipad", label: "iPad Safari" },
            { value: "desktop", label: "Desktop browser" },
          ],
        },
        { key: "confirm", type: "boolean", title: "Continue" },
      ],
    },
  ]
  const agents: AgentInfo[] = [
    { id: "build", name: "Build", description: "Primary coding agent", mode: "primary" },
    { id: "plan", name: "Plan", description: "Planning agent", mode: "primary" },
    { id: "explore", name: "Explore", description: "Subagent", mode: "subagent" },
  ]
  const models: ModelInfo[] = [
    {
      id: "gpt-test",
      providerID: "opencode-go",
      name: "GPT Test",
      enabled: true,
      variants: [{ id: "default" }, { id: "low" }, { id: "high" }, { id: "max" }],
    },
    { id: "gpt-fast", providerID: "opencode-go", name: "GPT Fast", enabled: true },
  ]
  let messageCounter = 1

  function emit(event: ServerEvent) {
    const frame = `data: ${JSON.stringify(event)}\n\n`
    const bytes = encoder.encode(frame)
    for (const client of [...sseClients]) {
      try {
        client.enqueue(bytes)
      } catch {
        sseClients.delete(client)
      }
    }
  }

  const heartbeat = setInterval(() => {
    const bytes = encoder.encode(": heartbeat\n\n")
    for (const client of [...sseClients]) {
      try {
        client.enqueue(bytes)
      } catch {
        sseClients.delete(client)
      }
    }
  }, 10_000)

  const server = Bun.serve({
    port: 0,
    hostname: "127.0.0.1",
    async fetch(request) {
      const url = new URL(request.url)
      const pathname = decodeURIComponent(url.pathname)

      if (pathname.startsWith("/api/")) {
        if (request.headers.get("authorization") !== AUTH) {
          return json({ message: "Authentication required" }, 401)
        }
        if (pathname === "/api/info") {
          return json({
            version: "2.6.1",
            pid: 1234,
            hostname: "mock",
            urls: [url.origin],
            paths: { tmp: "/tmp" },
          })
        }
        if (pathname === "/api/location") {
          return json({
            directory: DIRECTORY,
            project: { id: "prj_test", directory: DIRECTORY, canonical: DIRECTORY },
          })
        }
        if (pathname === "/api/session/active") return json({})
        if (pathname === "/api/session" && request.method === "GET") {
          return json({ data: [...sessions.values()], cursor: {} })
        }
        if (pathname === "/api/session" && request.method === "POST") {
          const body = (await request.json().catch(() => ({}))) as {
            title?: string
            agent?: string
            model?: ModelRef
          }
          const created: SessionInfo = {
            id: `ses_new_${++messageCounter}`,
            projectID: session.projectID,
            title: body.title || "New session",
            agent: body.agent ?? "build",
            model: body.model ?? { providerID: "opencode-go", id: "gpt-fast" },
            location: { directory: DIRECTORY },
            time: { created: Date.now(), updated: Date.now() },
            cost: 0,
          }
          sessions.set(created.id, created)
          return json({ data: created })
        }
        const singleSession = /^\/api\/session\/([^/]+)$/.exec(pathname)
        if (singleSession && request.method === "GET") {
          const found = sessions.get(singleSession[1])
          return found ? json({ data: found }) : json({ message: "Session not found" }, 404)
        }
        if (singleSession && request.method === "DELETE") {
          if (!sessions.has(singleSession[1])) return json({ message: "Session not found" }, 404)
          sessions.delete(singleSession[1])
          return new Response(null, { status: 204 })
        }
        const sessionMessages = /^\/api\/session\/([^/]+)\/message$/.exec(pathname)
        if (sessionMessages && request.method === "GET") {
          return json({
            data: sessionMessages[1] === SESSION_ID ? [...messages].reverse() : [],
            cursor: {},
          })
        }
        const sessionPermissions = /^\/api\/session\/([^/]+)\/permission$/.exec(pathname)
        if (sessionPermissions && request.method === "GET") {
          return json({ data: sessionPermissions[1] === SESSION_ID ? permissions : [] })
        }
        const sessionForms = /^\/api\/session\/([^/]+)\/form$/.exec(pathname)
        if (sessionForms && request.method === "GET") {
          return json({ data: sessionForms[1] === SESSION_ID ? forms : [] })
        }
        if (pathname === `/api/agent` && request.method === "GET") {
          return json({ location: { directory: DIRECTORY }, data: agents })
        }
        if (pathname === `/api/model` && request.method === "GET") {
          return json({ location: { directory: DIRECTORY }, data: models })
        }
        if (pathname === `/api/session/${SESSION_ID}/model` && request.method === "POST") {
          const body = (await request.json()) as { model: ModelRef }
          updateSession({ ...session, model: body.model })
          emit({
            id: `evt_model_${Date.now()}`,
            type: "session.model.selected",
            created: Date.now(),
            data: { sessionID: SESSION_ID, model: body.model },
          })
          return new Response(null, { status: 204 })
        }
        if (pathname === `/api/session/${SESSION_ID}/agent` && request.method === "POST") {
          const body = (await request.json()) as { agent: string }
          updateSession({ ...session, agent: body.agent })
          return new Response(null, { status: 204 })
        }
        if (pathname === `/api/session/${SESSION_ID}/prompt` && request.method === "POST") {
          const body = (await request.json()) as { text: string }
          const now = Date.now()
          const userID = `msg_user_${++messageCounter}`
          messages.push({ id: userID, type: "user", text: body.text, time: { created: now } })
          const assistantID = `msg_assistant_${++messageCounter}`
          const assistant: SessionMessage = {
            id: assistantID,
            type: "assistant",
            agent: session.agent || "build",
            model: session.model || { providerID: "opencode-go", id: "gpt-test" },
            time: { created: now + 10, completed: now + 80 },
            content: [{ type: "text", text: "Streamed reply" }],
          }
          setTimeout(() => {
            const started = Date.now()
            emit({ type: "session.execution.started", created: started, data: { sessionID: SESSION_ID } })
            emit({
              id: `evt_step_${assistantID}`,
              type: "session.step.started",
              created: started,
              data: {
                sessionID: SESSION_ID,
                assistantMessageID: assistantID,
                agent: assistant.agent,
                model: assistant.model,
                started,
              },
            })
            emit({
              type: "session.text.started",
              created: started,
              data: { sessionID: SESSION_ID, assistantMessageID: assistantID, ordinal: 0 },
            })
            emit({
              type: "session.text.delta",
              created: started + 10,
              data: {
                sessionID: SESSION_ID,
                assistantMessageID: assistantID,
                ordinal: 0,
                delta: "Streamed ",
              },
            })
            emit({
              type: "session.text.delta",
              created: started + 20,
              data: {
                sessionID: SESSION_ID,
                assistantMessageID: assistantID,
                ordinal: 0,
                delta: "reply",
              },
            })
            emit({
              type: "session.text.ended",
              created: started + 30,
              data: {
                sessionID: SESSION_ID,
                assistantMessageID: assistantID,
                ordinal: 0,
                text: "Streamed reply",
              },
            })
            messages.push(assistant)
            emit({
              type: "session.execution.succeeded",
              created: started + 40,
              data: { sessionID: SESSION_ID },
            })
          }, 40)
          return json({
            data: {
              id: userID,
              sessionID: SESSION_ID,
              time: { created: now },
              type: "user",
              payload: { text: body.text },
              delivery: "queue",
            },
          })
        }
        if (pathname === `/api/session/${SESSION_ID}/interrupt` && request.method === "POST") {
          emit({
            type: "session.execution.interrupted",
            created: Date.now(),
            data: { sessionID: SESSION_ID, reason: "user" },
          })
          return json({ interrupted: true })
        }
        if (pathname.startsWith(`/api/session/${SESSION_ID}/permission/`) && pathname.endsWith("/reply")) {
          const requestID = pathname.split("/").at(-2)
          permissions = permissions.filter((item) => item.id !== requestID)
          emit({
            type: "permission.replied",
            created: Date.now(),
            data: { sessionID: SESSION_ID, requestID, reply: "once" },
          })
          return new Response(null, { status: 204 })
        }
        if (pathname.startsWith(`/api/session/${SESSION_ID}/form/`) && pathname.endsWith("/reply")) {
          const formID = pathname.split("/").at(-2)
          forms = forms.filter((item) => item.id !== formID)
          return new Response(null, { status: 204 })
        }
        if (pathname.startsWith(`/api/session/${SESSION_ID}/form/`) && request.method === "DELETE") {
          const formID = pathname.split("/").at(-1)
          forms = forms.filter((item) => item.id !== formID)
          return new Response(null, { status: 204 })
        }
        if (pathname === "/api/event") {
          let controllerRef: ReadableStreamDefaultController<Uint8Array> | null = null
          const stream = new ReadableStream<Uint8Array>({
            start(controller) {
              controllerRef = controller
              sseClients.add(controller)
              controller.enqueue(
                encoder.encode(
                  `data: ${JSON.stringify({
                    id: "evt_connected",
                    type: "server.connected",
                    created: Date.now(),
                    data: { stream: "mock" },
                  })}\n\n`,
                ),
              )
            },
            cancel() {
              if (controllerRef) sseClients.delete(controllerRef)
            },
          })
          return new Response(stream, {
            headers: {
              "content-type": "text/event-stream",
              "cache-control": "no-cache",
              connection: "keep-alive",
            },
          })
        }
        return json({ message: "Not found" }, 404)
      }

      let staticPath = pathname === "/" ? "/index.html" : pathname
      let filePath = path.resolve(DIST, `.${staticPath}`)
      if (!filePath.startsWith(DIST) || !existsSync(filePath)) {
        staticPath = "/index.html"
        filePath = path.join(DIST, "index.html")
      }
      if (!existsSync(filePath) || !Bun.file(filePath).size) {
        return new Response("Not found", { status: 404 })
      }
      return new Response(Bun.file(filePath), {
        headers: {
          "content-type": contentFor(staticPath),
          "cache-control": "no-cache",
          "content-security-policy": CSP,
        },
      })
    },
  })

  return {
    url: `http://127.0.0.1:${server.port}`,
    close() {
      clearInterval(heartbeat)
      for (const client of sseClients) {
        try {
          client.close()
        } catch {
          // Stream already closed.
        }
      }
      sseClients.clear()
      server.stop(true)
    },
  }
}

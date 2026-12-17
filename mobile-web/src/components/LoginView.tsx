import { createSignal, Show } from "solid-js"
import { BrandMark } from "./icons"

export type LoginInput = {
  server: string
  username: string
  password: string
}

export function LoginView(props: {
  defaultServer: string
  defaultUsername?: string
  busy: boolean
  error: string | null
  onSubmit: (input: LoginInput) => void | Promise<void>
}) {
  const [server, setServer] = createSignal(props.defaultServer)
  const [username, setUsername] = createSignal(props.defaultUsername ?? "opencode")
  const [password, setPassword] = createSignal("")

  function submit(event: SubmitEvent) {
    event.preventDefault()
    if (props.busy) return
    void props.onSubmit({
      server: server(),
      username: username().trim() || "opencode",
      password: password(),
    })
  }

  return (
    <main class="scroll-page login-page">
      <div class="login-content">
        <div class="login-brand">
          <BrandMark size={56} />
          <div>
            <h1>OpenCode Mobile</h1>
            <p>Connect to your running OpenCode server.</p>
          </div>
        </div>
        <form class="login-form" onSubmit={submit}>
          <label class="field-label" for="login-server">
            Server URL
          </label>
          <input
            id="login-server"
            class="text-input"
            type="url"
            autocomplete="url"
            inputmode="url"
            value={server()}
            onInput={(event) => setServer(event.currentTarget.value)}
            placeholder="http://thinkt15.lan:4096"
            required
          />
          <label class="field-label" for="login-username">
            Username
          </label>
          <input
            id="login-username"
            class="text-input"
            type="text"
            autocomplete="username"
            value={username()}
            onInput={(event) => setUsername(event.currentTarget.value)}
            placeholder="opencode"
          />
          <label class="field-label" for="login-password">
            Password
          </label>
          <input
            id="login-password"
            class="text-input"
            type="password"
            autocomplete="current-password"
            value={password()}
            onInput={(event) => setPassword(event.currentTarget.value)}
            placeholder="OpenCode server password"
            required
          />
          <Show when={props.error}>
            <div class="form-error" role="alert">
              {props.error}
            </div>
          </Show>
          <button class="primary-button" type="submit" disabled={props.busy}>
            {props.busy ? "Connecting…" : "Sign in"}
          </button>
        </form>
        <p class="login-hint">
          OpenCode uses HTTP Basic Auth. Credentials are stored on this device after a successful sign-in and sent
          directly to the server. Use this page only on a trusted network.
        </p>
      </div>
    </main>
  )
}

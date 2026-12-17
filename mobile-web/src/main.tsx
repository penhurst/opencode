import { render } from "solid-js/web"
import App from "./app"
import { initHighlighter } from "./render/highlight"
import { installRouter } from "./state/router"
import "./styles.css"

function syncViewport() {
  const viewport = window.visualViewport
  const update = () => {
    const height = viewport?.height ?? window.innerHeight
    document.documentElement.style.setProperty("--app-height", `${Math.round(height)}px`)
  }
  viewport?.addEventListener("resize", update)
  viewport?.addEventListener("scroll", update)
  window.addEventListener("resize", update)
  window.addEventListener("orientationchange", () => window.setTimeout(update, 80))
  update()
}

installRouter()
syncViewport()
void initHighlighter()

render(() => <App />, document.getElementById("root")!)

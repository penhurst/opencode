// iOS13-COMPAT-BEGIN
import "./compat/ios13"
// iOS13-COMPAT-END
import { render } from "solid-js/web"
import App from "./app"
import { initHighlighter } from "./render/highlight"
import { installRouter } from "./state/router"
import "./styles.css"

// Use the document scroller and CSS viewport units for layout. Mirroring
// visualViewport height into CSS makes pinch zoom trigger layout work, and
// nested scroll containers disable Safari's status-bar tap-to-top behavior.
installRouter()
void initHighlighter()

render(() => <App />, document.getElementById("root")!)

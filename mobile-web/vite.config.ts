import { defineConfig } from "vite"
import solid from "vite-plugin-solid"

export default defineConfig({
  plugins: [solid()],
  build: {
    // iOS13-COMPAT-BEGIN
    // iOS 13 Safari cannot parse ES2022 syntax such as private fields and
    // logical assignment. ES2019 keeps the bundle parseable for older Safari.
    target: "es2019",
    // iOS13-COMPAT-END
    sourcemap: false,
    chunkSizeWarningLimit: 2000,
  },
})

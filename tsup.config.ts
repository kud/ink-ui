import { defineConfig } from "tsup"

export default defineConfig({
  entry: ["src/index.ts", "src/timeline.ts"],
  format: ["esm"],
  dts: true,
  clean: true,
  target: "node22",
  treeshake: true,
})

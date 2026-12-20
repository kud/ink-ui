import { describe, it, expect, afterEach } from "vitest"
import { spawnSync } from "node:child_process"
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { fileURLToPath } from "node:url"

const script = fileURLToPath(
  new URL("../scripts/check-spec-first.mjs", import.meta.url),
)

const roots: string[] = []

type Fixture = {
  index: string
  components?: string[]
  allowlist?: string[]
  spec?: string
  version?: string
  subpaths?: string[]
}

const fixture = ({
  index,
  components = ["pill"],
  allowlist,
  spec = "0.2.0",
  version = "v0.2.0",
  subpaths = [],
}: Fixture) => {
  const root = mkdtempSync(join(tmpdir(), "spec-first-"))
  roots.push(root)
  mkdirSync(join(root, "src"))
  mkdirSync(join(root, "tests/spec"), { recursive: true })
  writeFileSync(join(root, "src/index.ts"), index)
  const exports = Object.fromEntries(
    [".", ...subpaths.map((name) => `./${name}`)].map((key) => [key, {}]),
  )
  writeFileSync(join(root, "package.json"), JSON.stringify({ exports }))
  writeFileSync(join(root, "tests/spec/VERSION"), `${version}\n`)
  writeFileSync(
    join(root, "tests/spec/implementations.json"),
    JSON.stringify({ spec, implementations: { "ink-ui": { components } } }),
  )
  if (allowlist)
    writeFileSync(
      join(root, "spec-allowlist.txt"),
      `# legacy\n${allowlist.join("\n")}\n`,
    )
  return root
}

const check = (root?: string) => {
  const result = spawnSync(
    process.execPath,
    root ? [script, "--root", root] : [script],
    { encoding: "utf8" },
  )
  return { code: result.status, out: result.stdout + result.stderr }
}

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true })
})

describe("check-spec-first", () => {
  it("passes on this repository", () => {
    const { code, out } = check()
    expect(out).toContain("Spec first:")
    expect(code).toBe(0)
  })

  it("passes when every component is specified or allowlisted", () => {
    const root = fixture({
      index: [
        `export { Pill, pillWidth } from "./pill.js"`,
        `export { StatusMessage } from "./status-message.js"`,
        `export type { PillVariant } from "./pill.js"`,
        `export { PAGE_CHROME, useTabs } from "./page.js"`,
      ].join("\n"),
      allowlist: ["StatusMessage"],
    })
    expect(check(root).code).toBe(0)
  })

  it("names an exported component with no spec entry", () => {
    const root = fixture({
      index: `export { Pill } from "./pill.js"\nexport { Toast } from "./toast.js"`,
    })
    const { code, out } = check(root)
    expect(code).toBe(1)
    expect(out).toContain("Toast (spec id: toast)")
    expect(out).toContain("kud/cli-design-system first")
  })

  it("maps PascalCase names to kebab-case spec ids", () => {
    const root = fixture({
      index: `export {\n  KeyValue,\n  Pill,\n} from "./x.js"`,
      components: ["pill", "key-value"],
    })
    expect(check(root).code).toBe(0)
  })

  it("counts a subpath export as a component", () => {
    const root = fixture({
      index: `export { Pill } from "./pill.js"`,
      subpaths: ["timeline"],
    })
    const { code, out } = check(root)
    expect(code).toBe(1)
    expect(out).toContain("timeline (spec id: timeline)")
  })

  it("fails when an allowlisted component is now specified", () => {
    const root = fixture({
      index: `export { Pill } from "./pill.js"`,
      allowlist: ["Pill"],
    })
    const { code, out } = check(root)
    expect(code).toBe(1)
    expect(out).toMatch(/Specified at v0\.2\.0[\s\S]*Pill[\s\S]*Remove it/)
  })

  it("fails when an allowlisted component is no longer exported", () => {
    const root = fixture({
      index: `export { Pill } from "./pill.js"`,
      allowlist: ["Toast"],
    })
    const { code, out } = check(root)
    expect(code).toBe(1)
    expect(out).toMatch(/No longer exported[\s\S]*Toast/)
  })

  it("fails when the vendored spec and the recorded tag disagree", () => {
    const root = fixture({
      index: `export { Pill } from "./pill.js"`,
      version: "v0.4.0",
    })
    const { code, out } = check(root)
    expect(code).toBe(1)
    expect(out).toContain("records v0.4.0")
  })
})

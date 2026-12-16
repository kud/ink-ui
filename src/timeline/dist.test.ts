// Guards the reason `@kud/ink-ui/timeline` exists: a piped run loads neither
// Ink nor React. It is checked on the built entry, because one stray import or
// one shared chunk is enough to break it without a type error or a red test.
import { execFileSync, spawnSync } from "node:child_process"
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { fileURLToPath, pathToFileURL } from "node:url"
import { afterAll, beforeAll, describe, expect, it } from "vitest"

const root = fileURLToPath(new URL("../../", import.meta.url))
// Inside node_modules, so the built files still find the dependencies.
const out = join(root, "node_modules/.cache/timeline-dist")
const scratch = mkdtempSync(join(tmpdir(), "timeline-"))

const run = (
  name: string,
  source: string,
  env: Record<string, string> = {},
) => {
  const hooks = join(scratch, "no-ink.mjs")
  writeFileSync(
    hooks,
    `import { registerHooks } from "node:module"
registerHooks({
  resolve(specifier, context, next) {
    if (/^(ink|react|react-.*)(\\/|$)/.test(specifier)) {
      process.stderr.write("LOADED " + specifier + "\\n")
      throw new Error("not installed: " + specifier)
    }
    return next(specifier, context)
  },
})`,
  )
  const file = join(scratch, `${name}.mjs`)
  const entry = pathToFileURL(join(out, "timeline.js")).href
  writeFileSync(
    file,
    `import { createTimeline } from ${JSON.stringify(entry)}\n${source}`,
  )
  return spawnSync(
    process.execPath,
    ["--import", pathToFileURL(hooks).href, file],
    {
      encoding: "utf8",
      env: {
        PATH: process.env["PATH"],
        LANG: "en_GB.UTF-8",
        TERM: "xterm-256color",
        ...env,
      },
    },
  )
}

const RELEASE = `
const t = createTimeline({ title: "Release 1.4.0", steps: ["Check", "Build", "Publish"] })
await t.step("Check", () => {}, { detail: "212 tests" })
await t.step("Build", () => new Promise((r) => setTimeout(r, 300)), { detail: "4s" })
const ok = await t.confirm("Publish 1.4.0?")
await t.end("skipped", "Nothing was published. Re-run with --yes.")
process.stderr.write("answer " + ok)
`

describe("the built entry, with Ink and React not installed", () => {
  beforeAll(() => {
    execFileSync(
      process.execPath,
      [
        join(root, "node_modules/tsup/dist/cli-default.js"),
        "--no-dts",
        "--out-dir",
        out,
      ],
      { cwd: root, stdio: "pipe" },
    )
  }, 60_000)

  afterAll(() => rmSync(scratch, { recursive: true, force: true }))

  it("runs piped without asking for either", () => {
    const result = run("piped", RELEASE)
    expect(result.stderr).toBe("answer false")
    expect(result.stdout).toBe(
      readFileSync(new URL("./fixtures/piped.txt", import.meta.url), "utf8"),
    )
    expect(result.status).toBe(0)
  })

  it("falls back to plain lines in a terminal, and takes the question as a no", () => {
    const result = run(
      "terminal",
      `process.stdout.isTTY = true\nprocess.stdin.isTTY = true\n${RELEASE}`,
      { NO_COLOR: "1" },
    )
    expect(result.stderr).toContain("LOADED")
    expect(result.stderr).toContain("answer false")
    expect(result.stdout).toContain(
      "✓  done       Build · 4s\n│\n-  no answer  Publish 1.4.0? could not ask\n│\n-  not run    Publish\n",
    )
    expect(result.status).toBe(0)
  })
})

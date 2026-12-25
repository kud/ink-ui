// The keyboard changes hands between the live line, the question and other
// programs, and only a real terminal shows when it is not handed over: the fake
// ones in `timeline.test.ts` passed while these two runs hung or quit.
import { spawn } from "node:child_process"
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { fileURLToPath, pathToFileURL } from "node:url"
import { afterAll, describe, expect, it } from "vitest"
import { stripEscapes } from "./lines.js"

const root = fileURLToPath(new URL("../../", import.meta.url))
const scratch = mkdtempSync(join(tmpdir(), "timeline-pty-"))
afterAll(() => rmSync(scratch, { recursive: true, force: true }))

type TerminalOptions = {
  cols?: number
  rows?: number
  piped?: boolean
  endPattern?: RegExp
}

/** Run a program in a pseudo-terminal, typing each answer when its cue shows. */
const inTerminal = (
  name: string,
  source: string,
  answers: [string, string][],
  {
    cols,
    rows,
    piped = false,
    endPattern = /(ublished|ommitted|changed|characters|Over)\./,
  }: TerminalOptions = {},
) => {
  const file = join(scratch, `${name}.mts`)
  const entry = pathToFileURL(join(root, "src/timeline.ts")).href
  writeFileSync(
    file,
    `import { createTimeline } from ${JSON.stringify(entry)}\n${source}`,
  )
  const nodeCommand = [process.execPath, "--import", "tsx", file]
    .map((part) => `'${part}'`)
    .join(" ")
  const sttyParts = [
    rows !== undefined ? `rows ${rows}` : "",
    cols !== undefined ? `cols ${cols}` : "",
  ].filter(Boolean)
  const inner = sttyParts.length
    ? `stty ${sttyParts.join(" ")}; exec ${nodeCommand}`
    : nodeCommand
  const script =
    process.platform === "darwin"
      ? `script -q /dev/null sh -c "${inner}"`
      : `script -qec "${inner}" /dev/null`
  // `script` refuses the socket Node gives a child as input, so cat makes it a pipe.
  const shellCommand = piped ? nodeCommand : `cat | ${script}`
  const child = spawn("sh", ["-c", shellCommand], {
    cwd: root,
    detached: true,
    env: {
      ...process.env,
      CI: "",
      TERM: "xterm-256color",
      LANG: "en_GB.UTF-8",
    },
  })
  if (piped) child.stdin.end()
  return new Promise<string>((resolve, reject) => {
    let seen = ""
    const waiting = [...answers]
    const timer = setTimeout(() => {
      process.kill(-child.pid!, "SIGKILL")
      reject(new Error(`still running after 15 s:\n${stripEscapes(seen)}`))
    }, 15_000)
    child.on("error", reject)
    child.stdout.on("data", (chunk: Buffer) => {
      seen += String(chunk)
      // The ending is out: let cat finish too.
      if (!piped && endPattern.test(seen)) child.stdin.end()
      const next = waiting[0]
      if (!next || !stripEscapes(seen).includes(next[0])) return
      waiting.shift()
      setTimeout(() => child.stdin.write(next[1]), 300)
    })
    child.on("close", () => {
      clearTimeout(timer)
      resolve(stripEscapes(seen).replace(/ {20,}\r|\r/g, ""))
    })
  })
}

const LIVE = "() => new Promise((resolve) => setTimeout(resolve, 600))"

const LONG_STEPS = JSON.stringify([
  "check:Check",
  "build:Build",
  "sign:Sign",
  "tag:Tag",
  "publish:Publish",
  "notes:Write the notes",
  "post:Post",
])

describe.skipIf(
  !["/usr/bin/script", "/bin/script"].some((path) => existsSync(path)),
)("in a real terminal", () => {
  it("asks straight after a live step, and hears the answer", async () => {
    const seen = await inTerminal(
      "question",
      `const t = createTimeline({ title: "Release" })
await t.step("Build", ${LIVE})
const yes = await t.confirm("Publish?")
await t.step("Publish", ${LIVE})
await t.end("done", yes ? "Published." : "Not published.")`,
      [["(y/N)", "y"]],
    )
    expect(seen).toContain("Publish? yes")
    expect(seen).toContain("✓  done       Published.")
  }, 20_000)

  it("hands the keyboard to another program after a live step", async () => {
    const seen = await inTerminal(
      "passphrase",
      `import { spawn } from "node:child_process"
const t = createTimeline({ title: "Commit" })
await t.step("Model", ${LIVE})
await t.step("Sign", () => new Promise((resolve) => {
  const ask = 'printf "Passphrase: "; stty -echo; read -r p </dev/tty; stty echo; echo; echo "length \${#p}"'
  spawn("sh", ["-c", ask], { stdio: "inherit" }).on("close", resolve)
}), { terminal: true })
await t.step("Push", ${LIVE})
await t.end("done", "Committed.")`,
      [["Passphrase: ", "hunter22\r"]],
    )
    expect(seen).toContain("length 8\n│\n✓  done       Sign\n")
    expect(seen).toContain("✓  done       Committed.")
  }, 20_000)

  it("turns echo back on after a program killed at a hidden prompt", async () => {
    const seen = await inTerminal(
      "killed",
      `import { spawn, spawnSync } from "node:child_process"
const t = createTimeline({ title: "Commit" })
await t.step("Sign", () => new Promise((resolve) => {
  const ask = "stty -echo; kill -9 $$"
  spawn("sh", ["-c", ask], { stdio: "inherit" }).on("close", resolve)
}), { terminal: true })
await t.step("Push", ${LIVE})
const { stdout } = spawnSync("stty", ["-a"], { stdio: ["inherit", "pipe", "inherit"], encoding: "utf8" })
t.raw(/(^|\\s)-echo(\\s|;|$)/.test(stdout) ? "echo is off" : "echo is on")
await t.end("done", "Committed.")`,
      [],
    )
    expect(seen).toContain("echo is on")
  }, 20_000)

  it("draws the tail under a running step and under a question with 'and N more'", async () => {
    const seen = await inTerminal(
      "tail-long",
      `const t = createTimeline({ title: "Release 1.4.0", steps: ${LONG_STEPS} })
await t.step("Checked", () => new Promise((resolve) => setTimeout(resolve, 1500)), { id: "check" })
await t.confirm("Go on?")
await t.end("skipped", "Nothing was published.")`,
      [["(y/N)", "n"]],
      { rows: 24, cols: 80 },
    )
    expect(seen).toContain("running    Checked")
    expect(seen).toContain("○             Build")
    expect(seen).toContain("○             Publish")
    expect(seen).toContain("○             and 2 more")
    expect(seen).toContain("◇  answered   Go on? no")
  }, 20_000)

  it("cuts tail rows to one line in a narrow terminal", async () => {
    const seen = await inTerminal(
      "tail-narrow",
      `const t = createTimeline({ title: "Release", steps: ["check:Check", "long:A very long pending step label"] })
await t.step("Checked", () => {}, { id: "check" })
await t.confirm("Go?")
await t.end("skipped", "Over.")`,
      [["(y/N)", "n"]],
      { rows: 24, cols: 24 },
    )
    expect(seen).toContain("○             A very lo…")
  }, 20_000)

  it("hides the tail under 12 rows and in a pipe, and shows it from 12 rows", async () => {
    const program = `const t = createTimeline({ title: "Release", steps: ${LONG_STEPS} })
await t.step("Checked", () => {}, { id: "check" })
await t.confirm("Go?")
await t.end("skipped", "Over.")`

    const short = await inTerminal("tail-11", program, [["(y/N)", "n"]], {
      rows: 11,
      cols: 80,
    })
    expect(short).not.toContain("○")

    const tall = await inTerminal("tail-12", program, [["(y/N)", "n"]], {
      rows: 12,
      cols: 80,
    })
    expect(tall).toContain("○             Build")

    const piped = await inTerminal("tail-piped", program, [], { piped: true })
    expect(piped).not.toContain("○")
  }, 20_000)

  it("reads a secret on the rail without echoing, and handles Ctrl-C and closed input", async () => {
    const answered = await inTerminal(
      "secret-ok",
      `const t = createTimeline({ title: "Replace GITHUB_TOKEN", steps: ["keepass:Open KeePass", "paste:Paste it here", "test:Test it"] })
let pw
for (const triesLeft of [2, 1]) {
  pw = await t.secret("KeePass password (hidden)", { id: "keepass" })
  if (pw === "rightone") break
  t.note("That did not open it. " + triesLeft + " tries left.")
}
await t.step("Opened KeePass", () => {}, { id: "keepass" })
await t.end("done", "Unlocked, " + (pw?.length ?? 0) + " characters.")`,
      [
        ["(hidden)", "wrongone\r"],
        ["tries left.", "rightone\r"],
      ],
      { rows: 24, cols: 80 },
    )
    expect(answered).toContain("◆  your turn  KeePass password (hidden)")
    expect(answered).toContain("○             Paste it here")
    expect(answered).toContain("✓  done       Unlocked, 8 characters.")
    expect(answered).not.toContain("wrongone")
    expect(answered).not.toContain("rightone")

    const interrupted = await inTerminal(
      "secret-ctrlc",
      `const t = createTimeline({ title: "Replace GITHUB_TOKEN", steps: ["keepass:Open KeePass"] })
await t.secret("KeePass password (hidden)", { id: "keepass" })
await t.end("stopped", "Nothing changed.")`,
      [["(hidden)", "\u0003"]],
      { rows: 24, cols: 80 },
    )
    expect(interrupted).toContain(
      "-  no answer  KeePass password (hidden) interrupted",
    )

    const closed = await inTerminal(
      "secret-eof",
      `const t = createTimeline({ title: "Replace GITHUB_TOKEN", steps: ["keepass:Open KeePass"] })
await t.secret("KeePass password (hidden)", { id: "keepass" })
await t.end("skipped", "Nothing changed.")`,
      [["(hidden)", "\u0004"]],
      { rows: 24, cols: 80 },
    )
    expect(closed).toContain("-  no answer  KeePass password (hidden) no input")
  }, 30_000)
})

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

/** Run a program in a pseudo-terminal, typing each answer when its cue shows. */
const inTerminal = (
  name: string,
  source: string,
  answers: [string, string][],
) => {
  const file = join(scratch, `${name}.mts`)
  const entry = pathToFileURL(join(root, "src/timeline.ts")).href
  writeFileSync(
    file,
    `import { createTimeline } from ${JSON.stringify(entry)}\n${source}`,
  )
  const command = [process.execPath, "--import", "tsx", file]
    .map((part) => `'${part}'`)
    .join(" ")
  const script =
    process.platform === "darwin"
      ? `script -q /dev/null ${command}`
      : `script -qec "${command}" /dev/null`
  // `script` refuses the socket Node gives a child as input, so cat makes it a pipe.
  const child = spawn("sh", ["-c", `cat | ${script}`], {
    cwd: root,
    detached: true,
    env: {
      ...process.env,
      CI: "",
      TERM: "xterm-256color",
      LANG: "en_GB.UTF-8",
    },
  })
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
      if (/(ublished|ommitted)\./.test(seen)) child.stdin.end()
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
})

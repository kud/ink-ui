// Every test here drives the real timeline, Ink included, against a terminal
// emulator, and compares the screen that is left with the fixtures shared with
// kud/shui. What is on screen while it runs is checked separately.
import { Console } from "node:console"
import { EventEmitter } from "node:events"
import { readFileSync } from "node:fs"
import { setTimeout as wait } from "node:timers/promises"
import xterm from "@xterm/headless"
import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest"
import { createTheme } from "../theme/theme.js"
import { createTimeline, TimelineInterruptedError } from "./create-timeline.js"
import type { Timeline } from "./create-timeline.js"

const fixture = (name: string): string =>
  readFileSync(new URL(`./fixtures/${name}.txt`, import.meta.url), "utf8")

const CTRL_C = "\u0003"
const CTRL_D = "\u0004"
const ENTER = "\r"
/** Long enough for the live line to load and draw. */
const LASTING = 400

class Screen extends EventEmitter {
  isTTY = true
  raw = ""
  rows = 30
  private terminal
  constructor(public columns: number | undefined) {
    super()
    this.terminal = new xterm.Terminal({
      cols: columns || 80,
      rows: 30,
      convertEol: true,
      allowProposedApi: true,
    })
  }
  write = (chunk: string | Uint8Array, ...rest: unknown[]) => {
    this.raw += String(chunk)
    const done = rest.find((value) => typeof value === "function") as
      (() => void) | undefined
    this.terminal.write(chunk, done)
    return true
  }
  resize(columns: number) {
    this.columns = columns
    this.terminal.resize(columns, 30)
    this.emit("resize")
  }
  async text(): Promise<string> {
    await new Promise<void>((resolve) => this.terminal.write("", resolve))
    const buffer = this.terminal.buffer.active
    const lines: string[] = []
    for (let i = 0; i < buffer.length; i++) {
      const line = buffer.getLine(i)!
      const value = line.translateToString(true)
      if (line.isWrapped) lines[lines.length - 1] += value
      else lines.push(value)
    }
    return `${lines.join("\n").trimEnd()}\n`
  }
  get cursorHidden() {
    return (
      this.raw.lastIndexOf("\u001B[?25l") > this.raw.lastIndexOf("\u001B[?25h")
    )
  }
}

class Keyboard extends EventEmitter {
  isTTY = true
  isRaw = false
  paused = false
  private queue: string[] = []
  setRawMode(on: boolean) {
    this.isRaw = on
    return this
  }
  setEncoding() {
    return this
  }
  ref() {
    return this
  }
  unref() {
    return this
  }
  resume() {
    return this
  }
  pause() {
    this.paused = true
    return this
  }
  read() {
    return this.queue.shift() ?? null
  }
  // Like a terminal, hand over what was already typed once somebody listens.
  override on(event: string, listener: (...args: unknown[]) => void) {
    super.on(event, listener)
    if (event === "readable" && this.queue.length)
      setImmediate(() => this.emit("readable"))
    return this
  }
  override addListener(event: string, listener: (...args: unknown[]) => void) {
    return this.on(event, listener)
  }
  press(key: string) {
    this.queue.push(key)
    this.emit("readable")
  }
}

const open = (
  options: {
    columns?: number | undefined
    title?: string
    steps?: string[]
    ascii?: boolean
    piped?: boolean
  } = {},
) => {
  const stdout = new Screen("columns" in options ? options.columns : 80)
  const stdin = new Keyboard()
  if (options.piped) {
    stdout.isTTY = false
    stdin.isTTY = false
  }
  const timeline = createTimeline({
    title: options.title ?? "Release 1.4.0",
    steps: options.steps ?? ["Check", "Build", "Publish"],
    stdin: stdin as unknown as NodeJS.ReadStream,
    stdout: stdout as unknown as NodeJS.WriteStream,
    ...(options.ascii ? { theme: createTheme({ icons: "ascii" }) } : {}),
  })
  return { timeline, stdin, stdout }
}

/** The release every fixture but `notes` describes. */
const release = async (
  timeline: Timeline,
  {
    build = () => {},
    hint = "",
  }: { build?: () => unknown; hint?: string } = {},
) => {
  try {
    await timeline.step("Check", () => {}, { detail: "212 tests" })
    await timeline.step("Build", build, { detail: "4s" })
    if (await timeline.confirm("Publish 1.4.0?")) {
      await timeline.step("Publish", () => {})
      await timeline.end("done", "1.4.0 is published.")
    } else {
      const state = timeline.signal.aborted ? "stopped" : "skipped"
      await timeline.end(state, `Nothing was published.${hint}`)
    }
  } catch {
    await timeline.end("stopped", "Nothing was published.")
  }
}

const untilAsked = async (stdout: Screen, question = "Publish 1.4.0?") => {
  await vi.waitFor(
    async () => expect(await stdout.text()).toContain(`${question} (`),
    4000,
  )
  await wait(100)
}

// Vitest swaps the console for one without the constructor Ink patches with.
// @types/node 26 declares `console.Console` read-only, so restore it through a
// writable view of the same object.
beforeAll(() => {
  const patchable = console as { Console?: typeof Console }
  patchable.Console ??= Console
})

/** The timeline's own handlers: Ink keeps one that only restores the cursor. */
const listening = () =>
  process
    .listeners("SIGINT")
    .filter((listener) => listener.name === "interrupt").length

beforeEach(() => {
  vi.stubEnv("CI", "")
  vi.stubEnv("TERM", "xterm-256color")
  vi.stubEnv("LANG", "en_GB.UTF-8")
  vi.stubEnv("NO_COLOR", undefined)
  vi.stubEnv("FORCE_COLOR", undefined)
  vi.stubEnv("INK_SCREEN_READER", undefined)
})

afterEach(() => {
  vi.unstubAllEnvs()
  process.exitCode = undefined
  expect(listening()).toBe(0)
})

describe("the shared fixtures", () => {
  const answered = async (
    key: string,
    options: Parameters<typeof open>[0] = {},
  ) => {
    const { timeline, stdin, stdout } = open(options)
    const run = release(timeline)
    await untilAsked(stdout)
    stdin.press(key)
    await run
    expect(stdout.cursorHidden).toBe(false)
    expect(stdin.isRaw).toBe(false)
    return stdout.text()
  }

  it("normal", async () => {
    expect(await answered("y")).toBe(fixture("normal"))
    expect(await answered("Y")).toBe(fixture("normal"))
  })

  it("ascii", async () => {
    expect(await answered("y", { ascii: true })).toBe(fixture("ascii"))
  })

  it("declined, by n and by Enter", async () => {
    expect(await answered("n")).toBe(fixture("declined"))
    expect(await answered(ENTER)).toBe(fixture("declined"))
  })

  it("failed", async () => {
    const { timeline, stdout } = open({ columns: 40 })
    await release(timeline, {
      build: async () => {
        await wait(LASTING)
        throw new Error("exit 1\nsrc/index.ts: missing export")
      },
    })
    expect(await stdout.text()).toBe(fixture("failed"))
  })

  it("interrupted during a step", async () => {
    const { timeline, stdin, stdout } = open()
    const run = release(timeline, { build: () => wait(5000) })
    await vi.waitFor(
      async () => expect(await stdout.text()).toContain("running"),
      4000,
    )
    stdin.press(CTRL_C)
    await run
    expect(await stdout.text()).toBe(fixture("interrupted-step"))
    expect(stdout.cursorHidden).toBe(false)
    expect(process.exitCode).toBe(130)
  })

  it("interrupted at the question", async () => {
    expect(await answered(CTRL_C)).toBe(fixture("interrupted-question"))
    expect(process.exitCode).toBe(130)
  })

  it("failed at the first step", async () => {
    const { timeline, stdout } = open()
    await timeline
      .step("Check", () => Promise.reject(new Error("3 tests failed")))
      .catch(() => {})
    await timeline.end("stopped", "Nothing was published.")
    expect(await stdout.text()).toBe(fixture("failed-early"))
  })

  it("could not ask", async () => {
    const { timeline, stdin, stdout } = open()
    stdin.setRawMode = () => {
      throw new Error("no raw mode")
    }
    await release(timeline)
    expect(await stdout.text()).toBe(fixture("could-not-ask"))
  })

  it("could not ask, when Ink fails once started", async () => {
    const { timeline, stdin, stdout } = open({ steps: [] })
    stdin.setRawMode = (on) => {
      if (on) throw new Error("no raw mode")
      return stdin
    }
    expect(await timeline.confirm("Go?", { default: true })).toBe(false)
    await timeline.end("skipped", "Over.")
    expect(await stdout.text()).toContain("-  no answer  Go? could not ask\n")
  })

  it("piped", async () => {
    const { timeline, stdout } = open({ piped: true })
    await release(timeline, { hint: " Re-run with --yes." })
    expect(stdout.raw).toBe(fixture("piped"))
  })

  it.each([
    ["notes", 40],
    ["notes-aligned", 54],
  ])("%s", async (name, columns) => {
    const { timeline, stdout } = open({
      columns,
      title: "Commit",
      steps: ["Commit"],
    })
    timeline.note(
      "feat(parser): accept a trailing comma in every list\n\n- keep the old error for a double comma, because scripts match on it\n- see https://example.com/issues/a-very-long-address/that-cannot-fit/412",
    )
    timeline.raw("hook: lint passed, 12 files checked, nothing to fix\n")
    await timeline.step("Commit", () => {}, { detail: "1a2b3c4" })
    await timeline.end("done", "1 commit created.")
    expect(await stdout.text()).toBe(fixture(name))
  })
})

describe("the live line", () => {
  it("appears for a step that lasts and leaves one finished line", async () => {
    const { timeline, stdout } = open({ steps: [] })
    const step = timeline.step("Build", () => wait(LASTING))
    await vi.waitFor(async () =>
      expect(await stdout.text()).toMatch(/running +Build/),
    )
    await step
    await timeline.end("done", "Built.")
    const text = await stdout.text()
    expect(text).not.toContain("running")
    expect(text.match(/Build/g)).toHaveLength(1)
  })

  it("never shows for a short step", async () => {
    const { timeline, stdout } = open({ steps: [] })
    await timeline.step("Build", () => wait(5))
    await timeline.end("done", "Built.")
    expect(stdout.raw).not.toContain("running")
  })

  it("swallows an impatient Enter", async () => {
    const { timeline, stdin, stdout } = open({ steps: [] })
    const step = timeline.step("Build", () => wait(LASTING * 2))
    await vi.waitFor(async () =>
      expect(await stdout.text()).toContain("running"),
    )
    expect(stdin.isRaw).toBe(true)
    stdin.press(ENTER)
    await step
    await timeline.end("done", "Built.")
    expect(stdin.isRaw).toBe(false)
  })

  it("draws nothing while a step has the terminal", async () => {
    const { timeline, stdin, stdout } = open({ steps: [] })
    let raw: boolean | undefined
    await timeline.step(
      "Sign",
      async () => {
        await wait(LASTING)
        raw = stdin.isRaw
        stdout.write("Passphrase: ok\n")
      },
      { terminal: true },
    )
    await timeline.end("done", "Signed.")
    expect(raw).toBe(false)
    expect(stdout.raw).not.toContain("running")
    expect(await stdout.text()).toContain(
      "Passphrase: ok\n│\n✓  done       Sign\n",
    )
  })

  it("stays on one row when the window narrows", async () => {
    const { timeline, stdout } = open({ steps: [] })
    const label = "Build every package in the workspace, then check each one"
    const step = timeline.step(label, () => wait(LASTING * 3))
    await vi.waitFor(async () =>
      expect(await stdout.text()).toContain("running"),
    )
    stdout.resize(40)
    await wait(200)
    await step
    await timeline.end("done", "Built.")
    const text = await stdout.text()
    expect(text).not.toContain("running")
    expect(text.match(/Build every/g)).toHaveLength(1)
  })
})

it("stops reading the keyboard once the live line is gone", async () => {
  const { timeline, stdin } = open({ steps: [] })
  await timeline.step("Model", () => wait(LASTING))
  // Still reading, Node would take the passphrase meant for the next program.
  await timeline.step("Sign", () => expect(stdin.paused).toBe(true), {
    terminal: true,
  })
  await timeline.end("done", "Over.")
})

it("keeps one rail line between entries, and turns the spinner on the rail", async () => {
  const { timeline, stdout } = open({ steps: [] })
  timeline.note("First")
  timeline.note("Second")
  await timeline.step("Quiet", () => {}, { trace: false })
  const step = timeline.step("Build", () => wait(LASTING))
  await vi.waitFor(async () =>
    expect(await stdout.text()).toMatch(
      /^┌  Release 1\.4\.0\n│\n│ {13}First\n│\n│ {13}Second\n│\n[⠀-⣿]  running    Build\n$/,
    ),
  )
  await step
  timeline.raw("from another program\n")
  await timeline.end("done", "Over.")
  expect((await stdout.text()).split("Second\n")[1]).toBe(
    "│\n✓  done       Build\n│\nfrom another program\n│\n✓  done       Over.\n",
  )
})

it.each([
  ["left the cursor mid-line", "Passphrase:"],
  ["ended its line", "Passphrase:\n"],
])("starts on a fresh line after a program that %s", async (_, output) => {
  const { timeline, stdout } = open({ steps: [] })
  await timeline.step("Sign", () => stdout.write(output), { terminal: true })
  await timeline.end("done", "Over.")
  expect((await stdout.text()).replace(/ {20,}/, "")).toBe(
    "┌  Release 1.4.0\n│\nPassphrase:\n│\n✓  done       Sign\n│\n✓  done       Over.\n",
  )
})

it("does not call a vanished terminal the person's own no", async () => {
  const { timeline, stdin, stdout } = open({ steps: [] })
  const answer = timeline.confirm("Go?", { default: true })
  await untilAsked(stdout, "Go?")
  stdin.emit("end")
  expect(await answer).toBe(false)
  await timeline.end("skipped", "Over.")
  expect(await stdout.text()).toContain("-  no answer  Go? could not ask\n")
})

describe("the question", () => {
  const ask = async (key: string | undefined, enterMeansYes?: boolean) => {
    const { timeline, stdin, stdout } = open({ steps: [] })
    const answer = timeline.confirm("Go?", { default: enterMeansYes })
    await untilAsked(stdout, "Go?")
    const shown = await stdout.text()
    if (key === undefined) stdin.emit("end")
    else stdin.press(key)
    const value = await answer
    await timeline.end("done", "Over.")
    return { value, shown }
  }

  it("takes Enter as no, unless the command opts into yes", async () => {
    expect(await ask(ENTER)).toMatchObject({
      value: false,
      shown: expect.stringContaining("(y/N)"),
    })
    expect(await ask(ENTER, true)).toMatchObject({
      value: true,
      shown: expect.stringContaining("(Y/n)"),
    })
  })

  it("is a no for n, Ctrl-C, Ctrl-D and closed input, even when Enter means yes", async () => {
    for (const key of ["n", "N", CTRL_C, CTRL_D, undefined])
      expect((await ask(key, true)).value).toBe(false)
  })

  it("ignores other keys", async () => {
    const { timeline, stdin, stdout } = open({ steps: [] })
    let settled = false
    const answer = timeline.confirm("Go?").finally(() => (settled = true))
    await untilAsked(stdout, "Go?")
    for (const key of ["x", " ", "1"]) stdin.press(key)
    await wait(80)
    expect(settled).toBe(false)
    stdin.press("y")
    expect(await answer).toBe(true)
    await timeline.end("done", "Over.")
  })

  it("is not answered by keys typed before it was asked", async () => {
    const { timeline, stdin, stdout } = open({ steps: [] })
    stdin.press(ENTER)
    stdin.press("y")
    let settled = false
    const answer = timeline
      .confirm("Go?", { default: true })
      .finally(() => (settled = true))
    await untilAsked(stdout, "Go?")
    expect(settled).toBe(false)
    stdin.press("n")
    expect(await answer).toBe(false)
    await timeline.end("done", "Over.")
  })

  it("is a no without a terminal, and draws nothing", async () => {
    const { timeline, stdout } = open({ piped: true, steps: [] })
    expect(timeline.interactive).toBe(false)
    expect(await timeline.confirm("Go?", { default: true })).toBe(false)
    expect(stdout.raw).not.toContain("Go?")
    await timeline.end("done", "Over.")
  })

  it("rewraps when the window narrows", async () => {
    const { timeline, stdin, stdout } = open({ steps: [] })
    const question = "Publish 1.4.0 to everyone who follows the stable channel?"
    const answer = timeline.confirm(question)
    await untilAsked(stdout, question)
    stdout.resize(40)
    await wait(200)
    expect(await stdout.text()).toBe(
      "┌  Release 1.4.0\n│\n◆  your turn  Publish 1.4.0 to everyone\n│             who follows the stable\n│             channel? (y/N)\n",
    )
    stdin.press("y")
    expect(await answer).toBe(true)
    await timeline.end("done", "Over.")
    expect((await stdout.text()).match(/Publish 1\.4\.0 to/g)).toHaveLength(1)
  })
})

describe("steps", () => {
  it("returns what the step returned, and never prints it by itself", async () => {
    const { timeline, stdout } = open({ piped: true, steps: [] })
    expect(await timeline.step("Model", () => "a long answer")).toBe(
      "a long answer",
    )
    await timeline.step("Count", () => 3, { detail: (n) => `${n} files` })
    await timeline.step("Quiet", () => {}, { trace: false })
    await timeline.end("done", "Over.")
    expect(stdout.raw).toBe(
      "┌  Release 1.4.0\n│\n✓  done       Model\n│\n✓  done       Count · 3 files\n│\n✓  done       Over.\n",
    )
  })

  it("rethrows a failure, quiet steps included, and lists the rest", async () => {
    const { timeline, stdout } = open({ piped: true, steps: ["A", "B"] })
    const broken = new Error("no disk")
    await expect(
      timeline.step("A", () => Promise.reject(broken), { trace: false }),
    ).rejects.toBe(broken)
    await timeline.end("stopped", "Over.")
    expect(stdout.raw).toContain(
      "✗  stopped    A · no disk\n│\n-  not run    B\n",
    )
  })

  it("lists announced steps that never ran before any ending", async () => {
    const { timeline, stdout } = open({ piped: true, steps: ["A", "B"] })
    await timeline.step("A", () => {})
    await timeline.end("done", "Over.")
    expect(stdout.raw).toContain("-  not run    B\n│\n✓  done       Over.\n")
  })

  it("tells the step about Ctrl-C, and runs nothing after it", async () => {
    const { timeline } = open({ piped: true, steps: [] })
    let heard = false
    const step = timeline.step("A", ({ signal }) => {
      signal.addEventListener("abort", () => (heard = true))
      return wait(5000, undefined, { signal })
    })
    process.emit("SIGINT")
    await expect(step).rejects.toBeInstanceOf(TimelineInterruptedError)
    expect(heard).toBe(true)
    const run = vi.fn()
    await expect(timeline.step("B", run)).rejects.toBeInstanceOf(
      TimelineInterruptedError,
    )
    expect(run).not.toHaveBeenCalled()
    await timeline.end("stopped", "Over.")
  })

  it("quits at once on a second Ctrl-C", async () => {
    const { timeline } = open({ piped: true, steps: [] })
    const kill = vi.spyOn(process, "kill").mockReturnValue(true)
    process.emit("SIGINT")
    process.emit("SIGINT")
    expect(kill).toHaveBeenCalledWith(process.pid, "SIGINT")
    expect(listening()).toBe(0)
    kill.mockRestore()
    await timeline.end("stopped", "Over.")
  })

  it("refuses to go on after its ending", async () => {
    const { timeline } = open({ piped: true, steps: [] })
    await timeline.end("done", "Over.")
    expect(() => timeline.note("late")).toThrow("already ended")
    await expect(timeline.step("late", () => {})).rejects.toThrow(
      "already ended",
    )
  })

  it("counts an unknown width as 80", async () => {
    for (const columns of [0, undefined]) {
      const { timeline, stdout } = open({ columns, steps: [] })
      timeline.note("word ".repeat(30).trim())
      await timeline.end("done", "Over.")
      const widths = (await stdout.text())
        .split("\n")
        .map((line) => line.length)
      expect(Math.max(...widths)).toBeGreaterThan(70)
      expect(Math.max(...widths)).toBeLessThanOrEqual(80)
    }
  })
})

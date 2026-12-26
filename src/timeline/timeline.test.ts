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
  rows: number
  private terminal
  constructor(
    public columns: number | undefined,
    rows = 30,
  ) {
    super()
    this.rows = rows
    this.terminal = new xterm.Terminal({
      cols: columns || 80,
      rows,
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
  resize(columns: number, rows = this.rows) {
    this.columns = columns
    this.rows = rows
    this.terminal.resize(columns, rows)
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
    rows?: number
    title?: string
    steps?: string[]
    ascii?: boolean
    piped?: boolean
  } = {},
) => {
  const stdout = new Screen(
    "columns" in options ? options.columns : 80,
    options.rows ?? 30,
  )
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

  it.each([
    ["in a terminal", { piped: false }],
    ["piped", { piped: true }],
  ])("plan-changed (%s)", async (_, { piped }) => {
    const { timeline, stdout } = open({
      piped,
      steps: [
        "check:Run the tests",
        "build:Build it",
        "publish:Publish it",
      ],
    })
    await timeline.step("Ran the tests", () => {}, {
      id: "check",
      detail: "212 tests",
    })
    timeline.plan(["build:Build it", "sign:Sign it", "publish:Publish it"])
    await timeline
      .step(
        "Built it",
        () => Promise.reject(new Error("src/index.ts: missing export")),
        { id: "build" },
      )
      .catch(() => {})
    await timeline.end("stopped", "Nothing was published.")
    expect(piped ? stdout.raw : await stdout.text()).toBe(
      fixture("plan-changed"),
    )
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

describe("plan and id:Label steps", () => {
  it("matches by id, keeps non-word prefixes bare, and replaces pending with plan()", async () => {
    const { timeline, stdout } = open({
      piped: true,
      steps: ["a:Do A", "Step 2: do B", "b:Do C"],
    })
    await timeline.step("Did A", () => {}, { id: "a" })
    await timeline.step("Step 2: do B", () => {})
    timeline.plan(["c:Do D", "Do E"])
    await timeline.step("Did E", () => {}, { id: "Do E" })
    await timeline.end("done", "Ok")
    expect(stdout.raw).toContain("-  not run    Do D\n│\n✓  done       Ok\n")
    expect(stdout.raw).not.toContain("Do A")
    expect(stdout.raw).not.toContain("Do C")
    expect(stdout.raw).not.toContain("Do E")
  })

  it("clears the plan when plan([]) is called and rejects after end()", async () => {
    const { timeline, stdout } = open({ piped: true, steps: ["a:A"] })
    timeline.plan([])
    await timeline.end("done", "Ok")
    expect(stdout.raw).not.toContain("not run")
    expect(() => timeline.plan(["b:B"])).toThrow("already ended")
  })

  it("leaves no not run lines when all steps are matched by id", async () => {
    const { timeline, stdout } = open({
      piped: true,
      steps: ["check:Run tests", "build:Build it"],
    })
    await timeline.step("Ran tests", () => {}, { id: "check" })
    await timeline.step("Built it", () => {}, { id: "build" })
    await timeline.end("done", "Done.")
    expect(stdout.raw).not.toContain("not run")
  })
})

describe("the tail", () => {
  const LONG_STEPS = [
    "check:Check",
    "build:Build",
    "sign:Sign",
    "tag:Tag",
    "publish:Publish",
    "notes:Write the notes",
    "post:Post",
  ]

  it("shows under a question with at most five rows and clears when answered", async () => {
    const { timeline, stdin, stdout } = open({ steps: LONG_STEPS })
    await timeline.step("Checked", () => {}, { id: "check" })
    const answer = timeline.confirm("Go on?")
    await untilAsked(stdout, "Go on?")
    expect(await stdout.text()).toBe(
      "┌  Release 1.4.0\n│\n✓  done       Checked\n│\n◆  your turn  Go on? (y/N)\n│\n○             Build\n○             Sign\n○             Tag\n○             Publish\n○             and 2 more\n",
    )
    stdin.press("n")
    expect(await answer).toBe(false)
    await timeline.end("skipped", "Nothing was published.")
    const final = await stdout.text()
    expect(final).toContain("◇  answered   Go on? no\n│\n-  not run    Build")
    expect(final).not.toContain("○")
  })

  it("shows under a running step, and uses a dot in ASCII", async () => {
    const { timeline, stdout } = open({ steps: LONG_STEPS })
    const step = timeline.step("Checked", () => wait(LASTING), { id: "check" })
    await vi.waitFor(async () =>
      expect(await stdout.text()).toContain("○             Build"),
    )
    await step
    await timeline.end("done", "Over.")
    expect(await stdout.text()).not.toContain("○")

    const ascii = open({ steps: LONG_STEPS, ascii: true })
    const asciiStep = ascii.timeline.step("Checked", () => wait(LASTING), {
      id: "check",
    })
    await vi.waitFor(async () =>
      expect(await ascii.stdout.text()).toContain("|\n.             Build"),
    )
    await asciiStep
    await ascii.timeline.end("done", "Over.")
    expect(await ascii.stdout.text()).not.toContain(".             Build")
  })

  it("cuts each tail row to one line when narrow", async () => {
    const { timeline, stdin, stdout } = open({
      columns: 24,
      steps: ["check:Check", "long:A very long pending step label"],
    })
    await timeline.step("Checked", () => {}, { id: "check" })
    const answer = timeline.confirm("Go?")
    await untilAsked(stdout, "Go?")
    const text = await stdout.text()
    const tailRow = text.split("\n").find((line) => line.startsWith("○"))
    expect(tailRow).toBeDefined()
    expect(tailRow!.length).toBeLessThanOrEqual(24)
    expect(tailRow).toContain("…")
    stdin.press("n")
    await answer
    await timeline.end("skipped", "Over.")
  })

  it("is hidden under 12 rows, shown from 12 rows, and never drawn when piped", async () => {
    const short = open({ rows: 11, steps: LONG_STEPS })
    await short.timeline.step("Checked", () => {}, { id: "check" })
    const shortAsk = short.timeline.confirm("Go?")
    await untilAsked(short.stdout, "Go?")
    expect(await short.stdout.text()).not.toContain("○")
    short.stdin.press("n")
    await shortAsk
    await short.timeline.end("skipped", "Over.")

    const tall = open({ rows: 12, steps: LONG_STEPS })
    await tall.timeline.step("Checked", () => {}, { id: "check" })
    const tallAsk = tall.timeline.confirm("Go?")
    await untilAsked(tall.stdout, "Go?")
    expect(await tall.stdout.text()).toContain("○             Build")
    tall.stdin.press("n")
    await tallAsk
    await tall.timeline.end("skipped", "Over.")

    const piped = open({ piped: true, steps: LONG_STEPS })
    await piped.timeline.step("Checked", () => {}, { id: "check" })
    await piped.timeline.end("done", "Over.")
    expect(piped.stdout.raw).not.toContain("○")
  })
})

describe("secret", () => {
  const untilSecret = async (stdout: Screen, cue = "(hidden)") => {
    await vi.waitFor(async () => expect(await stdout.text()).toContain(cue), 4000)
  }

  it("asks on the rail with the tail omitting its own id, echoes nothing, and clears when answered", async () => {
    const { timeline, stdin, stdout } = open({
      title: "Replace GITHUB_TOKEN",
      steps: [
        "keepass:Open KeePass",
        "paste:Paste it here",
        "test:Test it",
      ],
    })
    const run = (async () => {
      let value: string | undefined
      for (const triesLeft of [2, 1]) {
        value = await timeline.secret("KeePass password (hidden)", {
          id: "keepass",
        })
        if (value === "rightone") break
        timeline.note(`That did not open it. ${triesLeft} tries left.`)
      }
      await timeline.step("Opened KeePass", () => {}, { id: "keepass" })
      await timeline.end("done", `Unlocked, ${value?.length ?? 0} characters.`)
    })()

    await untilSecret(stdout)
    expect(await stdout.text()).toBe(
      "┌  Replace GITHUB_TOKEN\n│\n◆  your turn  KeePass password (hidden)\n│\n○             Paste it here\n○             Test it\n",
    )
    stdin.press("wrongone\r")
    await vi.waitFor(
      async () => expect(await stdout.text()).toContain("2 tries left."),
      4000,
    )
    await untilSecret(stdout)
    stdin.press("rightX\x7fone\r")
    await run

    expect(await stdout.text()).toBe(
      "┌  Replace GITHUB_TOKEN\n│\n│             That did not open it. 2 tries left.\n│\n✓  done       Opened KeePass\n│\n-  not run    Paste it here\n-  not run    Test it\n│\n✓  done       Unlocked, 8 characters.\n",
    )
    expect(stdout.raw).not.toContain("wrongone")
    expect(stdout.raw).not.toContain("rightone")
    expect(stdout.raw).not.toContain("rightX")
    expect(stdin.isRaw).toBe(false)
  })

  it("handles Ctrl-C as no answer interrupted and sets exitCode 130 on end", async () => {
    const { timeline, stdin, stdout } = open({
      title: "Replace GITHUB_TOKEN",
      steps: ["keepass:Open KeePass"],
    })
    const pending = timeline.secret("KeePass password (hidden)", {
      id: "keepass",
    })
    await untilSecret(stdout)
    stdin.press(CTRL_C)
    expect(await pending).toBeUndefined()
    await timeline.end("stopped", "Nothing changed.")
    expect(await stdout.text()).toContain(
      "-  no answer  KeePass password (hidden) interrupted\n",
    )
    expect(process.exitCode).toBe(130)
  })

  it("handles closed input (Ctrl-D and stream end) as no answer no input", async () => {
    for (const close of [
      (stdin: Keyboard) => stdin.press(CTRL_D),
      (stdin: Keyboard) => stdin.emit("end"),
    ]) {
      const { timeline, stdin, stdout } = open({ steps: [] })
      const pending = timeline.secret("Password (hidden)")
      await untilSecret(stdout)
      close(stdin)
      expect(await pending).toBeUndefined()
      await timeline.end("skipped", "Nothing changed.")
      expect(await stdout.text()).toContain(
        "-  no answer  Password (hidden) no input\n",
      )
    }
  })

  it("reports could not ask when raw mode fails, and draws nothing when piped", async () => {
    const { timeline, stdin, stdout } = open({ steps: [] })
    stdin.setRawMode = () => {
      throw new Error("no raw mode")
    }
    expect(await timeline.secret("Password (hidden)")).toBeUndefined()
    await timeline.end("skipped", "Nothing changed.")
    expect(await stdout.text()).toContain(
      "-  no answer  Password (hidden) could not ask\n",
    )

    const piped = open({ piped: true, steps: [] })
    expect(await piped.timeline.secret("Password (hidden)")).toBeUndefined()
    await piped.timeline.end("skipped", "Nothing changed.")
    expect(piped.stdout.raw).not.toContain("Password")
    expect(piped.stdout.raw).not.toContain("your turn")
  })

  it("refuses to ask after end()", async () => {
    const { timeline } = open({ piped: true, steps: [] })
    await timeline.end("done", "Over.")
    await expect(timeline.secret("Password")).rejects.toThrow("already ended")
  })
})

describe("timeline.skip()", () => {
  it("prints mid-run skipped entries, packs consecutive skips, consumes pending ids, and continues", async () => {
    const { timeline, stdout } = open({
      piped: true,
      title: "Sync",
      steps: ["a:Check", "b:Upload", "c:Verify", "d:Cleanup"],
    })
    await timeline.step("Checked", () => {}, { id: "a" })
    timeline.skip("Upload", { id: "b", reason: "already up to date" })
    timeline.skip("Verify", { id: "c" })
    await timeline.step("Cleaned up", () => {}, { id: "d" })
    await timeline.end("done", "Synced.")
    expect(stdout.raw).toBe(
      [
        "┌  Sync",
        "│",
        "✓  done       Checked",
        "│",
        "-  not run    Upload · already up to date",
        "-  not run    Verify",
        "│",
        "✓  done       Cleaned up",
        "│",
        "✓  done       Synced.",
        "",
      ].join("\n"),
    )
  })

  it("packs mid-run skip with trailing pending steps on end()", async () => {
    const { timeline, stdout } = open({
      piped: true,
      title: "Sync",
      steps: ["a:First", "b:Second"],
    })
    timeline.skip("First", { id: "a" })
    await timeline.end("stopped", "Stopped.")
    expect(stdout.raw).toBe(
      [
        "┌  Sync",
        "│",
        "-  not run    First",
        "-  not run    Second",
        "│",
        "✗  stopped    Stopped.",
        "",
      ].join("\n"),
    )
  })

  it("uses ASCII dash separator when theme glyphs are ascii", async () => {
    const { timeline, stdout } = open({
      piped: true,
      ascii: true,
      title: "Sync",
      steps: [],
    })
    timeline.skip("Upload", { reason: "offline" })
    await timeline.end("done", "Done.")
    expect(stdout.raw).toContain("-  not run    Upload - offline\n")
  })

  it("refuses to skip after end()", async () => {
    const { timeline } = open({ piped: true, steps: [] })
    await timeline.end("done", "Over.")
    expect(() => timeline.skip("Late")).toThrow("already ended")
  })
})


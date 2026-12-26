// The timeline's engine. Ink and React are reached only through the dynamic
// import in `loadLive`, so a piped run never pays for them: keep it that way
// (`src/timeline/dist.test.ts` runs the built entry with neither installed).
import { keepTerminal } from "../components/secure-line.js"
import { detectEnvironment } from "../theme/terminal.js"
import { createTheme, type Theme } from "../theme/theme.js"
import {
  blankLine,
  ink,
  noteLines,
  separator,
  stateLines,
  titleLines,
  type EndState,
  type LineContext,
} from "./lines.js"
import type { Live } from "./live.js"

export type TimelineEndState = EndState

export type TimelineOptions = {
  /** Beside `┌`: what this run is. */
  title: string
  /**
   * The steps to come, as `label` or `id:Label`. Shown dimmed under the live
   * line, and after a failure, a no or Ctrl-C, the ones that never started are
   * listed as `not run`.
   */
  steps?: readonly string[]
  /** Defaults to what the environment says about the terminal. */
  theme?: Theme
  stdin?: NodeJS.ReadStream
  stdout?: NodeJS.WriteStream
}

export type TimelineStepOptions<T> = {
  /** Matches a pending `id:Label` entry on the plan, whatever this step's label says. */
  id?: string
  /** A short fact beside the label once the step is done: a count, a duration. */
  detail?: string | ((result: T) => string | undefined)
  /** `false` leaves no line when the step succeeds. A failure always shows. */
  trace?: boolean
  /**
   * The step runs a program that needs the keyboard or the screen, such as a
   * signing passphrase. Nothing is drawn while it runs.
   */
  terminal?: boolean
}

export type TimelineConfirmOptions = {
  /** What Enter means. Defaults to `false`, drawn `(y/N)`. */
  default?: boolean
}

export type TimelineSecretOptions = {
  /** Omit this pending step from the tail while asking, without consuming it. */
  id?: string
}

export type TimelineSkipOptions = {
  /** Matches a pending `id:Label` entry on the plan, whatever this line says. */
  id?: string
  /** Optional short reason drawn after `·` (or `-` in ASCII mode). */
  reason?: string
}

export type Timeline = {
  /** Whether a question can be asked: a terminal on both ends, outside CI. */
  readonly interactive: boolean
  /** Aborted by Ctrl-C, with a `TimelineInterruptedError` as its reason. */
  readonly signal: AbortSignal
  /** Run one step. Rejects with whatever `run` threw, once it is on the rail. */
  step: <T>(
    label: string,
    run: (context: { signal: AbortSignal }) => T | Promise<T>,
    options?: TimelineStepOptions<T>,
  ) => Promise<T>
  /** Mark a step as not run mid-run, removing any matching pending entry. */
  skip: (label: string, options?: TimelineSkipOptions) => void
  /** Replace the steps still to come. An empty list clears the plan. */
  plan: (steps: readonly string[]) => void
  /** Text on the rail, with no state. */
  note: (text: string) => void
  /** Another program's output, untouched and off the rail. */
  raw: (text: string) => void
  /** `true` only for a yes. Ctrl-C, no terminal and any error are a no. */
  confirm: (
    question: string,
    options?: TimelineConfirmOptions,
  ) => Promise<boolean>
  /** Read one hidden line on the rail. `undefined` on Ctrl-C, closed input, no terminal, or error. */
  secret: (
    label: string,
    options?: TimelineSecretOptions,
  ) => Promise<string | undefined>
  /** Close the rail. After Ctrl-C it also sets the exit code to 130. */
  end: (state: TimelineEndState, text: string) => Promise<void>
}

export class TimelineInterruptedError extends Error {
  override name = "TimelineInterruptedError"
  constructor() {
    super("interrupted")
  }
}

type PendingStep = { id: string; label: string }

const STEP_ENTRY = /^([A-Za-z0-9_.-]+):([\s\S]+)$/

const parsePending = (steps: readonly string[]): PendingStep[] => {
  const parsed: PendingStep[] = []
  for (const entry of steps) {
    if (!entry) continue
    const match = STEP_ENTRY.exec(entry)
    if (match) parsed.push({ id: match[1]!, label: match[2]! })
    else parsed.push({ id: entry, label: entry })
  }
  return parsed
}

/** A step shorter than this never shows a live line, nor loads Ink. */
const LIVE_AFTER_MS = 80

const loadLive = () => import("./live.js")

const reasonFrom = (error: unknown): string =>
  error instanceof Error ? error.message : String(error)

export const createTimeline = ({
  title,
  steps = [],
  theme: givenTheme,
  stdin = process.stdin,
  stdout = process.stdout,
}: TimelineOptions): Timeline => {
  const capabilities = detectEnvironment(process.env, stdout)
  const theme = givenTheme ?? createTheme({ capabilities })
  const terminal = capabilities.isTTY
  const canDraw =
    terminal &&
    !capabilities.ci &&
    !capabilities.screenReader &&
    process.env["TERM"] !== "dumb"
  const interactive = canDraw && stdin.isTTY === true

  const pending = parsePending(steps)
  const abort = new AbortController()
  const { signal } = abort
  let ended = false

  const context = (): LineContext => ({
    theme,
    width: terminal ? stdout.columns || 80 : undefined,
  })
  let spaced = false
  let lastSkipped = false
  const write = (lines: string[]) => {
    spaced = false
    lastSkipped = false
    stdout.write(`${lines.join("\n")}\n`)
  }
  /** One empty rail line, never two in a row. */
  const space = () => {
    if (!spaced) write([blankLine(context())])
    spaced = true
  }

  const interrupt = () => {
    if (!signal.aborted) return abort.abort(new TimelineInterruptedError())
    // The second time, stop asking nicely.
    process.off("SIGINT", interrupt)
    process.kill(process.pid, "SIGINT")
  }
  process.on("SIGINT", interrupt)

  const live = { theme, stdin, stdout, onInterrupt: interrupt }

  const consume = (id: string | undefined, label: string) => {
    const index = id
      ? pending.findIndex((entry) => entry.id === id)
      : pending.findIndex((entry) => entry.label === label)
    if (index >= 0) pending.splice(index, 1)
  }

  const pendingLabels = (omitId?: string): string[] =>
    pending
      .filter((entry) => !omitId || entry.id !== omitId)
      .map((entry) => entry.label)

  const skipWaiting = () => {
    if (pending.length && !lastSkipped) space()
    for (const { label } of pending) {
      write(stateLines(context(), "skipped", label))
      lastSkipped = true
    }
    pending.length = 0
  }

  const whenInterrupted = () => {
    let stop = () => {}
    const promise = new Promise<never>((_, reject) => {
      const onAbort = () => reject(signal.reason)
      if (signal.aborted) return onAbort()
      signal.addEventListener("abort", onAbort, { once: true })
      stop = () => signal.removeEventListener("abort", onAbort)
    })
    return { promise, stop }
  }

  /** Draw the live line if the step lasts, and hand back how to remove it. */
  const drawWhile = (label: string, tail: readonly string[]) => {
    let over = false
    let drawn: Live | undefined
    let loading: Promise<void> | undefined
    const timer = setTimeout(() => {
      loading = loadLive()
        .then(({ showRunning }) => {
          if (!over) drawn = showRunning({ ...live, label, pending: tail })
        })
        // No Ink, no live line. The finished lines do not need it.
        .catch(() => {})
    }, LIVE_AFTER_MS)
    return async () => {
      over = true
      clearTimeout(timer)
      if (drawn) await drawn.close().catch(() => {})
      else void loading
    }
  }

  const assertOpen = () => {
    if (ended) throw new Error("This timeline has already ended.")
  }

  write(titleLines(context(), title))

  return {
    interactive,
    signal,

    step: async (
      label,
      run,
      { id, detail, trace = true, terminal: handOver = false } = {},
    ) => {
      assertOpen()
      consume(id, label)
      // Before the step, so its live line is already where the finished one goes.
      space()
      const stopDrawing =
        canDraw && !handOver
          ? drawWhile(label, pendingLabels())
          : async () => {}
      const restore = handOver ? keepTerminal(stdin) : () => {}
      const settle = async () => {
        await stopDrawing()
        if (!handOver) return
        restore()
        // The program that had the terminal wrote after the last rail line, and
        // may have left the cursor mid-line. A row of spaces wraps only then.
        spaced = false
        if (canDraw)
          stdout.write(`${" ".repeat(stdout.columns || 80)}\r\u001B[K`)
      }
      const interrupted = whenInterrupted()
      const between = separator(theme)
      try {
        const work = signal.aborted
          ? interrupted.promise
          : (async () => run({ signal }))()
        const result = await Promise.race([work, interrupted.promise])
        await settle()
        if (trace) {
          const fact = typeof detail === "function" ? detail(result) : detail
          space()
          write(
            stateLines(
              context(),
              "done",
              fact ? `${label}${between}${fact}` : label,
            ),
          )
        }
        return result
      } catch (error) {
        await settle()
        const reason = reasonFrom(error).trimEnd()
        space()
        write(
          stateLines(
            context(),
            "stopped",
            reason ? `${label}${between}${reason}` : label,
          ),
        )
        skipWaiting()
        throw error
      } finally {
        interrupted.stop()
        // Nobody is left to hear it when the step ends first.
        interrupted.promise.catch(() => {})
      }
    },

    skip: (label, { id, reason } = {}) => {
      assertOpen()
      consume(id, label)
      if (!lastSkipped) space()
      const between = separator(theme)
      const text = reason ? `${label}${between}${reason}` : label
      write(stateLines(context(), "skipped", text))
      lastSkipped = true
    },

    plan: (next) => {
      assertOpen()
      pending.splice(0, pending.length, ...parsePending(next))
    },

    note: (text) => {
      assertOpen()
      if (!text.trim()) return
      space()
      write(noteLines(context(), text))
    },

    raw: (text) => {
      assertOpen()
      const body = text.replace(/\n+$/, "")
      if (!body) return
      space()
      write([body])
    },

    confirm: async (question, { default: enterMeansYes = false } = {}) => {
      assertOpen()
      const decline = () => {
        skipWaiting()
        return false
      }
      if (!interactive || signal.aborted) return decline()
      space()
      let drawn: Live | undefined
      let closed = () => {}
      let gone = () => {}
      let answer: "yes" | "no" | "could not ask"
      try {
        const { askQuestion } = await loadLive()
        const yes = await new Promise<boolean>((resolve, reject) => {
          closed = () => resolve(false)
          gone = () => reject(new Error("the terminal is gone"))
          if (signal.aborted) return closed()
          stdin.once("end", gone)
          stdin.once("close", gone)
          signal.addEventListener("abort", closed, { once: true })
          drawn = askQuestion({
            ...live,
            question,
            enterMeansYes,
            pending: pendingLabels(),
            onAnswer: resolve,
            onFailure: reject,
          })
        })
        answer = yes ? "yes" : "no"
      } catch {
        // Say so: a plain "no" would read as the person's own answer.
        answer = "could not ask"
      } finally {
        stdin.off("end", gone)
        stdin.off("close", gone)
        signal.removeEventListener("abort", closed)
        await drawn?.close().catch(() => {})
      }
      const accepted = answer === "yes" && !signal.aborted
      const said = signal.aborted ? "interrupted" : answer
      const state = said === "yes" || said === "no" ? "answered" : "unanswered"
      const shown = ink(theme, said, { bold: state === "answered" })
      write(stateLines(context(), state, `${question} ${shown}`))
      return accepted || decline()
    },

    secret: async (label, { id } = {}) => {
      assertOpen()
      if (!interactive || signal.aborted) return undefined
      space()
      let drawn: Live | undefined
      let aborted = () => {}
      let closed = () => {}
      type Outcome =
        | { kind: "value"; value: string }
        | { kind: "closed" }
        | { kind: "interrupted" }
        | { kind: "error" }
      let outcome: Outcome
      try {
        const { askSecret } = await loadLive()
        outcome = await new Promise<Outcome>((resolve, reject) => {
          aborted = () => resolve({ kind: "interrupted" })
          closed = () => resolve({ kind: "closed" })
          if (signal.aborted) return aborted()
          stdin.once("end", closed)
          stdin.once("close", closed)
          signal.addEventListener("abort", aborted, { once: true })
          drawn = askSecret({
            ...live,
            label,
            pending: pendingLabels(id),
            onSubmit: (value) => resolve({ kind: "value", value }),
            onClosed: closed,
            onFailure: reject,
          })
        })
      } catch {
        outcome = { kind: "error" }
      } finally {
        stdin.off("end", closed)
        stdin.off("close", closed)
        signal.removeEventListener("abort", aborted)
        await drawn?.close().catch(() => {})
      }
      if (signal.aborted || outcome.kind === "interrupted") {
        write(stateLines(context(), "unanswered", `${label} interrupted`))
        return undefined
      }
      if (outcome.kind === "value") return outcome.value
      const reason = outcome.kind === "closed" ? "no input" : "could not ask"
      write(stateLines(context(), "unanswered", `${label} ${reason}`))
      return undefined
    },

    end: async (state, text) => {
      if (ended) return
      ended = true
      skipWaiting()
      space()
      write(stateLines(context(), state, text, { last: true }))
      process.off("SIGINT", interrupt)
      if (signal.aborted) process.exitCode = 130
    },
  }
}

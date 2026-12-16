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
   * The steps to come, by label. After a failure, a no or Ctrl-C, the ones
   * that never started are listed as `not run`.
   */
  steps?: readonly string[]
  /** Defaults to what the environment says about the terminal. */
  theme?: Theme
  stdin?: NodeJS.ReadStream
  stdout?: NodeJS.WriteStream
}

export type TimelineStepOptions<T> = {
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
  /** Text on the rail, with no state. */
  note: (text: string) => void
  /** Another program's output, untouched and off the rail. */
  raw: (text: string) => void
  /** `true` only for a yes. Ctrl-C, no terminal and any error are a no. */
  confirm: (
    question: string,
    options?: TimelineConfirmOptions,
  ) => Promise<boolean>
  /** Close the rail. After Ctrl-C it also sets the exit code to 130. */
  end: (state: TimelineEndState, text: string) => Promise<void>
}

export class TimelineInterruptedError extends Error {
  override name = "TimelineInterruptedError"
  constructor() {
    super("interrupted")
  }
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

  const waiting = new Set(steps)
  const abort = new AbortController()
  const { signal } = abort
  let ended = false

  const context = (): LineContext => ({
    theme,
    width: terminal ? stdout.columns || 80 : undefined,
  })
  let spaced = false
  const write = (lines: string[]) => {
    spaced = false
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

  const skipWaiting = () => {
    if (waiting.size) space()
    for (const label of waiting) write(stateLines(context(), "skipped", label))
    waiting.clear()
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
  const drawWhile = (label: string) => {
    let over = false
    let drawn: Live | undefined
    let loading: Promise<void> | undefined
    const timer = setTimeout(() => {
      loading = loadLive()
        .then(({ showRunning }) => {
          if (!over) drawn = showRunning({ ...live, label })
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
      { detail, trace = true, terminal: handOver = false } = {},
    ) => {
      assertOpen()
      waiting.delete(label)
      // Before the step, so its live line is already where the finished one goes.
      space()
      const stopDrawing =
        canDraw && !handOver ? drawWhile(label) : async () => {}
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

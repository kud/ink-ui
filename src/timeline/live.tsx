// Internal: the only file of the timeline that loads Ink. `create-timeline.ts`
// imports it on demand, in a terminal, and nothing else may import it.
//
// Ink holds the live line and nothing more. It is closed before any finished
// line is written, so finished lines are plain output that Ink never redraws,
// and a program that needs the terminal finds it free.
import React, { useEffect, useRef, useState } from "react"
import { render, Text, useAnimation, useInput } from "ink"
import stringWidth from "string-width"
import type { Theme } from "../theme/theme.js"
import { stateLines } from "./lines.js"

type Streams = { stdin: NodeJS.ReadStream; stdout: NodeJS.WriteStream }

type Base = Streams & {
  theme: Theme
  onInterrupt: () => void
  /** Ink gave up after it had started: nothing more will come from it. */
  onFailure?: (error: unknown) => void
}

/** How many cells each row of the live frame takes, as last drawn. */
type Frame = { rows: number[] }

export type Live = { close: () => Promise<void> }

const widthOf = (stdout: NodeJS.WriteStream): number => stdout.columns || 80

const useWidth = (stdout: NodeJS.WriteStream): number => {
  const [width, setWidth] = useState(widthOf(stdout))
  useEffect(() => {
    const onResize = () => setWidth(widthOf(stdout))
    stdout.on("resize", onResize)
    return () => void stdout.off("resize", onResize)
  }, [stdout])
  return width
}

type RunningProps = Base & { label: string }

const Running = ({
  label,
  theme,
  stdin,
  stdout,
  onInterrupt,
  shown,
}: RunningProps & { shown: Frame }) => {
  const width = useWidth(stdout)
  const moving = theme.policy.motion
  const { frame } = useAnimation({ interval: 80, isActive: moving })
  // Keys are read and dropped: left to the terminal they would be echoed into
  // the live line, and an impatient Enter would push it down a row.
  useInput(
    (input, key) => {
      if (key.ctrl && input === "c") onInterrupt()
    },
    { isActive: stdin.isTTY === true },
  )
  const frames = theme.glyphs.spinner
  const line = stateLines({ theme, width: undefined }, "running", label, {
    icon: frames[moving ? frame % frames.length : 0],
  })[0]!
  shown.rows = [Math.min(stringWidth(line), width)]
  return <Text wrap="truncate-end">{line}</Text>
}

/** How long keys typed before the question take to arrive, once Ink reads. */
const STALE_KEYS_MS = 60

type AskProps = Base & {
  question: string
  enterMeansYes: boolean
  onAnswer: (yes: boolean) => void
}

const Ask = ({
  question,
  enterMeansYes,
  theme,
  stdout,
  onAnswer,
  onInterrupt,
  shown,
}: AskProps & { shown: Frame }) => {
  const width = useWidth(stdout)
  const ready = useRef(false)
  useEffect(() => {
    const timer = setTimeout(() => (ready.current = true), STALE_KEYS_MS)
    return () => clearTimeout(timer)
  }, [])
  useInput((input, key) => {
    if (key.ctrl && input === "c") return onInterrupt()
    if (key.ctrl && input === "d") return onAnswer(false)
    if (!ready.current || key.ctrl || key.meta) return
    if (key.return) onAnswer(enterMeansYes)
    else if (input === "y" || input === "Y") onAnswer(true)
    else if (input === "n" || input === "N") onAnswer(false)
  })
  const text = `${question} ${enterMeansYes ? "(Y/n)" : "(y/N)"}`
  const lines = stateLines({ theme, width }, "asking", text)
  shown.rows = lines.map((line) => stringWidth(line))
  return <Text>{lines.join("\n")}</Text>
}

/**
 * A terminal that narrows folds the rows already on screen, so the frame takes
 * up more of them than Ink drew. Ink would erase too few and leave a copy
 * behind. This runs before Ink's own resize listener: it erases what is really
 * there, then leaves as many empty rows as Ink expects to find.
 */
const eraseFolded = (shown: Frame, stdout: NodeJS.WriteStream) => {
  const width = widthOf(stdout)
  const folded = shown.rows.reduce(
    (total, cells) => total + Math.max(1, Math.ceil(cells / width)),
    0,
  )
  if (folded === shown.rows.length) return
  stdout.write(`\u001B[${folded}A\r\u001B[J${"\n".repeat(shown.rows.length)}`)
}

const mount = (
  draw: (shown: Frame) => React.ReactNode,
  { stdin, stdout, onFailure = () => {} }: Base,
): Live => {
  // Changes nothing, but throws here if the keyboard cannot be had. Ink would
  // find out once started, and print a crash report over the rail.
  if (stdin.isTTY) stdin.setRawMode(stdin.isRaw)
  const shown: Frame = { rows: [] }
  const app = render(draw(shown), {
    stdin,
    stdout,
    exitOnCtrlC: false,
    // The caller has already decided this is a terminal.
    interactive: true,
  })
  const exited = app.waitUntilExit().then(() => {}, onFailure)
  const onResize = () => eraseFolded(shown, stdout)
  stdout.prependListener("resize", onResize)
  return {
    close: async () => {
      stdout.off("resize", onResize)
      await app.waitUntilRenderFlush()
      // Cleared first, so closing leaves nothing of the live line behind.
      app.clear()
      app.unmount()
      await exited
      // Ink stops listening but Node would go on reading, and fight the next
      // program for the keyboard: a passphrase prompt would hang.
      stdin.pause()
      // Node applies a pause one tick late: without this wait it would silence
      // whatever reads next, and a question asked at once would hear nothing.
      await new Promise((resolve) => setImmediate(resolve))
    },
  }
}

export const showRunning = (props: RunningProps): Live =>
  mount((shown) => <Running shown={shown} {...props} />, props)

export const askQuestion = (props: AskProps): Live =>
  mount((shown) => <Ask shown={shown} {...props} />, props)

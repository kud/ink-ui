// Internal: the only file of the timeline that loads Ink. `create-timeline.ts`
// imports it on demand, in a terminal, and nothing else may import it.
//
// Ink holds the live line and nothing more. It is closed before any finished
// line is written, so finished lines are plain output that Ink never redraws,
// and a program that needs the terminal finds it free.
import React, { useEffect, useRef, useState } from "react"
import { Box, render, Text, useAnimation, useInput } from "ink"
import stringWidth from "string-width"
import type { Theme } from "../theme/theme.js"
import { stateLines, TAIL_MIN_ROWS, tailLines } from "./lines.js"

type Streams = { stdin: NodeJS.ReadStream; stdout: NodeJS.WriteStream }

type Base = Streams & {
  theme: Theme
  /** Pending step labels still to come, drawn under the live line. */
  pending?: readonly string[]
  onInterrupt: () => void
  /** Ink gave up after it had started: nothing more will come from it. */
  onFailure?: (error: unknown) => void
}

/** How many cells each row of the live frame takes, as last drawn. */
type Frame = { rows: number[] }

export type Live = { close: () => Promise<void> }

const widthOf = (stdout: NodeJS.WriteStream): number => stdout.columns || 80
const rowsOf = (stdout: NodeJS.WriteStream): number => stdout.rows || 24

const useSize = (stdout: NodeJS.WriteStream): { width: number; rows: number } => {
  const [size, setSize] = useState(() => ({
    width: widthOf(stdout),
    rows: rowsOf(stdout),
  }))
  useEffect(() => {
    const onResize = () =>
      setSize({ width: widthOf(stdout), rows: rowsOf(stdout) })
    stdout.on("resize", onResize)
    return () => void stdout.off("resize", onResize)
  }, [stdout])
  return size
}

const tailFor = (
  theme: Theme,
  rows: number,
  pending: readonly string[],
): string[] =>
  rows >= TAIL_MIN_ROWS ? tailLines({ theme, width: undefined }, pending) : []

const Tail = ({ lines }: { lines: readonly string[] }) => (
  <>
    {lines.map((line, index) => (
      <Text key={index} wrap="truncate-end">
        {line}
      </Text>
    ))}
  </>
)

type RunningProps = Base & { label: string }

const Running = ({
  label,
  theme,
  pending = [],
  stdin,
  stdout,
  onInterrupt,
  shown,
}: RunningProps & { shown: Frame }) => {
  const { width, rows } = useSize(stdout)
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
  const tail = tailFor(theme, rows, pending)
  shown.rows = [
    Math.min(stringWidth(line), width),
    ...tail.map((row) => Math.min(stringWidth(row), width)),
  ]
  if (!tail.length) return <Text wrap="truncate-end">{line}</Text>
  return (
    <Box flexDirection="column">
      <Text wrap="truncate-end">{line}</Text>
      <Tail lines={tail} />
    </Box>
  )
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
  pending = [],
  stdout,
  onAnswer,
  onInterrupt,
  shown,
}: AskProps & { shown: Frame }) => {
  const { width, rows } = useSize(stdout)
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
  const tail = tailFor(theme, rows, pending)
  shown.rows = [
    ...lines.map((line) => stringWidth(line)),
    ...tail.map((row) => Math.min(stringWidth(row), width)),
  ]
  if (!tail.length) return <Text>{lines.join("\n")}</Text>
  return (
    <Box flexDirection="column">
      <Text>{lines.join("\n")}</Text>
      <Tail lines={tail} />
    </Box>
  )
}

type SecretProps = Base & {
  label: string
  onSubmit: (value: string) => void
  onClosed: () => void
}

const AskSecret = ({
  label,
  theme,
  pending = [],
  stdout,
  onSubmit,
  onClosed,
  onInterrupt,
  shown,
}: SecretProps & { shown: Frame }) => {
  const { width, rows } = useSize(stdout)
  const value = useRef("")
  useInput((input, key) => {
    if (key.ctrl && input === "c") return onInterrupt()
    if (key.ctrl && input === "d") return onClosed()
    if (key.return) return onSubmit(value.current)
    if (key.backspace || key.delete) {
      value.current = Array.from(value.current).slice(0, -1).join("")
      return
    }
    if (key.ctrl && input === "u") {
      value.current = ""
      return
    }
    if (
      key.ctrl ||
      key.meta ||
      key.escape ||
      key.upArrow ||
      key.downArrow ||
      key.leftArrow ||
      key.rightArrow ||
      key.pageUp ||
      key.pageDown ||
      key.tab
    )
      return
    if (!input) return
    const newline = input.search(/[\r\n]/)
    if (newline >= 0) {
      value.current += input.slice(0, newline)
      return onSubmit(value.current)
    }
    value.current += input
  })
  const line = stateLines({ theme, width: undefined }, "asking", label)[0]!
  const tail = tailFor(theme, rows, pending)
  shown.rows = [
    Math.min(stringWidth(line), width),
    ...tail.map((row) => Math.min(stringWidth(row), width)),
  ]
  if (!tail.length) return <Text wrap="truncate-end">{line}</Text>
  return (
    <Box flexDirection="column">
      <Text wrap="truncate-end">{line}</Text>
      <Tail lines={tail} />
    </Box>
  )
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

export const askSecret = (props: SecretProps): Live =>
  mount((shown) => <AskSecret shown={shown} {...props} />, props)

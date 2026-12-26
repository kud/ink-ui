// Internal: one timeline entry -> its lines, as plain strings. Shared by the
// live and the piped path, so this file must never import Ink or React.
import stringWidth from "string-width"
import { ansi16Name, ANSI16_NAMES } from "../theme/color-math.js"
import { glyphSets } from "../theme/glyph-set.js"
import type { Theme, ThemeColor } from "../theme/theme.js"

export type EndState = "done" | "stopped" | "skipped"
export type LineState =
  | EndState
  | "asking"
  | "answered"
  | "unanswered"
  | "running"
  | "pending"

export type LineContext = {
  theme: Theme
  /** Cells to wrap at; `undefined` when the output is not a terminal. */
  width: number | undefined
}

const WORDS: Record<LineState, string> = {
  done: "done",
  stopped: "stopped",
  skipped: "not run",
  asking: "your turn",
  answered: "answered",
  unanswered: "no answer",
  running: "running",
  pending: "",
}

/** The rail, or the glyph standing on it, and its gap. */
const RAIL_WIDTH = 3
/** The widest word and its gap. Text always starts after it. */
const WORD_WIDTH = 11
const TEXT_AT = RAIL_WIDTH + WORD_WIDTH
/** A note needs this much room to line up with the steps. */
const NOTE_ROOM = 40

const RESET = "\u001B[0m"
const SGR = /\u001B\[[0-9;:]*m/g
const ESCAPES =
  /\u001B(?:\[[0-?]*[ -/]*[@-~]|\][^\u0007\u001B]*(?:\u0007|\u001B\\)|[@-Z\\-_])/g

export const stripEscapes = (text: string): string => text.replace(ESCAPES, "")

const colorCode = (color: ThemeColor): string | undefined => {
  if (!color) return undefined
  if (color.startsWith("#")) {
    const value = parseInt(color.slice(1), 16)
    return `38;2;${value >> 16};${(value >> 8) & 255};${value & 255}`
  }
  const indexed = /^ansi256\((\d+)\)$/.exec(color)
  if (indexed) return `38;5;${indexed[1]}`
  const index = ANSI16_NAMES.findIndex((_, i) => ansi16Name(i) === color)
  if (index < 0) return undefined
  return String(index < 8 ? 30 + index : 82 + index)
}

export const ink = (
  theme: Theme,
  text: string,
  { color, bold = false }: { color?: ThemeColor; bold?: boolean } = {},
): string => {
  if (!theme.policy.color || !text) return text
  const codes = [bold ? "1" : undefined, colorCode(color)].filter(Boolean)
  return codes.length ? `\u001B[${codes.join(";")}m${text}${RESET}` : text
}

const ascii = (theme: Theme): boolean => theme.icons === "ascii"

export const rails = (theme: Theme) =>
  ascii(theme) ? { top: "/", bar: "|" } : { top: "┌", bar: "│" }

/** Between a label and its detail. */
export const separator = (theme: Theme): string =>
  ascii(theme) ? " - " : " · "

const look = (
  theme: Theme,
  state: LineState,
): { icon: string; color: ThemeColor } => {
  // Nerd Font icons are often drawn wider than a cell, which would jog the rail.
  const glyphs = glyphSets[ascii(theme) ? "ascii" : "unicode"]
  switch (state) {
    case "done":
      return { icon: glyphs.success, color: theme.colors.success }
    case "stopped":
      return { icon: glyphs.error, color: theme.colors.error }
    case "skipped":
      return { icon: glyphs.skipped, color: theme.colors.muted }
    case "asking":
      return { icon: glyphs.asking, color: theme.colors.accent }
    case "answered":
      return { icon: glyphs.answered, color: theme.colors.accent }
    case "unanswered":
      return { icon: glyphs.skipped, color: theme.colors.muted }
    case "running":
      return { icon: glyphs.spinner[0]!, color: theme.colors.accent }
    case "pending":
      return { icon: ascii(theme) ? "." : "○", color: theme.colors.muted }
  }
}

const segmenter = new Intl.Segmenter(undefined, { granularity: "grapheme" })

/** Cut a word longer than a whole line, never inside an escape or a grapheme. */
const cutWord = (word: string, room: number): string[] => {
  const parts: string[] = []
  let line = ""
  let used = 0
  const add = (text: string, cells: number) => {
    if (used + cells > room && used > 0) {
      parts.push(line)
      line = ""
      used = 0
    }
    line += text
    used += cells
  }
  let from = 0
  const plain = (text: string) => {
    for (const { segment } of segmenter.segment(text))
      add(segment, stringWidth(segment))
  }
  for (const match of word.matchAll(SGR)) {
    plain(word.slice(from, match.index))
    line += match[0]
    from = match.index + match[0].length
  }
  plain(word.slice(from))
  return [...parts, line]
}

/**
 * Greedy, on spaces: a word that does not fit starts the next line, and only a
 * word longer than a whole line is cut. Simple on purpose — shui wraps the
 * same way in Zsh, and both are held to the same fixtures.
 */
export const wrap = (text: string, room: number): string[] => {
  if (stringWidth(text) <= room) return [text]
  const lines: string[] = []
  let line = ""
  for (const [index, word] of text.split(" ").entries()) {
    const joined = index === 0 ? word : `${line} ${word}`
    if (stringWidth(joined) <= room) {
      line = joined
      continue
    }
    if (line.trim()) lines.push(line.trimEnd())
    const parts = cutWord(word, room)
    lines.push(...parts.slice(0, -1))
    line = parts[parts.length - 1]!
  }
  return [...lines, line.trimEnd()]
}

/**
 * Close whatever colour is open at the end of each line and open it again on
 * the next, so wrapped text never paints the rail between the two.
 */
const containColour = (lines: string[]): string[] => {
  let open = ""
  return lines.map((line) => {
    const start = open
    for (const [code] of line.matchAll(SGR))
      open = /^\u001B\[0*m$/.test(code) ? "" : open + code
    return `${start}${line}${open ? RESET : ""}`
  })
}

const clean = (text: string, theme: Theme): string => {
  const unix = text.replace(/\r\n?/g, "\n").replace(/\t/g, "  ")
  if (!theme.policy.color) return stripEscapes(unix)
  // Keep colour; drop anything that could move the cursor or clear the screen.
  return unix.replace(ESCAPES, (code) =>
    /^\u001B\[[0-9;:]*m$/.test(code) ? code : "",
  )
}

const fold = (
  text: string,
  width: number | undefined,
  column: number,
): string[] =>
  width === undefined ? [text] : wrap(text, Math.max(8, width - column))

export type RowOptions = {
  /** The ending: its text in bold, and no rail under it. */
  last?: boolean
  /** The spinner frame standing in for a running step's glyph. */
  icon?: string
}

/** A state standing on the rail, then text. */
export const stateLines = (
  { theme, width }: LineContext,
  state: LineState,
  text: string,
  { last = false, icon }: RowOptions = {},
): string[] => {
  const rail = rails(theme)
  const { icon: mark, color } = look(theme, state)
  const paint = (value: string) =>
    ink(theme, value, { color, bold: state === "stopped" })
  const glyph = icon ?? mark
  const word = WORDS[state]
  const gap = " ".repeat(Math.max(1, WORD_WIDTH - stringWidth(word)))
  const hang = `${last ? " " : ink(theme, rail.bar, { color: theme.colors.dim })}${" ".repeat(TEXT_AT - 1)}`
  const body = containColour(
    clean(text, theme)
      .split("\n")
      .flatMap((line) => fold(line, width, TEXT_AT)),
  )
  return body.map((line, index) => {
    const value = last
      ? ink(theme, line, { bold: true })
      : state === "skipped" || state === "pending"
        ? ink(theme, line, { color: theme.colors.muted })
        : line
    const start = index === 0 ? `${paint(glyph)}  ${paint(word)}${gap}` : hang
    return `${start}${value}`.trimEnd()
  })
}

export const TAIL_LIMIT = 5
export const TAIL_MIN_ROWS = 12

/** Pending steps under the live line: one empty rail line, then at most five rows. */
export const tailLines = (
  context: LineContext,
  pending: readonly string[],
): string[] => {
  if (!pending.length) return []
  const shown =
    pending.length > TAIL_LIMIT
      ? [
          ...pending.slice(0, TAIL_LIMIT - 1),
          `and ${pending.length - (TAIL_LIMIT - 1)} more`,
        ]
      : pending
  return [
    blankLine(context),
    ...shown.map(
      (label) =>
        stateLines(
          { theme: context.theme, width: undefined },
          "pending",
          label.replace(/\n/g, " "),
        )[0]!,
    ),
  ]
}

const BULLET = /^\s*[-*] /

/** An empty stretch of rail. */
export const blankLine = ({ theme }: LineContext): string =>
  ink(theme, rails(theme).bar, { color: theme.colors.dim })

/**
 * Text with no state, in the column of the steps' text, or against the rail
 * when that column is too narrow. A bullet continues under its text.
 */
export const noteLines = (
  { theme, width }: LineContext,
  text: string,
): string[] => {
  const bar = blankLine({ theme, width })
  const aligned = width === undefined || width - TEXT_AT >= NOTE_ROOM
  const column = aligned ? TEXT_AT : RAIL_WIDTH
  const margin = " ".repeat(column - 1)
  return containColour(
    clean(text, theme)
      .replace(/^(?:[ ]*\n)+|\s+$/g, "")
      .split("\n")
      .flatMap((line) => {
        const bullet = BULLET.exec(line)?.[0] ?? ""
        return fold(
          line.slice(bullet.length),
          width,
          column + bullet.length,
        ).map(
          (part, index) =>
            `${index === 0 ? bullet : " ".repeat(bullet.length)}${part}`,
        )
      }),
  ).map((line) => `${bar}${margin}${line}`.trimEnd())
}

export const titleLines = (
  { theme, width }: LineContext,
  title: string,
): string[] =>
  containColour(
    fold(clean(title, theme).replace(/\n/g, " "), width, RAIL_WIDTH),
  ).map((line, index) => {
    const { top, bar } = rails(theme)
    const edge = ink(theme, index ? bar : top, { color: theme.colors.dim })
    return `${edge}  ${ink(theme, line, { bold: true })}`
  })

import { colors as glyphColors } from "@kud/glyphs"

// The shared CLI help layout: one input shape, one line model, two renderers.
// `renderHelp` encodes the lines as a string for a non-Ink CLI (and for
// commander); `<Help>` draws the same lines as Ink text.
//
// The reference is `shui usage` (kud/shui 1.9.1, `tests/fixtures/usage`): the
// same input gives the same bytes from a zsh CLI and from a Node one. A rule
// that looks odd here is that reference's rule, so change it there first.

/** A row of Commands, Options or a caller's group. */
export type HelpRow = {
  /** `add <file>`, `-p, --port <n>`, `NO_COLOR`. */
  term: string
  description?: string
}

/** A way to run the command bare, which opens a picker. */
export type HelpForm = {
  form: string
  /** Drawn after the form, behind a middle dot. */
  note?: string
}

export type HelpExample = {
  command: string
  /** Drawn after the command, behind a middle dot. */
  note?: string
}

/** A section of the caller's own, between Options and Examples. */
export type HelpGroup = {
  title: string
  rows: HelpRow[]
}

export type HelpSpec = {
  name: string
  /** Drawn after the name, behind a middle dot. */
  summary?: string
  /** Scriptable forms. With no form at all, the name is the one. */
  direct?: string[]
  /** Bare forms that open a picker. */
  interactive?: HelpForm[]
  commands?: HelpRow[]
  options?: HelpRow[]
  groups?: HelpGroup[]
  examples?: HelpExample[]
  /** The closing line; `See ` is put in front unless it is already there. */
  see?: string
  /** Leave out the `-h, --help` row otherwise added to Options. */
  noHelpRow?: boolean
}

/** The two coloured things: the command's name and the section headings. */
export type HelpHue = "name" | "heading"

export type HelpStyle = {
  hue?: HelpHue
  bold?: boolean
  dim?: boolean
  italic?: boolean
}

/** A run of text with one style; an unstyled run is the normal foreground. */
export type HelpSegment = { text: string; style?: HelpStyle }

export type HelpLine = HelpSegment[]

/** `plain` has no escapes at all; the other two name the depth of the hues. */
export type HelpColorMode = "plain" | "ansi16" | "ansi256"

export type HelpLayoutOptions = {
  /** Terminal width descriptions wrap at. 80 when missing or zero. */
  columns?: number
  /** False where the locale is not UTF-8: the middle dot becomes a hyphen. */
  unicode?: boolean
}

const DEFAULT_WIDTH = 80
/** As wide as `interactive`, so the forms align with one mode or both. */
const MODE_WIDTH = 11
/** As wide as `-h, --help`, so short sections share one description column. */
const TERM_FLOOR = 10
/** A narrower description column is left for the terminal to wrap. */
const WRAP_MIN = 20

const DIM: HelpStyle = { dim: true }
const TYPED: HelpStyle = { bold: true }
const PLACEHOLDER: HelpStyle = { dim: true, italic: true }
const TITLE: HelpStyle = { hue: "name", bold: true }
const HEADING: HelpStyle = { hue: "heading", bold: true }

/** A `<placeholder>`, a `[kind]`, or the bracket of an optional part. */
const PAINTED = /<[^>]+>|\[[a-z][a-z-]*\]|[[\]]/g

const gap = (width: number): HelpSegment => ({ text: " ".repeat(width) })

/** Columns as shui counts them: one a character, two for an astral emoji. */
const visibleLength = (text: string): number => {
  let length = 0
  for (const char of text.replace(/\u001b\[[0-9;]*[a-zA-Z]/g, "")) {
    const code = char.codePointAt(0)!
    length += code >= 0x1f300 && code <= 0x1faff ? 2 : 1
  }
  return length
}

/** Text that is typed: bold, with what gets replaced set apart. */
const paint = (term: string): HelpLine => {
  const out: HelpLine = []
  let last = 0
  for (const match of term.matchAll(PAINTED)) {
    if (match.index > last) out.push({ text: term.slice(last, match.index), style: TYPED })
    out.push({ text: match[0], style: match[0].length === 1 ? DIM : PLACEHOLDER })
    last = match.index + match[0].length
  }
  if (last < term.length) out.push({ text: term.slice(last), style: TYPED })
  return out
}

/** Greedy word wrap. Text that fits comes back as written. */
const wrap = (text: string, available: number): string[] => {
  if (available < WRAP_MIN || visibleLength(text) <= available) return [text]
  const lines: string[] = []
  let line = ""
  for (const word of text.split(/[ \t\n]+/).filter(Boolean)) {
    if (!line) line = word
    else if (visibleLength(line) + 1 + visibleLength(word) > available) {
      lines.push(line)
      line = word
    } else line += ` ${word}`
  }
  if (line) lines.push(line)
  return lines
}

const grid = (rows: HelpRow[], width: number): HelpLine[] => {
  const termWidth = Math.max(TERM_FLOOR, ...rows.map((row) => visibleLength(row.term)))
  return rows.flatMap(({ term, description }) => {
    const lead = [gap(2), ...paint(term)]
    if (!description) return [lead]
    const [first = "", ...rest] = wrap(description, width - termWidth - 4)
    return [
      [...lead, gap(termWidth - visibleLength(term) + 2), { text: first }],
      ...rest.map((text) => [gap(termWidth + 4), { text }]),
    ]
  })
}

const section = (title: string, body: HelpLine[]): HelpLine[] =>
  body.length ? [[], [{ text: title, style: HEADING }], ...body] : []

/** The whole help screen as lines of styled runs. Pure. */
export const layoutHelp = (spec: HelpSpec, { columns, unicode = true }: HelpLayoutOptions = {}): HelpLine[] => {
  const width = columns && columns > 0 ? columns : DEFAULT_WIDTH
  const dot = unicode ? "·" : "-"
  const remark = (text: string | undefined): HelpLine => (text ? [{ text: ` ${dot} ${text}`, style: DIM }] : [])

  const interactive = spec.interactive ?? []
  const direct = spec.direct?.length || interactive.length ? (spec.direct ?? []) : [spec.name]
  const usage: HelpLine[] = [
    ...direct.map((form) => [gap(2), { text: "direct", style: DIM }, gap(MODE_WIDTH - 4), ...paint(form)]),
    ...interactive.map(({ form, note }) => [
      gap(2),
      { text: "interactive", style: DIM },
      gap(2),
      ...paint(form),
      ...remark(note),
    ]),
  ]

  const options = spec.options ?? []
  const helpRow = !spec.noHelpRow && !options.some((row) => row.term.includes("--help"))
  const allOptions = helpRow ? [...options, { term: "-h, --help", description: "show this help" }] : options

  const examples = (spec.examples ?? []).map(({ command, note }) => [gap(2), ...paint(command), ...remark(note)])

  const see = spec.see ? (/^see\s/i.test(spec.see) ? spec.see : `See ${spec.see}`) : undefined

  return [
    [{ text: spec.name, style: TITLE }, ...remark(spec.summary)],
    ...section("Usage", usage),
    ...section("Commands", spec.commands?.length ? grid(spec.commands, width) : []),
    ...section("Options", allOptions.length ? grid(allOptions, width) : []),
    ...(spec.groups ?? []).flatMap(({ title, rows }) => section(title, rows.length ? grid(rows, width) : [])),
    ...section("Examples", examples),
    ...(see ? [[], [{ text: see, style: DIM }]] : []),
  ]
}

// ── encoding ───────────────────────────────────────────────────────────

const ESC = "\u001b["

const ACCENT = glyphColors.accent

/**
 * The name is glyphs' `accent`, shui's primary. The heading hue is shui's own
 * (256-colour cell 110): glyphs has no token for it, so it is written here
 * once. Its 16-colour form opens with a reset, as shui's does.
 */
const HUES: Record<HelpHue, Record<"ansi16" | "ansi256", string>> = {
  name: { ansi256: `38;5;${ACCENT.ansi256}`, ansi16: `${30 + ACCENT.ansi16}` },
  heading: { ansi256: "38;5;110", ansi16: "0;36" },
}

/**
 * One escape per attribute, in the order hue · bold · dim · italic, closed by
 * one reset — the bytes `shui usage` writes.
 */
export const encodeSegment = ({ text, style }: HelpSegment, mode: HelpColorMode): string => {
  if (mode === "plain" || !style) return text
  const codes = [
    style.hue && HUES[style.hue][mode],
    style.bold && "1",
    style.dim && "2",
    style.italic && "3",
  ].filter(Boolean)
  return codes.length ? `${codes.map((code) => `${ESC}${code}m`).join("")}${text}${ESC}0m` : text
}

export const encodeLines = (lines: HelpLine[], mode: HelpColorMode): string =>
  lines.map((line) => line.map((segment) => encodeSegment(segment, mode)).join("")).join("\n") + "\n"

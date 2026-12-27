import React, { useEffect, useState, type ReactNode } from "react"
import { Box, Text } from "ink"
import stringWidth from "string-width"
import { TextInput } from "./text-input.js"
import { type Hint } from "./footer-hints.js"
import { useListCursor } from "./use-list-cursor.js"
import { useTheme } from "../theme/theme-provider.js"
import { FocusItem, useFocusable } from "./focus.js"
import { statusVariant } from "./status-variants.js"
import { truncateLine } from "./table-layout.js"
import { matchSegments } from "./fuzzy-filter.js"

/** Cells of a text, as `[start, end)` offsets into it. */
export type MatchRange = [start: number, end: number]

/**
 * The cells of a row that matched the query, per field. `fuzzyFilter` fills
 * it in; a host that derives its own rows may, or may leave it out.
 */
export type PaletteHighlight = {
  title?: MatchRange[]
  hint?: MatchRange[]
  trail?: MatchRange[]
}

export type PaletteItem = {
  id: string
  /** What is matched and, absent `label`, what is drawn. */
  title: string
  /**
   * What is drawn instead of `title` when a row needs more than one ink — a
   * ticket key in the accent beside a destination word in `info`. Matching
   * still reads `title`, so a host that draws rich rows keeps them findable.
   */
  label?: ReactNode
  /** Rows sharing a group are drawn under one header while the query is empty. */
  group?: string
  /** Dim text after the title: a description, what the row will do. */
  hint?: string
  /**
   * Dim text at the row's right edge: where the row lives (an umbrella, a
   * path). It yields first: under 60 columns it is not drawn, and the hint
   * keeps the room.
   */
  trail?: string
  keywords?: string[]
  /**
   * The matched cells, drawn underlined and bold: a shape and a weight, so a
   * match never rests on a hue. With `label`, the title's marks are the
   * label's own business.
   */
  highlight?: PaletteHighlight
  /**
   * One cell, drawn before the title. Every row in a list carries a marker of
   * the same width or none — the cell is reserved for all rows the moment one
   * row has one, so a marker arriving never shifts its neighbours.
   */
  marker?: string
  markerColor?: string
}

/**
 * A message with a tone. `muted` (the default) is what the query did not find
 * or what is not configured; `error` is a failure, drawn in `colors.error`
 * behind the error glyph so it reads as one without the hue. `onSubmit` makes
 * Enter act while the message shows — a failure the host can retry — where a
 * bare message leaves Enter a no-op.
 */
export type PaletteMessage = {
  text: string
  tone?: "muted" | "error"
  onSubmit?: () => void
}

type CommandPaletteProps = {
  /** The rows to draw, in order. The palette never filters them. */
  items: PaletteItem[]
  query: string
  onQueryChange: (query: string) => void
  onSelect: (id: string) => void
  /**
   * `esc` with nothing typed. With a query, `esc` empties it instead (through
   * `onQueryChange("")`) and the palette stays: a typed query is a level, and
   * `esc` goes back one.
   */
  onClose?: () => void
  /**
   * One line drawn where the rows would be, when there are none: what
   * the query did not find, or what is not configured. Enter is a no-op while
   * it shows, unless the message carries `onSubmit`. Never a row, so the
   * cursor cannot land on it. A string is a muted message; pass a
   * `PaletteMessage` for the error tone.
   */
  message?: string | PaletteMessage
  /**
   * One muted line drawn where the rows would be while the palette is still
   * waiting for its first query: `items` is empty and the query is too, e.g.
   * "type a ticket key". Loses to `message`, and never shows beside rows —
   * once the host has rows (grouped or flat) they are drawn instead.
   */
  emptyHint?: string
  placeholder?: string
  width?: number
  /**
   * Lines the row area may spend before it scrolls: rows, group headings and
   * the blank row between groups. A row is always one line. With
   * `frame="none"` the area always spends them all, so the footer holds the
   * bottom edge whatever the query leaves.
   */
  maxRows?: number
  /**
   * The width of the title column. Given, every hint starts in the same
   * column after it, however many rows the query leaves; pass the widest
   * title of the whole list, not of the rows shown. Omitted, each hint follows
   * its own title.
   */
  titleWidth?: number
  /**
   * How many rows the host holds before any query. Given, the counter is
   * always drawn, and while a query narrows the list it counts the matches
   * against this (`3 of 88`); idle, and without it, it is the cursor's
   * position (`1 of 88`), drawn only once the list scrolls.
   */
  total?: number
  hints?: Hint[]
  isActive?: boolean
  /** Id for `useFocusManager().focus(id)` when inside a `FocusScope`. */
  focusId?: string
  /** Take focus first when inside a `FocusScope`. */
  autoFocus?: boolean
  /**
   * `overlay` (the default) is a layer floating over a screen: a round border
   * and a raised fill. `none` is the palette AS the screen, a full-page
   * launcher with nothing underneath: no border, no fill, the terminal's own
   * ground, and every line spans the whole `width`. A frame that only traces
   * the terminal's edge reads as a dialog over nothing.
   */
  frame?: "overlay" | "none"
}

type Row = { header: string } | { gap: true } | { item: PaletteItem; index: number }

const isItemRow = (row: Row): row is { item: PaletteItem; index: number } =>
  "item" in row

/*
 * Grouped while idle, flat while typing. A header is worth drawing when the
 * reader has not said what they want yet and the list is the whole menu; once
 * a query narrows it the groups are noise between the hits, and the flat list
 * is what every launcher shows. Groups keep first-seen order — the host sorted
 * the items, and re-sorting its groups alphabetically would undo that.
 */
const rowsOf = (items: PaletteItem[], query: string): Row[] => {
  const grouped = query.trim() === "" && items.some((item) => item.group)
  if (!grouped) return items.map((item, index) => ({ item, index }))
  const rows: Row[] = []
  const seen: string[] = []
  for (const group of items.map((item) => item.group ?? "")) {
    if (!seen.includes(group)) seen.push(group)
  }
  for (const group of seen) {
    // A blank row parts one group from the next; the first sits under the rule.
    if (rows.length) rows.push({ gap: true })
    if (group) rows.push({ header: group })
    items.forEach((item, index) => {
      if ((item.group ?? "") === group) rows.push({ item, index })
    })
  }
  return rows
}

const DEFAULT_HINTS: Hint[] = [
  ["↑↓", "move"],
  ["⏎", "select"],
  ["esc", "close"],
]

// Ink only paints the cells a line writes, so an overlay that leaves a cell
// empty leaves whatever was underneath showing through. Every line below is
// therefore exactly the inner width: literal leading spaces instead of Box
// padding, literal separators instead of flex gaps, and trailing spaces out
// to the border — measured with string-width, never padEnd, so wide glyphs
// price correctly.
const spaces = (count: number) => " ".repeat(Math.max(0, count))
const padEndWidth = (value: string, width: number) =>
  value + spaces(width - stringWidth(value))

// Under this many columns a row has no room for three columns: the trail goes
// and the hint keeps what is left.
const TRAIL_MIN_WIDTH = 60

/** `text` clipped to `width`, with the ranges that still fall inside it. */
const clip = (
  text: string,
  width: number,
  ellipsis: string,
  ranges?: MatchRange[],
) => {
  const shown = truncateLine(text, width, ellipsis)
  if (shown === text) return { shown, ranges }
  const kept = shown.length - ellipsis.length
  return {
    shown,
    ranges: ranges
      ?.filter(([start]) => start < kept)
      .map(([start, end]): MatchRange => [start, Math.min(end, kept)]),
  }
}

/** A text with its matched cells underlined and bold, the rest as given. */
const Marked = ({
  text,
  ranges,
  dim = false,
}: {
  text: string
  ranges?: MatchRange[]
  dim?: boolean
}) => (
  <>
    {matchSegments(text, ranges).map((segment, index) =>
      segment.marked ? (
        <Text key={index} bold underline>
          {segment.text}
        </Text>
      ) : (
        <Text key={index} dimColor={dim}>
          {segment.text}
        </Text>
      ),
    )}
  </>
)

/**
 * A launcher: a query line over a list of rows, one cursor, Enter runs the row
 * under it. Dumb by design — it holds no query state of its own and does no
 * filtering, so the same component serves a host that narrows a fixed command
 * tree (hand `fuzzyFilter` to `onQueryChange`) and a host that DERIVES rows from
 * the query, where `ACC-1234` becomes two verbs. Uncontrolled in the keyboard
 * sense: the query field owns typing, `↑↓` move the cursor, `⏎` selects, `esc`
 * empties a typed query and, with none, calls `onClose`. Mount it as the
 * topmost layer and let the app's `useAppKeys` stand down while it is up, or
 * `esc` will close it and go back a level too.
 *
 * A row is one line: title, hint, and the trail at the right edge. A hint that
 * does not fit ends in an ellipsis rather than wrapping, so the row budget is
 * a count of rows.
 */
export const CommandPalette = ({
  items,
  query,
  onQueryChange,
  onSelect,
  onClose,
  message,
  emptyHint,
  placeholder = "type to search",
  width = 60,
  maxRows = 10,
  titleWidth,
  total,
  hints = DEFAULT_HINTS,
  isActive = true,
  frame = "overlay",
  focusId,
  autoFocus,
}: CommandPaletteProps) => {
  // One Tab stop for the whole palette: its query field inherits this focus
  // through FocusItem rather than registering a second stop of its own.
  const focusable = useFocusable({ id: focusId, disabled: !isActive, autoFocus })
  const live = focusable.isFocused
  const theme = useTheme()
  const colors = theme.colors
  const rule = theme.glyphs.rule
  const ellipsis = theme.glyphs.ellipsis
  // The query field keeps its own text, so emptying it is a fresh field.
  const [fieldKey, setFieldKey] = useState(0)
  const { cursor, setCursor } = useListCursor(items.length, {
    vimKeys: false,
    isActive: live,
  })
  // A new query is a new list: the cursor goes back to the first hit rather
  // than sitting on whatever index it held in the old one.
  useEffect(() => setCursor(0), [query, setCursor])
  const at = Math.min(cursor, Math.max(0, items.length - 1))

  const rows = rowsOf(items, query)
  const cursorRow = rows.findIndex((row) => isItemRow(row) && row.index === at)
  const budget = Math.max(1, maxRows)
  const start = Math.max(
    0,
    Math.min(cursorRow - Math.floor(budget / 2), rows.length - budget),
  )
  const visible = rows.slice(start, start + budget)
  const scrolls = rows.length > budget
  const hasMarkers = items.some((item) => item.marker)
  const framed = frame === "overlay"
  const inner = framed ? width - 2 : width
  const lead = 3 + (hasMarkers ? 2 : 0)
  const showTrail = inner >= TRAIL_MIN_WIDTH
  const blank = spaces(inner)
  // A page keeps its shape: the rows it does not have are blank lines, so the
  // footer stays on the bottom edge while a query narrows the list.
  const spare = framed ? 0 : budget - visible.length
  // Before the first keystroke there are no rows and no verdict yet: the
  // hint holds the slot so the box keeps its shape, padded like every line.
  const note: PaletteMessage | undefined =
    typeof message === "string" ? { text: message } : message
  const emptyLine =
    note ?? (query.trim() === "" && emptyHint ? { text: emptyHint } : undefined)
  const errorMark =
    emptyLine?.tone === "error" ? statusVariant(theme, "error") : undefined
  const narrowed = total !== undefined && query.trim() !== ""
  const counter = narrowed
    ? `${items.length} of ${total}`
    : `${at + 1} of ${items.length}`
  const hintsWidth =
    hints.reduce(
      (total, [key, label]) =>
        total + stringWidth(key) + 1 + stringWidth(label),
      0,
    ) +
    Math.max(0, hints.length - 1) * 2
  // The counter shares the footer line; the hints are the keys that work, so
  // on a line too short for both it is the counter that goes.
  const counted =
    (scrolls || total !== undefined) &&
    hintsWidth + 2 + stringWidth(counter) <= inner - 2

  return (
    <Box
      flexDirection="column"
      borderStyle={framed ? theme.glyphs.border : undefined}
      borderColor={framed ? colors.info : undefined}
      backgroundColor={framed ? colors.track : undefined}
      width={width}
    >
      <Box width={inner}>
        <Text color={colors.accent}>{theme.icons === "ascii" ? " > " : " › "}</Text>
        <FocusItem focusable={focusable}>
        <TextInput
          key={fieldKey}
          defaultValue={query}
          placeholder={placeholder}
          onChange={onQueryChange}
          onSubmit={() => {
            const item = items[at]
            if (item) onSelect(item.id)
            else note?.onSubmit?.()
          }}
          onCancel={() => {
            if (query === "") return onClose?.()
            onQueryChange("")
            setFieldKey((key) => key + 1)
          }}
          isDisabled={!live}
        />
        </FocusItem>
        {/* The filler takes whatever width the query leaves and its text
            stretches across it, so the cells after the query are spaces,
            not the host — whatever the query length or caret position. */}
        <Box flexGrow={1} flexDirection="column">
          <Text> </Text>
        </Box>
      </Box>
      <Text dimColor>{" " + rule.repeat(inner - 2) + " "}</Text>
      {items.length === 0 && emptyLine?.text ? (
        errorMark ? (
          <Text color={errorMark.color}>
            {" " +
              padEndWidth(`${errorMark.icon} ${emptyLine.text}`, inner - 2) +
              " "}
          </Text>
        ) : (
          <Text dimColor>
            {" " + padEndWidth(emptyLine.text, inner - 2) + " "}
          </Text>
        )
      ) : null}
      {visible.map((row, line) => {
        if ("gap" in row) return <Text key={`gap:${line}`}>{blank}</Text>
        if (!isItemRow(row)) {
          // A plain bold word, on the default foreground: a heading names
          // what follows, and hue is kept for state.
          const title = row.header.toUpperCase()
          return (
            <Text key={`header:${row.header}`} wrap="truncate-end">
              {"  "}
              <Text bold>{title}</Text>
              {spaces(inner - 2 - stringWidth(title))}
            </Text>
          )
        }
        const { item } = row
        const active = row.index === at
        const room = inner - lead - 1
        const title = clip(item.title, room, ellipsis, item.highlight?.title)
        const column = Math.max(titleWidth ?? 0, stringWidth(title.shown))
        const trail = showTrail && item.trail ? item.trail : ""
        const trailWidth = trail ? stringWidth(trail) + 2 : 0
        const hintRoom = room - column - 2 - trailWidth
        const hint =
          item.hint && hintRoom > stringWidth(ellipsis)
            ? clip(item.hint, hintRoom, ellipsis, item.highlight?.hint)
            : undefined
        const used =
          column + (hint ? 2 + stringWidth(hint.shown) : 0) + trailWidth
        // One Text, priced to the cell: the row is exactly `inner` wide, so
        // nothing wraps and nothing underneath shows through.
        return (
          <Text key={item.id} wrap="truncate-end">
            <Text color={colors.accent} aria-hidden>
              {active ? ` ${theme.glyphs.pointer} ` : "   "}
            </Text>
            {hasMarkers ? (
              <Text color={item.markerColor}>{(item.marker ?? " ") + " "}</Text>
            ) : null}
            <Text bold={active}>
              {item.label ?? <Marked text={title.shown} ranges={title.ranges} />}
            </Text>
            {spaces(column - stringWidth(title.shown))}
            {hint ? (
              <>
                {"  "}
                <Marked text={hint.shown} ranges={hint.ranges} dim />
              </>
            ) : null}
            {spaces(room - used)}
            {trail ? (
              <>
                {"  "}
                <Marked text={trail} ranges={item.highlight?.trail} dim />
              </>
            ) : null}
            {" "}
          </Text>
        )
      })}
      {Array.from({ length: Math.max(0, spare - (items.length === 0 && emptyLine?.text ? 1 : 0)) }, (_, line) => (
        <Text key={`spare:${line}`}>{blank}</Text>
      ))}
      <Text dimColor>{" " + rule.repeat(inner - 2) + " "}</Text>
      {/* Drawn inline rather than with FooterHints: its column gaps are
          unwritten cells, which is where the host showed through the footer. */}
      <Text>
        {" "}
        {hints.map(([key, label], index) => (
          <React.Fragment key={key}>
            {index > 0 ? "  " : null}
            <Text>{key}</Text>
            <Text dimColor>{" " + label}</Text>
          </React.Fragment>
        ))}
        {counted ? (
          <>
            {spaces(inner - 2 - hintsWidth - stringWidth(counter))}
            <Text dimColor>{counter}</Text>{" "}
          </>
        ) : (
          spaces(inner - 1 - hintsWidth)
        )}
      </Text>
    </Box>
  )
}

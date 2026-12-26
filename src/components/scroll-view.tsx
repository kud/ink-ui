import React, {
  useState,
  useRef,
  useLayoutEffect,
  useEffect,
  useImperativeHandle,
  type Ref,
} from "react"
import { Box, Text, useInput, measureElement, type DOMElement } from "ink"
import { useFocusable } from "./focus.js"

// An inline run within a line — lets a single line mix styles (e.g. bold words,
// coloured `code`) the way glow renders markdown.
export type Span = {
  text: string
  color?: string
  bold?: boolean
  dim?: boolean
  italic?: boolean
}

// One rendered line of scrollable content. Consumers flatten their content into
// these (headers coloured/bold, body plain) and hand the array to ScrollView,
// which windows it by the *measured* viewport height and owns the scroll keys
// (↑↓/j/k/space/b/g/G). `spans`, when present, renders inline-styled runs.
export type StyledLine = {
  text: string
  color?: string
  bold?: boolean
  dim?: boolean
  spans?: Span[]
}

/** Where the window sits, reported to `onPositionChange`. All counts are in lines. */
export type ScrollPosition = {
  /** Index of the first visible line (0-based). */
  start: number
  /** Index one past the last visible line, so `end - start` lines are drawn. */
  end: number
  /** Every line the view was given. */
  total: number
  /** Lines above the window. */
  hiddenAbove: number
  /** Lines below the window: the "↓ N new below" count. */
  hiddenBelow: number
  /** True while `follow` is on and the view is pinned to the bottom. */
  following: boolean
}

/** Imperative handle, reached through `ref`. */
export type ScrollViewHandle = {
  /** Jump to the first line. Releases following. */
  scrollToTop: () => void
  /** Jump to the last line. Resumes following when `follow` is on. */
  scrollToBottom: () => void
}

type ScrollViewProps = {
  lines: StyledLine[]
  // Show the "N–M / total" position indicator when content overflows.
  showIndicator?: boolean
  // Initial scroll offset — e.g. a log that resolves and wants to open on its
  // first error rather than the top.
  initialStart?: number
  // Whether the scroll keys are live. Set false to render the view inert while
  // another element owns input (e.g. a gallery previewing it unfocused).
  isActive?: boolean
  /** Id for `useFocusManager().focus(id)` when inside a `FocusScope`. */
  focusId?: string
  /** Take focus first when inside a `FocusScope`. */
  autoFocus?: boolean
  /**
   * Stay pinned to the bottom as `lines` grows, as a log or a chat does. Off
   * by default, which leaves the view exactly as it was. Scrolling up
   * releases it; reaching the bottom again (by scrolling, `G` or
   * `scrollToBottom`) resumes it. Turning the prop on jumps to the bottom.
   */
  follow?: boolean
  /**
   * Called on mount and whenever the window, the line count or the following
   * state changes: enough to draw "↓ 2 new below" outside the view. Counts
   * are lines, not the consumer's items: map them if one item spans several.
   */
  onPositionChange?: (position: ScrollPosition) => void
  /** Reaches `scrollToTop` / `scrollToBottom` for the consumer's own keys. */
  ref?: Ref<ScrollViewHandle>
}

export const ScrollView = ({
  lines,
  showIndicator = true,
  initialStart = 0,
  isActive = true,
  focusId,
  autoFocus,
  follow = false,
  onPositionChange,
  ref: handleRef,
}: ScrollViewProps) => {
  const { isFocused } = useFocusable({
    id: focusId,
    disabled: !isActive,
    autoFocus,
  })
  const ref = useRef<DOMElement | null>(null)
  const [height, setHeight] = useState(1)
  const [start, setStart] = useState(initialStart)
  const [following, setFollowing] = useState(follow)

  // Honour a changed initial position after mount — useState ignores prop
  // changes once initialised.
  useEffect(() => setStart(initialStart), [initialStart])

  // Turning follow on pins the view; turning it off lets go where it stands.
  useEffect(() => setFollowing(follow), [follow])

  // Measure the space the viewport actually gets from its flex parent rather
  // than guessing chrome with a constant — this is what stops content from
  // drawing taller than the terminal (which ghosts in alternate-screen mode).
  useLayoutEffect(() => {
    if (!ref.current) return
    const { height: h } = measureElement(ref.current)
    if (h > 0 && h !== height) setHeight(h)
  })

  const maxStart = Math.max(0, lines.length - height)
  const pinned = follow && following
  const clamped = pinned ? maxStart : Math.min(start, maxStart)

  // The window as last drawn, so a key moves from where the reader is even
  // when the stored offset is stale (it is not read while pinned).
  const live = useRef({ clamped, maxStart })
  live.current = { clamped, maxStart }

  const moveTo = (target: number) => {
    const next = Math.max(0, Math.min(live.current.maxStart, target))
    live.current = { clamped: next, maxStart: live.current.maxStart }
    setStart(next)
    if (follow) setFollowing(next >= live.current.maxStart)
  }

  useImperativeHandle(handleRef, () => ({
    scrollToTop: () => moveTo(0),
    scrollToBottom: () => moveTo(Infinity),
  }))

  useInput(
    (input, key) => {
      const at = live.current.clamped
      if (key.downArrow || input === "j") moveTo(at + 1)
      if (key.upArrow || input === "k") moveTo(at - 1)
      if (input === " " || key.pageDown || input === "f") moveTo(at + height)
      if (key.pageUp || input === "b") moveTo(at - height)
      if (input === "g") moveTo(0)
      if (input === "G") moveTo(Infinity)
    },
    { isActive: isFocused },
  )

  const visible = lines.slice(clamped, clamped + height)
  const hasMore = lines.length > height
  const atEnd = clamped >= maxStart

  const end = clamped + visible.length
  const report = useRef(onPositionChange)
  report.current = onPositionChange
  useEffect(() => {
    report.current?.({
      start: clamped,
      end,
      total: lines.length,
      hiddenAbove: clamped,
      hiddenBelow: lines.length - end,
      following: pinned,
    })
  }, [clamped, end, lines.length, pinned])

  return (
    <Box flexDirection="column" flexGrow={1}>
      <Box ref={ref} flexDirection="column" flexGrow={1} overflow="hidden">
        {visible.map((l, i) =>
          l.spans ? (
            <Text key={i} wrap="truncate-end">
              {l.spans.map((s, j) => (
                <Text
                  key={j}
                  color={s.color}
                  bold={s.bold}
                  dimColor={s.dim}
                  italic={s.italic}
                >
                  {s.text}
                </Text>
              ))}
              {l.spans.length === 0 ? " " : ""}
            </Text>
          ) : (
            <Text
              key={i}
              color={l.color}
              bold={l.bold}
              dimColor={l.dim}
              wrap="truncate-end"
            >
              {l.text || " "}
            </Text>
          ),
        )}
      </Box>
      {showIndicator && hasMore && (
        <Text dimColor>
          {`  ${clamped + 1}–${clamped + visible.length} / ${lines.length}` +
            (atEnd ? "  (end)" : "  ↓ j/space")}
        </Text>
      )}
    </Box>
  )
}

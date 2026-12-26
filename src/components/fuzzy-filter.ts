import type { MatchRange, PaletteHighlight, PaletteItem } from "./command-palette.js"

type Match = { rank: number; highlight?: PaletteHighlight }

// The ranks, best first. A name that says the query outranks everything said
// about the name, and letters merely found in order come last: a query that
// appears verbatim is the one the reader typed on purpose, a subsequence hit
// is a guess on their behalf.
const EXACT = 0
const PREFIX = 1
const INSIDE = 2
const KEYWORD = 3
const DESCRIPTION = 4
const LETTERS = 5
const RANKS = 6

// `cfg` finds `config`: every character of the query, in order, not
// necessarily adjacent. Returns the cells it landed on as merged ranges, so
// the palette can mark them.
const lettersIn = (needle: string, haystack: string): MatchRange[] | undefined => {
  const ranges: MatchRange[] = []
  let at = 0
  for (let index = 0; index < haystack.length && at < needle.length; index++) {
    if (haystack[index] !== needle[at]) continue
    const last = ranges[ranges.length - 1]
    if (last && last[1] === index) last[1] = index + 1
    else ranges.push([index, index + 1])
    at++
  }
  return at === needle.length ? ranges : undefined
}

const found = (haystack: string | undefined, needle: string): MatchRange[] | undefined => {
  const at = (haystack ?? "").toLowerCase().indexOf(needle)
  return at < 0 ? undefined : [[at, at + needle.length]]
}

const matchOf = (item: PaletteItem, query: string): Match | undefined => {
  const title = item.title.toLowerCase()
  const inTitle = found(title, query)
  if (inTitle) {
    const rank = title === query ? EXACT : inTitle[0][0] === 0 ? PREFIX : INSIDE
    return { rank, highlight: { title: inTitle } }
  }
  const keywords = [item.group ?? "", ...(item.keywords ?? [])]
  if (keywords.some((keyword) => keyword.toLowerCase().includes(query))) {
    // A keyword is not drawn, so the row would give no reason for being
    // here; the trail often says the same word, and is marked when it does.
    const inTrail = found(item.trail, query)
    return { rank: KEYWORD, highlight: inTrail && { trail: inTrail } }
  }
  const inHint = found(item.hint, query)
  if (inHint) return { rank: DESCRIPTION, highlight: { hint: inHint } }
  const letters = lettersIn(query, title)
  if (letters) return { rank: LETTERS, highlight: { title: letters } }
  return undefined
}

/**
 * The static-list half of a launcher, as a pure function: the items that match
 * `query`, best first. An item's name decides before anything said about it:
 * the name is the query, starts with it, or holds it; then a keyword or the
 * group holds it; then the hint does; then, last, the name has its letters in
 * order (`cfg` finds `config`). Letters in order are followed through the name
 * only: scattered across a description they match almost anything.
 *
 * Inside a rank the caller's order stands, so a host decides its own ties by
 * the order it hands the items over in.
 *
 * Each returned item is a copy carrying `highlight`: the cells that earned its
 * rank, in the field that earned it, for the palette to mark. An empty or
 * whitespace query returns the items unchanged — the palette then draws them
 * grouped — so a host that only ever has a fixed command tree can hand this
 * straight to `onQueryChange` and never filter itself.
 *
 * Deliberately NOT inside `CommandPalette`: the palette takes whatever rows the
 * host gives it and knows nothing about where they came from, which is what
 * lets a host derive rows from the query (a ticket key becomes two verbs) rather
 * than narrow a preset list. Both shapes share one component; only this helper
 * is optional.
 */
export const fuzzyFilter = (
  items: PaletteItem[],
  query: string,
): PaletteItem[] => {
  const q = query.trim().toLowerCase()
  if (!q) return items
  const ranked: PaletteItem[][] = Array.from({ length: RANKS }, () => [])
  for (const item of items) {
    const match = matchOf(item, q)
    if (!match) continue
    ranked[match.rank].push(
      match.highlight ? { ...item, highlight: match.highlight } : item,
    )
  }
  return ranked.flat()
}

export type MatchSegment = { text: string; marked: boolean }

/**
 * `text` cut at `ranges` into the runs a row draws: marked cells and the cells
 * between them. Pure, so the one decision a frame cannot show (a test frame
 * carries no escape codes) is still testable. A range past the end of the text
 * is clipped, which is what a truncated hint needs.
 */
export const matchSegments = (
  text: string,
  ranges: MatchRange[] = [],
): MatchSegment[] => {
  const segments: MatchSegment[] = []
  let at = 0
  for (const [start, end] of ranges) {
    const from = Math.max(at, Math.min(start, text.length))
    const to = Math.min(end, text.length)
    if (to <= from) continue
    if (from > at) segments.push({ text: text.slice(at, from), marked: false })
    segments.push({ text: text.slice(from, to), marked: true })
    at = to
  }
  if (at < text.length || segments.length === 0)
    segments.push({ text: text.slice(at), marked: false })
  return segments
}

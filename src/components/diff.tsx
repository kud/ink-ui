import React from "react"
import { Box, Text } from "ink"
import { useTheme } from "../theme/theme-provider.js"

export type DiffLineKind = "file" | "hunk" | "added" | "removed" | "context" | "note"

export type DiffLine = {
  kind: DiffLineKind
  /** The line's text, without its `+` / `-` / space marker. */
  text: string
  /** Line number in the old file, for `removed` and `context`. */
  oldNumber?: number
  /** Line number in the new file, for `added` and `context`. */
  newNumber?: number
}

const HUNK = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@ ?(.*)$/

/**
 * A unified diff, as `git diff` or GitHub's `diff_hunk` writes it, split into
 * lines that know what they are and where they sit. Git's own headers
 * (`diff --git`, `index`, `---`) are dropped; `+++ b/path` becomes the file
 * line. Exported for its test and for a host that wants to count or window
 * the lines before drawing them.
 */
export const parseDiff = (patch: string): DiffLine[] => {
  const lines: DiffLine[] = []
  let oldNumber = 0
  let newNumber = 0
  let inHunk = false
  // A trailing newline ends the last line; it does not start another.
  const body = patch.replace(/\r\n/g, "\n").replace(/\n$/, "")
  for (const raw of body.split("\n")) {
    if (raw.startsWith("diff --git") || raw.startsWith("index ")) continue
    if (raw.startsWith("--- ")) continue
    if (raw.startsWith("+++ ")) {
      const path = raw.slice(4).replace(/^b\//, "")
      lines.push({ kind: "file", text: path })
      continue
    }
    const hunk = HUNK.exec(raw)
    if (hunk) {
      oldNumber = Number(hunk[1])
      newNumber = Number(hunk[2])
      inHunk = true
      lines.push({ kind: "hunk", text: raw })
      continue
    }
    if (raw.startsWith("\\")) {
      lines.push({ kind: "note", text: raw.slice(1).trim() })
      continue
    }
    const marker = raw[0]
    const text = raw.slice(1)
    if (marker === "+") lines.push({ kind: "added", text, newNumber: newNumber++ })
    else if (marker === "-") lines.push({ kind: "removed", text, oldNumber: oldNumber++ })
    // An empty line inside a hunk is a blank context line whose leading
    // space an editor or an API trimmed away.
    else if (marker === " " || (raw === "" && inHunk))
      lines.push({ kind: "context", text, oldNumber: oldNumber++, newNumber: newNumber++ })
  }
  return lines
}

const MARKER: Record<"added" | "removed" | "context", string> = {
  added: "+",
  removed: "-",
  context: " ",
}

type DiffProps = {
  /** A unified diff: `git diff` output, or a review comment's `diff_hunk`. */
  patch: string
  /** Draw the old and new line numbers in a gutter. Defaults to true. */
  lineNumbers?: boolean
}

/**
 * A unified diff. The `+` / `-` gutter carries each change, so the diff reads
 * the same piped, in `NO_COLOR` or to a colourblind eye; the `added` /
 * `removed` inks only reinforce it. Unchanged lines are context, drawn in
 * `secondary`, so the changes are the brightest thing on screen. Lines are
 * truncated rather than wrapped to keep the gutter straight — window a long
 * diff with `ScrollView`.
 */
export const Diff = ({ patch, lineNumbers = true }: DiffProps) => {
  const theme = useTheme()
  const lines = parseDiff(patch)
  const widest = lines.reduce(
    (max, line) => Math.max(max, line.oldNumber ?? 0, line.newNumber ?? 0),
    0,
  )
  const width = String(widest).length
  const number = (n: number | undefined) =>
    n === undefined ? " ".repeat(width) : String(n).padStart(width)

  return (
    <Box flexDirection="column">
      {lines.map((line, index) => {
        if (line.kind === "file")
          return (
            <Text key={index} bold wrap="truncate-end">
              {line.text}
            </Text>
          )
        if (line.kind === "hunk")
          return (
            <Text key={index} color={theme.colors.muted} wrap="truncate-end">
              {line.text}
            </Text>
          )
        if (line.kind === "note")
          return (
            <Text key={index} color={theme.colors.muted} wrap="truncate-end">
              {`${lineNumbers ? " ".repeat(width * 2 + 2) : ""}  ${line.text}`}
            </Text>
          )
        const color =
          line.kind === "added"
            ? theme.colors.added
            : line.kind === "removed"
              ? theme.colors.removed
              : theme.colors.secondary
        return (
          <Box key={index}>
            {lineNumbers ? (
              <Box flexShrink={0}>
                <Text color={theme.colors.muted} aria-hidden>
                  {`${number(line.oldNumber)} ${number(line.newNumber)} `}
                </Text>
              </Box>
            ) : null}
            <Box flexShrink={0}>
              <Text color={color} aria-label={line.kind === "context" ? undefined : `${line.kind}:`}>
                {`${MARKER[line.kind]} `}
              </Text>
            </Box>
            <Text color={color} wrap="truncate-end">
              {line.text || " "}
            </Text>
          </Box>
        )
      })}
    </Box>
  )
}

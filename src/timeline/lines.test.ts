import stringWidth from "string-width"
import { describe, expect, it } from "vitest"
import { createTheme } from "../theme/theme.js"
import { detectEnvironment } from "../theme/terminal.js"
import {
  noteLines,
  stateLines,
  stripEscapes,
  tailLines,
  titleLines,
  wrap,
} from "./lines.js"

const env = {
  TERM: "xterm-256color",
  COLORTERM: "truecolor",
  LANG: "en_GB.UTF-8",
}
const coloured = createTheme({
  capabilities: detectEnvironment(env, { isTTY: true }),
})
const plain = createTheme({
  capabilities: detectEnvironment(env, { isTTY: false }),
})

const RED = "\u001B[31m"
const RESET = "\u001B[0m"

describe("wrap", () => {
  it("breaks on spaces and starts a long word on its own line", () => {
    expect(wrap("see the very-long-word here", 10)).toEqual([
      "see the",
      "very-long-",
      "word here",
    ])
  })

  it("never exceeds the room with wide characters, nor splits one", () => {
    for (const line of wrap("日本語のとても長い言葉 👩‍👩‍👧 and more", 7))
      expect(stringWidth(line)).toBeLessThanOrEqual(7)
    expect(wrap("👩‍👩‍👧👩‍👩‍👧", 2)).toEqual(["👩‍👩‍👧", "👩‍👩‍👧"])
  })

  it("keeps the spacing of text that already fits", () => {
    expect(wrap("a   b", 10)).toEqual(["a   b"])
    expect(wrap("", 10)).toEqual([""])
  })
})

describe("colour", () => {
  it("says the same words with and without it", () => {
    for (const state of [
      "done",
      "stopped",
      "skipped",
      "asking",
      "answered",
      "unanswered",
    ] as const) {
      const [line] = stateLines({ theme: coloured, width: 80 }, state, "Build")
      expect(line).toContain("\u001B[")
      expect(stripEscapes(line!)).toBe(
        stateLines({ theme: plain, width: undefined }, state, "Build")[0],
      )
    }
  })

  it("never leaks from wrapped text onto the rail", () => {
    const lines = noteLines(
      { theme: coloured, width: 27 },
      `${RED}one two three four five six seven${RESET} end`,
    )
    expect(lines.length).toBeGreaterThan(1)
    for (const line of lines) {
      const rail = line.slice(0, line.indexOf("│"))
      expect(rail).not.toContain(RED)
      expect(line.match(/\u001B\[[\d;]*m/g)?.at(-1)).toBe(RESET)
    }
    expect(lines[1]).toContain(RED)
  })

  it("drops cursor codes from outside text, and every code without colour", () => {
    const text = `${RED}bad${RESET}\u001B[2J\u001B[1A news`
    expect(noteLines({ theme: coloured, width: 80 }, text)[0]).toContain(
      `${RED}bad${RESET} news`,
    )
    expect(noteLines({ theme: plain, width: undefined }, text)).toEqual([
      "│             bad news",
    ])
  })
})

it("indents the ending's continuation lines without a rail", () => {
  expect(
    stateLines({ theme: plain, width: 30 }, "done", "Published to everyone", {
      last: true,
    }),
  ).toEqual(["✓  done       Published to", "              everyone"])
})

it("lines a note up with the steps only when forty cells are left for it", () => {
  const at = (width: number | undefined) =>
    noteLines({ theme: plain, width }, "Changed")
  expect(at(undefined)).toEqual(["│             Changed"])
  expect(at(54)).toEqual(["│             Changed"])
  expect(at(53)).toEqual(["│  Changed"])
})

it("drops a note's empty lines at both ends, not its indentation", () => {
  expect(noteLines({ theme: plain, width: 40 }, "\n\n  a\n\nb\n\n")).toEqual([
    "│    a",
    "│",
    "│  b",
  ])
})

it("puts one cell on the rail for every state, Nerd Font icons or not", () => {
  const states = [
    "running",
    "done",
    "stopped",
    "skipped",
    "asking",
    "answered",
    "unanswered",
  ] as const
  for (const icons of ["unicode", "nerd", "ascii"] as const) {
    const theme = createTheme({ icons })
    for (const state of states) {
      const [line] = stateLines({ theme, width: 80 }, state, "Build")
      const text = stripEscapes(line!)
      expect(text).toMatch(/^[^\uE000-\uF8FF]  \w/)
      expect(stringWidth(text.slice(0, text.indexOf("Build")))).toBe(14)
    }
  }
})

it("puts the ending's text in bold, never dimmed", () => {
  for (const state of ["done", "stopped", "skipped"] as const) {
    const lines = stateLines(
      { theme: coloured, width: 30 },
      state,
      "Nothing was published",
      { last: true },
    )
    expect(lines).toHaveLength(2)
    expect(lines[0]).toMatch(/\u001B\[1mNothing was\u001B\[0m$/)
    expect(lines[1]).toMatch(/^ {14}\u001B\[1mpublished\u001B\[0m$/)
  }
})

it("wraps a long title along the rail", () => {
  expect(
    titleLines(
      { theme: plain, width: 24 },
      "Release every package in the workspace",
    ),
  ).toEqual(["┌  Release every package", "│  in the workspace"])
})

describe("pending and tailLines", () => {
  it("draws pending with no word, dimmed text in column 15, and dot in ASCII", () => {
    const [unicode] = stateLines(
      { theme: coloured, width: 80 },
      "pending",
      "Build",
    )
    expect(unicode).toContain("\u001B[")
    expect(stripEscapes(unicode!)).toBe("○             Build")

    const asciiTheme = createTheme({ icons: "ascii" })
    const [ascii] = stateLines(
      { theme: asciiTheme, width: 80 },
      "pending",
      "Build",
    )
    expect(stripEscapes(ascii!)).toBe(".             Build")

    const nerdTheme = createTheme({ icons: "nerd" })
    const [nerd] = stateLines(
      { theme: nerdTheme, width: 80 },
      "pending",
      "Build",
    )
    expect(stripEscapes(nerd!)).toBe("○             Build")
  })

  it("caps tailLines at five rows with an 'and N more' summary", () => {
    expect(tailLines({ theme: plain, width: 80 }, [])).toEqual([])
    expect(
      tailLines({ theme: plain, width: 80 }, ["A", "B", "C", "D", "E"]),
    ).toEqual([
      "│",
      "○             A",
      "○             B",
      "○             C",
      "○             D",
      "○             E",
    ])
    expect(
      tailLines({ theme: plain, width: 80 }, ["A", "B", "C", "D", "E", "F"]),
    ).toEqual([
      "│",
      "○             A",
      "○             B",
      "○             C",
      "○             D",
      "○             and 2 more",
    ])
  })
})

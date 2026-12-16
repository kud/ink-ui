import stringWidth from "string-width"
import { describe, expect, it } from "vitest"
import { createTheme } from "../theme/theme.js"
import { detectEnvironment } from "../theme/terminal.js"
import { noteLines, stateLines, stripEscapes, wrap } from "./lines.js"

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
    for (const state of ["done", "stopped", "skipped", "asking"] as const) {
      const [line] = stateLines({ theme: coloured, width: 80 }, state, "Build")
      expect(line).toContain("\u001B[")
      expect(stripEscapes(line!)).toBe(
        stateLines({ theme: plain, width: undefined }, state, "Build")[0],
      )
    }
  })

  it("never leaks from wrapped text onto the rail", () => {
    const lines = noteLines(
      { theme: coloured, width: 24 },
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
      "│ bad news",
    ])
  })
})

it("indents the ending's continuation lines without a rail", () => {
  expect(
    stateLines({ theme: plain, width: 30 }, "done", "Published to everyone", {
      last: true,
    }),
  ).toEqual(["└ ✓ done       Published to", "               everyone"])
})

import React from "react"
import { readFileSync } from "node:fs"
import { render } from "ink-testing-library"
import { describe, it, expect } from "vitest"
import { Help } from "./help.js"
import type { HelpSpec } from "./help-layout.js"

const spec: HelpSpec = {
  name: "tmp",
  summary: "temporary file manager",
  direct: ["tmp <command> [options]"],
  interactive: [{ form: "tmp", note: "opens a picker" }],
  commands: [
    { term: "open", description: "open tmp folder in Finder" },
    { term: "clean", description: "move all contents to trash" },
  ],
  options: [
    { term: "-y, --yes", description: "do not ask" },
    { term: "--dry-run", description: "list what would be trashed, touch nothing" },
  ],
  examples: [{ command: "tmp clean --dry-run", note: "list what would be trashed" }, { command: "tmp prune --older 14" }],
  see: "ambre tools --help",
}

const trimLines = (text: string) =>
  text
    .split("\n")
    .map((line) => line.trimEnd())
    .join("\n")

describe("Help", () => {
  // The component and the string renderer share one layout, so the frame Ink
  // draws must be shui's fixture, line for line.
  it("draws the same lines as shui's full.txt", () => {
    const frame = render(<Help {...spec} columns={80} />).lastFrame() ?? ""
    const expected = readFileSync(new URL("./help.golden/full.txt", import.meta.url), "utf8")
    expect(trimLines(frame)).toBe(expected.replace(/\n$/, ""))
  })

  it("wraps descriptions under their own column", () => {
    const frame = render(<Help {...spec} columns={40} />).lastFrame() ?? ""
    expect(trimLines(frame)).toContain("  --dry-run   list what would be\n              trashed, touch nothing")
  })
})

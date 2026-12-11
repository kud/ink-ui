import React from "react"
import { render } from "ink-testing-library"
import { describe, it, expect } from "vitest"
import { Diff, parseDiff } from "./diff.js"

const patch = [
  "diff --git a/greet.ts b/greet.ts",
  "index 3b18e51..a9c4f2d 100644",
  "--- a/greet.ts",
  "+++ b/greet.ts",
  "@@ -8,3 +8,3 @@ export const greet",
  " import x",
  "-const a = 1",
  "+const a = 2",
  "",
  "\\ No newline at end of file",
  "",
].join("\n")

describe("parseDiff", () => {
  it("drops git's headers and keeps the file, hunk and lines", () => {
    expect(parseDiff(patch).map((line) => line.kind)).toEqual([
      "file",
      "hunk",
      "context",
      "removed",
      "added",
      "context",
      "note",
    ])
  })

  it("numbers lines from the hunk header, each side on its own count", () => {
    const lines = parseDiff(patch)
    expect(lines[2]).toMatchObject({ oldNumber: 8, newNumber: 8, text: "import x" })
    expect(lines[3]).toMatchObject({ oldNumber: 9, text: "const a = 1" })
    expect(lines[4]).toMatchObject({ newNumber: 9, text: "const a = 2" })
    expect(lines[5]).toMatchObject({ oldNumber: 10, newNumber: 10, text: "" })
  })

  it("reads a bare review-comment hunk with no git headers", () => {
    const lines = parseDiff("@@ -1 +1 @@\n-old\n+new")
    expect(lines.map((line) => line.kind)).toEqual(["hunk", "removed", "added"])
  })
})

describe("Diff", () => {
  it("carries each change in the gutter, so it reads without colour", () => {
    const frame = render(<Diff patch={patch} />).lastFrame() ?? ""
    expect(frame).toMatch(/^greet\.ts$/m)
    expect(frame).toMatch(/^ 9    - const a = 1$/m)
    expect(frame).toMatch(/^    9 \+ const a = 2$/m)
    expect(frame).toMatch(/^ 8  8   import x$/m)
  })

  it("drops the gutter numbers on request", () => {
    const frame = render(<Diff patch={patch} lineNumbers={false} />).lastFrame() ?? ""
    expect(frame).toMatch(/^- const a = 1$/m)
  })
})

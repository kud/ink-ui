import React from "react"
import { Box } from "ink"
import { render } from "ink-testing-library"
import { describe, it, expect } from "vitest"
import { Quote } from "./quote.js"
import { ThemeProvider } from "../theme/theme-provider.js"
import { createTheme } from "../theme/theme.js"

const rows = (frame: string | undefined) => (frame ?? "").split("\n")

describe("Quote", () => {
  it("puts the gutter on every line of multi-line text", () => {
    const { lastFrame } = render(<Quote>{"one\ntwo\nthree"}</Quote>)
    expect(rows(lastFrame())).toEqual(["  ┆ one", "  ┆ two", "  ┆ three"])
  })

  it("keeps the gutter on every line a long line wraps to", () => {
    const { lastFrame } = render(
      <Box width={14}>
        <Quote>alpha beta gamma delta epsilon</Quote>
      </Box>,
    )
    const lines = rows(lastFrame())
    expect(lines.length).toBeGreaterThan(1)
    for (const line of lines) expect(line.startsWith("  ┆ ")).toBe(true)
  })

  it("draws an optional label as the first line, inside the gutter", () => {
    const { lastFrame } = render(<Quote label="from codex">hello</Quote>)
    expect(rows(lastFrame())).toEqual(["  ┆ from codex", "  ┆ hello"])
  })

  it("draws no label line when none is given", () => {
    const { lastFrame } = render(<Quote>hello</Quote>)
    expect(rows(lastFrame())).toEqual(["  ┆ hello"])
  })

  it("is fenced by the glyph alone, so it holds without colour", () => {
    const theme = createTheme({ name: "plain" })
    const { lastFrame } = render(
      <ThemeProvider theme={theme}>
        <Quote label="from codex">{"a\nb"}</Quote>
      </ThemeProvider>,
    )
    expect(lastFrame()).not.toContain("\u001b[3")
    expect(rows(lastFrame())).toEqual(["  ┆ from codex", "  ┆ a", "  ┆ b"])
  })

  it("falls back to a 7-bit gutter on an ASCII theme", () => {
    const theme = createTheme({ icons: "ascii" })
    const { lastFrame } = render(
      <ThemeProvider theme={theme}>
        <Quote>{"a\nb"}</Quote>
      </ThemeProvider>,
    )
    expect(rows(lastFrame())).toEqual(["  : a", "  : b"])
  })
})

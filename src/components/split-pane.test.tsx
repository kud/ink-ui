import React from "react"
import { Text } from "ink"
import { render } from "ink-testing-library"
import { describe, it, expect } from "vitest"
import { SplitPane, resolveSplitLayout } from "./split-pane.js"
import { createTheme } from "../theme/theme.js"
import { ThemeProvider } from "../theme/theme-provider.js"
import { detectEnvironment } from "../theme/terminal.js"

describe("resolveSplitLayout", () => {
  it("keeps panes side by side at or above stackBelow and stacks below it", () => {
    const wide = resolveSplitLayout({ width: 80, ratio: 0.35, stackBelow: 60 })
    expect(wide.stacked).toBe(false)
    expect(wide.primaryWidth).toBeGreaterThan(20)
    expect(wide.secondaryWidth).toBeGreaterThan(40)

    const narrow = resolveSplitLayout({ width: 45, ratio: 0.35, stackBelow: 60 })
    expect(narrow.stacked).toBe(true)
    expect(narrow.primaryWidth).toBeUndefined()
  })
})

describe("SplitPane", () => {
  it("renders primary and secondary side by side with a vertical divider", () => {
    const { lastFrame } = render(
      <SplitPane
        width={70}
        primary={<Text>Items</Text>}
        secondary={<Text>Detail</Text>}
      />,
    )
    const frame = lastFrame() ?? ""
    expect(frame).toContain("Items")
    expect(frame).toContain("Detail")
    expect(frame).toContain("│")
  })

  it("stacks vertically with a horizontal divider when narrower than stackBelow", () => {
    const { lastFrame } = render(
      <SplitPane
        width={40}
        primary={<Text>Items</Text>}
        secondary={<Text>Detail</Text>}
      />,
    )
    const lines = (lastFrame() ?? "").split("\n")
    const itemsRow = lines.findIndex((l) => l.includes("Items"))
    const ruleRow = lines.findIndex((l) => l.includes("─"))
    const detailRow = lines.findIndex((l) => l.includes("Detail"))
    expect(itemsRow).toBeGreaterThanOrEqual(0)
    expect(ruleRow).toBeGreaterThan(itemsRow)
    expect(detailRow).toBeGreaterThan(ruleRow)
  })

  it("uses 7-bit ASCII dividers under an ASCII theme", () => {
    const asciiTheme = createTheme({
      icons: "ascii",
      capabilities: detectEnvironment({}, { isTTY: true }),
    })
    const { lastFrame } = render(
      <ThemeProvider theme={asciiTheme}>
        <SplitPane
          width={70}
          primary={<Text>Items</Text>}
          secondary={<Text>Detail</Text>}
        />
      </ThemeProvider>,
    )
    const frame = lastFrame() ?? ""
    expect(frame).toContain("|")
    expect(frame).not.toContain("│")
  })
})

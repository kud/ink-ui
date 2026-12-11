import React from "react"
import { render } from "ink-testing-library"
import { describe, it, expect } from "vitest"
import { EmptyState } from "./empty-state.js"

describe("EmptyState", () => {
  it("leads with a mark and states what came back", () => {
    const frame = render(<EmptyState title="Nothing open." />).lastFrame() ?? ""
    expect(frame).toMatch(/^ℹ Nothing open\./)
  })

  it("names the question asked and the keys that work from here", () => {
    const frame =
      render(
        <EmptyState
          title="Nothing open."
          detail="author:@me is:open"
          hints={[["r", "retry"]]}
        />,
      ).lastFrame() ?? ""
    const lines = frame.split("\n")
    expect(lines[2]).toContain("author:@me is:open")
    expect(frame).toMatch(/r retry/)
  })

  it("draws no hint row when there are none", () => {
    const frame = render(<EmptyState title="Nothing open." hints={[]} />).lastFrame() ?? ""
    expect(frame.trim().split("\n")).toHaveLength(1)
  })
})

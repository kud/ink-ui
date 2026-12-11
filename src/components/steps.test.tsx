import React from "react"
import { render } from "ink-testing-library"
import { describe, it, expect } from "vitest"
import { Steps, stepMark, type StepState } from "./steps.js"
import { createTheme } from "../theme/theme.js"
import type { TerminalCapabilities } from "../theme/terminal.js"

const caps = (over: Partial<TerminalCapabilities> = {}): TerminalCapabilities => ({
  ...createTheme().policy,
  colorLevel: "truecolor",
  background: "dark",
  reducedMotion: false,
  isTTY: true,
  ...over,
} as unknown as TerminalCapabilities)

describe("Steps", () => {
  it("draws each step with its label and detail", () => {
    const frame =
      render(
        <Steps
          steps={[
            { label: "Install", state: "success", detail: "1.2s" },
            { label: "Build", state: "pending" },
          ]}
        />,
      ).lastFrame() ?? ""
    expect(frame).toMatch(/✓ Install 1\.2s/)
    expect(frame).toMatch(/◌ Build/)
  })

  it("gives every settled state its own shape, so none needs colour", () => {
    const theme = createTheme()
    const states: Exclude<StepState, "running">[] = [
      "success",
      "error",
      "warning",
      "pending",
      "skipped",
    ]
    const icons = states.map((state) => stepMark(theme, state).icon)
    expect(new Set(icons).size).toBe(states.length)
  })

  it("draws a spinner frame, not a settled mark, for the running step", () => {
    const frame =
      render(<Steps steps={[{ label: "Test", state: "running" }]} animate={false} />).lastFrame() ??
      ""
    expect(frame).toContain("Test")
    expect(frame).not.toMatch(/[✓✗⚠◌]/)
  })

  it("falls back to 7-bit marks where the locale cannot draw unicode", () => {
    const theme = createTheme({ capabilities: caps({ unicode: false }) })
    expect(stepMark(theme, "success").icon).toBe("+")
    expect(stepMark(theme, "skipped").icon).toBe("-")
    expect(stepMark(theme, "pending").icon).toBe("o")
  })
})

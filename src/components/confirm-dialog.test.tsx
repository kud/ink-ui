import React from "react"
import { Box, Text } from "ink"
import { render } from "ink-testing-library"
import { describe, it, expect, vi } from "vitest"
import { LayerHost } from "./layers.js"
import { ConfirmDialog } from "./confirm-dialog.js"
import { createTheme } from "../theme/theme.js"
import { ThemeProvider } from "../theme/theme-provider.js"
import { detectEnvironment } from "../theme/terminal.js"

const ESC = String.fromCharCode(27)
const RIGHT = "\u001b[C"
const ENTER = "\r"
const delay = (ms = 60) => new Promise((resolve) => setTimeout(resolve, ms))
const settle = async () => {
  await delay()
  await delay()
}

describe("ConfirmDialog", () => {
  it("defaults focus to Cancel on tone='danger', shows warning glyph, and ignores bare y", async () => {
    const onConfirm = vi.fn()
    const onCancel = vi.fn()
    const { lastFrame, stdin } = render(
      <LayerHost width={70} height={14}>
        <Box flexDirection="column">
          <Text>Main screen</Text>
          <ConfirmDialog
            title="Delete branch?"
            message="This cannot be undone."
            confirmLabel="Delete"
            tone="danger"
            onConfirm={onConfirm}
            onCancel={onCancel}
          />
        </Box>
      </LayerHost>,
    )
    await settle()
    const frame = lastFrame() ?? ""
    expect(frame).toContain("⚠ Delete branch?")
    expect(frame).toContain("This cannot be undone.")
    expect(frame).toContain("[Cancel]")
    expect(frame).not.toContain("[Delete]")

    // Bare 'y' must NOT trigger destructive confirmation.
    stdin.write("y")
    await delay()
    expect(onConfirm).not.toHaveBeenCalled()

    // Pressing Enter while Cancel is focused cancels.
    stdin.write(ENTER)
    await delay()
    expect(onCancel).toHaveBeenCalledTimes(1)
    expect(onConfirm).not.toHaveBeenCalled()
  })

  it("moves focus with arrow keys and confirms on Enter", async () => {
    const onConfirm = vi.fn()
    const onCancel = vi.fn()
    const { lastFrame, stdin } = render(
      <LayerHost width={70} height={14}>
        <Box flexDirection="column">
          <Text>Main screen</Text>
          <ConfirmDialog
            title="Delete branch?"
            message="Delete feat/old-api?"
            confirmLabel="Delete"
            tone="danger"
            onConfirm={onConfirm}
            onCancel={onCancel}
          />
        </Box>
      </LayerHost>,
    )
    await settle()
    stdin.write(RIGHT)
    await delay()
    expect(lastFrame() ?? "").toContain("[Delete]")

    stdin.write(ENTER)
    await delay()
    expect(onConfirm).toHaveBeenCalledTimes(1)
    expect(onCancel).not.toHaveBeenCalled()
  })

  it("cancels on Esc and supports y/n on default tone", async () => {
    const onConfirm = vi.fn()
    const onCancel = vi.fn()
    const { stdin } = render(
      <LayerHost width={70} height={14}>
        <Box flexDirection="column">
          <Text>Main screen</Text>
          <ConfirmDialog
            title="Deploy build?"
            message="Ship v1.2.0 to staging."
            onConfirm={onConfirm}
            onCancel={onCancel}
          />
        </Box>
      </LayerHost>,
    )
    await settle()
    stdin.write("y")
    await delay()
    expect(onConfirm).toHaveBeenCalledTimes(1)

    stdin.write(ESC)
    await delay()
    expect(onCancel).toHaveBeenCalledTimes(1)
  })

  it("uses 7-bit ASCII warning glyph under an ASCII theme", async () => {
    const asciiTheme = createTheme({
      icons: "ascii",
      capabilities: detectEnvironment({}, { isTTY: true }),
    })
    const { lastFrame } = render(
      <ThemeProvider theme={asciiTheme}>
        <LayerHost width={70} height={14}>
          <Box flexDirection="column">
            <Text>Main screen</Text>
            <ConfirmDialog
              title="Delete branch?"
              message="Permanent."
              tone="danger"
              onConfirm={() => {}}
              onCancel={() => {}}
            />
          </Box>
        </LayerHost>
      </ThemeProvider>,
    )
    await settle()
    const frame = lastFrame() ?? ""
    expect(frame).toContain("! Delete branch?")
    expect(frame).not.toContain("⚠")
  })
})

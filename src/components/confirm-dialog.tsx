import React, { useState } from "react"
import { Box, Text, useInput } from "ink"
import type { ReactNode } from "react"
import { useTheme } from "../theme/theme-provider.js"
import type { Hint } from "./footer-hints.js"
import { Layer, useLayer } from "./layers.js"

export type ConfirmDialogTone = "default" | "danger"

export type ConfirmDialogProps = {
  /** Dialog heading. Prefixed with the warning glyph when `tone="danger"`. */
  title: string
  /** Body text or custom content explaining what will happen. */
  message: ReactNode
  /** Action label for the affirmative button. Defaults to `"Confirm"`. */
  confirmLabel?: string
  /** Action label for the dismissive button. Defaults to `"Cancel"`. */
  cancelLabel?: string
  /**
   * `"danger"` defaults focus to Cancel, prefixes the title with the warning
   * glyph, and disables the single-key `y` shortcut so Enter must be deliberate.
   */
  tone?: ConfirmDialogTone
  /** Which action starts focused. Defaults to `"cancel"` for danger, else `"confirm"`. */
  defaultFocus?: "confirm" | "cancel"
  /** Modal width in columns. Defaults to 52. */
  width?: number
  onConfirm: () => void
  onCancel: () => void
}

const ConfirmDialogBody = ({
  message,
  confirmLabel,
  cancelLabel,
  tone,
  defaultFocus,
  onConfirm,
  onCancel,
}: {
  message: ReactNode
  confirmLabel: string
  cancelLabel: string
  tone: ConfirmDialogTone
  defaultFocus: "confirm" | "cancel"
  onConfirm: () => void
  onCancel: () => void
}) => {
  const theme = useTheme()
  const { isTop } = useLayer()
  const [focused, setFocused] = useState<"confirm" | "cancel">(defaultFocus)

  useInput(
    (input, key) => {
      if (key.leftArrow || key.rightArrow || key.tab || input === "h" || input === "l") {
        setFocused((prev) => (prev === "cancel" ? "confirm" : "cancel"))
        return
      }
      if (key.return) {
        if (focused === "confirm") onConfirm()
        else onCancel()
        return
      }
      if (input === "n" || input === "N") {
        onCancel()
        return
      }
      if ((input === "y" || input === "Y") && tone !== "danger") {
        onConfirm()
      }
    },
    { isActive: isTop },
  )

  const confirmColor =
    focused === "confirm"
      ? tone === "danger"
        ? theme.colors.error
        : theme.colors.accent
      : theme.colors.muted
  const cancelColor =
    focused === "cancel" ? theme.colors.accent : theme.colors.muted

  return (
    <Box flexDirection="column">
      {typeof message === "string" || typeof message === "number" ? (
        <Text color={theme.colors.secondary}>{message}</Text>
      ) : (
        message
      )}
      <Box marginTop={1} gap={2}>
        <Text bold={focused === "cancel"} color={cancelColor}>
          {focused === "cancel" ? `[${cancelLabel}]` : ` ${cancelLabel} `}
        </Text>
        <Text bold={focused === "confirm"} color={confirmColor}>
          {focused === "confirm" ? `[${confirmLabel}]` : ` ${confirmLabel} `}
        </Text>
      </Box>
    </Box>
  )
}

/**
 * A modal confirmation dialog composed on `Layer` inside `LayerHost`.
 *
 * For destructive actions (`tone="danger"`), focus starts on Cancel, the title
 * carries the theme's warning glyph, and the one-key `y` shortcut is off so an
 * accidental keypress never destroys data. `esc` and `backspace` cancel via
 * `LayerHost` automatically.
 */
export const ConfirmDialog = ({
  title,
  message,
  confirmLabel = "Confirm",
  cancelLabel = "Cancel",
  tone = "default",
  defaultFocus,
  width = 52,
  onConfirm,
  onCancel,
}: ConfirmDialogProps) => {
  const theme = useTheme()
  const initialFocus = defaultFocus ?? (tone === "danger" ? "cancel" : "confirm")
  const heading = tone === "danger" ? `${theme.glyphs.warning} ${title}` : title
  const hints: Hint[] = [
    ["←→", "choose"],
    ["⏎", "confirm"],
  ]

  return (
    <Layer kind="modal" title={heading} width={width} onClose={onCancel} hints={hints}>
      <ConfirmDialogBody
        message={message}
        confirmLabel={confirmLabel}
        cancelLabel={cancelLabel}
        tone={tone}
        defaultFocus={initialFocus}
        onConfirm={onConfirm}
        onCancel={onCancel}
      />
    </Layer>
  )
}

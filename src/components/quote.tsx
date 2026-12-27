import React from "react"
import type { ReactNode } from "react"
import { Box, Text } from "ink"
import { spacing } from "../tokens.js"
import { useTheme } from "../theme/theme-provider.js"
import { paint } from "../theme/theme.js"

/** The gutter glyph; ASCII where the locale cannot draw `┆`. */
const GUTTER = "┆"
const ASCII_GUTTER = ":"

type QuoteProps = {
  /** The fenced text. Wraps to the parent's width, a gutter on every line. */
  children: ReactNode
  /** A dim line above the text, naming where it came from. */
  label?: string
}

/**
 * A fenced block for text that is not the app's own: another party's message,
 * a log excerpt, a model reply. A dim `┆` gutter runs down every line (wrapped
 * lines included), the block sits one level in, and the text takes the
 * `secondary` tone so it reads as quoted without being dimmed to furniture.
 * The fence is the glyph, never the colour, so it survives `NO_COLOR` and a
 * screen reader.
 *
 * Quote does not sanitise. Foreign text can carry escape sequences, control
 * characters and look-alike glyphs that redraw the terminal or forge the
 * gutter; strip them before they reach `children`.
 */
export const Quote = ({ children, label }: QuoteProps) => {
  const theme = useTheme()
  const gutterColor = paint(theme, theme.colors.dim)
  const ascii = theme.icons === "ascii"
  const gutter = ascii ? ASCII_GUTTER : GUTTER
  return (
    <Box
      marginLeft={spacing.sm}
      paddingLeft={1}
      flexDirection="column"
      borderStyle={{
        top: "",
        bottom: "",
        left: gutter,
        right: "",
        topLeft: "",
        topRight: "",
        bottomLeft: "",
        bottomRight: "",
      }}
      borderTop={false}
      borderBottom={false}
      borderRight={false}
      borderColor={gutterColor}
    >
      {label && (
        <Text color={gutterColor} dimColor={!gutterColor}>
          {label}
        </Text>
      )}
      <Text color={paint(theme, theme.colors.secondary)}>{children}</Text>
    </Box>
  )
}

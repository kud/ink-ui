import React from "react"
import { Box, Text, useStdout } from "ink"
import { useTheme } from "../theme/theme-provider.js"
import type { Theme } from "../theme/theme.js"
import { layoutHelp } from "./help-layout.js"
import type { HelpHue, HelpSpec } from "./help-layout.js"

export type HelpProps = HelpSpec & {
  /** Layout width. Defaults to the terminal's columns. */
  columns?: number
}

const hueColor = (theme: Theme, hue: HelpHue): string | undefined => {
  if (!theme.policy.color) return undefined
  if (hue === "name") return theme.colors.accent
  if (theme.name === "minimal" || theme.colorLevel === "ansi16") return "cyan"
  // Cell 110 is tuned to a dark ground and washes out on a light one.
  return theme.background === "light" ? theme.colors.info : "ansi256(110)"
}

/**
 * The shared CLI help layout inside an Ink tree — the same lines `renderHelp`
 * prints, drawn as `<Text>` so Ink owns the escapes. Presentational: no keys.
 *
 * Not exported from the package until the CLI design system specifies help
 * (`npm run check:spec`).
 */
export const Help = ({ columns, ...spec }: HelpProps) => {
  const { stdout } = useStdout()
  const theme = useTheme()
  const lines = layoutHelp(spec, {
    columns: columns ?? (stdout as { columns?: number } | undefined)?.columns,
    unicode: theme.policy.unicode,
  })
  return (
    <Box flexDirection="column">
      {lines.map((line, i) => (
        <Text key={i}>
          {line.length === 0
            ? " "
            : line.map(({ text, style }, j) =>
                style ? (
                  <Text
                    key={j}
                    bold={style.bold}
                    dimColor={style.dim}
                    italic={style.italic}
                    color={style.hue ? hueColor(theme, style.hue) : undefined}
                  >
                    {text}
                  </Text>
                ) : (
                  text
                ),
              )}
        </Text>
      ))}
    </Box>
  )
}

import React from "react"
import { Box, Text } from "ink"
import { useTheme } from "../theme/theme-provider.js"
import { FooterHints, type Hint } from "./footer-hints.js"

type EmptyStateProps = {
  /** What came back, as a sentence: `Nothing open.` The answer, so it is bright. */
  title: string
  /**
   * The question that came back empty — the scope, the filter, the query —
   * so the reader can confirm it asked the right one. Drawn dim.
   */
  detail?: React.ReactNode
  /** What the reader can do from here: `[["r", "retry"], ["/", "filter"]]`. */
  hints?: Hint[]
}

/**
 * A list, a body or a search that came back with nothing in it. Not an
 * error — that is `Alert` — so the mark is the quiet `ℹ` in the muted ink,
 * and the sentence carries the news. Presentational: the hints are drawn,
 * never bound, so the keys stay the host's.
 */
export const EmptyState = ({ title, detail, hints }: EmptyStateProps) => {
  const theme = useTheme()
  return (
    <Box flexDirection="column">
      <Box gap={1}>
        <Box flexShrink={0}>
          <Text color={theme.colors.muted} aria-label="empty:">
            {theme.glyphs.info}
          </Text>
        </Box>
        <Text>{title}</Text>
      </Box>
      {detail ? (
        <Box marginTop={1}>
          {typeof detail === "string" || typeof detail === "number" ? (
            <Text color={theme.colors.muted}>{detail}</Text>
          ) : (
            detail
          )}
        </Box>
      ) : null}
      {hints && hints.length > 0 ? (
        <Box marginTop={1}>
          <FooterHints hints={hints} />
        </Box>
      ) : null}
    </Box>
  )
}

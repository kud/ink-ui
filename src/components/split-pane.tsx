import React from "react"
import { Box } from "ink"
import type { ReactNode } from "react"
import { useTheme } from "../theme/theme-provider.js"
import { Divider } from "./divider.js"

export type SplitPaneProps = {
  /** Leading pane (left when side-by-side, top when stacked). */
  primary: ReactNode
  /** Trailing pane (right when side-by-side, bottom when stacked). */
  secondary: ReactNode
  /**
   * Fraction of space given to `primary` in side-by-side mode, between 0.1 and
   * 0.9. Defaults to 0.35.
   */
  ratio?: number
  /** Available width in cells. Needed for automatic stacking below `stackBelow`. */
  width?: number
  /**
   * Column threshold below which the panes stack vertically. Defaults to 60
   * (`width.narrow` in the CLI design system).
   */
  stackBelow?: number
  /** Draw a `dim` rule between the two panes. Defaults to true. */
  divider?: boolean
  /** Cells (or lines when stacked) between a pane and the divider. Defaults to 1. */
  gap?: number
}

export type SplitLayout = {
  stacked: boolean
  primaryGrow: number
  secondaryGrow: number
  primaryWidth?: number
  secondaryWidth?: number
}

/**
 * Pure layout solver for SplitPane: decides whether to stack vertically and
 * calculates exact pane widths (when `width` is known) or integer flex weights.
 */
export const resolveSplitLayout = ({
  width,
  ratio = 0.35,
  stackBelow = 60,
  divider = true,
  gap = 1,
}: Pick<SplitPaneProps, "width" | "ratio" | "stackBelow" | "divider" | "gap">): SplitLayout => {
  const clamped = Math.min(0.9, Math.max(0.1, ratio))
  const stacked = width !== undefined && width < stackBelow
  const primaryGrow = Math.round(clamped * 100)
  const secondaryGrow = 100 - primaryGrow
  if (stacked || width === undefined) {
    return { stacked, primaryGrow, secondaryGrow }
  }
  const chrome = divider ? 1 + gap * 2 : gap
  const available = Math.max(2, width - chrome)
  const primaryWidth = Math.max(1, Math.floor(available * clamped))
  const secondaryWidth = Math.max(1, available - primaryWidth)
  return { stacked: false, primaryGrow, secondaryGrow, primaryWidth, secondaryWidth }
}

/**
 * A master/detail two-pane layout with a configurable split ratio, subtle
 * `dim` divider (`│`/`─`, or `|`/`-` in ASCII), and automatic vertical stack
 * below `stackBelow` (default 60 columns). Presentational: binds no keys.
 */
export const SplitPane = ({
  primary,
  secondary,
  ratio = 0.35,
  width,
  stackBelow = 60,
  divider = true,
  gap = 1,
}: SplitPaneProps) => {
  const theme = useTheme()
  const layout = resolveSplitLayout({ width, ratio, stackBelow, divider, gap })

  if (layout.stacked) {
    return (
      <Box flexDirection="column" width={width}>
        <Box flexDirection="column">{primary}</Box>
        {divider ? (
          <Box marginY={gap > 0 ? 0 : 0}>
            <Divider width={width} />
          </Box>
        ) : gap > 0 ? (
          <Box height={gap} />
        ) : null}
        <Box flexDirection="column">{secondary}</Box>
      </Box>
    )
  }

  return (
    <Box flexDirection="row" width={width} flexGrow={1}>
      <Box
        flexDirection="column"
        width={layout.primaryWidth}
        flexGrow={layout.primaryWidth === undefined ? layout.primaryGrow : undefined}
        flexBasis={layout.primaryWidth === undefined ? 0 : undefined}
        flexShrink={layout.primaryWidth === undefined ? 1 : 0}
        paddingRight={gap}
      >
        {primary}
      </Box>
      {divider ? (
        <Box
          flexDirection="column"
          width={layout.secondaryWidth !== undefined ? layout.secondaryWidth + 1 + gap : undefined}
          flexGrow={layout.secondaryWidth === undefined ? layout.secondaryGrow : undefined}
          flexBasis={layout.secondaryWidth === undefined ? 0 : undefined}
          borderStyle={{
            top: "",
            bottom: "",
            right: "",
            topLeft: "",
            topRight: "",
            bottomLeft: "",
            bottomRight: "",
            left: theme.glyphs.divider,
          }}
          borderLeft
          borderTop={false}
          borderBottom={false}
          borderRight={false}
          borderColor={theme.colors.dim}
          paddingLeft={gap}
        >
          {secondary}
        </Box>
      ) : (
        <Box
          flexDirection="column"
          width={layout.secondaryWidth}
          flexGrow={layout.secondaryWidth === undefined ? layout.secondaryGrow : undefined}
          flexBasis={layout.secondaryWidth === undefined ? 0 : undefined}
        >
          {secondary}
        </Box>
      )}
    </Box>
  )
}

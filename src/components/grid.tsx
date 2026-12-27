import React from "react"
import { Box } from "ink"
import type { ReactNode } from "react"

export type GridProps = {
  /** Target number of equal-width columns. Defaults to 2. */
  columns?: number
  /**
   * Minimum width (in cells) per column. When `width` is also given, reduces
   * the effective column count so no cell drops below `minColumnWidth`.
   */
  minColumnWidth?: number
  /** Available width in cells. Omit to let Ink size each equal column fluidly. */
  width?: number
  /** Horizontal gap between columns in cells. Defaults to 2. */
  columnGap?: number
  /** Vertical gap between rows in lines. Defaults to 1. */
  rowGap?: number
  children: ReactNode
}

/**
 * Pure sizing helper: computes how many columns fit cleanly within `width`
 * without shrinking any cell below `minColumnWidth`. Exported for tests and
 * hosts that want to compute cell widths up front.
 */
export const resolveGridColumns = ({
  columns = 2,
  minColumnWidth,
  width,
  columnGap = 2,
}: Pick<GridProps, "columns" | "minColumnWidth" | "width" | "columnGap">): number => {
  const target = Math.max(1, Math.floor(columns))
  if (width === undefined || minColumnWidth === undefined) return target
  const minCell = Math.max(1, Math.floor(minColumnWidth))
  const gap = Math.max(0, Math.floor(columnGap))
  for (let count = target; count >= 1; count--) {
    if (count * minCell + (count - 1) * gap <= width) return count
  }
  return 1
}

/**
 * Equal-width multi-column grid layout for metric cards, tiles and dashboard
 * blocks. Presentational: binds no keys, and collapses cleanly to fewer
 * columns when `width` and `minColumnWidth` are provided.
 */
export const Grid = ({
  columns = 2,
  minColumnWidth,
  width,
  columnGap = 2,
  rowGap = 1,
  children,
}: GridProps) => {
  const items = React.Children.toArray(children)
  if (items.length === 0) return null

  const cols = resolveGridColumns({ columns, minColumnWidth, width, columnGap })
  const rows: ReactNode[][] = []
  for (let i = 0; i < items.length; i += cols) {
    rows.push(items.slice(i, i + cols))
  }

  return (
    <Box flexDirection="column" gap={rowGap} width={width}>
      {rows.map((row, rowIndex) => (
        <Box key={rowIndex} flexDirection="row" gap={columnGap} width={width}>
          {row.map((cell, cellIndex) => (
            <Box key={cellIndex} flexGrow={1} flexBasis={0} flexDirection="column">
              {cell}
            </Box>
          ))}
          {row.length < cols
            ? Array.from({ length: cols - row.length }, (_, padIndex) => (
                <Box key={`pad-${padIndex}`} flexGrow={1} flexBasis={0} />
              ))
            : null}
        </Box>
      ))}
    </Box>
  )
}

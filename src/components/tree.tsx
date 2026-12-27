import React from "react"
import { Box, Text } from "ink"
import { useTheme } from "../theme/theme-provider.js"
import type { GlyphSet } from "../theme/glyph-set.js"

export type TreeNode = {
  label: React.ReactNode
  /** Stable identity among its siblings. Defaults to the position. */
  key?: string
  children?: TreeNode[]
  /**
   * Draw the children. Defaults to true; when false the node shows how many
   * it holds (`+3`), so a folded branch never reads as a leaf.
   */
  expanded?: boolean
}

export type TreeRow = {
  key: string
  /** The connector drawn before the label, already padded: `│  ├─ `. */
  prefix: string
  label: React.ReactNode
  depth: number
  /** Children hidden by `expanded: false`, or 0. */
  folded: number
}

/**
 * The visible rows of a tree, in reading order, with each row's connector
 * worked out from its ancestors: a trunk where an ancestor has siblings still
 * to come, blank space where it was the last. Roots draw no connector.
 * Exported so a host driving a cursor over the tree counts the same rows.
 */
export const flattenTree = (
  nodes: TreeNode[],
  glyphs: Pick<GlyphSet, "branch" | "branchLast" | "trunk">,
): TreeRow[] => {
  const rows: TreeRow[] = []
  const walk = (list: TreeNode[], lead: string, depth: number, path: string) => {
    list.forEach((node, index) => {
      const last = index === list.length - 1
      const key = `${path}${node.key ?? index}`
      const connector =
        depth === 0 ? "" : `${last ? glyphs.branchLast : glyphs.branch} `
      const children = node.children ?? []
      const open = node.expanded !== false
      rows.push({
        key,
        prefix: lead + connector,
        label: node.label,
        depth,
        folded: open ? 0 : children.length,
      })
      if (open && children.length > 0) {
        // A trunk is as wide as the connector it continues under, so the
        // columns stay aligned whatever glyph set draws them.
        const width = glyphs.branch.length + 1
        const continuation =
          depth === 0
            ? ""
            : last
              ? " ".repeat(width)
              : glyphs.trunk.padEnd(width)
        walk(children, lead + continuation, depth + 1, `${key}/`)
      }
    })
  }
  walk(nodes, "", 0, "")
  return rows
}

type TreeProps = {
  nodes: TreeNode[]
}

/**
 * A hierarchy drawn with connectors: a file listing, an epic over its
 * children, a dependency graph. Presentational. The connectors are furniture,
 * so they take the `dim` ink; the labels keep whatever the host gives them.
 */
export const Tree = ({ nodes }: TreeProps) => {
  const theme = useTheme()
  const rows = flattenTree(nodes, theme.glyphs)
  return (
    <Box flexDirection="column">
      {rows.map((row) => (
        <Box key={row.key}>
          {row.prefix ? (
            <Box flexShrink={0}>
              <Text color={theme.colors.dim} aria-hidden>
                {row.prefix}
              </Text>
            </Box>
          ) : null}
          {typeof row.label === "string" || typeof row.label === "number" ? (
            <Text wrap="truncate-end">{row.label}</Text>
          ) : (
            row.label
          )}
          {row.folded > 0 ? (
            <Box flexShrink={0} marginLeft={1}>
              <Text color={theme.colors.muted}>+{row.folded}</Text>
            </Box>
          ) : null}
        </Box>
      ))}
    </Box>
  )
}

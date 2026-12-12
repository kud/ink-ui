import React from "react"
import { render } from "ink-testing-library"
import { describe, it, expect } from "vitest"
import { Tree, flattenTree, type TreeNode } from "./tree.js"
import { glyphSets } from "../theme/glyph-set.js"

const nodes: TreeNode[] = [
  {
    label: "src",
    children: [
      { label: "components", children: [{ label: "a.tsx" }, { label: "b.tsx" }] },
      { label: "index.ts" },
    ],
  },
  { label: "package.json" },
]

describe("Tree", () => {
  it("draws connectors from each row's ancestors", () => {
    const frame = render(<Tree nodes={nodes} />).lastFrame() ?? ""
    expect(frame.split("\n")).toEqual([
      "src",
      "├─ components",
      "│  ├─ a.tsx",
      "│  └─ b.tsx",
      "└─ index.ts",
      "package.json",
    ])
  })

  it("shows how many children a folded branch holds", () => {
    const frame =
      render(
        <Tree nodes={[{ label: "theme", expanded: false, children: [{ label: "x" }, { label: "y" }] }]} />,
      ).lastFrame() ?? ""
    expect(frame).toBe("theme +2")
  })

  it("keeps the columns aligned in the ascii set", () => {
    const rows = flattenTree(nodes, glyphSets.ascii)
    expect(rows.map((row) => row.prefix)).toEqual([
      "",
      "|- ",
      "|  |- ",
      "|  `- ",
      "`- ",
      "",
    ])
  })

  it("gives every row a stable key and its depth", () => {
    const rows = flattenTree(nodes, glyphSets.unicode)
    expect(new Set(rows.map((row) => row.key)).size).toBe(rows.length)
    expect(rows.map((row) => row.depth)).toEqual([0, 1, 2, 2, 1, 0])
  })
})

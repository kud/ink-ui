import React from "react"
import { Text } from "ink"
import { render } from "ink-testing-library"
import { describe, it, expect } from "vitest"
import { Grid, resolveGridColumns } from "./grid.js"

describe("resolveGridColumns", () => {
  it("clamps requested columns to at least 1", () => {
    expect(resolveGridColumns({ columns: 0 })).toBe(1)
    expect(resolveGridColumns({ columns: -3 })).toBe(1)
  })

  it("reduces columns when width cannot hold minColumnWidth", () => {
    expect(
      resolveGridColumns({ columns: 3, minColumnWidth: 20, width: 80, columnGap: 2 }),
    ).toBe(3)
    expect(
      resolveGridColumns({ columns: 3, minColumnWidth: 20, width: 50, columnGap: 2 }),
    ).toBe(2)
    expect(
      resolveGridColumns({ columns: 3, minColumnWidth: 20, width: 30, columnGap: 2 }),
    ).toBe(1)
  })
})

describe("Grid", () => {
  it("arranges items into equal rows of `columns` cells", () => {
    const { lastFrame } = render(
      <Grid columns={2} width={40} rowGap={0}>
        <Text>CPU 12%</Text>
        <Text>RAM 4.2 GB</Text>
        <Text>Disk 64%</Text>
        <Text>Load 0.84</Text>
      </Grid>,
    )
    const lines = (lastFrame() ?? "").split("\n").filter((l) => l.trim().length > 0)
    expect(lines).toHaveLength(2)
    expect(lines[0]).toContain("CPU 12%")
    expect(lines[0]).toContain("RAM 4.2 GB")
    expect(lines[1]).toContain("Disk 64%")
    expect(lines[1]).toContain("Load 0.84")
  })

  it("collapses to a single column when narrow", () => {
    const { lastFrame } = render(
      <Grid columns={2} minColumnWidth={20} width={30} rowGap={0}>
        <Text>CPU 12%</Text>
        <Text>RAM 4.2 GB</Text>
      </Grid>,
    )
    const lines = (lastFrame() ?? "").split("\n").filter((l) => l.trim().length > 0)
    expect(lines).toHaveLength(2)
    expect(lines[0]).toContain("CPU 12%")
    expect(lines[1]).toContain("RAM 4.2 GB")
  })

  it("renders nothing when empty", () => {
    const { lastFrame } = render(<Grid>{null}</Grid>)
    expect(lastFrame()).toBe("")
  })
})

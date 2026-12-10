import React, { createRef } from "react"
import { Box } from "ink"
import { render } from "ink-testing-library"
import { describe, it, expect, vi } from "vitest"
import {
  ScrollView,
  type ScrollPosition,
  type ScrollViewHandle,
} from "./scroll-view.js"

const DOWN = String.fromCharCode(27) + "[B" // down arrow escape sequence
const UP = String.fromCharCode(27) + "[A" // up arrow escape sequence
const delay = (ms = 60) => new Promise((resolve) => setTimeout(resolve, ms))
const make = (n: number) =>
  Array.from({ length: n }, (_, i) => ({ text: `L${i + 1}` }))
const lines = make(5)

describe("ScrollView", () => {
  it("scrolls on arrow keys when active", async () => {
    const { stdin, lastFrame } = render(<ScrollView lines={lines} />)
    expect(lastFrame()).toContain("L1")
    stdin.write(DOWN)
    await delay()
    expect(lastFrame()).toContain("L2")
  })

  it("ignores scroll keys when isActive is false", async () => {
    const { stdin, lastFrame } = render(
      <ScrollView lines={lines} isActive={false} />,
    )
    expect(lastFrame()).toContain("L1")
    stdin.write(DOWN)
    await delay()
    expect(lastFrame()).toContain("L1")
    expect(lastFrame()).not.toContain("L2")
  })
})

describe("ScrollView follow", () => {
  type Props = Partial<React.ComponentProps<typeof ScrollView>>
  const view = (n: number, props: Props = {}) => (
    <Box height={3}>
      <ScrollView lines={make(n)} showIndicator={false} {...props} />
    </Box>
  )
  const track = () => {
    const seen: ScrollPosition[] = []
    return { seen, onPositionChange: (p: ScrollPosition) => seen.push(p) }
  }

  it("stays at the top by default as lines grow", async () => {
    const { rerender, lastFrame } = render(view(5))
    rerender(view(9))
    await delay()
    expect(lastFrame()).toContain("L1")
    expect(lastFrame()).not.toContain("L9")
  })

  it("opens on the bottom and stays pinned while content grows", async () => {
    const { rerender, lastFrame } = render(view(5, { follow: true }))
    await delay()
    expect(lastFrame()).toContain("L5")
    rerender(view(9, { follow: true }))
    await delay()
    expect(lastFrame()).toContain("L9")
    expect(lastFrame()).not.toContain("L5")
  })

  it("releases on scroll up and holds position as lines grow", async () => {
    const { seen, onPositionChange } = track()
    const props = { follow: true, onPositionChange }
    const { stdin, rerender, lastFrame } = render(view(6, props))
    await delay()
    stdin.write(UP)
    await vi.waitFor(() => expect(seen.at(-1)?.following).toBe(false))
    expect(lastFrame()).toContain("L3")
    rerender(view(10, props))
    await delay()
    expect(lastFrame()).toContain("L3")
    expect(lastFrame()).not.toContain("L10")
  })

  it("resumes following on reaching the bottom", async () => {
    const { seen, onPositionChange } = track()
    const props = { follow: true, onPositionChange }
    const { stdin, rerender, lastFrame } = render(view(6, props))
    await delay()
    stdin.write(UP)
    await vi.waitFor(() => expect(seen.at(-1)?.following).toBe(false))
    stdin.write(DOWN)
    await vi.waitFor(() => expect(seen.at(-1)?.following).toBe(true))
    rerender(view(8, props))
    await delay()
    expect(lastFrame()).toContain("L8")
  })

  it("reports the window and how many lines are hidden below", async () => {
    const { seen, onPositionChange } = track()
    const props = { follow: true, onPositionChange }
    const { stdin, rerender } = render(view(6, props))
    await delay()
    expect(seen.at(-1)).toEqual({
      start: 3,
      end: 6,
      total: 6,
      hiddenAbove: 3,
      hiddenBelow: 0,
      following: true,
    })
    stdin.write(UP)
    await vi.waitFor(() => expect(seen.at(-1)?.following).toBe(false))
    rerender(view(8, props))
    await vi.waitFor(() =>
      expect(seen.at(-1)).toMatchObject({
        start: 2,
        end: 5,
        total: 8,
        hiddenBelow: 3,
        following: false,
      }),
    )
  })

  it("jumps to the top and back to the bottom through the ref", async () => {
    const ref = createRef<ScrollViewHandle>()
    const { seen, onPositionChange } = track()
    const props = { follow: true, ref, onPositionChange }
    const { lastFrame } = render(view(8, props))
    await delay()
    ref.current?.scrollToTop()
    await vi.waitFor(() => expect(lastFrame()).toContain("L1"))
    await vi.waitFor(() => expect(seen.at(-1)?.following).toBe(false))
    ref.current?.scrollToBottom()
    await vi.waitFor(() => expect(lastFrame()).toContain("L8"))
    await vi.waitFor(() => expect(seen.at(-1)?.following).toBe(true))
  })

  it("reports a window without following when follow is off", async () => {
    const { seen, onPositionChange } = track()
    render(view(6, { onPositionChange }))
    await delay()
    expect(seen.at(-1)).toMatchObject({
      start: 0,
      end: 3,
      hiddenBelow: 3,
      following: false,
    })
  })
})

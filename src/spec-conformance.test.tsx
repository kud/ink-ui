import React from "react"
import { readdirSync, readFileSync, existsSync } from "node:fs"
import { render } from "ink-testing-library"
import { describe, it, expect } from "vitest"
import { glyph } from "@kud/glyphs"
import { Pill, pillStyle, type PillVariant } from "./components/pill.js"
import { ThemeProvider } from "./theme/theme-provider.js"
import { createTheme, type Theme } from "./theme/theme.js"
import { detectEnvironment } from "./theme/terminal.js"
import type { GlyphSetName } from "./theme/glyph-set.js"

// The cases come from kud/cli-design-system, copied by `npm run sync:spec`.
// Each one is an input (front matter in <case>.md), the plain frame it must
// draw (<case>.80.txt) and, when coloured, the styled runs (<case>.80.styled.txt).
const spec = new URL("../tests/spec/", import.meta.url)
const cases = new URL("components/pill/cases/", spec)
const version = readFileSync(new URL("VERSION", spec), "utf8").trim()

type Case = {
  name: string
  variant: PillVariant
  text: string
  colour: "none" | "ansi256"
  glyphs: GlyphSetName
  ground: "dark"
}

const frontMatter = (source: string): Record<string, string> => {
  const block = /^---\n([\s\S]*?)\n---/.exec(source)?.[1] ?? ""
  return Object.fromEntries(
    block.split("\n").map((line) => {
      const at = line.indexOf(":")
      return [line.slice(0, at).trim(), line.slice(at + 1).trim()]
    }),
  )
}

const loadCases = (): Case[] =>
  readdirSync(cases)
    .filter((file) => file.endsWith(".md"))
    .sort()
    .map((file) => {
      const input = frontMatter(readFileSync(new URL(file, cases), "utf8"))
      return {
        name: file.replace(/\.md$/, ""),
        variant: input["variant"] as PillVariant,
        text: input["text"] ?? "",
        colour: input["colour"] as Case["colour"],
        glyphs: input["glyphs"] as GlyphSetName,
        ground: input["ground"] as Case["ground"],
      }
    })

// Every expected file ends with one newline that is not part of the output.
const expected = (file: string): string =>
  readFileSync(new URL(file, cases), "utf8").replace(/\n$/, "")

const themeFor = (c: Case): Theme =>
  c.colour === "none"
    ? createTheme({ name: "plain", icons: c.glyphs })
    : createTheme({
        capabilities: { ...detectEnvironment(), colorLevel: c.colour },
        background: c.ground,
        icons: c.glyphs,
      })

// The spec speaks ANSI 256 indices; the theme speaks Ink colour names.
const index = (color: string | undefined): number => {
  const named: Record<string, number> = { black: 0, whiteBright: 15 }
  const n = /^ansi256\((\d+)\)$/.exec(color ?? "")?.[1]
  if (n !== undefined) return Number(n)
  if (color !== undefined && color in named) return named[color]!
  throw new Error(`no ANSI 256 index for ${String(color)}`)
}

const run = (text: string, fg: number, bg?: number, bold = false) =>
  `{fg=${fg}${bg === undefined ? "" : ` bg=${bg}`}${bold ? " b" : ""}}${text}{/}`

// The runs the solid pill resolves to, in the notation of the spec's
// docs/styled-runs.md. Built from `pillStyle`, the function the component
// draws with: this checks the resolved values, not the cells Ink emits.
const styledRuns = (c: Case, theme: Theme): string => {
  const style = pillStyle(c.variant, "solid", false, theme)
  const fill = index(style.fill)
  if (theme.icons === "ascii") return run(`[${c.text}]`, fill)
  return (
    run(glyph("plCapLeft"), fill) +
    run(c.text, index(style.ink), fill, style.bold) +
    run(glyph("plCapRight"), fill)
  )
}

describe(`cli-design-system ${version}: pill`, () => {
  for (const c of loadCases()) {
    describe(c.name, () => {
      const theme = themeFor(c)

      it("draws the plain frame", () => {
        const { lastFrame } = render(
          <ThemeProvider theme={theme}>
            <Pill variant={c.variant}>{c.text}</Pill>
          </ThemeProvider>,
        )
        expect(lastFrame()).toBe(expected(`${c.name}.80.txt`))
      })

      const styled = `${c.name}.80.styled.txt`
      if (existsSync(new URL(styled, cases)))
        it("resolves the styled runs", () => {
          expect(styledRuns(c, theme)).toBe(expected(styled))
        })
    })
  }
})

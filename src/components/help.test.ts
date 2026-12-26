import { readFileSync } from "node:fs"
import { describe, it, expect } from "vitest"
import { detectHelpColorMode, renderHelp } from "./render-help.js"
import { layoutHelp } from "./help-layout.js"
import type { HelpSpec } from "./help-layout.js"

const fixture = (name: string) => readFileSync(new URL(`./help.golden/${name}`, import.meta.url), "utf8")

// The inputs of shui's tests/test-usage.zsh, typed.
const full: HelpSpec = {
  name: "tmp",
  summary: "temporary file manager",
  direct: ["tmp <command> [options]"],
  interactive: [{ form: "tmp", note: "opens a picker" }],
  commands: [
    { term: "open", description: "open tmp folder in Finder" },
    { term: "clean", description: "move all contents to trash" },
  ],
  options: [
    { term: "-y, --yes", description: "do not ask" },
    { term: "--dry-run", description: "list what would be trashed, touch nothing" },
  ],
  examples: [{ command: "tmp clean --dry-run", note: "list what would be trashed" }, { command: "tmp prune --older 14" }],
  see: "ambre tools --help",
}

const wrapped: HelpSpec = {
  name: "tmp",
  summary: "temporary file manager",
  direct: ["tmp <command> [options]"],
  commands: [{ term: "clean", description: "move all contents to trash, after listing them and asking once" }],
  options: [{ term: "--older <days>", description: "only what has not been touched for that many days" }],
  examples: [{ command: "tmp clean --dry-run", note: "list what would be trashed, touch nothing" }],
}

const groups: HelpSpec = {
  name: "vault",
  summary: "secrets in the keychain",
  see: "vault(1)",
  examples: [{ command: "vault get GITHUB_TOKEN" }],
  direct: ["vault get <key>", "vault set <key> <value>"],
  interactive: [
    { form: "vault", note: "opens a picker" },
    { form: "vault get", note: "picks the key" },
  ],
  groups: [
    {
      title: "Environment",
      rows: [
        { term: "VAULT_KEYCHAIN_NAME", description: "keychain to read, default login" },
        { term: "VAULT_TTL", description: "seconds a value stays cached" },
      ],
    },
    {
      title: "Exit codes",
      rows: [
        { term: "0", description: "found" },
        { term: "1", description: "not found" },
        { term: "2", description: "keychain locked" },
      ],
    },
    { title: "Empty", rows: [] },
  ],
  commands: [
    { term: "get", description: "print one secret" },
    { term: "set", description: "store one secret" },
  ],
}

const UTF8 = { LANG: "en_GB.UTF-8" }
const piped = (spec: HelpSpec, columns = 80, env: Record<string, string> = UTF8) =>
  renderHelp(spec, { columns, env, stream: { isTTY: false } })

/** The escapes and the middle dot as `cat -v` writes them. */
const catV = (text: string) => text.replace(/\u001b/g, "^[").replace(/·/g, "M-BM-7")

describe("renderHelp against shui's fixtures", () => {
  const cases: [string, HelpSpec, number?][] = [
    ["full.txt", full],
    [
      "direct-only.txt",
      {
        name: "brew-sync",
        summary: "install what the Brewfile lists",
        direct: ["brew-sync [options]", "brew-sync --check"],
        options: [{ term: "--check", description: "report drift, change nothing" }],
      },
    ],
    ["bare.txt", { name: "now" }],
    ["bare-no-help-row.txt", { name: "now", noHelpRow: true }],
    ["groups.txt", groups],
    [
      "pipes.txt",
      {
        name: "fmt",
        direct: ["fmt [--mode=a|b] <file>"],
        options: [
          { term: "--mode=a|b", description: "a keeps tabs | b turns them into spaces" },
          { term: "--sep=<char>", description: "column separator, default |" },
        ],
        examples: [{ command: "fmt notes.md | pbcopy", note: "pipes stay literal | here too" }],
      },
    ],
    ["wrap-44.txt", wrapped, 44],
    [
      "own-help.txt",
      {
        name: "tmp",
        options: [
          { term: "-y, --yes", description: "do not ask" },
          { term: "--help, --aide", description: "show this help, in French too" },
        ],
      },
    ],
    ["no-help-row.txt", { name: "tmp", options: [{ term: "-y, --yes", description: "do not ask" }], noHelpRow: true }],
  ]
  for (const [file, spec, columns] of cases) {
    it(`matches ${file}`, () => {
      expect(piped(spec, columns)).toBe(fixture(file))
    })
  }

  it("matches full-ascii.txt on a locale that is not UTF-8", () => {
    expect(piped(full, 80, { LC_ALL: "C" })).toBe(fixture("full-ascii.txt"))
  })

  it("matches full.colour.txt, styled on a 256-colour terminal", () => {
    const env = { ...UTF8, FORCE_COLOR: "1", TERM: "xterm-256color" }
    const out = renderHelp(full, { columns: 80, env, stream: { isTTY: false } })
    expect(catV(out)).toBe(fixture("full.colour.txt"))
  })
})

describe("renderHelp encoding", () => {
  const ESC = "\u001b["
  const styled = renderHelp(full, { columns: 80, mode: "ansi256", env: UTF8 })
  const sixteen = renderHelp(full, { columns: 80, mode: "ansi16", env: UTF8 })
  const strip = (text: string) => text.replace(/\u001b\[[0-9;]*m/g, "")

  it("changes no visible character at either depth", () => {
    expect(strip(styled)).toBe(fixture("full.txt"))
    expect(strip(sixteen)).toBe(fixture("full.txt"))
  })

  it("spends hue on the name and the headings only, each bold too", () => {
    const hued = styled.split("\n").filter((line) => line.includes("38;5;"))
    expect(hued).toHaveLength(5)
    for (const line of hued) expect(line).toMatch(/38;5;\d+m\u001b\[1m/)
  })

  it("takes shui's two sixteen-colour forms", () => {
    expect(sixteen).toContain(`${ESC}33m${ESC}1mtmp${ESC}0m`)
    expect(sixteen).toContain(`${ESC}0;36m${ESC}1mUsage${ESC}0m`)
  })

  it("dims the brackets of an optional part and leaves its flag bold", () => {
    const out = renderHelp({ name: "x", direct: ["x [-d <dir>]"] }, { mode: "ansi256", env: UTF8 })
    expect(out).toContain(`${ESC}2m[${ESC}0m${ESC}1m-d ${ESC}0m${ESC}2m${ESC}3m<dir>${ESC}0m${ESC}2m]${ESC}0m`)
  })
})

describe("renderHelp rules the fixtures leave out", () => {
  it("leaves a description column under 20 wide unwrapped", () => {
    const out = piped(
      { name: "x", options: [{ term: "--a-very-long-option-name=<value>", description: "one two three four five six" }] },
      40,
    )
    expect(out).toContain("  --a-very-long-option-name=<value>  one two three four five six\n")
  })

  it("wraps at the terminal's width, past 80, and at 80 with none", () => {
    const long = "a description that is long enough to need a second line once the row reaches eighty columns"
    const spec: HelpSpec = { name: "x", options: [{ term: "--flag", description: long }], noHelpRow: true }
    expect(renderHelp(spec, { env: UTF8, stream: { isTTY: false, columns: 200 } })).toContain(`  --flag      ${long}\n`)
    expect(renderHelp(spec, { env: UTF8, stream: { isTTY: false } })).toContain("once the\n              row reaches")
  })

  it("does not double a See line that already starts with See", () => {
    expect(piped({ name: "x", see: "See also: y --help" })).toContain("\nSee also: y --help\n")
  })

  it("keeps a description as written", () => {
    expect(piped({ name: "x", options: [{ term: "-a", description: "lower case, with a stop." }] })).toContain(
      "lower case, with a stop.\n",
    )
  })

  it("leaves no trailing space after a term with no description", () => {
    const out = piped({ name: "x", commands: [{ term: "status" }], noHelpRow: true })
    expect(out.endsWith("\n  status\n")).toBe(true)
  })

  it("returns the same lines from layoutHelp for a missing and an 80-column width", () => {
    expect(layoutHelp(full)).toEqual(layoutHelp(full, { columns: 80 }))
  })
})

describe("detectHelpColorMode", () => {
  const tty = { isTTY: true }

  it("is plain when piped, under NO_COLOR and on a dumb terminal", () => {
    expect(detectHelpColorMode({ isTTY: false }, { COLORTERM: "truecolor" })).toBe("plain")
    expect(detectHelpColorMode(tty, { NO_COLOR: "1", COLORTERM: "truecolor" })).toBe("plain")
    expect(detectHelpColorMode(tty, { TERM: "dumb" })).toBe("plain")
  })

  it("is forced by FORCE_COLOR, over NO_COLOR and a pipe", () => {
    const env = { FORCE_COLOR: "1", NO_COLOR: "1", TERM: "xterm-256color" }
    expect(detectHelpColorMode({ isTTY: false }, env)).toBe("ansi256")
    expect(detectHelpColorMode({ isTTY: false }, { FORCE_COLOR: "1", TERM: "dumb" })).toBe("ansi16")
  })

  it("reads the depth from the terminal", () => {
    expect(detectHelpColorMode(tty, { COLORTERM: "truecolor" })).toBe("ansi256")
    expect(detectHelpColorMode(tty, { TERM: "xterm-256color" })).toBe("ansi256")
    expect(detectHelpColorMode(tty, { TERM: "xterm" })).toBe("ansi16")
  })
})

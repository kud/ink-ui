import { detectEnvironment } from "../theme/terminal.js"
import { encodeLines, layoutHelp } from "./help-layout.js"
import type { HelpColorMode, HelpSpec } from "./help-layout.js"

type HelpStream = { isTTY?: boolean; columns?: number }
type Env = Record<string, string | undefined>

export type RenderHelpOptions = {
  /** Terminal width. Defaults to the stream's columns, else 80. */
  columns?: number
  /** Forces an encoding; by default it is read from the stream and the env. */
  mode?: HelpColorMode
  /** Where the help will be written — only its `isTTY` and `columns` are read. */
  stream?: HelpStream
  env?: Env
}

/**
 * Plain when piped, under `NO_COLOR` or on `TERM=dumb`; `FORCE_COLOR` forces
 * styles, at the depth the terminal itself has.
 */
export const detectHelpColorMode = (
  stream: HelpStream = process.stdout,
  env: Env = process.env,
): HelpColorMode => {
  const level = detectEnvironment(env, stream).colorLevel
  if (level === "none") return "plain"
  // `FORCE_COLOR=1` asks for colour, not for sixteen of them.
  const terminal = detectEnvironment(
    { ...env, FORCE_COLOR: undefined, NO_COLOR: undefined },
    { isTTY: true },
  ).colorLevel
  return [level, terminal].some((depth) => depth === "ansi256" || depth === "truecolor") ? "ansi256" : "ansi16"
}

/**
 * The shared CLI help layout as a string, ending in a newline — for a CLI that
 * is not an Ink app, and for commander's `formatHelp`. Byte for byte what
 * `shui usage` prints for the same input, width and terminal.
 */
export const renderHelp = (spec: HelpSpec, options: RenderHelpOptions = {}): string => {
  const env = options.env ?? process.env
  const stream = options.stream ?? process.stdout
  // Piped help is still read on a terminal (`--help | less`), so the default
  // stream borrows stderr's width when it has none of its own.
  const columns =
    options.columns ?? stream.columns ?? (stream === process.stdout ? process.stderr.columns : undefined)
  const mode = options.mode ?? detectHelpColorMode(stream, env)
  const { unicode } = detectEnvironment(env, stream)
  return encodeLines(layoutHelp(spec, { columns, unicode }), mode)
}

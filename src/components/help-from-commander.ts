import type { Command, Help as CommanderHelp, Option } from "commander"
import type { HelpGroup, HelpRow, HelpSpec } from "./help-layout.js"

// Commander is an optional peer: only its types are imported, and everything
// read here is public API on the objects the caller already holds.

/** What commander writes on the help option nobody described. */
const COMMANDER_HELP = "display help for command"

const isDefaultHelp = (option: Option): boolean =>
  option.flags === "-h, --help" && option.description === COMMANDER_HELP

/** A row's description is one paragraph here; the layout wraps it itself. */
const oneLine = (text: string): string => text.replace(/\s*\n\s*/g, " ").trim()

const row = (term: string, description: string): HelpRow => {
  const text = oneLine(description)
  return text ? { term, description: text } : { term }
}

/** `Network Options:` is commander's spelling of a heading titled `Network Options`. */
const heading = (title: string): string => title.replace(/:$/, "")

/**
 * Map a commander command onto the shared help input: name, summary, usage,
 * visible subcommands and options, with defaults and choices kept in the
 * description as commander words them. Commander's arguments and help groups
 * become groups. Interactive forms, examples and the See line are not commander
 * concepts — spread the result and add them.
 *
 * Commander's own `-h, --help` gives way to the layout's help row; a help
 * option the program described itself is kept.
 *
 * ```ts
 * program.configureHelp({
 *   formatHelp: (cmd, helper) =>
 *     renderHelp(helpFromCommander(cmd, helper), { columns: helper.helpWidth }),
 * })
 * ```
 */
export const helpFromCommander = (cmd: Command, helper: CommanderHelp = cmd.createHelp()): HelpSpec => {
  const path: string[] = []
  for (let at: Command | null = cmd; at; at = at.parent) path.unshift(at.name())

  const groups = new Map<string, HelpRow[]>()
  const addTo = (title: string, item: HelpRow) =>
    groups.set(heading(title), [...(groups.get(heading(title)) ?? []), item])

  for (const argument of helper.visibleArguments(cmd)) {
    const name = argument.name() + (argument.variadic ? "..." : "")
    const term = argument.required ? `<${name}>` : `[${name}]`
    addTo("Arguments", row(term, helper.argumentDescription(argument)))
  }

  const visibleOptions = helper.visibleOptions(cmd)
  const options: HelpRow[] = []
  for (const option of visibleOptions.filter((item) => !isDefaultHelp(item))) {
    const item = row(helper.optionTerm(option), helper.optionDescription(option))
    const group = heading(option.helpGroupHeading ?? "Options")
    if (group === "Options") options.push(item)
    else addTo(group, item)
  }
  for (const option of helper.visibleGlobalOptions(cmd))
    addTo("Global options", row(helper.optionTerm(option), helper.optionDescription(option)))

  const commands: HelpRow[] = []
  for (const sub of helper.visibleCommands(cmd)) {
    const item = row(helper.subcommandTerm(sub), helper.subcommandDescription(sub))
    const group = heading(sub.helpGroup() || "Commands")
    if (group === "Commands") commands.push(item)
    else addTo(group, item)
  }

  const summary = oneLine(cmd.summary() || cmd.description())
  const spec: HelpSpec = {
    name: path.join(" "),
    ...(summary ? { summary } : {}),
    direct: [helper.commandUsage(cmd)],
  }
  if (commands.length) spec.commands = commands
  if (options.length) spec.options = options
  if (groups.size) spec.groups = [...groups].map(([title, rows]): HelpGroup => ({ title, rows }))
  // No help option of commander's own left: either the program turned help
  // off or it described its own, and neither wants a second row.
  if (!visibleOptions.some(isDefaultHelp)) spec.noHelpRow = true
  return spec
}

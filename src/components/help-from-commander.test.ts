import { Command, Option } from "commander"
import { describe, it, expect } from "vitest"
import { helpFromCommander } from "./help-from-commander.js"
import { renderHelp } from "./render-help.js"

const sample = () => {
  const program = new Command("deploy")
    .version("2.4.0")
    .description("ship a build to an environment.")
    .argument("<target>", "environment to deploy to")
    .argument("[files...]", "files to include")
    .option("-p, --port <number>", "port the health check listens on", "3000")
    .option("--dry-run", "print the plan without applying it")
    .addOption(new Option("--region <name>", "cloud region").choices(["eu", "us"]).env("DEPLOY_REGION"))
    .addOption(new Option("--proxy <url>", "outbound proxy").helpGroup("Network Options:"))
    .addOption(new Option("--secret <token>", "never shown").hideHelp())
  program.command("rollback").argument("[release]", "release to return to").summary("return to a previous release")
  program.command("status").description("show what is live")
  program.command("login").description("sign in").helpGroup("Account Commands:")
  return program
}

const plain = (program: Command) =>
  renderHelp(helpFromCommander(program), { columns: 80, mode: "plain", env: { LANG: "en_GB.UTF-8" } })

describe("helpFromCommander", () => {
  it("maps name, summary and usage, and drops the version", () => {
    const spec = helpFromCommander(sample())
    expect(spec.name).toBe("deploy")
    expect(spec.summary).toBe("ship a build to an environment.")
    expect(spec.direct).toEqual(["deploy [options] [command] <target> [files...]"])
    expect(spec).not.toHaveProperty("version")
  })

  it("maps visible commands with their terms and summaries", () => {
    expect(helpFromCommander(sample()).commands).toEqual([
      { term: "rollback [release]", description: "return to a previous release" },
      { term: "status", description: "show what is live" },
      { term: "help [command]", description: "display help for command" },
    ])
  })

  it("keeps defaults, choices and env in the description, as commander words them", () => {
    expect(helpFromCommander(sample()).options).toEqual([
      { term: "-V, --version", description: "output the version number" },
      { term: "-p, --port <number>", description: 'port the health check listens on (default: "3000")' },
      { term: "--dry-run", description: "print the plan without applying it" },
      { term: "--region <name>", description: 'cloud region (choices: "eu", "us", env: DEPLOY_REGION)' },
    ])
  })

  it("makes groups of the arguments and of commander's help groups", () => {
    expect(helpFromCommander(sample()).groups).toEqual([
      {
        title: "Arguments",
        rows: [
          { term: "<target>", description: "environment to deploy to" },
          { term: "[files...]", description: "files to include" },
        ],
      },
      { title: "Network Options", rows: [{ term: "--proxy <url>", description: "outbound proxy" }] },
      { title: "Account Commands", rows: [{ term: "login", description: "sign in" }] },
    ])
  })

  it("gives commander's own help option over to the shared help row", () => {
    expect(helpFromCommander(sample()).noHelpRow).toBeUndefined()
    expect(plain(new Command("t"))).toContain("Options\n  -h, --help  show this help\n")
  })

  it("keeps a help option the program described itself", () => {
    const own = new Command("t").helpOption("-?, --aide", "print this")
    expect(plain(own)).toContain("  -?, --aide  print this\n")
    expect(plain(own)).not.toContain("--help")
  })

  it("adds no help row to a program that turned help off", () => {
    expect(plain(new Command("t").helpOption(false))).not.toContain("--help")
  })

  it("names a subcommand by its full path", () => {
    const rollback = sample().commands.find((command) => command.name() === "rollback")!
    const spec = helpFromCommander(rollback)
    expect(spec.name).toBe("deploy rollback")
    expect(spec.direct).toEqual(["deploy rollback [options] [release]"])
  })

  it("lists global options when the program asks commander to", () => {
    const program = sample().configureHelp({ showGlobalOptions: true })
    const rollback = program.commands.find((command) => command.name() === "rollback")!
    rollback.copyInheritedSettings(program)
    const titles = helpFromCommander(rollback).groups?.map((group) => group.title)
    expect(titles).toContain("Global options")
  })

  it("plugs into configureHelp so helpInformation prints the shared layout", () => {
    const program = sample().configureHelp({
      formatHelp: (cmd, helper) =>
        renderHelp(helpFromCommander(cmd, helper), {
          columns: 80,
          mode: "plain",
          env: { LANG: "en_GB.UTF-8" },
        }),
    })
    expect(program.helpInformation()).toBe(`deploy · ship a build to an environment.

Usage
  direct       deploy [options] [command] <target> [files...]

Commands
  rollback [release]  return to a previous release
  status              show what is live
  help [command]      display help for command

Options
  -V, --version        output the version number
  -p, --port <number>  port the health check listens on (default: "3000")
  --dry-run            print the plan without applying it
  --region <name>      cloud region (choices: "eu", "us", env: DEPLOY_REGION)
  -h, --help           show this help

Arguments
  <target>    environment to deploy to
  [files...]  files to include

Network Options
  --proxy <url>  outbound proxy

Account Commands
  login       sign in
`)
  })
})

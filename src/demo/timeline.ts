/**
 * The timeline on an invented release. Nothing is built or published.
 *
 *   npm run demo:timeline              asks before it publishes
 *   npm run demo:timeline -- --yes     does not ask
 *   npm run demo:timeline -- --fail    the build fails
 *   npm run demo:timeline | cat        what a pipe gets
 */
import { setTimeout as wait } from "node:timers/promises"
import { createTimeline } from "../timeline.js"

const flags = new Set(process.argv.slice(2))

const timeline = createTimeline({
  title: "Release 1.4.0",
  steps: ["Check", "Build", "Publish"],
})

const release = async (): Promise<boolean> => {
  await timeline.step("Check", ({ signal }) => wait(700, 212, { signal }), {
    detail: (count) => `${count} tests`,
  })
  timeline.note(
    "Changes since 1.3.0\n- Lists accept a trailing comma, nested ones included\n- The parser names the line it stopped on",
  )
  await timeline.step(
    "Build",
    async ({ signal }) => {
      await wait(1200, undefined, { signal })
      if (flags.has("--fail"))
        throw new Error(
          "exit 1\nsrc/parser.ts:48: Expected a closing bracket before the end of the file.\nhttps://example.com/builds/412",
        )
    },
    { detail: "3 files, 48 kB" },
  )
  if (!flags.has("--yes") && !(await timeline.confirm("Publish 1.4.0?")))
    return false
  await timeline.step("Publish", ({ signal }) =>
    wait(900, undefined, { signal }),
  )
  return true
}

try {
  const hint = timeline.interactive ? "" : " Re-run with --yes."
  if (await release()) await timeline.end("done", "1.4.0 is published.")
  else if (timeline.signal.aborted)
    await timeline.end("stopped", "Nothing was published.")
  else await timeline.end("skipped", `Nothing was published.${hint}`)
} catch {
  process.exitCode = 1
  await timeline.end("stopped", "Nothing was published.")
}

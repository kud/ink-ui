// Spec first, enforced: every component this kit exports must have an entry in
// the CLI design system's implementations.json, in ink-ui's own list
// (implementations["ink-ui"].components), at the tag the kit records in
// tests/spec/VERSION. It reads the vendored copy in tests/spec, never the
// network: `npm run sync:spec <tag>` takes a new one.
//
// A component is a PascalCase value export of src/index.ts, plus each subpath
// entry of package.json "exports" (`./timeline` is the timeline). Its spec id is
// the kebab-case of its name: `StatusMessage` is `status-message`.
//
// spec-allowlist.txt holds the components that shipped before their spec. It
// only shrinks: an entry the spec now covers, or one no longer exported, fails
// the check until it is removed.
//
//   node scripts/check-spec-first.mjs [--root <dir>]

import { existsSync, readFileSync } from "node:fs"
import { join, resolve } from "node:path"

const KIT = "ink-ui"

const args = process.argv.slice(2)
const root =
  args[0] === "--root" && args[1]
    ? resolve(args[1])
    : resolve(import.meta.dirname, "..")

const read = (path) => readFileSync(join(root, path), "utf8")

const fail = (lines) => {
  console.error(lines.join("\n"))
  process.exit(1)
}

const kebab = (name) =>
  name
    .replace(/([a-z0-9])([A-Z])/g, "$1-$2")
    .replace(/([A-Z]+)([A-Z][a-z])/g, "$1-$2")
    .toLowerCase()

const exportedComponents = () => {
  const source = read("src/index.ts")
  const names = new Set()
  for (const [, list] of source.matchAll(/^export\s*\{([^}]*)\}/gm))
    for (const item of list.split(",")) {
      const name = item
        .trim()
        .split(/\s+as\s+/)
        .pop()
      if (/^[A-Z][a-z0-9][A-Za-z0-9]*$/.test(name)) names.add(name)
    }
  const { exports = {} } = JSON.parse(read("package.json"))
  for (const subpath of Object.keys(exports))
    if (subpath !== ".") names.add(subpath.replace(/^\.\//, ""))
  return [...names]
}

const specComponents = () => {
  const versionPath = "tests/spec/VERSION"
  const specPath = "tests/spec/implementations.json"
  for (const path of [versionPath, specPath])
    if (!existsSync(join(root, path)))
      fail([`${path} is missing: run npm run sync:spec <tag>.`])
  const tag = read(versionPath).trim()
  const { spec, implementations = {} } = JSON.parse(read(specPath))
  if (`v${spec}` !== tag)
    fail([
      `${specPath} is spec ${spec} but ${versionPath} records ${tag}: run npm run sync:spec ${tag}.`,
    ])
  const entry = implementations[KIT]
  if (!entry) fail([`${specPath} has no "${KIT}" implementation entry.`])
  return { tag, ids: new Set(entry.components ?? []) }
}

const allowlisted = () =>
  existsSync(join(root, "spec-allowlist.txt"))
    ? read("spec-allowlist.txt")
        .split("\n")
        .map((line) => line.replace(/#.*/, "").trim())
        .filter(Boolean)
    : []

const exported = exportedComponents()
const { tag, ids } = specComponents()
const allowlist = allowlisted()

const specified = (name) => ids.has(kebab(name))
const missing = exported.filter(
  (name) => !specified(name) && !allowlist.includes(name),
)
const covered = allowlist.filter(specified)
const gone = allowlist.filter((name) => !exported.includes(name))

const problems = []
if (missing.length)
  problems.push(
    `Exported with no entry in implementations.json (${KIT}) at ${tag}:`,
    ...missing.map((name) => `  ${name} (spec id: ${kebab(name)})`),
    "Add it to kud/cli-design-system first (spec, cases, implementations.json), tag it, then sync.",
  )
if (covered.length)
  problems.push(
    `Specified at ${tag}, so no longer a legacy gap:`,
    ...covered.map((name) => `  ${name}`),
    "Remove it from spec-allowlist.txt.",
  )
if (gone.length)
  problems.push(
    "No longer exported:",
    ...gone.map((name) => `  ${name}`),
    "Remove it from spec-allowlist.txt.",
  )
if (problems.length) fail(problems)

console.log(
  `Spec first: ${exported.length - allowlist.length} of ${exported.length} exported components specified at ${tag}, ${allowlist.length} allowlisted.`,
)

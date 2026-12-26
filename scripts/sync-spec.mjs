// Copies the conformance cases and implementations.json from
// kud/cli-design-system, where the contract lives, into tests/spec/ so the
// tests and the spec-first check stay offline. To take a new version:
//
//   node scripts/sync-spec.mjs v0.2.0                      # from GitHub
//   node scripts/sync-spec.mjs v0.2.0 --from ../cli-design-system   # a local clone
//
// A local clone is read at the tag (`git show <tag>:<path>`), whatever is
// checked out, so a dirty working tree cannot leak into the copy. The timeline
// fixtures come from kud/shui and keep their own script (sync:timeline).
import { execFileSync } from "node:child_process"
import { mkdirSync, rmSync, writeFileSync } from "node:fs"
import { dirname } from "node:path"

const REPO = "kud/cli-design-system"
const PATHS = [
  /^foundations\/tokens\.json$/,
  /^implementations\.json$/,
  /^components\/pill\/cases\/[^/]+$/,
]

const [tag, flag, from] = process.argv.slice(2)
if (!tag || (flag !== undefined && (flag !== "--from" || !from))) {
  console.error(
    "usage: node scripts/sync-spec.mjs <tag> [--from <local clone>]",
  )
  process.exit(1)
}

const wanted = (path) => PATHS.some((pattern) => pattern.test(path))

const fromClone = (dir) => {
  const git = (...args) =>
    execFileSync("git", ["-C", dir, ...args], {
      encoding: "utf8",
      maxBuffer: 1 << 26,
    })
  const paths = git("ls-tree", "-r", "--name-only", tag)
    .split("\n")
    .filter(wanted)
  return paths.map((path) => [path, git("show", `${tag}:${path}`)])
}

const fromGitHub = async () => {
  const response = await fetch(
    `https://api.github.com/repos/${REPO}/git/trees/${tag}?recursive=1`,
    { headers: { accept: "application/vnd.github+json" } },
  )
  if (!response.ok) throw new Error(`${REPO}@${tag}: ${response.status}`)
  const { tree, truncated } = await response.json()
  if (truncated) throw new Error(`${REPO}@${tag}: tree listing truncated`)
  const paths = tree.filter(
    (entry) => entry.type === "blob" && wanted(entry.path),
  )
  return Promise.all(
    paths.map(async ({ path }) => {
      const url = `https://raw.githubusercontent.com/${REPO}/${tag}/${path}`
      const file = await fetch(url)
      if (!file.ok) throw new Error(`${url}: ${file.status}`)
      return [path, await file.text()]
    }),
  )
}

const files = from ? fromClone(from) : await fromGitHub()
if (files.length === 0) throw new Error(`${REPO}@${tag}: nothing to copy`)

const target = new URL("../tests/spec/", import.meta.url)
// Start clean, so a case the spec dropped does not linger as a passing test.
rmSync(target, { recursive: true, force: true })
for (const [path, content] of files) {
  const file = new URL(path, target)
  mkdirSync(dirname(file.pathname), { recursive: true })
  writeFileSync(file, content)
}
writeFileSync(new URL("VERSION", target), `${tag}\n`)

console.log(`${files.length} files from ${REPO}@${tag}`)

// Copies the timeline fixtures from kud/shui, where the contract lives, so the
// tests stay offline. To take a new version: change REF, run this, commit.
import { mkdirSync, writeFileSync } from "node:fs"

const REF = "3e0188e22750c22f32cbcfc8a07b5c0cbe51f6d9"
const NAMES = [
  "ascii",
  "could-not-ask",
  "declined",
  "failed",
  "failed-early",
  "interrupted-question",
  "interrupted-step",
  "normal",
  "notes",
  "notes-aligned",
  "piped",
  "plan-changed",
]

const target = new URL("../src/timeline/fixtures/", import.meta.url)
mkdirSync(target, { recursive: true })

for (const name of NAMES) {
  const url = `https://raw.githubusercontent.com/kud/shui/${REF}/tests/fixtures/timeline/${name}.txt`
  const response = await fetch(url)
  if (!response.ok) throw new Error(`${url}: ${response.status}`)
  writeFileSync(new URL(`${name}.txt`, target), await response.text())
}

console.log(`${NAMES.length} fixtures from kud/shui@${REF}`)

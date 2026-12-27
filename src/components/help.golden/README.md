# Help goldens

Copies of the `shui usage` fixtures at `v1.9.1`, byte for byte:
[`kud/shui` `tests/fixtures/usage`](https://github.com/kud/shui/tree/v1.9.1/tests/fixtures/usage).
That folder states the layout and what each case is. A change to these files
starts there, never here.

`help.test.ts` builds the input of each case and compares what `renderHelp`
prints with the file. `full.colour.txt` writes its escapes as `cat -v` does
(`^[`, and `M-BM-7` for the middle dot), so the test spells its output the same
way before comparing.

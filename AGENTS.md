# Building a CLI with @kud/ink-ui

The design-system manual, for an AI agent or a person writing a terminal UI
against this package. It carries the judgement calls the type definitions
cannot express — what the tokens mean, who owns the keyboard, what a page looks
like, why a state is never a colour. Everything else is in the types, which are
always current.

## Read the types, not a list

**The exhaustive component surface is `dist/index.d.ts`.** Read it before
reaching for anything. This file deliberately does not list what exists: a
hand-maintained inventory goes stale, and a stale inventory is worse than none
because it tells you a component is missing when it is not.

**Before writing any component, check it isn't already here.** Bordered panes,
the page frame, scrolling viewports, selectable rows, tables, tab bars,
spinners, progress bars, step lists, trees, diffs, empty states, key/value
pairs, badges, pills and footer key hints are all provided. A hand-rolled version of one of these is the single most common
mistake in a consuming repo.

## The one rule that isn't in the types: who owns the keyboard

Components split into two kinds, and mixing them up is what produces a screen
that swallows keystrokes or responds twice.

**Uncontrolled — these call Ink's `useInput` themselves.** Mount at most one
per focus region, and gate the rest with `isDisabled` / `isActive`:

`Select` · `MultiSelect` · `TextInput` · `EmailInput` · `PasswordInput` ·
`ConfirmInput` · `ScrollView` · `UpdateBanner` · `CommandPalette` ·
`LayerHost` (`esc` / `backspace` while a layer is open) · `KeyHelp` (`?`)

**`PasswordInput` is the exception: by default it does not call `useInput`.**
Its `secure` mode (the default) reads the line the way `sudo` does, with echo
off and canonical mode on, so the terminal's own secure-input lock engages
(iTerm2's "engage at password prompts") and nothing is drawn as you type. That
needs the terminal out of raw mode, so **every other `useInput` — `useAppKeys`,
a `FocusScope`, your own hotkeys — must be inactive while it is focused**; if
one still holds raw mode it falls back to the masked field, quietly. In secure
mode `esc` and arrow keys are part of the line, not keys: give the screen
another way back, and expect `onChange` only once, with the whole line, on
Enter. Ctrl-C still quits. `secure={false}` is the masked field (`*` per
character, `useInput`, no lock) and behaves like the other inputs.

**Presentational — everything else.** They take `active` / `value` / `on` and
render. They never listen for keys, so they compose freely and you drive them
from your own state.

**The hooks supply that state.** `useTabs(items)`,
`useListCursor(length)` and `useTable({ data, columns })` own the keyboard so
you don't hand-roll it — and all three take `{ isActive }` so a screen with
several focus regions can gate them.
`useTabs` binds Tab / Shift+Tab and ←→ alike, wrapping (a tab bar is a ring),
and takes `{ arrows: false }` where ←→ mean something else on that screen;
`useListCursor` clamps (a list has ends) and takes `{ wrap }` when you
genuinely want circular.

**Several uncontrolled components on one screen share a `FocusScope`.**
Rather than threading `isDisabled` through each by hand, wrap the region in
one `FocusScope`: it binds Tab / Shift+Tab (wrapping, skipping disabled
stops), and every uncontrolled component above joins it and listens only
while focused. Each takes optional `focusId` and `autoFocus`; outside a scope
they behave exactly as before. `FocusRing` is one stop drawn from the theme —
the pointer, a bold label and a heavy border, the accent only as
reinforcement — and whatever it wraps inherits its focus instead of adding a
second stop. A nested `FocusScope trap` keeps Tab inside a dialog while it is
mounted and hands focus back when it goes. `useFocusManager` moves focus
from code; `useFocusable` joins a component of your own. The scope binds Tab
and nothing else: never `esc`, which stays the peel's. On a screen whose Tab
already belongs to `useTabs`, pass `keys={false}` and drive focus from code.

**What floats above a screen is a `Layer`, drawn by one `LayerHost`.**
Mount the host once at the root, inside the providers your layers read —
a layer's content is drawn at the host, not where its `Layer` stands — and
open a layer by mounting it: `{confirming && <Layer title onClose>…</Layer>}`.
`kind="modal"` (the default) is centred over a backdrop, `overlay` takes the
host's whole frame, `popover` sits at `top` / `left` with nothing veiled. Each
layer is a `FocusScope trap`, so Tab stays inside the topmost and focus goes
back where it was when it closes; the host mounts the root `FocusScope` if
there is none. While anything is open the host is the one claimant of `esc`
and `backspace`, closing the topmost through its `onClose`, and `useAppKeys`
stands its peel down until the stack is empty — so mount `useAppKeys` inside
the host. A layer holding a text field passes `dismissible={false}` and closes
from the field's `onCancel`, since `backspace` deletes there. Your own hotkeys
gate on `useLayer().isTop`, or the screen under a dialog keeps answering.
The backdrop veils rather than dims — Ink cannot dim a cell it does not own —
in the `track` ground, or a dim `░` (`.` on ASCII) without colour.

**Keys are declared once and drawn twice.** `useKeyBindings(bindings, {
group })` registers what a screen answers to on the layer it sits on — so
declare a dialog's keys from inside its content, not where its `Layer` is
mounted — and binds nothing. `KeyHelp`, mounted once in the main tree, draws
the topmost layer's footer bindings then the fixed tail, and `?` opens the
grouped legend as a layer over whatever is on top; `?`, `esc` or `backspace`
closes it. Pass it `isActive: false` while a text field has focus. Each
layer's frame draws its own footer from the same registry, because a modal's
backdrop covers the page footer.

**Three keys belong to the app, never to a screen: `q`, `esc`, `backspace`.**
`useAppKeys({ onBack, onQuit, atRoot, isActive })` binds them, and it is
mounted **once, at the root**. Ink runs every active `useInput` on every key
with no order and no propagation, so "who gets `esc`" is only ever solved by
there being one claimant. `q` calls `onQuit`, which defaults to Ink's own
`exit()` and never `process.exit` — the terminal has to be restored. `esc` and
`backspace` call `onBack`, the host's *peel*: close the topmost layer you own
and return `true`, return `false` when there was nothing to pop, and `atRoot`
says what happens then — `"ignore"` by default, because a key that sometimes
quits is a key you flinch from. It is not a back stack: a host's layers are a
priority order over its own booleans (cockpit's has eight arms), and that
order stays in the host as a plain function. Pass `isActive: false` while a
text field has focus; there `q` is a letter and `backspace` deletes.

**A view exported from a `*-ink` package takes `onBack` and never binds `esc`
or `q` itself.** The host's peel routes to it. It binds only the keys that
open and close layers it pushes itself — its own overlay, its own expanded
row — and nothing the app already owns. Otherwise the mounted view and the
root hook both fire on the same `esc`, and the user goes back two levels for
one keystroke.

**Never write `useInput` to move a cursor, switch a tab, or leave.** That is
what the hooks are for, and hand-rolling it is how arrow keys, `esc` and `q`
end up behaving differently on every screen.

## The keys contract

This is the contract every `@kud` TUI honours, verbatim, so a user moving
between them never relearns "how do I leave":

> `q` quits from anywhere, at any depth, no confirmation; never "close the
> overlay", never "back". `ctrl+c` likewise. Inside a focused text input `q`
> types and `backspace` deletes — the input owns the keyboard, `esc` blurs it
> and keeps the value. `esc` and `backspace` are synonyms for **back exactly
> one level**: input focus → overlay → screen → filter → main. A list filter
> is the bottom of the peel: `/` types, `↵` or `esc` keeps the filter and
> hands the letter keys back as hotkeys (an empty term leaves no filter),
> `ctrl+u` clears the term and stays in the field, `/` again goes back into
> the term, and `esc` from the list clears it once every layer above it is
> gone, so `esc` twice clears it from anywhere. At the main page with no
> filter `esc` does nothing, never quit. `?` opens the legend as an overlay
> everywhere. Only one thing listens at a time.

`TextInput` already does its half for a value prompt: `onCancel` fires on
`esc` and the value is kept. A list filter is `useFilterMode` instead — see
below — because it also has a kept mode the host's peel clears.

**The filter, vim's way.** A list filter has two modes and every `@kud` TUI
uses the same two. `useFilterMode()` owns them and returns `{ term, typing,
caret, active, clear, hints }` — `caret` is the index into `term` (←→ move it
while typing, printable input inserts there). Wire it in four places and nowhere else:
`useListCursor(n, { vimKeys: !typing })` so the arrows still walk the matches
while `j`/`k` type; `useAppKeys({ isActive: !typing })`; an early return in
your hotkey handler while `typing`; and one arm at the bottom of your peel,
`if (filter.active) return (filter.clear(), true)`. Matching stays yours —
the hook only holds the term. Draw it with `FilterBar` (passing `caret`) in
`Page`'s `filter` slot, and while `typing` show `filter.hints` in place of
your own, since they are the only keys that work.

This was amended on 2026-09-30, when `esc` never cleared a filter and one could
only be removed a character at a time, and again on 2026-10-05: `esc` while
typing now keeps the filter like `↵`, so leaving the field never throws the
term away, `ctrl+u` clears it in place, and clearing stays the peel's job.

## The page: six bands, one frame

Every screen of an app — list, detail, loading, error, prompt — sits in the
same frame, so the border and the title row never come and go between states.
`Page` draws it and binds no keys, which is what lets a host take the frame
before (or without) taking the hook. Six bands inside one round border:

1. **Title row** — the cockpit's, made general. The app's glyph and name,
   bold in the accent; the count dim, padded in front so the header never
   shuffles as it changes (`  127 items  ·  `); `@user` plain, never dim —
   scope is the one fact this row exists to state; a further `scope` dim; an
   `alert` bold in the accent (red when `critical`) for something to act on
   today; a `status` that is news (`● 5 new · 38 moved · r apply`, bold
   accent), busy (`↻ refreshing…`, info) or quiet (`updated 42m ago`, dim);
   then a dotted rule `╌` in dim info to the edge, which absorbs whatever
   width the status gains or loses. Constant across every page of the app.
   That is how you know which app you are in and how stale it is, and
   neither changes when you open an item.
2. **Blank row** — where search lives when it is open: `Page`'s `filter`
   slot, which takes this row rather than adding one.
3. **Tabs** — only on pages that have them. A detail page passes none and the
   band is dropped, never left empty.
4. **Body** — whatever the page is for.
5. **Counter** — right-aligned, dim: `3 of 12`, `↓ 40%`.
6. **Hints** — the footer, in the order below.

A root page:

```
╭──────────────────────────────────────────────────────────────────╮
│ ◆ Jira   12 items  ·  @you  updated 2m ago  ╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌ │
│                                                                  │
│  To do (4)  In progress (6)  Done (2)                            │
│             ───────────────                                      │
│                                                                  │
│  ── SHOP-300 Checkout ──                                         │
│  ❯ ▲ SHOP-312  Retry a declined card               bug   3d      │
│      SHOP-318  Address form loses its state        task  1w      │
│  ── SHOP-410 Search ──                                           │
│    ▼ SHOP-412  Typo in the empty state             task  2w      │
│                                                                  │
│                                                        3 of 12   │
│  ↑↓ move  ⏎ open  o browser  ⇥ tab  / search  ? help  q quit     │
╰──────────────────────────────────────────────────────────────────╯
```

A nested page keeps the app's title row; the item's key becomes the body's
first header and the facts gain a breadcrumb, so freshness survives to the
moment the user acts:

```
╭──────────────────────────────────────────────────────────────────╮
│ ◆ Jira   SHOP-312 · 3 of 12  updated 2m ago  ╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌ │
│                                                                  │
│  ▲ SHOP-312  Retry a declined card                       bug     │
│                                                                  │
│  Status     In progress                                          │
│  Assignee   @you                                                 │
│  Updated    3d ago                                               │
│                                                                  │
│  A card the issuer declines is shown as a network error, so the  │
│  customer retries a card that will never go through…             │
│                                                        ↓ 40%     │
│  ↑↓ scroll  o browser  ⌫ back  ? help  q quit                    │
╰──────────────────────────────────────────────────────────────────╯
```

In code that is `<Page icon title count user scope status tabs counter hints page="nested">`
around the body; `PAGE_CHROME` is the four lines the frame spends around the
body (two borders, the title row, the blank under it) — subtract it, plus the
tab band and the footer rows you use, when sizing a body to the terminal.

**`fill` sizes the frame to the terminal and follows it on resize.** Give the
root page of a full-screen app `fill`; leave it off for a page printed inline
in a scrolling shell, which should stay as tall as its content. An explicit
`width` or `height` still wins on its own axis, and the title row's rule is
priced off whichever width won, so it always reaches the border.

**Skeletons are for when nothing is known yet.** Before the first load lands,
the body is `SkeletonRows` — `widths` as fractions of the space, cycled in
order, `gapEvery` to hint at grouping, `indent` to sit under a gutter — and a
tab whose count is unknown takes `count: null`, drawn as a chip holding `–` at a two-digit
count's width. `SkeletonBar` is the single bar they are made of, for a
value in a detail row. A soft highlight band sweeps each bar left to right on
one shared clock, staggered per row so the wave travels diagonally, then loops
after a short pause — a first load with nothing on screen reads as frozen
without motion. `animate={false}` stills them; the theme's motion policy — piped output, `NO_MOTION` /
`REDUCE_MOTION` are still automatically.
**Once anything is known, never go back to skeletons:**
a refresh keeps the stale rows and counts on screen and says busy in `Page`'s
status slot (`↻ refreshing…`).
`Panel` stays for inner regions inside `Columns`.

## The footer, in order

Hints read left to right in one fixed order, so the eye learns the tail once
and finds it on every page of every app:

| Position | Cells | Where |
| --- | --- | --- |
| 1 | Navigation — `↑↓ move`, `⏎ open` | every page |
| 2 | Page actions — cap three; the rest live in `?` | every page |
| 3 | Mode switches — `⇥ tab`, `/ search` | main page only |
| 4 | `⌫ back` | nested pages and overlays only, never on main |
| 5 | `? help` | every page with a legend |
| 6 | `q quit` | every page, always last |

`Page` passes `page` and `help` through to `FooterHints`, which appends the
last three from `tailHints(page, help)`. A host passes only its own hints —
navigation, actions, modes — and never those three, so the tail cannot drift
between apps. `⌫` is shown, `esc` implied.

## Reaching for the right composition

| You need | Compose |
| --- | --- |
| A scrolling list of selectable rows | `useListCursor` + `SelectableRow`, one row per item |
| A list or detail body before its first load lands | `SkeletonRows` in the body, `SkeletonBar` for a lone value, `count: null` on tabs — then real content, kept through every refresh |
| A long scrollable text/log region | `ScrollView` with `StyledLine[]` — it owns its own scroll keys |
| A tab bar | `useTabs` + `Tabs` — the hook holds `active`, the component renders it; a tab takes an optional `icon` before its label, and the strip folds inactive icon tabs to `icon count` when it does not fit its `width`, then collapses to the active tab between `‹ ›` with `tab 1 of 7` and the tabs that warn |
| Tabular data with aligned columns | `Table` with a `Column[]` spec — do not lay out columns by hand |
| A table you move through, sort and pick rows from | `useTable` + `Table`, spreading `tableProps` — the hook owns ↑↓ ←→ `s` `␣` `a`, the table draws the window; give it `height` and only that many rows render, however many there are |
| A column whose cell is a state | `statusColumn` — glyph, word and token together, sorted by severity |
| Two or more side-by-side regions | `Columns`, and `Panel` for each region that needs a border |
| Equal-width cards or tiles in rows that collapse when narrow | `Grid` with `columns` and `minColumnWidth` |
| A master/detail split that stacks below 60 columns | `SplitPane` with `primary`, `secondary`, `ratio` and `width` |
| A focusable bordered region | `Panel` with `focused` — the border brightens and the title gains a ● marker |
| One-off prompt for a value | `TextInput` / `EmailInput` / `PasswordInput` / `ConfirmInput` — a secret goes in `PasswordInput`, secure by default, with every other `useInput` stood down while it is focused |
| Pick one / pick many from a list | `Select` / `MultiSelect` — these own their keyboard, unlike `SelectableRow` |
| A list you can narrow by typing, then act on with hotkeys | `useFilterMode` + `FilterBar` in `Page`'s `filter` slot — see the filter under the keys contract |
| Several fields or regions that each take keys, Tab between them | `FocusScope` around them, `FocusRing` per stop; `FocusScope trap` for a dialog over them |
| A dialog, sheet or menu above the screen | `Layer` (`modal` · `overlay` · `popover`) under one `LayerHost`; gate the screen's own keys on `useLayer` |
| A destructive or modal yes/no confirmation over a screen | `ConfirmDialog` inside `LayerHost` — `tone="danger"` focuses Cancel by default and guards against stray `y` |
| A footer and a `?` legend from the keys screens declare | `useKeyBindings` on each screen and layer, `KeyHelp` once in the main tree; `KeyLegend` to draw a legend yourself |
| A launcher — type, pick a row, Enter runs it | `CommandPalette`, mounted as the topmost layer with `useAppKeys` stood down; hand `fuzzyFilter` to `onQueryChange` for a fixed command tree, or derive `items` from the query yourself; `titleWidth` lines the hints up in a column, `trail` says where a row lives |
| A persistent key-hints footer | `FooterHints` with `Hint` tuples: `[["↑↓", "move"], ["q", "quit"]]` |
| Label/value detail rows | `KeyValue` with a shared `labelWidth` so values align |
| A category label — `epic`, `draft` — that should read as one object | `Pill`, filled and rounded; `Badge` for the bracket form. Never for a reference the reader follows |
| Transient feedback | `StatusMessage` (inline) · `Alert` (boxed, with title) · `Toast` (self-dismissing) |
| Work heading for done | `ProgressBar` — the edge moves in eighths of a cell; `indeterminate` when there is no known end, `label`, `showValue` and `eta` around it |
| A bounded measurement — disk, quota, a score | `Meter`, quiet `secondary` until `warning` / `critical` is crossed, then the hue *and* `⚠` / `✗` |
| The same progress in the terminal's tab or taskbar | `useTerminalProgress({ value, state })` beside the bar — OSC 9;4 on Ink's side channel, a no-op where unsupported, cleared on unmount and exit |
| A sequence of jobs and where each stands — an install, a deploy, a PR's checks | `Steps` — six shapes for six states (`✓` `✗` `⚠` `◌` `-` and a spinner), the running one bold; the host owns the states |
| A list or search that came back with nothing | `EmptyState` — the sentence bright, the question it asked dim, the keys that work from here; an error is `Alert`, not this |
| A hierarchy — files, an epic over its children | `Tree`, connectors in the `dim` ink and a folded branch showing `+N`; `flattenTree` gives the same rows to a cursor |
| A diff — `git diff`, a review comment's hunk | `Diff`, the `+` / `-` gutter carrying the change and context in `secondary`; `parseDiff` to count or window the lines first |
| Busy with nothing to measure | `Spinner` with `type` (`dots` · `line` · `arc` · `pulse` · `bounce`) — one shared Ink clock, a still frame when piped or under `NO_MOTION` / `REDUCE_MOTION` |
| A command that runs its steps once and exits, with a question or two | `createTimeline` from `@kud/ink-ui/timeline`, not a component: never mount an app for it, and import nothing else from ink-ui before it, or a pipe loads Ink for nothing |
| A URL the reader can open | `Link` — OSC 8 where the terminal draws it, `text (url)` where it cannot; never print a raw escape yourself |
| A rule between sections | `Divider`, optionally labelled, `light` / `heavy` / `double` / `dashed`; `Spacer size` for a fixed gap, bare `Spacer` to push siblings apart |
| A `--help` screen | `renderHelp` for a plain CLI, with `helpFromCommander` inside commander's `configureHelp`. Never hand-format help — the shape is `shui usage`'s, byte for byte |
| App chrome | `Page` as the frame of every screen, with `useAppKeys` once at the root; `Banner` at the top of a non-paged CLI, `Header` per section, `LoadingScreen` while booting |
| Colour, motion and glyphs that fit the terminal | `probeTerminal()` before `render()`, one `ThemeProvider` at the root, `useTheme()` in anything you draw — never `process.env` |

Composing a domain component on top of these is right and expected — wrapping
`Table` to render your own row shape is the system working. Reimplementing
`Table` is not.

## Opening the command palette: the trigger is the host's

`CommandPalette` binds no open key. A terminal never passes a `⌘` chord
through to the program, so a literal `⌘K` cannot be a binding. The host picks
a chord the terminal does deliver and opens the palette from its own
`useInput`; `Ctrl+K` is the convention across `@kud` TUIs. A user who wants
`⌘K` maps it in their terminal to send the same byte (`0x0b`, which is
`Ctrl+K`), so the host binds one chord and both work.

While the palette is open it is the topmost layer: stand `useAppKeys` and the
host's own hotkeys down with `isActive: false`, and close it from `onClose`.
`esc` goes back one level there as everywhere: with a query typed it empties
the query and the palette stays, and only with none does it call `onClose`.
Say so in the `hints` you pass: `esc clear` while there is a query, `esc
close` (or `quit`, for a page) once there is none.

A row is one line: the title, the hint, and a `trail` at the right edge for
where the row lives. A hint that does not fit ends in `…`; under 60 columns
the trail goes first. `fuzzyFilter` ranks by the name before anything said
about it — the name is the query, starts with it, holds it; then a keyword or
the group; then the hint; then the name's letters in order — and keeps your
order inside a rank, so ties are yours to settle by the order you pass. It
returns each row with the cells that earned its rank, and the palette draws
them underlined and bold: a match is a shape and a weight, never a tint.

The palette's `message` is the one line drawn where the rows would be when
there are none. A string is muted: what the query did not find, what is not
configured. A failure is not a miss, so pass a `PaletteMessage` with
`tone: "error"` and it draws in `colors.error` behind `✗`; give it `onSubmit`
and Enter retries while it shows, so the input stays open and a failure never
has to pose as a row to be actionable.

## Colour: what the tokens mean

**Colour comes from tokens, never from a string literal.** Import `colors` and
use it. A literal like `color="orange"` or `color="#FF8C00"` is wrong even when
it renders identically — it breaks the moment a token moves.

```ts
import { colors, palette, priorityColors, softColors, tonalColors, tonalStrongColors, spacing } from "@kud/ink-ui"
// colors: accent · secondary · muted · dim · success · error · warning · info · pending · group
//         ticket · pr · link · added · removed · selection · track · trackHighlight
// palette: the raw hexes those are drawn from; priorityColors: highest · high · medium · low · lowest
// softColors: seven of them (not secondary), as quiet measured fills
// tonalColors/tonalStrongColors: the same seven hues as tints over the ground, inked in the hue — rest, and the stronger thing-you-are-on
// spacing.xs 1 · sm 2 · md 3 · lg 4
```

Each token answers a different question, and picking by "what looks right" is how
two of them end up doing one job.

- **The default foreground is the answer.** No token. The row's title, the
  value in a key/value pair, the number the screen exists to show.
- **`accent`** (`#FF8C00`, the one brand hex) says *here* — the active tab's
  label and its underline, the focused thing, the app's own mark. One `accent`
  per region: two on a row fight, which is why `group` is deliberately not the
  accent hue.
- **`secondary`** (`#BCBCBC`, 256-colour 250) is the third neutral, text that is *context
  rather than the answer* — a row's labels beside its title — and must read as
  its own tier. The default foreground is the answer, `muted` is furniture, and
  a middle tier drawn in either of those is not "quiet", it is absent. It is a hex because the tier only exists as a measured step, tuned to
  the dark ground every consumer already commits to. It has no soft twin
  because it is never a fill.
- **`muted`** (`#9E9E9E`, 256-colour 247) is furniture: the frame, hint
  labels, facts, the counter, an age. Everything the reader may skip. `dim`
  (`#8A8A8A`, 245) is one step below, for rules and separators only. All three
  neutrals are fixed greys that reach 4.5:1 on the dark ground (CLI design
  system v0.4.0), never palette index 8, which themes repaint.
- **`success` · `error` · `warning` · `info`** are verdicts and events, and
  they never travel alone: `StatusMessage` and `Alert` pair each with its
  glyph (`✓` `✗` `⚠` `ℹ`) because the shape is the channel and the hue only
  reinforces it.
- **`added` · `removed`** (`#4ADE80` · `#FF6B6B`) count a diff: the `+N -N`
  beside a PR. Not `success`/`error`: a run of digits needs more chroma than a
  single glyph, and a line count is a size, not a verdict.
- **`group`** is the container of the rows beneath it — an epic heading, a
  fence over children that live elsewhere.
- **`track`** (`#2b323d`) is ground, not ink: the unfilled part of a
  `ProgressBar` and the base of a `SkeletonBar`. `trackHighlight` is the crest
  of that ground — the lighter step a skeleton's shimmer band peaks at, the
  falloff each side blended between the two. Still ground, never a state and
  never text — the crest is kept well above the base so the two separate by
  lightness for any reader.

`softColors` is the seven semantic ones desaturated and darkened so white ink
reads on all of them against a dark ground, measured for a deutan/protan
reader. Only `Pill tone="soft"` should reach for it.

`tonalColors` is the same seven hues as tints over the ground, inked in the
hue — rest — with `tonalStrongColors` the stronger step for the thing you are
on. Only `Pill tone="tonal"` should reach for either.

The one exception to the token rule is `<Pill color>`, for a state an external
system **invented** and whose colour is its vocabulary — GitHub's merged
purple, a CI provider's result colours. Never for that system's *skin*: Jira
paints its issue types, but a type is a classification and takes a `variant`
chosen by meaning. The test is whether the hue names a state the reader already
knows from the source, or merely decorates a category the tokens can already
say. The pill inks itself against whatever fill it is given, so a caller never
picks a foreground.

## Colour system

Every hue comes from `@kud/glyphs`' `colors.json` — `ansi16`, `ansi256` and
a dark `hex` per token, plus its state map — and is never re-typed here.
`palette` holds the dark truecolour hexes (`Palette` is their union), `colors`
maps roles onto them, `priorityColors` (`PriorityColor`) is the priority tier:
plain constants, tuned to #1a1b27, for code that predates themes.

A component reads `useTheme()` instead, which resolves the same roles for the
terminal in front of it. Three levels, named and contracted like shui's:
`default` (the full palette at the terminal's depth — truecolour, the 256
layer or the 16-colour floor — dark, or light with `background: "light"`),
`minimal` (the 16 ANSI colours by name) and `plain` (no colour; forced
whenever the terminal has none). `validateTheme` names any missing token.

1. **Hex or a glyphs layer, never an ad-hoc ANSI name.** The terminal theme
   repaints `cyan`, `magenta` and `gray`; a token is a hex, a glyphs 256
   index, or — only at the `minimal` level, where the user's palette is the
   point — the glyphs `ansi16` slot.
2. **Red is for errors and failures only.** Not priority, not brand.
3. **Status always carries a glyph or a word** (`✓` `⚠` `✗` `ℹ` `◌`); the hue
   only reinforces it. `pending` has no hue: waiting is not news.
4. **Identifiers take identifier hues, never status hues.** `ticket` (yellow)
   for a Jira-style key, `pr` (orange) for a PR or issue number; bold only on
   the row's own identifier, regular when cited. `link` (blue) is never an
   identifier.
5. **The accent is spent once per row or column.** On a PR row the number *is*
   the accent, so nothing else there spends orange; the `❯` keeps its column.
6. **Four text tiers:** default foreground, `secondary`, `muted`, `dim`. `dim`
   is furniture (rules, separators, borders), never text to read.
7. **On the `selection` ground, `muted` lifts to `secondary`**, and the row
   still carries `❯`: the fill alone is 1.4:1.
8. **Solid fill is an event, soft fill is a classification, tonal fill is chrome.**
9. **Priority is lightness, not hue:** `ink` → `grey` → `slate`, with the
   chevron shape carrying the rank.
10. **An external system's state colour may be used, never its theme.**

Never share a hue: `accent`/`ticket`; identifiers/status; priority/status;
`ticket`/`pr`; `success`/`warning` (hence mint, not green); `pending`/any hue.
`warning` sits between `pr` and `ticket`, which is why it always carries `⚠`
and a word. `tokens.test.ts` checks these pairs stay apart at 256 colours.

## Pill: solid says something happened, soft says what it is, tonal says where you are

The law in one line: **the column says where it sits, soft says what it is,
solid says something happened, tonal says where you are.**

- **`tone="solid"`** is an *event* — `merged`, a fresh arrival, a removal. It
  earns its loud fill by being news. The default, so nothing already rendered
  moves.
- **`tone="soft"`** is a *classification* — `epic`, `bug`, `task`. A quiet,
  permanent fill from `softColors`, built to sit on every row without
  out-shouting the one row that has news.
- **`tone="outline"`** is the same classification as a hue-only ring, for a
  ground where even a soft block is too much.
- **`tone="tonal"`** is *chrome* — a count, a slot label. A tint of the hue
  over the ground from `tonalColors`, inked in the hue: the quietest filled
  form, for what the frame says about itself rather than row data. `Tabs`
  draws its counts in it; nothing else should reach for it without a reason
  as good. `strong` takes the tint from `tonalStrongColors` and bolds the
  label, for the thing you are on — the active tab's chip — and is ignored by
  every other tone.

A screen where every pill is solid has no way to say which pill is the news.
And a pill is for a word that *is* the information; a reference the reader
follows — a ticket key, a repo — stays dim text, because a fill gives a
breadcrumb a weight it has not earned, and once everything is a pill none of
them is. `pillWidth(text)` prices a pill before you lay out a fixed-width row:
label plus two caps.

## State is never signalled by colour alone

**Every state carries a glyph, a word or a weight as well as its colour.** A
colourblind reader cannot see the hue, a piped terminal has no colour at all,
and a test frame carries no escape codes — so a state that lives only in a
tint is a state nobody can test for. `SelectableRow` marks the active row with
`❯` *and* bold; `CommandPalette` underlines the letters a query matched as
well as bolding them; `Tabs` marks the active tab by the presence of its
underline, not its hue; `Panel` gains a ● when focused; every `StatusMessage` leads with
its glyph; a pill's word carries the meaning. Hold that line in anything you
add.

Two worked examples from real boards:

- **Opposing marks need distinct shape *and* a lightness step.** A
  Jira row's priority is `▲` above normal, `▼` below, nothing for normal. The
  shapes are the channel, but two arrows painted in the same colour still read
  as "a mark" at row-scan speed. Priority is ordinal, so `priorityColors`
  steps it in lightness (`ink` → `grey` → `slate`), never in a status hue:
  a red chevron would claim a failure.
- **`behind` is a word, and the bright one.** When an epic's status trails its
  children — still To do with a child started — its trailing note reads
  `behind · 1 In progress`, the word bright and the rest dim. A word rather
  than a glyph, because the one-column glyphs that survive a monospace grid are
  few and already mean something else. Bright rather than red, because it is
  the one thing on the row the reader must not miss, which is the next rule.

## Emphasis follows importance

**Dim means "you may skip this". The answer is the brightest thing on the
row.** A caveat, a unit, an age, a source: `muted`. A count, a verdict, a
version, the word `behind`: default foreground or bold. Getting this backwards
is worse than no styling at all — a flat wall of text is merely flat, whereas
an inverted hierarchy points the eye away from the answer. So a status note
that is mostly furniture keeps its one load-bearing word bright, a facts
segment stays dim beside a bold app name, and a counter never outshines the
row it counts.

## House rules

**Set the icon mode once, before the first render.** `setIconMode("nerd")`
swaps in Nerd Font glyphs; the default `"text"` is safe everywhere. Components
read it at render time, so calling it after mounting does nothing.

**One `ThemeProvider`, at the root, fed by `probeTerminal()`.** Probe before
Ink's `render()` — Ink takes stdin the moment it mounts, and a late reply is
read as keystrokes — then wrap the app once:

```tsx
const capabilities = await probeTerminal()
render(
  <ThemeProvider capabilities={capabilities}>
    <App />
  </ThemeProvider>,
)
```

The theme carries the policy every component reads — `color`, `motion`,
`static`, `screenReader`, `unicode` — so no component, and no component you
write, asks `process.env` for `NO_COLOR`, `NO_MOTION` or `isTTY` itself.
Without a provider, `useTheme()` returns the ambient theme: today's dark
palette and unicode glyphs, still honouring `NO_COLOR`, `NO_MOTION` /
`REDUCE_MOTION`, a pipe and `INK_SCREEN_READER`. A colour that arrives as a
prop goes through `paint(theme, color)` so `NO_COLOR` reaches it too. In a
component of your own, take colours and glyphs from `useTheme()` rather than
importing `colors`: `theme.glyphs` is the `ascii` set on a locale that is not
UTF-8, mirroring shui's, and a `✓` on such a terminal is a box nobody can
read.

**ESM only.** `import`, never `require`. Node ≥ 22, with `ink` ≥ 7 and
`react` ≥ 19 as peer dependencies the consuming project installs itself.

## Traps

- **A row that overflows its container compresses every flexible child.** If a
  gutter or marker column must hold its width, wrap it in `<Box flexShrink={0}>`.
  This only bites on content long enough to overflow, so it survives short test
  fixtures and breaks in real use.
- **`esc` with two claimants goes back two levels.** With a `TextInput`
  focused, its `onCancel` and the root `useAppKeys` both hear the same `esc`
  unless the hook is given `isActive: false` for the duration. Blur the input
  in `onCancel`, let the hook stand down while it is focused, and one keystroke
  does one thing.
- **Check `key.backspace` and `key.delete` together.** The Backspace key sends
  DEL (127) on a Mac and BS (8) elsewhere; Ink 7.1 maps both to `backspace`,
  but older terminals and older Ink report DEL as `delete`. `useAppKeys` and
  `TextInput` check both flags, and a hand-rolled handler that checks one
  works on one keyboard and not another.
- **`Table` needs `maxWidth`** when it sits inside a bordered `Panel` or
  `Page`, or the columns size against the terminal rather than the pane.
- **Pass `Table` the same `columns` and `data` objects between renders.**
  Every cell is formatted and measured once and memoised on those two
  references; a `columns` array rebuilt inline re-measures every row on every
  keystroke, which is invisible at twelve rows and a stall at ten thousand.
- **A table's `esc` belongs to the peel.** `useTable` never binds `q`, `esc`
  or `backspace`; to let `esc` drop a selection, add an arm to the host's
  peel — `if (table.selected.length) return (table.clearSelection(), true)`.
- **A `Layer` re-renders its own slot, not the host.** Its content follows
  the `Layer`'s props on every render, but context is read at the host: a
  provider mounted between the host and the `Layer` does not reach the
  layer's content.
- **`Toast` returns `null` once it has expired** — it unmounts itself, so don't
  rely on it holding layout space.
- **`useTabs` returns `active` as possibly `undefined`** when the item list is
  empty. Guard before indexing.
- **Give every tab a marker of the same width, or none.** A marker on one tab
  alone shifts every tab after it, and a bar that moves when news arrives is a
  bar you have to re-find.

## Testing a component

Every component renders a real Ink tree under `ink-testing-library`, and the
shape of a test is the same each time:

```tsx
const { lastFrame, stdin } = render(<Host />)
stdin.write("q")                     // or String.fromCharCode(27) for esc
await new Promise((r) => setTimeout(r, 60))   // Ink handles input async
expect(lastFrame()).toMatch(/⌫ back.*\? help.*q quit/)
```

Drive keys through `stdin.write` and wait a beat before asserting — Ink
processes input on its own tick, and a synchronous `expect` reads the frame
from before the key landed. Assert on what the frame *shows*: the glyph, the
word, the order of the cells. The runner is not a TTY, so the frame carries no
escape codes and a colour choice is unobservable — which is the accessibility
rule enforcing itself, since a state you cannot test for is a state that lived
only in a tint. Where a colour decision genuinely has to be asserted, export the
pure function that makes it and test that, as `Pill` does with its ink picker.

Unmounting is global: `src/test-setup.ts` registers ink-testing-library's own
`cleanup` in `afterEach`, so a component holding a timer cannot leak into the
next test and nobody has to remember it per file. `src/test-setup.test.tsx`
fails if that line is removed. Workers are capped at four in
`vitest.config.ts` for a reason recorded there — a suite that silently fails
to start a third of its files looks exactly like one that passed.

## Working on this repo

If you are editing ink-ui itself rather than building with it: filenames are
kebab-case (`command-palette.tsx` exporting `CommandPalette` — the file is a path,
the export is code, and only the second is PascalCase), components stay
presentational unless they are in the uncontrolled list above, every new
component needs a `.test.tsx` beside it, and the public surface is whatever
`src/index.ts` exports — a component not exported there does not exist.
`npm run demo` renders the gallery. Run `npm run typecheck`, `npm test`,
`npm run build` and `npm run check:agents` before committing; the last one
fails the moment this file cites a symbol the index does not export, so cite
nothing before it ships.

## Spec first

This package is a kit that implements [kud/cli-design-system](https://github.com/kud/cli-design-system); the spec is the base and the kit interprets it, never the other way round. A new component, or a new variant or behaviour of an existing one, starts there: its spec under `components/<name>/`, its conformance cases and its `implementations.json` entry, tagged. Only then is it implemented here against that tag. A component that exists here with no spec behind it is a gap to file upstream, not a precedent.

`npm run check:spec` enforces it in CI: every component `src/index.ts` exports (and every subpath entry) needs an entry in `implementations.json` for ink-ui at the tag in `tests/spec/VERSION`. The components that shipped before their spec are listed in `spec-allowlist.txt`, which only shrinks: never add to it, spec the component instead.

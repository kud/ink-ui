import React from "react";
import { Box, Text, useStdout } from "ink";
import stringWidth from "string-width";
import { glyph } from "@kud/glyphs";
import { ambientTheme, useTheme } from "../theme/theme-provider.js";
import type { Theme } from "../theme/theme.js";
import { Pill, pillStyle } from "./pill.js";

export type TabItem<T extends string = string> = {
  value: T;
  label: string;
  /**
   * A single glyph drawn between the `marker` gutter and the label, one space
   * before the label — a Nerd Font char, a geometric shape, whatever names the
   * tab at a glance.
   *
   * It is part of the label, not a second gutter: it takes the label's own
   * style (bold in the accent when active, dim when not) and the active rule
   * spans icon, space and label together. The marker keeps its own cell and its
   * own colour, so a pulse appearing beside an icon still moves nothing.
   * Measured with `string-width` rather than counted, so a wide glyph prices
   * its own columns.
   *
   * It is also what a narrow terminal folds to: when the strip does not fit its
   * `width`, an inactive tab with an icon drops its label and renders `icon
   * count`. Omit it and the tab never folds.
   */
  icon?: string;
  /**
   * How many things the tab holds, drawn as a soft chip beside the label — no
   * parentheses. `null` means "not known yet" and draws a chip holding `–`,
   * padded in front to the width of a two-digit count, so the bar does not
   * shift when the real numbers land. Omit it for a tab with no count. With
   * `NO_COLOR` the chip falls back to the parenthesised `(–)` form.
   */
  count?: number | null;
  /**
   * A marker drawn immediately before the label, in its own colour.
   *
   * Give every tab one of the SAME WIDTH, or none at all. A marker that appears
   * on one tab alone pushes every tab after it sideways — which is the whole
   * reason this is a field rather than something a caller prepends to `label`:
   * a bar that shifts when news arrives is a bar you have to re-find. A blank of
   * the right width is how you say "not this one".
   *
   * Its own `Text` because the label's colour answers "is this tab active" and a
   * marker usually answers something else; folded together, the marker would
   * have to borrow the answer to the wrong question.
   *
   * Animating one costs nothing: the cell is already reserved, so a caller
   * cycling the glyph or the colour per frame moves no layout at all.
   */
  marker?: string;
  markerColor?: string;
  /**
   * The true size of what `count` is a window onto, drawn inside the count's
   * own chip as `count/total` — one chip, never two.
   *
   * A field rather than something a caller folds into `label`, for the same
   * reason `marker` is one — and this one was learned the hard way. A caller
   * with no channel for "there are more than these" smuggled it into the label
   * as `Issues +129 (20)`, and `+` is an operator: it tells the reader to add,
   * with nothing on screen to add it to. The arithmetic even works, which is
   * what makes it vicious — a reader who obeys gets a real number for a question
   * nobody asked, with no signal they have misread anything.
   *
   * A fraction is part-of-whole, the most over-learned notation there is: page 3
   * of 12. Nobody computes with a slash. The distinction rides on a glyph rather
   * than a hue, so it survives dimming, greyscale and colourblindness — and the
   * magnitude survives with it, which is the half that matters most. `30/37`
   * and `20/149` say very different things about how far a tab can be trusted,
   * where a bare truncation flag says only "incomplete".
   *
   * With `NO_COLOR` the chip falls back to the parenthesised `(count/total)`
   * form.
   *
   * Omit it when the count IS the whole, so one number keeps meaning "complete"
   * and two always mean "you are looking at a sample".
   */
  total?: number;
  /**
   * Optional group name. A divider is drawn between tabs whose group value
   * changes. Tabs with no group, or the same group as their neighbour, render
   * without a divider.
   */
  group?: string;
  /**
   * How many things in this tab warn, drawn inside the count chip after the
   * count as the warning mark and the number, in the warning colour:
   * `QA (27 ⚠ 1)`. Omit it, or pass 0, for a tab with nothing to warn about.
   *
   * A second figure rather than a marker, because the two answer different
   * questions. A marker is news (something arrived), and it reserves its cell on
   * every tab so it can come and go without moving the bar. A warning is a
   * standing fact the host keeps true until somebody acts, so it is priced only
   * where it is drawn, and the tabs after it move once when it appears, not on
   * every frame.
   *
   * Inside the chip, since 2026-11-02: drawn after it, the bare figure read as
   * loose text and seemed to belong to the next tab. The mark sits between the
   * two numbers, so `27 ⚠ 1` never reads as the fraction `27/1`. The mark carries the meaning and the hue
   * repeats it, so it survives `NO_COLOR` and a reader who cannot tell amber
   * from the label. It stays when the tab folds, since it is the reason to open
   * that tab.
   */
  warning?: number;
};

type TabsProps<T extends string> = {
  active: T;
  items: TabItem<T>[];
  /**
   * The width the strip may spend. Defaults to the terminal's columns; when
   * that is unknown — piped output, a captured stdout — the strip never folds,
   * because a fold is a judgement about a visible edge.
   *
   * Folding is all-or-nothing and measured, never a breakpoint: when the full
   * strip (every marker gutter, icon, label, chip, gap and divider) does not
   * fit, each inactive tab WITH an icon drops its label and renders `icon` plus
   * its chip. The active tab always keeps its full form, tabs without an icon
   * never fold, and dividers stay where they were.
   *
   * A strip that still does not fit, folded or with nothing to fold, collapses
   * to its active tab between `‹ ›`, with `tab 1 of 7` at the right edge and
   * every other tab that warns named beside it. See `collapsedTrailOf`.
   */
  width?: number;
};

/** Columns between one tab and the next, on both rows. They must agree. */
const GAP = 2;

/** A count not yet known, folded without chips: the dash alone, without the pending width. */
const pendingDash = (theme: Theme) => (theme.icons === "ascii" ? "-" : "–");

/** Divider rendered between groups: a single pipe. The Box gap={GAP} adds 2 spaces on each side. */
const DIVIDER_WIDTH = 1;

/**
 * Whether counts draw as chips. Not without colour (`NO_COLOR`, `plain`), not
 * on sixteen colours (a tonal chip has no tint there), not in ASCII (the caps
 * are Nerd Font glyphs): each falls back to the parenthesised form, priced the
 * same two columns.
 */
const chipsFor = (theme: Theme): boolean =>
  theme.icons !== "ascii" && theme.tonalColors.muted.fill !== undefined;

/** The warning mark inside a chip: the Nerd Font glyph, or `!` in ASCII. */
const warningMark = (theme: Theme): string =>
  theme.icons === "ascii" ? theme.glyphs.warning : glyph("warning");

/**
 * The count chip's fill for `isActive` — the tonal pill's own fill, rest
 * beside an inactive label (a step above the ground, never dimmed into it),
 * strong beside the active one. Exported for its own test and nothing else,
 * for the same reason as `shouldFoldTabs`: the runner never sees a hue.
 */
export const tabCountChipFill = (
  isActive: boolean,
  theme: Theme = ambientTheme(),
): string | undefined =>
  pillStyle(isActive ? "accent" : "muted", "tonal", isActive, theme).fill;

/**
 * The count run's style for `isActive`: the number inked on its chip fill —
 * bold on the active tab, and never `dimColor` in either state (a number
 * filed with the ages reads as skippable). Exported for its own test and
 * nothing else, for the same reason as `shouldFoldTabs`: the runner never
 * sees a hue.
 */
export const tabCountStyle = (
  isActive: boolean,
  theme: Theme = ambientTheme(),
) => {
  const style = pillStyle(
    isActive ? "accent" : "muted",
    "tonal",
    isActive,
    theme,
  );
  return {
    bold: style.bold,
    color: style.ink,
    backgroundColor: style.fill,
  };
};

// The number (or fraction, or pending dash) drawn inside the count chip —
// without caps, parens or the separating space. A fraction stays ONE chip:
// `count/total` never splits into two. An unknown count is a dash padded in
// front to the width of a two-digit count, as `Page` pads its own count, so the
// bar does not shift when the real numbers land; without chips the padding is
// the parens' own, and the dash stands alone.
const countContentOf = <T extends string>(
  item: TabItem<T>,
  theme: Theme,
): string | undefined => {
  if (item.count === undefined) return undefined;
  if (item.count === null) return chipsFor(theme) ? " –" : pendingDash(theme);
  if (item.total === undefined) return String(item.count);
  return `${item.count}/${item.total}`;
};

// The tail drawn after the label, separating space included: a soft chip —
// left cap, content, right cap — exactly the way `Pill` draws one, the two caps
// standing in for the two parens so a tab prices exactly as before. Under
// NO_COLOR the caps would be drawing the outline of a fill that is not there,
// so the tail falls back to the parenthesised form it replaces, as plain runs.
const chipTailOf = (content: string): string =>
  ` ${glyph("plCapLeft")}${content}${glyph("plCapRight")}`;

// The full text of a tab, split for its runs: the label part (icon included)
// and the count tail. The icon lives in the label part, not in a second gutter
// beside the marker: it answers "which tab is this", the same question the
// label answers, so it takes the label's style and the active rule spans it.
// The separating space goes with the tail, so the label run never carries a
// trailing blank. A Nerd Font glyph is one cell but a caller could pass
// anything, so widths are measured at render time, never counted.
const fullPartsOf = <T extends string>(
  item: TabItem<T>,
  theme: Theme,
): [string, string] => {
  const head =
    item.icon === undefined ? item.label : `${item.icon} ${item.label}`;
  const content = chipContentOf(item, theme);
  if (content === undefined) return [head, ""];
  if (!chipsFor(theme)) return [head, ` (${content})`];
  return [head, chipTailOf(content)];
};

/**
 * Whether a strip priced at `fullWidth` folds itself into `availableWidth`.
 *
 * The strip is measured whole and the fold is all-or-nothing: when it does not
 * fit, every inactive icon tab folds at once — no progressive collapsing one
 * tab at a time, which would make the bar reflow under the reader's eye. An
 * unknown width never folds; exact fit is a fit.
 *
 * Exported for its own test and nothing else — `src/index.ts` does not
 * re-export it, which is this package's definition of internal. The frame a
 * test renders carries no escape codes (the runner is not a TTY), so a width
 * decision is only assertable here, as `Pill` does with its ink picker.
 */
export const shouldFoldTabs = (
  fullWidth: number,
  availableWidth: number | undefined,
): boolean => availableWidth !== undefined && fullWidth > availableWidth;

/**
 * Whether the strip gives up on showing every tab and collapses to the active
 * one. `stripWidth` is the strip in the narrowest form it has: folded when it
 * has icons to fold to, full when it has none. Measured like the fold, never a
 * breakpoint, and never on an unknown width. One tab alone has nothing to
 * collapse into.
 *
 * Exported for its own test and nothing else, as `shouldFoldTabs` is.
 */
export const shouldCollapseTabs = (
  stripWidth: number,
  availableWidth: number | undefined,
  tabCount: number,
): boolean =>
  tabCount > 1 && availableWidth !== undefined && stripWidth > availableWidth;

/** A tab named in the collapsed trail because it warns. */
export type CollapsedWarning = { label: string; warning: number };

/**
 * What the collapsed strip says at its right edge: where the reader is, then
 * what is waiting on the tabs they cannot see.
 *
 * `position` is `tab 3 of 7`, or `3 of 7` when the word does not fit, or
 * nothing when even that does not, or when a warning needs its room. Never `3/7`: a slash is what a count chip
 * uses for "a sample of", two cells to the left. `named` are the warning tabs
 * spelled out, in strip order, as many as fit; `unnamed` counts the ones that
 * did not. A warning is the reason to open a tab, so it outlives the tab's own
 * cell and the word `tab` gives way before it does; a marker is news about a
 * tab on screen, and does not travel.
 *
 * Exported for its own test and nothing else, as `shouldFoldTabs` is.
 */
export const collapsedTrailOf = (
  index: number,
  count: number,
  warnings: CollapsedWarning[],
  room: number,
  mark: string,
): { position: string; named: CollapsedWarning[]; unnamed: number } => {
  const places = [`tab ${index} of ${count}`, `${index} of ${count}`];
  const fits = (position: string, named: number): boolean =>
    stringWidth(
      collapsedTrailText(
        position,
        warnings.slice(0, named),
        warnings.length - named,
        mark,
      ),
    ) <= room;
  const trail = (position: string, named: number) => ({
    position,
    named: warnings.slice(0, named),
    unnamed: warnings.length - named,
  });
  for (let named = warnings.length; named >= 0; named--)
    for (const position of places)
      if (fits(position, named)) return trail(position, named);
  // With a warning to carry, the place gives way before the warning does:
  // `QA ⚠ 1` says more than `3 of 7`.
  if (warnings.length > 0)
    for (let named = warnings.length; named >= 0; named--)
      if (fits("", named)) return trail("", named);
  const position = places.find((text) => stringWidth(text) <= room) ?? "";
  return { position, named: [], unnamed: 0 };
};

/** The dot between the parts of the collapsed trail, spaces included. */
const TRAIL_DOT = " · ";

/** What is said for the warning tabs that found no room to be named. */
const unnamedTextOf = (unnamed: number, named: number, mark: string): string =>
  named > 0
    ? `+${unnamed} ${mark}`
    : `${mark} ${unnamed} ${unnamed === 1 ? "tab" : "tabs"}`;

// The trail as one string, for measuring: byte for byte what the runs draw.
const collapsedTrailText = (
  position: string,
  named: CollapsedWarning[],
  unnamed: number,
  mark: string,
): string =>
  [
    ...(position ? [position] : []),
    ...named.map((tab) => `${tab.label} ${mark} ${tab.warning}`),
    ...(unnamed > 0 ? [unnamedTextOf(unnamed, named.length, mark)] : []),
  ].join(TRAIL_DOT);

/**
 * The label run's style for `isActive`: bold in the accent when on, dim when
 * off. One function because the icon shares the label's `Text` — same run,
 * same treatment, nothing to drift. Exported for its own test and nothing
 * else, for the same reason as `shouldFoldTabs`: the runner never sees a hue.
 */
export const tabLabelStyle = (
  isActive: boolean,
  theme: Theme = ambientTheme(),
) => ({
  bold: isActive,
  color: isActive ? theme.colors.accent : undefined,
  dimColor: !isActive,
});

// The full text of a tab, for measuring the strip: the two parts joined, byte
// for byte what the runs draw. The caps are real glyphs of width one, so the
// measured width is the drawn width — two caps for two parens.
const fullTextOf = <T extends string>(item: TabItem<T>, theme: Theme): string =>
  fullPartsOf(item, theme).join("");

// The warning's part of the chip, separating space included, or nothing at
// all: the mark, a space, the number. The same text in both the full and the
// folded form, because folding drops the label and the warning is not label.
const warningTextOf = <T extends string>(
  item: TabItem<T>,
  theme: Theme,
): string => (item.warning ? ` ${warningMark(theme)} ${item.warning}` : "");

// What the chip holds: the count, then the warning in the same chip. It sat
// after the chip until 2026-11-02, where the bare figure read as loose text in
// a strip made of chips and seemed to belong to the next tab. The mark between
// the two numbers keeps `13 ⚠ 2` from reading as the fraction `13/2`. A tab
// with a warning and no count holds the warning alone.
const chipContentOf = <T extends string>(
  item: TabItem<T>,
  theme: Theme,
): string | undefined => {
  const count = countContentOf(item, theme);
  const warning = warningTextOf(item, theme);
  if (!warning) return count;
  return count === undefined ? warning.trimStart() : count + warning;
};

// An inactive icon tab with nowhere to sit, split the same way: the label
// goes, the icon and the chip stay — one space between icon and chip, the same
// tail as the full form. A tab with no count at all is its icon alone. Only
// ever read for a tab with an icon: those are the only ones that fold.
// Without chips the tail is the plain form it replaces, parens included only
// where the full form has them.
const foldedPartsOf = <T extends string>(
  item: TabItem<T>,
  theme: Theme,
): [string, string] => {
  const icon = item.icon ?? "";
  const content = chipContentOf(item, theme);
  if (content === undefined) return [icon, ""];
  if (!chipsFor(theme))
    return [
      icon,
      item.count === null
        ? ` ${pendingDash(theme)}${warningTextOf(item, theme)}`
        : ` ${content}`,
    ];
  return [icon, chipTailOf(content)];
};

// The folded text, for measuring: the two parts joined.
const foldedTextOf = <T extends string>(
  item: TabItem<T>,
  theme: Theme,
): string => foldedPartsOf(item, theme).join("");

// The count chip with the warning inside it: the tab's own tonal fill and caps,
// exactly as `Pill` draws them, but two inks on the one fill, which `Pill`'s
// single string child cannot carry. The count keeps the chip's ink; the mark
// (bold) and its number take the warning colour, so the mark still says it
// where the hue cannot.
const WarnedChip = ({
  count,
  warning,
  isActive,
}: {
  count: string | undefined;
  warning: number;
  isActive: boolean;
}) => {
  const theme = useTheme();
  const colors = theme.colors;
  const style = pillStyle(
    isActive ? "accent" : "muted",
    "tonal",
    isActive,
    theme,
  );
  return (
    <Text>
      <Text color={style.fill}>{glyph("plCapLeft")}</Text>
      {count === undefined ? null : (
        <Text backgroundColor={style.fill} color={style.ink} bold={style.bold}>
          {`${count} `}
        </Text>
      )}
      <Text backgroundColor={style.fill} color={colors.warning} bold>
        {glyph("warning")}
      </Text>
      <Text
        backgroundColor={style.fill}
        color={colors.warning}
        bold={style.bold}
      >
        {` ${warning}`}
      </Text>
      <Text color={style.fill}>{glyph("plCapRight")}</Text>
    </Text>
  );
};

// The active tab is marked by an underline (border-bottom) under it, in the
// accent colour; inactive tabs get none. The underline's presence — not its
// hue — is what distinguishes the active tab, so it reads correctly in
// greyscale and for colourblind users. Two rows (labels, then underlines) keep
// the `─` runs aligned under each label since both share the same cell widths
// and gap.
export const Tabs = <T extends string>({
  active,
  items,
  width,
}: TabsProps<T>) => {
  const theme = useTheme();
  const colors = theme.colors;
  const chips = chipsFor(theme);
  const { stdout } = useStdout();
  // Ink 8 types stdout as a plain stream; only a TTY carries `columns`, and
  // anything else must leave the width unknown rather than guess one.
  const availableWidth =
    width ?? (stdout as { columns?: number } | undefined)?.columns;

  const cells = items.map((item) => {
    const [fullLabel, fullTail] = fullPartsOf(item, theme);
    const [foldedLabel, foldedTail] = foldedPartsOf(item, theme);
    return {
      key: item.value,
      marker: item.marker ?? "",
      markerColor: item.markerColor,
      fullText: fullTextOf(item, theme),
      foldedText: foldedTextOf(item, theme),
      fullLabel,
      fullTail,
      foldedLabel,
      foldedTail,
      countContent: countContentOf(item, theme),
      warning: item.warning || undefined,
      hasIcon: item.icon !== undefined,
      isActive: item.value === active,
      group: item.group,
    };
  });

  // Build a flat render list: tabs and dividers between groups.
  // A divider is inserted BEFORE a tab whose group differs from the previous tab.
  type RenderItem =
    | { type: "tab"; cell: (typeof cells)[number] }
    | { type: "divider" };

  const renderItems: RenderItem[] = [];
  for (let i = 0; i < cells.length; i++) {
    const prevGroup = i > 0 ? cells[i - 1].group : undefined;
    const currGroup = cells[i].group;
    if (i > 0 && currGroup !== prevGroup) {
      renderItems.push({ type: "divider" });
    }
    renderItems.push({ type: "tab", cell: cells[i] });
  }

  // Price the whole strip as drawn whole — marker gutters, icons, labels,
  // counts, gaps and dividers — and fold every inactive icon tab at once when
  // it does not fit its width. No fixed breakpoint: the strip folds exactly
  // when its own measured width says it must.
  const cellWidth = (marker: string, text: string) =>
    stringWidth(marker) + stringWidth(text);
  const fullWidth =
    renderItems.reduce(
      (sum, item) =>
        sum +
        (item.type === "divider"
          ? DIVIDER_WIDTH
          : cellWidth(item.cell.marker, item.cell.fullText)),
      0,
    ) +
    GAP * Math.max(0, renderItems.length - 1);

  const folded = shouldFoldTabs(fullWidth, availableWidth);
  const foldedWidth =
    renderItems.reduce(
      (sum, item) =>
        sum +
        (item.type === "divider"
          ? DIVIDER_WIDTH
          : cellWidth(
              item.cell.marker,
              !item.cell.isActive && item.cell.hasIcon
                ? item.cell.foldedText
                : item.cell.fullText,
            )),
      0,
    ) +
    GAP * Math.max(0, renderItems.length - 1);
  const activeCell = cells.find((cell) => cell.isActive);
  const collapsed =
    activeCell !== undefined &&
    shouldCollapseTabs(foldedWidth, availableWidth, cells.length);
  const textOf = (cell: (typeof cells)[number]) =>
    folded && !cell.isActive && cell.hasIcon ? cell.foldedText : cell.fullText;

  // The rule goes under the LABEL — icon, space and label together — and the
  // marker sits in a gutter outside it, and the count chip outside that.
  //
  // It used to span both label and marker, on the reasoning that a short
  // underline reads as a rendering fault. Seen on a real bar that is exactly
  // backwards: the rule reaches two columns past the word on the left and stops
  // flush on the right, which reads as lopsided rather than as generous. And the
  // two answer different questions — the rule says which tab you are ON, the
  // marker says which tab has news — so a rule that swallows the marker is
  // claiming the marker as part of its own answer.
  //
  // The icon is not a gutter: it sits inside the label's run, so the rule spans
  // icon, space and label together. The chip is not the label either: it says
  // how much the tab holds, a second answer, so the rule ends under the label
  // and never reaches under the chip.
  //
  // The gutter AND the chip are still measured: `x` advances past the whole
  // cell — gutter, label, chip, gap — so the rule's start lands in the active
  // tab's own column even when earlier tabs carry chips of their own.
  const gutterOf = (cell: (typeof cells)[number]) => stringWidth(cell.marker);
  const labelOf = (cell: (typeof cells)[number]) =>
    stringWidth(
      folded && !cell.isActive && cell.hasIcon
        ? cell.foldedLabel
        : cell.fullLabel,
    );

  // Where the rule sits: the column the active label starts in, and how wide that
  // label is. Accumulated left to right, charging the same GAP the label row's own
  // `gap` puts between cells — the two rows have to agree to the column or the
  // rule drifts off its word. Dividers are also items in the Box gap, so they
  // consume their width plus GAP like any other item.
  let x = 0;
  let rule = { start: 0, width: 0 };
  for (const item of renderItems) {
    if (item.type === "tab") {
      if (item.cell.isActive)
        rule = { start: x + gutterOf(item.cell), width: labelOf(item.cell) };
      x += gutterOf(item.cell) + stringWidth(textOf(item.cell)) + GAP;
    } else {
      x += DIVIDER_WIDTH + GAP;
    }
  }

  if (collapsed && availableWidth !== undefined) {
    const ascii = theme.icons === "ascii";
    const [previous, next] = ascii ? ["<", ">"] : ["‹", "›"];
    const mark = warningMark(theme);
    // `‹ `, the tab as it draws in the full strip, ` ›`.
    const tabWidth =
      stringWidth(activeCell.marker) + stringWidth(activeCell.fullText);
    const leftWidth = 2 + tabWidth + 2;
    const trail = collapsedTrailOf(
      cells.indexOf(activeCell) + 1,
      cells.length,
      items
        .filter((item) => item.value !== active && item.warning)
        .map((item) => ({ label: item.label, warning: item.warning ?? 0 })),
      availableWidth - leftWidth - GAP,
      mark,
    );
    // The place, each named tab, then the count of the unnamed: the same parts,
    // in the same order, as `collapsedTrailText` measured.
    const trailParts = [
      ...(trail.position ? [<Text dimColor>{trail.position}</Text>] : []),
      ...trail.named.map((tab) => (
        <Text>
          <Text dimColor>{tab.label + " "}</Text>
          <Text color={colors.warning} bold>
            {mark}
          </Text>
          <Text color={colors.warning}>{` ${tab.warning}`}</Text>
        </Text>
      )),
      ...(trail.unnamed > 0
        ? [
            <Text color={colors.warning}>
              {unnamedTextOf(trail.unnamed, trail.named.length, mark)}
            </Text>,
          ]
        : []),
    ];
    return (
      <Box flexDirection="column" aria-role="tablist" width={availableWidth}>
        <Box justifyContent="space-between">
          <Box flexShrink={trailParts.length > 0 ? 0 : 1}>
            <Box flexShrink={0}>
              <Text dimColor aria-hidden>
                {previous + " "}
              </Text>
            </Box>
            <Box aria-role="tab" aria-state={{ selected: true }}>
              {activeCell.marker ? (
                <Box flexShrink={0}>
                  <Text color={activeCell.markerColor}>
                    {activeCell.marker}
                  </Text>
                </Box>
              ) : null}
              <Text {...tabLabelStyle(true, theme)} wrap="truncate-end">
                {activeCell.fullLabel}
              </Text>
              {activeCell.fullTail ? (
                <Box flexShrink={0}>
                  {!chips ? (
                    <Text
                      bold={tabCountStyle(true, theme).bold}
                      color={tabCountStyle(true, theme).color}
                    >
                      {activeCell.fullTail}
                    </Text>
                  ) : (
                    <Text>
                      {" "}
                      {activeCell.warning ? (
                        <WarnedChip
                          count={activeCell.countContent}
                          warning={activeCell.warning}
                          isActive
                        />
                      ) : (
                        <Pill tone="tonal" variant="accent" strong>
                          {activeCell.countContent ?? ""}
                        </Pill>
                      )}
                    </Text>
                  )}
                </Box>
              ) : null}
            </Box>
            <Box flexShrink={0}>
              <Text dimColor aria-hidden>
                {" " + next}
              </Text>
            </Box>
          </Box>
          {trailParts.length > 0 ? (
            <Box flexShrink={0}>
              {trailParts.map((part, at) => (
                <Text key={at}>
                  {at > 0 ? <Text dimColor>{TRAIL_DOT}</Text> : null}
                  {part}
                </Text>
              ))}
            </Box>
          ) : null}
        </Box>
        <Box>
          <Text color={colors.accent} aria-hidden>
            {" ".repeat(2 + stringWidth(activeCell.marker)) +
              theme.glyphs.rule.repeat(
                Math.max(
                  0,
                  Math.min(
                    stringWidth(activeCell.fullLabel),
                    availableWidth -
                      leftWidth +
                      stringWidth(activeCell.fullLabel),
                  ),
                ),
              )}
          </Text>
        </Box>
      </Box>
    );
  }

  return (
    <Box flexDirection="column" aria-role="tablist">
      <Box gap={GAP}>
        {renderItems.map((item, idx) => {
          if (item.type === "divider") {
            return (
              <Box key={`divider-${idx}`}>
                <Text color={colors.muted} dimColor aria-hidden>
                  {theme.glyphs.divider}
                </Text>
              </Box>
            );
          }
          const cell = item.cell;
          const isFolded = folded && !cell.isActive && cell.hasIcon;
          const labelText = isFolded ? cell.foldedLabel : cell.fullLabel;
          const tailText = isFolded ? cell.foldedTail : cell.fullTail;
          return (
            <Box
              key={cell.key}
              aria-role="tab"
              aria-state={{ selected: cell.isActive }}
            >
              {cell.marker ? (
                <Text color={cell.markerColor}>{cell.marker}</Text>
              ) : null}
              <Text {...tabLabelStyle(cell.isActive, theme)}>{labelText}</Text>
              {tailText ? (
                !chips ? (
                  // Parentheses, not a chip: the ink without the fill.
                  <Text
                    bold={tabCountStyle(cell.isActive, theme).bold}
                    color={tabCountStyle(cell.isActive, theme).color}
                  >
                    {tailText}
                  </Text>
                ) : (
                  // The separating space lives inside this run, not beside
                  // it: a bare string child of the row's `Box` blanks the
                  // whole strip, while a string inside a `Text` is just text.
                  <Text>
                    {" "}
                    {cell.warning ? (
                      <WarnedChip
                        count={cell.countContent}
                        warning={cell.warning}
                        isActive={cell.isActive}
                      />
                    ) : (
                      <Pill
                        tone="tonal"
                        variant={cell.isActive ? "accent" : "muted"}
                        strong={cell.isActive}
                      >
                        {cell.countContent ?? ""}
                      </Pill>
                    )}
                  </Text>
                )
              ) : null}
            </Box>
          );
        })}
      </Box>
      {/* One positioned string rather than a run per cell, so the leading blanks
          carry the markers' gutters and every run lands under its own label. It
          is also what a travelling rule would need — that work is unfinished and
          parked on feat/tabs-underline-animation. */}
      <Box>
        <Text color={colors.accent} aria-hidden>
          {" ".repeat(rule.start) + theme.glyphs.rule.repeat(rule.width)}
        </Text>
      </Box>
    </Box>
  );
};

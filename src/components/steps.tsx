import React from "react"
import { Box, Text, useAnimation, useStdout } from "ink"
import { useTheme } from "../theme/theme-provider.js"
import type { Theme } from "../theme/theme.js"
import { themedMotion } from "./motion.js"
import { SPINNERS, spinnerFrame } from "./spinner.js"

export type StepState =
  | "pending"
  | "running"
  | "success"
  | "error"
  | "warning"
  | "skipped"

export type Step = {
  label: string
  state: StepState
  /** A short trailing note: a duration, a reason, a count. Drawn dim. */
  detail?: string
}

type StepsProps = {
  steps: Step[]
  /**
   * Let the running mark spin. Defaults to true; it holds a still frame
   * wherever the theme's policy says no motion, whatever is passed.
   */
  animate?: boolean
}

/**
 * Each state's mark and colour. Six shapes for six states, so the list reads
 * without colour: `✓` done, `✗` failed, `⚠` done with a caveat, `◌` not yet,
 * `-` no result (skipped or cancelled — waiting will not help), and a spinner
 * for the one in flight. Exported for its test.
 */
export const stepMark = (
  theme: Theme,
  state: Exclude<StepState, "running">,
): { icon: string; color: string | undefined } => {
  switch (state) {
    case "success":
    case "error":
    case "warning":
      return { icon: theme.glyphs[state], color: theme.colors[state] }
    case "pending":
      return { icon: theme.glyphs.pending, color: theme.colors.pending }
    case "skipped":
      return { icon: theme.glyphs.skipped, color: theme.colors.muted }
  }
}

/**
 * A sequence of steps and where each one stands: an install, a deploy, a PR's
 * checks. Presentational — the host owns the states and re-renders as they
 * move. The running step is the one thing on the list happening now, so its
 * label is bold as well as spinning; what has not started and what was
 * skipped are dim, since the reader may skip them.
 */
export const Steps = ({ steps, animate = true }: StepsProps) => {
  const theme = useTheme()
  const { stdout } = useStdout()
  const running = steps.some((step) => step.state === "running")
  const moving = running && themedMotion(theme, animate, stdout)
  const style = theme.icons === "ascii" ? "line" : "dots"
  const { frame } = useAnimation({
    interval: SPINNERS[style].interval,
    isActive: moving,
  })

  return (
    <Box flexDirection="column">
      {steps.map((step, index) => {
        const mark =
          step.state === "running"
            ? {
                icon: spinnerFrame(style, moving ? frame : undefined),
                color: theme.colors.accent,
              }
            : stepMark(theme, step.state)
        const quiet = step.state === "pending" || step.state === "skipped"
        return (
          <Box key={`${index}-${step.label}`} gap={1}>
            <Box flexShrink={0}>
              {/* A screen reader says the state, not the mark. */}
              <Text color={mark.color} aria-label={`${step.state}:`}>
                {mark.icon}
              </Text>
            </Box>
            <Text
              bold={step.state === "running"}
              dimColor={quiet}
              wrap="truncate-end"
            >
              {step.label}
            </Text>
            {step.detail ? (
              <Text color={theme.colors.muted} wrap="truncate-end">
                {step.detail}
              </Text>
            ) : null}
          </Box>
        )
      })}
    </Box>
  )
}

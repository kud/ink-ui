// `@kud/ink-ui/timeline` — its own entry point, because the root entry loads
// Ink and React up front and a piped command must not pay for either.
export {
  createTimeline,
  TimelineInterruptedError,
} from "./timeline/create-timeline.js"
export type {
  Timeline,
  TimelineConfirmOptions,
  TimelineEndState,
  TimelineOptions,
  TimelineSecretOptions,
  TimelineSkipOptions,
  TimelineStepOptions,
} from "./timeline/create-timeline.js"
export { createTheme } from "./theme/theme.js"
export type { Theme } from "./theme/theme.js"

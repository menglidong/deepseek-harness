/**
 * Pure types of the session-stats domain: the ONE home of the `sessionStats`
 * projection-key declaration, free of this package's host-side value imports
 * (cordis context, zod, the llm chunk predicate). Two namespace projections
 * serve it — `./types` for host consumers, `./client` for client aggregates —
 * with zero content duplication.
 *
 * @module @deepseek-ai/dsh-session-stats/types
 */

import type { SessionProjectionSummaryExcluded } from '@deepseek-ai/dsh-session-projection/types'

// Marks this file a module so the declaration below AUGMENTS the projection
// table instead of declaring an ambient module.
export {}

/**
 * Whole-log conversation figures, independent of how much history a client
 * has paged in. Counts and wall times all fold from the complete durable log;
 * every field is 0 until its first contributing event lands.
 */
export interface SessionStatsProjection {
  /** Distinct turns carrying at least one closed step (`step/end`); rejected or empty turns are uncounted. */
  turns: number
  /** Closed steps (`step/end` events) — completed, failed, and cancelled steps alike. */
  steps: number
  /** Summed model wall time (`step/start` → `assistant/message`) over steps that assembled a message. */
  llmMs: number
  /** Summed tool wall time over `tool/call` → `tool/result` pairs matched by callId. */
  toolMs: number
  /**
   * Summed latency from `step/start` to the first non-empty visible output
   * delta over `ttftSteps`. Hidden reasoning tokens may precede that delta,
   * so this is not necessarily the model's first generated token.
   */
  ttftMs: number
  /** Steps carrying a recorded first visible output delta. */
  ttftSteps: number
  /**
   * Summed model wall time (`step/start` → `assistant/message`) over steps
   * reporting valid provider output tokens.
   */
  outputMs: number
  /**
   * Summed provider output tokens over `outputMs` steps; includes hidden
   * reasoning tokens when the provider bills them as output.
   */
  outputTokens: number
}

declare module '@deepseek-ai/dsh-session-projection/types' {
  interface SessionProjectionMap {
    /**
     * Whole-log turn/step counts and wall times; see
     * {@link SessionStatsProjection}. Excluded from Session summary payloads:
     * no list row renders these figures.
     */
    sessionStats: SessionProjectionSummaryExcluded<SessionStatsProjection>
  }
}

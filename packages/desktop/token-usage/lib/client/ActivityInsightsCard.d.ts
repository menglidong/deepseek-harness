/**
 * Activity habits card body (browser half): renders the 3-tile summary strip
 * (global streak, peak hours, off-peak share with weekday-share fallback), the
 * 24-hour distribution micro bar chart with optional peak-hour backdrop bands
 * and hover/focus tooltip, and two compact habit rows (weekday vs weekend
 * split, top model + subagent delegation).
 *
 * @module token-usage/client/ActivityInsightsCard
 */
import type { ReactNode } from 'react';
import type { TranslateNS } from '@deepseek-ai/dsh-client-ui-slots';
import type { ActivityInsights } from '../wire.ts';
/** Props accepted by {@link ActivityInsightsCard}. */
export interface ActivityInsightsCardProps {
    activity: ActivityInsights;
    t: TranslateNS<'token-usage'>;
}
/**
 * Render the Activity Insights card contents inside the dashboard panel shell.
 * @param props - aggregated activity habits and locale translator.
 */
export declare function ActivityInsightsCard({ activity, t }: ActivityInsightsCardProps): ReactNode;
//# sourceMappingURL=ActivityInsightsCard.d.ts.map
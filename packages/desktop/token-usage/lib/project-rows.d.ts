/**
 * Project aggregation over root-session rows, shared by the host's full
 * project dimension and the browser's older-host compatibility fallback.
 * The host folds before truncating the session list. A worktree checkout
 * (the dsh-worktree plugin's `<repo>/.dsh/gitworktree/<branch>` layout)
 * belongs to its repository before the directory tail is taken.
 *
 * @module token-usage/project-rows
 */
import type { ProjectUsageRow, SessionUsageRow } from './wire.ts';
/** The last path segment of a directory, on either separator. */
export declare function dirTailOf(cwd: string): string;
/**
 * Map a session cwd onto the repository it belongs to for project
 * aggregation: a `<repo>/.dsh/gitworktree/<branch>` checkout (the
 * dsh-worktree plugin's project layout, deeper subdirectories included)
 * folds onto its repository root, so worktree sessions join the
 * repository's own project row instead of surfacing as a project of
 * their own. Any other path returns unchanged. Pure string work — the
 * host fold and the browser's older-host fallback must share one rule,
 * and neither can probe the disk.
 */
export declare function belongedCwdOf(cwd: string): string;
/**
 * Fold session rows into one row per directory tail, token-descending (the
 * dashboard's relative bars take the first row as their 100%). The tail is
 * the bucket key — two different full paths ending in the same segment read
 * as one project here, matching the demo's semantics — and a worktree
 * checkout (`<repo>/.dsh/gitworktree/<branch>`, see {@link belongedCwdOf})
 * folds onto its repository before the tail is taken, so its sessions join
 * the repository's project. Within a bucket the first-seen (belonged) cwd
 * rides along as the representative full path. The input order is preserved
 * inside a bucket (the served rows arrive cost-sorted).
 * @param rows - subtree-folded root sessions; the host supplies the full
 * set, not the truncated session list.
 */
export declare function projectRowsOf(rows: readonly SessionUsageRow[]): ProjectUsageRow[];
//# sourceMappingURL=project-rows.d.ts.map
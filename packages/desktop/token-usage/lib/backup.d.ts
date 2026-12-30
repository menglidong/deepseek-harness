/**
 * Automatic rolling backups before rewriting existing usage day files.
 *
 * Every batch maintenance pass that removes, refiles, or mutates rows in
 * existing `usage-YYYY-MM-DD.jsonl` files copies the touched source files into
 * `<dataDir>/.backups/<timestamp>-<reason>/` before touching the originals.
 * Zero-change runs create no directory, a failed copy aborts the rewrite, and
 * older snapshots beyond the newest five are pruned automatically.
 *
 * @module token-usage/backup
 */
import { type LoggerLike } from './log.ts';
/** Subdirectory under `<dataDir>` holding pre-rewrite snapshots. */
export declare const BACKUPS_DIR = ".backups";
/** Maximum number of rolling backup snapshots retained per data directory. */
export declare const MAX_BACKUP_COUNT = 5;
/** Maintenance operations that back up touched day files before rewriting. */
export type BackupReason = 'reconcile' | 'refile' | 'backfill-timing' | 'complete-fields';
/** Exact snapshot directory name grammar (`YYYYMMDD-HHmmss-SSS-NN-<reason>`). */
export declare const BACKUP_SNAPSHOT_DIR: RegExp;
/** Whether a directory entry name matches a plugin-created backup snapshot. */
export declare function isBackupSnapshotName(name: string): boolean;
/**
 * Back up every existing day file in `fileNames` before an in-place rewrite.
 * @param dir - data directory containing the day files.
 * @param fileNames - day-file names that the caller is about to modify.
 * @param reason - maintenance pass label stored in the snapshot directory name.
 * @param logger - diagnostic sink for non-fatal pruning warnings.
 * @returns the created snapshot directory path, or `null` when no listed file exists.
 */
export declare function backupDayFiles(dir: string, fileNames: readonly string[], reason: BackupReason, logger?: LoggerLike): Promise<string | null>;
//# sourceMappingURL=backup.d.ts.map
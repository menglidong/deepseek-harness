/**
 * Targeted, idempotent startup repair for legacy DSH session logs affected by
 * the historical bug where `token-usage/image-compressed` was appended via
 * `session.append(..., { ignorable: true })` and the host silently stripped the
 * `ignorable` envelope marker.
 *
 * Uses the plugin's own `image-compressions.jsonl` ledger to locate candidate
 * session ids (zero full-disk scan when empty), mutates ONLY offending JSONL
 * lines to add `"ignorable": true`, leaves every other line byte-for-byte
 * unchanged, backs up each modified file once to `.pre-ignorable-repair.bak`,
 * and swaps atomically via same-directory temp file + `rename`.
 *
 * @module token-usage/context-health/session-log-repair
 */
import * as zlib from 'node:zlib';
import { type LoggerLike } from '../log.ts';
import type { ImageCompressionLog } from './image-compression-log.ts';
/** Backup suffix written once before repairing a damaged session log file. */
export declare const IGNORABLE_REPAIR_BACKUP_SUFFIX = ".pre-ignorable-repair.bak";
type ZstdDecompress = (input: zlib.InputType) => Promise<Buffer>;
/**
 * Split a concatenated RFC 8878 Zstandard byte stream into individual frame
 * slices (skipping skippable frames). Node 22's single-shot `zlib.zstdDecompress`
 * stops after the first frame, so DSH's append-framed `.jsonl.zstd` logs MUST
 * be split and decompressed frame by frame to stay compatible across Node 22–26.
 */
export declare function splitZstdFrames(buf: Buffer): readonly Buffer[] | undefined;
/** Decompress a single- or multi-frame Zstandard buffer across all Node 22+ runtimes. */
export declare function decompressZstdMultiFrame(buf: Buffer, rawDecompress: ZstdDecompress): Promise<Buffer>;
export interface RepairLegacySessionLogsResult {
    readonly scanned: number;
    readonly repaired: number;
    readonly repairedEvents: number;
}
export interface RepairLegacySessionLogsOptions {
    /** Plugin ledger listing sessions that previously recorded image compression. */
    readonly compressionLog: Pick<ImageCompressionLog, 'readAll'>;
    /** Optional DSH home directory override (defaults to `process.env.DSH_HOME || ~/.dsh`). */
    readonly dshHome?: string;
    /** Optional direct `sessions` directory override (defaults to `<dshHome>/sessions`). */
    readonly sessionsDir?: string;
    /** Optional diagnostic logger. */
    readonly logger?: Pick<LoggerLike, 'info' | 'warn'>;
}
/**
 * Scan ONLY the sessions recorded in `image-compressions.jsonl` and restore
 * `"ignorable": true` on any historical `token-usage/image-compressed` lines
 * missing that marker. Safe to run repeatedly (idempotent) and non-throwing.
 */
export declare function repairLegacyImageCompressedSessionLogs(options: RepairLegacySessionLogsOptions): Promise<RepairLegacySessionLogsResult>;
export {};
//# sourceMappingURL=session-log-repair.d.ts.map
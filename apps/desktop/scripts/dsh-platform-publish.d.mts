import type { ParallelPutOptions } from './parallel-upload-qiniu.mjs'

/** Publish win-x64 unsigned build artifacts to the DSH operations platform (`runner-push`). */

export interface PublishedArtifact {
  kind: string
  filename: string
  objectKey: string
  size: number
  sha256: string
}

export interface QiniuUploadOptions {
  accessKey: string
  secretKey: string
  bucket?: string
  zone?: string
  concurrency?: number
  expiresSeconds?: number
  upDomain?: string
  thresholdBytes?: number
  uploader?: (options: ParallelPutOptions) => Promise<void>
}

export interface PublishArtifactsOptions {
  artifactDir: string
  apiBase: string
  jobId: string
  token: string
  fetchImpl?: typeof fetch
  log?: (line: string) => void
  qiniuUpload?: QiniuUploadOptions
}

/** Classify an artifact filename into the platform `kind` whitelist. */
export function classifyKind(filename: string): string

/** Content-Type per artifact filename (matches the platform upload-ticket defaults). */
export function contentTypeForFilename(filename: string): string

/** Publish every top-level file in `artifactDir` to the DSH platform. */
export function publishArtifacts(options: PublishArtifactsOptions): Promise<PublishedArtifact[]>

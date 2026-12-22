/** Parallel multipart (mkblk/mkfile) upload to Qiniu Kodo. */

export interface QiniuUploadTokenOptions {
  accessKey: string
  secretKey: string
  bucket: string
  key: string
  expiresSeconds?: number
}

export interface ParallelPutOptions {
  file: string
  key: string
  bucket: string
  zone: string
  mimeType: string
  accessKey: string
  secretKey: string
  concurrency?: number
  expiresSeconds?: number
  upDomain?: string
  onProgress?: (done: number, total: number) => void
}

/** Build a Qiniu UpToken scoped to one object key. */
export function qiniuUploadToken(options: QiniuUploadTokenOptions): string

/** Upload a file via concurrent mkblk requests followed by mkfile assembly. */
export function parallelPut(options: ParallelPutOptions): Promise<void>

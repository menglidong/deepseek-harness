/** Typed surface of publish-customer-delivery.mjs used by tests and build scripts. */
export interface PublishedDeliveryFile {
  readonly filename: string
  readonly size: number
  readonly sha256: string
  readonly key: string
  readonly url: string
}

export interface PublishCustomerDeliveryResult {
  readonly customerCode: string
  readonly buildVersion: string
  readonly host: string
  readonly prefix: string
  readonly uploaded: PublishedDeliveryFile[]
}

export interface PublishCustomerDeliveryOptions {
  readonly artifactDir: string
  readonly qiniuModuleDir: string
  readonly customerCode: string
  readonly buildVersion: string
  readonly env?: NodeJS.ProcessEnv
}

export function deliveryKeyPrefix(customerCode: string, buildVersion: string, prefix?: string): string

export function buildDeliveryKey(customerCode: string, buildVersion: string, filename: string, prefix?: string): string

export function contentTypeFor(filename: string): string

export function listDeliveryFiles(artifactDir: string): Promise<string[]>

export function publishCustomerDelivery(options: PublishCustomerDeliveryOptions): Promise<PublishCustomerDeliveryResult>

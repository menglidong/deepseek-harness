/** Public contact options shared by Host and Client. */
import z from '@deepseek-ai/schemastery'

/** Questionnaire destination shared by Host and Client. */
export interface ContactConfig {
  /** Whether the account menu exposes the feedback entry. */
  contactEnabled: boolean
  /** HTTPS questionnaire or homepage URL; override for a test form. */
  contactFormUrl: string
  /** Questionnaire source option; empty until Harness is supported by the form. */
  contactSource: string
}
/** Validate public questionnaire options. */
export const ContactConfigFields = {
  contactEnabled: z.boolean().default(true),
  contactFormUrl: z.string().pattern(/^https:\/\/[^/\s]+\//).default('https://dsh.mldong.com/'),
  contactSource: z.string().default(''),
}
/** Validate public questionnaire options. */
export const ContactConfig: z<Partial<ContactConfig>, ContactConfig> = z.object(ContactConfigFields)
/** Bootstrap key containing no account credentials. */
export const CONTACT_CONFIG_GLOBAL = '__DSH_CONTACT_CONFIG__'

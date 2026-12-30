/**
 * The Token Usage main panel (browser half): the full-width page the
 * sidebar "More" menu row opens, registered into the `main` keyed slot
 * under key `token-usage` (declared by ui-layout). It wraps the
 * settings-section component unchanged — same stats route, same filters —
 * and adapts only the session-jump epilogue: the settings panel's `close`
 * becomes the page's return-to-conversation (selectPanel(null)), so a
 * Ctrl+click session jump lands on the target session.
 *
 * The registration waits on the shell's `main` declaration through
 * ctx.slots.inject; a shell that never declares it never runs the
 * callback, and the plugin's other surfaces are unaffected.
 *
 * @module token-usage/client/UsagePanelPage
 */
import type { ReactNode } from 'react';
import type { PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots';
import type { CardFormTarget, ContextHealthFeatureSource, SectionValue } from './card-form.ts';
import type { PluginUpdater } from './update-client.ts';
export type UsagePanelPageProps = PropsRuntime<'main'> & PropsLocale<'token-usage'> & {
    sessionListed?: (id: string) => boolean;
    openSession?: (id: string) => {
        ok: boolean;
        reason?: string;
    } | boolean;
    /** Open the plugin's settings card so the user can start a historical scan. */
    openPluginSettings?: () => void;
    /** Shared config target backing immediate provider-cost toggles. */
    configTarget?: CardFormTarget<SectionValue>;
    /** Return the main column to the conversation (the page's "close"). */
    returnToConversation?: () => void;
    /** Explicit Beta Context Checkup override (defaults to false when neither prop nor feature source enables it). */
    contextHealthEnabled?: boolean;
    /** Live-subscribed Beta Context Checkup feature source injected by the client plugin entry. */
    contextHealthFeature?: ContextHealthFeatureSource;
    /** Host plugin manager updater bridge for the header self-update badge. */
    pluginUpdater?: PluginUpdater;
};
/**
 * Render the Token Usage page for the main column: the official
 * first-level-page shell (full-height scroll pane, centered 960px column)
 * wrapping the section in its `page` variant — the settings panel keeps its
 * own layout untouched.
 * @param props - the locale seat, the injected session-jump seats, and the
 * framework's (empty) main-panel owner share.
 * @returns the shelled section content.
 */
export declare function UsagePanelPage({ t, sessionListed, openSession, openPluginSettings, configTarget, returnToConversation, contextHealthEnabled, contextHealthFeature, pluginUpdater, }: UsagePanelPageProps): ReactNode;
//# sourceMappingURL=UsagePanelPage.d.ts.map
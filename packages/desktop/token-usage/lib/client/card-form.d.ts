/**
 * Staged form over the `token-usage` settings namespace's fields: the data
 * directory and the mirror region pick.
 *
 * A settings write is a durable, revision-fenced document mutation, so the
 * controls stage what the user picks and commit them only on save: what is on
 * screen is exactly what a save would store. Each field shows its effective
 * value (user layer over composition layer over schema default) and whether
 * the user layer carries it — key presence, not a value comparison, marks an
 * override. The namespace has no secret fields, so there is no write-only
 * control here.
 *
 * Self-contained on purpose: the client bundle-purity rule forbids value
 * imports across plugins, so this package stages and fences its own form
 * (and its own snapshot store) rather than importing the settings section's
 * shared model.
 *
 * @module token-usage/client/card-form
 */
import { type ProviderLimitConflict } from '../budget.ts';
import { type AlertsConfig, type BudgetConfig, type DisplayCurrency, type PeakAlertLeadMinutes, type PeakRuleOverride, type ProviderBudgetConfig, type ResolvedAlertsConfig } from '../wire.ts';
/** Window event emitted when proactive-alert settings commit cleanly through CardForm. */
export declare const ALERTS_CONFIG_CHANGED_EVENT = "token-usage:alerts-config-changed";
/** Window event emitted when the update-channel preference commits cleanly through CardForm. */
export declare const UPDATE_CHANNEL_CHANGED_EVENT = "token-usage:update-channel-changed";
/** Notify mounted proactive-alert monitors that persisted alert settings changed. */
export declare function alertsConfigChanged(): void;
/** Notify mounted update badges that the preferred update channel changed. */
export declare function updateChannelChanged(): void;
/**
 * Minimal snapshot contract of a configuration form (the host's
 * ConfigFormSnapshot shape, as this package consumes it).
 */
export interface CardFormTargetSnapshot<T = SectionValue> {
    /** Loading, ready, or unavailable state. */
    status: 'loading' | 'ready' | 'unavailable';
    /** Resolved section value. */
    value?: T;
    /** Composition layer, when exposed by the host. */
    base?: unknown;
    /** Raw user override layer, if present. */
    user?: unknown;
    /** Whether the scope accepts writes. */
    writable: boolean;
}
/**
 * The configuration source backing the card: the host's `ConfigForm<T>` for
 * the `token-usage` namespace.
 */
export interface CardFormTarget<T = SectionValue> {
    /** Current snapshot view. */
    getSnapshot(): CardFormTargetSnapshot<T>;
    /** Subscribe to snapshot changes. Returns disposer. */
    subscribe(listener: () => void): () => void;
    /** Write one scalar field. Legacy targets can resolve without an acceptance flag. */
    set(field: string, value: unknown): Promise<boolean | void>;
    /** Clear one scalar field back to inherited configuration. Legacy targets can resolve void. */
    unset(field: string): Promise<boolean | void>;
}
/** Read-only observable flag source backing live Beta feature gating in UI slots. */
export interface ContextHealthFeatureSource {
    getSnapshot(): boolean;
    subscribe(listener: () => void): () => void;
}
/** Resolved active-compaction switch stored under `token-usage-context-health`. */
export interface ActiveCompactionSectionValue {
    enabled?: boolean;
    toolEnabled?: boolean;
    advisoryEnabled?: boolean;
}
/** Preset tiers for opt-in request-image compression stored under `token-usage-context-health`. */
export type ImageCompressionPreset = 'compact' | 'balanced' | 'quality';
/** Default preset shown when image compression has no explicit preset stored. */
export declare const DEFAULT_IMAGE_COMPRESSION_PRESET: ImageCompressionPreset;
/** Resolved request-image compression settings stored under `token-usage-context-health`. */
export interface ImageCompressionSectionValue {
    enabled?: boolean;
    preset?: ImageCompressionPreset;
    maxLongEdge?: number;
    targetBytes?: number;
    maxBytes?: number;
}
/** Resolved settings section of the `token-usage-context-health` sub-component. */
export interface ContextHealthSectionValue {
    contextHealthEnabled?: boolean;
    activeCompaction?: ActiveCompactionSectionValue;
    imageCompression?: ImageCompressionSectionValue;
}
/** Placeholder target while the configForms service has not mounted (or its
 * describe mirror does not serve this namespace yet); the card renders
 * nothing and never throws. */
export declare function createFallbackTarget<T = SectionValue>(): CardFormTarget<T>;
/** The fields this card edits. */
export declare const CARD_FIELDS: readonly ["path", "pricingRegion", "updateChannel"];
/** One editable field of the token-usage settings section. */
export type CardField = typeof CARD_FIELDS[number];
/** Mutually exclusive sidebar entry mode shown in the settings card. */
export type SidebarEntryMode = 'more' | 'pinned' | 'summary';
/** The resolved user-facing section this card edits. */
export interface SectionValue {
    path?: string;
    pricingRegion?: string;
    updateChannel?: string;
    sidebarPinned?: boolean;
    sidebarSummaryEnabled?: boolean;
    settingsSectionEnabled?: boolean;
    contextHealthEnabled?: boolean;
    activeCompaction?: ActiveCompactionSectionValue;
    imageCompression?: ImageCompressionSectionValue;
    agentToolEnabled?: boolean;
    requestPoolLimit?: number;
    budget?: BudgetConfig;
    excludedCostProviders?: string[];
    providerCostMultipliers?: Record<string, number>;
    peakRules?: PeakRuleOverride[];
    alerts?: AlertsConfig;
}
/** Replace the entire custom provider cost multiplier map in the shared write queue. */
export declare function saveProviderCostMultipliers(target: CardFormTarget<SectionValue>, nextMultipliers: Readonly<Record<string, number>>): Promise<boolean>;
/**
 * Atomically queue updates to both `excludedCostProviders` and
 * `providerCostMultipliers` from the provider management dialog.
 */
export declare function saveProviderCostSettings(target: CardFormTarget<SectionValue>, nextExcluded: readonly string[], nextMultipliers: Readonly<Record<string, number>>): Promise<boolean>;
/** Replace the entire custom peak-pricing override list in a serialized write queue. */
export declare function savePeakRules(target: CardFormTarget<SectionValue>, nextRules: readonly PeakRuleOverride[]): Promise<boolean>;
/**
 * Persist proactive light-reminder settings immediately through a serialized
 * write queue. Clears the user override with `unset('alerts')` when reverting
 * to defaults without a non-default inherited base layer.
 */
export declare function saveAlerts(target: CardFormTarget<SectionValue>, nextInput: AlertsConfig | ResolvedAlertsConfig): Promise<boolean>;
/** Replace the entire exclusion list in the shared write queue. */
export declare function saveExcludedCostProviders(target: CardFormTarget<SectionValue>, nextList: readonly string[]): Promise<boolean>;
/** Update all route keys of a provider in one settings mutation. */
export declare function toggleExcludedCostProviders(target: CardFormTarget<SectionValue>, providerKeys: readonly string[], includeInCost: boolean): Promise<boolean>;
/** Update one provider route in the shared write queue. */
export declare function toggleExcludedCostProvider(target: CardFormTarget<SectionValue>, providerKey: string, includeInCost: boolean): Promise<boolean>;
/** Create a serialized toggle callback bound to a single configuration target. */
export declare function createExcludedProviderToggleWriter(target: CardFormTarget<SectionValue>): (providerKey: string, includeInCost: boolean) => Promise<boolean>;
/**
 * Deep field-by-field comparison of two {@link BudgetConfig} objects (used
 * for settings write read-back verification instead of reference equality).
 * @param a - stored budget object.
 * @param b - expected budget object.
 */
export declare function budgetEquals(a: unknown, b: unknown): boolean;
/**
 * Persist updated per-provider budget map in a serialized write queue without
 * altering top-level global budget limits or policy fields.
 */
export declare function saveProviderBudgets(target: CardFormTarget<SectionValue>, nextProviders: Readonly<Record<string, ProviderBudgetConfig>>): Promise<boolean>;
/**
 * Persist a full spending budget (global caps, warn threshold, hard-block flag,
 * and per-provider caps) through the serialized write queue.
 */
export declare function saveBudget(target: CardFormTarget<SectionValue>, nextInput: BudgetConfig | undefined): Promise<boolean>;
/** Live migration progress the card polls after saving a directory change. */
export interface MigrationView {
    /** Files finished so far. */
    done: number;
    /** Total files this migration touches. */
    total: number;
    /** Phase label for the progress line. */
    phase: 'copying' | 'cleaning';
}
/**
 * Minimal observable snapshot source: the stable-reference discipline the
 * shell's stores follow (same snapshot object until the fact moves), with
 * nothing the multi-field form does not use.
 */
export interface CardStore {
    /** @returns the current snapshot (stable reference until the next change). */
    getSnapshot(): CardState;
    /** @param listener - invoked after each snapshot change. @returns the disposer. */
    subscribe(listener: () => void): () => void;
    /** @param next - the new snapshot; replaces the reference only on a real change. */
    set(next: CardState): void;
}
/**
 * Why the Host refused the last save, in a shape the card's locale renders.
 * The settings wire never delivers a refused write's reason (the bound scope
 * recovers silently and resolves), so the form asks the plugin's own guard
 * route and reports the verdict itself.
 */
export interface SaveRefusal {
    /** The mid-conversation veto on a directory change. */
    kind: 'sessions-interacting';
    /** Sessions mid-conversation at refusal time, for the notice's number. */
    interactingSessions: number;
}
/** Budget section projection for the active display currency. */
export interface BudgetFormState {
    currency: DisplayCurrency;
    dailyText: string;
    monthlyText: string;
    warnPctText: string;
    hardBlock: boolean;
    dailyInvalid: boolean;
    monthlyInvalid: boolean;
    warnPctInvalid: boolean;
    invalid: boolean;
    overridden: boolean;
    /** Active effective per-provider budget map. */
    providerBudgets: Readonly<Record<string, ProviderBudgetConfig>>;
    /** Effective global limits for cross-checking in secondary dialog. */
    globalLimits: Pick<BudgetConfig, 'daily' | 'monthly' | 'warnRatio' | 'hardBlock'>;
    /** Same-period conflicts where a configured provider limit exceeds the staged global limit. */
    providerConflicts: readonly ProviderLimitConflict[];
}
/** What the token-usage settings card renders. */
export interface CardState {
    /** False while the namespace is not served to this client; the card renders nothing. */
    available: boolean;
    /** Whether the Host document accepts writes. */
    writable: boolean;
    /** Whether the usage entry is pinned as a resident sidebar row: the
     * effective (resolved) value the checkbox shows when untouched. */
    sidebarPinned: boolean;
    /** Staged pin toggle; undefined while untouched. A staged edit shows in
     * the checkbox and commits only on save. */
    pinnedDraft: boolean | undefined;
    /** Whether the resident left-sidebar mini summary card is enabled (default false). */
    sidebarSummaryEnabled: boolean;
    /** Staged sidebar mini summary toggle; undefined while untouched. */
    sidebarSummaryDraft: boolean | undefined;
    /** Resolved + staged mutually exclusive sidebar entry mode. */
    sidebarEntryMode: SidebarEntryMode;
    /** Whether the Token Usage section is shown inside the Settings panel: the
     * effective (resolved) value the checkbox shows when untouched (default true). */
    settingsSectionEnabled: boolean;
    /** Staged settings-section toggle; undefined while untouched. A staged edit
     * shows in the checkbox and commits only on save. */
    settingsSectionDraft: boolean | undefined;
    /** Whether the `token-usage-context-health` sub-component is enabled and served. */
    contextHealthSubcomponentAvailable: boolean;
    /** Whether the `token-usage-context-health` settings document accepts writes. */
    contextHealthWritable: boolean;
    /** Whether the Beta Context Checkup features are enabled (default false). */
    contextHealthEnabled: boolean;
    /** Staged Context Checkup toggle; undefined while untouched. */
    contextHealthDraft: boolean | undefined;
    /** Whether root-session active compaction collaboration (`compact_context` + `defer_compaction` + tiered advisories) is enabled (default false). */
    activeCompactionEnabled: boolean;
    /** Staged active-compaction collaboration toggle; undefined while untouched. */
    activeCompactionDraft: boolean | undefined;
    /** Whether independent request-image compression is enabled (default false). */
    imageCompressionEnabled: boolean;
    /** Staged request-image compression toggle; undefined while untouched. */
    imageCompressionEnabledDraft: boolean | undefined;
    /** Effective request-image compression preset tier (default `'balanced'`). */
    imageCompressionPreset: ImageCompressionPreset;
    /** Staged request-image compression preset tier; undefined while untouched. */
    imageCompressionPresetDraft: ImageCompressionPreset | undefined;
    /** Whether the Agent read-only stats tool (`token_usage_stats`) is enabled (default false). */
    agentToolEnabled: boolean;
    /** Staged Agent tool toggle; undefined while untouched. */
    agentToolDraft: boolean | undefined;
    /** Draft or resolved text for the request-pool display cap ('' means default). */
    requestPoolLimitText: string;
    /** Whether saving the current request-pool cap leaves a user override. */
    requestPoolLimitOverridden: boolean;
    /** Whether the staged request-pool cap text is outside `[1, 1000]` or non-integer. */
    requestPoolLimitInvalid: boolean;
    /** Draft text per field ('' marks the inherited/default option). */
    fields: Record<CardField, string>;
    /** Spending budget projection synchronized with the active pricing region. */
    budget: BudgetFormState;
    /** Normalized provider route keys currently excluded from billing (effective). */
    excludedCostProviders: string[];
    /** Whether the user layer carries an explicit `excludedCostProviders` entry. */
    excludedCostProvidersOverridden: boolean;
    /** Normalized non-1 custom billing multipliers keyed by provider route key. */
    providerCostMultipliers: Record<string, number>;
    /** Whether the user layer carries an explicit `providerCostMultipliers` entry. */
    providerCostMultipliersOverridden: boolean;
    /** Normalized custom peak-pricing override rules. */
    peakRules: PeakRuleOverride[];
    /** Whether the user layer carries an explicit `peakRules` entry. */
    peakRulesOverridden: boolean;
    /** Effective + staged proactive light-reminder configuration. */
    alerts: ResolvedAlertsConfig;
    /** Whether the user layer holds (or a save will leave) an explicit `alerts` override. */
    alertsOverridden: boolean;
    /** Whether saving each field would leave a user-layer entry. */
    overridden: Record<CardField, boolean>;
    /** Whether the form holds an edit that a save would write. */
    dirty: boolean;
    /** Whether a TEXT field holds an unsaved edit. The pricing-sync gate reads
     * this, not `dirty`: the staged pin toggle has no say over the pricing
     * source, so it must not block a sync. */
    textDirty: boolean;
    /** Whether a save is crossing the wire. */
    saving: boolean;
    /** Whether the last save did not land as staged; cleared by the next edit or save. */
    failed: boolean;
    /** The Host's refusal of the last save, when the guard named one; cleared
     * by the next edit or save. */
    refusal: SaveRefusal | undefined;
    /** Migration progress while the Host relocates the data directory. */
    migration: MigrationView | undefined;
}
/** Partial draft patch for proactive-alert controls inside TokenUsageCard. */
export interface AlertsDraftPatch {
    enabled?: boolean;
    inAppToast?: boolean;
    osNotification?: boolean;
    peakEnabled?: boolean;
    peakLeadMinutes?: PeakAlertLeadMinutes;
    peakNotifyOffPeak?: boolean;
    budgetEnabled?: boolean;
    contextAnomalyEnabled?: boolean;
}
/** The form actions the card's slot entry injects. */
export interface CardActions {
    /** Stage draft text for one field. */
    editField: (field: CardField, text: string) => void;
    /** Stage the sidebar-pin toggle; it commits only on save. */
    editPinned: (value: boolean) => void;
    /** Stage the mutually exclusive sidebar entry mode (`more` / `pinned` / `summary`). */
    editSidebarEntryMode: (mode: SidebarEntryMode) => void;
    /** Stage the settings-section toggle; it commits only on save. */
    editSettingsSection: (value: boolean) => void;
    /** Stage the Beta Context Checkup toggle; it commits only on save. */
    editContextHealth: (value: boolean) => void;
    /** Stage the unified active-compaction collaboration toggle; commits on save. */
    editActiveCompaction: (value: boolean) => void;
    /** Stage the independent request-image compression toggle; commits on save. */
    editImageCompressionEnabled: (value: boolean) => void;
    /** Stage the request-image compression preset tier; commits on save. */
    editImageCompressionPreset: (preset: ImageCompressionPreset) => void;
    /** Stage the Agent usage tool toggle; it commits only on save. */
    editAgentTool: (value: boolean) => void;
    /** Stage draft text for the request-pool display cap ('' restores default). */
    editRequestPoolLimit: (text: string) => void;
    /** Stage draft limit text for one period and currency ('' clears limit). */
    editBudgetLimit: (period: 'daily' | 'monthly', currency: DisplayCurrency, text: string) => void;
    /** Stage draft warning percentage text ('' restores default 80). */
    editBudgetWarnPct: (text: string) => void;
    /** Stage the over-budget pause toggle; commits only on save. */
    editBudgetHardBlock: (value: boolean) => void;
    /** Stage proactive light-reminder preferences; commits only on save. */
    editAlerts: (patch: AlertsDraftPatch) => void;
    /** Commit proactive light-reminder preferences immediately from the secondary dialog. */
    saveAlerts: (nextAlerts: AlertsConfig | ResolvedAlertsConfig) => Promise<boolean>;
    /** Commit the full excluded-cost provider list from the secondary management dialog. */
    saveExcludedCostProviders: (nextList: readonly string[]) => Promise<boolean>;
    /** Commit the custom provider billing multiplier map from the secondary management dialog. */
    saveProviderCostMultipliers: (nextMultipliers: Readonly<Record<string, number>>) => Promise<boolean>;
    /** Commit both excluded providers and custom multipliers together from the dialog. */
    saveProviderCostSettings: (nextExcluded: readonly string[], nextMultipliers: Readonly<Record<string, number>>) => Promise<boolean>;
    /** Commit the full custom peak-pricing rule list from the peak-rules dialog. */
    savePeakRules: (nextRules: readonly PeakRuleOverride[]) => Promise<boolean>;
    /** Commit the full per-provider spending budget map from the secondary dialog. */
    saveProviderBudgets: (nextProviders: Readonly<Record<string, ProviderBudgetConfig>>) => Promise<boolean>;
    /** Commit the complete spending budget (global + per-provider) from the budget dialog. */
    saveBudget: (nextBudget: BudgetConfig | undefined) => Promise<boolean>;
    /** Stage a clear for one field, so saving lets it re-inherit the composition layer. */
    clearField: (field: CardField) => void;
    /** Write every staged edit, then re-seed from what the Host accepted. */
    save: () => void;
    /** Drop every staged edit. */
    discard: () => void;
}
/**
 * Stages the settings edits over the `token-usage` scope.
 *
 * The form publishes through a snapshot store because the slot component
 * reads through a snapshot selector while both the scope and the local drafts
 * change underneath; every projection is rebuilt from the two together. Only
 * fields the user touched are staged, so a save writes a sparse patch and
 * never restates fields it did not see.
 */
export declare class CardForm {
    private readonly target;
    private readonly contextHealthTarget?;
    private snapshotValue;
    private readonly listeners;
    private drafts;
    /** Staged sidebar-pin toggle; undefined while untouched. */
    private draftPinned;
    /** Staged sidebar mini summary toggle; undefined while untouched. */
    private draftSidebarSummary;
    /** Staged settings-section toggle; undefined while untouched. */
    private draftSettingsSection;
    /** Staged Beta Context Checkup toggle; undefined while untouched. */
    private draftContextHealth;
    /** Staged unified active-compaction toggle; undefined while untouched. */
    private draftActiveCompaction;
    /** Staged request-image compression toggle; undefined while untouched. */
    private draftImageCompressionEnabled;
    /** Staged request-image compression preset tier; undefined while untouched. */
    private draftImageCompressionPreset;
    /** Staged Agent usage tool toggle; undefined while untouched. */
    private draftAgentTool;
    /** Staged request-pool cap text; undefined while untouched. */
    private draftPoolLimit;
    /** Staged budget fields tracked independently across CNY and USD. */
    private budgetDrafts;
    /** Staged proactive-alert edits; undefined while untouched. */
    private alertsDraft;
    private saving;
    private failed;
    private refusal;
    private migrationView;
    private pollTimer;
    /**
     * @param target - the configuration source backing the main `token-usage` namespace.
     * @param contextHealthTarget - optional configuration source backing the `token-usage-context-health` sub-component.
     */
    constructor(target: CardFormTarget<SectionValue>, contextHealthTarget?: CardFormTarget<ContextHealthSectionValue> | undefined);
    /** @returns the store the card's component reads through its bound selector. */
    bind(): CardStore;
    /** @returns the edit, clear, save, and discard actions bound to this form. */
    actions(): CardActions;
    /**
     * Write the staged edits, then re-seed from what the Host accepted.
     *
     * The Host is the only authority on acceptance — an empty draft clears the
     * field, anything else stores the trimmed text (so blanking a control and
     * saving is the same gesture as clearing it). A save that did not land keeps
     * its drafts so the user can correct it instead of retyping. A landed save
     * that moved the data directory starts the migration poll: the Host
     * relocates as a two-phase commit and the card shows the file progress
     * until it settles.
     *
     * A staged directory edit is vetted through the plugin's guard route
     * before anything writes, and re-checked when the write did not land: the
     * settings wire swallows a refused write (the bound scope recovers
     * silently), so the guard is the only channel that can name the refusal —
     * otherwise the card could only say "did not land".
     */
    private save;
    /**
     * Ask the Host's guard route whether saving this directory would be refused
     * right now; a transport failure stays advisory (the write path's own
     * read-back still governs acceptance).
     * @param path - the staged path text ('' for the clear-to-default gesture).
     * @returns the refusal to show, or undefined when the save may proceed.
     */
    private guard;
    /**
     * Poll the Host's migration endpoint until it answers null (no migration
     * running), publishing each progress step.
     */
    private pollMigration;
    /** Stop the poll timer; the progress line leaves with the next publish. */
    private stopPolling;
    private snapshot;
    private contextHealthWriteTarget;
    private isContextHealthSubcomponentAvailable;
    private isContextHealthWritable;
    private effectiveContextHealthEnabled;
    private effectiveActiveCompactionEnabled;
    private effectiveImageCompression;
    private effectiveImageCompressionEnabled;
    private effectiveImageCompressionPreset;
    private contextHealthStoredValue;
    /** The raw user layer narrowed to a record; the wire answer is `unknown`. */
    private userLayer;
    private storedValue;
    private stored;
    private inheritedAgentToolEnabled;
    /** The resolved (draft-free) request-pool display cap text; '' means default. */
    private effectivePoolLimit;
    /** The resolved (draft-free) text of one field; '' means inherited. */
    private effectiveOf;
    /** The effective (draft-or-resolved) text of one field; '' means inherited. */
    private textOf;
    private effectiveBudgetConfig;
    private userBudgetConfig;
    private baseBudgetConfig;
    private effectiveBudgetLimitText;
    private effectiveBudgetWarnPctText;
    private effectiveBudgetHardBlock;
    private effectiveExcludedCostProviders;
    private effectiveProviderCostMultipliers;
    private effectivePeakRules;
    private hasInheritedNonDefaultAlerts;
    private evaluateAlertsDraft;
    private evaluateBudgetDrafts;
    private hasInheritedPositiveLimit;
    private resolvePeriodForSave;
    private buildNextBudget;
    private project;
    /** Replace the snapshot reference and notify, only when the fact moved. */
    private store;
    private publish;
}
//# sourceMappingURL=card-form.d.ts.map
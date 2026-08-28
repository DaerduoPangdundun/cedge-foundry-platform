import type { MessageKey, Messages } from "./locales/en-US";

export type { MessageKey, Messages } from "./locales/en-US";

export type Locale = "zh-CN" | "en-US" | "ja-JP" | "de-DE";

type Params = Record<string, string | number>;
type MessageDictionary = Partial<Record<MessageKey, string>>;

export const localeOptions: Array<{ locale: Locale; labelKey: MessageKey }> = [
  { locale: "zh-CN", labelKey: "locale.zh-CN" },
  { locale: "en-US", labelKey: "locale.en-US" },
  { locale: "ja-JP", labelKey: "locale.ja-JP" },
  { locale: "de-DE", labelKey: "locale.de-DE" }
];

export type I18nApi = {
  locale: Locale;
  t: (key: MessageKey, params?: Params) => string;
  status: (value?: string | boolean) => string;
  bool: (value?: boolean) => string;
  number: (value: number) => string;
};

export function isLocale(value: string | null | undefined): value is Locale {
  return value === "zh-CN" || value === "en-US" || value === "ja-JP" || value === "de-DE";
}

function localeFromLanguage(language: string | null | undefined): Locale | null {
  if (!language) return null;
  if (isLocale(language)) return language;

  const normalized = language.toLowerCase();
  if (normalized.startsWith("zh")) return "zh-CN";
  if (normalized.startsWith("ja")) return "ja-JP";
  if (normalized.startsWith("de")) return "de-DE";
  if (normalized.startsWith("en")) return "en-US";
  return null;
}

export function detectLocale(): Locale {
  const languages = typeof navigator === "undefined" ? [] : navigator.languages.length ? navigator.languages : [navigator.language];
  for (const language of languages) {
    const locale = localeFromLanguage(language);
    if (locale) return locale;
  }

  const documentLocale =
    typeof document === "undefined" ? null : localeFromLanguage(document.documentElement.lang);
  if (documentLocale) return documentLocale;

  return "en-US";
}

export function createI18nFromMessages(
  locale: Locale,
  messages: MessageDictionary,
  fallbackMessages: MessageDictionary = {}
): I18nApi {
  const numberFormatter = new Intl.NumberFormat(locale);

  function t(key: MessageKey, params: Params = {}): string {
    const template = messages[key] ?? fallbackMessages[key] ?? key;
    return Object.entries(params).reduce(
      (text, [param, value]) => text.replaceAll(`{${param}}`, String(value)),
      template
    );
  }

  function status(value?: string | boolean): string {
    if (value === true) return t("status.ready");
    if (value === false) return t("status.warning");
    const normalized = String(value ?? "unknown").toLowerCase();
    const keyByStatus: Record<string, MessageKey> = {
      ready: "status.ready",
      loading: "status.loading",
      partial: "status.partial",
      blocked: "status.blocked",
      mapped: "status.mapped",
      unmapped: "status.unmapped",
      stale: "status.stale",
      implemented: "status.implemented",
      planned: "status.planned",
      draft: "status.draft",
      validated: "status.validated",
      publish_ready: "status.publishReady",
      in_review: "status.inReview",
      published: "status.published",
      rejected: "status.rejected",
      unknown: "status.unknown",
      available: "status.available",
      ok: "status.ok",
      success: "status.success",
      succeeded: "status.succeeded",
      running: "status.running",
      queued: "status.queued",
      complete: "status.complete",
      skipped: "status.skipped",
      missing: "status.missing",
      error: "status.error",
      failed: "status.failed",
      passed: "status.passed",
      passing: "status.passing",
      failing: "status.failing",
      warning: "status.warning",
      "read only": "status.readOnly",
      read_only: "status.readOnly",
      proposal: "status.proposal",
      proposal_only: "status.proposalOnly",
      "auto execute": "status.autoExecute",
      auto_execute: "status.autoExecute",
      executor_v0: "status.executor",
      "write capable": "status.writeCapable",
      experimental: "status.experimental",
      active: "status.active",
      awaiting_review: "status.inReview",
      committed: "status.committed",
      draft_only: "status.draft",
      pending_runtime_activation: "status.pendingRuntimeActivation",
      prepared: "status.ready",
      visible: "status.visible",
      deprecated: "status.deprecated",
      low: "status.riskLow",
      medium: "status.riskMedium",
      high: "status.riskHigh",
      critical: "status.riskCritical"
    };
    return keyByStatus[normalized] ? t(keyByStatus[normalized]) : String(value ?? t("status.unknown"));
  }

  return {
    locale,
    t,
    status,
    bool(value?: boolean) {
      if (value === true) return t("bool.yes");
      if (value === false) return t("bool.no");
      return t("bool.unknown");
    },
    number(value: number) {
      return numberFormatter.format(value);
    }
  };
}

export function createPendingI18n(locale: Locale): I18nApi {
  return createI18nFromMessages(locale, {});
}

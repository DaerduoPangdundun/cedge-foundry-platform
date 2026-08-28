import { deDE } from "./locales/de-DE";
import { enUS, type MessageKey, type Messages } from "./locales/en-US";
import { jaJP } from "./locales/ja-JP";
import { zhCN } from "./locales/zh-CN";
import { createI18nFromMessages, localeOptions, type I18nApi, type Locale } from "./core";

export type { MessageKey, Messages } from "./locales/en-US";
export { detectLocale, isLocale, localeOptions, type I18nApi, type Locale } from "./core";

const dictionaries: Record<Locale, Messages> = {
  "zh-CN": zhCN,
  "en-US": enUS,
  "ja-JP": jaJP,
  "de-DE": deDE
};

export function createI18n(locale: Locale): I18nApi {
  return createI18nFromMessages(locale, dictionaries[locale], enUS);
}

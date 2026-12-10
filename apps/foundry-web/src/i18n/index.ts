import { deDE } from "./locales/de-DE";
import { enUS, type MessageKey, type Messages } from "./locales/en-US";
import { esES } from "./locales/es-ES";
import { frFR } from "./locales/fr-FR";
import { jaJP } from "./locales/ja-JP";
import { zhCN } from "./locales/zh-CN";
import { zhHK } from "./locales/zh-HK";
import { createI18nFromMessages, type I18nApi, type Locale, type MessageDictionary } from "./core";

export type { MessageKey, Messages } from "./locales/en-US";
export { detectLocale, isLocale, localeOptions, type I18nApi, type Locale } from "./core";

const dictionaries: Record<Locale, Messages> = {
  "zh-CN": zhCN,
  "zh-HK": zhHK,
  "en-US": enUS,
  "ja-JP": jaJP,
  "de-DE": deDE,
  "fr-FR": frFR,
  "es-ES": esES
};

export function createI18n(locale: Locale, additionalMessages?: MessageDictionary): I18nApi {
  const messages = dictionaries[locale];
  return createI18nFromMessages(locale, additionalMessages ? { ...messages, ...additionalMessages } : messages, enUS);
}

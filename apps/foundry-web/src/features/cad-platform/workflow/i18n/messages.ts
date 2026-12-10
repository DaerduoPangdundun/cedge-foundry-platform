import { type AppLocale, type Copy } from "./types";
import { zhCN } from "./locales/zh-CN";
import { zhHK } from "./locales/zh-HK";
import { de } from "./locales/de-DE";
import { fr } from "./locales/fr-FR";
import { es } from "./locales/es-ES";
import { en } from "./locales/en-US";
import { cadErrorMessages, type CadErrorCopy } from "./errors";

export function normalizeAppLocale(value: unknown): AppLocale {
  const locale = typeof value === "string" ? value.trim().replaceAll("_", "-").toLowerCase() : "";
  const alias = locale.replaceAll("-", "");
  if (["zh", "zhcn", "zhhans", "zhhanscn", "zhsg", "zhhanssg"].includes(alias)) return "zh-CN";
  if (["zhhk", "hk", "zhhant", "zhhanthk", "zhhanttw", "zhhantmo", "zhtw", "zhmo"].includes(alias)) return "zh-HK";
  if(["de","dede"].includes(alias))return "de-DE";
  if(["fr","frfr"].includes(alias))return "fr-FR";
  if(["es","eses"].includes(alias))return "es-ES";
  return "en-US";
}

export function messages(locale: unknown): Copy & CadErrorCopy {
  const normalized = normalizeAppLocale(locale);
  const base = normalized === "zh-CN" ? zhCN : normalized === "zh-HK" ? zhHK : normalized === "de-DE" ? de : normalized === "fr-FR" ? fr : normalized === "es-ES" ? es : en;
  return {...base, ...cadErrorMessages(normalized)};
}

import { useState, type ReactNode } from "react";
import { detectLocale, isLocale, type Locale } from "../../i18n/core";
import { I18nProvider } from "../../i18n/context";
import { useLocaleI18n } from "../../i18n/useLocaleI18n";
import { LOCALE_STORAGE_KEY, readStorageItem } from "../../shared/constants";

function initialLocale(): Locale {
  const stored = readStorageItem(LOCALE_STORAGE_KEY);
  return isLocale(stored) ? stored : detectLocale();
}

export function AgentLiteI18nBoundary({ children }: { children: ReactNode }) {
  const [locale] = useState<Locale>(initialLocale);
  const { i18n, ready } = useLocaleI18n(locale);

  if (!ready) {
    return <main className="agent-lite-route-loading" aria-busy="true" />;
  }

  return <I18nProvider value={i18n}>{children}</I18nProvider>;
}

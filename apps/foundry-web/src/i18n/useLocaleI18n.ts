import { useEffect, useState } from "react";
import type { I18nApi, Locale } from "./core";
import { createInitialI18n, isI18nLoaded, loadI18n } from "./loader";

export function useLocaleI18n(locale: Locale): { i18n: I18nApi; ready: boolean } {
  const [i18n, setI18n] = useState<I18nApi>(() => createInitialI18n(locale));
  const [loadedLocale, setLoadedLocale] = useState<Locale | null>(() => isI18nLoaded(locale) ? locale : null);

  useEffect(() => {
    let cancelled = false;
    setI18n(createInitialI18n(locale));
    setLoadedLocale(isI18nLoaded(locale) ? locale : null);
    loadI18n(locale)
      .then((nextI18n) => {
        if (cancelled) return;
        setI18n(nextI18n);
        setLoadedLocale(locale);
      })
      .catch(() => {
        if (cancelled) return;
        setI18n(createInitialI18n(locale));
        setLoadedLocale(locale);
      });
    return () => {
      cancelled = true;
    };
  }, [locale]);

  return {
    i18n,
    ready: loadedLocale === locale
  };
}

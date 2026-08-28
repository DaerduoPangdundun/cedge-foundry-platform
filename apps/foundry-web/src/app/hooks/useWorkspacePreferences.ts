import { useEffect, useState } from "react";
import {
  LOCALE_STORAGE_KEY,
  PRODUCT_RAIL_STORAGE_KEY,
  THEME_STORAGE_KEY,
  readStorageItem,
  writeStorageItem
} from "../../shared/constants";
import { detectLocale, isLocale, type Locale } from "../../i18n/core";
import { useLocaleI18n } from "../../i18n/useLocaleI18n";
import type { ThemeMode } from "../../shared/types";

export function useWorkspacePreferences() {
  const [locale, setLocale] = useState<Locale>(() => {
    const stored = readStorageItem(LOCALE_STORAGE_KEY);
    return isLocale(stored) ? stored : detectLocale();
  });
  const [theme, setTheme] = useState<ThemeMode>(() =>
    readStorageItem(THEME_STORAGE_KEY) === "dark" ? "dark" : "light"
  );
  const [productRailExpanded, setProductRailExpanded] = useState(() => readStorageItem(PRODUCT_RAIL_STORAGE_KEY) === "expanded");
  const { i18n, ready: i18nReady } = useLocaleI18n(locale);

  useEffect(() => {
    writeStorageItem(THEME_STORAGE_KEY, theme);
  }, [theme]);

  useEffect(() => {
    writeStorageItem(PRODUCT_RAIL_STORAGE_KEY, productRailExpanded ? "expanded" : "collapsed");
  }, [productRailExpanded]);

  useEffect(() => {
    writeStorageItem(LOCALE_STORAGE_KEY, locale);
    document.documentElement.lang = locale;
  }, [locale]);

  return {
    i18n,
    i18nReady,
    locale,
    productRailExpanded,
    setLocale,
    setProductRailExpanded,
    setTheme,
    theme
  };
}

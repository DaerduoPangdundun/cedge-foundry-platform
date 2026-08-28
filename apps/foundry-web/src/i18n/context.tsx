import { createContext, type ReactNode, useContext } from "react";
import { createPendingI18n, type I18nApi } from "./core";

const I18nContext = createContext<I18nApi>(createPendingI18n("zh-CN"));

export function I18nProvider({ value, children }: { value: I18nApi; children: ReactNode }) {
  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n() {
  return useContext(I18nContext);
}

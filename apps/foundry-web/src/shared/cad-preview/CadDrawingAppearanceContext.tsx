import { createContext, useContext, type ReactNode } from "react";

export type CadDrawingAppearance = "light" | "dark";
const CadDrawingAppearanceContext = createContext<CadDrawingAppearance>("light");

export function CadDrawingAppearanceProvider({ appearance, children }: {
  appearance: CadDrawingAppearance; children: ReactNode;
}) {
  return <CadDrawingAppearanceContext.Provider value={appearance}>{children}</CadDrawingAppearanceContext.Provider>;
}

export function useCadDrawingAppearance(): CadDrawingAppearance {
  return useContext(CadDrawingAppearanceContext);
}

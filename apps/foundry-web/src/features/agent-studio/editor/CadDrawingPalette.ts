import type { CadDrawingAppearance } from "./CadDrawingAppearanceContext";

const LIGHT_COLORS = ["#111827", "#ef4444", "#eab308", "#22c55e", "#06b6d4", "#2563eb", "#a855f7", "#111827"] as const;
const DARK_COLORS = ["#e2e8f0", ...LIGHT_COLORS.slice(1, 7), "#e2e8f0"];

/** Source document images are paper, not UI: keep their original pixels and dark vector overlays. */
export function cadDrawingPalette(appearance: CadDrawingAppearance = "light", originalPaper = false) {
  return appearance === "dark" && !originalPaper
    ? { background: "#17212b", colors: DARK_COLORS }
    : { background: "#f8fafc", colors: LIGHT_COLORS };
}

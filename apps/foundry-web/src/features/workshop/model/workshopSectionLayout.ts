import type { WorkshopCanvasSection, WorkshopLayoutDirection } from "#shared/workshop";

export const WORKSHOP_SECTION_ABSOLUTE_WIDTH_MIN = 180;
export const WORKSHOP_SECTION_ABSOLUTE_WIDTH_MAX = 1200;
export const WORKSHOP_SECTION_FLEX_WIDTH_MIN = 1;
export const WORKSHOP_SECTION_FLEX_WIDTH_MAX = 12;
export const WORKSHOP_SECTION_MIN_HEIGHT = 520;

export interface WorkshopSectionEffectiveWidth {
  widthMode: "absolute" | "flex";
  widthValue: number;
}

export interface WorkshopFPatternGridTracks {
  columns: string;
  rows: string;
}

export function workshopSectionEffectiveWidth(
  section: WorkshopCanvasSection,
  index: number,
  layoutDirection: WorkshopLayoutDirection
): WorkshopSectionEffectiveWidth {
  if (section.widthMode === "absolute") {
    return {
      widthMode: "absolute",
      widthValue: clampWidth(
        section.widthValue ?? 320,
        WORKSHOP_SECTION_ABSOLUTE_WIDTH_MIN,
        WORKSHOP_SECTION_ABSOLUTE_WIDTH_MAX
      )
    };
  }
  if (section.widthMode === "flex") {
    return {
      widthMode: "flex",
      widthValue: clampWidth(
        section.widthValue ?? 1,
        WORKSHOP_SECTION_FLEX_WIDTH_MIN,
        WORKSHOP_SECTION_FLEX_WIDTH_MAX
      )
    };
  }
  return (layoutDirection === "columns" || layoutDirection === "f_pattern") && index === 0
    ? { widthMode: "absolute", widthValue: 320 }
    : { widthMode: "flex", widthValue: 1 };
}

export function workshopSectionGridTrack(
  section: WorkshopCanvasSection,
  index: number,
  layoutDirection: WorkshopLayoutDirection
): string {
  if (!section.widthMode) {
    if (layoutDirection === "columns") {
      return index === 0 ? "minmax(260px, 320px)" : "minmax(360px, 1fr)";
    }
    return "minmax(260px, 1fr)";
  }

  const width = workshopSectionEffectiveWidth(section, index, layoutDirection);
  if (width.widthMode === "absolute") {
    return `${width.widthValue}px`;
  }
  return `minmax(260px, ${width.widthValue}fr)`;
}

export function workshopFPatternGridTracks(
  sections: WorkshopCanvasSection[]
): WorkshopFPatternGridTracks {
  return {
    columns: [
      fPatternTrack(sections[0], 0, "minmax(260px, 320px)"),
      fPatternTrack(sections[2], 1, "minmax(320px, 1.5fr)"),
      fPatternTrack(sections[3], 2, "minmax(280px, 1fr)")
    ].join(" "),
    rows: `minmax(${WORKSHOP_SECTION_MIN_HEIGHT}px, auto) minmax(${WORKSHOP_SECTION_MIN_HEIGHT}px, auto)`
  };
}

function fPatternTrack(
  section: WorkshopCanvasSection | undefined,
  index: number,
  fallback: string
): string {
  return section?.widthMode
    ? workshopSectionGridTrack(section, index, "columns")
    : fallback;
}

function clampWidth(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, Math.round(value)));
}

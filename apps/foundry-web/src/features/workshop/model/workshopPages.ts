import type { CanvasSection, Page, PlacedWidget } from "../workshopTypes";

export function workshopPageIdForSection(section: CanvasSection, pages: Page[]): string {
  return section.pageId ?? pages[0]?.id ?? "main";
}

export function workshopSectionsForPage(
  sections: CanvasSection[],
  pages: Page[],
  pageId: string
): CanvasSection[] {
  return sections.filter((section) => workshopPageIdForSection(section, pages) === pageId);
}

export function workshopWidgetsForSections(
  widgets: PlacedWidget[],
  sections: CanvasSection[]
): PlacedWidget[] {
  const sectionIds = new Set(sections.map((section) => section.id));
  return widgets.filter((widget) => sectionIds.has(widget.sectionId));
}

export function removeWorkshopPageContent({
  pageId,
  pages,
  sections,
  widgets
}: {
  pageId: string;
  pages: Page[];
  sections: CanvasSection[];
  widgets: PlacedWidget[];
}): { pages: Page[]; sections: CanvasSection[]; widgets: PlacedWidget[] } {
  if (pages.length <= 1 || !pages.some((page) => page.id === pageId)) {
    return { pages, sections, widgets };
  }
  const removedSectionIds = new Set(workshopSectionsForPage(sections, pages, pageId).map((section) => section.id));
  return {
    pages: pages.filter((page) => page.id !== pageId),
    sections: sections.filter((section) => !removedSectionIds.has(section.id)),
    widgets: widgets.filter((widget) => !removedSectionIds.has(widget.sectionId))
  };
}

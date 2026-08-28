import type { Dispatch, SetStateAction } from "react";
import {
  removeWorkshopPageContent,
  workshopSectionsForPage
} from "../model/workshopPages";
import type {
  CanvasSection,
  CanvasSectionId,
  Page,
  PlacedWidget
} from "../workshopTypes";

interface WorkshopPageControllerOptions {
  canvasSections: CanvasSection[];
  pages: Page[];
  placedWidgets: PlacedWidget[];
  setActivePageId: Dispatch<SetStateAction<string>>;
  setCanvasSections: Dispatch<SetStateAction<CanvasSection[]>>;
  setPages: Dispatch<SetStateAction<Page[]>>;
  setPlacedWidgets: Dispatch<SetStateAction<PlacedWidget[]>>;
  setSelectedSectionId: Dispatch<SetStateAction<CanvasSectionId>>;
  setSelectedWidgetInstanceId: Dispatch<SetStateAction<string | null>>;
  numberedPageTitle: (pageNumber: number) => string;
  numberedSectionTitle: (sectionNumber: number) => string;
}

export function useWorkshopPageController({
  canvasSections,
  pages,
  placedWidgets,
  setActivePageId,
  setCanvasSections,
  setPages,
  setPlacedWidgets,
  setSelectedSectionId,
  setSelectedWidgetInstanceId,
  numberedPageTitle,
  numberedSectionTitle
}: WorkshopPageControllerOptions) {
  function selectPage(pageId: string) {
    const page = pages.find((candidate) => candidate.id === pageId);
    if (!page) return;
    const firstSection = canvasSections.find((section) =>
      (section.pageId ?? pages[0]?.id ?? "main") === page.id
    );
    setActivePageId(page.id);
    setSelectedSectionId(firstSection?.id ?? "");
    setSelectedWidgetInstanceId(null);
  }

  function addPage() {
    const pageNumber = pages.length + 1;
    const id = `page-${Date.now().toString(36)}`;
    const sectionId = `section-${id}-1`;
    const page: Page = { id, title: numberedPageTitle(pageNumber) };
    setPages((current) => [...current, page]);
    setCanvasSections((current) => [
      ...current,
      { id: sectionId, pageId: id, title: numberedSectionTitle(1) }
    ]);
    setActivePageId(id);
    setSelectedSectionId(sectionId);
    setSelectedWidgetInstanceId(null);
  }

  function renamePage(pageId: string, title: string) {
    setPages((current) => current.map((page) => page.id === pageId ? { ...page, title } : page));
  }

  function removePage(pageId: string) {
    if (pages.length <= 1) return;
    const next = removeWorkshopPageContent({ pageId, pages, sections: canvasSections, widgets: placedWidgets });
    const nextPages = next.pages;
    const nextPage = nextPages[0];
    const nextSection = workshopSectionsForPage(next.sections, nextPages, nextPage.id)[0];
    setPages(nextPages);
    setCanvasSections(next.sections);
    setPlacedWidgets(next.widgets);
    setActivePageId(nextPage.id);
    setSelectedSectionId(nextSection?.id ?? "");
    setSelectedWidgetInstanceId(null);
  }

  return { addPage, removePage, renamePage, selectPage };
}

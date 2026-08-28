import { describe, expect, it } from "vitest";
import {
  removeWorkshopPageContent,
  workshopSectionsForPage,
  workshopWidgetsForSections
} from "./workshopPages";

const pages = [
  { id: "overview", title: "Overview" },
  { id: "decision", title: "Decision" }
];
const sections = [
  { id: "legacy-main" },
  { id: "overview-map", pageId: "overview" },
  { id: "decision-options", pageId: "decision" }
];
const widgets = [
  { id: "legacy", kind: "objectTable" as const, sectionId: "legacy-main" },
  { id: "map", kind: "map" as const, sectionId: "overview-map" },
  { id: "options", kind: "objectTable" as const, sectionId: "decision-options" }
];

describe("workshop page model", () => {
  it("migrates legacy unscoped sections to the first page", () => {
    const overviewSections = workshopSectionsForPage(sections, pages, "overview");
    expect(overviewSections.map((section) => section.id)).toEqual(["legacy-main", "overview-map"]);
    expect(workshopWidgetsForSections(widgets, overviewSections).map((widget) => widget.id)).toEqual(["legacy", "map"]);
  });

  it("removes only the selected page sections and widgets", () => {
    expect(removeWorkshopPageContent({ pageId: "decision", pages, sections, widgets })).toEqual({
      pages: [{ id: "overview", title: "Overview" }],
      sections: [{ id: "legacy-main" }, { id: "overview-map", pageId: "overview" }],
      widgets: [
        { id: "legacy", kind: "objectTable", sectionId: "legacy-main" },
        { id: "map", kind: "map", sectionId: "overview-map" }
      ]
    });
  });
});

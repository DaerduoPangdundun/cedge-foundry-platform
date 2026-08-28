import { describe, expect, it } from "vitest";
import type { PlacedWidget } from "../workshopTypes";
import { moveWorkshopWidgetToSection, workshopWidgetDropEdge } from "./workshopWidgetPlacement";

function widget(id: string, sectionId: string): PlacedWidget {
  return {
    id,
    kind: "metricCard",
    sectionId
  };
}

describe("Workshop widget placement", () => {
  it("detects all four component-edge snap zones", () => {
    const bounds = { left: 100, top: 100, width: 400, height: 200 };
    expect(workshopWidgetDropEdge(bounds, 110, 200)).toBe("left");
    expect(workshopWidgetDropEdge(bounds, 490, 200)).toBe("right");
    expect(workshopWidgetDropEdge(bounds, 300, 110)).toBe("top");
    expect(workshopWidgetDropEdge(bounds, 300, 290)).toBe("bottom");
  });

  it("moves a widget into a target section slot without disturbing other sections", () => {
    const result = moveWorkshopWidgetToSection([
      widget("left-a", "left"),
      widget("map", "map"),
      widget("right-a", "right"),
      widget("right-b", "right"),
      widget("left-b", "left")
    ], "right-a", "map", 1);

    expect(result.filter((item) => item.sectionId === "map").map((item) => item.id)).toEqual([
      "map",
      "right-a"
    ]);
    expect(result.filter((item) => item.sectionId === "left").map((item) => item.id)).toEqual([
      "left-a",
      "left-b"
    ]);
  });

  it("reorders widgets inside the same section using visible drop slots", () => {
    const result = moveWorkshopWidgetToSection([
      widget("a", "map"),
      widget("b", "map"),
      widget("c", "map")
    ], "a", "map", 3);

    expect(result.map((item) => item.id)).toEqual(["b", "c", "a"]);
  });

  it("returns the existing collection when the widget is unknown", () => {
    const widgets = [widget("map", "map")];
    expect(moveWorkshopWidgetToSection(widgets, "missing", "map", 0)).toBe(widgets);
  });

  it("snaps a widget beside an anchor and gives both widgets half width", () => {
    const result = moveWorkshopWidgetToSection([
      widget("metric", "left"),
      widget("map", "main"),
      widget("table", "main")
    ], "metric", "main", 1, "right", "map");

    expect(result.map((item) => item.id)).toEqual(["map", "metric", "table"]);
    expect(result[0]).toMatchObject({ sectionId: "main", layoutWidthPercent: 50 });
    expect(result[1]).toMatchObject({ sectionId: "main", layoutWidthPercent: 50 });
  });

  it("restores full width when a paired widget is moved vertically", () => {
    const left = { ...widget("left", "main"), layoutWidthPercent: 50 };
    const right = { ...widget("right", "main"), layoutWidthPercent: 50 };
    const result = moveWorkshopWidgetToSection([left, right], "right", "main", 0);

    expect(result[0]).toMatchObject({ id: "right", layoutWidthPercent: undefined });
  });
});

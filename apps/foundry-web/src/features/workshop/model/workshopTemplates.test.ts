// @ts-nocheck -- restored legacy Workshop UI baseline; migrate to canonical contracts before activation.
import { describe, expect, it } from "vitest";
import type { MessageKey } from "../../../i18n";
import { templateOptions } from "../workshopConfig";
import { buildWorkshopTemplateLayout } from "./workshopTemplates";

const t = (key: MessageKey) => key;

describe("workshop template layouts", () => {
  it("exposes map and metrics as first-class template options", () => {
    expect(templateOptions.map((template) => template.id)).toEqual([
      "details",
      "grid",
      "inbox",
      "overview",
      "map",
      "metrics",
      "settings",
      "documentSearch"
    ]);
  });

  it("builds a map layout with search, filters, canvas, result list, and detail widgets", () => {
    const layout = buildWorkshopTemplateLayout({
      templateId: "map",
      t,
      variableId: "var-assets"
    });

    expect(layout.layoutDirection).toBe("columns");
    expect(layout.sections.map((section) => section.id)).toEqual(["map-controls", "map-canvas", "map-results"]);
    expect(layout.widgets.map((widget) => widget.kind)).toEqual([
      "textInput",
      "filterList",
      "map",
      "objectList",
      "objectDetail"
    ]);
    const resultList = layout.widgets.find((widget) => widget.id === "widget-map-results");
    const map = layout.widgets.find((widget) => widget.id === "widget-map-canvas");
    const detail = layout.widgets.find((widget) => widget.id === "widget-map-detail");
    expect(map?.activeVariableId).toBe("var-active-widget-map-results");
    expect(resultList?.activeVariableId).toBe("var-active-widget-map-results");
    expect(detail?.variableId).toBe(resultList?.activeVariableId);
    expect(map).toMatchObject({
      mapBasemap: "osm_default"
    });
  });

  it("builds a metrics layout with filters, KPI cards, chart, and table widgets", () => {
    const layout = buildWorkshopTemplateLayout({
      templateId: "metrics",
      t,
      variableId: "var-assets"
    });

    expect(layout.layoutDirection).toBe("rows");
    expect(layout.sections.map((section) => section.id)).toEqual(["metrics-filters", "metrics-overview", "metrics-breakdown"]);
    expect(layout.widgets.map((widget) => widget.kind)).toEqual([
      "filterList",
      "metricCard",
      "metricCard",
      "metricCard",
      "chartXY",
      "objectTable"
    ]);
    expect(layout.widgets.filter((widget) => widget.kind === "metricCard")).toHaveLength(3);
  });

  it("keeps document search as a one-section document search app layout", () => {
    const layout = buildWorkshopTemplateLayout({
      templateId: "documentSearch",
      t,
      variableId: "var-documents"
    });

    expect(layout.layoutDirection).toBe("rows");
    expect(layout.sections.map((section) => section.id)).toEqual(["document-search"]);
    expect(layout.widgets).toEqual([{
      id: "widget-document-search",
      kind: "documentSearch",
      sectionId: "document-search",
      variableId: "var-documents"
    }]);
  });
});

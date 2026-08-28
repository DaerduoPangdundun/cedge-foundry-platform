import { WORKSHOP_DEFAULT_CANVAS_SECTIONS, isWorkshopWidgetKind } from "#shared/workshop";
import type {
  CanvasSection,
  WidgetKind,
  WorkshopDataSource,
  WorkshopTemplateOption,
  WorkshopWidgetCategory,
  WorkshopWidgetDefinition,
} from "./workshopTypes";

export const workshopPrincipalHeaders: Record<string, string> = {};

export const widgetPalette: WorkshopWidgetDefinition[] = [
  palette("objectTable", "properties", "panel-table", "table", true),
  palette("objectList", "properties", "list", "list", true, ["object list", "list", "cards", "search results"]),
  palette("metricCard", "visualize", "timeline-bar-chart", "metric", true, ["metric", "kpi", "stat", "number"]),
  palette("buttonGroup", "writeback", "endorsed", "buttonGroup", true, ["button", "commands", "events", "actions"]),
  palette("filterList", "filter", "filter", "filterList", true, ["filter", "histogram", "distribution", "facets"]),
  palette("chartXY", "visualize", "timeline-bar-chart", "bars", true),
  palette("functionObservability", "visualize", "chart", "bars", true, ["observability", "function metrics", "function monitoring", "p95"]),
  palette("vegaChart", "visualize", "timeline-bar-chart", "vega", true, ["vega", "custom chart", "spec"]),
  palette("pdfViewer", "foundryApps", "document", "pdfViewer", false, ["pdf", "media reference", "document viewer", "source"]),
  palette("actionLogTimeline", "writeback", "timeline-events", "timeline"),
  palette("objectDetail", "properties", "properties", "detail", true, ["property list", "properties", "properties and links"]),
  palette("actionForm", "writeback", "endorsed", "form"),
  palette("relationshipGraph", "visualize", "graph", "graph"),
  palette("machineryOverview", "foundryApps", "flows", "graph", true, ["machinery", "process", "process mining", "sankey"]),
  palette("map", "visualize", "map", "map", true, ["map", "geospatial", "geojson", "spatial data", "coordinates"]),
  palette("vertexGraph", "foundryApps", "graph", "graph", true, ["vertex", "system graph", "digital twin", "scenario"]),
  palette("textInput", "filter", "new-text-box", "textInput", true, ["text input", "question", "prompt", "search box", "textarea"]),
  palette("documentSearch", "foundryApps", "search", "documentSearch", true, ["semantic search", "document search", "embedding", "chunks"]),
];

export const widgetCatalogCategories: WorkshopWidgetCategory[] = [
  { id: "all", icon: "grid-view", labelKey: "workshop.widgetCategory.all" },
  { id: "properties", icon: "properties", labelKey: "workshop.widgetCategory.properties" },
  { id: "visualize", icon: "timeline-bar-chart", labelKey: "workshop.widgetCategory.visualize" },
  { id: "filter", icon: "filter", labelKey: "workshop.widgetCategory.filter" },
  { id: "writeback", icon: "edit", labelKey: "workshop.widgetCategory.writeback" },
  { id: "foundryApps", icon: "application", labelKey: "workshop.widgetCategory.foundryApps" },
];

export const templateOptions: WorkshopTemplateOption[] = [
  { id: "details", icon: "page-layout", labelKey: "workshop.template.details" },
  { id: "grid", icon: "th", labelKey: "workshop.template.grid" },
  { id: "inbox", icon: "inbox", labelKey: "workshop.template.inbox" },
  { id: "overview", icon: "page-layout", labelKey: "workshop.template.overview" },
  { id: "map", icon: "map", labelKey: "workshop.template.map" },
  { id: "metrics", icon: "timeline-bar-chart", labelKey: "workshop.template.metrics" },
  { id: "settings", icon: "cog", labelKey: "workshop.template.settings" },
  { id: "documentSearch", icon: "search", labelKey: "workshop.template.documentSearch" },
];

export const defaultCanvasSections: CanvasSection[] = WORKSHOP_DEFAULT_CANVAS_SECTIONS.map((section) => ({ ...section }));

export const dataConnectionTrainingWorkshopSources: WorkshopDataSource[] = [
  {
    id: "data-connection-training-postgres",
    name: "Data Connection Training - Postgres (bthomas)",
    sourceType: "postgres",
    system: "Data Connection Training",
    status: "added",
    rowCount: 20,
    connectionDetails: ["database.sandbox.training.palantir.com", "Port 5432", "database postgres"],
    outputs: ["plant_types", "plants"],
    outputMappings: ["plant_types_raw", "plants_raw"],
    sourceRid: "ri.magritte.source.postgres-training",
  },
  {
    id: "data-connection-training-rest-api",
    name: "Data Connection Training - REST API (bthomas)",
    sourceType: "rest_api",
    system: "REST API Calls",
    status: "added",
    rowCount: 20,
    connectionDetails: ["api.sandbox.training.palantir.com", "Port 443", "/secretPlants"],
    outputs: ["plants"],
    outputMappings: ["plants"],
    sourceRid: "ri.magritte.source.rest-api-calls",
  },
  {
    id: "data-connection-training-s3",
    name: "Data Connection Training - S3 (bthomas)",
    sourceType: "s3",
    system: "Amazon S3",
    status: "added",
    rowCount: 38,
    connectionDetails: ["S3 bucket training", "plant_downtime", "raw folder"],
    outputs: ["plant_downtime_new_0"],
    outputMappings: ["plant_downtime_new_raw"],
    sourceRid: "ri.magritte.source.s3-training",
  },
];

export const workshopBackgroundSwatches = ["#ffffff", "#f5f7fa", "#eef3f8", "#e8edf2", "#dde4ec", "#cfd8e3"];

export function isWidgetKind(value: unknown): value is WidgetKind {
  return isWorkshopWidgetKind(value);
}

function palette(
  id: WidgetKind,
  category: WorkshopWidgetDefinition["category"],
  icon: WorkshopWidgetDefinition["icon"],
  thumbnail: WorkshopWidgetDefinition["thumbnail"],
  suggested = false,
  searchAliases?: string[],
): WorkshopWidgetDefinition {
  return {
    id,
    category,
    descriptionKey: `workshop.widget.${id}Description`,
    icon,
    labelKey: `workshop.widget.${id}`,
    ...(searchAliases ? { searchAliases } : {}),
    ...(suggested ? { suggested: true } : {}),
    thumbnail,
  } as WorkshopWidgetDefinition;
}

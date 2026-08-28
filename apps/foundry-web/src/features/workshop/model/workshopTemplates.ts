import type { MessageKey } from "../../../i18n";
import { safeVariableIdSegment } from "./runtimeOutputs";
import type {
  CanvasSection,
  LayoutDirection,
  PlacedWidget,
  WidgetKind,
  WorkshopTemplateId
} from "../workshopTypes";

type Translate = (key: MessageKey) => string;

export type WorkshopTemplateLayout = {
  sections: CanvasSection[];
  widgets: PlacedWidget[];
  layoutDirection: LayoutDirection;
  selectedWidgetId: WidgetKind;
  selectedWidgetInstanceId: string | null;
};

export function buildWorkshopTemplateLayout({
  actionId,
  templateId,
  t,
  variableId
}: {
  actionId?: string;
  templateId: WorkshopTemplateId;
  t: Translate;
  variableId?: string;
}): WorkshopTemplateLayout {
  const optionalAction = actionId ? { actionId } : {};
  const optionalVariable = variableId ? { variableId } : {};

  if (templateId === "documentSearch") {
    return layout(
      [{ id: "document-search", title: t("workshop.template.documentSearch") }],
      [{ id: "widget-document-search", kind: "documentSearch", sectionId: "document-search", ...optionalVariable }],
      "rows"
    );
  }

  if (templateId === "details") {
    return layout(
      [
        { id: "summary", title: t("workshop.template.details") },
        { id: "activity", title: t("workshop.actions") }
      ],
      [
        { id: "widget-summary-detail", kind: "objectDetail", sectionId: "summary", ...optionalVariable },
        { id: "widget-summary-actions", kind: "actionForm", sectionId: "activity", ...optionalVariable, ...optionalAction }
      ],
      "columns"
    );
  }

  if (templateId === "grid") {
    const activeVariableId = activeVariableIdForWidget("widget-grid-table");
    return layout(
      [
        { id: "grid-main", title: t("workshop.widget.objectTable") },
        { id: "grid-detail", title: t("workshop.widget.objectDetail") },
        { id: "grid-graph", title: t("workshop.widget.relationshipGraph") }
      ],
      [
        { id: "widget-grid-table", kind: "objectTable", sectionId: "grid-main", ...optionalVariable, activeVariableId },
        { id: "widget-grid-detail", kind: "objectDetail", sectionId: "grid-detail", variableId: activeVariableId },
        { id: "widget-grid-graph", kind: "relationshipGraph", sectionId: "grid-graph", ...optionalVariable }
      ],
      "columns"
    );
  }

  if (templateId === "inbox") {
    const activeVariableId = activeVariableIdForWidget("widget-inbox-table");
    return layout(
      [
        { id: "inbox-list", title: t("workshop.template.inbox") },
        { id: "inbox-detail", title: t("workshop.widget.objectDetail") }
      ],
      [
        { id: "widget-inbox-table", kind: "objectTable", sectionId: "inbox-list", ...optionalVariable, activeVariableId },
        { id: "widget-inbox-detail", kind: "objectDetail", sectionId: "inbox-detail", variableId: activeVariableId },
        { id: "widget-inbox-action", kind: "actionForm", sectionId: "inbox-detail", ...optionalVariable, ...optionalAction }
      ],
      "columns"
    );
  }

  if (templateId === "overview") {
    return layout(
      [
        { id: "overview-flow", title: t("workshop.template.overview") },
        { id: "overview-table", title: t("workshop.widget.objectTable") }
      ],
      [
        { id: "widget-overview-graph", kind: "relationshipGraph", sectionId: "overview-flow", ...optionalVariable },
        { id: "widget-overview-table", kind: "objectTable", sectionId: "overview-table", ...optionalVariable }
      ],
      "rows"
    );
  }

  if (templateId === "map") {
    const activeVariableId = activeVariableIdForWidget("widget-map-results");
    return layout(
      [
        { id: "map-controls", title: t("workshop.template.mapSearch") },
        { id: "map-canvas", title: t("workshop.template.map") },
        { id: "map-results", title: t("workshop.template.mapResults") }
      ],
      [
        {
          id: "widget-map-search",
          kind: "textInput",
          sectionId: "map-controls",
          textInputLabel: t("workshop.template.mapSearch"),
          textInputPlaceholder: t("workshop.template.mapSearchPlaceholder"),
          textInputSubmitOnEnter: true
        },
        { id: "widget-map-filters", kind: "filterList", sectionId: "map-controls", ...optionalVariable },
        {
          id: "widget-map-canvas",
          kind: "map",
          sectionId: "map-canvas",
          ...optionalVariable,
          activeVariableId,
          mapBasemap: "osm_default"
        },
        {
          id: "widget-map-results",
          kind: "objectList",
          sectionId: "map-results",
          ...optionalVariable,
          activeVariableId,
          objectListRowHeightMode: "absolute",
          objectListRowHeight: 2
        },
        { id: "widget-map-detail", kind: "objectDetail", sectionId: "map-results", variableId: activeVariableId }
      ],
      "columns"
    );
  }

  if (templateId === "metrics") {
    return layout(
      [
        { id: "metrics-filters", title: t("workshop.template.metricsFilters") },
        { id: "metrics-overview", title: t("workshop.template.metrics") },
        { id: "metrics-breakdown", title: t("workshop.template.metricsBreakdown") }
      ],
      [
        { id: "widget-metrics-filters", kind: "filterList", sectionId: "metrics-filters", ...optionalVariable },
        { id: "widget-metrics-total", kind: "metricCard", sectionId: "metrics-overview", ...optionalVariable },
        { id: "widget-metrics-selected", kind: "metricCard", sectionId: "metrics-overview", ...optionalVariable },
        { id: "widget-metrics-risk", kind: "metricCard", sectionId: "metrics-overview", ...optionalVariable },
        { id: "widget-metrics-chart", kind: "chartXY", sectionId: "metrics-breakdown", ...optionalVariable },
        { id: "widget-metrics-table", kind: "objectTable", sectionId: "metrics-breakdown", ...optionalVariable }
      ],
      "rows"
    );
  }

  return layout(
    [{ id: "settings-detail", title: t("workshop.template.settings") }],
    [
      { id: "widget-settings-detail", kind: "objectDetail", sectionId: "settings-detail", ...optionalVariable },
      { id: "widget-settings-action", kind: "actionForm", sectionId: "settings-detail", ...optionalVariable, ...optionalAction }
    ],
    "rows"
  );
}

function layout(
  sections: CanvasSection[],
  widgets: PlacedWidget[],
  layoutDirection: LayoutDirection
): WorkshopTemplateLayout {
  return {
    sections,
    widgets,
    layoutDirection,
    selectedWidgetId: widgets[0]?.kind ?? "objectTable",
    selectedWidgetInstanceId: widgets[0]?.id ?? null
  };
}

function activeVariableIdForWidget(widgetId: string): string {
  return `var-active-${safeVariableIdSegment(widgetId)}`;
}

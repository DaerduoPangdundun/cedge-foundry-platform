import type {
  WorkshopDraftPayload,
  WorkshopLayoutNode,
  WorkshopVariable,
  WorkshopVariableType,
  WorkshopWidgetInstance,
  WorkshopWidgetManifest,
} from "#shared/workshop";

export interface WorkshopCanonicalWidgetAddition {
  module: WorkshopDraftPayload;
  widgetId: string;
}

export function appendCanonicalWidget(
  current: WorkshopDraftPayload,
  manifest: WorkshopWidgetManifest,
  selectedPageId: string,
): WorkshopCanonicalWidgetAddition {
  const widgetId = uniqueId(current.widgets.map((widget) => widget.id), manifest.kind);
  const generatedVariables = manifest.outputs
    .filter((port) => port.required)
    .map((port) => ({
      port,
      variable: variableForPort(
        `${widgetId}:${port.id}`,
        `${manifest.displayName} ${port.id}`,
        port.acceptedTypes[0] ?? "string",
        widgetId,
      ),
    }));
  const widget: WorkshopWidgetInstance = {
    id: widgetId,
    kind: manifest.kind,
    name: manifest.displayName,
    inputs: {},
    outputs: Object.fromEntries(
      generatedVariables.map(({ port, variable }) => [port.id, { variableId: variable.id }]),
    ),
    configuration: {},
  };

  return {
    widgetId,
    module: {
      ...current,
      variables: [...current.variables, ...generatedVariables.map(({ variable }) => variable)],
      widgets: [...current.widgets, widget],
      layout: placeWidget(current.layout, widget.id, selectedPageId),
    },
  };
}

function variableForPort(
  id: string,
  name: string,
  kind: WorkshopVariableType["kind"],
  widgetId: string,
): WorkshopVariable {
  const variable = variableForKind(id, kind);
  return {
    ...variable,
    name,
    definition: {
      kind: "widget_output",
      widgetId,
      outputId: id.slice(widgetId.length + 1),
    },
  };
}

function variableForKind(id: string, kind: WorkshopVariableType["kind"]): WorkshopVariable {
  if (kind === "object_set" || kind === "object_set_filter") {
    return {
      id,
      name: id,
      type: { kind, objectTypeIds: [] },
      definition: kind === "object_set"
        ? { kind: "ontology_object_set", objectTypeIds: [] }
        : { kind: "object_set_filter", objectTypeIds: [] },
    };
  }
  if (kind === "array") {
    return {
      id,
      name: id,
      type: { kind: "array", elementType: "string" },
      definition: { kind: "static", value: [] },
    };
  }
  if (kind === "struct") {
    return {
      id,
      name: id,
      type: { kind: "struct", fields: [] },
      definition: { kind: "static", value: {} },
    };
  }
  if (kind === "time_series_set") {
    return {
      id,
      name: id,
      type: { kind, objectTypeId: "", propertyId: "" },
      definition: { kind: "static", value: [] },
    };
  }
  return {
    id,
    name: id,
    type: { kind },
    definition: {
      kind: "static",
      value: kind === "boolean" ? false : kind === "numeric" ? 0 : "",
    },
  };
}

function placeWidget(
  layout: WorkshopDraftPayload["layout"],
  widgetId: string,
  selectedPageId: string,
): WorkshopDraftPayload["layout"] {
  const pageIndex = Math.max(
    0,
    layout.pages.findIndex((page) => page.id === selectedPageId),
  );
  const page = layout.pages[pageIndex];
  if (!page) return layout;

  const pages = [...layout.pages];
  const slot: WorkshopLayoutNode = { id: `${widgetId}:slot`, kind: "widget", widgetId };
  const root = page.root.kind === "container"
    ? { ...page.root, children: [...page.root.children, slot] }
    : {
      id: `${page.id}:root`,
      kind: "container" as const,
      direction: "columns" as const,
      children: [page.root, slot],
    };
  pages[pageIndex] = { ...page, root };
  return { ...layout, pages };
}

function uniqueId(existing: string[], prefix: string): string {
  const used = new Set(existing);
  if (!used.has(prefix)) return prefix;
  let index = 2;
  while (used.has(`${prefix}-${index}`)) index += 1;
  return `${prefix}-${index}`;
}

import {
  workshopVariableDependencies,
  type WorkshopLayoutNode,
  type WorkshopVariable,
  type WorkshopWidgetInstance,
} from "#shared/workshop";

export function collectLayoutWidgetIds(node: WorkshopLayoutNode): string[] {
  if (node.kind === "widget") return [node.widgetId];
  if (node.kind === "section") return collectLayoutWidgetIds(node.content);
  if (node.kind === "container") return node.children.flatMap(collectLayoutWidgetIds);
  if (node.kind === "tabs") return node.tabs.flatMap((tab) => collectLayoutWidgetIds(tab.content));
  return [...collectLayoutWidgetIds(node.content), ...(node.emptyContent ? collectLayoutWidgetIds(node.emptyContent) : [])];
}

export function collectLayoutVariableIds(
  node: WorkshopLayoutNode,
  widgetsById: ReadonlyMap<string, WorkshopWidgetInstance>,
  variablesById: ReadonlyMap<string, WorkshopVariable>,
): string[] {
  const variableIds = new Set<string>();
  const visitVariable = (variableId: string | undefined): void => {
    if (!variableId || variableIds.has(variableId)) return;
    variableIds.add(variableId);
    const variable = variablesById.get(variableId);
    if (!variable) return;
    workshopVariableDependencies(variable).forEach(visitVariable);
  };

  for (const widgetId of collectLayoutWidgetIds(node)) {
    const widget = widgetsById.get(widgetId);
    if (!widget) continue;
    [...Object.values(widget.inputs), ...Object.values(widget.outputs)].forEach((binding) => visitVariable(binding.variableId));
  }
  return [...variableIds];
}

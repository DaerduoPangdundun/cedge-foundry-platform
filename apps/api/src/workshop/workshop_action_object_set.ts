import type { WorkshopVariable, WorkshopWidgetInstance } from "#shared/workshop";

/** Resolve selection/filter lineage to its governed root; never invent a saved set. */
export function workshopActionSavedObjectSetId(widget: WorkshopWidgetInstance, variables: WorkshopVariable[], widgets: WorkshopWidgetInstance[]): string | undefined {
  const visited = new Set<string>();
  function source(variableId: string | undefined): string | undefined {
    if (!variableId || visited.has(variableId)) return undefined;
    visited.add(variableId);
    const variable = variables.find(item => item.id === variableId);
    if (variable?.type.kind !== "object_set") return undefined;
    const definition = variable.definition;
    if (definition.kind === "ontology_object_set") return definition.savedObjectSetId ?? source(definition.baseVariableId);
    if (definition.kind === "widget_output") {
      const producer = widgets.find(item => item.id === definition.widgetId);
      if (!producer || producer.outputs[definition.outputId]?.variableId !== variableId) return undefined;
      return source(producer.inputs.objects?.variableId);
    }
    return undefined;
  }
  return source(widget.inputs.objects?.variableId);
}

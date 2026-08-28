import type {
  MachineryProcessDefinition,
  MachineryProcessObject,
} from "#shared/machinery";
import {
  machineryRootProcessInputPortId,
  machineryProcessOutputPortId,
} from "#shared/machinery";
import type {
  WorkshopDraftPayload,
  WorkshopVariable,
  WorkshopWidgetInstance,
} from "#shared/workshop";

/**
 * Build the canonical Workshop module that Palantir's Machinery Express flow
 * creates from a process definition. The graph stays authoritative in
 * Machinery; Workshop only owns the operational presentation and its root
 * ObjectSet bindings.
 */
export function buildMachineryExpressDraft(
  definition: MachineryProcessDefinition,
  resourceId: string,
): WorkshopDraftPayload {
  const roots = rootProcessObjects(definition);
  const variables = roots.map(({ container, processObject }) => rootVariable(
    container.label,
    processObject,
  ));
  const outputVariables = definition.processObjects.map((processObject) =>
    outputVariable(processObject),
  );
  const inputs = Object.fromEntries(roots.map(({ processObject }, index) => [
    machineryRootProcessInputPortId(processObject.id),
    { variableId: variables[index]!.id },
  ]));
  const outputs = Object.fromEntries(definition.processObjects.map((processObject) => [
    machineryProcessOutputPortId(processObject.id),
    { variableId: outputVariableId(processObject.id) },
  ]));
  const widgetId = "machinery-overview";
  const widget: WorkshopWidgetInstance = {
    id: widgetId,
    kind: "machineryOverview",
    name: "Machinery Overview",
    inputs,
    outputs,
    configuration: {
      machineryResourceId: resourceId,
      machineryRootProcessObjectIds: roots.map(({ processObject }) => processObject.id),
      machinerySettings: {
        ...definition.analysis,
        analysisPanel: "paths",
      },
    },
  };

  return {
    schemaVersion: 1,
    id: `machinery-express-${slug(definition.processId || definition.name)}`,
    name: `${definition.name} Operations`,
    description: `Machinery Express operational module for ${definition.name}.`,
    variables: [...variables, ...outputVariables],
    widgets: [widget],
    layout: {
      pages: [{
        id: "main",
        title: "Operations",
        externalId: "main",
        root: {
          id: "main:root",
          kind: "container",
          direction: "columns",
          children: [{ id: `${widgetId}:slot`, kind: "widget", widgetId }],
        },
      }],
      overlays: [],
    },
    events: [],
    settings: {
      defaultPageId: "main",
      routing: { enabled: true, preservePage: true },
      stateSaving: { enabled: false, preservePage: true },
      theme: "system",
    },
  };
}

/** Attach governed saved ObjectSets after the Workshop resource exists. */
export function bindMachineryExpressObjectSets(
  draft: WorkshopDraftPayload,
  objectSetIdsByVariableId: Record<string, string>,
): WorkshopDraftPayload {
  return {
    ...draft,
    variables: draft.variables.map((variable) => {
      const objectSetId = objectSetIdsByVariableId[variable.id]?.trim();
      // Widget output variables are live ports, not saved input ObjectSets.
      // Only root ontology inputs are bound to persisted ObjectSet records.
      if (!objectSetId || variable.definition.kind !== "ontology_object_set") return variable;
      return {
        ...variable,
        definition: { ...variable.definition, savedObjectSetId: objectSetId },
      };
    }),
  };
}

function rootProcessObjects(definition: MachineryProcessDefinition): Array<{
  container: MachineryProcessDefinition["containers"][number];
  processObject: MachineryProcessObject;
}> {
  const objectsById = new Map(definition.processObjects.map((processObject) => [
    processObject.id,
    processObject,
  ]));
  return definition.containers
    .filter((container) => !container.parentContainerId)
    .flatMap((container) => {
      const processObject = objectsById.get(container.processObjectId);
      return processObject ? [{ container, processObject }] : [];
    });
}

function rootVariable(label: string, processObject: MachineryProcessObject): WorkshopVariable {
  const id = `machinery-root-${slug(processObject.id)}`;
  return {
    id,
    name: `${label} ObjectSet`,
    type: { kind: "object_set", objectTypeIds: [processObject.objectTypeId] },
    definition: {
      kind: "ontology_object_set",
      objectTypeIds: [processObject.objectTypeId],
    },
    settings: {
      operationalRole: "context",
    },
  };
}

function outputVariable(processObject: MachineryProcessObject): WorkshopVariable {
  const id = outputVariableId(processObject.id);
  const widgetId = "machinery-overview";
  const outputId = machineryProcessOutputPortId(processObject.id);
  return {
    id,
    name: `${processObject.label} selection`,
    type: { kind: "object_set", objectTypeIds: [processObject.objectTypeId] },
    definition: {
      kind: "widget_output",
      widgetId,
      outputId,
      defaultValue: [],
    },
    settings: { operationalRole: "focus" },
  };
}

function outputVariableId(processObjectId: string): string {
  return `machinery-output-${slug(processObjectId)}`;
}

function slug(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/gu, "-")
    .replace(/^-+|-+$/gu, "")
    .slice(0, 48) || "process";
}

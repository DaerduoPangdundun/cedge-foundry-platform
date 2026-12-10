import type {
  ActionExecutionMode,
  ActionEffectDefinition,
  ActionEffectKind,
  ActionParameterDefinition,
  ActionSubmissionCriteriaDefinition,
  ActionTypeRegistryResponse,
} from "#shared/actions";
import type { MachineryProcessDefinition } from "#shared/machinery";
import type {
  LocalizedText,
  OntologyPropertyType,
  OntologyRegistryResponse,
} from "#shared/ontology";
import { apiGet } from "../../../shared/api";

export type MachineryCatalogProperty = {
  id: string;
  label: string;
  type: OntologyPropertyType;
  enumValues: string[];
};

export type MachineryCatalogObjectType = {
  id: string;
  label: string;
  editHistoryEnabled: boolean;
  properties: MachineryCatalogProperty[];
};

export type MachineryCatalogLink = {
  id: string;
  label: string;
  fromObjectTypeId: string;
  toObjectTypeId: string;
};

export type MachineryCatalogActionType = {
  id: string;
  label: string;
  objectTypeIds: string[];
  description: string;
  executionMode: ActionExecutionMode;
  approvalRequired: boolean;
  riskLevel: "low" | "medium" | "high";
  parameters: Array<Pick<ActionParameterDefinition, "id" | "label">>;
  effects: MachineryCatalogActionEffect[];
  submissionCriteria?: ActionSubmissionCriteriaDefinition;
};

/**
 * The graph only needs a safe, read-only projection of an Action's effects.
 * Keep the full Action definition in Ontology Manager; Machinery uses this
 * summary to explain what a linked transition can do without making the graph
 * editor an Action authoring surface.
 */
export type MachineryCatalogActionEffect = {
  id: string;
  kind: ActionEffectKind;
  target: string;
  description: string;
  functionId?: string;
  functionVersion?: string;
  scheduleRid?: string;
  webhookId?: string;
  notificationRecipientCount?: number;
  notificationContentFunctionId?: string;
};

export type MachineryProjectCatalog = {
  objectTypes: MachineryCatalogObjectType[];
  links: MachineryCatalogLink[];
  actionTypes: MachineryCatalogActionType[];
};

export type MachineryProjectBindingDetail = {
  id: string;
  label: string;
  detail: string;
  ready: boolean;
};

export type MachineryProjectBindingStatus = {
  processBindings: MachineryProjectBindingDetail[];
  logBindings: MachineryProjectBindingDetail[];
  linkBindings: MachineryProjectBindingDetail[];
  actionBindings: MachineryProjectBindingDetail[];
  dataBindingsReady: boolean;
  actionBindingsReady: boolean;
  issues: string[];
};

export type MachineryProjectMetadata = {
  catalog: MachineryProjectCatalog;
  bindings: MachineryProjectBindingStatus;
};

type MachineryStateEnumOntologySource = {
  objectTypes: ReadonlyArray<{
    id: string;
    properties: ReadonlyArray<{
      id: string;
      type: OntologyPropertyType;
      enumValues?: readonly string[];
    }>;
  }>;
};

/**
 * Load only the Ontology enum contract needed by Machinery graph consumers.
 * Workshop embeds the graph without the full binding inspector, so it should
 * not fetch the action catalog merely to keep enum-backed states synchronized.
 */
export async function loadMachineryStateEnumValues(
  projectId: string,
  definition: MachineryProcessDefinition,
  signal?: AbortSignal,
): Promise<Map<string, string[]>> {
  const ontology = await apiGet<Pick<OntologyRegistryResponse, "objectTypes">>(
    `/api/ontology?projectId=${encodeURIComponent(projectId)}`,
    { signal },
  );
  return machineryStateEnumValuesFromOntology(ontology, definition);
}

export function machineryStateEnumValuesFromOntology(
  ontology: MachineryStateEnumOntologySource,
  definition: MachineryProcessDefinition,
): Map<string, string[]> {
  return new Map(
    definition.processObjects.flatMap((processObject) => {
      const objectType = ontology.objectTypes.find(
        (candidate) => candidate.id === processObject.objectTypeId,
      );
      const stateProperty = objectType?.properties.find(
        (property) => property.id === processObject.statePropertyId,
      );
      return stateProperty?.type === "enum" && stateProperty.enumValues?.length
        ? [[processObject.id, [...stateProperty.enumValues]] as const]
        : [];
    }),
  );
}

export async function loadMachineryProjectMetadata(
  projectId: string,
  definition: MachineryProcessDefinition,
  signal?: AbortSignal,
): Promise<MachineryProjectMetadata> {
  const [ontology, actions] = await Promise.all([
    apiGet<OntologyRegistryResponse>(
      `/api/ontology?projectId=${encodeURIComponent(projectId)}`,
      { signal },
    ),
    apiGet<ActionTypeRegistryResponse>(
      `/api/action-types?projectId=${encodeURIComponent(projectId)}`,
      { signal },
    ),
  ]);
  return buildMachineryProjectMetadata(ontology, actions, definition);
}

export function buildMachineryProjectMetadata(
  ontology: Pick<OntologyRegistryResponse, "objectTypes" | "links">,
  actions: Pick<ActionTypeRegistryResponse, "actionTypes">,
  definition: MachineryProcessDefinition,
): MachineryProjectMetadata {
  const catalog: MachineryProjectCatalog = {
    objectTypes: ontology.objectTypes
      .filter((objectType) => objectType.developmentStatus !== "deprecated")
      .map((objectType) => ({
        id: objectType.id,
        label: displayText(objectType.label, objectType.id),
        editHistoryEnabled: Boolean(objectType.sourceBlueprint?.userEditPolicy?.historyEnabled),
        properties: objectType.properties
          .filter((property) => property.developmentStatus !== "deprecated")
          .map((property) => ({
            id: property.id,
            label: displayText(property.label, property.id),
            type: property.type,
            enumValues: property.enumValues ?? [],
          }))
          .sort(byLabelThenId),
      }))
      .sort(byLabelThenId),
    links: ontology.links
      .filter((link) => link.developmentStatus !== "deprecated" && link.implemented)
      .map((link) => ({
        id: link.id,
        label: displayText(link.label, link.id),
        fromObjectTypeId: link.from,
        toObjectTypeId: link.to,
      }))
      .sort(byLabelThenId),
    actionTypes: actions.actionTypes
      .map((actionType) => ({
        id: actionType.id,
        label: actionType.title.trim() || actionType.id,
        objectTypeIds: actionType.objectTypes,
        description: actionType.description,
        executionMode: actionType.executionMode,
        approvalRequired: actionType.approvalRequired,
        riskLevel: actionType.riskLevel,
        parameters: actionType.parameters.map(({ id, label }) => ({ id, label })),
        effects: (actionType.effects ?? []).map(machineryActionEffectSummary),
        ...(actionType.submissionCriteria
          ? { submissionCriteria: actionType.submissionCriteria }
          : {}),
      }))
      .sort(byLabelThenId),
  };
  return {
    catalog,
    bindings: bindingStatus(definition, catalog),
  };
}

function machineryActionEffectSummary(
  effect: ActionEffectDefinition,
): MachineryCatalogActionEffect {
  return {
    id: effect.id,
    kind: effect.kind,
    target: effect.target,
    description: effect.description,
    ...(effect.function
      ? {
          functionId: effect.function.functionId,
          functionVersion: effect.function.version,
        }
      : {}),
    ...(effect.schedule ? { scheduleRid: effect.schedule.scheduleRid } : {}),
    ...(effect.webhook ? { webhookId: effect.webhook.webhookId } : {}),
    ...(effect.notification
      ? {
          notificationRecipientCount: effect.notification.recipients.length,
          ...(effect.notification.contentFunctionId
            ? { notificationContentFunctionId: effect.notification.contentFunctionId }
            : {}),
        }
      : {}),
  };
}

function bindingStatus(
  definition: MachineryProcessDefinition,
  catalog: MachineryProjectCatalog,
): MachineryProjectBindingStatus {
  const objectTypeById = new Map(catalog.objectTypes.map((objectType) => [objectType.id, objectType]));
  const linkById = new Map(catalog.links.map((link) => [link.id, link]));
  const actionTypeById = new Map(catalog.actionTypes.map((actionType) => [actionType.id, actionType]));
  const containerById = new Map(definition.containers.map((container) => [container.id, container]));

  const processBindings = definition.processObjects.map((processObject) => {
    const objectType = objectTypeById.get(processObject.objectTypeId);
    const stateProperty = objectType?.properties.find(
      (property) => property.id === processObject.statePropertyId,
    );
    const containerIds = new Set(
      definition.containers
        .filter((container) => container.processObjectId === processObject.id)
        .map((container) => container.id),
    );
    const invalidStateValues = stateProperty?.enumValues.length
      ? definition.states
          .filter((state) => containerIds.has(state.containerId))
          .map((state) => state.value)
          .filter((value) => !stateProperty.enumValues.includes(value))
      : [];
    const ready = Boolean(
      objectType
      && stateProperty
      && isStateProperty(stateProperty)
      && invalidStateValues.length === 0,
    );
    return {
      id: processObject.id,
      label: processObject.label,
      detail: invalidStateValues.length
        ? `${processObject.objectTypeId}.${processObject.statePropertyId} · invalid values ${[...new Set(invalidStateValues)].join(", ")}`
        : processObject.objectTypeId && processObject.statePropertyId
          ? `${processObject.objectTypeId}.${processObject.statePropertyId}`
          : "Object type and state property not configured",
      ready,
    };
  });

  const processObjectById = new Map(
    definition.processObjects.map((processObject) => [processObject.id, processObject]),
  );
  const logBindings = definition.logBindings.map((binding) => {
    const fieldContracts = [
      { propertyId: binding.fields.logId, kind: "string" as const, required: true },
      { propertyId: binding.fields.processId, kind: "string" as const, required: true },
      { propertyId: binding.fields.oldState, kind: "string" as const, required: true },
      { propertyId: binding.fields.newState, kind: "string" as const, required: true },
      { propertyId: binding.fields.timestamp, kind: "timestamp" as const, required: true },
      { propertyId: binding.fields.latest, kind: "boolean" as const, required: false },
      { propertyId: binding.fields.durationMillis, kind: "number" as const, required: false },
      { propertyId: binding.fields.stateDurationMillis, kind: "number" as const, required: false },
      { propertyId: binding.fields.historyComplete, kind: "boolean" as const, required: false },
      { propertyId: binding.fields.historySegmentId, kind: "string" as const, required: false },
      { propertyId: binding.fields.path, kind: "string" as const, required: false },
      { propertyId: binding.fields.actionTypeRid, kind: "string" as const, required: false },
      { propertyId: binding.fields.owningRid, kind: "string" as const, required: false },
    ];
    const properties = objectTypeById.get(binding.logObjectTypeId)?.properties;
    const invalidFields = fieldContracts.flatMap((contract) => {
      if (!contract.propertyId) return contract.required ? ["unconfigured required field"] : [];
      const property = properties?.find((candidate) => candidate.id === contract.propertyId);
      return property && isLogFieldProperty(property, contract.kind)
        ? []
        : [`${contract.propertyId} (${contract.kind})`];
    });
    const ready = Boolean(
      binding.logObjectTypeId
      && invalidFields.length === 0,
    );
    return {
      id: binding.processObjectId,
      label: `${processObjectById.get(binding.processObjectId)?.label ?? binding.processObjectId} log`,
      detail: ready
        ? binding.logObjectTypeId
        : binding.logObjectTypeId
          ? `${binding.logObjectTypeId} · invalid ${invalidFields.join(", ") || "required field mappings"}`
          : "Log object type not configured",
      ready,
    };
  });

  const linkBindings = definition.containers.flatMap((container) => {
    if (!container.parentContainerId || !container.parentLink) return [];
    const parent = containerById.get(container.parentContainerId);
    const parentObject = parent ? processObjectById.get(parent.processObjectId) : undefined;
    const childObject = processObjectById.get(container.processObjectId);
    const link = linkById.get(container.parentLink.linkTypeId);
    const direction = parentObject && childObject && link
      ? machineryLinkDirection(link, parentObject.objectTypeId, childObject.objectTypeId)
      : null;
    const ready = direction === container.parentLink.direction;
    return [{
      id: container.id,
      label: `${parent?.label ?? "Parent"} → ${container.label}`,
      detail: container.parentLink.linkTypeId || "Link type not configured",
      ready,
    }];
  });

  const requiredActionTypeIds = new Map<string, Set<string>>();
  for (const transition of definition.transitions) {
    if (transition.kind !== "action" || !transition.actionTypeRid) continue;
    const transitionContainer = containerById.get(transition.containerId);
    const transitionProcessObject = transitionContainer
      ? processObjectById.get(transitionContainer.processObjectId)
      : undefined;
    const objectTypeIds = requiredActionTypeIds.get(transition.actionTypeRid) ?? new Set<string>();
    if (transitionProcessObject?.objectTypeId) objectTypeIds.add(transitionProcessObject.objectTypeId);
    requiredActionTypeIds.set(transition.actionTypeRid, objectTypeIds);
  }
  const actionBindings = [...requiredActionTypeIds].map(([actionTypeId, referencedObjectTypeIds]) => {
    const actionType = actionTypeById.get(actionTypeId);
    const incompatibleObjectTypeIds = actionType?.objectTypeIds.length
      ? [...referencedObjectTypeIds].filter(
          (objectTypeId) => !actionType.objectTypeIds.includes(objectTypeId),
        )
      : [];
    const ready = Boolean(actionType && incompatibleObjectTypeIds.length === 0);
    return {
      id: actionTypeId,
      label: actionType?.label ?? actionTypeId,
      detail: !actionType
        ? "Not published"
        : incompatibleObjectTypeIds.length
          ? `Not available for ${incompatibleObjectTypeIds.join(", ")}`
          : "Published",
      ready,
    };
  });
  const processReady = processBindings.length > 0
    && processBindings.every((binding) => binding.ready);
  const logReady = logBindings.length > 0
    && logBindings.every((binding) => binding.ready);
  const linksReady = linkBindings.every((binding) => binding.ready);
  const dataBindingsReady = processReady
    && linksReady
    && (definition.mining.source === "process" || logReady);
  const actionBindingsReady = actionBindings.every((binding) => binding.ready);
  const issues = [
    ...processBindings
      .filter((binding) => !binding.ready)
      .map((binding) => `Process '${binding.label}' requires a published string state property (${binding.detail}).`),
    ...(!processBindings.length ? ["Create and configure at least one process container."] : []),
    ...(definition.mining.source !== "process" && !logBindings.length
      ? ["Configure a log object for the selected data source."]
      : []),
    ...logBindings
      .filter((binding) => !binding.ready)
      .map((binding) => `Log '${binding.label}' is not ready: ${binding.detail}.`),
    ...linkBindings
      .filter((binding) => !binding.ready)
      .map((binding) => `Subprocess '${binding.label}' requires a published parent link (${binding.detail}).`),
    ...actionBindings
      .filter((binding) => !binding.ready)
      .map((binding) => `Action Type '${binding.id}' is not ready: ${binding.detail}.`),
  ];
  return {
    processBindings,
    logBindings,
    linkBindings,
    actionBindings,
    dataBindingsReady,
    actionBindingsReady,
    issues,
  };
}

export function isStateProperty(property: MachineryCatalogProperty): boolean {
  return property.type === "string" || property.type === "enum";
}

export function isLogFieldProperty(
  property: MachineryCatalogProperty,
  kind: "string" | "timestamp" | "boolean" | "number",
): boolean {
  if (kind === "string") return property.type === "string" || property.type === "enum";
  if (kind === "timestamp") return property.type === "timestamp" || property.type === "datetime";
  if (kind === "boolean") return property.type === "boolean";
  return ["integer", "short", "byte", "long", "float", "double", "decimal", "number"]
    .includes(property.type);
}

export function machineryLinkDirection(
  link: MachineryCatalogLink,
  parentObjectTypeId: string,
  childObjectTypeId: string,
): "outgoing" | "incoming" | null {
  if (
    link.fromObjectTypeId === parentObjectTypeId
    && link.toObjectTypeId === childObjectTypeId
  ) return "outgoing";
  if (
    link.toObjectTypeId === parentObjectTypeId
    && link.fromObjectTypeId === childObjectTypeId
  ) return "incoming";
  return null;
}

function displayText(value: LocalizedText, fallback: string): string {
  if (typeof value === "string") return value.trim() || fallback;
  return value.default.trim() || fallback;
}

function byLabelThenId<T extends { id: string; label: string }>(left: T, right: T): number {
  return left.label.localeCompare(right.label) || left.id.localeCompare(right.id);
}

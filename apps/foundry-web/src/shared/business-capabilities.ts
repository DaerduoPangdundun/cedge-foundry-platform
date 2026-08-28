import type {
  PlatformRuntimeResponse,
  RuntimeBusinessCapability,
  Selection
} from "./types";

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" ? value as Record<string, unknown> : null;
}

function stringArrayField(payload: unknown, ...keys: string[]): string[] {
  const record = asRecord(payload);
  if (!record) return [];
  for (const key of keys) {
    const value = record[key];
    if (Array.isArray(value)) {
      return value.filter((item): item is string => typeof item === "string" && Boolean(item.trim()));
    }
  }
  return [];
}

function nestedStringArrayField(payload: unknown, objectKey: string, ...keys: string[]): string[] {
  const record = asRecord(payload);
  return record ? stringArrayField(record[objectKey], ...keys) : [];
}

function uniqueCapabilities(capabilities: RuntimeBusinessCapability[]): RuntimeBusinessCapability[] {
  const seen = new Set<string>();
  return capabilities.filter((capability) => {
    if (seen.has(capability.id)) return false;
    seen.add(capability.id);
    return true;
  });
}

function capabilityList(runtime: PlatformRuntimeResponse | null): RuntimeBusinessCapability[] {
  return runtime?.businessCapabilities ?? [];
}

export function businessCapabilitiesForObjectType(
  runtime: PlatformRuntimeResponse | null,
  objectTypeId: string
): RuntimeBusinessCapability[] {
  return capabilityList(runtime).filter((capability) => capability.objectTypes.includes(objectTypeId));
}

export function businessCapabilitiesForActionType(
  runtime: PlatformRuntimeResponse | null,
  actionTypeId: string
): RuntimeBusinessCapability[] {
  return capabilityList(runtime).filter((capability) => capability.actionTypes.includes(actionTypeId));
}

export function businessCapabilitiesForDataSource(
  runtime: PlatformRuntimeResponse | null,
  dataSourceIds: string | string[]
): RuntimeBusinessCapability[] {
  const ids = new Set(Array.isArray(dataSourceIds) ? dataSourceIds : [dataSourceIds]);
  return capabilityList(runtime).filter((capability) => capability.dataSources.some((dataSourceId) => ids.has(dataSourceId)));
}

export function businessCapabilitiesForToolbox(
  runtime: PlatformRuntimeResponse | null,
  toolboxIds: string[]
): RuntimeBusinessCapability[] {
  const ids = new Set(toolboxIds);
  return capabilityList(runtime).filter((capability) => capability.toolboxes.some((toolboxId) => ids.has(toolboxId)));
}

export function businessCapabilitiesForTool(
  runtime: PlatformRuntimeResponse | null,
  toolNames: string[]
): RuntimeBusinessCapability[] {
  const ids = new Set(toolNames);
  return capabilityList(runtime).filter((capability) => capability.tools.some((toolName) => ids.has(toolName)));
}

export function businessCapabilitiesForSelection(
  runtime: PlatformRuntimeResponse | null,
  selection: Selection
): RuntimeBusinessCapability[] {
  if (!runtime || !selection) return [];
  if (selection.type === "businessCapability") {
    return capabilityList(runtime).filter((capability) => capability.id === selection.id);
  }
  if (selection.type === "objectType") {
    return businessCapabilitiesForObjectType(runtime, selection.id);
  }
  if (selection.type === "actionType") {
    return businessCapabilitiesForActionType(runtime, selection.id);
  }
  if (selection.type === "dataSource") {
    return businessCapabilitiesForDataSource(runtime, selection.id);
  }
  if (selection.type === "dataConnectionSource") {
    return uniqueCapabilities([
      ...businessCapabilitiesForDataSource(runtime, selection.id),
      ...businessCapabilitiesForDataSource(runtime, stringArrayField(selection.payload, "ontologyDataSources")),
      ...businessCapabilitiesForToolbox(runtime, stringArrayField(selection.payload, "capabilities"))
    ]);
  }
  if (selection.type === "dataConnectionSync") {
    return uniqueCapabilities([
      ...businessCapabilitiesForDataSource(runtime, selection.id),
      ...businessCapabilitiesForToolbox(runtime, stringArrayField(selection.payload, "tools"))
    ]);
  }
  if (selection.type === "dataConnectionAgent") {
    return businessCapabilitiesForToolbox(runtime, stringArrayField(selection.payload, "capabilities"));
  }
  if (selection.type === "dataConnectionWebhook") {
    const actionTypes = stringArrayField(selection.payload, "actionTypes");
    return uniqueCapabilities(actionTypes.flatMap((actionTypeId) => businessCapabilitiesForActionType(runtime, actionTypeId)));
  }
  if (selection.type === "marketplaceProduct") {
    const capabilityIds = new Set(stringArrayField(selection.payload, "capabilityIds"));
    return capabilityList(runtime).filter((capability) => capabilityIds.has(capability.id));
  }
  if (selection.type === "platformApplication") {
    const objectTypeIds = [
      ...stringArrayField(selection.payload, "objectTypeIds"),
      ...nestedStringArrayField(selection.payload, "references", "ontologyObjectTypes")
    ];
    const actionTypeIds = [
      ...stringArrayField(selection.payload, "actionTypeIds"),
      ...nestedStringArrayField(selection.payload, "references", "actionTypes")
    ];
    const toolNames = [
      ...stringArrayField(selection.payload, "toolNames"),
      ...nestedStringArrayField(selection.payload, "references", "tools")
    ];
    return uniqueCapabilities([
      ...objectTypeIds.flatMap((objectTypeId) => businessCapabilitiesForObjectType(runtime, objectTypeId)),
      ...actionTypeIds.flatMap((actionTypeId) => businessCapabilitiesForActionType(runtime, actionTypeId)),
      ...businessCapabilitiesForTool(runtime, toolNames)
    ]);
  }
  return [];
}

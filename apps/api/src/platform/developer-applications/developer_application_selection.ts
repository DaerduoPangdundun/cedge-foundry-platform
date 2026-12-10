import { DEVELOPER_APPLICATION_RESOURCE_LIMIT, type DeveloperApplicationResourceSelection, type PlatformSdkOperationId } from "#shared/developer-applications";
import { DeveloperApplicationError } from "./developer_application_error.js";
import { normalizeResourceAliases } from "./developer_application_resource_aliases.js";
import { normalizeOperationBindings } from "./developer_application_operation_bindings.js";

/** Selection normalization remains independent of token, storage and SDK generation lifecycles. */
const ALL_PLATFORM_OPERATIONS: PlatformSdkOperationId[] = [
  "objects.query",
  "objects.read",
  "objects.traverse",
  "actions.validate",
  "actions.propose",
  "logic.run",
];

export function normalizeSelection(
  value: Partial<DeveloperApplicationResourceSelection> | undefined,
): DeveloperApplicationResourceSelection {
  const operations = normalizeSelectionStrings(value?.platformOperations).filter(
    (operation): operation is PlatformSdkOperationId =>
      ALL_PLATFORM_OPERATIONS.includes(operation as PlatformSdkOperationId),
  );
  return {
    scope: "project",
    objectTypeIds: normalizeSelectionStrings(value?.objectTypeIds),
    interfaceTypeIds: normalizeSelectionStrings(value?.interfaceTypeIds),
    linkTypeIds: normalizeSelectionStrings(value?.linkTypeIds),
    actionTypeIds: normalizeSelectionStrings(value?.actionTypeIds),
    logicFunctionIds: normalizeSelectionStrings(value?.logicFunctionIds),
    platformOperations: operations,
    ...(value?.operationBindings !== undefined ? { operationBindings: normalizeOperationBindings(value.operationBindings) } : {}),
    ...(value?.resourceAliases ? { resourceAliases: normalizeResourceAliases(value) } : {}),
  };
}

export function emptySelection(): DeveloperApplicationResourceSelection {
  return normalizeSelection(undefined);
}

export function assertSelectionWithinLimit(
  selection: DeveloperApplicationResourceSelection,
): void {
  const count =
    selection.objectTypeIds.length +
    selection.interfaceTypeIds.length +
    selection.linkTypeIds.length +
    selection.actionTypeIds.length +
    selection.logicFunctionIds.length + (selection.operationBindings?.length ?? 0);
  if (count <= DEVELOPER_APPLICATION_RESOURCE_LIMIT) return;
  throw new DeveloperApplicationError(
    `A Developer Application can select at most ${DEVELOPER_APPLICATION_RESOURCE_LIMIT} Ontology resources.`,
    400,
    "RESOURCE_SELECTION_LIMIT_EXCEEDED",
    { count, limit: DEVELOPER_APPLICATION_RESOURCE_LIMIT },
  );
}

export function normalizeSelectionStrings(value: unknown): string[] {
  return Array.isArray(value) ? [...new Set(value.filter((item): item is string => typeof item === "string" && item.trim().length > 0)
    .map(item => item.trim()))].sort() : [];
}

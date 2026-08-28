import type { DataConnectionRegistryResponse } from "#shared/data-connection";
import type { ActionDataConnectionExecutorBinding } from "#shared/actions";
import type { ActionType } from "../../../shared/types";
import { actionTypeRevisionPayload } from "./ActionTypeRevisionModel";

export interface ActionTypeExecutionOperation {
  action: "create" | "update" | "delete" | "create_link" | "delete_link";
  recordIdParameterId?: string;
  recordIdParameterIds?: string[];
  createdObjectTypeId?: string;
  interfaceId?: string;
  dynamicInterface?: true;
  multiRecord?: true;
}

export interface ActionTypeExecutionSourceOption {
  sourceId: string;
  sourceName: string;
  sourceTypeId: string;
  sourceTypeName: string;
  objectRef: string;
}

export function actionTypeExecutionOperation(
  actionType: ActionType
): ActionTypeExecutionOperation | null {
  const materialEffects = (actionType.effects ?? []).filter((effect) =>
    effect.kind !== "webhook" && effect.kind !== "notify" && effect.kind !== "schedule"
  );
  const effect = materialEffects[0];
  if (
    materialEffects.length === 1
    && effect?.interface
    && (
      effect.interface.operation === "create"
      || effect.interface.operation === "update"
      || effect.interface.operation === "delete"
      || effect.interface.operation === "create_link"
      || effect.interface.operation === "delete_link"
    )
  ) {
    return {
      action: effect.interface.operation,
      interfaceId: effect.interface.interfaceId,
      dynamicInterface: true
    };
  }
  const objectEffects = materialEffects.filter((candidate) =>
    candidate.kind === "create" || candidate.kind === "update"
  );
  if (!objectEffects.length || objectEffects.length !== materialEffects.length) return null;
  if (objectEffects.some((candidate) => candidate.kind !== objectEffects[0]!.kind)) return null;
  const objectKind = objectEffects[0]!.kind as "create" | "update";
  if (objectKind === "create" && objectEffects.some((candidate) => candidate.target !== objectEffects[0]!.target)) {
    return null;
  }
  if (objectKind === "update") {
    const recordIdParameterIds = objectEffects.flatMap((candidate) =>
      candidate.objectParameterId ? [candidate.objectParameterId] : []
    );
    if (recordIdParameterIds.length !== objectEffects.length) return null;
    if (recordIdParameterIds.some((parameterId) =>
      !actionType.parameters?.some((parameter) => parameter.id === parameterId)
    )) {
      return null;
    }
    const uniqueRecordIdParameterIds = [...new Set(recordIdParameterIds)];
    return {
      action: "update",
      recordIdParameterId: uniqueRecordIdParameterIds[0],
      ...(uniqueRecordIdParameterIds.length > 1
        ? { recordIdParameterIds: uniqueRecordIdParameterIds, multiRecord: true as const }
        : {})
    };
  }
  return {
    action: "create",
    createdObjectTypeId: objectEffects[0]!.target,
    ...(objectEffects.length > 1 ? { multiRecord: true as const } : {})
  };
}

export function actionTypeExecutionSourceOptions(
  registry: DataConnectionRegistryResponse
): ActionTypeExecutionSourceOption[] {
  const sourceTypes = new Map(
    (registry.sourceTypes ?? [])
      .filter((sourceType) => sourceType.capabilities.includes("governed_writeback"))
      .map((sourceType) => [sourceType.id, sourceType])
  );
  return registry.sources
    .filter((source) => source.status === "ready" && sourceTypes.has(source.kind))
    .flatMap((source) => {
      const sourceType = sourceTypes.get(source.kind)!;
      return (source.objectRefs ?? [])
        .filter((objectRef) => objectRef.trim())
        .map((objectRef) => ({
          sourceId: source.id,
          sourceName: source.name,
          sourceTypeId: sourceType.id,
          sourceTypeName: sourceType.name,
          objectRef
        }));
    })
    .sort((left, right) =>
      `${left.sourceName}\u0000${left.objectRef}`.localeCompare(`${right.sourceName}\u0000${right.objectRef}`)
    );
}

export function actionTypeExecutionBindingKey(
  binding: Pick<ActionDataConnectionExecutorBinding, "sourceId" | "objectRef">
): string {
  return `${binding.sourceId}\u0000${binding.objectRef}`;
}

export function actionTypeExecutionBindingRevisionPayload(
  actionType: ActionType,
  source?: ActionTypeExecutionSourceOption,
  expectedRevisionParameterId?: string,
  expectedRevisionParameterIdsByObjectParameterId?: Record<string, string>
): Record<string, unknown> {
  const operation = actionTypeExecutionOperation(actionType);
  if (!operation) {
    throw new Error("Action execution requires exactly one valid create or update object rule.");
  }
  if (operation.dynamicInterface) {
    return {
      ...actionTypeRevisionPayload(actionType),
      executionMode: "executor_v0",
      approvalRequired: true,
      executor: {
        name: "interface_data_connection_writeback",
        supported: true,
        notes: actionType.executor?.notes ?? []
      }
    };
  }
  if (!source) {
    throw new Error("Object Action execution requires a governed Data Connection source.");
  }
  const normalizedRevisionParameterId = expectedRevisionParameterId?.trim();
  const normalizedRevisionParameterMap = Object.fromEntries(
    Object.entries(expectedRevisionParameterIdsByObjectParameterId ?? {}).flatMap(([objectParameterId, parameterId]) => {
      const normalizedObjectParameterId = objectParameterId.trim();
      const normalizedParameterId = parameterId.trim();
      return normalizedObjectParameterId && normalizedParameterId
        ? [[normalizedObjectParameterId, normalizedParameterId] as const]
        : [];
    })
  );
  if (
    normalizedRevisionParameterId
    && !actionType.parameters?.some((parameter) => parameter.id === normalizedRevisionParameterId)
  ) {
    throw new Error("Expected revision parameter is not part of the Action definition.");
  }
  const multiRecordObjectParameterIds = operation.recordIdParameterIds ?? [];
  if (operation.multiRecord && operation.action === "update" && normalizedRevisionParameterId) {
    throw new Error("Multi-record updates require one expected revision parameter per object parameter.");
  }
  if (!operation.multiRecord && Object.keys(normalizedRevisionParameterMap).length) {
    throw new Error("Per-object revision parameters are only valid for multi-record updates.");
  }
  if (Object.keys(normalizedRevisionParameterMap).some((objectParameterId) =>
    !multiRecordObjectParameterIds.includes(objectParameterId)
  )) {
    throw new Error("Expected revision mapping references an object parameter outside the update rules.");
  }
  if (Object.values(normalizedRevisionParameterMap).some((parameterId) =>
    !actionType.parameters?.some((parameter) => parameter.id === parameterId)
  )) {
    throw new Error("Expected revision mapping references a parameter outside the Action definition.");
  }
  if (
    Object.keys(normalizedRevisionParameterMap).length
    && multiRecordObjectParameterIds.some((objectParameterId) => !normalizedRevisionParameterMap[objectParameterId])
  ) {
    throw new Error("Expected revision mapping must cover every updated object parameter.");
  }
  return {
    ...actionTypeRevisionPayload(actionType),
    executionMode: "executor_v0",
    approvalRequired: true,
    executor: {
      name: "data_connection_writeback",
      supported: true,
      notes: actionType.executor?.notes ?? [],
      dataConnection: {
        sourceTypeId: source.sourceTypeId,
        sourceId: source.sourceId,
        objectRef: source.objectRef,
        action: operation.action,
        objectStorageVersion: "osv2",
        ...(operation.createdObjectTypeId
          ? { createdObjectTypeId: operation.createdObjectTypeId }
          : {}),
        ...(operation.recordIdParameterId
          ? { recordIdParameterId: operation.recordIdParameterId }
          : {}),
        ...(operation.action === "update" && normalizedRevisionParameterId
          ? { expectedRevisionParameterId: normalizedRevisionParameterId }
          : {}),
        ...(operation.action === "update" && Object.keys(normalizedRevisionParameterMap).length
          ? { expectedRevisionParameterIdsByObjectParameterId: normalizedRevisionParameterMap }
          : {}),
        ...(operation.multiRecord
          ? { multiRecordWriteMode: "partial_with_reconciliation" as const }
          : {})
      }
    }
  };
}

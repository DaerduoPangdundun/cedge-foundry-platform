import type { ActionTypeDefinition } from "#shared/actions";
import type {
  PlatformActionRegistryValidationField,
  PlatformActionRegistryValidationIssue
} from "./platform_action_registry_validation.js";

/** Validates the fixed Data Connection executor binding and every rule it owns. */
export function validatePlatformActionDataConnectionExecutor(
  actionType: ActionTypeDefinition
): PlatformActionRegistryValidationIssue[] {
  const issues: PlatformActionRegistryValidationIssue[] = [];
  const dataConnection = actionType.executor?.dataConnection;
  if (actionType.executor?.name === "data_connection_writeback" && !dataConnection) {
    issues.push(executorIssue(actionType, "executor", actionType.id, "data_connection_writeback executor requires an explicit dataConnection binding."));
  }
  if (!dataConnection) return issues;
  if (actionType.executor?.name !== "data_connection_writeback") {
    issues.push(executorIssue(actionType, "executor", actionType.id, "dataConnection binding requires executor name data_connection_writeback."));
  }
  if (actionType.executionMode !== "executor_v0" || actionType.executor?.supported !== true) {
    issues.push(executorIssue(actionType, "executor", actionType.id, "dataConnection binding requires a supported executor_v0 execution mode."));
  }
  if (!actionType.approvalRequired) {
    issues.push(executorIssue(actionType, "executor", actionType.id, "dataConnection writes must require approval."));
  }
  const writeEffects = actionType.effects.filter((effect) => effect.kind === "create" || effect.kind === "update");
  const unmanagedEffects = actionType.effects.filter((effect) =>
    effect.kind !== "create"
    && effect.kind !== "update"
    && effect.kind !== "webhook"
    && effect.kind !== "notify"
    && effect.kind !== "schedule"
  );
  if (!writeEffects.length || writeEffects.some((effect) => effect.kind !== dataConnection.action)) {
    issues.push(executorIssue(actionType, "executor", actionType.id, "dataConnection action must match every create or update effect."));
  }
  if (unmanagedEffects.length) {
    issues.push(executorIssue(
      actionType,
      "executor",
      unmanagedEffects[0]!.id,
      `dataConnection executor cannot manage rule ${unmanagedEffects[0]!.id}.`
    ));
  }
  const resolvedRecordCount = dataConnection.action === "update"
    ? new Set(writeEffects.map((effect) => effect.objectParameterId).filter(Boolean)).size
    : writeEffects.length;
  if (resolvedRecordCount > 1 && dataConnection.multiRecordWriteMode !== "partial_with_reconciliation") {
    issues.push(executorIssue(actionType, "executor", actionType.id, "multi-record Data Connection writes must declare partial_with_reconciliation."));
  }
  if (dataConnection.action === "update" && !dataConnection.recordIdParameterId) {
    issues.push(executorIssue(actionType, "executor", actionType.id, "dataConnection update requires recordIdParameterId."));
  }
  if (dataConnection.action === "update" && writeEffects.some((effect) => !effect.objectParameterId)) {
    issues.push(executorIssue(actionType, "executor", actionType.id, "every Data Connection update effect requires an object parameter."));
  }
  const updateObjectParameterIds = new Set(
    writeEffects.flatMap((effect) => effect.objectParameterId ? [effect.objectParameterId] : [])
  );
  const revisionParameterMap = dataConnection.expectedRevisionParameterIdsByObjectParameterId;
  if (resolvedRecordCount > 1 && dataConnection.expectedRevisionParameterId) {
    issues.push(executorIssue(
      actionType,
      "executor",
      dataConnection.expectedRevisionParameterId,
      "multi-record updates require revision parameters keyed by object parameter instead of one shared expectedRevisionParameterId."
    ));
  }
  if (resolvedRecordCount <= 1 && revisionParameterMap) {
    issues.push(executorIssue(actionType, "executor", actionType.id, "per-object revision parameter maps are only valid for multi-record updates."));
  }
  if (revisionParameterMap) {
    const configuredObjectParameterIds = Object.keys(revisionParameterMap);
    const unknownObjectParameterId = configuredObjectParameterIds.find((parameterId) =>
      !updateObjectParameterIds.has(parameterId)
    );
    if (unknownObjectParameterId) {
      issues.push(executorIssue(
        actionType,
        "parameters",
        unknownObjectParameterId,
        `dataConnection revision map references an object parameter not owned by an update rule: ${unknownObjectParameterId}`
      ));
    }
    const missingObjectParameterId = resolvedRecordCount > 1
      ? [...updateObjectParameterIds].find((parameterId) => !revisionParameterMap[parameterId])
      : undefined;
    if (missingObjectParameterId) {
      issues.push(executorIssue(
        actionType,
        "parameters",
        missingObjectParameterId,
        `dataConnection revision map must cover every updated object parameter: ${missingObjectParameterId}`
      ));
    }
  }
  if (dataConnection.action === "create" && (
    !dataConnection.createdObjectTypeId
    || writeEffects.some((effect) => effect.target !== dataConnection.createdObjectTypeId)
  )) {
    issues.push(executorIssue(actionType, "executor", actionType.id, "dataConnection create requires createdObjectTypeId matching its create effect target."));
  }
  if (dataConnection.objectStorageVersion !== "osv2") {
    issues.push(executorIssue(actionType, "executor", actionType.id, "dataConnection binding requires the current object storage."));
  }
  for (const parameterId of [
    dataConnection.recordIdParameterId,
    dataConnection.expectedRevisionParameterId,
    ...Object.values(revisionParameterMap ?? {})
  ].filter((value): value is string => Boolean(value))) {
    if (!actionType.parameters.some((parameter) => parameter.id === parameterId)) {
      issues.push(executorIssue(actionType, "parameters", parameterId, `dataConnection executor references unknown parameter: ${parameterId}`));
    }
  }
  return issues;
}

function executorIssue(
  actionType: ActionTypeDefinition,
  field: PlatformActionRegistryValidationField,
  value: string,
  message: string
): PlatformActionRegistryValidationIssue {
  return {
    severity: "error",
    field,
    value,
    actionTypeId: actionType.id,
    message: `ActionType ${actionType.id} ${message}`
  };
}

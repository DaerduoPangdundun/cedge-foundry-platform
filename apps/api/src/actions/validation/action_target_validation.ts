import type {
  ActionExecutionTarget,
  ActionTargetValidationField,
  ActionTargetValidationIssue,
  ActionTargetValidationResult,
  ActionTargetValidationSeverity,
  ActionTypeDefinition,
  ActionTypeValidationRequest
} from "#shared/actions";
import type {
  PlatformObjectService,
  PlatformObjectSetAccessRequest,
  PlatformObjectSetPrincipal
} from "../../core/runtime/platform_runtime_services.js";
import {
  freeTextExecutionTarget,
  loadSavedObjectSetTarget,
  savedObjectSetExecutionTarget,
  savedObjectSetTargetLabel,
  textValue,
  unavailableSavedObjectSetExecutionTarget
} from "../../platform/objects/access/object_set_target_validation.js";

interface ActionTargetValidationOptions {
  objects?: PlatformObjectService;
  access?: PlatformObjectSetAccessRequest;
  principal?: PlatformObjectSetPrincipal;
  requireSavedObjectSet?: boolean;
}

function pushIssue(
  issues: ActionTargetValidationIssue[],
  severity: ActionTargetValidationSeverity,
  field: ActionTargetValidationField,
  message: string,
  id?: string
): void {
  issues.push({ severity, field, message, ...(id ? { id } : {}) });
}

function actionAcceptsObjectType(actionType: ActionTypeDefinition, objectTypeId: string): boolean {
  return actionType.objectTypes.includes(objectTypeId)
    || actionType.ontology.primaryObjectType === objectTypeId
    || actionType.ontology.affectedObjectTypes.includes(objectTypeId)
    || actionType.ontology.effectObjectTypes.includes(objectTypeId);
}

function result(
  target: string,
  executionTarget: ActionExecutionTarget,
  issues: ActionTargetValidationIssue[]
): ActionTargetValidationResult {
  const errors = issues.filter((issue) => issue.severity === "error").length;
  const warnings = issues.filter((issue) => issue.severity === "warning").length;
  return {
    ok: errors === 0,
    generatedAt: new Date().toISOString(),
    target,
    executionTarget,
    summary: {
      targetKind: executionTarget.kind,
      savedObjectSetBound: executionTarget.kind === "saved_object_set",
      errors,
      warnings
    },
    issues
  };
}

export async function validateActionTarget(
  request: ActionTypeValidationRequest,
  actionType: ActionTypeDefinition,
  options: ActionTargetValidationOptions = {}
): Promise<ActionTargetValidationResult> {
  const issues: ActionTargetValidationIssue[] = [];
  const requestedTarget = textValue(request.target);
  const savedObjectSetId = textValue(request.savedObjectSetId);
  const requireSavedObjectSet = options.requireSavedObjectSet === true;

  if (savedObjectSetId) {
    const loaded = await loadSavedObjectSetTarget(options.objects, savedObjectSetId, options.access ?? options.principal);
    if (loaded.state === "unavailable") {
      pushIssue(
        issues,
        requireSavedObjectSet ? "error" : "warning",
        "savedObjectSet",
        "Saved ObjectSet existence could not be verified because core.objects is unavailable.",
        savedObjectSetId
      );
      return result(
        requestedTarget || savedObjectSetId,
        unavailableSavedObjectSetExecutionTarget(savedObjectSetId),
        issues
      );
    }

    if (loaded.state === "missing") {
      pushIssue(issues, "error", "savedObjectSet", "Saved ObjectSet reference was not found.", savedObjectSetId);
      return result(requestedTarget || savedObjectSetId, freeTextExecutionTarget(requestedTarget || savedObjectSetId), issues);
    }

    if (loaded.state === "denied") {
      pushIssue(
        issues,
        "error",
        "securityPolicy",
        loaded.access.reason ?? "Saved ObjectSet policy denied access for this action target.",
        savedObjectSetId
      );
      return result(requestedTarget || savedObjectSetId, freeTextExecutionTarget(requestedTarget || savedObjectSetId), issues);
    }

    const { objectSet: saved, records } = loaded;
    const declaredTypes = new Set([saved.objectTypeId, saved.query.objectTypeId, saved.derivation?.targetObjectTypeId]
      .filter((type): type is string => Boolean(type)));
    const observedTypes = new Set(records.map(record => record.objectTypeId));
    if (declaredTypes.size && (declaredTypes.size !== 1 || [...observedTypes].some(type => !declaredTypes.has(type)))) {
      pushIssue(issues, "error", "objectType", "Saved ObjectSet members conflict with its declared object type.", saved.objectSetId);
    } else if (!declaredTypes.size && (records.length === 0 || saved.objectIdsHasMore || saved.nextObjectIdsCursor
        || saved.objectIdsCursor || saved.objectIdsTotalMode === "lower_bound"
        || (saved.objectIdsTotal ?? saved.total) !== saved.total
        || new Set(records.map(record => JSON.stringify([record.objectTypeId, record.objectId]))).size !== saved.total)) {
      pushIssue(issues, "error", "objectType", "Action validation requires a declared object type or complete typed membership for the saved ObjectSet.", saved.objectSetId);
    }
    for (const objectTypeId of new Set([...declaredTypes, ...observedTypes])) {
      if (actionAcceptsObjectType(actionType, objectTypeId)) continue;
      pushIssue(
        issues,
        "error",
        "objectType",
        `Saved ObjectSet object type '${objectTypeId}' is not declared by action type '${actionType.id}'.`,
        saved.objectSetId
      );
    }

    const target = requestedTarget || savedObjectSetTargetLabel(saved);
    return result(target, savedObjectSetExecutionTarget(saved, records), issues);
  }

  const target = requestedTarget || actionType.ontology.primaryObjectType || actionType.id;
  // A Dataset create writes a new object, so there are no existing members to
  // select. Keep saved-set enforcement for updates, deletes, mixed effects,
  // custom executors and any explicitly supplied saved-set reference above.
  const createsNewDatasetObject = actionType.executionMode === "executor_v0"
    && actionType.executor?.supported === true
    && actionType.executor.name === "project_dataset_object_create"
    && actionType.effects.length === 1
    && actionType.effects[0]?.kind === "create"
    && !actionType.effects[0]?.interface
    && Boolean(actionType.ontology.primaryObjectType)
    && actionType.effects[0]?.target === actionType.ontology.primaryObjectType;
  if (createsNewDatasetObject) {
    if (requestedTarget && requestedTarget !== actionType.ontology.primaryObjectType) {
      pushIssue(issues, "error", "target", "Create target must match the declared object type.", actionType.id);
    }
    return result(target, freeTextExecutionTarget(target), issues);
  }
  if (actionType.ontology.primaryObjectType) {
    pushIssue(
      issues,
      requireSavedObjectSet ? "error" : "warning",
      "target",
      requireSavedObjectSet
        ? "Action validation must bind a saved backend ObjectSet for ontology-stable governed execution."
        : "Action validation is using a free-text target; bind a saved backend ObjectSet for ontology-stable governed execution.",
      actionType.id
    );
  }
  return result(target, freeTextExecutionTarget(target), issues);
}

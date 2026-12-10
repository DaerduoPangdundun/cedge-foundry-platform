import type {
  AiScenario,
  AiScenarioRunExecutionTarget,
  AiScenarioRunRequest,
  AiScenarioRunTargetValidationField,
  AiScenarioRunTargetValidationIssue,
  AiScenarioRunTargetValidationResult,
  AiScenarioRunTargetValidationSeverity
} from "#shared/ai";
import type {
  PlatformObjectService,
  PlatformObjectSetPrincipal
} from "../../core/runtime/platform_runtime_services.js";
import {
  freeTextExecutionTarget,
  loadSavedObjectSetTarget,
  savedObjectSetExecutionTarget,
  savedObjectSetTargetLabel,
  textValue,
  unavailableSavedObjectSetExecutionTarget
} from "../objects/access/object_set_target_validation.js";

interface ScenarioRunTargetValidationOptions {
  objects?: PlatformObjectService;
  principal?: PlatformObjectSetPrincipal;
  requireSavedObjectSet?: boolean;
}

function pushIssue(
  issues: AiScenarioRunTargetValidationIssue[],
  severity: AiScenarioRunTargetValidationSeverity,
  field: AiScenarioRunTargetValidationField,
  message: string,
  id?: string
): void {
  issues.push({ severity, field, message, ...(id ? { id } : {}) });
}

function scenarioAcceptsObjectType(scenario: AiScenario, objectTypeId: string): boolean {
  return scenario.ontology.primaryObjectType === objectTypeId
    || scenario.ontology.objectTypeIds.includes(objectTypeId);
}

function result(
  target: string,
  executionTarget: AiScenarioRunExecutionTarget,
  issues: AiScenarioRunTargetValidationIssue[]
): AiScenarioRunTargetValidationResult {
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

export async function validateAiScenarioRunTarget(
  request: AiScenarioRunRequest,
  scenario: AiScenario,
  options: ScenarioRunTargetValidationOptions = {}
): Promise<AiScenarioRunTargetValidationResult> {
  const issues: AiScenarioRunTargetValidationIssue[] = [];
  const requestedTarget = textValue(request.target);
  const savedObjectSetId = textValue(request.savedObjectSetId);
  const requireSavedObjectSet = options.requireSavedObjectSet === true;

  if (savedObjectSetId) {
    const loaded = await loadSavedObjectSetTarget(options.objects, savedObjectSetId, options.principal);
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
        loaded.access.reason ?? "Saved ObjectSet policy denied access for this scenario target.",
        savedObjectSetId
      );
      return result(requestedTarget || savedObjectSetId, freeTextExecutionTarget(requestedTarget || savedObjectSetId), issues);
    }

    const { objectSet: saved, records } = loaded;
    if (saved.objectTypeId && !scenarioAcceptsObjectType(scenario, saved.objectTypeId)) {
      pushIssue(
        issues,
        "error",
        "objectType",
        `Saved ObjectSet object type '${saved.objectTypeId}' is not declared by scenario '${scenario.id}'.`,
        saved.objectSetId
      );
    }

    const target = requestedTarget || savedObjectSetTargetLabel(saved);
    return result(target, savedObjectSetExecutionTarget(saved, records), issues);
  }

  const target = requestedTarget || scenario.ontology.primaryObjectType || scenario.id;
  if (scenario.ontology.primaryObjectType) {
    pushIssue(
      issues,
      requireSavedObjectSet ? "error" : "warning",
      "target",
      requireSavedObjectSet
        ? "Scenario run must bind a saved backend ObjectSet for ontology-stable execution."
        : "Scenario run is using a free-text target; bind a saved backend ObjectSet for ontology-stable execution.",
      scenario.id
    );
  }
  return result(target, freeTextExecutionTarget(target), issues);
}

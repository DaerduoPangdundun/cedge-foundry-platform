import type {
  ActionTypeRegistryResponse,
  ActionTypeId,
  ActionTypeValidationAuditRecord,
  ActionTypeValidationRequest
} from "#shared/actions";
import type { PlatformActionService } from "../../core/runtime/platform_runtime_services.js";
import { validatePlatformActionRegistry } from "../../actions/validation/platform_action_registry_validation.js";
import { createScopedActionService } from "../../actions/registry/service.js";
import {
  PlatformCoreServiceError,
  type PlatformCoreRuntimeServiceOptions
} from "./platform_core_runtime_model.js";
import { emptyPlatformCoreActionRegistry } from "./platform_core_runtime_registry.js";

export function createPlatformCoreActionService(options: PlatformCoreRuntimeServiceOptions): PlatformActionService {
  const registry = () => emptyPlatformCoreActionRegistry(options);
  const get = (actionTypeId: ActionTypeId) => {
    const action = registry().actionTypes.find((candidate) => candidate.id === actionTypeId);
    if (!action) {
      throw new PlatformCoreServiceError(`action type not installed: ${actionTypeId}`, 404);
    }
    return action;
  };
  return createScopedActionService({
    registry,
    validateRegistry: (registryOverride?: ActionTypeRegistryResponse) => validatePlatformActionRegistry(registryOverride ?? registry()),
    get,
    listValidations: async () => [],
    getValidation: async (_validationId: string): Promise<ActionTypeValidationAuditRecord> => {
      throw new PlatformCoreServiceError("action validation not found", 404);
    },
    validate: async (actionTypeId: ActionTypeId, request: ActionTypeValidationRequest) => {
      const action = get(actionTypeId);
      const missingParameters = action.parameters
        .filter((parameter) => parameter.required && !parameterValuePresent(request.parameters?.[parameter.id]))
        .map((parameter) => parameter.id);
      const missingEvidence = action.validationRules
        .flatMap((rule) => rule.requiredEvidence ?? [])
        .filter((evidenceId, index, values) => values.indexOf(evidenceId) === index)
        .filter((evidenceId) => !(request.evidenceRefs ?? []).includes(evidenceId) && !(request.evidencePackageRefs ?? []).includes(evidenceId));
      const blockedReasons = missingParameters.map((parameter) => `Missing required parameter: ${parameter}`);
      const generatedAt = new Date().toISOString();
      return {
        ok: blockedReasons.length === 0,
        kind: "action_type_validation",
        generatedAt,
        actionType: action,
        phase: request.phase ?? "proposal",
        target: request.target,
        executionTarget: request.executionTarget,
        targetValidation: request.targetValidation,
        evidencePackages: [],
        checks: [
          {
            id: `${action.id}.required_parameters`,
            status: missingParameters.length ? "blocked" : "ready",
            severity: action.riskLevel,
            message: missingParameters.length
              ? `Missing required parameters: ${missingParameters.join(", ")}`
              : "Required action parameters are present.",
            missingParameters,
            missingEvidence: []
          },
          {
            id: `${action.id}.required_evidence`,
            status: missingEvidence.length ? "warning" : "ready",
            severity: action.riskLevel,
            message: missingEvidence.length
              ? `Missing recommended evidence: ${missingEvidence.join(", ")}`
              : "Required proposal evidence is present or not required.",
            missingParameters: [],
            missingEvidence
          }
        ],
        missingParameters,
        missingEvidence,
        blockedReasons,
        warnings: [
          ...(missingEvidence.length ? missingEvidence.map((evidenceId) => `Missing recommended evidence: ${evidenceId}`) : []),
          ...(action.executionMode === "proposal_only" ? ["This action type is proposal-only; no real-write executor is attached."] : []),
          ...(action.executionMode === "executor_v0" && action.executor?.supported
            ? [`Executor ${action.executor.name} is attached; real writes still require approval and ${action.realWriteEnvironmentFlag}=true.`]
            : [])
        ],
        nextActions: blockedReasons.length
          ? ["Provide required action parameters before creating or approving the proposal."]
          : ["Review the governed proposal and approval policy before any real Windchill mutation."]
      };
    }
  }, options.actionRuntimeAuthority);
}

function parameterValuePresent(value: unknown): boolean {
  if (value === undefined || value === null) return false;
  if (typeof value === "string") return value.trim() !== "";
  if (Array.isArray(value)) return value.length > 0;
  return true;
}

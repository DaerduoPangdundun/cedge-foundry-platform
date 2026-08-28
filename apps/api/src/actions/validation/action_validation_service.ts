import type {
  ActionExecutionTarget,
  ActionTargetValidationResult,
  ActionTypeDefinition,
  ActionTypeId,
  ActionTypeValidationRequest,
  ActionTypeValidationResponse,
  ActionValidationPhase,
  WriteOperation
} from "#shared/actions";
import { validateActionTarget } from "./action_target_validation.js";
import { evaluateActionSubmissionCriteria } from "./action_submission_criteria.js";
import type {
  PlatformObjectService,
  PlatformObjectSetPrincipal
} from "../../core/runtime/platform_runtime_services.js";
import type { SavedObjectSetTargetPolicy } from "../../core/runtime/runtime_env.js";

export class ActionValidationRequestError extends Error {
  readonly status = 400;
}

export type ActionTypeValidationServiceInput = {
  actionTypeId: ActionTypeId;
  actions: ActionValidationActionService;
  objects?: PlatformObjectService;
  principal?: PlatformObjectSetPrincipal;
  request: ActionTypeValidationRequest;
  targetPolicy: SavedObjectSetTargetPolicy;
};

export type ActionValidationActionService = {
  get(actionTypeId: ActionTypeId): ActionTypeDefinition;
  validate(actionTypeId: ActionTypeId, request: ActionTypeValidationRequest): Promise<ActionTypeValidationResponse>;
};

export type ActionTypeValidationServiceResult =
  | { status: 200; body: ActionTypeValidationResponse & { targetPolicy: SavedObjectSetTargetPolicy } }
  | { status: 422; body: { error: string; targetValidation: ActionTargetValidationResult; targetPolicy: SavedObjectSetTargetPolicy } };

type ObjectRecord = Record<string, unknown>;

const writeOperations = new Set<WriteOperation>([
  "create_document",
  "update_document",
  "delete_document",
  "create_part",
  "delete_part",
  "update_bom",
  "import_content",
  "create_capa",
  "unknown"
]);
const validationPhases = new Set<ActionValidationPhase>(["proposal", "approval", "dry_run", "execute"]);

export function readActionTypeValidationRequest(input: unknown): ActionTypeValidationRequest {
  const body = objectRecord(input, "request body");
  return {
    operation: optionalEnum(body.operation, writeOperations, "operation"),
    actionTypeId: optionalString(body.actionTypeId, "actionTypeId") as ActionTypeId | undefined,
    target: optionalString(body.target, "target"),
    savedObjectSetId: optionalString(body.savedObjectSetId, "savedObjectSetId"),
    executionTarget: optionalObject(body.executionTarget, "executionTarget") as ActionExecutionTarget | undefined,
    targetValidation: optionalObject(body.targetValidation, "targetValidation") as ActionTargetValidationResult | undefined,
    parameters: optionalObject(body.parameters, "parameters"),
    evidenceRefs: optionalStringArray(body.evidenceRefs, "evidenceRefs"),
    evidencePackageRefs: optionalStringArray(body.evidencePackageRefs, "evidencePackageRefs"),
    objectMarkings: optionalStringArray(body.objectMarkings, "objectMarkings"),
    phase: optionalEnum(body.phase, validationPhases, "phase")
  };
}

export async function validateActionTypeRequest({
  actionTypeId,
  actions,
  objects,
  principal,
  request,
  targetPolicy
}: ActionTypeValidationServiceInput): Promise<ActionTypeValidationServiceResult> {
  const actionType = actions.get(actionTypeId);
  const targetValidation = await validateActionTarget(request, actionType, {
    objects,
    principal,
    requireSavedObjectSet: targetPolicy.requireSavedObjectSet
  });

  if (!targetValidation.ok) {
    return {
      status: 422,
      body: { error: "invalid action target", targetValidation, targetPolicy }
    };
  }

  const validation = await actions.validate(actionTypeId, {
    ...request,
    target: targetValidation.target,
    executionTarget: targetValidation.executionTarget,
    targetValidation
  });
  const submissionCriteria = evaluateActionSubmissionCriteria({
    criteria: actionType.submissionCriteria,
    parameters: request.parameters,
    principal,
    executionContext: { ontologyScenario: false }
  });
  const governedValidation = submissionCriteria.ok
    ? validation
    : {
        ...validation,
        ok: false,
        checks: [
          ...validation.checks,
          {
            id: "submission_criteria",
            status: "blocked" as const,
            severity: actionType.riskLevel,
            message: submissionCriteria.message ?? "Action submission criteria were not met.",
            missingParameters: [],
            missingEvidence: []
          }
        ],
        blockedReasons: [
          ...validation.blockedReasons,
          submissionCriteria.message ?? "Action submission criteria were not met."
        ],
        nextActions: [
          ...validation.nextActions,
          "Correct the submitted values or use an authorized user before retrying."
        ]
      };
  return {
    status: 200,
    body: {
      ...governedValidation,
      executionTarget: governedValidation.executionTarget ?? targetValidation.executionTarget,
      targetValidation: governedValidation.targetValidation ?? targetValidation,
      targetPolicy
    }
  };
}

function objectRecord(value: unknown, field: string): ObjectRecord {
  if (value === undefined || value === null) return {};
  if (typeof value !== "object" || Array.isArray(value)) {
    throw new ActionValidationRequestError(`${field} must be an object.`);
  }
  return value as ObjectRecord;
}

function optionalObject(value: unknown, field: string): ObjectRecord | undefined {
  if (value === undefined) return undefined;
  return objectRecord(value, field);
}

function optionalString(value: unknown, field: string): string | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== "string") throw new ActionValidationRequestError(`${field} must be a string.`);
  return value;
}

function optionalStringArray(value: unknown, field: string): string[] | undefined {
  if (value === undefined) return undefined;
  if (!Array.isArray(value) || value.some((item) => typeof item !== "string")) {
    throw new ActionValidationRequestError(`${field} must be an array of strings.`);
  }
  return value;
}

function optionalEnum<T extends string>(value: unknown, values: Set<T>, field: string): T | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== "string" || !values.has(value as T)) {
    throw new ActionValidationRequestError(`${field} has an unsupported value.`);
  }
  return value as T;
}

import type {
  ActionTargetValidationResult,
  ActionTypeDefinition,
  ActionTypeId,
  WriteProposalRequest
} from "#shared/actions";
import {
  actionParameterIsTimestamp,
  isCanonicalActionTimestamp,
  actionParameterOverrideConditions,
  actionSubmissionCriteriaConditions
} from "#shared/actions";
import { validateActionTarget } from "../validation/action_target_validation.js";
import {
  evaluateActionParameterOverride,
  evaluateActionSubmissionCriteria
} from "../validation/action_submission_criteria.js";
import { validateActionParameterDropdownSelection } from "../validation/action_parameter_dropdown.js";
import type {
  PlatformActionService,
  PlatformObjectService,
  PlatformObjectSetAccessRequest,
  PlatformObjectSetPrincipal,
  PlatformOntologyService,
  PlatformSimulationService,
  SimulationProjectContext
} from "../../core/runtime/platform_runtime_services.js";
import { savedObjectSetTargetPolicy, type SavedObjectSetTargetPolicy } from "../../core/runtime/runtime_env.js";
import type { ActionAttachmentService } from "../attachments/action_attachment_service.js";
import type { ActionMediaService } from "../attachments/action_media_service.js";
import { resolveActionInterfaceSubmission } from "../validation/action_interface_submission_resolver.js";
import { actionRuleEditSequenceError } from "../validation/action_rule_edit_sequence_validation.js";
import {
  actionReadSecurityBlockers,
  actionSecurityBoundaryConfigured,
  actionSecurityEvidence
} from "../execution/action_security_authorization.js";

export type GovernedWriteProposalPreparationContext = {
  actions?: Pick<PlatformActionService, "get">;
  objects?: PlatformObjectService;
  access?: PlatformObjectSetAccessRequest;
  principal?: PlatformObjectSetPrincipal;
  simulation?: Pick<PlatformSimulationService, "getRun" | "proposalEvidence">;
  simulationScope?: SimulationProjectContext;
  targetPolicy?: SavedObjectSetTargetPolicy;
  actionType?: ActionTypeDefinition;
  attachments?: ActionAttachmentService;
  media?: ActionMediaService;
  ontology?: Pick<PlatformOntologyService, "registry">;
};

export type GovernedWriteProposalPreparationErrorBody = {
  error: string;
  simulationEvidenceValidation?: {
    blockers: string[];
  };
  targetPolicy: SavedObjectSetTargetPolicy;
  targetValidation?: ActionTargetValidationResult;
};

export type GovernedWriteProposalPreparationResult =
  | {
      ok: true;
      request: WriteProposalRequest;
      attachmentIds?: string[];
      mediaUploadIds?: string[];
    }
  | { ok: false; status: 400 | 422 | 501; body: GovernedWriteProposalPreparationErrorBody };

type GovernedWriteProposalPreparationErrorResult =
  Extract<GovernedWriteProposalPreparationResult, { ok: false }>;

type ProposalTargetValidationResult =
  | { kind: "validated"; targetValidation: ActionTargetValidationResult }
  | GovernedWriteProposalPreparationErrorResult;

const ACTION_PRIMITIVE_LIST_MAX = 10_000;
const ACTION_OBJECT_REFERENCE_LIST_MAX = 1_000;
const ACTION_SUBMISSION_CRITERIA_LIST_MAX = 1_000;
const ACTION_EDITED_OBJECTS_MAX = 10_000;

function isActionTypeId(value: unknown): value is ActionTypeId {
  return typeof value === "string" && value.trim() !== "" && value !== "unknown";
}

function unsupportedTargetValidation(
  targetPolicy: SavedObjectSetTargetPolicy
): GovernedWriteProposalPreparationErrorResult {
  return {
    ok: false,
    status: 501,
    body: { error: "action target validation is not supported by this runtime", targetPolicy }
  };
}

function missingOperation(
  targetPolicy: SavedObjectSetTargetPolicy,
  error: string
): GovernedWriteProposalPreparationErrorResult {
  return {
    ok: false,
    status: 400,
    body: { error, targetPolicy }
  };
}

async function validateProposalTarget(
  request: WriteProposalRequest,
  context: GovernedWriteProposalPreparationContext,
  targetPolicy: SavedObjectSetTargetPolicy
): Promise<ProposalTargetValidationResult> {
  if (!context.actions) {
    return unsupportedTargetValidation(targetPolicy);
  }
  const actionTypeId = request.actionTypeId ?? request.operation;
  if (!isActionTypeId(actionTypeId)) {
    return missingOperation(
      targetPolicy,
      request.savedObjectSetId
        ? "operation is required when savedObjectSetId is provided"
        : "operation is required when saved ObjectSet targets are required"
    );
  }
  return {
    kind: "validated",
    targetValidation: await validateActionTarget({
      operation: request.operation ?? "unknown",
      actionTypeId,
      target: request.target,
      savedObjectSetId: request.savedObjectSetId,
      parameters: request.parameters,
      phase: "proposal"
    }, context.actionType ?? context.actions.get(actionTypeId), {
      objects: context.objects,
      access: context.access,
      principal: context.principal,
      requireSavedObjectSet: targetPolicy.requireSavedObjectSet
    })
  };
}

export async function prepareGovernedWriteProposalRequest(
  request: WriteProposalRequest,
  context: GovernedWriteProposalPreparationContext
): Promise<GovernedWriteProposalPreparationResult> {
  const configuredTargetPolicy = context.targetPolicy ?? savedObjectSetTargetPolicy();
  const actionTypeId = request.actionTypeId ?? request.operation;
  const actionType = context.actionType
    ?? (context.actions && isActionTypeId(actionTypeId) ? context.actions.get(actionTypeId) : undefined);
  const targetPolicy = proposalOnlyTargetPolicy(actionType, configuredTargetPolicy);
  const simulationEvidenceValidation = await validateSimulationEvidence(request, context, targetPolicy);
  if (simulationEvidenceValidation) return simulationEvidenceValidation;
  const normalized = await governedActionRequestWithDefaults(request, actionType, context);
  if (!normalized.ok) {
    return {
      ok: false,
      status: normalized.status,
      body: { error: normalized.error, targetPolicy }
    };
  }
  const overrideConditionParameters = await authoritativeActionSubmissionParameters(
    normalized.request.parameters,
    actionType,
    context
  );
  if (!overrideConditionParameters.ok) {
    return {
      ok: false,
      status: overrideConditionParameters.status,
      body: { error: overrideConditionParameters.error, targetPolicy }
    };
  }
  const overridden = await governedActionRequestWithOverrides(
    normalized.request,
    actionType,
    overrideConditionParameters.parameters,
    context,
    request.parameters
  );
  if (!overridden.ok) {
    return {
      ok: false,
      status: overridden.status,
      body: { error: overridden.error, targetPolicy }
    };
  }
  let normalizedRequest = overridden.request;
  let attachmentIds: string[] = [];
  let mediaUploadIds: string[] = [];
  if (actionType?.parameters.some((parameter) => parameter.type === "attachment")) {
    const attachmentScope = governedAttachmentScope(normalizedRequest, actionType, context);
    if (!context.attachments || !attachmentScope) {
      return {
        ok: false,
        status: 501,
        body: { error: "Action attachment storage is unavailable for this governed tenant scope.", targetPolicy }
      };
    }
    const attachments = await context.attachments.validateAndNormalizeParameters(
      actionType,
      normalizedRequest.parameters,
      attachmentScope
    );
    if (!attachments.ok) {
      return {
        ok: false,
        status: 422,
        body: { error: attachments.error, targetPolicy }
      };
    }
    attachmentIds = attachments.attachmentIds;
    normalizedRequest = { ...normalizedRequest, parameters: attachments.parameters };
  }
  if (actionType?.parameters.some((parameter) => parameter.type === "media_reference")) {
    const mediaScope = governedAttachmentScope(normalizedRequest, actionType, context);
    if (!context.media || !mediaScope) {
      return {
        ok: false,
        status: 501,
        body: { error: "Action media staging is unavailable for this governed tenant scope.", targetPolicy }
      };
    }
    const media = await context.media.validateAndNormalizeParameters(
      actionType,
      normalizedRequest.parameters,
      mediaScope
    );
    if (!media.ok) {
      return {
        ok: false,
        status: 422,
        body: { error: media.error, targetPolicy }
      };
    }
    mediaUploadIds = media.mediaUploadIds;
    normalizedRequest = { ...normalizedRequest, parameters: media.parameters };
  }
  if (actionType?.effects.some((effect) => effect.interface)) {
    const resolved = await resolveActionInterfaceSubmission(
      normalizedRequest,
      actionType,
      context
    );
    if (!resolved.ok) {
      return {
        ok: false,
        status: resolved.status,
        body: { error: resolved.error, targetPolicy }
      };
    }
    normalizedRequest = resolved.request;
  }
  const ruleSequenceError = actionRuleEditSequenceError(
    actionType,
    normalizedRequest,
    actionType && context.ontology
      ? context.ontology.registry({
          scope: "project",
          projectId: normalizedRequest.projectId ?? actionType.projectId ?? actionType.projectBinding?.projectId,
          resourceId: normalizedRequest.resourceId ?? actionType.resourceId ?? actionType.projectBinding?.resourceId,
          resourceType: normalizedRequest.resourceType ?? actionType.resourceType ?? actionType.projectBinding?.resourceType
        })
      : undefined
  );
  if (ruleSequenceError) {
    return {
      ok: false,
      status: 422,
      body: { error: ruleSequenceError, targetPolicy }
    };
  }
  const parameterError = actionParameterValidationError(
    actionType,
    normalizedRequest.parameters,
    overridden.effectiveParameters
  );
  if (parameterError) {
    return {
      ok: false,
      status: 422,
      body: { error: parameterError, targetPolicy }
    };
  }
  if (actionType) {
    for (const parameter of overridden.effectiveParameters) {
      const dropdownValidation = await validateActionParameterDropdownSelection(
        actionType,
        parameter,
        normalizedRequest.parameters ?? {},
        context
      );
      if (!dropdownValidation.ok) {
        return {
          ok: false,
          status: dropdownValidation.status === 501 ? 501 : 422,
          body: { error: dropdownValidation.error, targetPolicy }
        };
      }
    }
  }
  const objectWriteAuthorization = await authorizeActionObjectAndPropertyWrites(
    actionType,
    normalizedRequest,
    context
  );
  if (!objectWriteAuthorization.ok) {
    return {
      ok: false,
      status: objectWriteAuthorization.status,
      body: { error: objectWriteAuthorization.error, targetPolicy }
    };
  }
  const criteriaParameters = await authoritativeActionSubmissionParameters(
    normalizedRequest.parameters,
    actionType,
    context
  );
  if (!criteriaParameters.ok) {
    return {
      ok: false,
      status: criteriaParameters.status,
      body: { error: criteriaParameters.error, targetPolicy }
    };
  }
  const submissionCriteria = evaluateActionSubmissionCriteria({
    criteria: actionType?.submissionCriteria,
    parameters: criteriaParameters.parameters,
    principal: context.principal,
    organizationId: normalizedRequest.organizationId ?? context.access?.organizationId,
    executionContext: { ontologyScenario: Boolean(normalizedRequest.simulationEvidence) }
  });
  if (!submissionCriteria.ok) {
    return {
      ok: false,
      status: 422,
      body: {
        error: submissionCriteria.message ?? "Action submission criteria were not met.",
        targetPolicy
      }
    };
  }
  const shouldValidateTarget = Boolean(request.savedObjectSetId) || targetPolicy.requireSavedObjectSet;
  if (!shouldValidateTarget) {
    return {
      ok: true,
      request: normalizedRequest,
      ...(attachmentIds.length ? { attachmentIds } : {}),
      ...(mediaUploadIds.length ? { mediaUploadIds } : {})
    };
  }

  const validationResult = await validateProposalTarget(normalizedRequest, context, targetPolicy);
  if (!("kind" in validationResult)) {
    return validationResult;
  }
  const { targetValidation } = validationResult;
  if (!targetValidation.ok) {
    return {
      ok: false,
      status: 422,
      body: { error: "invalid write proposal target", targetValidation, targetPolicy }
    };
  }
  if (targetValidation.executionTarget.kind === "saved_object_set"
    && targetValidation.executionTarget.total > ACTION_EDITED_OBJECTS_MAX) {
    return {
      ok: false,
      status: 422,
      body: {
        error: `Action target exceeds the ${ACTION_EDITED_OBJECTS_MAX.toLocaleString("en-US")} object submission limit.`,
        targetValidation,
        targetPolicy
      }
    };
  }

  if (!normalizedRequest.savedObjectSetId) {
    return {
      ok: true,
      request: normalizedRequest,
      ...(attachmentIds.length ? { attachmentIds } : {}),
      ...(mediaUploadIds.length ? { mediaUploadIds } : {})
    };
  }

  return {
    ok: true,
    ...(attachmentIds.length ? { attachmentIds } : {}),
    ...(mediaUploadIds.length ? { mediaUploadIds } : {}),
    request: {
      ...normalizedRequest,
      target: targetValidation.target,
      executionTarget: targetValidation.executionTarget,
      targetValidation
    }
  };
}

function proposalOnlyTargetPolicy(
  actionType: ActionTypeDefinition | undefined,
  configured: SavedObjectSetTargetPolicy
): SavedObjectSetTargetPolicy {
  if (actionType?.executionMode !== "proposal_only"
    || actionType.executor?.supported !== false
    || actionType.effects.length > 0) {
    return configured;
  }
  return {
    ...configured,
    requireSavedObjectSet: false,
    source: "proposal_only"
  };
}

async function authorizeActionObjectAndPropertyWrites(
  actionType: ActionTypeDefinition | undefined,
  request: WriteProposalRequest,
  context: Pick<GovernedWriteProposalPreparationContext, "objects" | "access" | "ontology">
): Promise<{ ok: true } | { ok: false; status: 422 | 501; error: string }> {
  if (!actionType) return { ok: true };
  const readBoundary = actionType.authorization?.accessConstraints?.read;
  const readBoundaryConfigured = actionSecurityBoundaryConfigured(readBoundary);
  const objectParameters = actionType.parameters.filter((parameter) =>
    parameter.type === "object_ref" || parameter.type === "interface_ref"
  );
  const submitted = request.parameters ?? {};
  const submittedReferences = objectParameters.flatMap((parameter) => {
    const value = submitted[parameter.id];
    if (value === undefined || value === null || value === "") return [];
    const reference = submissionObjectReference(value, parameter.objectType);
    return [{ parameter, reference }];
  });
  const requiresObjectReads = submittedReferences.length > 0 || Boolean(request.savedObjectSetId);
  if (requiresObjectReads && !context.objects) {
    return {
      ok: false,
      status: 501,
      error: "authoritative object authorization is unavailable for Action writes"
    };
  }
  if (requiresObjectReads && readBoundaryConfigured && !context.ontology) {
    return {
      ok: false,
      status: 501,
      error: "authoritative Ontology security metadata is unavailable for the Action read boundary"
    };
  }
  const ontology = readBoundaryConfigured
    ? context.ontology!.registry({
        scope: "project",
        projectId: request.projectId ?? actionType.projectId ?? actionType.projectBinding?.projectId,
        resourceId: request.resourceId ?? actionType.resourceId ?? actionType.projectBinding?.resourceId,
        resourceType: request.resourceType ?? actionType.resourceType ?? actionType.projectBinding?.resourceType
      })
    : undefined;
  const objectTypes = new Map((ontology?.objectTypes ?? []).map((objectType) => [objectType.id, objectType]));

  const recordsByParameter = new Map<string, Awaited<ReturnType<PlatformObjectService["get"]>>>();
  for (const { parameter, reference } of submittedReferences) {
    if (!reference) {
      return {
        ok: false,
        status: 422,
        error: `Action object parameter '${parameter.id}' is missing a valid object reference`
      };
    }
    if (parameter.objectType && reference.objectTypeId !== parameter.objectType) {
      return {
        ok: false,
        status: 422,
        error: `Action object parameter '${parameter.id}' must reference '${parameter.objectType}'`
      };
    }
    const record = await context.objects!.get(reference.objectTypeId, reference.objectId, context.access);
    if (!record) {
      return {
        ok: false,
        status: 422,
        error: `Action object parameter '${parameter.id}' is not visible to the current principal`
      };
    }
    const readBlockers = actionReadSecurityBlockers(
      readBoundary,
      actionSecurityEvidence(objectTypes.get(reference.objectTypeId), record.security),
      `Action object parameter '${parameter.id}'`
    );
    if (readBlockers.length) {
      return { ok: false, status: 422, error: readBlockers.join(" ") };
    }
    recordsByParameter.set(parameter.id, record);
  }

  for (const effect of actionType.effects) {
    const interfaceUpdate = effect.interface?.operation === "update";
    if (!interfaceUpdate && effect.kind !== "update" && effect.kind !== "delete") continue;
    const parameterId = (interfaceUpdate ? effect.interface?.interfaceReferenceParameterId : effect.objectParameterId)?.trim();
    if (!parameterId) continue;
    const record = recordsByParameter.get(parameterId);
    if (!record) continue;
    const redacted = new Set(record.security?.redactedPropertyIds ?? []);
    const propertyIds = interfaceUpdate
      ? request.interfaceResolutions?.find((resolution) => resolution.effectId === effect.id)?.propertyMappings
        .map((mapping) => mapping.objectPropertyId) ?? []
      : (effect.propertyMappings ?? []).map((mapping) => mapping.propertyId);
    const deniedProperty = propertyIds.find((propertyId) => redacted.has(propertyId));
    if (deniedProperty) {
      return {
        ok: false,
        status: 422,
        error: `Action effect '${effect.id}' cannot write protected property '${deniedProperty}'`
      };
    }
  }

  if (request.savedObjectSetId && context.objects?.getSavedObjectSet) {
    const saved = await context.objects.getSavedObjectSet(request.savedObjectSetId, context.access);
    if (!saved || (saved.access && !saved.access.ok)) {
      return { ok: false, status: 422, error: "Action Saved ObjectSet target is not visible to the current principal" };
    }
    for (const record of saved.records) {
      const readBlockers = actionReadSecurityBlockers(
        readBoundary,
        actionSecurityEvidence(objectTypes.get(record.objectTypeId), record.security),
        `Action Saved ObjectSet member '${record.objectTypeId}/${record.objectId}'`
      );
      if (readBlockers.length) {
        return { ok: false, status: 422, error: readBlockers.join(" ") };
      }
    }
    const denied = saved.records.find((record) => {
      const redacted = new Set(record.security?.redactedPropertyIds ?? []);
      return actionType.effects.some((effect) =>
        effect.kind === "update"
        && (!effect.targetObjectTypeId || effect.targetObjectTypeId === record.objectTypeId)
        && (effect.propertyMappings ?? []).some((mapping) => redacted.has(mapping.propertyId))
      );
    });
    if (denied) {
      return {
        ok: false,
        status: 422,
        error: `Action Saved ObjectSet includes objects with protected write properties (${denied.objectTypeId}/${denied.objectId})`
      };
    }
  }
  return { ok: true };
}

function governedAttachmentScope(
  request: WriteProposalRequest,
  actionType: ActionTypeDefinition,
  context: GovernedWriteProposalPreparationContext
) {
  const organizationId = request.organizationId ?? context.access?.organizationId;
  const spaceId = request.spaceId ?? context.access?.spaceId;
  const projectId = request.projectId ?? actionType.projectId;
  const principalId = context.principal?.id;
  if (!organizationId || !spaceId || !projectId || !principalId) return undefined;
  return {
    actionTypeId: actionType.id,
    projectId,
    organizationId,
    spaceId,
    principalId
  };
}

function actionParameterValidationError(
  actionType: ActionTypeDefinition | undefined,
  parameters: Record<string, unknown> | undefined,
  effectiveParameters?: ActionTypeDefinition["parameters"]
): string | undefined {
  if (!actionType) return undefined;
  const criteriaParameterIds = new Set(
    actionSubmissionCriteriaConditions(actionType.submissionCriteria).flatMap((condition) =>
      [condition.left, condition.right].flatMap((value) =>
        value.source === "parameter" && value.parameterId ? [value.parameterId] : []
      )
    )
  );
  for (const parameter of effectiveParameters ?? actionType.parameters) {
    const value = parameters?.[parameter.id];
    if (parameter.required && missingParameterValue(value)) {
      return `Action parameter '${parameter.id}' is required.`;
    }
    if (Array.isArray(value)) {
      const maximum = parameter.type === "object_ref" || parameter.type === "interface_ref"
        ? ACTION_OBJECT_REFERENCE_LIST_MAX
        : ACTION_PRIMITIVE_LIST_MAX;
      if (value.length > maximum) {
        return `Action parameter '${parameter.id}' exceeds the ${maximum.toLocaleString("en-US")} value limit.`;
      }
      if (criteriaParameterIds.has(parameter.id) && value.length > ACTION_SUBMISSION_CRITERIA_LIST_MAX) {
        return `Action parameter '${parameter.id}' exceeds the ${ACTION_SUBMISSION_CRITERIA_LIST_MAX.toLocaleString("en-US")} value limit for submission criteria.`;
      }
      if (parameter.constraints?.minItems !== undefined && value.length < parameter.constraints.minItems) {
        return `Action parameter '${parameter.id}' must contain at least ${parameter.constraints.minItems} values.`;
      }
      if (parameter.constraints?.maxItems !== undefined && value.length > parameter.constraints.maxItems) {
        return `Action parameter '${parameter.id}' must contain at most ${parameter.constraints.maxItems} values.`;
      }
    }
    const constrainedValues = Array.isArray(value) ? value : [value];
    if (!missingParameterValue(value) && parameter.constraints?.allowedValues?.length
      && constrainedValues.some((item) => !parameter.constraints!.allowedValues!.includes(String(item)))) {
      return `Action parameter '${parameter.id}' must be one of: ${parameter.constraints.allowedValues.join(", ")}.`;
    }
    if (
      !missingParameterValue(value)
      && parameter.enumValues?.length
      && (Array.isArray(value)
        ? value.some((item) => typeof item !== "string" || !parameter.enumValues!.includes(item))
        : typeof value !== "string" || !parameter.enumValues.includes(value))
    ) {
      return `Action parameter '${parameter.id}' must be one of: ${parameter.enumValues.join(", ")}.`;
    }
    if (!missingParameterValue(value) && parameter.type === "struct") {
      const structError = actionStructParameterValidationError(parameter, value);
      if (structError) return structError;
    }
    if (!missingParameterValue(value)
      && parameter.type === "number"
      && (Array.isArray(value) ? value.some((item) => typeof item !== "number") : typeof value !== "number")) {
      return `Action parameter '${parameter.id}' must be a number.`;
    }
    if (!missingParameterValue(value)
      && parameter.type === "boolean"
      && (Array.isArray(value) ? value.some((item) => typeof item !== "boolean") : typeof value !== "boolean")) {
      return `Action parameter '${parameter.id}' must be a boolean.`;
    }
    for (const constrainedValue of constrainedValues) {
      if (actionParameterIsTimestamp(parameter) && !isCanonicalActionTimestamp(constrainedValue)) {
        return `Action parameter '${parameter.id}' must be a valid canonical UTC timestamp (YYYY-MM-DDTHH:mm:ss.sssZ).`;
      }
      if (typeof constrainedValue === "number") {
        if (parameter.constraints?.min !== undefined && constrainedValue < parameter.constraints.min) {
          return `Action parameter '${parameter.id}' must be at least ${parameter.constraints.min}.`;
        }
        if (parameter.constraints?.max !== undefined && constrainedValue > parameter.constraints.max) {
          return `Action parameter '${parameter.id}' must be at most ${parameter.constraints.max}.`;
        }
      }
      if (typeof constrainedValue === "string") {
        if (parameter.constraints?.minLength !== undefined && constrainedValue.length < parameter.constraints.minLength) {
          return `Action parameter '${parameter.id}' must contain at least ${parameter.constraints.minLength} characters.`;
        }
        if (parameter.constraints?.maxLength !== undefined && constrainedValue.length > parameter.constraints.maxLength) {
          return `Action parameter '${parameter.id}' must contain at most ${parameter.constraints.maxLength} characters.`;
        }
        if (parameter.constraints?.pattern !== undefined) {
          try {
            if (!new RegExp(parameter.constraints.pattern).test(constrainedValue)) {
              return `Action parameter '${parameter.id}' does not match its governed pattern.`;
            }
          } catch {
            return `Action parameter '${parameter.id}' has an invalid governed pattern.`;
          }
        }
      }
    }
  }
  return undefined;
}

function actionStructParameterValidationError(
  parameter: ActionTypeDefinition["parameters"][number],
  value: unknown
): string | undefined {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return `Action parameter '${parameter.id}' must be a struct object.`;
  }
  if (!parameter.structTypeId || !parameter.structFields?.length) {
    return `Action parameter '${parameter.id}' has no governed struct schema.`;
  }
  const record = value as Record<string, unknown>;
  const fields = new Map(parameter.structFields.map((field) => [field.id, field]));
  for (const fieldId of Object.keys(record)) {
    if (!fields.has(fieldId)) {
      return `Action parameter '${parameter.id}' contains unknown struct field '${fieldId}'.`;
    }
  }
  for (const field of parameter.structFields) {
    const fieldValue = record[field.id];
    if (field.required && missingParameterValue(fieldValue)) {
      return `Action parameter '${parameter.id}.${field.id}' is required.`;
    }
    if (missingParameterValue(fieldValue)) continue;
    if (!validActionStructFieldValue(field.type, fieldValue)) {
      return `Action parameter '${parameter.id}.${field.id}' must be a valid ${field.type}.`;
    }
    if (typeof fieldValue === "number") {
      if (field.min !== undefined && fieldValue < field.min) {
        return `Action parameter '${parameter.id}.${field.id}' must be at least ${field.min}.`;
      }
      if (field.max !== undefined && fieldValue > field.max) {
        return `Action parameter '${parameter.id}.${field.id}' must be at most ${field.max}.`;
      }
    }
    if (typeof fieldValue === "string") {
      if (field.minLength !== undefined && fieldValue.length < field.minLength) {
        return `Action parameter '${parameter.id}.${field.id}' must contain at least ${field.minLength} characters.`;
      }
      if (field.maxLength !== undefined && fieldValue.length > field.maxLength) {
        return `Action parameter '${parameter.id}.${field.id}' must contain at most ${field.maxLength} characters.`;
      }
      if (field.pattern !== undefined) {
        try {
          if (!new RegExp(field.pattern).test(fieldValue)) {
            return `Action parameter '${parameter.id}.${field.id}' does not match its governed pattern.`;
          }
        } catch {
          return `Action parameter '${parameter.id}.${field.id}' has an invalid governed pattern.`;
        }
      }
    }
  }
  return undefined;
}

function validActionStructFieldValue(
  type: NonNullable<ActionTypeDefinition["parameters"][number]["structFields"]>[number]["type"],
  value: unknown
): boolean {
  if (type === "boolean") return typeof value === "boolean";
  if (type === "string") return typeof value === "string";
  if (type === "double") return typeof value === "number" && Number.isFinite(value);
  if (type === "integer" || type === "long") {
    return typeof value === "number" && Number.isSafeInteger(value);
  }
  if (type === "date") {
    if (typeof value !== "string") return false;
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
    if (!match) return false;
    const year = Number(match[1]);
    const month = Number(match[2]);
    const day = Number(match[3]);
    const date = new Date(Date.UTC(year, month - 1, day));
    return date.getUTCFullYear() === year
      && date.getUTCMonth() === month - 1
      && date.getUTCDate() === day;
  }
  if (type === "timestamp") {
    return typeof value === "string" && !Number.isNaN(Date.parse(value));
  }
  if (type === "geopoint") {
    if (!value || typeof value !== "object" || Array.isArray(value)) return false;
    const point = value as Record<string, unknown>;
    const latitude = point.latitude ?? point.lat;
    const longitude = point.longitude ?? point.lon ?? point.lng;
    return typeof latitude === "number"
      && Number.isFinite(latitude)
      && latitude >= -90
      && latitude <= 90
      && typeof longitude === "number"
      && Number.isFinite(longitude)
      && longitude >= -180
      && longitude <= 180;
  }
  return false;
}

function missingParameterValue(value: unknown): boolean {
  return value === undefined
    || value === null
    || (typeof value === "string" && !value.trim())
    || (Array.isArray(value) && value.length === 0);
}

async function governedActionRequestWithDefaults(
  request: WriteProposalRequest,
  actionType: ActionTypeDefinition | undefined,
  context: Pick<GovernedWriteProposalPreparationContext, "objects" | "access" | "principal">
): Promise<
  | { ok: true; request: WriteProposalRequest }
  | { ok: false; status: 422 | 501; error: string }
> {
  if (!actionType?.parameters.length) return { ok: true, request };
  const submitted = request.parameters ?? {};
  const parameters: Record<string, unknown> = {};
  for (const parameter of actionType.parameters) {
    const submittedValue = submitted[parameter.id];
    const governedDefault = actionParameterDefaultValue(parameter, request, context.principal);
    const value = parameter.visibility === "hidden" || parameter.inputMode === "read_only"
      ? governedDefault
      : submittedValue !== undefined
        ? submittedValue
        : governedDefault;
    if (value !== undefined) parameters[parameter.id] = value;
  }
  for (const parameter of actionType.parameters) {
    if (parameter.defaultValue?.kind !== "object_property") continue;
    const submittedValue = submitted[parameter.id];
    const requiresGovernedDefault = parameter.visibility === "hidden"
      || parameter.inputMode === "read_only"
      || submittedValue === undefined;
    if (!requiresGovernedDefault) continue;
    const resolved = await authoritativeObjectPropertyDefault(
      parameter,
      parameters,
      actionType,
      context
    );
    if (!resolved.ok) return resolved;
    if (resolved.value !== undefined) parameters[parameter.id] = resolved.value;
  }
  return { ok: true, request: { ...request, parameters } };
}

async function governedActionRequestWithOverrides(
  request: WriteProposalRequest,
  actionType: ActionTypeDefinition | undefined,
  authoritativeParameters: Record<string, unknown> | undefined,
  context: Pick<GovernedWriteProposalPreparationContext, "objects" | "access" | "principal">,
  submittedParameters: Record<string, unknown> | undefined
): Promise<
  | {
      ok: true;
      request: WriteProposalRequest;
      effectiveParameters: ActionTypeDefinition["parameters"];
    }
  | { ok: false; status: 422 | 501; error: string }
> {
  if (!actionType?.parameters.length) {
    return { ok: true, request, effectiveParameters: actionType?.parameters ?? [] };
  }
  const parameters = { ...(request.parameters ?? {}) };
  const effectiveParameters: ActionTypeDefinition["parameters"] = [];
  for (const parameter of actionType.parameters) {
    const override = parameter.overrides?.find((candidate) =>
      evaluateActionParameterOverride(candidate, {
        parameters: authoritativeParameters,
        principal: context.principal,
        organizationId: request.organizationId ?? context.access?.organizationId,
        executionContext: { ontologyScenario: Boolean(request.simulationEvidence) }
      })
    );
    const effectiveParameter = override
      ? {
          ...parameter,
          ...(override.required !== undefined ? { required: override.required } : {}),
          ...(override.visibility ? { visibility: override.visibility } : {}),
          ...(override.inputMode ? { inputMode: override.inputMode } : {}),
          ...(override.defaultValue ? { defaultValue: override.defaultValue } : {}),
          ...(override.constraints ? {
            constraints: { ...parameter.constraints, ...override.constraints }
          } : {})
        }
      : parameter;
    effectiveParameters.push(effectiveParameter);
    if (!override) continue;
    const governedOnly = effectiveParameter.visibility === "hidden"
      || effectiveParameter.inputMode === "read_only";
    const submittedValue = submittedParameters?.[parameter.id];
    if (!governedOnly && submittedValue !== undefined) {
      parameters[parameter.id] = submittedValue;
      continue;
    }
    const defaultDefinition = override.defaultValue ?? parameter.defaultValue;
    const defaultParameter = { ...parameter, defaultValue: defaultDefinition };
    let governedDefault = actionParameterDefaultValue(defaultParameter, request, context.principal);
    if (defaultDefinition?.kind === "object_property") {
      const resolved = await authoritativeObjectPropertyDefault(
        defaultParameter,
        parameters,
        actionType,
        context
      );
      if (!resolved.ok) return resolved;
      governedDefault = resolved.value;
    }
    if (governedDefault === undefined) delete parameters[parameter.id];
    else parameters[parameter.id] = governedDefault;
  }
  return {
    ok: true,
    request: { ...request, parameters },
    effectiveParameters
  };
}

function actionParameterDefaultValue(
  parameter: ActionTypeDefinition["parameters"][number],
  request: WriteProposalRequest,
  principal: PlatformObjectSetPrincipal | undefined
): unknown {
  const definition = parameter.defaultValue;
  if (!definition) return undefined;
  if (definition.kind === "static") return definition.value;
  if (definition.kind === "current_user") return principal?.id;
  if (definition.kind === "current_time") return new Date().toISOString();
  if (definition.kind === "current_object") {
    const objectTypeId = parameter.objectType;
    const objectId = proposalTargetObjectId(request.target);
    return objectTypeId && objectId ? { objectTypeId, objectId } : undefined;
  }
  return undefined;
}

async function authoritativeObjectPropertyDefault(
  parameter: ActionTypeDefinition["parameters"][number],
  parameters: Record<string, unknown>,
  actionType: ActionTypeDefinition,
  context: Pick<GovernedWriteProposalPreparationContext, "objects" | "access">
): Promise<
  | { ok: true; value: unknown }
  | { ok: false; status: 422 | 501; error: string }
> {
  const definition = parameter.defaultValue;
  const sourceParameterId = definition?.objectParameterId?.trim();
  const propertyId = definition?.propertyId?.trim();
  if (!sourceParameterId || !propertyId) {
    return {
      ok: false,
      status: 422,
      error: `Action parameter '${parameter.id}' has an incomplete object-property default.`
    };
  }
  const sourceParameter = actionType.parameters.find((candidate) => candidate.id === sourceParameterId);
  if (!sourceParameter || (sourceParameter.type !== "object_ref" && sourceParameter.type !== "interface_ref")) {
    return {
      ok: false,
      status: 422,
      error: `Action parameter '${parameter.id}' references invalid object parameter '${sourceParameterId}'.`
    };
  }
  const reference = submissionObjectReference(parameters[sourceParameterId], sourceParameter.objectType);
  if (!reference) {
    return {
      ok: false,
      status: 422,
      error: `Action parameter '${parameter.id}' cannot resolve default property '${propertyId}' without '${sourceParameterId}'.`
    };
  }
  if (sourceParameter.objectType && reference.objectTypeId !== sourceParameter.objectType) {
    return {
      ok: false,
      status: 422,
      error: `Action parameter '${sourceParameterId}' must reference '${sourceParameter.objectType}'.`
    };
  }
  if (!context.objects) {
    return {
      ok: false,
      status: 501,
      error: "authoritative object lookup is unavailable for Action parameter defaults"
    };
  }
  const record = await context.objects.get(reference.objectTypeId, reference.objectId, context.access);
  if (!record) {
    return {
      ok: false,
      status: 422,
      error: `Action object parameter '${sourceParameterId}' was not found in the authorized Object Index`
    };
  }
  return { ok: true, value: record.properties[propertyId] };
}

function proposalTargetObjectId(target: string | undefined): string | undefined {
  const normalized = target?.trim();
  if (!normalized) return undefined;
  const separator = normalized.indexOf("/");
  return separator >= 0 ? normalized.slice(separator + 1).trim() || undefined : normalized;
}

export async function authoritativeActionSubmissionParameters(
  submittedParameters: Record<string, unknown> | undefined,
  actionType: ActionTypeDefinition | undefined,
  context: Pick<GovernedWriteProposalPreparationContext, "objects" | "access">
): Promise<
  | { ok: true; parameters?: Record<string, unknown> }
  | { ok: false; status: 422 | 501; error: string }
> {
  const criteria = actionType?.submissionCriteria;
  const conditions = [
    ...actionSubmissionCriteriaConditions(criteria),
    ...(actionType?.parameters ?? []).flatMap((parameter) =>
      (parameter.overrides ?? []).flatMap(actionParameterOverrideConditions)
    )
  ];
  if (!conditions.length) return { ok: true, parameters: submittedParameters };
  const propertyParameterIds = new Set(conditions.flatMap((condition) =>
    [condition.left, condition.right].flatMap((value) =>
      value.source === "parameter" && value.parameterId && value.propertyId
        ? [value.parameterId]
        : []
    )
  ));
  const objectParameters = (actionType?.parameters ?? []).filter((parameter) =>
    (parameter.type === "object_ref" || parameter.type === "interface_ref")
    && propertyParameterIds.has(parameter.id)
  );
  if (!objectParameters.length) return { ok: true, parameters: submittedParameters };
  if (!context.objects) {
    return {
      ok: false,
      status: 501,
      error: "authoritative object lookup is unavailable for Action conditions"
    };
  }
  const parameters = { ...(submittedParameters ?? {}) };
  for (const parameter of objectParameters) {
    const reference = submissionObjectReference(parameters[parameter.id], parameter.objectType);
    if (!reference) {
      return {
        ok: false,
        status: 422,
        error: `Action object parameter '${parameter.id}' is missing a valid object reference`
      };
    }
    if (parameter.objectType && reference.objectTypeId !== parameter.objectType) {
      return {
        ok: false,
        status: 422,
        error: `Action object parameter '${parameter.id}' must reference '${parameter.objectType}'`
      };
    }
    if (parameter.type === "interface_ref"
      && parameter.allowedObjectTypeIds?.length
      && !parameter.allowedObjectTypeIds.includes(reference.objectTypeId)) {
      return {
        ok: false,
        status: 422,
        error: `Action interface parameter '${parameter.id}' must reference an object implementing '${parameter.interfaceId ?? "the configured interface"}'`
      };
    }
    const record = await context.objects.get(
      reference.objectTypeId,
      reference.objectId,
      context.access
    );
    if (!record) {
      return {
        ok: false,
        status: 422,
        error: `Action object parameter '${parameter.id}' was not found in the authorized Object Index`
      };
    }
    parameters[parameter.id] = {
      objectTypeId: record.objectTypeId,
      objectId: record.objectId,
      properties: record.properties
    };
  }
  return { ok: true, parameters };
}

function submissionObjectReference(
  value: unknown,
  configuredObjectTypeId: string | undefined
): { objectTypeId: string; objectId: string } | null {
  if (typeof value === "string") {
    const objectId = value.trim();
    return objectId && configuredObjectTypeId ? { objectTypeId: configuredObjectTypeId, objectId } : null;
  }
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const record = value as Record<string, unknown>;
  const objectId = stringValue(record.objectId) ?? stringValue(record.id);
  const objectTypeId = stringValue(record.objectTypeId) ?? stringValue(record.objectType) ?? configuredObjectTypeId;
  return objectId && objectTypeId ? { objectTypeId, objectId } : null;
}

function stringValue(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

async function validateSimulationEvidence(
  request: WriteProposalRequest,
  context: GovernedWriteProposalPreparationContext,
  targetPolicy: SavedObjectSetTargetPolicy
): Promise<GovernedWriteProposalPreparationErrorResult | undefined> {
  const reference = request.simulationEvidence;
  if (!reference) return undefined;
  if (!context.simulation) {
    return {
      ok: false,
      status: 501,
      body: {
        error: "simulation evidence validation is not supported by this runtime",
        targetPolicy,
        simulationEvidenceValidation: { blockers: ["simulation_runtime_unavailable"] }
      }
    };
  }
  const blockers: string[] = [];
  const actionTypeId = request.actionTypeId ?? request.operation;
  if (!isActionTypeId(actionTypeId)) blockers.push("action_type_id_required");
  if (!reference.candidateRunId?.trim()) blockers.push("candidate_run_id_required");
  if (!reference.eventIds.length) blockers.push("committed_event_ids_required");
  if (!reference.metricIds.length) blockers.push("committed_metric_ids_required");
  if (reference.eventIds.length > 10_000 || reference.metricIds.length > 10_000) {
    blockers.push("simulation_evidence_limit_exceeded");
  }
  if (blockers.length) return simulationEvidenceFailure(blockers, targetPolicy);

  const runResponse = await context.simulation.getRun(reference.candidateRunId, context.simulationScope);
  const run = runResponse?.run;
  if (!run) return simulationEvidenceFailure(["candidate_run_not_found_in_project_scope"], targetPolicy);
  if (run.currentTick < 1) blockers.push("candidate_run_has_no_committed_tick");
  if (!run.profileBinding) {
    blockers.push("candidate_run_profile_binding_missing");
  } else if (canonicalJson(run.profileBinding) !== canonicalJson(reference.profileBinding)) {
    blockers.push("candidate_run_profile_binding_mismatch");
  }

  const ledger = await context.simulation.proposalEvidence({
    runId: reference.candidateRunId,
    limit: 10_000
  }, context.simulationScope);
  const committedEventIds = new Set(ledger.evidence.eventIds);
  const committedMetricIds = new Set(ledger.evidence.metricIds);
  if (reference.eventIds.some((eventId) => !committedEventIds.has(eventId))) {
    blockers.push("event_not_committed_to_candidate_run");
  }
  if (reference.metricIds.some((metricId) => !committedMetricIds.has(metricId))) {
    blockers.push("metric_not_committed_to_candidate_run");
  }
  if (ledger.evidence.profileBinding && canonicalJson(ledger.evidence.profileBinding) !== canonicalJson(reference.profileBinding)) {
    blockers.push("ledger_profile_binding_mismatch");
  }
  const recommendedAction = ledger.evidence.proposalActions?.find((action) => (
    action.actionTypeId === actionTypeId
    && reference.eventIds.includes(action.eventId)
    && recommendationParametersMatch(action.parameters, request.parameters)
  ));
  if (!recommendedAction) blockers.push("action_not_recommended_by_committed_simulation_event");

  if (reference.baselineRunId) {
    const baselineResponse = await context.simulation.getRun(reference.baselineRunId, context.simulationScope);
    const baseline = baselineResponse?.run;
    if (!baseline) {
      blockers.push("baseline_run_not_found_in_project_scope");
    } else if (
      baseline.profileBinding?.profileId !== run.profileBinding?.profileId
      || baseline.profileBinding?.profileVersion !== run.profileBinding?.profileVersion
    ) {
      blockers.push("baseline_run_profile_mismatch");
    }
  }
  return blockers.length ? simulationEvidenceFailure(blockers, targetPolicy) : undefined;
}

function simulationEvidenceFailure(
  blockers: string[],
  targetPolicy: SavedObjectSetTargetPolicy
): GovernedWriteProposalPreparationErrorResult {
  return {
    ok: false,
    status: 422,
    body: {
      error: "invalid simulation evidence",
      targetPolicy,
      simulationEvidenceValidation: { blockers: Array.from(new Set(blockers)) }
    }
  };
}

function recommendationParametersMatch(
  recommended: Record<string, unknown>,
  submitted: WriteProposalRequest["parameters"]
): boolean {
  if (!submitted) return Object.keys(recommended).length === 0;
  return Object.entries(recommended).every(([key, value]) => canonicalJson(submitted[key]) === canonicalJson(value));
}

function canonicalJson(value: unknown): string {
  return JSON.stringify(canonicalValue(value));
}

function canonicalValue(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonicalValue);
  if (!value || typeof value !== "object") return value;
  return Object.fromEntries(
    Object.entries(value as Record<string, unknown>)
      .sort(([left], [right]) => left.localeCompare(right))
      .map(([key, entry]) => [key, canonicalValue(entry)])
  );
}

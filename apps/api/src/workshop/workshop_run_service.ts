import type {
  ActionParameterDefinition,
  ActionTypeDefinition,
  WriteProposalRecord
} from "#shared/actions";
import type { LogicFunctionId } from "#shared/logic";
import { workshopActionSavedObjectSetId } from "./workshop_action_object_set.js";
import type {
  WorkshopDraftRecord,
  WorkshopRuntimeObjectRecord,
  WorkshopVariable,
  WorkshopWidgetInstance,
  WorkshopWidgetRunRequest,
  WorkshopWidgetRunResponse
} from "#shared/workshop";
import type {
  PlatformActionService,
  PlatformLogicService,
  PlatformObjectSetPrincipal,
  PlatformObjectService,
  PlatformOntologyService,
  PlatformObjectSetAccessRequest,
  PlatformWriteProposalService,
  PlatformWorkshopService
} from "../core/runtime/platform_runtime_services.js";
import { evaluateActionSubmissionCriteria } from "../actions/validation/action_submission_criteria.js";
import {
  authoritativeActionSubmissionParameters,
  prepareGovernedWriteProposalRequest
} from "../actions/proposals/write_proposal_request_service.js";
import type { PlatformPersistenceService } from "../core/persistence/platform_persistence_service.js";
import type { ActionAttachmentService } from "../actions/attachments/action_attachment_service.js";
import type { ActionMediaService } from "../actions/attachments/action_media_service.js";
import type { SavedObjectSetTargetPolicy } from "../core/runtime/runtime_env.js";
import type { PlatformProjectContextFilters } from "../platform/projects/access/project_context_filtering.js";
import { projectContextMatches } from "../platform/projects/access/project_context_filtering.js";

type LogicFunctionExecutor = {
  function?: {
    functionId?: string;
    version?: string;
    versionRange?: string;
    autoUpgrade?: boolean;
  };
};

function isRunnableActionWidget(kind: string): boolean {
  return kind === "actionForm" || kind === "buttonGroup";
}

export class WorkshopRunError extends Error {
  constructor(message: string, readonly status = 400) {
    super(message);
  }
}

export interface WorkshopRunDependencies {
  workshop: PlatformWorkshopService;
  actions?: PlatformActionService;
  logic?: PlatformLogicService;
  principal?: PlatformObjectSetPrincipal;
  organizationId?: string;
  spaceId?: string;
  objects?: PlatformObjectService;
  objectAccess?: PlatformObjectSetAccessRequest;
  proposals?: PlatformWriteProposalService;
  persistence?: PlatformPersistenceService;
  targetPolicy?: SavedObjectSetTargetPolicy;
  attachments?: ActionAttachmentService;
  media?: ActionMediaService;
  ontology?: Pick<PlatformOntologyService, "registry">;
}

export async function runWorkshopWidget(
  draftId: string,
  request: WorkshopWidgetRunRequest,
  filters: PlatformProjectContextFilters,
  dependencies: WorkshopRunDependencies
): Promise<WorkshopWidgetRunResponse> {
  const draft = await dependencies.workshop.getDraft(draftId, filters);
  if (!draft || !projectContextMatches(draft, filters)) {
    throw new WorkshopRunError("workshop draft not found in requested project scope", 404);
  }

  return runResolvedWorkshopWidget(draft, request, filters, dependencies);
}

/** Server-only payload entry. The public draft route remains a separate authorization path. */
export async function runResolvedWorkshopWidget(
  draft: Pick<WorkshopDraftRecord, "draftId" | "projectId" | "resourceId" | "resourceType" | "projectBinding" | "payload">,
  request: WorkshopWidgetRunRequest,
  filters: PlatformProjectContextFilters,
  dependencies: WorkshopRunDependencies,
  binding?: { action: ActionTypeDefinition; beforeExecute: () => Promise<void>; idempotencyKey?: string; idempotencyRequestDigest?: string }
): Promise<WorkshopWidgetRunResponse> {
  const draftId = draft.draftId;
  const { widget, action, outputVariable, projectObjectAccess, currentObject, input, criteriaParameters, actor } = await prepareWorkshopWidgetInput(draft, request, dependencies, binding?.action);
  if (request.mode === "submit") {
    if (!dependencies.proposals) {
      throw new WorkshopRunError("governed Action proposal service is unavailable for Workshop submissions", 503);
    }
    if (!dependencies.principal) throw new WorkshopRunError("verified principal is required", 403);
    const proposalRequest = {
      question: `${action.title || action.id} from Workshop`,
      actionTypeId: action.id,
      projectId: draft.projectId,
      ...(action.resourceId ? { resourceId: action.resourceId } : {}),
      ...(action.resourceType ? { resourceType: action.resourceType } : {}),
      ...(dependencies.organizationId ? { organizationId: dependencies.organizationId } : {}),
      ...(dependencies.spaceId ? { spaceId: dependencies.spaceId } : {}),
      actor,
      requestedBy: actor,
      target: currentObject
        ? `${currentObject.objectTypeId}/${currentObject.objectId}`
        : action.ontology.primaryObjectType,
      ...(workshopActionSavedObjectSetId(widget, draft.payload.variables, draft.payload.widgets)
        ? { savedObjectSetId: workshopActionSavedObjectSetId(widget, draft.payload.variables, draft.payload.widgets) }
        : {}),
      parameters: criteriaParameters.parameters ?? input,
      rationale: action.description || `Submit ${action.title || action.id} from Workshop`,
      persist: true
    };
    const prepared = await prepareGovernedWriteProposalRequest(proposalRequest, {
      actions: dependencies.actions,
      objects: dependencies.objects,
      principal: dependencies.principal,
      access: projectObjectAccess,
      actionType: action,
      attachments: dependencies.attachments,
      media: dependencies.media,
      ontology: dependencies.ontology,
      ...(dependencies.targetPolicy ? { targetPolicy: dependencies.targetPolicy } : {})
    });
    if (!prepared.ok) {
      throw new WorkshopRunError(
        typeof prepared.body.error === "string" ? prepared.body.error : "Workshop Action submission was rejected.",
        prepared.status
      );
    }
    await binding?.beforeExecute();
    if (binding && !evaluateActionSubmissionCriteria({ criteria: action.submissionCriteria, parameters: criteriaParameters.parameters ?? input,
      principal: dependencies.principal, organizationId: dependencies.organizationId, executionContext: { ontologyScenario: false } }).ok) throw new WorkshopRunError("Action submission criteria changed before dispatch", 422);
    const proposalResponse = await dependencies.proposals.create({
      ...prepared.request,
      ...(binding?.idempotencyKey ? { idempotencyKey: binding.idempotencyKey, idempotencyRequestDigest: binding.idempotencyRequestDigest, expectedActionTypeVersion: action.version } : {}),
      actor,
      ...(dependencies.organizationId ? { organizationId: dependencies.organizationId } : {}),
      ...(dependencies.spaceId ? { spaceId: dependencies.spaceId } : {})
    }, action);
    if (prepared.attachmentIds?.length && dependencies.attachments) {
      if (!dependencies.organizationId || !dependencies.spaceId || !dependencies.principal?.id) {
        throw new WorkshopRunError("Action attachment proposal binding requires tenant and principal scope", 500);
      }
      await dependencies.attachments.bindToProposal(
        prepared.attachmentIds,
        proposalResponse.proposal.proposalId,
        {
          actionTypeId: action.id,
          projectId: draft.projectId,
          organizationId: dependencies.organizationId,
          spaceId: dependencies.spaceId,
          principalId: dependencies.principal.id
        }
      );
    }
    if (prepared.mediaUploadIds?.length && dependencies.media) {
      if (!dependencies.organizationId || !dependencies.spaceId || !dependencies.principal?.id) {
        throw new WorkshopRunError("Action media proposal binding requires tenant and principal scope", 500);
      }
      await dependencies.media.bindToProposal(
        prepared.mediaUploadIds,
        proposalResponse.proposal.proposalId,
        {
          actionTypeId: action.id,
          projectId: draft.projectId,
          organizationId: dependencies.organizationId,
          spaceId: dependencies.spaceId,
          principalId: dependencies.principal.id
        }
      );
    }
    return {
      ok: true,
      draftId,
      ...(draft.projectBinding ? { projectBinding: draft.projectBinding } : {}),
      outputVariable,
      runtimeObject: proposalRuntimeObjectRecord(widget, action, outputVariable, proposalResponse.proposal),
      proposal: proposalResponse.proposal
    };
  }
  const functionId = actionLogicFunctionId(action);
  if (!functionId) throw new WorkshopRunError("workshop Action preview is not bound to a Logic function", 400);
  const functionVersion = actionLogicFunctionVersion(action);
  if (!dependencies.logic) throw new WorkshopRunError("logic service is unavailable for workshop previews", 503);
  const definition = await dependencies.logic.getFunction(functionId as LogicFunctionId, binding ? { ...filters, organizationId: dependencies.organizationId, spaceId: dependencies.spaceId } : undefined);
  if (!definition) throw new WorkshopRunError("workshop Action preview Logic function was not found", 404);
  if (filters.projectId && definition.projectBinding?.projectId && definition.projectBinding.projectId !== filters.projectId) {
    throw new WorkshopRunError("workshop Action preview Logic function is outside project scope", 403);
  }
  await binding?.beforeExecute();
  if (binding && !evaluateActionSubmissionCriteria({ criteria: action.submissionCriteria, parameters: criteriaParameters.parameters ?? input,
    principal: dependencies.principal, organizationId: dependencies.organizationId, executionContext: { ontologyScenario: false } }).ok) throw new WorkshopRunError("Action submission criteria changed before dispatch", 422);
  const runResponse = await dependencies.logic.runFunction({
    functionId: functionId as LogicFunctionId,
    ...(functionVersion?.range
      ? { versionRange: functionVersion.range }
      : functionVersion?.version
        ? { version: functionVersion.version }
        : {}),
    input,
    actor,
    dryRun: booleanValue(request.dryRun) ?? true
  }, {
    principal: dependencies.principal,
    objectAccess: dependencies.objectAccess,
    ...(draft.resourceId && draft.resourceType ? {
      caller: {
        resourceId: draft.resourceId,
        resourceType: draft.resourceType,
        projectId: draft.projectId
      }
    } : {})
  });
  const runtimeObject = runtimeObjectRecord(widget, action, outputVariable, input, runResponse.run);
  return {
    ok: true,
    draftId,
    ...(draft.projectBinding ? { projectBinding: draft.projectBinding } : {}),
    outputVariable,
    runtimeObject,
    logicRun: runResponse.run
  };
}

async function prepareWorkshopWidgetInput(
  draft: Pick<WorkshopDraftRecord, "payload" | "projectId">, request: WorkshopWidgetRunRequest,
  dependencies: WorkshopRunDependencies, boundAction?: ActionTypeDefinition
) {
  const widgetId = requiredString(request.widgetId, "widgetId");
  const widget = draft.payload.widgets.find((item) => item.id === widgetId);
  if (!widget) throw new WorkshopRunError("workshop widget not found", 404);
  if (!isRunnableActionWidget(widget.kind)) throw new WorkshopRunError("workshop widget is not an action output widget", 400);

  const configuredActionId = optionalString(widget.configuration.actionTypeId);
  const actionId = optionalString(request.actionId) ?? configuredActionId;
  if (!actionId) throw new WorkshopRunError("workshop action widget is missing actionId", 400);
  if (configuredActionId && configuredActionId !== actionId) {
    throw new WorkshopRunError("workshop action does not match widget binding", 409);
  }

  const outputVariable = outputVariableForWidget(widget, draft.payload.variables);
  const action = boundAction ?? actionDefinition(actionId, dependencies.actions);
  const projectObjectAccess = dependencies.objectAccess
    ? projectScopedObjectAccess(dependencies.objectAccess)
    : undefined;

  const currentObject = await verifiedCurrentObject(
    request.currentObject,
    action,
    widget,
    draft.payload.variables,
    dependencies
  );
  const input = normalizedActionInput(action, widget, recordValue(request.input), currentObject);
  const criteriaParameters = await authoritativeActionSubmissionParameters(input, action, {
    objects: dependencies.objects,
    access: projectObjectAccess
  });
  if (!criteriaParameters.ok) {
    throw new WorkshopRunError(criteriaParameters.error, criteriaParameters.status);
  }
  const submission = evaluateActionSubmissionCriteria({
    criteria: action.submissionCriteria,
    parameters: criteriaParameters.parameters,
    principal: dependencies.principal,
    organizationId: dependencies.organizationId,
    executionContext: { ontologyScenario: false }
  });
  if (!submission.ok) {
    throw new WorkshopRunError(
      submission.message ?? "Action submission criteria were not met.",
      422
    );
  }
  const actor = optionalString(request.actor);
  if (!actor) throw new WorkshopRunError("verified actor is required for workshop widget runs", 401);
  return { widget, action, outputVariable, projectObjectAccess, currentObject, input, criteriaParameters, actor };
}

/** Shares Action parameter/default/ObjectSet/submission checks with actual execution. */
export async function validateResolvedWorkshopWidget(
  draft: Pick<WorkshopDraftRecord, "payload" | "projectId">, request: WorkshopWidgetRunRequest,
  dependencies: WorkshopRunDependencies, action: ActionTypeDefinition
): Promise<{ valid: true }> {
  await prepareWorkshopWidgetInput(draft, request, dependencies, action);
  return { valid: true };
}

function proposalRuntimeObjectRecord(
  widget: WorkshopWidgetInstance,
  action: ActionTypeDefinition,
  outputVariable: WorkshopVariable,
  proposal: WriteProposalRecord
): WorkshopRuntimeObjectRecord {
  return {
    id: `proposal-${proposal.proposalId}`,
    objectTypeId: primaryObjectTypeId(outputVariable),
    title: proposal.title || action.title || action.id,
    properties: {
      "Proposal ID": proposal.proposalId,
      Status: proposal.status,
      Action: action.title || action.id
    },
    createdAt: proposal.createdAt,
    actionId: action.id,
    widgetId: widget.id,
    runId: proposal.proposalId,
    runStatus: proposal.status
  };
}

function normalizedActionInput(
  action: ActionTypeDefinition,
  widget: WorkshopWidgetInstance,
  submitted: Record<string, unknown>,
  currentObject?: VerifiedWorkshopObject
): Record<string, unknown> {
  const input: Record<string, unknown> = {};
  for (const parameter of action.parameters ?? []) {
    const value = actionParameterValue(parameter, widget, submitted, currentObject, action.parameters);
    if (parameter.required && isMissingParameterValue(value)) {
      throw new WorkshopRunError(`action parameter ${parameter.id} is required`, 422);
    }
    if (!isMissingParameterValue(value)
      && parameter.enumValues?.length
      && !parameter.enumValues.includes(String(value))) {
      throw new WorkshopRunError(`action parameter ${parameter.id} must use an allowed value`, 422);
    }
    if (value !== undefined) input[parameter.id] = value;
  }
  // Strict allowlist: submitted keys that are not declared action parameters
  // must not reach Logic inputs or governed write-proposal parameters.
  return input;
}

function actionParameterValue(
  parameter: ActionParameterDefinition,
  widget: WorkshopWidgetInstance,
  submitted: Record<string, unknown>,
  currentObject?: VerifiedWorkshopObject,
  parameters: ActionParameterDefinition[] = []
): unknown {
  const definition = parameter.defaultValue;
  if (definition?.kind === "object_property") {
    const source = parameters.find(item => item.id === definition.objectParameterId);
    // Only the authoritative lookup supplies current-object properties. Widget
    // defaults and visitor-submitted properties cannot override the revision.
    if (source?.defaultValue?.kind === "current_object" && definition.propertyId) {
      return currentObject?.properties[definition.propertyId];
    }
  }
  const parameterDefaults = recordValue(widget.configuration.parameterDefaults);
  const localDefault = parameterDefaults[parameter.id];
  const globalDefault = parameter.defaultValue?.kind === "static"
    ? parameter.defaultValue.value
    : parameter.defaultValue?.kind === "current_object"
      ? currentObject && { objectId: currentObject.objectId, objectTypeId: currentObject.objectTypeId }
    : undefined;
  if (parameter.visibility === "hidden" || parameter.inputMode === "read_only") {
    return localDefault ?? globalDefault;
  }
  return Object.prototype.hasOwnProperty.call(submitted, parameter.id)
    ? submitted[parameter.id]
    : localDefault ?? globalDefault;
}

interface VerifiedWorkshopObject { objectId: string; objectTypeId: string; properties: Record<string, unknown> }

async function verifiedCurrentObject(
  candidate: unknown,
  action: ActionTypeDefinition,
  widget: WorkshopWidgetInstance,
  variables: WorkshopVariable[],
  dependencies: WorkshopRunDependencies
): Promise<VerifiedWorkshopObject | undefined> {
  const currentObjectParameters = action.parameters.filter((parameter) =>
    parameter.defaultValue?.kind === "current_object"
  );
  if (!currentObjectParameters.length) return undefined;
  const record = recordValue(candidate);
  const objectId = optionalString(record.objectId);
  const objectTypeId = optionalString(record.objectTypeId);
  if (!objectId || !objectTypeId) {
    throw new WorkshopRunError("workshop current-object Action requires an explicit object context", 422);
  }
  const inputVariableId = primaryInputVariableId(widget);
  const inputVariable = inputVariableId
    ? variables.find((variable) => variable.id === inputVariableId)
    : undefined;
  if (!inputVariable || !variableObjectTypeIds(inputVariable).includes(objectTypeId)) {
    throw new WorkshopRunError("workshop current object does not match the widget ObjectSet binding", 422);
  }
  if (currentObjectParameters.some((parameter) =>
    parameter.objectType && parameter.objectType !== objectTypeId
  )) {
    throw new WorkshopRunError("workshop current object does not match the Action parameter type", 422);
  }
  if (!dependencies.objects || !dependencies.objectAccess) {
    throw new WorkshopRunError("authoritative current-object lookup is unavailable", 501);
  }
  const authoritative = await dependencies.objects.get(
    objectTypeId,
    objectId,
    projectScopedObjectAccess(dependencies.objectAccess),
    { scope: "project" }
  );
  if (!authoritative || authoritative.objectTypeId !== objectTypeId || authoritative.objectId !== objectId) {
    throw new WorkshopRunError("workshop current object is unavailable in the verified project scope", 422);
  }
  return { objectId, objectTypeId, properties: recordValue(authoritative.properties) };
}

function projectScopedObjectAccess(access: PlatformObjectSetAccessRequest): PlatformObjectSetAccessRequest {
  const {
    resourceId: _workshopResourceId,
    resourceType: _workshopResourceType,
    ...projectAccess
  } = access;
  return { ...projectAccess, scope: "project" };
}

function isMissingParameterValue(value: unknown): boolean {
  return value === undefined
    || value === null
    || (typeof value === "string" && !value.trim())
    || (Array.isArray(value) && value.length === 0);
}

function outputVariableForWidget(
  widget: WorkshopWidgetInstance,
  variables: WorkshopVariable[]
): WorkshopVariable {
  const outputVariableId = widget.outputs.affected_objects?.variableId;
  const outputVariable = outputVariableId
    ? variables.find((variable) => variable.id === outputVariableId)
    : undefined;
  if (!outputVariable) throw new WorkshopRunError("workshop action widget is missing output variable", 400);
  return outputVariable;
}

function actionDefinition(
  actionId: string,
  actions: PlatformActionService | undefined
): ActionTypeDefinition {
  if (!actions) throw new WorkshopRunError("action service is unavailable for workshop runs", 503);
  const action = actions.registry().actionTypes.find((item) => item.id === actionId);
  if (!action) throw new WorkshopRunError("workshop action type not found", 404);
  return action;
}

function actionLogicFunctionId(action: ActionTypeDefinition): string | null {
  const executor = action.executor as (ActionTypeDefinition["executor"] & LogicFunctionExecutor) | undefined;
  const functionId = executor?.function?.functionId;
  return typeof functionId === "string" && functionId.trim() ? functionId.trim() : null;
}

function actionLogicFunctionVersion(action: ActionTypeDefinition): {
  version?: string;
  range?: string;
} | null {
  const executor = action.executor as (ActionTypeDefinition["executor"] & LogicFunctionExecutor) | undefined;
  const version = executor?.function?.version?.trim();
  if (!version) return null;
  return executor?.function?.autoUpgrade
    ? { range: executor.function.versionRange?.trim() || `^${version}` }
    : { version };
}

function runtimeObjectRecord(
  widget: WorkshopWidgetInstance,
  action: ActionTypeDefinition,
  outputVariable: WorkshopVariable,
  input: Record<string, unknown>,
  run: NonNullable<WorkshopWidgetRunResponse["logicRun"]>
): WorkshopRuntimeObjectRecord {
  const properties = runtimeProperties(action, input, run.outputs);
  const fallbackTitle = action.title || action.id;
  const titleValue = Object.values(properties).find((value) => value.trim()) ?? fallbackTitle;
  return {
    id: `runtime-${widget.id}-${Date.now().toString(36)}`,
    objectTypeId: primaryObjectTypeId(outputVariable),
    title: titleValue.length > 80 ? `${titleValue.slice(0, 77)}...` : titleValue,
    properties: Object.keys(properties).length ? properties : { Action: fallbackTitle },
    createdAt: new Date().toISOString(),
    actionId: action.id,
    widgetId: widget.id,
    runId: run.runId,
    runStatus: run.status
  };
}

function runtimeProperties(
  action: ActionTypeDefinition,
  input: Record<string, unknown>,
  outputs: Record<string, unknown>
): Record<string, string> {
  const properties: Record<string, string> = {};
  const parameterIds = new Set<string>();
  for (const parameter of action.parameters ?? []) {
    parameterIds.add(parameter.id);
    addRuntimeProperty(properties, parameter.label || parameter.id, input[parameter.id]);
  }
  for (const [key, value] of Object.entries(input)) {
    if (!parameterIds.has(key)) addRuntimeProperty(properties, key, value);
  }
  flattenRuntimeOutputs(outputs, properties);
  return properties;
}

function flattenRuntimeOutputs(value: unknown, target: Record<string, string>, prefix = ""): void {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    if (prefix) addRuntimeProperty(target, prefix, value);
    return;
  }
  for (const [key, nested] of Object.entries(value)) {
    flattenRuntimeOutputs(nested, target, prefix ? `${prefix}.${key}` : key);
  }
}

function addRuntimeProperty(target: Record<string, string>, key: string, value: unknown): void {
  const label = humanizeRuntimeIdentifier(key);
  const text = formatRuntimeValue(value);
  if (text) target[label] = text;
}

function humanizeRuntimeIdentifier(value: string): string {
  const spaced = value
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/[_-]+/g, " ")
    .trim();
  if (!spaced) return value;
  return spaced
    .split(/\s+/)
    .map((word) => word ? word[0].toLocaleUpperCase() + word.slice(1) : word)
    .join(" ");
}

function formatRuntimeValue(value: unknown): string {
  if (value === null || value === undefined) return "";
  if (typeof value === "string") return value;
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  try {
    return JSON.stringify(value);
  } catch {
    return String(value);
  }
}

function requiredString(value: unknown, field: string): string {
  const text = optionalString(value);
  if (!text) throw new WorkshopRunError(`workshop run ${field} is required`, 400);
  return text;
}

function optionalString(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

function recordValue(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown>
    : {};
}

function booleanValue(value: unknown): boolean | undefined {
  return typeof value === "boolean" ? value : undefined;
}

function primaryInputVariableId(widget: WorkshopWidgetInstance): string | undefined {
  return widget.inputs.objects?.variableId ?? Object.values(widget.inputs)[0]?.variableId;
}

function variableObjectTypeIds(variable: WorkshopVariable): string[] {
  if (variable.type.kind === "object_set" || variable.type.kind === "object_set_filter") {
    return variable.type.objectTypeIds;
  }
  return [];
}

function primaryObjectTypeId(variable: WorkshopVariable): string {
  const objectTypeId = variableObjectTypeIds(variable)[0];
  if (!objectTypeId) {
    throw new WorkshopRunError("workshop Action output variable must be an ObjectSet", 400);
  }
  return objectTypeId;
}

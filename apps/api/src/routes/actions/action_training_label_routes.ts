import {bodylessMutationRequestSchema} from "../../http/bodyless_mutation_request_schema.js";
import {readJsonBodyWithLimitAndSchema} from "../../http/route_helpers.js";
import type { IncomingMessage, ServerResponse } from "node:http";
import { z } from "zod";
import type { ActionTrainingLabelApprovalCreateRequest, ActionTypeDefinition, ActionTypeId } from "#shared/actions";
import type { ControlPanelApprovalRecord } from "#shared/control-panel";
import type { PlatformObjectRecord } from "#shared/objects";
import {
  actionTypeForScopeWithOverlays,
  type PlatformActionOverlayContext
} from "../../actions/registry/service.js";
import {
  actionTypePreflightPolicyRegistered,
  actionTypePreflightTrainingLabelObjectTypeId,
  buildActionTypePreflight,
  verifiedActorMarkingsForPrincipal
} from "../../actions/validation/action_preflight_service.js";
import {
  actionTrainingLabelApprovalIdempotencyKey,
  actionTrainingLabelRecordFromApproval,
  buildActionTrainingLabelApprovalRequest
} from "../../actions/training/action_training_label_approvals.js";
import {
  projectApprovedActionTrainingLabelDerivedDatasets,
  projectApprovedActionTrainingLabels
} from "../../actions/training/action_training_label_dataset_projection.js";
import { handoffActionModelTraining } from "../../actions/training/action_model_training_handoff.js";
import type {
  PlatformControlPanelService,
  PlatformModelStudioService,
  PlatformObjectService
} from "../../core/runtime/platform_runtime_services.js";
import type { PlatformPersistenceService } from "../../core/persistence/platform_persistence_service.js";
import { modelStudioWorkspaceResponse } from "../../platform/models/platform_model_studio_workspace.js";
import type { PlatformProjectService } from "../../platform/projects/platform_project_contract.js";
import type { PlatformTenantScope } from "../../platform/tenancy/platform_tenant_scope.js";
import { routeObjectSetAccessRequest, routeObjectSetPrincipal, type RouteObjectSetPrincipalContext } from "../access/route_object_set_principal.js";
import { matchRoutePath, readJsonBodyWithSchema, sendRouteError } from "../../http/route_helpers.js";
import { requestIsoTimestampSchema, requestRequiredTextSchema, requestStrictObject } from "../../http/request_schema.js";
import { sendJson } from "../../http/http.js";
import { actionPreviewDefinitionForScope } from "./action_preview_definition.js";
import { actionScopeFromUrl, actionTypeVisibleByOntologyResourceAccess } from "./action_route_common.js";

export interface ActionTrainingLabelRouteContext extends PlatformActionOverlayContext, RouteObjectSetPrincipalContext {
  controlPanel?: PlatformControlPanelService;
  objects?: PlatformObjectService;
  modelStudio?: PlatformModelStudioService;
  projects?: PlatformProjectService;
  persistence?: PlatformPersistenceService;
  namespace?: string;
}

const trainingLabelDecisionRequestSchema = requestStrictObject({
  notes: z.array(requestRequiredTextSchema).max(100).optional(),
  expectedUpdatedAt: requestIsoTimestampSchema.optional()
});

const trainingLabelApprovalCreateRequestSchema = requestStrictObject({
  labelValue: requestRequiredTextSchema
}) satisfies z.ZodType<ActionTrainingLabelApprovalCreateRequest>;

class ActionTrainingLabelRouteError extends Error {
  constructor(message: string, readonly status = 400) {
    super(message);
  }
}

export async function handleActionTrainingLabelRoutes(
  request: IncomingMessage,
  response: ServerResponse,
  url: URL,
  context: ActionTrainingLabelRouteContext,
  _actionTenant: PlatformTenantScope
): Promise<boolean> {
  const actionTypePreflightRoute = matchRoutePath(url, "/api/action-types/:actionTypeId/preflight");
  const actionTypeTrainingLabelApprovalRoute = matchRoutePath(
    url,
    "/api/action-types/:actionTypeId/training-label-approvals"
  );
  const actionTypeTrainingLabelDecisionRoute = matchRoutePath(
    url,
    "/api/action-types/:actionTypeId/training-label-approvals/:approvalId/:decision"
  );
  const actionTypeTrainingLabelDatasetProjectionRoute = matchRoutePath(
    url,
    "/api/action-types/:actionTypeId/training-label-dataset-projection"
  );
  const actionTypeTrainingLabelDerivedDatasetProjectionRoute = matchRoutePath(
    url,
    "/api/action-types/:actionTypeId/training-label-derived-dataset-projection"
  );
  const actionTypeModelTrainingHandoffRoute = matchRoutePath(
    url,
    "/api/action-types/:actionTypeId/model-training-handoff"
  );

  if (request.method === "POST" && actionTypeModelTrainingHandoffRoute) {
    try {
      const scope = actionScopeFromUrl(url);
      if (!scope.projectId) throw new ActionTrainingLabelRouteError("projectId is required", 400);
      if (!context.projects) throw new ActionTrainingLabelRouteError("project Dataset service is unavailable", 503);
      if (!context.modelStudio) throw new ActionTrainingLabelRouteError("Model Studio service is unavailable", 503);
      const access = await routeObjectSetAccessRequest(request, url, "write", context);
      const principal = access.principal ?? await routeObjectSetPrincipal(request, url, context);
      const actionTypeId = actionTypeModelTrainingHandoffRoute.actionTypeId as ActionTypeId;
      const action = await actionTypeForScopeWithOverlays(context, actionTypeId, scope, access);
      if (!action) {
        throw new ActionTrainingLabelRouteError("action type is not executable in the requested project scope", 403);
      }
      if (!principal.id) throw new ActionTrainingLabelRouteError("verified principal is required", 403);
      requireActionApprovedLabelPublisher(action, principal);
      await readJsonBodyWithLimitAndSchema(request, 1024, bodylessMutationRequestSchema);
      const result = await handoffActionModelTraining({
        actionType: action,
        projectId: scope.projectId,
        actor: principal.id,
        projects: context.projects,
        modelStudio: context.modelStudio,
        access: {
          actor: principal.id,
          ...(principal.groups?.length ? { actorGroups: principal.groups } : {})
        }
      });
      sendJson(response, result, result.status === "created" ? 201 : 200);
    } catch (error) {
      sendRouteError(response, error);
    }
    return true;
  }

  if (request.method === "POST" && (
    actionTypeTrainingLabelDatasetProjectionRoute || actionTypeTrainingLabelDerivedDatasetProjectionRoute
  )) {
    try {
      const scope = actionScopeFromUrl(url);
      if (!scope.projectId) throw new ActionTrainingLabelRouteError("projectId is required", 400);
      if (!context.controlPanel) throw new ActionTrainingLabelRouteError("Control Panel approval service is unavailable", 503);
      if (!context.projects) throw new ActionTrainingLabelRouteError("project Dataset service is unavailable", 503);
      const access = await routeObjectSetAccessRequest(request, url, "write", context);
      const controlPanel = context.controlPanel.forTenant(access);
      const principal = access.principal ?? await routeObjectSetPrincipal(request, url, context);
      const projectionRoute = actionTypeTrainingLabelDatasetProjectionRoute
        ?? actionTypeTrainingLabelDerivedDatasetProjectionRoute!;
      const actionTypeId = projectionRoute.actionTypeId as ActionTypeId;
      const action = await actionTypeForScopeWithOverlays(context, actionTypeId, scope, access);
      if (!action) {
        throw new ActionTrainingLabelRouteError("action type is not executable in the requested project scope", 403);
      }
      requireActionApprovedLabelPublisher(action, principal);
      const projectionInput = {
        actionType: action,
        projectId: scope.projectId,
        approvals: await listActionTrainingLabelApprovals(controlPanel),
        projects: context.projects,
        access: {
          actor: principal.id,
          actorGroups: principal.groups
        }
      };
      await readJsonBodyWithLimitAndSchema(request, 1024, bodylessMutationRequestSchema);
      await readJsonBodyWithLimitAndSchema(request, 1024, bodylessMutationRequestSchema);
      sendJson(response, actionTypeTrainingLabelDerivedDatasetProjectionRoute
        ? await projectApprovedActionTrainingLabelDerivedDatasets(projectionInput)
        : await projectApprovedActionTrainingLabels(projectionInput));
    } catch (error) {
      sendRouteError(response, error);
    }
    return true;
  }

  if (request.method === "POST" && actionTypeTrainingLabelDecisionRoute) {
    try {
      const scope = actionScopeFromUrl(url);
      if (!scope.projectId) throw new ActionTrainingLabelRouteError("projectId is required", 400);
      if (!context.objects) throw new ActionTrainingLabelRouteError("object service is unavailable", 503);
      if (!context.controlPanel) throw new ActionTrainingLabelRouteError("Control Panel approval service is unavailable", 503);
      const decision = actionTypeTrainingLabelDecisionRoute.decision;
      if (decision !== "approve" && decision !== "reject") {
        throw new ActionTrainingLabelRouteError(`unknown training-label decision: ${decision}`, 404);
      }
      const access = await routeObjectSetAccessRequest(request, url, "write", context);
      const controlPanel = context.controlPanel.forTenant(access);
      const principal = access.principal ?? await routeObjectSetPrincipal(request, url, context);
      const actionTypeId = actionTypeTrainingLabelDecisionRoute.actionTypeId as ActionTypeId;
      const action = await actionTypeForScopeWithOverlays(context, actionTypeId, scope, access);
      if (!action) throw new ActionTrainingLabelRouteError("action type was not found", 404);
      const approval = await getActionTrainingLabelApproval(
        controlPanel,
        actionTypeTrainingLabelDecisionRoute.approvalId
      );
      requireActionTrainingLabelApprovalBinding(approval, action, scope.projectId);
      requireActionTrainingLabelReviewer(approval, action, principal);
      if (decision === "approve") {
        const sourceObjectTypeId = String(approval.payload?.sourceObjectTypeId ?? "").trim();
        const sourceObjectId = String(approval.payload?.sourceObjectId ?? "").trim();
        const target = await context.objects.get(sourceObjectTypeId, sourceObjectId, {
          mode: "read",
          principal,
          projectId: scope.projectId,
          scope: "project"
        }, { scope: "project" });
        if (!target) throw new ActionTrainingLabelRouteError("training label source object was not found", 409);
        const current = buildActionTypePreflight({
          actionType: action,
          target,
          principal,
        });
        if (
          target.updatedAt !== approval.payload?.sourceObjectUpdatedAt
          || current.target.snapshotDigest !== approval.payload?.evidenceSnapshotDigest
        ) {
          throw new ActionTrainingLabelRouteError(
            "training label source snapshot changed; reject this approval and create a new request",
            409
          );
        }
      }
      const body = await readJsonBodyWithSchema(request, trainingLabelDecisionRequestSchema);
      sendJson(response, await controlPanel.decideApproval(
        approval.approvalId,
        decision === "approve" ? "approved" : "rejected",
        {
          actor: principal.id,
          actorPrincipalId: principal.id,
          actorRoles: principal.roles,
          actorGroups: principal.groups,
          notes: body.notes,
          expectedStatus: "pending",
          expectedUpdatedAt: body.expectedUpdatedAt ?? approval.updatedAt,
          actorIsPlatformAdmin: false,
          allowSelfApproval: false
        }
      ));
    } catch (error) {
      sendRouteError(response, error);
    }
    return true;
  }

  if (request.method === "POST" && actionTypeTrainingLabelApprovalRoute) {
    try {
      const scope = actionScopeFromUrl(url);
      if (!scope.projectId) throw new ActionTrainingLabelRouteError("projectId is required", 400);
      if (!context.objects) throw new ActionTrainingLabelRouteError("object service is unavailable", 503);
      if (!context.controlPanel) throw new ActionTrainingLabelRouteError("Control Panel approval service is unavailable", 503);
      const access = await routeObjectSetAccessRequest(request, url, "write", context);
      const controlPanel = context.controlPanel.forTenant(access);
      const principal = access.principal ?? await routeObjectSetPrincipal(request, url, context);
      const actionTypeId = actionTypeTrainingLabelApprovalRoute.actionTypeId as ActionTypeId;
      const action = await actionTypeForScopeWithOverlays(context, actionTypeId, scope, access);
      if (!action) {
        throw new ActionTrainingLabelRouteError("action type is not executable in the requested project scope", 403);
      }
      const objectTypeId = url.searchParams.get("objectTypeId")?.trim();
      const objectId = url.searchParams.get("objectId")?.trim();
      if (!objectTypeId || !objectId) {
        throw new ActionTrainingLabelRouteError("objectTypeId and objectId are required", 400);
      }
      const target = await context.objects.get(objectTypeId, objectId, {
        mode: "read",
        principal,
        projectId: scope.projectId,
        scope: "project"
      }, { scope: "project" });
      if (!target) throw new ActionTrainingLabelRouteError("training label target was not found", 404);
      const evidencePreflight = buildActionTypePreflight({
        actionType: action,
        target,
        principal,
        verifiedActorMarkings: verifiedActorMarkingsForPrincipal(action, principal)
      });
      const blockedEvidence = evidencePreflight.gates.filter((gate) => (
        (gate.category === "target" || gate.category === "evidence") && gate.status === "blocked"
      ));
      if (blockedEvidence.length) {
        throw new ActionTrainingLabelRouteError(
          `training label evidence is blocked: ${blockedEvidence.map((gate) => gate.message).join("; ")}`,
          422
        );
      }
      if (!evidencePreflight.authorization.roleMatched) {
        throw new ActionTrainingLabelRouteError("ActionType labeling uses retired role authorization", 409);
      }
      if (!evidencePreflight.authorization.groupMatched) {
        throw new ActionTrainingLabelRouteError("principal does not belong to an ActionType labeling group", 403);
      }
      if (evidencePreflight.authorization.missingActorMarkings.length) {
        throw new ActionTrainingLabelRouteError(
          `principal is missing verified actor markings: ${evidencePreflight.authorization.missingActorMarkings.join(", ")}`,
          403
        );
      }
      const body = await readJsonBodyWithSchema(request, trainingLabelApprovalCreateRequestSchema);
      const approvalRequest = buildActionTrainingLabelApprovalRequest({
        actionType: action,
        projectId: scope.projectId,
        target,
        principal,
        evidenceSnapshot: evidencePreflight.target,
        request: body
      });
      const idempotencyKey = actionTrainingLabelApprovalIdempotencyKey(approvalRequest);
      const existing = (await listActionTrainingLabelApprovals(controlPanel))
        .find((approval) => approval.payload?.idempotencyKey === idempotencyKey);
      sendJson(
        response,
        existing
          ? { ok: true, kind: "control_panel_approval", generatedAt: new Date().toISOString(), approval: existing }
          : await controlPanel.createApproval(approvalRequest),
        existing ? 200 : 201
      );
    } catch (error) {
      sendRouteError(response, error);
    }
    return true;
  }

  if (request.method === "GET" && actionTypePreflightRoute) {
    try {
      const scope = actionScopeFromUrl(url);
      const draftId = url.searchParams.get("draftId")?.trim() || null;
      if (draftId && !scope.projectId) throw new ActionTrainingLabelRouteError("projectId is required for draft preflight");
      const access = await routeObjectSetAccessRequest(request, url, "read", context);
      const principal = access.principal ?? await routeObjectSetPrincipal(request, url, context);
      const actionTypeId = actionTypePreflightRoute.actionTypeId as ActionTypeId;
      const definition = await actionPreviewDefinitionForScope(context, actionTypeId, scope, access, draftId);
      const action = definition?.actionType;
      if (!action || !await actionTypeVisibleByOntologyResourceAccess(request, url, context, actionTypeId, draftId ? action.objectTypes : [])) {
        sendJson(response, { error: "action type not found in requested project scope" }, 404);
        return true;
      }
      const expectedVersion = url.searchParams.get("expectedDefinitionVersion")?.trim();
      if (expectedVersion && action.version !== expectedVersion) {
        throw new ActionTrainingLabelRouteError("Action definition version changed. Reload and check preflight again.", 409);
      }
      if (!actionTypePreflightPolicyRegistered(action)) {
        throw new ActionTrainingLabelRouteError(`action type preflight policy is not registered: ${actionTypeId}`, 501);
      }
      const objectTypeId = url.searchParams.get("objectTypeId")?.trim();
      const objectId = url.searchParams.get("objectId")?.trim();
      if (!objectTypeId || !objectId) {
        sendJson(response, { error: "objectTypeId and objectId are required for action preflight" }, 400);
        return true;
      }
      if (objectTypeId !== action.ontology.primaryObjectType) {
        throw new ActionTrainingLabelRouteError(`preflight target must be ${action.ontology.primaryObjectType}`, 422);
      }
      if (!context.objects) {
        sendJson(response, { error: "object service is unavailable for action preflight" }, 503);
        return true;
      }
      const objectScope = scope.projectId ? "project" as const : "global" as const;
      const target = await context.objects.get(objectTypeId, objectId, {
        mode: "read",
        principal,
        ...(scope.projectId ? { projectId: scope.projectId } : {}),
        scope: objectScope
      }, { scope: objectScope });
      if (!target) {
        sendJson(response, { error: "action preflight target object not found in requested project scope" }, 404);
        return true;
      }
      const trainingLabelObjectTypeId = actionTypePreflightTrainingLabelObjectTypeId(action);
      const modelFilters = { projectId: scope.projectId, actor: principal.id, organizationId: access.organizationId, spaceId: access.spaceId };
      const modelWorkspace = context.modelStudio?.snapshot && scope.projectId
        ? await Promise.all([context.modelStudio.snapshot(modelFilters), context.modelStudio.runtime()])
            .then(([snapshot, runtime]) => modelStudioWorkspaceResponse(snapshot.models, snapshot.trainingJobs, modelFilters, runtime))
        : undefined;
      const registeredModel = modelWorkspace?.models.find((model) => model.modelId === action.modelBinding?.modelId);
      const [trainingCohort, indexedTrainingLabels] = trainingLabelObjectTypeId
        ? await Promise.all([context.objects.query({
            objectTypeId: action.ontology.primaryObjectType,
            limit: 500,
            ...(scope.projectId ? { projectId: scope.projectId } : {}),
            scope: objectScope
          }, {
            mode: "read",
            principal,
            ...(scope.projectId ? { projectId: scope.projectId } : {}),
            scope: objectScope
          }), context.objects.query({
            objectTypeId: trainingLabelObjectTypeId,
            limit: 500,
            ...(scope.projectId ? { projectId: scope.projectId } : {}),
            scope: objectScope
          }, {
            mode: "read",
            principal,
            ...(scope.projectId ? { projectId: scope.projectId } : {}),
            scope: objectScope
          })]).then(([cohort, labels]) => [cohort.items, labels.items] as const)
        : [undefined, undefined] as const;
      const approvalTrainingLabels = scope.projectId && context.controlPanel
        ? await approvedActionTrainingLabelRecords(context.controlPanel.forTenant(access), action, scope.projectId)
        : [];
      const trainingLabels = mergeTrainingLabelRecords(indexedTrainingLabels, approvalTrainingLabels);
      sendJson(response, buildActionTypePreflight({
        actionType: action,
        ...(draftId ? { draftId } : {}),
        target,
        principal,
        verifiedActorMarkings: verifiedActorMarkingsForPrincipal(action, principal),
        modelRegistryAvailable: Boolean(modelWorkspace),
        ...(registeredModel ? { registeredModel } : {}),
        ...(modelWorkspace ? {
          modelRuntime: modelWorkspace.runtime,
          modelSummary: modelWorkspace.summary,
          modelTrainingJobs: modelWorkspace.trainingJobs
        } : {}),
        ...(trainingCohort ? { trainingCohort } : {}),
        ...(trainingLabels ? { trainingLabels } : {})
      }));
    } catch (error) {
      sendRouteError(response, error);
    }
    return true;
  }

  return false;
}

function requireActionApprovedLabelPublisher(
  action: ActionTypeDefinition,
  principal: Awaited<ReturnType<typeof routeObjectSetPrincipal>>
): void {
  const publisherRoles = action.authorization?.approvalRoles ?? [];
  const publisherGroups = action.authorization?.approvalGroups ?? [];
  if (publisherRoles.length) {
    throw new ActionTrainingLabelRouteError("ActionType approved-label publishing uses retired role authorization", 409);
  }
  if (!publisherGroups.length) {
    throw new ActionTrainingLabelRouteError("action type has no approved-label publishing authority", 422);
  }
  if (publisherGroups.length && !publisherGroups.some((group) => (principal.groups ?? []).includes(group))) {
    throw new ActionTrainingLabelRouteError("principal does not belong to an ActionType approved-label publishing group", 403);
  }
  const retiredMarkings = action.authorization?.requiredActorMarkings ?? [];
  if (retiredMarkings.length) {
    throw new ActionTrainingLabelRouteError(
      `ActionType uses retired actor-marking authorization: ${retiredMarkings.join(", ")}`,
      409
    );
  }
}

async function listActionTrainingLabelApprovals(
  controlPanel: PlatformControlPanelService
): Promise<ControlPanelApprovalRecord[]> {
  const approvals: ControlPanelApprovalRecord[] = [];
  let cursor: { createdAt: string; approvalId: string } | undefined;
  const seenCursors = new Set<string>();
  do {
    const response = await controlPanel.approvals({
      moduleId: "actions",
      limit: 500,
      ...(cursor ? { cursor } : {})
    });
    approvals.push(...response.items.filter((approval) => approval.payload?.kind === "action_training_label"));
    cursor = response.page.nextCursor ?? undefined;
    if (cursor) {
      const cursorKey = `${cursor.createdAt}\u001f${cursor.approvalId}`;
      if (seenCursors.has(cursorKey)) {
        throw new ActionTrainingLabelRouteError("training label approval cursor did not advance", 503);
      }
      seenCursors.add(cursorKey);
    }
  } while (cursor);
  return approvals;
}

async function getActionTrainingLabelApproval(
  controlPanel: PlatformControlPanelService,
  approvalId: string
): Promise<ControlPanelApprovalRecord> {
  const approval = controlPanel.getApproval
    ? await controlPanel.getApproval(approvalId)
    : (await listActionTrainingLabelApprovals(controlPanel)).find((candidate) => candidate.approvalId === approvalId);
  if (!approval) throw new ActionTrainingLabelRouteError("training label approval was not found", 404);
  return approval;
}

function requireActionTrainingLabelApprovalBinding(
  approval: ControlPanelApprovalRecord,
  action: ActionTypeDefinition,
  projectId: string
): void {
  const payload = approval.payload;
  const actionResourceId = action.resourceId?.trim() || action.projectBinding?.resourceId?.trim();
  const actionResourceType = action.resourceType?.trim() || action.projectBinding?.resourceType?.trim();
  if (
    approval.moduleId !== "actions"
    || payload?.kind !== "action_training_label"
    || payload.projectId !== projectId
    || payload.actionResourceId !== actionResourceId
    || payload.actionResourceType !== actionResourceType
    || payload.actionTypeId !== action.id
    || payload.actionTypeVersion !== action.version
    || payload.preflightPolicyId !== action.preflight?.id
    || payload.preflightPolicyVersion !== action.preflight?.version
  ) {
    throw new ActionTrainingLabelRouteError("training label approval is not bound to the current published contract", 409);
  }
}

function requireActionTrainingLabelReviewer(
  approval: ControlPanelApprovalRecord,
  action: ActionTypeDefinition,
  principal: Awaited<ReturnType<typeof routeObjectSetPrincipal>>
): void {
  const reviewerId = principal.id?.trim();
  const requesterId = approval.requestedByPrincipalId?.trim() || approval.requestedBy?.trim();
  if (!reviewerId) throw new ActionTrainingLabelRouteError("verified reviewer principal is required", 403);
  if (requesterId?.toLocaleLowerCase() === reviewerId.toLocaleLowerCase()) {
    throw new ActionTrainingLabelRouteError("training label requester cannot approve their own request", 403);
  }
  const approvalRoles = action.authorization?.approvalRoles ?? [];
  const approvalGroups = action.authorization?.approvalGroups ?? [];
  if (approvalRoles.length) {
    throw new ActionTrainingLabelRouteError("training label review uses retired role authorization", 409);
  }
  if (!approvalGroups.length) {
    throw new ActionTrainingLabelRouteError("training label review has no published approval authority", 422);
  }
  if (approvalGroups.length && !approvalGroups.some((group) => (principal.groups ?? []).includes(group))) {
    throw new ActionTrainingLabelRouteError(`training label review requires one of groups: ${approvalGroups.join(", ")}`, 403);
  }
}

async function approvedActionTrainingLabelRecords(
  controlPanel: PlatformControlPanelService,
  actionType: ActionTypeDefinition,
  projectId: string
): Promise<PlatformObjectRecord[]> {
  return (await listActionTrainingLabelApprovals(controlPanel))
    .map((approval) => actionTrainingLabelRecordFromApproval(actionType, projectId, approval))
    .filter((record): record is PlatformObjectRecord => Boolean(record));
}

function mergeTrainingLabelRecords(
  indexed: PlatformObjectRecord[] | undefined,
  approved: PlatformObjectRecord[]
): PlatformObjectRecord[] | undefined {
  if (!indexed && !approved.length) return undefined;
  const records = new Map<string, PlatformObjectRecord>();
  for (const record of [...(indexed ?? []), ...approved]) {
    records.set(`${record.objectTypeId}:${record.objectId}`, record);
  }
  return [...records.values()];
}

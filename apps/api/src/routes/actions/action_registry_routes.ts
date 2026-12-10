import type { IncomingMessage, ServerResponse } from "node:http";
import { z } from "zod";
import type {
  ActionParameterOptionsRequest,
  ActionTypeRegistryResponse,
  ActionTypeId,
  ActionTypeValidationRequest
} from "#shared/actions";
import type { ActionTestRunEvidenceListResponse, ActionTestRunRequest } from "#shared/action-test-runs";
import { ontologyScopedResourceKey } from "#shared/ontology";
import {
  actionAuthorizationUsesPrincipalConstraints,
  actionAuthorizationUsesSecurityConstraints
} from "#shared/actions";
import {
  buildActionTypeRegistryConfigurationRouteResponse,
  buildActionTypeRegistryValidationRouteResponse,
  buildActionTypeRouteResponse,
  buildActionValidationDetailRouteResponse,
  buildActionValidationListRouteResponse
} from "../../actions/registry/registry_route_model.js";
import { readActionTypeValidationRequest } from "../../actions/validation/action_validation_service.js";
import { actionInlineEditEligibility } from "../../actions/execution/action_inline_edit_service.js";
import {
  actionRegistryForScopeWithOverlays,
  actionTypeForScopeWithOverlays,
  actionValidationSupportedForScope,
  validateActionRegistryForScopeWithOverlays
} from "../../actions/registry/service.js";
import type {
  PlatformActionService,
  PlatformFoundryConfigService,
  PlatformIdentityService,
  PlatformObjectService,
  PlatformOntologyService
} from "../../core/runtime/platform_runtime_services.js";
import type { PlatformLogicService } from "../../core/runtime/platform_runtime_services.js";
import type { ActionLogicEvidenceCheckRequest, ActionLogicEvidenceCheckResponse } from "#shared/actions";
import { createActionLogicEvidenceVerifier } from "../../actions/evidence/action_logic_evidence.js";
import { HttpRouteError } from "../../http/route_helpers.js";
import type { PlatformPersistenceService } from "../../core/persistence/platform_persistence_service.js";
import { sendJson } from "../../http/http.js";
import { matchRoutePath, readJsonBodyWithSchema, readPositiveIntegerQueryParam, sendRouteError } from "../../http/route_helpers.js";
import { requestIdSchema, requestPositiveIntegerSchema, requestStrictObject, requestStringListSchema, requestTextSchema } from "../../http/request_schema.js";
import { savedObjectSetTargetPolicy } from "../../core/runtime/runtime_env.js";
import type { PlatformTenantScope } from "../../platform/tenancy/platform_tenant_scope.js";
import type { DeveloperApplicationService } from "../../platform/developer-applications/developer_application_service.js";

const actionParameterOptionsRequestSchema: z.ZodType<ActionParameterOptionsRequest> = requestStrictObject({
  parameters: z.record(z.string(), z.json()).optional(),
  query: requestTextSchema.optional(),
  limit: requestPositiveIntegerSchema.max(10_000).optional()
});

const actionTypeValidationRequestSchema = requestStrictObject({
  operation: requestIdSchema.optional(),
  actionTypeId: requestIdSchema.optional(),
  target: requestTextSchema.optional(),
  savedObjectSetId: requestIdSchema.optional(),
  executionTarget: z.record(z.string(), z.json()).optional(),
  targetValidation: z.record(z.string(), z.json()).optional(),
  parameters: z.record(z.string(), z.json()).optional(),
  evidenceRefs: requestStringListSchema.optional(),
  evidencePackageRefs: requestStringListSchema.optional(),
  actor: z.record(z.string(), z.json()).optional(),
  objectMarkings: requestStringListSchema.optional(),
  phase: requestIdSchema.optional()
});
import type { PlatformProjectService } from "../../platform/projects/platform_project_contract.js";
import {
  PLATFORM_PERMISSION_PLATFORM_ADMIN,
  type PlatformAuthService
} from "../../platform/identity/platform_auth.js";
import { routeObjectSetPrincipal } from "../access/route_object_set_principal.js";
import {nativeObjectSourceRouteAccessRequest as routeObjectSetAccessRequest} from "../capabilities/native_object_source_access.js";
import { requireRoutePermission } from "../route_auth.js";
import { requireApplicationRestriction } from "../applications/application_restrictions.js";
import { actionParameterOptions } from "../../actions/validation/action_parameter_dropdown.js";
import { actionScopeFromUrl, actionTypeVisibleByOntologyResourceAccess } from "./action_route_common.js";
import { resolveRouteOntologyProjectResourceVisibility } from "../ontology/ontology_project_access.js";
import { validatePlatformActionRegistry } from "../../actions/validation/platform_action_registry_validation.js";
import { prepareGovernedWriteProposalRequest } from "../../actions/proposals/write_proposal_request_service.js";
import { actionTestRunDefinitionDigest, buildActionTestRunPlan } from "../../actions/test-run/action_test_run_plan.js";
import { platformActionResourceAccessBlockers } from "../../actions/execution/platform_action_resource_authorizer.js";
import type { ActionAttachmentService } from "../../actions/attachments/action_attachment_service.js";
import type { ActionMediaService } from "../../actions/attachments/action_media_service.js";
import type { PlatformActionTestRunService } from "../../actions/test-run/action_test_run_service.js";
import { actionPreviewDefinitionForScope } from "./action_preview_definition.js";

const actionTestRunRequestSchema: z.ZodType<ActionTestRunRequest> = requestStrictObject({
  definitionVersion: requestTextSchema,
  expectedDefinitionDigest: z.string().regex(/^sha256:[a-f0-9]{64}$/u).optional(),
  parameters: z.record(z.string(), z.json()).optional(),
  target: requestTextSchema.optional(),
  savedObjectSetId: requestIdSchema.optional(),
  acknowledgedExternalCallDigest: requestTextSchema.optional()
});
const actionLogicEvidenceCheckSchema: z.ZodType<ActionLogicEvidenceCheckRequest> = requestStrictObject({
  definitionVersion: requestTextSchema,
  logicEvidence: requestStrictObject({ runId: requestIdSchema,
    inputVersion: z.string().regex(/^sha256:[a-f0-9]{64}$/u), resultVersion: z.string().regex(/^sha256:[a-f0-9]{64}$/u) }),
  parameters: z.record(z.string(), z.json()).optional()
});

export interface ActionRegistryRouteContext {
  logic?: Pick<PlatformLogicService, "getRun">;
  actions: PlatformActionService;
  foundryConfig?: PlatformFoundryConfigService;
  objects?: PlatformObjectService;
  identity?: PlatformIdentityService;
  auth?: PlatformAuthService;
  persistence?: PlatformPersistenceService;
  projects?: PlatformProjectService;
  developerApplications?: DeveloperApplicationService;
  attachments?: ActionAttachmentService;
  media?: ActionMediaService;
  ontology?: Pick<PlatformOntologyService, "registry">;
  actionTestRuns?: PlatformActionTestRunService;
  namespace?: string;
}

export async function handleActionRegistryRoutes(
  request: IncomingMessage,
  response: ServerResponse,
  url: URL,
  context: ActionRegistryRouteContext,
  _actionTenant: PlatformTenantScope
): Promise<boolean> {
  const { actions } = context;
  const evidenceRoute = matchRoutePath(url, "/api/action-types/:actionTypeId/logic-evidence-check");
  if (request.method === "POST" && evidenceRoute) {
    try {
      const scope = actionScopeFromUrl(url), actionTypeId = evidenceRoute.actionTypeId as ActionTypeId;
      const principal = await routeObjectSetPrincipal(request, url, context);
      const access = await routeObjectSetAccessRequest(request, url, "write", context, principal);
      const definition = await actionPreviewDefinitionForScope(context, actionTypeId, scope, access, url.searchParams.get("draftId"));
      const actionType = definition?.actionType;
      if (!actionType || !await actionTypeVisibleByOntologyResourceAccess(request, url, context, actionTypeId)) {
        throw new HttpRouteError("action type not found in requested project scope", 404);
      }
      await requireApplicationRestriction(request, {operation: "actions.validate", projectId: scope.projectId,
        resources: [{kind: "action_type", id: actionTypeId}]}, context);
      const body = await readJsonBodyWithSchema(request, actionLogicEvidenceCheckSchema);
      if (body.definitionVersion !== actionType.version) throw new HttpRouteError("Action definition version changed", 409);
      if (!context.logic) throw new HttpRouteError("Action Logic evidence verification is unavailable", 503);
      const receipt = await createActionLogicEvidenceVerifier({logic: context.logic, projects: context.projects})({
        reference: body.logicEvidence, actionType, parameters: body.parameters ?? {}, scope: {
          projectId: scope.projectId ?? actionType.projectId, organizationId: access.organizationId, spaceId: access.spaceId,
          actor: principal.id, actorGroups: principal.groups, actorPermissions: principal.permissions, actorMarkingIds: principal.markingIds
        }
      });
      const result: ActionLogicEvidenceCheckResponse = {kind: "action_logic_evidence_check", actionTypeId,
        actionTypeVersion: actionType.version, definitionSource: url.searchParams.get("draftId") ? "saved-draft" : "published-action",
        verified: true, receipt, approvalPerformed: false, canExecute: false};
      sendJson(response, result);
    } catch (error) { sendRouteError(response, error); }
    return true;
  }

  if (request.method === "GET" && url.pathname === "/api/action-types") {
    const scope = actionScopeFromUrl(url);
    const access = await routeObjectSetAccessRequest(request, url, "read", context);
    const { registry, publishedOverlayBindings } = await actionRegistryForScopeWithOverlays(context, scope, access);
    const visible = await actionRegistryWithOntologyResourceAccess(request, url, context, registry);
    const visibleIdentities = new Set(visible.actionTypes.map(ontologyScopedResourceKey));
    sendJson(response, {
      ...visible,
      publishedOverlayBindings: publishedOverlayBindings.filter((binding) => visibleIdentities.has(ontologyScopedResourceKey(binding)))
    });
    return true;
  }

  if (request.method === "GET" && url.pathname === "/api/action-types/config") {
    const scope = actionScopeFromUrl(url);
    const access = await routeObjectSetAccessRequest(request, url, "read", context);
    const actionTypes = (await actionRegistryForScopeWithOverlays(context, scope, access)).registry;
    sendJson(response, buildActionTypeRegistryConfigurationRouteResponse(actionTypes));
    return true;
  }

  if (request.method === "GET" && url.pathname === "/api/action-types/validation") {
    const scope = actionScopeFromUrl(url);
    const access = await routeObjectSetAccessRequest(request, url, "read", context);
    const actionTypes = (await actionRegistryForScopeWithOverlays(context, scope, access)).registry;
    sendJson(response, buildActionTypeRegistryValidationRouteResponse(actionTypes));
    return true;
  }

  if (request.method === "GET" && url.pathname === "/api/action-types/registry-validation") {
    const scope = actionScopeFromUrl(url);
    const access = await routeObjectSetAccessRequest(request, url, "read", context);
    const registry = (await actionRegistryForScopeWithOverlays(context, scope, access)).registry;
    const visibleRegistry = await actionRegistryWithOntologyResourceAccess(request, url, context, registry);
    sendJson(response, scope.projectId
      ? validatePlatformActionRegistry(visibleRegistry)
      : await validateActionRegistryForScopeWithOverlays(context, scope, access));
    return true;
  }

  const actionTypeParameterOptionsRoute = matchRoutePath(
    url,
    "/api/action-types/:actionTypeId/parameters/:parameterId/options"
  );
  if (request.method === "POST" && actionTypeParameterOptionsRoute) {
    try {
      const scope = actionScopeFromUrl(url);
      const access = await routeObjectSetAccessRequest(request, url, "read", context);
      const principal = access.principal ?? await routeObjectSetPrincipal(request, url, context);
      const actionTypeId = actionTypeParameterOptionsRoute.actionTypeId as ActionTypeId;
      const action = await actionTypeForScopeWithOverlays(context, actionTypeId, scope, access);
      if (!action || !await actionTypeVisibleByOntologyResourceAccess(request, url, context, actionTypeId)) {
        sendJson(response, { error: "action type not found in requested project scope" }, 404);
        return true;
      }
      const body = await readJsonBodyWithSchema(request, actionParameterOptionsRequestSchema);
      const result = await actionParameterOptions(
        action,
        actionTypeParameterOptionsRoute.parameterId,
        body,
        { objects: context.objects, access, principal }
      );
      sendJson(response, result.ok ? result.value : { error: result.error }, result.ok ? 200 : result.status);
    } catch (error) {
      sendRouteError(response, error);
    }
    return true;
  }

  if (request.method === "GET" && url.pathname === "/api/action-validations") {
    await requireActionValidationAuditAccess(request, context);
    const limit = readPositiveIntegerQueryParam(url, "limit", 20);
    sendJson(response, buildActionValidationListRouteResponse(await actions.listValidations(limit)));
    return true;
  }

  const actionValidationRoute = matchRoutePath(url, "/api/action-validations/:validationId");
  if (request.method === "GET" && actionValidationRoute) {
    try {
      await requireActionValidationAuditAccess(request, context);
      sendJson(response, buildActionValidationDetailRouteResponse(
        await actions.getValidation(actionValidationRoute.validationId)
      ));
    } catch (error) {
      sendRouteError(response, error);
    }
    return true;
  }

  const actionTypeInlineEditEligibilityRoute = matchRoutePath(
    url,
    "/api/action-types/:actionTypeId/inline-edit-eligibility"
  );
  if (request.method === "GET" && actionTypeInlineEditEligibilityRoute) {
    try {
      const scope = actionScopeFromUrl(url);
      const access = await routeObjectSetAccessRequest(request, url, "read", context);
      const action = await actionTypeForScopeWithOverlays(
        context,
        actionTypeInlineEditEligibilityRoute.actionTypeId as ActionTypeId,
        scope,
        access
      );
      if (!action || !await actionTypeVisibleByOntologyResourceAccess(
        request,
        url,
        context,
        actionTypeInlineEditEligibilityRoute.actionTypeId
      )) {
        sendJson(response, { error: "action type not found in requested project scope" }, 404);
        return true;
      }
      sendJson(response, {
        ok: true,
        kind: "action_inline_edit_eligibility",
        generatedAt: new Date().toISOString(),
        eligibility: actionInlineEditEligibility(action)
      });
    } catch (error) {
      sendRouteError(response, error);
    }
    return true;
  }

  const actionTypeTestRunPlanRoute = matchRoutePath(
    url,
    "/api/action-types/:actionTypeId/test-run/plan"
  );
  const actionTypeTestRunRoute = matchRoutePath(
    url,
    "/api/action-types/:actionTypeId/test-run"
  );
  const actionTypeTestRunEvidenceRoute = matchRoutePath(
    url,
    "/api/action-types/:actionTypeId/test-runs"
  );
  if (request.method === "GET" && actionTypeTestRunEvidenceRoute) {
    try {
      const scope = actionScopeFromUrl(url);
      const actionTypeId = actionTypeTestRunEvidenceRoute.actionTypeId as ActionTypeId;
      const principal = await routeObjectSetPrincipal(request, url, context);
      const access = await routeObjectSetAccessRequest(request, url, "write", context, principal);
      const definition = await actionPreviewDefinitionForScope(
        context,
        actionTypeId,
        scope,
        access,
        url.searchParams.get("draftId")
      );
      if (!definition || !await actionTypeVisibleByOntologyResourceAccess(request, url, context, actionTypeId)) {
        sendJson(response, { error: "action type not found in requested project scope" }, 404);
        return true;
      }
      const { actionType, branchId } = definition;
      await requireApplicationRestriction(request, {
        operation: "actions.validate",
        projectId: scope.projectId,
        resources: [{ kind: "action_type", id: actionTypeId }]
      }, context);
      if (!context.actionTestRuns) {
        sendJson(response, { error: "Action Test Run evidence service is unavailable." }, 501);
        return true;
      }
      if (!access.organizationId || !access.spaceId) {
        sendJson(response, { error: "Action Test Run evidence requires explicit tenant scope." }, 422);
        return true;
      }
      const limitText = url.searchParams.get("limit");
      const limit = limitText === null ? 25 : Number(limitText);
      sendJson(response, {
        kind: "action_test_run_evidence_list",
        actionTypeId,
        definitionDigest: actionTestRunDefinitionDigest(actionType),
        records: await context.actionTestRuns.listEvidence({
          actionTypeId,
          organizationId: access.organizationId,
          spaceId: access.spaceId,
          projectId: scope.projectId ?? actionType.projectId,
          ...(branchId ? { branchId } : {}),
          limit
        })
      } satisfies ActionTestRunEvidenceListResponse);
    } catch (error) {
      sendRouteError(response, error);
    }
    return true;
  }
  if (request.method === "POST" && (actionTypeTestRunPlanRoute || actionTypeTestRunRoute)) {
    try {
      const scope = actionScopeFromUrl(url);
      const actionTypeId = (actionTypeTestRunPlanRoute?.actionTypeId ?? actionTypeTestRunRoute?.actionTypeId) as ActionTypeId;
      const principal = await routeObjectSetPrincipal(request, url, context);
      const access = await routeObjectSetAccessRequest(request, url, "write", context, principal);
      const definition = await actionPreviewDefinitionForScope(
        context,
        actionTypeId,
        scope,
        access,
        url.searchParams.get("draftId")
      );
      if (!definition || !await actionTypeVisibleByOntologyResourceAccess(request, url, context, actionTypeId)) {
        sendJson(response, { error: "action type not found in requested project scope" }, 404);
        return true;
      }
      const { actionType, branchId } = definition;
      await requireApplicationRestriction(request, {
        operation: "actions.validate",
        projectId: scope.projectId,
        resources: [{ kind: "action_type", id: actionTypeId }]
      }, context);
      const body = await readJsonBodyWithSchema(request, actionTestRunRequestSchema);
      const prepared = await prepareGovernedWriteProposalRequest({
        question: `Action Test Run plan for ${actionType.title}`,
        actionTypeId,
        operation: "unknown",
        projectId: scope.projectId ?? actionType.projectId,
        resourceId: scope.resourceId ?? actionType.resourceId,
        resourceType: scope.resourceType ?? actionType.resourceType,
        organizationId: access.organizationId,
        spaceId: access.spaceId,
        requestedBy: principal.id,
        target: body.target,
        savedObjectSetId: body.savedObjectSetId,
        parameters: body.parameters,
        persist: false
      }, {
        actions,
        actionType,
        objects: context.objects,
        access,
        principal,
        attachments: context.attachments,
        media: context.media,
        ontology: context.ontology,
        targetPolicy: {
          ...savedObjectSetTargetPolicy(),
          // Test Run never applies Ontology edits, so it does not inherit the
          // production-only requirement to materialize a Saved ObjectSet.
          requireSavedObjectSet: false
        }
      });
      const resourceAccessBlockers = context.projects
        ? await platformActionResourceAccessBlockers({
            actionType,
            principal,
            projects: context.projects,
            scope: {
              projectId: scope.projectId ?? actionType.projectId,
              organizationId: access.organizationId,
              spaceId: access.spaceId
            },
            ...(prepared.ok && prepared.request.interfaceResolutions
              ? { interfaceResolutions: prepared.request.interfaceResolutions }
              : {})
          })
        : ["Current Action project-resource authorization service is unavailable."];
      const plan = buildActionTestRunPlan({
        actionType,
        principal,
        request: body,
        ...(prepared.ok
          ? { normalizedParameters: prepared.request.parameters ?? {} }
          : { preparationBlockers: [prepared.body.error] }),
        resourceAccessBlockers,
        organizationId: access.organizationId
      });
      if (!actionTypeTestRunRoute) {
        sendJson(response, plan);
        return true;
      }
      if (body.expectedDefinitionDigest && body.expectedDefinitionDigest !== plan.definitionDigest) {
        sendJson(response, { error: "The saved Action definition changed. Check Test Run again before executing.", code: "action_test_run_definition_changed", plan }, 409);
        return true;
      }
      if (plan.status !== "ready") {
        sendJson(response, { error: "Action Test Run execution requires a ready eligibility plan.", plan }, 422);
        return true;
      }
      if (!context.actionTestRuns) {
        sendJson(response, { error: "Action Test Run execution service is unavailable." }, 501);
        return true;
      }
      sendJson(response, await context.actionTestRuns.execute({
        actionType,
        principal,
        plan,
        ...(branchId ? { branchId } : {}),
        request: prepared.ok ? prepared.request : {
          question: `Action Test Run for ${actionType.title}`,
          actionTypeId,
          projectId: scope.projectId ?? actionType.projectId,
          organizationId: access.organizationId,
          spaceId: access.spaceId,
          requestedBy: principal.id,
          parameters: body.parameters
        }
      }));
    } catch (error) {
      sendRouteError(response, error);
    }
    return true;
  }

  const actionTypeRoute = matchRoutePath(url, "/api/action-types/:actionTypeId");
  const actionTypeValidationRoute = matchRoutePath(url, "/api/action-types/:actionTypeId/validate");
  if (actionTypeRoute || actionTypeValidationRoute) {
    const actionTypeId = (actionTypeRoute?.actionTypeId ?? actionTypeValidationRoute?.actionTypeId) as ActionTypeId;
    if (actionTypeRoute) {
      try {
        if (request.method === "GET") {
          const scope = actionScopeFromUrl(url);
          const access = await routeObjectSetAccessRequest(request, url, "read", context);
          const action = await actionTypeForScopeWithOverlays(context, actionTypeId, scope, access);
          if (!action || !await actionTypeVisibleByOntologyResourceAccess(request, url, context, actionTypeId)) {
            sendJson(response, { error: "action type not found in requested project scope" }, 404);
            return true;
          }
          sendJson(response, buildActionTypeRouteResponse(action, new Date().toISOString()));
          return true;
        }
      } catch (error) {
        sendRouteError(response, error);
        return true;
      }
    }
    if (actionTypeValidationRoute) {
      try {
        if (request.method === "POST") {
          if (!await actionTypeVisibleByOntologyResourceAccess(request, url, context, actionTypeId)) {
            sendJson(response, { error: "action type not found in requested project scope" }, 404);
            return true;
          }
          const body = readActionTypeValidationRequest(
            await readJsonBodyWithSchema(request, actionTypeValidationRequestSchema) as ActionTypeValidationRequest
          );
          const scope = actionScopeFromUrl(url);
          await requireApplicationRestriction(request, {
            operation: "actions.validate",
            projectId: scope.projectId,
            resources: [{ kind: "action_type", id: actionTypeId }]
          }, context);
          const principal = await routeObjectSetPrincipal(request, url, context);
          const access = await routeObjectSetAccessRequest(request, url, "read", context, principal);
          const validationScope = {...scope, ...access};
          if (!await actionValidationSupportedForScope(context, actionTypeId, scope, access)) {
            sendJson(response, { error: "action type validation is not supported for Foundry Config action overlays" }, 501);
            return true;
          }
          const validation = await actions.validateRequest(actionTypeId, body, {
            scope: validationScope,
            objects: context.objects,
            principal,
            targetPolicy: savedObjectSetTargetPolicy()
          });
          sendJson(response, validation.body, validation.status);
          return true;
        }
      } catch (error) {
        sendRouteError(response, error);
        return true;
      }
    }
  }

  return false;
}

async function actionRegistryWithOntologyResourceAccess(
  request: IncomingMessage,
  url: URL,
  context: ActionRegistryRouteContext,
  registry: ActionTypeRegistryResponse
): Promise<ActionTypeRegistryResponse> {
  if (!actionScopeFromUrl(url).projectId) return registry;
  const visibility = await resolveRouteOntologyProjectResourceVisibility(request, {
    auth: context.auth,
    projects: context.projects,
    scope: actionScopeFromUrl(url),
    area: "action registry"
  });
  const actionTypes = registry.actionTypes.filter((action) => visibility.canView({
    resourceKind: "action_type",
    resourceId: action.id
  }));
  return {
    ...registry,
    actionTypes,
    summary: visibleActionRegistrySummary(actionTypes)
  };
}

function visibleActionRegistrySummary(actionTypes: ActionTypeRegistryResponse["actionTypes"]): ActionTypeRegistryResponse["summary"] {
  return {
    actionTypes: actionTypes.length,
    executorV0Supported: actionTypes.filter((action) => action.executionMode === "executor_v0" && action.executor?.supported).length,
    blocked: actionTypes.filter((action) => action.executionMode === "blocked").length,
    approvalRequired: actionTypes.filter((action) => action.approvalRequired).length,
    roleProtected: actionTypes.filter((action) =>
      actionAuthorizationUsesPrincipalConstraints(action.authorization)
    ).length,
    markingProtected: actionTypes.filter((action) =>
      actionAuthorizationUsesSecurityConstraints(action.authorization)
    ).length
  };
}

async function requireActionValidationAuditAccess(
  request: IncomingMessage,
  context: ActionRegistryRouteContext
): Promise<void> {
  await requireRoutePermission(
    request,
    context.auth,
    PLATFORM_PERMISSION_PLATFORM_ADMIN,
    "action validation audit access requires platform admin permission"
  );
}

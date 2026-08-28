import type { IncomingMessage, ServerResponse } from "node:http";
import { z } from "zod";
import type {
  ActionParameterOptionsRequest,
  ActionTypeRegistryResponse,
  ActionTypeId,
  ActionTypeValidationRequest
} from "#shared/actions";
import type { ActionTestRunRequest } from "#shared/action-test-runs";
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
} from "../actions/registry/registry_route_model.js";
import { readActionTypeValidationRequest } from "../actions/validation/action_validation_service.js";
import { actionInlineEditEligibility } from "../actions/execution/action_inline_edit_service.js";
import {
  actionRegistryForScopeWithOverlays,
  actionTypeForScopeWithOverlays,
  actionValidationSupportedForScope,
  validateActionRegistryForScopeWithOverlays
} from "../actions/registry/service.js";
import { actionTypeDefinitionFromFoundryConfigDraft } from "../actions/registry/foundry_config_action_overlays.js";
import type {
  PlatformActionService,
  PlatformFoundryConfigService,
  PlatformIdentityService,
  PlatformObjectService,
  PlatformOntologyService
} from "../core/runtime/platform_runtime_services.js";
import type { PlatformPersistenceService } from "../core/persistence/platform_persistence_service.js";
import { sendJson } from "../http/http.js";
import { matchRoutePath, readJsonBodyWithSchema, readPositiveIntegerQueryParam, sendRouteError } from "../http/route_helpers.js";
import { requestIdSchema, requestPositiveIntegerSchema, requestStrictObject, requestStringListSchema, requestTextSchema } from "../http/request_schema.js";
import { savedObjectSetTargetPolicy } from "../core/runtime/runtime_env.js";
import type { PlatformTenantScope } from "../platform/tenancy/platform_tenant_scope.js";
import type { DeveloperApplicationService } from "../platform/developer-applications/developer_application_service.js";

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
import type { PlatformProjectService } from "../platform/projects/platform_project_contract.js";
import {
  PLATFORM_PERMISSION_PLATFORM_ADMIN,
  type PlatformAuthService
} from "../platform/identity/platform_auth.js";
import { routeObjectSetAccessRequest, routeObjectSetPrincipal } from "./route_object_set_principal.js";
import { requireRoutePermission } from "./route_auth.js";
import { requireApplicationRestriction } from "./application_restrictions.js";
import { actionParameterOptions } from "../actions/validation/action_parameter_dropdown.js";
import { actionScopeFromUrl } from "./action_route_common.js";
import { resolveRouteOntologyProjectResourceVisibility } from "./ontology/ontology_project_access.js";
import { validatePlatformActionRegistry } from "../actions/validation/platform_action_registry_validation.js";
import { prepareGovernedWriteProposalRequest } from "../actions/proposals/write_proposal_request_service.js";
import { buildActionTestRunPlan } from "../actions/test-run/action_test_run_plan.js";
import { platformActionResourceAccessBlockers } from "../actions/execution/platform_action_resource_authorizer.js";
import type { ActionAttachmentService } from "../actions/attachments/action_attachment_service.js";
import type { ActionMediaService } from "../actions/attachments/action_media_service.js";
import type { PlatformActionTestRunService } from "../actions/test-run/action_test_run_service.js";

const actionTestRunRequestSchema: z.ZodType<ActionTestRunRequest> = requestStrictObject({
  definitionVersion: requestTextSchema,
  parameters: z.record(z.string(), z.json()).optional(),
  target: requestTextSchema.optional(),
  savedObjectSetId: requestIdSchema.optional(),
  acknowledgedExternalCallDigest: requestTextSchema.optional()
});

export interface ActionRegistryRouteContext {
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
}

export async function handleActionRegistryRoutes(
  request: IncomingMessage,
  response: ServerResponse,
  url: URL,
  context: ActionRegistryRouteContext,
  _actionTenant: PlatformTenantScope
): Promise<boolean> {
  const { actions } = context;

  if (request.method === "GET" && url.pathname === "/api/action-types") {
    const scope = actionScopeFromUrl(url);
    const access = await routeObjectSetAccessRequest(request, url, "read", context);
    const registry = (await actionRegistryForScopeWithOverlays(context, scope, access)).registry;
    sendJson(response, await actionRegistryWithOntologyResourceAccess(request, url, context, registry));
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
      const actionType = await actionTypeForTestRunScope(
        context,
        actionTypeId,
        scope,
        access,
        url.searchParams.get("draftId")
      );
      if (!actionType || !await actionTypeVisibleByOntologyResourceAccess(request, url, context, actionTypeId)) {
        sendJson(response, { error: "action type not found in requested project scope" }, 404);
        return true;
      }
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
        records: await context.actionTestRuns.listEvidence({
          actionTypeId,
          organizationId: access.organizationId,
          spaceId: access.spaceId,
          projectId: scope.projectId ?? actionType.projectId,
          limit
        })
      });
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
      const actionType = await actionTypeForTestRunScope(
        context,
        actionTypeId,
        scope,
        access,
        url.searchParams.get("draftId")
      );
      if (!actionType || !await actionTypeVisibleByOntologyResourceAccess(request, url, context, actionTypeId)) {
        sendJson(response, { error: "action type not found in requested project scope" }, 404);
        return true;
      }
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
          const access = {
            mode: "read" as const,
            principal,
            ...scope
          };
          if (!await actionValidationSupportedForScope(context, actionTypeId, scope, access)) {
            sendJson(response, { error: "action type validation is not supported for Foundry Config action overlays" }, 501);
            return true;
          }
          const validation = await actions.validateRequest(actionTypeId, body, {
            scope,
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

async function actionTypeForTestRunScope(
  context: ActionRegistryRouteContext,
  actionTypeId: ActionTypeId,
  scope: ReturnType<typeof actionScopeFromUrl>,
  access: Awaited<ReturnType<typeof routeObjectSetAccessRequest>>,
  requestedDraftId: string | null
) {
  const draftId = requestedDraftId?.trim();
  if (!draftId) return actionTypeForScopeWithOverlays(context, actionTypeId, scope, access);
  if (!context.foundryConfig) return undefined;
  const draft = await context.foundryConfig.getDraft(draftId, {
    ...scope,
    ...(access.organizationId ? { organizationId: access.organizationId } : {}),
    ...(access.spaceId ? { spaceId: access.spaceId } : {})
  });
  const actionType = actionTypeDefinitionFromFoundryConfigDraft(draft, { allowSavedDraft: true });
  if (!actionType || actionType.id !== actionTypeId) return undefined;
  if (scope.projectId && actionType.projectId !== scope.projectId) return undefined;
  if (scope.resourceId && actionType.resourceId !== scope.resourceId) return undefined;
  if (scope.resourceType && actionType.resourceType !== scope.resourceType) return undefined;
  return actionType;
}

async function actionTypeVisibleByOntologyResourceAccess(
  request: IncomingMessage,
  url: URL,
  context: ActionRegistryRouteContext,
  actionTypeId: string
): Promise<boolean> {
  if (!actionScopeFromUrl(url).projectId) return true;
  const visibility = await resolveRouteOntologyProjectResourceVisibility(request, {
    auth: context.auth,
    projects: context.projects,
    scope: actionScopeFromUrl(url),
    area: "action registry"
  });
  return visibility.canView({ resourceKind: "action_type", resourceId: actionTypeId });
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

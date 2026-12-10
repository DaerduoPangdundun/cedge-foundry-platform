import type { IncomingMessage, ServerResponse } from "node:http";
import { z } from "zod";
import { sendJson } from "../../http/http.js";
import {
  HttpRouteError,
  matchRoutePath,
  readJsonBodyWithSchema
} from "../../http/route_helpers.js";
import { requestIdSchema, requestStrictObject, requestTextSchema } from "../../http/request_schema.js";
import type {
  PlatformActionService,
  PlatformControlPanelService,
  PlatformFoundryConfigService,
  PlatformLogicService,
  PlatformObjectService,
  PlatformOntologyService,
  PlatformToolService,
  PlatformWorkshopService
} from "../../core/runtime/platform_runtime_services.js";
import type { PlatformAuthService } from "../../platform/identity/platform_auth.js";
import type { PlatformProjectService } from "../../platform/projects/platform_project_contract.js";
import type { PlatformProjectContextFilters } from "../../platform/projects/access/project_context_filtering.js";
import { projectContextMatches } from "../../platform/projects/access/project_context_filtering.js";
import type { RouteProjectAccessMode, RouteProjectAccessResult } from "../access/route_project_access.js";
import { routeObjectSetAccessRequest } from "../access/route_object_set_principal.js";
import { operationalApplicationProjectObjectAccess } from "../../platform/applications/operational/platform_operational_application_access.js";
import { projectScopedWorkshopActions } from "../../workshop/workshop_project_actions.js";
import { projectScopedWorkshopCandidateObjectTypes } from "../../workshop/workshop_project_ontology.js";
import { publishValidatedWorkshopDraft, validateWorkshopDraftForPublish } from "../../workshop/workshop_publish_service.js";
import type {
  WorkshopDraftPublishRequest,
  WorkshopDraftRecord,
  WorkshopPublishApprovalRequest,
  WorkshopPublishApprovalResponse,
  WorkshopPublishApprovalsResponse
} from "#shared/workshop";
import type { ControlPanelApprovalRecord } from "#shared/control-panel";

export interface WorkshopPublishRouteContext {
  workshop: PlatformWorkshopService;
  ontology?: PlatformOntologyService;
  actions?: PlatformActionService;
  tools?: PlatformToolService;
  objects?: PlatformObjectService;
  logic?: PlatformLogicService;
  auth?: PlatformAuthService;
  projects?: PlatformProjectService;
  controlPanel?: PlatformControlPanelService;
  foundryConfig?: PlatformFoundryConfigService;
  publishApprovalRequired?: boolean;
}

const workshopPublishValidationResultSchema = z.record(z.string(), z.json());

const workshopPublishApprovalRequestSchema = requestStrictObject({
  requestedBy: requestIdSchema.optional(),
  notes: requestTextSchema.optional(),
  validation: workshopPublishValidationResultSchema.optional()
});

const workshopDraftPublishRequestSchema = requestStrictObject({
  publishedBy: requestIdSchema.optional(),
  notes: requestTextSchema.optional(),
  approvalId: requestIdSchema.optional(),
  sharePolicy: z.record(z.string(), z.json()).optional(),
  validation: workshopPublishValidationResultSchema.optional()
});

export interface WorkshopPublishRouteDependencies {
  requireWorkshopResourceScope(url: URL): PlatformProjectContextFilters;
  requireWorkshopProjectAccess(
    request: IncomingMessage,
    context: WorkshopPublishRouteContext,
    scope: PlatformProjectContextFilters,
    mode: RouteProjectAccessMode
  ): Promise<RouteProjectAccessResult>;
}

export function workshopDraftInScope(
  record: WorkshopDraftRecord | null,
  filters: PlatformProjectContextFilters
): WorkshopDraftRecord | null {
  return record && projectContextMatches(record, filters) ? record : null;
}

async function publicationObjectAccess(request:IncomingMessage,url:URL,context:WorkshopPublishRouteContext,projectId:string){
  // The separately authorized consumer resource is not the backing dataset.
  // Keep the reader's tenant, principal and datasource grants for source reads.
  const access=operationalApplicationProjectObjectAccess(await routeObjectSetAccessRequest(request,url,"use",context),projectId);
  if(!access)throw new HttpRouteError("Workshop publication requires verified project source access",403);
  return access;
}

export async function handleWorkshopPublishRoutes(
  request: IncomingMessage,
  response: ServerResponse,
  url: URL,
  context: WorkshopPublishRouteContext,
  dependencies: WorkshopPublishRouteDependencies
): Promise<boolean> {
  const { workshop } = context;
  const { requireWorkshopResourceScope, requireWorkshopProjectAccess } = dependencies;

  const draftPublishApprovalRoute = matchRoutePath(url, "/api/workshop/drafts/:draftId/publish-approval");
  if (draftPublishApprovalRoute) {
    const { draftId } = draftPublishApprovalRoute;

    if (request.method === "GET") {
      if (!context.controlPanel) {
        sendJson(response, { error: "workshop publish approvals are unavailable" }, 503);
        return true;
      }
      const filters = requireWorkshopResourceScope(url);
      const access = await requireWorkshopProjectAccess(request, context, filters, "read");
      const scopedFilters = { ...filters, ...access.accessOptions };
      const draft = workshopDraftInScope(await workshop.getDraft(draftId, scopedFilters), filters);
      if (!draft) {
        sendJson(response, { error: "workshop draft not found in requested project scope" }, 404);
        return true;
      }
      const approvals = (await context.controlPanel.forTenant(access.accessOptions).approvals()).items
        .filter((approval) => workshopPublishApprovalMatchesDraft(approval, draft))
        .map(workshopPublishApprovalFromControlPanel);
      const responseBody: WorkshopPublishApprovalsResponse = {
        ok: true,
        kind: "workshop_publish_approvals",
        generatedAt: new Date().toISOString(),
        approvalRequired: context.publishApprovalRequired === true,
        approvals
      };
      sendJson(response, responseBody);
      return true;
    }

    if (request.method === "POST") {
      if (!context.controlPanel) {
        sendJson(response, { error: "workshop publish approvals are unavailable" }, 503);
        return true;
      }
      const filters = requireWorkshopResourceScope(url);
      const access = await requireWorkshopProjectAccess(request, context, filters, "write");
      const scopedFilters = { ...filters, ...access.accessOptions };
      const draft = workshopDraftInScope(await workshop.getDraft(draftId, scopedFilters), filters);
      if (!draft) {
        sendJson(response, { error: "workshop draft not found in requested project scope" }, 404);
        return true;
      }
      const body = await readJsonBodyWithSchema(request, workshopPublishApprovalRequestSchema) as unknown as WorkshopPublishApprovalRequest;
      const objectSetAccess = await publicationObjectAccess(request, url, context, draft.projectId);
      const validationResult = await validateWorkshopDraftForPublish(draft, {
        objects: context.objects,
        objectSetAccess,
        ontology: context.ontology,
        candidateObjectTypes: await projectScopedWorkshopCandidateObjectTypes({
          ontology: context.ontology,
          foundryConfig: context.foundryConfig,
          projectId: draft.projectId,
          access: objectSetAccess
        }),
        actions: await projectScopedWorkshopActions({
          actions: context.actions,
          foundryConfig: context.foundryConfig,
          projectId: draft.projectId,
          access: objectSetAccess
        }),
        logic: context.logic,
        tools: context.tools,
        projects: context.projects,
        projectAccess: access.accessOptions
      });
      if (validationResult.status === 422) {
        sendJson(response, validationResult.body, validationResult.status);
        return true;
      }
      const { validation } = validationResult;
      const resourceId = draft.resourceId ?? draft.projectBinding?.resourceId;
      const approval = await context.controlPanel.forTenant(access.accessOptions).createApproval({
        moduleId: "workshop",
        title: `Publish Workshop app: ${draft.title}`,
        requestedBy: access.actor,
        summary: `Review publishing version ${draft.version} of ${draft.title}.`,
        notes: [
          stringValue(body.notes) || "Requested from Workshop publish flow.",
          `Validation warnings: ${validation.summary.warnings}`
        ].filter(Boolean),
        payload: {
          producer: "workshop",
          action: "publish",
          draftId: draft.draftId,
          appId: draft.appId,
          title: draft.title,
          projectId: draft.projectId,
          ...(resourceId ? { resourceId } : {}),
          resourceType: "runtime-workshop",
          draftVersion: draft.version,
          validation: {
            ok: validation.ok,
            errors: validation.summary.errors,
            warnings: validation.summary.warnings,
            generatedAt: validation.generatedAt
          }
        }
      });
      const responseBody: WorkshopPublishApprovalResponse = {
        ok: true,
        kind: "workshop_publish_approval",
        generatedAt: new Date().toISOString(),
        approvalRequired: context.publishApprovalRequired === true,
        approval: workshopPublishApprovalFromControlPanel(approval.approval)
      };
      sendJson(response, responseBody);
      return true;
    }
  }

  const draftPublishRoute = matchRoutePath(url, "/api/workshop/drafts/:draftId/publish");
  if (draftPublishRoute && request.method === "POST") {
    const { draftId } = draftPublishRoute;
    const filters = requireWorkshopResourceScope(url);
    const access = await requireWorkshopProjectAccess(request, context, filters, "write");
    const scopedFilters = { ...filters, ...access.accessOptions };
    const draft = workshopDraftInScope(await workshop.getDraft(draftId, scopedFilters), filters);
    if (!draft) {
      sendJson(response, { error: "workshop draft not found in requested project scope" }, 404);
      return true;
    }
    const body = await readJsonBodyWithSchema(request, workshopDraftPublishRequestSchema) as unknown as WorkshopDraftPublishRequest;
    const controlPanel = context.controlPanel?.forTenant(access.accessOptions);
    const approval = await requireApprovedWorkshopPublishApproval(
      body.approvalId,
      draft,
      controlPanel,
      context.publishApprovalRequired === true
    );
    const consumptionPlan = approval
      ? await planWorkshopPublishApprovalConsumption(controlPanel, approval, draft, access.actor ?? "platform")
      : undefined;
    const objectSetAccess = await publicationObjectAccess(request, url, context, draft.projectId);
    const publishResult = await publishValidatedWorkshopDraft(draftId, {
      ...body,
      publishedBy: access.actor
    }, {
      workshop,
      filters: scopedFilters,
      objects: context.objects,
      objectSetAccess,
      ontology: context.ontology,
      actions: await projectScopedWorkshopActions({
        actions: context.actions,
        foundryConfig: context.foundryConfig,
        projectId: draft.projectId,
        access: objectSetAccess
      }),
      logic: context.logic,
      tools: context.tools,
      projects: context.projects,
      projectAccess: access.accessOptions,
      additionalOperations: consumptionPlan?.operations
    });
    sendJson(response, publishResult.body, publishResult.status);
    return true;
  }

  return false;
}

async function planWorkshopPublishApprovalConsumption(
  controlPanel: PlatformControlPanelService | undefined,
  approval: ControlPanelApprovalRecord,
  draft: WorkshopDraftRecord,
  actor: string
) {
  if (!controlPanel?.planApprovalConsumption) {
    throw new HttpRouteError("workshop publish approval transaction composition is unavailable", 503);
  }
  const resourceId = draft.resourceId ?? draft.projectBinding?.resourceId ?? "unbound";
  return controlPanel.planApprovalConsumption(approval.approvalId, {
    consumer: "workshop.publish",
    idempotencyKey: `${draft.projectId}:${resourceId}:${draft.draftId}:${draft.version}`,
    actor,
    expectedUpdatedAt: approval.updatedAt,
    evidence: {
      projectId: draft.projectId,
      resourceId,
      draftId: draft.draftId,
      draftVersion: draft.version
    }
  });
}

function stringValue(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function workshopPublishApprovalFromControlPanel(approval: ControlPanelApprovalRecord): WorkshopPublishApprovalResponse["approval"] {
  return {
    approvalId: approval.approvalId,
    status: approval.status,
    moduleId: approval.moduleId,
    title: approval.title,
    ...(typeof approval.payload?.draftVersion === "number" ? { draftVersion: approval.payload.draftVersion } : {}),
    requestedAt: approval.requestedAt,
    ...(approval.requestedBy ? { requestedBy: approval.requestedBy } : {}),
    ...(approval.reviewedAt ? { reviewedAt: approval.reviewedAt } : {}),
    ...(approval.reviewedBy ? { reviewedBy: approval.reviewedBy } : {}),
    ...(approval.summary ? { summary: approval.summary } : {})
  };
}

function workshopPublishApprovalMatchesDraft(approval: ControlPanelApprovalRecord, draft: WorkshopDraftRecord): boolean {
  if (approval.moduleId !== "workshop") return false;
  const payload = approval.payload ?? {};
  const resourceId = draft.resourceId ?? draft.projectBinding?.resourceId;
  return payload.draftId === draft.draftId &&
    payload.projectId === draft.projectId &&
    (!resourceId || payload.resourceId === resourceId) &&
    (typeof payload.draftVersion !== "number" || payload.draftVersion === draft.version);
}

async function requireApprovedWorkshopPublishApproval(
  approvalId: unknown,
  draft: WorkshopDraftRecord,
  controlPanel: PlatformControlPanelService | undefined,
  required = false
): Promise<ControlPanelApprovalRecord | null> {
  const id = stringValue(approvalId);
  if (!id && !required) return null;
  if (!controlPanel) {
    throw new HttpRouteError("workshop publish approval validation is unavailable", 503);
  }
  if (!id) {
    throw new HttpRouteError("workshop publish requires an approved approval before publishing", 409);
  }
  const approval = (await controlPanel.approvals()).items.find((item) => item.approvalId === id);
  if (!approval) {
    throw new HttpRouteError("workshop publish approval was not found", 404);
  }
  if (approval.moduleId !== "workshop") {
    throw new HttpRouteError("workshop publish approval must belong to the Workshop module", 409);
  }
  if (approval.status !== "approved") {
    throw new HttpRouteError("workshop publish approval must be approved before publishing", 409);
  }
  if (!workshopPublishApprovalMatchesDraft(approval, draft)) {
    throw new HttpRouteError("workshop publish approval does not match this draft scope", 409);
  }
  return approval;
}

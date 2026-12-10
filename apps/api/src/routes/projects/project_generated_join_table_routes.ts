import {bodylessMutationRequestSchema} from "../../http/bodyless_mutation_request_schema.js";
import {readJsonBodyWithLimitAndSchema} from "../../http/route_helpers.js";
import type { IncomingMessage, ServerResponse } from "node:http";
import { z } from "zod";
import { sendJson } from "../../http/http.js";
import { matchRoutePath, readJsonBodyWithSchema } from "../../http/route_helpers.js";
import { requestNonNegativeIntegerSchema, requestRequiredTextSchema, requestStrictObject } from "../../http/request_schema.js";
import type {
  PlatformControlPanelService,
  PlatformObjectService,
  PlatformOntologyService
} from "../../core/runtime/platform_runtime_services.js";
import type { PlatformPersistenceService } from "../../core/persistence/platform_persistence_service.js";
import type { PlatformProjectService } from "../../platform/projects/platform_project_contract.js";
import type { PlatformAuthService } from "../../platform/identity/platform_auth.js";
import {
  loadPlatformGeneratedJoinTableMaintenance,
  MAX_GENERATED_JOIN_EDGE_MUTATIONS_PER_BATCH
} from "../../ontology/maintenance/platform_ontology_generated_join_table_maintenance.js";
import {
  appendGeneratedJoinTableCandidateMutations,
  activateGeneratedJoinTableCandidate,
  createGeneratedJoinTableCandidate,
  listGeneratedJoinTableCandidates,
  requestGeneratedJoinTableCandidateApproval
} from "../../ontology/maintenance/platform_ontology_generated_join_table_approval.js";
import {
  loadGeneratedJoinTableActivationEvidence
} from "../../ontology/maintenance/platform_ontology_generated_join_table_evidence.js";
import { routeObjectSetAccessRequest } from "../access/route_object_set_principal.js";
import {
  projectAccessOptions,
  projectRouteActorContext,
  routeError,
  textValue
} from "./project_route_common.js";

export interface ProjectGeneratedJoinTableRouteContext {
  projects: PlatformProjectService;
  controlPanel?: PlatformControlPanelService;
  ontology?: PlatformOntologyService;
  objects?: PlatformObjectService;
  persistence?: PlatformPersistenceService;
  objectIndexNamespace?: string;
  auth?: PlatformAuthService;
}

const generatedJoinTableCandidateCreateRequestSchema = requestStrictObject({
  baseRevision: requestNonNegativeIntegerSchema.optional()
});
const generatedJoinTableMutationBatchRequestSchema = requestStrictObject({
  expectedMutationCount: requestNonNegativeIntegerSchema.optional(),
  mutations: z.array(requestStrictObject({
    operation: z.enum(["upsert", "delete"]),
    fromValue: z.union([z.string(), z.number().finite(), z.boolean()]),
    toValue: z.union([z.string(), z.number().finite(), z.boolean()])
  })).min(1).max(MAX_GENERATED_JOIN_EDGE_MUTATIONS_PER_BATCH)
});
const generatedJoinTableCandidateSealRequestSchema = requestStrictObject({
  expectedMutationCount: requestNonNegativeIntegerSchema.optional(),
  title: requestRequiredTextSchema.optional(),
  summary: requestRequiredTextSchema.optional()
});

export async function handleProjectGeneratedJoinTableRoutes(
  request: IncomingMessage,
  response: ServerResponse,
  url: URL,
  context: ProjectGeneratedJoinTableRouteContext
): Promise<boolean> {
  const generatedJoinTableRoute = matchRoutePath(
    url,
    "/api/projects/:projectId/resources/:resourceId/generated-join-table"
  );
  const generatedJoinTableCandidatesRoute = matchRoutePath(
    url,
    "/api/projects/:projectId/resources/:resourceId/generated-join-table/candidates"
  );
  const generatedJoinTableActivationRoute = matchRoutePath(
    url,
    "/api/projects/:projectId/resources/:resourceId/generated-join-table/candidates/:approvalId/activate"
  );
  const generatedJoinTableCandidateMutationsRoute = matchRoutePath(
    url,
    "/api/projects/:projectId/resources/:resourceId/generated-join-table/candidates/:candidateId/mutations"
  );
  const generatedJoinTableCandidateSealRoute = matchRoutePath(
    url,
    "/api/projects/:projectId/resources/:resourceId/generated-join-table/candidates/:candidateId/seal"
  );
  const generatedJoinTableEvidenceRoute = matchRoutePath(
    url,
    "/api/projects/:projectId/resources/:resourceId/generated-join-table/candidates/:approvalId/evidence"
  );

  if (generatedJoinTableCandidatesRoute && request.method === "GET") {
    const actorContext = await projectRouteActorContext(request, url, context.auth);
    if (!context.controlPanel) throw routeError("approval service is unavailable", 503);
    const access = projectAccessOptions(actorContext);
    sendJson(response, await listGeneratedJoinTableCandidates({
      projects: context.projects,
      approvals: context.controlPanel.forTenant(access),
      persistence: context.persistence,
      objectIndexNamespace: context.objectIndexNamespace
    }, generatedJoinTableCandidatesRoute.projectId, generatedJoinTableCandidatesRoute.resourceId, access));
    return true;
  }

  if (generatedJoinTableCandidatesRoute && request.method === "POST") {
    const body = await readJsonBodyWithSchema(request, generatedJoinTableCandidateCreateRequestSchema);
    const actorContext = await projectRouteActorContext(request, url, context.auth);
    if (!context.controlPanel) throw routeError("approval service is unavailable", 503);
    const access = projectAccessOptions(actorContext);
    const candidate = await createGeneratedJoinTableCandidate({
      projects: context.projects,
      approvals: context.controlPanel.forTenant(access),
      persistence: context.persistence,
      objectIndexNamespace: context.objectIndexNamespace
    }, generatedJoinTableCandidatesRoute.projectId, generatedJoinTableCandidatesRoute.resourceId, body, access);
    sendJson(response, {
      ok: true,
      kind: "platform_generated_join_table_candidate",
      generatedAt: new Date().toISOString(),
      candidate
    }, 201);
    return true;
  }

  if (generatedJoinTableCandidateMutationsRoute && request.method === "POST") {
    const body = await readJsonBodyWithSchema(request, generatedJoinTableMutationBatchRequestSchema);
    const actorContext = await projectRouteActorContext(request, url, context.auth);
    if (!context.controlPanel) throw routeError("approval service is unavailable", 503);
    const access = projectAccessOptions(actorContext);
    const objectAccess = await routeObjectSetAccessRequest(request, url, "read", context);
    const candidate = await appendGeneratedJoinTableCandidateMutations({
      projects: context.projects,
      approvals: context.controlPanel.forTenant(access),
      ontology: context.ontology,
      objects: context.objects,
      persistence: context.persistence,
      objectIndexNamespace: context.objectIndexNamespace,
      objectAccess: {
        ...objectAccess,
        projectId: generatedJoinTableCandidateMutationsRoute.projectId,
        scope: "project"
      }
    }, generatedJoinTableCandidateMutationsRoute.projectId, generatedJoinTableCandidateMutationsRoute.resourceId,
    generatedJoinTableCandidateMutationsRoute.candidateId, body, access);
    sendJson(response, { ok: true, kind: "platform_generated_join_table_candidate_batch", generatedAt: new Date().toISOString(), candidate });
    return true;
  }

  if (generatedJoinTableCandidateSealRoute && request.method === "POST") {
    const body = await readJsonBodyWithSchema(request, generatedJoinTableCandidateSealRequestSchema);
    const actorContext = await projectRouteActorContext(request, url, context.auth);
    if (!context.controlPanel) throw routeError("approval service is unavailable", 503);
    const access = projectAccessOptions(actorContext);
    const candidate = await requestGeneratedJoinTableCandidateApproval({
      projects: context.projects,
      approvals: context.controlPanel.forTenant(access),
      persistence: context.persistence,
      objectIndexNamespace: context.objectIndexNamespace
    }, generatedJoinTableCandidateSealRoute.projectId, generatedJoinTableCandidateSealRoute.resourceId,
    generatedJoinTableCandidateSealRoute.candidateId, body, access);
    sendJson(response, { ok: true, kind: "platform_generated_join_table_candidate", generatedAt: new Date().toISOString(), candidate }, 201);
    return true;
  }

  if (generatedJoinTableActivationRoute && request.method === "POST") {
    const actorContext = await projectRouteActorContext(request, url, context.auth);
    if (!context.controlPanel) throw routeError("approval service is unavailable", 503);
    const access = projectAccessOptions(actorContext);
    const objectAccess = await routeObjectSetAccessRequest(request, url, "read", context);
    await readJsonBodyWithLimitAndSchema(request, 1024, bodylessMutationRequestSchema);
    sendJson(response, await activateGeneratedJoinTableCandidate({
      projects: context.projects,
      approvals: context.controlPanel.forTenant(access),
      ontology: context.ontology,
      objects: context.objects,
      persistence: context.persistence,
      objectIndexNamespace: context.objectIndexNamespace,
      objectAccess: {
        ...objectAccess,
        projectId: generatedJoinTableActivationRoute.projectId,
        scope: "project"
      }
    },
    generatedJoinTableActivationRoute.projectId,
    generatedJoinTableActivationRoute.resourceId,
    generatedJoinTableActivationRoute.approvalId,
    access));
    return true;
  }

  if (generatedJoinTableEvidenceRoute && request.method === "GET") {
    const actorContext = await projectRouteActorContext(request, url, context.auth);
    if (!context.controlPanel) throw routeError("approval service is unavailable", 503);
    const access = projectAccessOptions(actorContext);
    sendJson(response, await loadGeneratedJoinTableActivationEvidence({
      projects: context.projects,
      approvals: context.controlPanel.forTenant(access),
      persistence: context.persistence,
      objectIndexNamespace: context.objectIndexNamespace
    },
    generatedJoinTableEvidenceRoute.projectId,
    generatedJoinTableEvidenceRoute.resourceId,
    generatedJoinTableEvidenceRoute.approvalId,
    access));
    return true;
  }

  if (generatedJoinTableRoute && request.method === "GET") {
    const cursor = textValue(url.searchParams.get("cursor"));
    const limitText = textValue(url.searchParams.get("limit"));
    const actorContext = await projectRouteActorContext(request, url, context.auth);
    const objectAccess = await routeObjectSetAccessRequest(request, url, "read", context);
    sendJson(response, await loadPlatformGeneratedJoinTableMaintenance({
      projects: context.projects,
      persistence: context.persistence,
      objectIndexNamespace: context.objectIndexNamespace,
      ontology: context.ontology,
      objects: context.objects,
      objectAccess: {
        ...objectAccess,
        projectId: generatedJoinTableRoute.projectId,
        scope: "project"
      },
      projectId: generatedJoinTableRoute.projectId,
      resourceId: generatedJoinTableRoute.resourceId,
      access: projectAccessOptions(actorContext),
      ...(cursor ? { cursor } : {}),
      ...(limitText ? { limit: Number(limitText) } : {})
    }));
    return true;
  }

  return false;
}

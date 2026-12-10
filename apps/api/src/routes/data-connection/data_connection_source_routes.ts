import {bodylessMutationRequestSchema} from "../../http/bodyless_mutation_request_schema.js";
import {readJsonBodyWithLimitAndSchema} from "../../http/route_helpers.js";
import type { IncomingMessage, ServerResponse } from "node:http";
import { z } from "zod";
import type {
  DataConnectionCreateSourceRequest,
  DataConnectionRegistryResponse,
  DataConnectionSaveDiscoveredSourceRequest,
  DataConnectionSourceConfigurationUpdateRequest,
  DataConnectionSourceIdentityUpdateRequest,
  DataConnectionSourceSecurityUpdateRequest
} from "#shared/data-connection";
import type { PlatformDataConnectionService } from "../../core/runtime/platform_runtime_services.js";
import type { PlatformProjectAccessOptions, PlatformProjectResourceRecord, PlatformProjectService } from "../../platform/projects/platform_project_contract.js";
import type { DataConnectionProjectScope } from "../../data_connection/scope/project_scope.js";
import { dataConnectionSourceAccessAllowed } from "../../data_connection/scope/scope.js";
import type { DataConnectionRouteController } from "../../data_connection/routes/route_controller.js";
import { sendJson } from "../../http/http.js";
import { HttpRouteError, matchRoutePath, readJsonBodyWithSchema, routeErrorStatus } from "../../http/route_helpers.js";
import {
  requestIdSchema,
  requestNonNegativeIntegerSchema,
  requestRequiredTextSchema,
  requestStrictObject,
  requestStringListSchema,
  requestTextSchema
} from "../../http/request_schema.js";
import {
  applyDataConnectionProjectSourceResources,
  dataConnectionConfiguredSourceCreateRequest,
  dataConnectionConfiguredSourceResourceMetadata,
  dataConnectionCreatedSourceResponse,
  dataConnectionDiscoveredSourceCreateRequest,
  dataConnectionDiscoveredSourceLegacyResourceId,
  dataConnectionDiscoveredSourceUpdateRequest,
  dataConnectionSavedSourceResponse,
  dataConnectionSourceConfigurationResourceUpdateRequest,
  dataConnectionSourceConfigurationUpdateResponse,
  dataConnectionSourceIdentityUpdateRequest,
  dataConnectionSourceIdentityUpdateResponse,
  dataConnectionSourceSecurityPolicyFromResource,
  dataConnectionSourceSecurityResourceUpdateRequest,
  dataConnectionSourceSecurityUpdateResponse,
  normalizeDataConnectionCreateSourceRequest,
  normalizeDataConnectionSaveDiscoveredSourceRequest,
  normalizeDataConnectionSourceConfigurationUpdateRequest,
  normalizeDataConnectionSourceIdentityUpdateRequest,
  normalizeDataConnectionSourceSecurityUpdateRequest,
  validateDataConnectionCreateSourceRequest,
  validateDataConnectionSourceConfiguration
} from "../../data_connection/resources/project_source_resources.js";

export interface DataConnectionSourceRouteContext {
  dataConnection: PlatformDataConnectionService;
  projects?: PlatformProjectService;
  controller: DataConnectionRouteController;
  serviceScope: DataConnectionProjectScope;
  accessOptions: PlatformProjectAccessOptions;
  actor?: string;
}

const dataConnectionStringRecordSchema = z.record(z.string(), z.string().max(65_536)).refine(
  (value) => Object.keys(value).length <= 10_000,
  "too many configuration fields"
);

const dataConnectionCreateSourceRequestSchema: z.ZodType<DataConnectionCreateSourceRequest> = requestStrictObject({
  sourceId: z.string().trim().regex(/^source-[a-z0-9][a-z0-9-]{7,127}$/i),
  sourceTypeId: requestIdSchema,
  name: requestRequiredTextSchema,
  description: requestTextSchema.optional(),
  locationPath: z.string().trim().min(1).max(4_096),
  connectionMode: z.enum(["direct", "agent"]),
  egressPolicyId: requestIdSchema,
  credentialMode: requestIdSchema,
  configuration: dataConnectionStringRecordSchema
});

const dataConnectionSaveDiscoveredSourceRequestSchema: z.ZodType<DataConnectionSaveDiscoveredSourceRequest> = requestStrictObject({
  sourceId: requestIdSchema.optional(),
  sourceTypeId: requestIdSchema,
  objectRef: z.string().trim().min(1).max(4_096),
  name: requestTextSchema.optional(),
  type: requestIdSchema.optional(),
  path: z.string().trim().max(4_096).optional(),
  description: requestTextSchema.optional(),
  childCount: requestNonNegativeIntegerSchema.optional(),
  metadata: dataConnectionStringRecordSchema.optional()
});

const dataConnectionSourceIdentityUpdateRequestSchema: z.ZodType<DataConnectionSourceIdentityUpdateRequest> = requestStrictObject({
  name: requestRequiredTextSchema.optional(),
  description: z.union([requestTextSchema, z.null()]).optional()
}).refine((value) => value.name !== undefined || value.description !== undefined, "name or description is required");

const dataConnectionAccessPrincipalSetSchema = requestStrictObject({
  actors: requestStringListSchema,
  groups: requestStringListSchema
});

const dataConnectionSourceSecurityUpdateRequestSchema: z.ZodType<DataConnectionSourceSecurityUpdateRequest> = requestStrictObject({
  security: requestStrictObject({
    policyId: requestIdSchema.optional(),
    markings: requestStringListSchema,
    read: dataConnectionAccessPrincipalSetSchema.optional(),
    operate: dataConnectionAccessPrincipalSetSchema.optional(),
    manage: dataConnectionAccessPrincipalSetSchema.optional()
  })
});

const dataConnectionSourceConfigurationUpdateRequestSchema: z.ZodType<DataConnectionSourceConfigurationUpdateRequest> = requestStrictObject({
  configuration: dataConnectionStringRecordSchema
});

export async function handleDataConnectionSourceRoutes(
  request: IncomingMessage,
  response: ServerResponse,
  url: URL,
  context: DataConnectionSourceRouteContext
): Promise<boolean> {
  const sourceDeleteMatch = matchRoutePath(url, "/api/data-connection/sources/:sourceId");
  if (request.method === "DELETE" && sourceDeleteMatch) {
    if (!context.projects?.deleteResource || !context.projects.authorizeResource) {
      throw new HttpRouteError("data connection source delete service is unavailable", 503);
    }
    if (!context.serviceScope.projectId) {
      throw new HttpRouteError("data connection source deletion requires projectId", 400);
    }
    const sourceResource = (await context.projects.authorizeResource(
      context.serviceScope.projectId,
      sourceDeleteMatch.sourceId,
      "delete",
      context.accessOptions
    )).resource;
    if (sourceResource.resourceType !== "data-connection-source") {
      throw new HttpRouteError("data connection source not found", 404);
    }
    requireDataConnectionSourcePolicyAccess(sourceResource, context.serviceScope);
    if (!context.dataConnection.deleteSourceCredential || !context.dataConnection.deleteSourceSyncSchedules) {
      throw new HttpRouteError("data connection source cleanup service is unavailable", 503);
    }
    await readJsonBodyWithLimitAndSchema(request, 1024, bodylessMutationRequestSchema);
    let credentialDeleted: boolean;
    try {
      credentialDeleted = await context.dataConnection.deleteSourceCredential(
        sourceResource.resourceId,
        context.serviceScope
      );
    } catch (error) {
      throw new HttpRouteError(
        `data connection source credential cleanup failed: ${routeFailureMessage(error)}`,
        503
      );
    }
    try {
      await context.dataConnection.deleteSourceSyncSchedules(sourceResource.resourceId, context.serviceScope);
    } catch (error) {
      throw new HttpRouteError(
        `data connection source sync schedule cleanup failed: ${routeFailureMessage(error)}`,
        503
      );
    }
    const deleted = await context.projects.deleteResource(
      context.serviceScope.projectId,
      sourceResource.resourceId,
      { ...context.accessOptions, ...(context.actor ? { actor: context.actor } : {}) }
    );
    sendJson(response, {
      ...deleted,
      dataConnectionCleanup: {
        credential: credentialDeleted ? "deleted" : "not_found",
        syncConfigurations: "archived",
        mirrorHistory: "retained",
        auditHistory: "retained"
      }
    });
    return true;
  }

  if (request.method === "POST" && url.pathname === "/api/data-connection/sources") {
    if (!context.projects) {
      throw new HttpRouteError("data connection project service is unavailable", 503);
    }
    if (!context.projects.getResource) {
      throw new HttpRouteError("data connection project resource lookup service is unavailable", 503);
    }
    if (!context.serviceScope.projectId) {
      throw new HttpRouteError("data connection source creation requires projectId", 400);
    }
    const body = normalizeDataConnectionCreateSourceRequest(
      await readJsonBodyWithSchema(request, dataConnectionCreateSourceRequestSchema)
    );
    const registry = (await context.controller.registry(context.serviceScope)).body as DataConnectionRegistryResponse;
    const sourceType = registry.sourceTypes?.find((candidate) => candidate.id === body.sourceTypeId);
    if (!sourceType) throw new HttpRouteError(`unknown data connection source type: ${body.sourceTypeId}`, 400);
    if (sourceType.runtimeAvailability !== "executable" || sourceType.creationAvailability !== "wizard") {
      throw new HttpRouteError(
        `data connection source type is not executable through the source wizard: ${body.sourceTypeId}`,
        409
      );
    }
    if (sourceType.status === "planned") {
      throw new HttpRouteError(`data connection source type is planned and cannot be created: ${body.sourceTypeId}`, 409);
    }
    validateDataConnectionCreateSourceRequest(body, sourceType);
    const createRequest = dataConnectionConfiguredSourceCreateRequest({
      actor: context.actor,
      projectId: context.serviceScope.projectId,
      request: body
    });
    const existing = await readDataConnectionProjectResourceById(
      context.projects,
      context.serviceScope.projectId,
      createRequest.resourceId!,
      context.accessOptions
    );
    const result = existing
      ? await context.projects.updateResource(
          context.serviceScope.projectId,
          existing.resourceId,
          { ...dataConnectionDiscoveredSourceUpdateRequest(createRequest, existing), ...context.accessOptions }
        )
      : await context.projects.createResource(
          context.serviceScope.projectId,
          { ...createRequest, ...context.accessOptions }
        );
    const projectedRegistry = applyDataConnectionProjectSourceResources(registry, [result.resource]);
    const projectedSource = projectedRegistry.sources.find((source) => source.id === result.resource.resourceId);
    if (!projectedSource) {
      throw new HttpRouteError("created data connection source is missing from the project registry projection", 500);
    }
    sendJson(response, dataConnectionCreatedSourceResponse(result.resource, projectedSource), existing ? 200 : 201);
    return true;
  }

  if (request.method === "POST" && url.pathname === "/api/data-connection/sources/save-discovered") {
    if (!context.projects) {
      throw new HttpRouteError("data connection project service is unavailable", 503);
    }
    const body = normalizeDataConnectionSaveDiscoveredSourceRequest(
      await readJsonBodyWithSchema(request, dataConnectionSaveDiscoveredSourceRequestSchema)
    );
    const registry = (await context.controller.registry(context.serviceScope)).body as DataConnectionRegistryResponse;
    const createRequest = dataConnectionDiscoveredSourceCreateRequest({
      actor: context.actor,
      projectId: context.serviceScope.projectId,
      registry,
      request: body
    });
    const resourceId = createRequest.resourceId;
    if (!resourceId) {
      throw new HttpRouteError("data connection discovered source resource id is required", 500);
    }
    if (!context.projects.getResource) {
      throw new HttpRouteError("data connection project resource lookup service is unavailable", 503);
    }
    const existing = await readDataConnectionProjectResourceById(
      context.projects,
      context.serviceScope.projectId!,
      resourceId,
      context.accessOptions
    ) ?? await readDataConnectionProjectResourceById(
      context.projects,
      context.serviceScope.projectId!,
      dataConnectionDiscoveredSourceLegacyResourceId(body),
      context.accessOptions
    );
    const result = existing
      ? await context.projects.updateResource(
          context.serviceScope.projectId!,
          existing.resourceId,
          {
            ...dataConnectionDiscoveredSourceUpdateRequest(createRequest, existing),
            ...context.accessOptions
          }
        )
      : await context.projects.createResource(
          context.serviceScope.projectId!,
          {
            ...createRequest,
            ...context.accessOptions
          }
        );
    const projectedRegistry = applyDataConnectionProjectSourceResources(registry, [result.resource]);
    const projectedSource = projectedRegistry.sources.find((source) => source.id === result.resource.resourceId);
    if (!projectedSource) {
      throw new HttpRouteError("saved data connection source is missing from the project registry projection", 500);
    }
    sendJson(response, dataConnectionSavedSourceResponse(result.resource, projectedSource), existing ? 200 : 201);
    return true;
  }

  const sourceIdentityMatch = matchRoutePath(url, "/api/data-connection/sources/:resourceId/identity");
  if (request.method === "PATCH" && sourceIdentityMatch) {
    if (!context.projects) {
      throw new HttpRouteError("data connection project service is unavailable", 503);
    }
    if (!context.projects.getResource) {
      throw new HttpRouteError("data connection project resource lookup service is unavailable", 503);
    }
    if (!context.serviceScope.projectId) {
      throw new HttpRouteError("data connection source identity update requires projectId", 400);
    }
    const body = normalizeDataConnectionSourceIdentityUpdateRequest(
      await readJsonBodyWithSchema(request, dataConnectionSourceIdentityUpdateRequestSchema)
    );
    const existing = await readDataConnectionProjectResourceById(
      context.projects,
      context.serviceScope.projectId,
      sourceIdentityMatch.resourceId,
      context.accessOptions
    );
    if (!existing) throw new HttpRouteError("data connection source resource not found", 404);
    requireDataConnectionSourcePolicyAccess(existing, context.serviceScope);
    const result = await context.projects.updateResource(
      context.serviceScope.projectId,
      existing.resourceId,
      {
        ...dataConnectionSourceIdentityUpdateRequest(existing, body, context.actor),
        ...context.accessOptions
      }
    );
    sendJson(response, dataConnectionSourceIdentityUpdateResponse(result.resource));
    return true;
  }

  const sourceSecurityMatch = matchRoutePath(url, "/api/data-connection/sources/:resourceId/security");
  if (request.method === "PATCH" && sourceSecurityMatch) {
    if (!context.projects?.getResource) {
      throw new HttpRouteError("data connection project resource lookup service is unavailable", 503);
    }
    if (!context.serviceScope.projectId) {
      throw new HttpRouteError("data connection source security update requires projectId", 400);
    }
    const body = normalizeDataConnectionSourceSecurityUpdateRequest(
      await readJsonBodyWithSchema(request, dataConnectionSourceSecurityUpdateRequestSchema)
    );
    const existing = await readDataConnectionProjectResourceById(
      context.projects,
      context.serviceScope.projectId,
      sourceSecurityMatch.resourceId,
      context.accessOptions
    );
    if (!existing) throw new HttpRouteError("data connection source resource not found", 404);
    requireDataConnectionSourcePolicyAccess(existing, context.serviceScope);
    const result = await context.projects.updateResource(
      context.serviceScope.projectId,
      existing.resourceId,
      {
        ...dataConnectionSourceSecurityResourceUpdateRequest(existing, body, context.actor),
        ...context.accessOptions
      }
    );
    sendJson(response, dataConnectionSourceSecurityUpdateResponse(result.resource));
    return true;
  }

  const sourceConfigurationMatch = matchRoutePath(url, "/api/data-connection/sources/:resourceId/configuration");
  if (request.method === "PATCH" && sourceConfigurationMatch) {
    if (!context.projects?.getResource) {
      throw new HttpRouteError("data connection project resource lookup service is unavailable", 503);
    }
    if (!context.serviceScope.projectId) {
      throw new HttpRouteError("data connection source configuration update requires projectId", 400);
    }
    const body = normalizeDataConnectionSourceConfigurationUpdateRequest(
      await readJsonBodyWithSchema(request, dataConnectionSourceConfigurationUpdateRequestSchema)
    );
    const existing = await readDataConnectionProjectResourceById(
      context.projects,
      context.serviceScope.projectId,
      sourceConfigurationMatch.resourceId,
      context.accessOptions
    );
    if (!existing) throw new HttpRouteError("data connection source resource not found", 404);
    requireDataConnectionSourcePolicyAccess(existing, context.serviceScope);
    const metadata = dataConnectionConfiguredSourceResourceMetadata(existing);
    if (!metadata) throw new HttpRouteError("data connection source is not project-configured", 409);
    const registry = (await context.controller.registry(context.serviceScope)).body as DataConnectionRegistryResponse;
    const sourceType = registry.sourceTypes?.find((candidate) => candidate.id === metadata.sourceTypeId);
    if (!sourceType) throw new HttpRouteError(`unknown data connection source type: ${metadata.sourceTypeId}`, 400);
    validateDataConnectionSourceConfiguration(body.configuration, sourceType);
    const result = await context.projects.updateResource(
      context.serviceScope.projectId,
      existing.resourceId,
      {
        ...dataConnectionSourceConfigurationResourceUpdateRequest(existing, body, context.actor),
        ...context.accessOptions
      }
    );
    const projectedRegistry = applyDataConnectionProjectSourceResources(registry, [result.resource]);
    const projectedSource = projectedRegistry.sources.find((source) => source.id === result.resource.resourceId);
    if (!projectedSource) throw new HttpRouteError("updated data connection source is missing from the project registry projection", 500);
    sendJson(response, dataConnectionSourceConfigurationUpdateResponse(result.resource, projectedSource));
    return true;
  }

  return false;
}

function routeFailureMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

async function readDataConnectionProjectResourceById(
  projects: PlatformProjectService,
  projectId: string,
  resourceId: string,
  accessOptions: Parameters<NonNullable<PlatformProjectService["getResource"]>>[2]
): Promise<PlatformProjectResourceRecord | null> {
  try {
    return (await projects.getResource!(projectId, resourceId, accessOptions)).resource;
  } catch (error) {
    if (routeErrorStatus(error) === 404) return null;
    throw error;
  }
}

function requireDataConnectionSourcePolicyAccess(
  resource: PlatformProjectResourceRecord,
  scope: DataConnectionProjectScope
): void {
  const security = dataConnectionSourceSecurityPolicyFromResource(resource);
  if (!dataConnectionSourceAccessAllowed(security ?? undefined, scope)) {
    throw new HttpRouteError("data connection source access policy denied this operation", 403);
  }
}

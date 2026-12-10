import type { IncomingMessage, ServerResponse } from "node:http";
import { z } from "zod";
import { sendJson } from "../http/http.js";
import { matchRoutePath, readJsonBodyWithSchema, sendRouteError } from "../http/route_helpers.js";
import {
  requestFiniteNumberSchema,
  requestIdSchema,
  requestNonNegativeIntegerSchema,
  requestRequiredTextSchema,
  requestStrictObject,
  requestTextSchema
} from "../http/request_schema.js";
import type {
  ModelStudioDirectDeploymentResponse,
  ModelStudioDirectDeploymentStartRequest,
  ModelStudioFunctionPublishRequest,
  ModelStudioFunctionPublishResponse,
  ModelStudioModelVersionPromoteRequest,
  ModelStudioModelVersionPromoteResponse,
  ModelStudioRuntimeResponse,
  ModelStudioTrainingJobCreateRequest,
  ModelStudioTrainingJobCreateResponse,
  ModelStudioWorkspaceResponse
} from "#shared";
import type { PlatformModelStudioService } from "../core/runtime/platform_runtime_services.js";
import {
  PLATFORM_PERMISSION_PLATFORM_ADMIN,
  type PlatformAuthService
} from "../platform/identity/platform_auth.js";
import {
  modelStudioModelScopeFromUrl,
  modelStudioProjectScopeFromUrl,
  modelStudioTrainingJobScopeFromUrl
} from "../platform/models/platform_model_studio_route_model.js";
import type { PlatformProjectContextFilters } from "../platform/projects/access/project_context_filtering.js";
import type { PlatformProjectService } from "../platform/projects/platform_project_contract.js";
import { requireRoutePermission, requireRouteUser } from "./route_auth.js";
import { requireRouteProjectAccess, type RouteProjectAccessMode } from "./access/route_project_access.js";

interface ModelStudioRouteContext {
  modelStudio: PlatformModelStudioService;
  projects?: PlatformProjectService;
  auth?: PlatformAuthService;
}

const modelStudioProjectBindingSchema = requestStrictObject({
  projectId: requestIdSchema,
  resourceId: requestIdSchema,
  resourceType: z.enum(["model-studio", "model", "model-training-job"]),
  resourceName: requestRequiredTextSchema
});

const modelStudioSchemaFieldSchema = requestStrictObject({
  id: requestIdSchema,
  label: requestRequiredTextSchema,
  type: z.enum(["string", "integer", "double", "boolean", "timestamp"]),
  required: z.boolean()
});

const modelStudioDatasetReferenceSchema = requestStrictObject({
  datasetId: requestIdSchema.optional(),
  sourceId: requestIdSchema.optional(),
  projectId: requestIdSchema.optional(),
  resourceId: requestIdSchema.optional(),
  resourceType: requestIdSchema.optional(),
  name: requestTextSchema.optional(),
  path: z.string().trim().max(4_096).optional(),
  rowCount: requestNonNegativeIntegerSchema.optional(),
  schema: z.array(modelStudioSchemaFieldSchema).max(10_000).optional()
});

const modelStudioTrainingJobCreateRequestSchema: z.ZodType<ModelStudioTrainingJobCreateRequest> = requestStrictObject({
  name: requestTextSchema.optional(),
  taskType: z.enum(["regression", "classification", "forecasting"]).optional(),
  framework: z.enum(["sklearn", "pytorch", "onnx", "xgboost", "custom"]).optional(),
  inputDataset: modelStudioDatasetReferenceSchema,
  evaluationDataset: modelStudioDatasetReferenceSchema.optional(),
  targetColumn: requestIdSchema.optional(),
  featureColumns: z.array(requestIdSchema).max(10_000).optional(),
  trainSplit: requestFiniteNumberSchema.min(0).max(1).optional(),
  validationSplit: requestFiniteNumberSchema.min(0).max(1).optional(),
  projectBinding: modelStudioProjectBindingSchema.optional(),
  actor: requestIdSchema.optional()
});

const modelStudioModelVersionPromoteRequestSchema: z.ZodType<ModelStudioModelVersionPromoteRequest> = requestStrictObject({
  projectBinding: modelStudioProjectBindingSchema.optional(),
  actor: requestIdSchema.optional()
});

const modelStudioDirectDeploymentStartRequestSchema: z.ZodType<ModelStudioDirectDeploymentStartRequest> = requestStrictObject({
  projectBinding: modelStudioProjectBindingSchema.optional(),
  actor: requestIdSchema.optional()
});

const modelStudioFunctionPublishRequestSchema: z.ZodType<ModelStudioFunctionPublishRequest> = requestStrictObject({
  functionName: requestTextSchema.optional(),
  apiName: requestIdSchema.optional(),
  actor: requestIdSchema.optional()
});

export async function handleModelStudioRoutes(
  request: IncomingMessage,
  response: ServerResponse,
  url: URL,
  context: ModelStudioRouteContext
): Promise<boolean> {
  if (!url.pathname.startsWith("/api/model-studio")) {
    return false;
  }

  try {
    if (request.method === "GET" && url.pathname === "/api/model-studio") {
      const filters = modelStudioProjectScopeFromUrl(url);
      const access = await requireModelStudioProjectAccess(request, context, filters, "read");
      const body: ModelStudioWorkspaceResponse = await context.modelStudio.workspace({
        ...filters,
        actor: access.actor,
        ...access.accessOptions
      });
      sendJson(response, body);
      return true;
    }

    if (request.method === "GET" && url.pathname === "/api/model-studio/runtime") {
      await requireRouteUser(request, context.auth);
      await requireRoutePermission(
        request,
        context.auth,
        PLATFORM_PERMISSION_PLATFORM_ADMIN,
        "model studio runtime metadata requires platform admin permission"
      );
      const body: ModelStudioRuntimeResponse = {
        ok: true,
        kind: "model_studio_runtime",
        generatedAt: new Date().toISOString(),
        runtime: await context.modelStudio.runtime()
      };
      sendJson(response, body);
      return true;
    }

    if (request.method === "POST" && url.pathname === "/api/model-studio/training-jobs") {
      const body = await readJsonBodyWithSchema(request, modelStudioTrainingJobCreateRequestSchema);
      const filters = modelStudioTrainingJobScopeFromUrl(url);
      const access = await requireModelStudioProjectAccess(request, context, filters, "write");
      const result: ModelStudioTrainingJobCreateResponse = await context.modelStudio.createTrainingJob({
        ...body,
        actor: access.actor
      }, {
        ...filters,
        actor: access.actor,
        ...access.accessOptions
      });
      sendJson(response, result, 201);
      return true;
    }

    const promoteMatch = matchRoutePath(url, "/api/model-studio/models/:modelId/versions/:versionId/promote");
    if (request.method === "POST" && promoteMatch) {
      const body = await readJsonBodyWithSchema(request, modelStudioModelVersionPromoteRequestSchema);
      const filters = modelStudioModelScopeFromUrl(url);
      const access = await requireModelStudioProjectAccess(request, context, filters, "write");
      const result: ModelStudioModelVersionPromoteResponse = await context.modelStudio.promoteModelVersion(
        promoteMatch.modelId,
        promoteMatch.versionId,
        {
          ...body,
          actor: access.actor
        },
        {
          ...filters,
          actor: access.actor,
          ...access.accessOptions
        }
      );
      sendJson(response, result);
      return true;
    }

    const deploymentMatch = matchRoutePath(url, "/api/model-studio/models/:modelId/versions/:versionId/deployment");
    if (request.method === "POST" && deploymentMatch) {
      if (!context.modelStudio.startDirectDeployment) {
        sendJson(response, { error: "model studio direct deployment is not attached" }, 503);
        return true;
      }
      const body = await readJsonBodyWithSchema(request, modelStudioDirectDeploymentStartRequestSchema);
      const filters = modelStudioModelScopeFromUrl(url);
      const access = await requireModelStudioProjectAccess(request, context, filters, "write");
      const result: ModelStudioDirectDeploymentResponse = await context.modelStudio.startDirectDeployment(
        deploymentMatch.modelId,
        deploymentMatch.versionId,
        { ...body, actor: access.actor },
        { ...filters, actor: access.actor, ...access.accessOptions }
      );
      sendJson(response, result, 201);
      return true;
    }

    const publishFunctionMatch = matchRoutePath(
      url,
      "/api/model-studio/models/:modelId/deployments/:deploymentId/publish-function"
    );
    if (request.method === "POST" && publishFunctionMatch) {
      if (!context.modelStudio.publishDeploymentFunction) {
        sendJson(response, { error: "model studio Function publication is not attached" }, 503);
        return true;
      }
      const body = await readJsonBodyWithSchema(request, modelStudioFunctionPublishRequestSchema);
      const filters = modelStudioModelScopeFromUrl(url);
      const access = await requireModelStudioProjectAccess(request, context, filters, "write");
      const result: ModelStudioFunctionPublishResponse = await context.modelStudio.publishDeploymentFunction(
        publishFunctionMatch.modelId,
        publishFunctionMatch.deploymentId,
        { ...body, actor: access.actor },
        { ...filters, actor: access.actor, ...access.accessOptions }
      );
      sendJson(response, result);
      return true;
    }

    sendJson(response, { error: "model studio endpoint not found" }, 404);
    return true;
  } catch (error) {
    sendRouteError(response, error);
    return true;
  }
}

async function requireModelStudioProjectAccess(
  request: IncomingMessage,
  context: ModelStudioRouteContext,
  scope: PlatformProjectContextFilters,
  mode: RouteProjectAccessMode
) {
  return requireRouteProjectAccess(request, {
    auth: context.auth,
    projects: context.projects,
    scope,
    mode,
    area: "model studio"
  });
}

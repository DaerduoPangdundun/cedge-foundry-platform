import {bodylessMutationRequestSchema} from "../../http/bodyless_mutation_request_schema.js";
import {readJsonBodyWithLimitAndSchema} from "../../http/route_helpers.js";
import type { IncomingMessage, ServerResponse } from "node:http";
import { z } from "zod";
import type {
  DataConnectionSourceCredentialRotateRequest,
  DataConnectionSourcePreviewRequest
} from "#shared/data-connection";
import { DATA_CONNECTION_SOURCE_PREVIEW_DEFAULT_LIMIT } from "#shared/data-connection";
import type { DataConnectionProjectScope } from "../../data_connection/scope/project_scope.js";
import type { DataConnectionRouteController } from "../../data_connection/routes/route_controller.js";
import { sendDataConnectionControllerJson } from "./data_connection_http_result.js";
import { HttpRouteError, matchRoutePath, readJsonBodyWithSchema, readPositiveIntegerQueryParam } from "../../http/route_helpers.js";
import { requestIdSchema, requestPositiveIntegerSchema, requestStrictObject, requestTextSchema } from "../../http/request_schema.js";

const MAX_DATA_CONNECTION_PREVIEW_FIELDS = 100;
const MAX_DATA_CONNECTION_PREVIEW_FIELD_NAME_LENGTH = 256;
const MAX_DATA_CONNECTION_PREVIEW_LIMIT = 50;
const MAX_DATA_CONNECTION_PREVIEW_FILTERS = 16;
const MAX_DATA_CONNECTION_PREVIEW_FILTER_VALUE_LENGTH = 512;

const dataConnectionSourceCredentialRotateRequestSchema: z.ZodType<DataConnectionSourceCredentialRotateRequest> = requestStrictObject({
  sourceId: requestIdSchema,
  value: z.string().min(1).max(65_536).optional(),
  values: z.record(z.string(), z.string().max(65_536)).refine((value) => Object.keys(value).length <= 100, "too many credential values").optional(),
  label: requestTextSchema.optional(),
  rotationIntervalDays: requestPositiveIntegerSchema.max(36_500).optional(),
  requestedBy: requestIdSchema.optional(),
  projectId: requestIdSchema.optional(),
  resourceId: requestIdSchema.optional(),
  resourceType: requestIdSchema.optional(),
  organizationId: requestIdSchema.optional(),
  spaceId: requestIdSchema.optional()
});

const dataConnectionSourcePreviewRequestSchema: z.ZodType<DataConnectionSourcePreviewRequest> = requestStrictObject({
  fieldNames: z.array(z.string().trim().min(1).max(MAX_DATA_CONNECTION_PREVIEW_FIELD_NAME_LENGTH)).max(MAX_DATA_CONNECTION_PREVIEW_FIELDS).optional(),
  limit: requestPositiveIntegerSchema.max(MAX_DATA_CONNECTION_PREVIEW_LIMIT).optional(),
  filters: z.record(
    z.string().trim().min(1).max(MAX_DATA_CONNECTION_PREVIEW_FIELD_NAME_LENGTH),
    z.union([
      z.string().trim().min(1).max(MAX_DATA_CONNECTION_PREVIEW_FILTER_VALUE_LENGTH),
      z.array(z.string().trim().min(1).max(MAX_DATA_CONNECTION_PREVIEW_FILTER_VALUE_LENGTH)).min(1).max(16)
    ])
  ).refine((value) => Object.keys(value).length <= MAX_DATA_CONNECTION_PREVIEW_FILTERS, "too many preview filters").optional(),
  transactionType: z.enum(["snapshot", "append", "update"]).optional()
});

export interface DataConnectionCatalogRouteContext {
  controller: DataConnectionRouteController;
  serviceScope: DataConnectionProjectScope;
  actor?: string;
}

export async function handleDataConnectionCatalogRoutes(
  request: IncomingMessage,
  response: ServerResponse,
  url: URL,
  context: DataConnectionCatalogRouteContext
): Promise<boolean> {
  const { controller, serviceScope, actor } = context;

  if (request.method === "GET" && url.pathname === "/api/data-connection") {
    sendDataConnectionControllerJson(response, await controller.registry(serviceScope));
    return true;
  }

  if (request.method === "GET" && url.pathname === "/api/data-connection/discover") {
    sendDataConnectionControllerJson(response, await controller.discoverSources({
      ...serviceScope,
      ...(url.searchParams.get("sourceId") ? { sourceId: url.searchParams.get("sourceId") ?? undefined } : {}),
      ...(url.searchParams.get("sourceTypeId") ? { sourceTypeId: url.searchParams.get("sourceTypeId") ?? undefined } : {}),
      ...(url.searchParams.get("q") ? { query: url.searchParams.get("q") ?? undefined } : {}),
      limit: readPositiveIntegerQueryParam(url, "limit", 50),
      ...(actor ? { requestedBy: actor } : {})
    }));
    return true;
  }

  if (request.method === "GET" && url.pathname === "/api/data-connection/config") {
    sendDataConnectionControllerJson(response, await controller.config(serviceScope));
    return true;
  }

  if (request.method === "GET" && url.pathname === "/api/data-connection/validation") {
    sendDataConnectionControllerJson(response, await controller.validation(serviceScope));
    return true;
  }

  if (request.method === "GET" && url.pathname === "/api/data-connection/sources") {
    sendDataConnectionControllerJson(response, await controller.sources(serviceScope));
    return true;
  }

  if (request.method === "GET" && url.pathname === "/api/data-connection/source-instances") {
    sendDataConnectionControllerJson(response, await controller.sourceInstances(serviceScope));
    return true;
  }

  if (request.method === "GET" && url.pathname === "/api/data-connection/health-records") {
    const limit = readPositiveIntegerQueryParam(url, "limit", 200);
    sendDataConnectionControllerJson(response, await controller.sourceHealthRecords(limit, serviceScope));
    return true;
  }

  if (request.method === "GET" && url.pathname === "/api/data-connection/source-accesses") {
    const limit = readPositiveIntegerQueryParam(url, "limit", 12);
    sendDataConnectionControllerJson(response, await controller.sourceAccesses(limit, serviceScope));
    return true;
  }

  const sourceAccessMatch = matchRoutePath(url, "/api/data-connection/sources/:sourceId/access");
  if (request.method === "POST" && sourceAccessMatch) {
    await readJsonBodyWithLimitAndSchema(request, 1024, bodylessMutationRequestSchema);
    sendDataConnectionControllerJson(
      response,
      await controller.recordSourceAccess(sourceAccessMatch.sourceId, serviceScope)
    );
    return true;
  }

  if (request.method === "GET" && url.pathname === "/api/data-connection/source-credentials") {
    sendDataConnectionControllerJson(response, await controller.sourceCredentials(serviceScope));
    return true;
  }

  if (request.method === "POST" && url.pathname === "/api/data-connection/source-credentials/rotate") {
    const body = await readJsonBodyWithSchema(request, dataConnectionSourceCredentialRotateRequestSchema);
    sendDataConnectionControllerJson(response, await controller.rotateSourceCredential({
      ...body,
      ...(actor ? { requestedBy: actor } : {})
    }, serviceScope));
    return true;
  }

  const sourceSchemaMatch = matchRoutePath(url, "/api/data-connection/sources/:sourceId/schema");
  if (request.method === "GET" && sourceSchemaMatch) {
    sendDataConnectionControllerJson(response, await controller.sourceSchema(sourceSchemaMatch.sourceId, serviceScope));
    return true;
  }

  const objectSchemaMatch = matchRoutePath(url, "/api/data-connection/connector-objects/:objectRef/schema");
  if (request.method === "GET" && objectSchemaMatch) {
    sendDataConnectionControllerJson(response, await controller.connectorObjectSchema(
      objectSchemaMatch.objectRef,
      requiredSourceTypeId(url),
      serviceScope,
      url.searchParams.get("sourceId") ?? undefined
    ));
    return true;
  }

  const sourcePreviewMatch = matchRoutePath(url, "/api/data-connection/sources/:sourceId/preview");
  if (request.method === "GET" && sourcePreviewMatch) {
    sendDataConnectionControllerJson(response, await controller.sourcePreview(
      sourcePreviewMatch.sourceId,
      dataConnectionPreviewRequestFromQuery(
        dataConnectionPreviewFieldNames(url),
        readPositiveIntegerQueryParam(url, "limit", DATA_CONNECTION_SOURCE_PREVIEW_DEFAULT_LIMIT, MAX_DATA_CONNECTION_PREVIEW_LIMIT)
      ),
      serviceScope
    ));
    return true;
  }

  if (request.method === "POST" && sourcePreviewMatch) {
    const body = await readJsonBodyWithSchema(request, dataConnectionSourcePreviewRequestSchema);
    sendDataConnectionControllerJson(response, await controller.sourcePreview(
      sourcePreviewMatch.sourceId,
      normalizeDataConnectionPreviewRequest(body),
      serviceScope
    ));
    return true;
  }

  const syncPreviewMatch = matchRoutePath(url, "/api/data-connection/syncs/:syncId/preview");
  if (request.method === "GET" && syncPreviewMatch) {
    sendDataConnectionControllerJson(response, await controller.syncPreview(
      syncPreviewMatch.syncId,
      dataConnectionPreviewRequestFromQuery(
        dataConnectionPreviewFieldNames(url),
        readPositiveIntegerQueryParam(url, "limit", DATA_CONNECTION_SOURCE_PREVIEW_DEFAULT_LIMIT, MAX_DATA_CONNECTION_PREVIEW_LIMIT)
      ),
      serviceScope
    ));
    return true;
  }

  if (request.method === "POST" && syncPreviewMatch) {
    const body = await readJsonBodyWithSchema(request, dataConnectionSourcePreviewRequestSchema);
    sendDataConnectionControllerJson(response, await controller.syncPreview(
      syncPreviewMatch.syncId,
      normalizeDataConnectionPreviewRequest(body),
      serviceScope
    ));
    return true;
  }

  const objectPreviewMatch = matchRoutePath(url, "/api/data-connection/connector-objects/:objectRef/preview");
  if (request.method === "GET" && objectPreviewMatch) {
    sendDataConnectionControllerJson(response, await controller.connectorObjectPreview(
      objectPreviewMatch.objectRef,
      requiredSourceTypeId(url),
      dataConnectionPreviewRequestFromQuery(
        dataConnectionPreviewFieldNames(url),
        readPositiveIntegerQueryParam(url, "limit", DATA_CONNECTION_SOURCE_PREVIEW_DEFAULT_LIMIT, MAX_DATA_CONNECTION_PREVIEW_LIMIT)
      ),
      serviceScope,
      url.searchParams.get("sourceId") ?? undefined
    ));
    return true;
  }

  if (request.method === "POST" && objectPreviewMatch) {
    const body = await readJsonBodyWithSchema(request, dataConnectionSourcePreviewRequestSchema);
    sendDataConnectionControllerJson(response, await controller.connectorObjectPreview(
      objectPreviewMatch.objectRef,
      requiredSourceTypeId(url),
      normalizeDataConnectionPreviewRequest(body),
      serviceScope,
      url.searchParams.get("sourceId") ?? undefined
    ));
    return true;
  }

  return false;
}

function requiredSourceTypeId(url: URL): string {
  const sourceTypeId = url.searchParams.get("sourceTypeId")?.trim();
  if (!sourceTypeId) throw new HttpRouteError("sourceTypeId is required", 400);
  return sourceTypeId;
}

function dataConnectionPreviewFieldNames(url: URL): string[] {
  const rawFields = url.searchParams.get("fields") ?? "";
  if (rawFields.length > MAX_DATA_CONNECTION_PREVIEW_FIELDS * (MAX_DATA_CONNECTION_PREVIEW_FIELD_NAME_LENGTH + 1)) {
    throw new HttpRouteError("data connection preview fields query is too long", 400);
  }
  return normalizeDataConnectionPreviewRequest({ fieldNames: rawFields.split(",") }).fieldNames ?? [];
}

function dataConnectionPreviewRequestFromQuery(fieldNames: string[], limit: number): DataConnectionSourcePreviewRequest {
  return normalizeDataConnectionPreviewRequest({ fieldNames, limit });
}

function normalizeDataConnectionPreviewRequest(
  request: DataConnectionSourcePreviewRequest
): DataConnectionSourcePreviewRequest {
  if (!request || typeof request !== "object" || Array.isArray(request)) {
    throw new HttpRouteError("data connection preview request must be an object", 400);
  }
  if (request.fieldNames !== undefined && !Array.isArray(request.fieldNames)) {
    throw new HttpRouteError("data connection preview fieldNames must be an array", 400);
  }
  const rawFieldNames = request.fieldNames ?? [];
  if (rawFieldNames.length > MAX_DATA_CONNECTION_PREVIEW_FIELDS) {
    throw new HttpRouteError(
      `data connection preview fieldNames must contain at most ${MAX_DATA_CONNECTION_PREVIEW_FIELDS} values`,
      400
    );
  }
  if (rawFieldNames.some((fieldName) => typeof fieldName !== "string")) {
    throw new HttpRouteError("data connection preview fieldNames must contain only strings", 400);
  }
  const fieldNames = Array.from(new Set(rawFieldNames.map((fieldName) => fieldName.trim()).filter(Boolean)));
  if (fieldNames.some((fieldName) => fieldName.length > MAX_DATA_CONNECTION_PREVIEW_FIELD_NAME_LENGTH)) {
    throw new HttpRouteError(
      `data connection preview field names must be at most ${MAX_DATA_CONNECTION_PREVIEW_FIELD_NAME_LENGTH} characters`,
      400
    );
  }
  if (request.limit !== undefined && (
    !Number.isInteger(request.limit)
    || request.limit < 1
    || request.limit > MAX_DATA_CONNECTION_PREVIEW_LIMIT
  )) {
    throw new HttpRouteError(
      `data connection preview limit must be an integer between 1 and ${MAX_DATA_CONNECTION_PREVIEW_LIMIT}`,
      400
    );
  }
  const rawFilters = request.filters ?? {};
  if (!rawFilters || typeof rawFilters !== "object" || Array.isArray(rawFilters)) {
    throw new HttpRouteError("data connection preview filters must be an object", 400);
  }
  const filterEntries = Object.entries(rawFilters);
  if (filterEntries.length > MAX_DATA_CONNECTION_PREVIEW_FILTERS) {
    throw new HttpRouteError(
      `data connection preview filters must contain at most ${MAX_DATA_CONNECTION_PREVIEW_FILTERS} values`,
      400
    );
  }
  const filters = Object.fromEntries(filterEntries.map(([rawKey, rawValue]) => {
    const key = rawKey.trim();
    const values = (Array.isArray(rawValue) ? rawValue : [rawValue])
      .map((value) => typeof value === "string" ? value.trim() : "")
      .filter(Boolean);
    if (!key || key.length > MAX_DATA_CONNECTION_PREVIEW_FIELD_NAME_LENGTH || !values.length || values.length > 16) {
      throw new HttpRouteError("data connection preview filters are invalid", 400);
    }
    if (values.some((value) => value.length > MAX_DATA_CONNECTION_PREVIEW_FILTER_VALUE_LENGTH)) {
      throw new HttpRouteError("data connection preview filter value is too long", 400);
    }
    return [key, Array.isArray(rawValue) ? values : values[0]!] as const;
  }));
  return {
    ...request,
    fieldNames: fieldNames.length ? fieldNames : undefined,
    ...(Object.keys(filters).length ? {filters} : {})
  };
}

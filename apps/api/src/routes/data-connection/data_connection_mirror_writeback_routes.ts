import type { IncomingMessage, ServerResponse } from "node:http";
import { z } from "zod";
import type {
  DataConnectionMirroredDatasetRowOperation,
  DataConnectionWriteBackProposalDecisionRequest,
  DataConnectionWriteBackProposalDrainRequest,
  DataConnectionWriteBackProposalExecutionRequest,
  DataConnectionWriteBackProposalReconcileRequest,
  DataConnectionWriteBackRequest
} from "#shared/data-connection";
import { sendDataConnectionControllerJson } from "./data_connection_http_result.js";
import {
  HttpRouteError,
  matchRoutePath,
  readJsonBodyWithSchema,
  readPositiveIntegerQueryParam
} from "../../http/route_helpers.js";
import { requestIdSchema, requestPositiveIntegerSchema, requestStrictObject, requestTextSchema } from "../../http/request_schema.js";
import type { DataConnectionRouteController } from "../../data_connection/routes/route_controller.js";
import type { DataConnectionProjectScope } from "../../data_connection/scope/project_scope.js";

export interface DataConnectionMirrorWritebackRouteContext {
  controller: DataConnectionRouteController;
  serviceScope: DataConnectionProjectScope;
  actor?: string;
}

const dataConnectionWriteBackDecisionBaseShape = {
  actor: requestIdSchema.optional(),
  reason: requestTextSchema.optional()
};

const dataConnectionWriteBackProposalDrainRequestSchema: z.ZodType<DataConnectionWriteBackProposalDrainRequest> = requestStrictObject({
  ...dataConnectionWriteBackDecisionBaseShape,
  limit: requestPositiveIntegerSchema.max(10_000).optional(),
  autoReconcileRevisionConflicts: z.boolean().optional()
});

const dataConnectionWriteBackProposalExecutionRequestSchema: z.ZodType<DataConnectionWriteBackProposalExecutionRequest> = requestStrictObject({
  ...dataConnectionWriteBackDecisionBaseShape
});

const dataConnectionWriteBackProposalFieldReconciliationSchema = requestStrictObject({
  recordId: requestIdSchema.optional(),
  field: requestIdSchema,
  action: z.enum(["keep_proposed", "accept_current", "use_value"]),
  proposedValue: z.json().optional(),
  currentValue: z.json().optional(),
  baselineValue: z.json().optional(),
  resolvedValue: z.json().optional()
});

const dataConnectionWriteBackProposalReconcileRequestSchema: z.ZodType<DataConnectionWriteBackProposalReconcileRequest> = requestStrictObject({
  ...dataConnectionWriteBackDecisionBaseShape,
  fieldResolutions: z.array(dataConnectionWriteBackProposalFieldReconciliationSchema).max(100_000).optional()
});

const dataConnectionWriteBackProposalDecisionRequestSchema: z.ZodType<DataConnectionWriteBackProposalDecisionRequest> = requestStrictObject({
  ...dataConnectionWriteBackDecisionBaseShape,
  changeTicket: requestTextSchema.optional()
});

const dataConnectionWriteBackRecordSchema = requestStrictObject({
  recordId: requestIdSchema.optional(),
  fields: z.record(z.string(), z.json()),
  currentFields: z.record(z.string(), z.json()).optional(),
  expectedRevision: z.union([z.string().max(4_096), z.number().finite()]).optional()
});

const dataConnectionWriteBackRequestSchema: z.ZodType<DataConnectionWriteBackRequest> = requestStrictObject({
  sourceTypeId: requestIdSchema,
  idempotencyKey: requestIdSchema.optional(),
  objectRef: z.string().trim().min(1).max(4_096),
  action: z.enum(["create", "update", "delete", "compute"]),
  records: z.array(dataConnectionWriteBackRecordSchema).min(1).max(100_000),
  dryRun: z.literal(true).optional(),
  justification: requestTextSchema.optional(),
  requestedBy: requestIdSchema.optional(),
  projectId: requestIdSchema.optional(),
  resourceId: requestIdSchema.optional(),
  resourceType: requestIdSchema.optional(),
  organizationId: requestIdSchema.optional(),
  spaceId: requestIdSchema.optional(),
  branchName: requestIdSchema.optional()
});

export async function handleDataConnectionMirrorWritebackRoutes(
  request: IncomingMessage,
  response: ServerResponse,
  url: URL,
  context: DataConnectionMirrorWritebackRouteContext
): Promise<boolean> {
  if (request.method === "GET" && url.pathname === "/api/data-connection/mirrored-dataset/rows") {
    const limit = readPositiveIntegerQueryParam(url, "limit", 50);
    sendDataConnectionControllerJson(
      response,
      await context.controller.mirroredDatasetRows(limit, dataConnectionMirroredDatasetRowScopeFromUrl(url, context.serviceScope))
    );
    return true;
  }

  if (request.method === "GET" && url.pathname === "/api/data-connection/mirrored-dataset/query") {
    const limit = readPositiveIntegerQueryParam(url, "limit", 50);
    sendDataConnectionControllerJson(
      response,
      await context.controller.governedDatasetQuery(limit, dataConnectionGovernedDatasetQueryScopeFromUrl(url, context.serviceScope))
    );
    return true;
  }

  if (request.method === "GET" && url.pathname === "/api/data-connection/mirrored-dataset/row-events") {
    const limit = readPositiveIntegerQueryParam(url, "limit", 50);
    sendDataConnectionControllerJson(
      response,
      await context.controller.mirroredDatasetRowEvents(limit, dataConnectionMirroredDatasetRowEventScopeFromUrl(url, context.serviceScope))
    );
    return true;
  }

  if (request.method === "GET" && url.pathname === "/api/data-connection/writeback/proposals") {
    const limit = readPositiveIntegerQueryParam(url, "limit", 30);
    sendDataConnectionControllerJson(response, await context.controller.writeBackProposals(limit, context.serviceScope));
    return true;
  }

  if (request.method === "POST" && url.pathname === "/api/data-connection/writeback/proposals/drain") {
    const body = await readJsonBodyWithSchema(request, dataConnectionWriteBackProposalDrainRequestSchema);
    sendDataConnectionControllerJson(response, await context.controller.drainWriteBackProposals({
      ...body,
      ...(context.actor ? { actor: context.actor } : {})
    }, context.serviceScope));
    return true;
  }

  const writeBackProposalDecisionMatch = matchRoutePath(url, "/api/data-connection/writeback/proposals/:proposalId/:decision");
  if (request.method === "POST" && writeBackProposalDecisionMatch) {
    const decision = writeBackProposalDecisionMatch.decision;
    if (decision === "execute") {
      const body = await readJsonBodyWithSchema(request, dataConnectionWriteBackProposalExecutionRequestSchema);
      sendDataConnectionControllerJson(response, await context.controller.executeWriteBackProposal(
        writeBackProposalDecisionMatch.proposalId,
        {
          ...body,
          ...(context.actor ? { actor: context.actor } : {})
        },
        context.serviceScope
      ));
      return true;
    }
    if (decision === "reconcile") {
      const body = await readJsonBodyWithSchema(request, dataConnectionWriteBackProposalReconcileRequestSchema);
      sendDataConnectionControllerJson(response, await context.controller.reconcileWriteBackProposalRevision(
        writeBackProposalDecisionMatch.proposalId,
        {
          ...body,
          ...(context.actor ? { actor: context.actor } : {})
        },
        context.serviceScope
      ));
      return true;
    }
    if (decision !== "approve" && decision !== "reject") {
      throw new HttpRouteError(`unknown writeback proposal decision: ${decision}`, 404);
    }
    const body = await readJsonBodyWithSchema(request, dataConnectionWriteBackProposalDecisionRequestSchema);
    sendDataConnectionControllerJson(response, await context.controller.decideWriteBackProposal(
      writeBackProposalDecisionMatch.proposalId,
      decision === "approve" ? "approved" : "rejected",
      {
        ...body,
        ...(context.actor ? { actor: context.actor } : {})
      },
      context.serviceScope
    ));
    return true;
  }

  if (request.method === "POST" && url.pathname === "/api/data-connection/writeback") {
    const body = await readJsonBodyWithSchema(request, dataConnectionWriteBackRequestSchema);
    sendDataConnectionControllerJson(response, await context.controller.writeBackRecords({
      ...body,
      ...context.serviceScope,
      ...(context.actor ? { requestedBy: context.actor } : {})
    }, context.serviceScope));
    return true;
  }

  return false;
}

const MIRRORED_DATASET_ROW_OPERATIONS = new Set<DataConnectionMirroredDatasetRowOperation>([
  "upsert",
  "delete"
]);

function dataConnectionMirroredDatasetRowScopeFromUrl(
  url: URL,
  scope: DataConnectionProjectScope
) {
  const cursor = dataConnectionMirroredDatasetRowCursorFromUrl(url);
  return {
    ...scope,
    ...dataConnectionMirroredDatasetRowFiltersFromUrl(url),
    ...(cursor ? { cursor } : {})
  };
}

function dataConnectionGovernedDatasetQueryScopeFromUrl(
  url: URL,
  scope: DataConnectionProjectScope
) {
  const rowScope = dataConnectionMirroredDatasetRowScopeFromUrl(url, scope);
  return {
    ...rowScope,
    active: rowScope.active ?? true,
    staleAfterSeconds: readPositiveIntegerQueryParam(url, "staleAfterSeconds", 24 * 60 * 60, 30 * 24 * 60 * 60)
  };
}

function dataConnectionMirroredDatasetRowEventScopeFromUrl(
  url: URL,
  scope: DataConnectionProjectScope
) {
  const operation = optionalQueryString(url, "operation");
  if (operation && !MIRRORED_DATASET_ROW_OPERATIONS.has(operation as DataConnectionMirroredDatasetRowOperation)) {
    throw new HttpRouteError(`unknown mirrored dataset row operation: ${operation}`, 400);
  }
  return {
    ...dataConnectionMirroredDatasetRowScopeFromUrl(url, scope),
    ...(operation ? { operation: operation as DataConnectionMirroredDatasetRowOperation } : {}),
    ...optionalQueryStringProperty(url, "runId")
  };
}

function dataConnectionMirroredDatasetRowFiltersFromUrl(url: URL) {
  const active = optionalBooleanQueryParam(url, "active");
  return {
    ...optionalQueryStringProperty(url, "mirrorId"),
    ...optionalQueryStringProperty(url, "rowId"),
    ...optionalQueryStringProperty(url, "sourceId"),
    ...optionalQueryStringProperty(url, "sourceInstanceId"),
    ...optionalQueryStringProperty(url, "sourcePrimaryKey"),
    ...optionalQueryStringProperty(url, "targetDatasetId"),
    ...optionalQueryStringProperty(url, "targetObjectTypeId"),
    ...optionalQueryStringProperty(url, "schemaDigest"),
    ...(typeof active === "boolean" ? { active } : {})
  };
}

function dataConnectionMirroredDatasetRowCursorFromUrl(url: URL) {
  const updatedAt = optionalQueryString(url, "cursorUpdatedAt");
  const rowId = optionalQueryString(url, "cursorRowId");
  const mirrorId = optionalQueryString(url, "cursorMirrorId");
  if (!updatedAt && !rowId && !mirrorId) return undefined;
  if (!updatedAt || !rowId) {
    throw new HttpRouteError("cursorUpdatedAt and cursorRowId must be provided together", 400);
  }
  return { updatedAt, rowId, ...(mirrorId ? { mirrorId } : {}) };
}

function optionalQueryStringProperty(url: URL, name: string): Record<string, string> {
  const value = optionalQueryString(url, name);
  return value ? { [name]: value } : {};
}

function optionalBooleanQueryParam(url: URL, name: string): boolean | undefined {
  const value = optionalQueryString(url, name);
  if (!value) return undefined;
  if (value === "true") return true;
  if (value === "false") return false;
  throw new HttpRouteError(`${name} must be true or false`, 400);
}

function optionalQueryString(url: URL, name: string): string | undefined {
  return url.searchParams.get(name)?.trim() || undefined;
}

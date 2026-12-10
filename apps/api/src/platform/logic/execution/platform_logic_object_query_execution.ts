import type {
  LogicBlockDefinition,
  LogicBlockRunRecord,
  LogicFunctionDefinition,
  LogicFunctionRunRequest,
  LogicRunProblem
} from "#shared/logic";
import type {
  PlatformObjectRecord,
  PlatformObjectSetAccessRequest,
  PlatformObjectSetPrincipal
} from "#shared/objects";
import type { PlatformObjectService } from "../../../core/runtime/platform_runtime_services.js";
import { resolveLogicValueRef } from "../models/platform_logic_block_input_model.js";
import type { PlatformTenantScope } from "../../tenancy/platform_tenant_scope.js";
import { platformObjectFilterMatcher } from "../../objects/query/platform_object_filter_expression.js";
import { readLogicObjectQueryRecords } from "../support/platform_logic_object_query_reader.js";
import { executeOntologySqlBlock } from "./platform_logic_ontology_sql_execution.js";
import { logicObjectReadAccess } from "../access/platform_logic_object_access.js";

type LogicBlockRunBase = Pick<LogicBlockRunRecord, "blockId" | "kind" | "label" | "startedAt" | "inputPreview" | "outputKey">;
type LogicBlockRunWithoutTiming = Omit<LogicBlockRunRecord, "completedAt" | "durationMs">;

interface ObjectQueryExecutionRuntime {
  objects?: PlatformObjectService;
  signal?: AbortSignal;
  tenant?: PlatformTenantScope;
  principal?: PlatformObjectSetPrincipal;
  objectAccess?: PlatformObjectSetAccessRequest;
}

export async function executeObjectQueryBlock(
  base: LogicBlockRunBase,
  block: LogicBlockDefinition,
  definition: LogicFunctionDefinition,
  request: LogicFunctionRunRequest,
  executionContext: Record<string, unknown>,
  runtime: ObjectQueryExecutionRuntime
): Promise<LogicBlockRunWithoutTiming> {
  const query = block.objectQuery;
  if (!query || !runtime.objects) {
    return failedBlock(
      base,
      block,
      "logic_object_query_unavailable",
      "Query objects requires valid configuration and the Ontology object service."
    );
  }
  const projectId = definition.projectBinding?.projectId?.trim();
  if (!projectId) {
    return failedBlock(
      base,
      block,
      "logic_object_query_project_binding_required",
      "Query objects requires a project-bound Function."
    );
  }
  if (!request.actor?.trim()) {
    return failedBlock(
      base,
      block,
      "logic_object_query_actor_required",
      "Query objects requires an authenticated actor."
    );
  }
  const scanLimit = query.scanLimit ?? query.limit;
  try {
    const access = logicObjectReadAccess(definition, request, runtime);
    throwIfAborted(runtime.signal);
    if (query.ontologySql) {
      return executeOntologySqlBlock(base, block, definition, request, {
        objects: runtime.objects,
        signal: runtime.signal,
        tenant: runtime.tenant,
        principal: runtime.principal,
        objectAccess: runtime.objectAccess
      });
    }
    if (query.resultMode === "aggregation") {
      if (!query.aggregation || !runtime.objects.aggregate) {
        return failedBlock(
          base,
          block,
          "logic_object_aggregation_unavailable",
          "Object aggregation requires valid configuration and an indexed Object service."
        );
      }
      const response = await runtime.objects.aggregate({
        objectTypeId: query.objectTypeId,
        ...(query.aggregation.groupBy ? { groupBy: query.aggregation.groupBy } : {}),
        ...(query.aggregation.segmentBy ? { segmentBy: query.aggregation.segmentBy } : {}),
        metric: query.aggregation.metric,
        ...(query.filterExpression ? { filterExpression: query.filterExpression } : {}),
        limit: query.limit,
        projectId,
        scope: "project"
      }, access);
      throwIfAborted(runtime.signal);
      const scalar = !query.aggregation.groupBy;
      return {
        ...base,
        status: "completed",
        summary: scalar
          ? `Query objects computed ${query.aggregation.metric.operation} across ${response.totalObjects} governed Ontology object(s).`
          : `Query objects aggregated ${response.totalObjects} governed Ontology object(s) into ${response.buckets.length} bucket(s).`,
        inputPreview: {
          objectTypeId: query.objectTypeId,
          resultMode: query.resultMode,
          ...(query.aggregation.groupBy ? { groupBy: query.aggregation.groupBy } : {}),
          ...(query.aggregation.segmentBy ? { segmentBy: query.aggregation.segmentBy } : {}),
          metric: query.aggregation.metric,
          bucketLimit: query.limit,
          queryMode: "object_aggregation"
        },
        outputPreview: scalar
          ? response.value ?? null
          : {
              objectTypeId: response.objectTypeId,
              ...(response.groupBy ? { groupBy: response.groupBy } : {}),
              ...(response.segmentBy ? { segmentBy: response.segmentBy } : {}),
              metric: response.metric,
              totalObjects: response.totalObjects,
              buckets: response.buckets
            }
      };
    }
    let records: PlatformObjectRecord[] = [];
    if (query.searchAround) {
      const searchAround = query.searchAround;
      const sourceValue = resolveLogicValueRef(executionContext, searchAround.sourceRef)
        ?? resolveLogicValueRef(request.input, searchAround.sourceRef);
      const sources = Array.isArray(sourceValue) ? sourceValue : [sourceValue];
      if (
        sources.length < 1
        || sources.length > searchAround.sourceLimit
        || sources.some((source) => !objectIdentity(source))
      ) {
        return failedBlock(
          base,
          block,
          "logic_object_search_around_source_invalid",
          `Search Around source ${searchAround.sourceRef} must resolve to between 1 and ${searchAround.sourceLimit} governed Ontology objects.`,
          { sourceRef: searchAround.sourceRef, sourceCount: sources.length }
        );
      }
      const linkedByIdentity = new Map<string, PlatformObjectRecord>();
      for (const source of sources) {
        const identity = objectIdentity(source)!;
        const response = await runtime.objects.traverse({
          objectTypeId: identity.objectTypeId,
          objectId: identity.objectId,
          linkTypeId: searchAround.linkTypeId,
          direction: searchAround.direction,
          limit: 100,
          projectId
        }, access);
        throwIfAborted(runtime.signal);
        if (!response.source) {
          return failedBlock(
            base,
            block,
            "logic_object_search_around_source_unavailable",
            "Search Around source is not available to the current actor.",
            { objectTypeId: identity.objectTypeId, objectId: identity.objectId }
          );
        }
        if (response.total > response.records.length) {
          return failedBlock(
            base,
            block,
            "logic_object_search_around_truncated",
            "Search Around exceeded the governed per-source traversal limit.",
            { sourceObjectId: identity.objectId, total: response.total, returned: response.records.length }
          );
        }
        for (const record of response.records) {
          if (record.objectTypeId !== query.objectTypeId) {
            return failedBlock(
              base,
              block,
              "logic_object_search_around_type_mismatch",
              "Search Around returned an object outside the configured target object type.",
              { expectedObjectTypeId: query.objectTypeId, actualObjectTypeId: record.objectTypeId }
            );
          }
          linkedByIdentity.set(`${record.objectTypeId}\u0000${record.objectId}`, record);
          if (linkedByIdentity.size > scanLimit) {
            return failedBlock(
              base,
              block,
              "logic_object_query_scan_limit_exceeded",
              `Object query exceeds its governed scan limit of ${scanLimit}.`,
              { scanLimit }
            );
          }
        }
      }
      records = [...linkedByIdentity.values()];
      if (query.filterExpression) {
        const matches = platformObjectFilterMatcher(records);
        records = records.filter((record) => matches(record, query.filterExpression));
      }
    } else {
      const read = await readLogicObjectQueryRecords(
        runtime.objects,
        {
          objectTypeId: query.objectTypeId,
          filterExpression: query.filterExpression,
          projectId,
          scope: "project"
        },
        access,
        scanLimit,
        runtime.signal
      );
      if (!read.ok) {
        return failedBlock(
          base,
          block,
          read.code,
          read.message,
          read.details
        );
      }
      records = read.records;
    }
    const selectedRecords = records.sort((left, right) =>
      compareObjectQueryRecords(left, right, query.orderBy ?? [])
    ).slice(0, query.limit);
    if (query.resultMode === "first" && selectedRecords.length === 0) {
      return failedBlock(
        base,
        block,
        "logic_object_query_empty",
        "Object query returned no Ontology object."
      );
    }
    return {
      ...base,
      status: "completed",
      summary: `Query objects read ${selectedRecords.length} governed Ontology object(s).`,
      inputPreview: {
        objectTypeId: query.objectTypeId,
        resultMode: query.resultMode,
        limit: query.limit,
        scanLimit,
        queryMode: query.searchAround ? "search_around" : "object_search",
        ...(query.searchAround ? {
          sourceRef: query.searchAround.sourceRef,
          linkTypeId: query.searchAround.linkTypeId,
          direction: query.searchAround.direction
        } : {}),
        scannedCount: records.length
      },
      outputPreview: query.resultMode === "first" ? selectedRecords[0] : selectedRecords
    };
  } catch (error) {
    if (runtime.signal?.aborted) throw error;
    return failedBlock(
      base,
      block,
      "logic_object_query_failed",
      errorMessage(error)
    );
  }
}

function objectIdentity(value: unknown): { objectTypeId: string; objectId: string } | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const objectTypeId = (value as Record<string, unknown>).objectTypeId;
  const objectId = (value as Record<string, unknown>).objectId;
  return typeof objectTypeId === "string" && objectTypeId.trim()
    && typeof objectId === "string" && objectId.trim()
    ? { objectTypeId, objectId }
    : null;
}

function compareObjectQueryRecords(
  left: PlatformObjectRecord,
  right: PlatformObjectRecord,
  orderBy: NonNullable<NonNullable<LogicBlockDefinition["objectQuery"]>["orderBy"]>
): number {
  for (const order of orderBy) {
    const leftValue = resolveLogicValueRef(left as unknown as Record<string, unknown>, order.propertyPath);
    const rightValue = resolveLogicValueRef(right as unknown as Record<string, unknown>, order.propertyPath);
    const comparison = compareObjectQueryValues(
      leftValue,
      rightValue,
      order.nulls ?? "last",
      order.direction
    );
    if (comparison !== 0) return comparison;
  }
  return left.objectId.localeCompare(right.objectId);
}

function compareObjectQueryValues(
  left: unknown,
  right: unknown,
  nulls: "first" | "last",
  direction: "ascending" | "descending"
): number {
  const leftMissing = left === null || left === undefined;
  const rightMissing = right === null || right === undefined;
  if (leftMissing || rightMissing) {
    if (leftMissing && rightMissing) return 0;
    return leftMissing === (nulls === "first") ? -1 : 1;
  }
  const directionFactor = direction === "descending" ? -1 : 1;
  if (typeof left === "number" && typeof right === "number") return (left - right) * directionFactor;
  if (typeof left === "boolean" && typeof right === "boolean") {
    return (Number(left) - Number(right)) * directionFactor;
  }
  const leftText = String(left);
  const rightText = String(right);
  const leftTimestamp = Date.parse(leftText);
  const rightTimestamp = Date.parse(rightText);
  if (Number.isFinite(leftTimestamp) && Number.isFinite(rightTimestamp)) {
    return (leftTimestamp - rightTimestamp) * directionFactor;
  }
  return leftText.localeCompare(rightText) * directionFactor;
}


function throwIfAborted(signal: AbortSignal | undefined): void {
  if (!signal?.aborted) return;
  const reason = signal.reason;
  throw reason instanceof Error ? reason : new Error("logic execution aborted");
}

function failedBlock(
  base: LogicBlockRunBase,
  block: LogicBlockDefinition,
  code: string,
  message: string,
  details?: unknown
): LogicBlockRunWithoutTiming {
  const problem = {
    id: block.id + "." + code,
    severity: "error",
    code,
    message,
    audience: "operator",
    blockId: block.id,
    details
  } satisfies LogicRunProblem;
  return { ...base, status: "failed", summary: message, outputPreview: details ?? null, diagnostics: [problem] };
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

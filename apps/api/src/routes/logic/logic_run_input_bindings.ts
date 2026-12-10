import type {
  LogicFunctionDefinition,
  LogicFunctionInputBinding,
  LogicFunctionRunRequest
} from "#shared/logic";
import {
  isPlatformObjectFilterExpression,
  validatePlatformObjectFilterExpression,
  type PlatformObjectRecord,
  type PlatformObjectSetAccessRequest
} from "#shared/objects";
import type { PlatformObjectService } from "../../core/runtime/platform_runtime_services.js";
import { LogicServiceError } from "../../platform/logic/platform_logic.js";

const LOGIC_OBJECT_INPUT_BINDING_LIMIT = 10_000;
const LOGIC_OBJECT_INPUT_BINDING_PAGE_SIZE = 2_000;
const LOGIC_RUN_INPUT_BINDING_COUNT_LIMIT = 8;

export async function resolveLogicRunInputBindings(
  request: LogicFunctionRunRequest,
  definition: LogicFunctionDefinition,
  objects: PlatformObjectService | undefined,
  access: PlatformObjectSetAccessRequest,
  signal?: AbortSignal
): Promise<LogicFunctionRunRequest> {
  const rawBindings = request.inputBindings;
  if (rawBindings === undefined) return request;
  if (!isRecord(rawBindings) || Array.isArray(rawBindings)) {
    throw new LogicServiceError("logic run inputBindings must be an object", 400);
  }
  const entries = Object.entries(rawBindings);
  if (!entries.length || entries.length > LOGIC_RUN_INPUT_BINDING_COUNT_LIMIT) {
    throw new LogicServiceError(
      `logic run inputBindings must contain between 1 and ${LOGIC_RUN_INPUT_BINDING_COUNT_LIMIT} entries`,
      400
    );
  }
  if (!objects) {
    throw new LogicServiceError("logic Object query input binding is unavailable", 503);
  }
  if (!isRecord(request.input) || Array.isArray(request.input)) {
    throw new LogicServiceError("logic run input must be an object", 400);
  }

  const input = { ...request.input };
  for (const [inputId, rawBinding] of entries) {
    if (Object.prototype.hasOwnProperty.call(input, inputId)) {
      throw new LogicServiceError(
        `logic input ${inputId} cannot provide both a value and an input binding`,
        400
      );
    }
    const parameter = definition.inputs.find((candidate) => candidate.id === inputId);
    if (!parameter || !parameter.objectTypeId || !(
      parameter.type === "object_set"
      || (parameter.type === "array" && parameter.elementType === "object")
    )) {
      throw new LogicServiceError(
        `logic input binding ${inputId} must target a declared ObjectSet or object-array input`,
        400
      );
    }
    const binding = objectQueryBinding(rawBinding, inputId);
    if (binding.objectTypeId !== parameter.objectTypeId) {
      throw new LogicServiceError(
        `logic input binding ${inputId} Object Type does not match the Function contract`,
        409
      );
    }
    input[inputId] = await readCompleteObjectBinding(
      binding,
      objects,
      access,
      signal
    );
  }
  return { ...request, input };
}

function objectQueryBinding(
  value: unknown,
  inputId: string
): LogicFunctionInputBinding {
  if (!isRecord(value) || value.kind !== "object_query") {
    throw new LogicServiceError(
      `logic input binding ${inputId} must be an object_query binding`,
      400
    );
  }
  const objectTypeId = typeof value.objectTypeId === "string"
    ? value.objectTypeId.trim()
    : "";
  if (!objectTypeId) {
    throw new LogicServiceError(
      `logic input binding ${inputId} requires objectTypeId`,
      400
    );
  }
  const limit = value.limit;
  if (
    typeof limit !== "number"
    || !Number.isInteger(limit)
    || limit < 1
    || limit > LOGIC_OBJECT_INPUT_BINDING_LIMIT
  ) {
    throw new LogicServiceError(
      `logic input binding ${inputId} limit must be between 1 and ${LOGIC_OBJECT_INPUT_BINDING_LIMIT}`,
      400
    );
  }
  const filterExpression = value.filterExpression;
  const filterError = validatePlatformObjectFilterExpression(filterExpression);
  if (
    filterError
    || (
      filterExpression !== undefined
      && !isPlatformObjectFilterExpression(filterExpression)
    )
  ) {
    throw new LogicServiceError(
      `logic input binding ${inputId} filter is invalid: ${filterError}`,
      400
    );
  }
  return {
    kind: "object_query",
    objectTypeId,
    limit,
    ...(filterExpression
      ? { filterExpression }
      : {})
  };
}

async function readCompleteObjectBinding(
  binding: LogicFunctionInputBinding,
  objects: PlatformObjectService,
  access: PlatformObjectSetAccessRequest,
  signal?: AbortSignal
): Promise<PlatformObjectRecord[]> {
  const records: PlatformObjectRecord[] = [];
  const identities = new Set<string>();
  const cursors = new Set<string>();
  let cursor: string | undefined;
  do {
    throwIfAborted(signal);
    const remaining = binding.limit - records.length;
    const pageSize = Math.min(LOGIC_OBJECT_INPUT_BINDING_PAGE_SIZE, remaining);
    const response = await objects.query({
      objectTypeId: binding.objectTypeId,
      ...(binding.filterExpression
        ? { filterExpression: binding.filterExpression }
        : {}),
      limit: pageSize,
      ...(cursor ? { cursor } : {}),
      projectId: access.projectId,
      scope: "project"
    }, access, {
      maximumResponseRecords: pageSize
    });
    throwIfAborted(signal);
    for (const record of response.items) {
      if (record.objectTypeId !== binding.objectTypeId) {
        throw new LogicServiceError(
          "logic Object query input binding returned an unexpected Object Type",
          502
        );
      }
      const identity = `${record.objectTypeId}\u0000${record.objectId}`;
      if (identities.has(identity)) {
        throw new LogicServiceError(
          "logic Object query input binding returned duplicate objects",
          502
        );
      }
      identities.add(identity);
      records.push(record);
    }
    const nextCursor = response.page.nextCursor ?? response.cursor;
    const hasMore = Boolean(response.page.nextCursor !== null || nextCursor);
    if (records.length >= binding.limit) {
      if (hasMore) {
        throw new LogicServiceError(
          `logic Object query input exceeds its complete-result limit of ${binding.limit}`,
          422
        );
      }
      cursor = undefined;
      continue;
    }
    if (response.page.nextCursor !== null && !nextCursor) {
      throw new LogicServiceError(
        "logic Object query input binding returned incomplete pagination",
        502
      );
    }
    if (!nextCursor) {
      cursor = undefined;
      continue;
    }
    if (!response.items.length || cursors.has(nextCursor)) {
      throw new LogicServiceError(
        "logic Object query input binding cursor did not advance",
        502
      );
    }
    cursors.add(nextCursor);
    cursor = nextCursor;
  } while (cursor);
  return records;
}

function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted) {
    throw signal.reason instanceof Error
      ? signal.reason
      : new Error("logic Object query input binding aborted");
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

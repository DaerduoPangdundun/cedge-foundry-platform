import type {
  LogicFunctionDefinition,
  LogicFunctionRunRequest,
  LogicParameterDefinition
} from "#shared/logic";
import type { PlatformObjectRecord } from "#shared/objects";
import type { PlatformObjectService } from "../../../core/runtime/platform_runtime_services.js";
import { LogicServiceError } from "./platform_logic_errors.js";
import {
  logicObjectReadAccess,
  type LogicObjectAccessRuntime
} from "../access/platform_logic_object_access.js";

/**
 * Replaces client-supplied Ontology object snapshots with current governed
 * records. Only object identity crosses the public Logic boundary; properties,
 * links, security projections and source metadata are always server-owned.
 */
export async function logicRequestWithResolvedOntologyInputs(
  definition: LogicFunctionDefinition,
  request: LogicFunctionRunRequest,
  objects: PlatformObjectService | undefined,
  runtime: LogicObjectAccessRuntime
): Promise<LogicFunctionRunRequest> {
  const objectInputs = definition.inputs.filter(isOntologyObjectParameter);
  if (!objectInputs.some((parameter) => request.input[parameter.id] != null)) return request;
  if (!objects) {
    throw new LogicServiceError("Logic Ontology object input service is not attached.", 503);
  }
  const access = logicObjectReadAccess(definition, request, runtime);
  const resolvedInput = { ...request.input };
  for (const parameter of objectInputs) {
    const value = request.input[parameter.id];
    if (value == null || value === "") continue;
    resolvedInput[parameter.id] = parameter.type === "object_set"
      ? await Promise.all(requireObjectReferenceArray(parameter, value).map((reference) =>
          resolveObjectReference(parameter, reference, objects, access)
        ))
      : await resolveObjectReference(parameter, requireObjectReference(parameter, value), objects, access);
  }
  return { ...request, input: resolvedInput };
}

function isOntologyObjectParameter(parameter: LogicParameterDefinition): boolean {
  return (parameter.type === "object" || parameter.type === "object_set")
    && Boolean(parameter.objectTypeId?.trim());
}

function requireObjectReferenceArray(
  parameter: LogicParameterDefinition,
  value: unknown
): Record<string, unknown>[] {
  if (!Array.isArray(value)) throw invalidReference(parameter);
  return value.map((item) => requireObjectReference(parameter, item));
}

function requireObjectReference(
  parameter: LogicParameterDefinition,
  value: unknown
): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw invalidReference(parameter);
  const reference = value as Record<string, unknown>;
  const expectedType = parameter.objectTypeId?.trim();
  const objectTypeId = typeof reference.objectTypeId === "string" ? reference.objectTypeId.trim() : "";
  const objectId = typeof reference.objectId === "string" ? reference.objectId.trim() : "";
  if (!expectedType || objectTypeId !== expectedType || !objectId) throw invalidReference(parameter);
  return { objectTypeId, objectId };
}

async function resolveObjectReference(
  parameter: LogicParameterDefinition,
  reference: Record<string, unknown>,
  objects: PlatformObjectService,
  access: Parameters<PlatformObjectService["get"]>[2]
): Promise<Record<string, unknown>> {
  const objectTypeId = reference.objectTypeId as string;
  const objectId = reference.objectId as string;
  const record = await objects.get(objectTypeId, objectId, access, { scope: "project" });
  if (!record) {
    throw new LogicServiceError(
      `Ontology object input ${parameter.id} is unavailable in the authorized project scope.`,
      404
    );
  }
  return {
    ...record.properties,
    ...record
  };
}

function invalidReference(parameter: LogicParameterDefinition): LogicServiceError {
  return new LogicServiceError(
    `Ontology object input ${parameter.id} must identify a matching objectTypeId and objectId.`,
    400
  );
}

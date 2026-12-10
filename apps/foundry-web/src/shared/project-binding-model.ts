import type { FoundryConfigObjectTypeDeleteBinding } from "#shared/foundry-config";
import type { ProjectResourceBinding } from "./types";

export function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

export function stringValue(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

export function projectBindingFromUnknown(value: unknown): ProjectResourceBinding | undefined {
  if (!isPlainRecord(value)) return undefined;
  const nested = isPlainRecord(value.projectBinding) ? value.projectBinding : {};
  const executor = isPlainRecord(value.executor) ? value.executor : {};
  const executorFunction = isPlainRecord(executor.function) ? executor.function : {};
  const returnTo = isPlainRecord(value.returnTo) ? value.returnTo : {};
  const projectId =
    stringValue(value.projectId) ??
    stringValue(nested.projectId) ??
    stringValue(executorFunction.projectId) ??
    stringValue(returnTo.projectId);
  if (!projectId) return undefined;
  const resourceId =
    stringValue(value.resourceId) ??
    stringValue(nested.resourceId) ??
    stringValue(executorFunction.resourceId);
  const resourceType =
    stringValue(value.resourceType) ??
    stringValue(nested.resourceType) ??
    stringValue(executorFunction.resourceType);
  const resourceName =
    stringValue(value.resourceName) ??
    stringValue(nested.resourceName) ??
    stringValue(executorFunction.resourceName);
  const source = stringValue(value.source) ?? stringValue(nested.source);
  return {
    projectId,
    ...(resourceId ? { resourceId } : {}),
    ...(resourceType ? { resourceType } : {}),
    ...(resourceName ? { resourceName } : {}),
    ...(source ? { source } : {})
  };
}

export function objectTypeDeleteBinding(
  objectTypeId: string,
  source: unknown,
  projectId: string | null
): FoundryConfigObjectTypeDeleteBinding | undefined {
  const binding = projectBindingFromUnknown(source);
  if (!binding || binding.projectId !== projectId) return undefined;
  return {
    objectTypeId,
    ...(binding.resourceId ? { resourceId: binding.resourceId, resourceType: binding.resourceType } : {})
  };
}

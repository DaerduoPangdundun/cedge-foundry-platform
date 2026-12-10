import type { LogicFunctionDefinition, LogicFunctionId, LogicFunctionRunRecord } from "#shared/logic";
import type { PlatformOperationContext } from "../../operations/platform_operation_registry.js";
import { PlatformOperationError } from "../../operations/platform_operation_registry.js";
import { platformOperationAuthorityDigest, resolvePlatformOperationProjectAuthority } from "../../operations/platform_operation_project_authority.js";
import {readPublishedLogicRunMetadata,logicNativeOutputUnavailableReason,LogicResultAuthorityError} from "../access/platform_logic_result_authority.js";
import type { LogicOperationServices } from "./logic_operation_contract.js";

export const LOGIC_RESOURCE_TYPES = ["runtime-logic", "code-repository"];
export const logicUnavailable = () => new PlatformOperationError("logic_publication_unavailable", "The published Function or its current authority is unavailable.", 404);
export async function logicProjectAuthority(services: LogicOperationServices, context: PlatformOperationContext, write = false) {
  return resolvePlatformOperationProjectAuthority(services, context, { mode: write ? "write" : "read", requireResource: true, requireActiveResource: true, resourceTypes: LOGIC_RESOURCE_TYPES });
}
export const logicPreviewUnavailableReason = logicNativeOutputUnavailableReason;
export async function resolveLogicPublication(services: LogicOperationServices, context: PlatformOperationContext, input: Readonly<Record<string, unknown>>, write = false) {
  const authority = await logicProjectAuthority(services, context, write), logic = services.logic();
  if (!logic?.listFunctionVersions || typeof input.functionId !== "string") throw logicUnavailable();
  const filters = { ...authority.projectAccess, projectId: authority.project!.projectId, resourceId: authority.resource!.resourceId, resourceType: authority.resource!.resourceType };
  const records = await logic.listFunctionVersions(input.functionId as LogicFunctionId, filters);
  const versions = records.filter(record => record.functionId === input.functionId && record.definition.id === input.functionId
    && record.version === record.definition.version && record.definition.projectBinding?.projectId === filters.projectId
    && record.definition.projectBinding?.resourceId === filters.resourceId && (record.definition.projectBinding.resourceType ?? "runtime-logic") === filters.resourceType);
  const counts = new Map<string, number>(); for (const record of versions) counts.set(record.version, (counts.get(record.version) ?? 0) + 1);
  if ([...counts.values()].some(count => count !== 1)) throw logicUnavailable();
  const definition = input.version === undefined ? undefined : versions.find(record => record.version === input.version)?.definition;
  if (input.version !== undefined && (!definition || platformOperationAuthorityDigest(definition) !== input.definitionSha256)) throw logicUnavailable();
  return { authority, logic, filters, versions, definition,
    fingerprint: platformOperationAuthorityDigest({ authority: authority.fingerprint, resource: authority.resource!.resourceId, definition: definition ? platformOperationAuthorityDigest(definition) : versions.map(record => [record.version, platformOperationAuthorityDigest(record.definition)]) }) };
}
export function publicLogicPublication(definition: LogicFunctionDefinition) {
  const reason = logicPreviewUnavailableReason(definition);
  return { functionId: definition.id, version: definition.version, definitionSha256: platformOperationAuthorityDigest(definition), supportsPreview: !reason,
    ...(reason ? { previewUnavailableReason: reason } : {}) };
}
export function publicLogicRun(run: LogicFunctionRunRecord) {
  return { runId: run.runId, functionId: run.functionId, functionVersion: run.functionVersion!, status: run.status, mode: run.mode,
    startedAt: run.startedAt, ...(run.completedAt ? { completedAt: run.completedAt } : {}) };
}
export async function readLogicNativeRunMetadata(prepared: Awaited<ReturnType<typeof resolveLogicPublication>>, runId: string) {
  try {return await readPublishedLogicRunMetadata({definition:prepared.definition,logic:prepared.logic,filters:prepared.filters,actor:prepared.authority.actor,access:prepared.authority.access},runId);}
  catch(error){if(error instanceof LogicResultAuthorityError)throw logicUnavailable();throw error;}
}
export async function authorizeLogicNativeRun(services: LogicOperationServices, prepared: Awaited<ReturnType<typeof resolveLogicPublication>>, runId: string) {
  if(!prepared.definition||!prepared.logic.authorizeRunOutput)throw logicUnavailable();
  try {return await prepared.logic.authorizeRunOutput(runId,prepared.definition,prepared.authority.access);}
  catch(error){if(error instanceof LogicResultAuthorityError)throw logicUnavailable();throw error;}
}

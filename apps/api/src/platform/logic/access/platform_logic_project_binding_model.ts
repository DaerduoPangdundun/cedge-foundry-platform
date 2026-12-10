import type {
  LogicDraftRecord,
  LogicDraftUpsertRequest,
  LogicFunctionDefinition,
  LogicProjectBinding
} from "#shared/logic";
import {
  projectContextMatches,
  type PlatformProjectContextFilters
} from "../../projects/access/project_context_filtering.js";

export class LogicProjectBindingModelError extends Error {
  constructor(message: string, readonly status = 400) {
    super(message);
  }
}

export function normalizeLogicProjectBinding(
  request: Pick<LogicDraftUpsertRequest, "projectId" | "resourceId" | "definition">,
  existing?: LogicDraftRecord | null
): LogicProjectBinding | undefined {
  const definitionBinding = request.definition.projectBinding;
  const projectId = textValue(request.projectId) ?? textValue(definitionBinding?.projectId) ?? textValue(existing?.projectId);
  const resourceId = textValue(request.resourceId) ?? textValue(definitionBinding?.resourceId) ?? textValue(existing?.resourceId);
  if (!projectId && !resourceId) return undefined;
  if (!projectId || !resourceId) {
    throw new LogicProjectBindingModelError("logic project binding requires projectId and resourceId", 400);
  }
  return {
    projectId,
    resourceId,
    resourceType: textValue(definitionBinding?.resourceType) ?? "runtime-logic"
  };
}

export function logicProjectBindingFromDraft(draft: Pick<LogicDraftRecord, "projectId" | "resourceId" | "definition">): LogicProjectBinding | undefined {
  return normalizeLogicProjectBinding({
    projectId: draft.projectId,
    resourceId: draft.resourceId,
    definition: draft.definition
  });
}

export function withLogicProjectBinding(
  definition: LogicFunctionDefinition,
  projectBinding: LogicProjectBinding | undefined
): LogicFunctionDefinition {
  if (!projectBinding) return definition;
  return {
    ...definition,
    projectBinding
  };
}

export function archiveLogicDraftRecord(
  draft: LogicDraftRecord,
  actor: string,
  archivedAt = new Date().toISOString()
): LogicDraftRecord {
  return {
    ...draft,
    status: "draft",
    updatedAt: archivedAt,
    archivedAt,
    archivedBy: actor
  };
}

export function logicRecordVisibleInScope(
  record: { projectId?: string; resourceId?: string } | null,
  filters: PlatformProjectContextFilters = {}
): boolean {
  if (!record) return false;
  return projectContextMatches({
    projectId: record.projectId,
    resourceId: record.resourceId,
    resourceType: "runtime-logic"
  }, filters);
}

export function logicFunctionVisibleInScope(
  definition: LogicFunctionDefinition,
  filters: PlatformProjectContextFilters = {}
): boolean {
  const resourceScope = logicFunctionResourceScope(definition);
  if (!resourceScope) return false;
  if (resourceScope === "system" || resourceScope === "tenant") return true;
  if (!definition.projectBinding?.projectId || !definition.projectBinding.resourceId) return false;
  return logicRecordVisibleInScope(definition.projectBinding, filters);
}

export function logicFunctionResourceScope(
  definition: LogicFunctionDefinition
): LogicFunctionDefinition["resourceScope"] {
  if (definition.resourceScope) return definition.resourceScope;
  return definition.projectBinding?.projectId || definition.projectBinding?.resourceId
    ? "project"
    : undefined;
}

export function scopedLogicRecord<T extends { projectId?: string; resourceId?: string }>(
  record: T | null,
  filters?: PlatformProjectContextFilters
): T | null {
  if (!record) return null;
  return logicRecordVisibleInScope(record, filters) ? record : null;
}

function textValue(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

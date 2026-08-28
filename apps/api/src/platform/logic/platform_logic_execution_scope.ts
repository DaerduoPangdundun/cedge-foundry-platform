import type {
  LogicEvalRunRecord,
  LogicFunctionDefinition,
  LogicFunctionExecutionScope,
  LogicFunctionRunRecord
} from "#shared/logic";

export interface LogicHistoryIdentityFilters {
  actorId?: string;
}

export function logicFunctionExecutionScope(
  definition: Pick<LogicFunctionDefinition, "execution">
): LogicFunctionExecutionScope {
  return definition.execution.scope === "project_scoped" ? "project_scoped" : "user_scoped";
}

/**
 * Internal callers may omit actorId. User-facing history routes always supply it.
 * Missing scope on legacy records fails closed to user-scoped visibility.
 */
export function logicHistoryRecordVisibleToActor(
  record: Pick<LogicFunctionRunRecord | LogicEvalRunRecord, "actor" | "executionScope" | "executionPrincipal">,
  filters: LogicHistoryIdentityFilters = {}
): boolean {
  if (!filters.actorId) return true;
  if (
    record.executionScope === "project_scoped"
    && record.executionPrincipal?.kind === "project"
    && Boolean(record.executionPrincipal.projectId)
  ) return true;
  return Boolean(record.actor && record.actor === filters.actorId);
}

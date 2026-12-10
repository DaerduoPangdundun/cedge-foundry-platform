import type {
  LogicFunctionInputBinding,
  LogicFunctionRunCaller,
  LogicFunctionRunRecord,
  LogicFunctionRunRequest
} from "#shared/logic";

export function logicExecutionRequest(
  request: LogicFunctionRunRequest
): LogicFunctionRunRequest {
  if (!request.inputBindings) return request;
  const { inputBindings: _inputBindings, ...executionRequest } = request;
  return executionRequest;
}

export function logicRunWithInputBindingAudit(
  run: LogicFunctionRunRecord,
  inputBindings: Readonly<Record<string, LogicFunctionInputBinding>> | undefined
): LogicFunctionRunRecord {
  if (!inputBindings || !Object.keys(inputBindings).length) return run;
  const input = { ...run.input };
  for (const [inputId, binding] of Object.entries(inputBindings)) {
    const resolved = input[inputId];
    input[inputId] = {
      kind: "governed_object_query_input",
      objectTypeId: binding.objectTypeId,
      limit: binding.limit,
      resolvedCount: Array.isArray(resolved) ? resolved.length : 0,
      filterKind: binding.filterExpression?.kind ?? "all"
    };
  }
  return { ...run, input };
}

/** Attach only a caller resolved by a trusted server-side execution wrapper. */
export function logicRunWithCaller(
  run: LogicFunctionRunRecord,
  caller: LogicFunctionRunCaller | undefined
): LogicFunctionRunRecord {
  if (!caller) return run;
  const resourceId = caller.resourceId.trim();
  const resourceType = caller.resourceType.trim();
  if (!resourceId || !resourceType) return run;
  return {
    ...run,
    caller: {
      resourceId,
      resourceType,
      ...(caller.projectId?.trim() ? { projectId: caller.projectId.trim() } : {})
    }
  };
}

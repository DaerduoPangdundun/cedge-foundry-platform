import type { McpToolSurfaceRecord } from "#shared/mcp";
import type { PlatformMcpProtocolContext } from "./platform_mcp_protocol.js";

/** Discovery is broader than external execution. The UI and adapter share this policy. */
export function platformMcpToolHasExecutionAdapter(tool: McpToolSurfaceRecord): boolean {
  const operation = tool.kind === "platform_operation";
  const lifecycle = operation && (tool.source.operationExecution === "job" && ["submit", "retry"].includes(tool.source.operationJobAction ?? "")
    || tool.source.operationExecution === "sync" && tool.source.operationJobAction === "cancel");
  const governed = operation && tool.source.operationExecution === "sync" && ["propose", "preview", "confirm", "execute"].includes(tool.source.operationGovernanceAction ?? "");
  const nativeCommand = operation && tool.source.operationExecution === "sync" && Boolean(tool.source.operationNativeCommandAction);
  const compute = operation && tool.source.operationExecution === "sync" && tool.source.operationBoundedCompute === true;
  return (tool.governance.permission === "read" || lifecycle || governed || nativeCommand || compute)
    && (!tool.governance.destructive || governed || nativeCommand);
}

export function platformMcpToolIsCallable(tool: McpToolSurfaceRecord, context: PlatformMcpProtocolContext): boolean {
  if (!platformMcpToolHasExecutionAdapter(tool)) return false;
  switch (tool.kind) {
    case "logic_function": case "agent_function": return Boolean(context.logic && tool.source.functionId);
    case "ontology_object_query": return Boolean(context.objects && tool.source.objectTypeId);
    case "platform_operation": return Boolean(context.runOperationTool);
    case "runtime_tool": return Boolean(context.surfaceOptions?.includeRuntimeTools && context.runRuntimeTool);
    default: return false;
  }
}

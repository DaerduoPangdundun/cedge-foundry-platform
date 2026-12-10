import type { WorkflowNativeOperationCatalogItem, WorkflowNode, WorkflowValueRef } from "#shared/workflow-orchestration";
import { workflowObject } from "./WorkflowEditorModel";

export type WorkflowOperationNode = Extract<WorkflowNode, { kind: "operation" }>;
export type WorkflowPdfMode = "page" | "region" | "index";
const literal = (value: string | number): WorkflowValueRef => ({ source: "literal", value });

/** Changing sources is explicit; loading a fresh directory never reseals a saved step. */
export function workflowOperationFilePatch(item: WorkflowNativeOperationCatalogItem, fileId: string, current: Record<string, unknown>) {
  const file = item.files.find(file => file.fileId === fileId);
  if (!file) return null;
  const input = workflowObject(current.inputs), action = workflowObject(input.action).value;
  const mode: WorkflowPdfMode = action === "index" || action === "region" ? action : "page";
  const configured = workflowOperationModePatch(mode, input), output = workflowObject(current.output);
  return { operation: structuredClone(item.operation), target: structuredClone(item.target), requestPins: structuredClone(item.requestPins),
    ...configured, output: output.kind === configured.output.kind ? structuredClone(output) : configured.output,
    inputs: { ...configured.inputs, fileId: literal(file.fileId), sourceSha256: literal(file.sourceSha256) } };
}

export function workflowOperationModePatch(mode: WorkflowPdfMode, input: Record<string, unknown>) {
  const { region: _region, rotation, ...kept } = input;
  return { inputs: { ...kept, ...(mode !== "index" && rotation !== undefined ? { rotation } : {}), action: literal(mode), pageNumber: input.pageNumber ?? literal(1),
    ...(mode === "region" ? { region: input.region ?? { source: "input", path: ["region"] } } : {}) },
    output: mode === "index" ? { kind: "native_index" as const, startOrdinal: 0, limit: 100 } : { kind: "png_window" as const, offset: 0, limit: 131072 } };
}

export function workflowOperationBindingMatches(item: WorkflowNativeOperationCatalogItem, node: Record<string, unknown>) {
  const canonical = (value: unknown): string => JSON.stringify(value, (_key, child: unknown) => child && typeof child === "object" && !Array.isArray(child)
    ? Object.fromEntries(Object.entries(child).sort(([left], [right]) => left.localeCompare(right))) : child);
  return canonical(item.operation) === canonical(node.operation) && canonical(item.target) === canonical(node.target) && canonical(item.requestPins) === canonical(node.requestPins);
}

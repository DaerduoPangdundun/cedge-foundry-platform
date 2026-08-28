import type { LogicBlockDefinition, LogicBlockRunRecord, LogicFunctionDefinition, LogicFunctionRunRecord, LogicRunProblem } from "../../../../shared/types";

export interface LogicTraceLayoutRow {
  detail?: string;
  id: string;
  kind: LogicFunctionRunRecord["trace"][number]["kind"];
  label: string;
  lane?: string;
  left: number;
  top: number;
  width: number;
}

export interface LogicBlockRunTreeNode {
  block?: LogicBlockDefinition;
  children: LogicBlockRunTreeNode[];
  runBlock: LogicBlockRunRecord;
}

export function blockDefinitionsById(definition: LogicFunctionDefinition): Map<string, LogicBlockDefinition> {
  return new Map(definition.blocks.map((block) => [block.id, block]));
}

export function draftRunBlockTree(
  definition: LogicFunctionDefinition,
  run: LogicFunctionRunRecord | null
): LogicBlockRunTreeNode[] {
  if (!run) return [];
  const definitions = blockDefinitionsById(definition);
  const nodesByBlockId = new Map<string, LogicBlockRunTreeNode>();
  for (const runBlock of run.blocks) {
    nodesByBlockId.set(runBlock.blockId, {
      block: definitions.get(runBlock.blockId),
      children: [],
      runBlock
    });
  }

  const roots: LogicBlockRunTreeNode[] = [];
  for (const runBlock of run.blocks) {
    const node = nodesByBlockId.get(runBlock.blockId);
    if (!node) continue;
    const parentBlockId = node.block?.parentBlockId;
    const parentNode = parentBlockId && parentBlockId !== runBlock.blockId
      ? nodesByBlockId.get(parentBlockId)
      : undefined;
    if (parentNode) {
      parentNode.children.push(node);
    } else {
      roots.push(node);
    }
  }
  return roots;
}

export function displayedRunProblems(
  problems: LogicRunProblem[],
  run: LogicFunctionRunRecord | null
): LogicRunProblem[] {
  return run ? [...problems, ...run.problems] : problems;
}

export function traceTimingWindow(run: LogicFunctionRunRecord | null): { traceStart: number; totalDuration: number } {
  const traceStart = run ? Date.parse(run.startedAt) : 0;
  const totalDuration = run ? Math.max(600, Date.parse(run.completedAt ?? run.startedAt) - traceStart) : 6000;
  return { traceStart, totalDuration };
}

export function traceLayoutRows(
  run: LogicFunctionRunRecord | null,
  labelForBlock: (blockId: string, fallback: string) => string
): LogicTraceLayoutRow[] {
  if (!run) return [];
  const { traceStart, totalDuration } = traceTimingWindow(run);
  return run.trace
    .filter((event) => event.kind !== "run")
    .map((event, index) => {
      const eventStart = Math.max(0, Date.parse(event.startedAt) - traceStart);
      const eventDuration = Math.max(120, event.durationMs ?? 0);
      const left = Math.min(92, Math.max(0, (eventStart / totalDuration) * 100));
      const width = Math.max(6, Math.min(96 - left, (eventDuration / totalDuration) * 100));
      return {
        detail: event.detail,
        id: event.id,
        kind: event.kind,
        label: event.blockId ? labelForBlock(event.blockId, event.label) : event.label,
        lane: event.lane,
        left,
        top: 12 + index * 38,
        width
      };
    });
}

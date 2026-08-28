import type {
  LogicFunctionDefinition,
  LogicFunctionRunRecord,
  LogicFunctionTelemetrySpanRecord
} from "../../../shared/types";

export interface FunctionPerformanceOperation {
  id: string;
  label: string;
  lane: string;
  durationMs: number;
  offsetPercent: number;
  widthPercent: number;
  status: "ok" | "error";
}

export interface FunctionPerformanceGuidance {
  id: string;
  severity: "success" | "info" | "warning";
  title: string;
  detail: string;
}

export interface FunctionPerformanceSnapshot {
  run?: LogicFunctionRunRecord;
  operations: FunctionPerformanceOperation[];
  fixedOverheadComputeSeconds: number;
  measuredExecutionSeconds: number;
  externalCalls: number;
  guidance: FunctionPerformanceGuidance[];
}

export function functionPerformanceSnapshot(
  definition: LogicFunctionDefinition,
  runs: readonly LogicFunctionRunRecord[]
): FunctionPerformanceSnapshot {
  const matching = runs
    .filter((run) => run.functionId === definition.id)
    .sort((left, right) => right.startedAt.localeCompare(left.startedAt));
  const run = matching[0];
  return {
    ...(run ? { run } : {}),
    operations: run ? performanceOperations(run) : [],
    fixedOverheadComputeSeconds: matching.length * 4,
    measuredExecutionSeconds: roundSeconds(matching.reduce((total, item) =>
      total + runDurationMs(item), 0
    )),
    externalCalls: matching.reduce((total, item) =>
      total + item.audit.toolCalls + item.audit.llmBlocks, 0
    ),
    guidance: performanceGuidance(definition, run)
  };
}

function performanceOperations(run: LogicFunctionRunRecord): FunctionPerformanceOperation[] {
  const spans = run.telemetry?.spans ?? [];
  const root = preferredRootSpan(run, spans);
  const start = Date.parse(root.startedAt);
  const duration = Math.max(1, root.durationMs ?? runDurationMs(run));
  const visible = spans.length
    ? spans.filter((span) =>
        span.spanId === root.spanId
        || (span.parentSpanId && span.name !== "foundry.function.worker.execute")
      )
    : run.trace.map((event): LogicFunctionTelemetrySpanRecord => ({
        spanId: event.id,
        name: event.kind === "run" ? "foundry.function.execute" : `foundry.function.${event.kind}.${event.label}`,
        startedAt: event.startedAt,
        completedAt: event.completedAt,
        durationMs: event.durationMs,
        status: event.status === "failed" ? "error" : "ok",
        attributes: { lane: event.lane ?? event.kind }
      }));
  return visible.map((span, index) => {
    const spanStart = Date.parse(span.startedAt);
    const spanDuration = Math.max(0, span.durationMs ?? (
      span.completedAt ? Date.parse(span.completedAt) - spanStart : 0
    ));
    return {
      id: span.spanId,
      label: performanceOperationLabel(span.name),
      lane: String(span.attributes["foundry.function.block_kind"] ?? span.attributes.lane ?? (index ? "operation" : "function")),
      durationMs: spanDuration,
      offsetPercent: boundedPercent(((spanStart - start) / duration) * 100),
      widthPercent: Math.max(0.8, boundedPercent((spanDuration / duration) * 100)),
      status: span.status
    };
  });
}

function preferredRootSpan(
  run: LogicFunctionRunRecord,
  spans: readonly LogicFunctionTelemetrySpanRecord[]
): LogicFunctionTelemetrySpanRecord {
  return spans.find((span) => span.name === "foundry.function.execute")
    ?? spans.find((span) => !span.parentSpanId)
    ?? {
      spanId: `${run.runId}:root`,
      name: "foundry.function.execute",
      startedAt: run.startedAt,
      completedAt: run.completedAt,
      durationMs: runDurationMs(run),
      status: run.status === "failed" ? "error" : "ok",
      attributes: {}
    };
}

function performanceGuidance(
  definition: LogicFunctionDefinition,
  run: LogicFunctionRunRecord | undefined
): FunctionPerformanceGuidance[] {
  const guidance: FunctionPerformanceGuidance[] = [];
  const objectSets = definition.inputs.filter((input) => input.type === "object_set");
  const objects = definition.inputs.filter((input) => input.type === "object");
  const objectArrays = definition.inputs.filter((input) =>
    ["array", "list", "set"].includes(input.type) && input.elementType === "object"
  );
  if (objectSets.length) {
    guidance.push({
      id: "object-set-input",
      severity: "success",
      title: "Object set inputs defer loading",
      detail: `${objectSets.length} input(s) can use backend filtering and aggregation without loading every object.`
    });
  }
  if (objectArrays.length) {
    guidance.push({
      id: "object-array-input",
      severity: "info",
      title: "Object arrays load eagerly",
      detail: "Use an object set when the Function only needs filtering, traversal, or aggregation."
    });
  }
  if (objects.length) {
    guidance.push({
      id: "single-object-input",
      severity: "warning",
      title: "Single object inputs have per-invocation load cost",
      detail: "Prefer an object set or a bulk object array unless business logic requires one object."
    });
  }
  const externalSpans = run?.telemetry?.spans.filter((span) =>
    /object|ontology|source|model|http|tool/i.test(span.name)
  ) ?? [];
  if (externalSpans.length > 1 && sequentialOperations(externalSpans)) {
    guidance.push({
      id: "sequential-external-calls",
      severity: "warning",
      title: "External operations appear sequential",
      detail: "Use bulk backend operations first; when calls are independent, dispatch them together and await Promise.all."
    });
  }
  if (!guidance.length) {
    guidance.push({
      id: "backend-first",
      severity: "info",
      title: "Keep computation in backend operations",
      detail: "Prefer object-set aggregations, bulk link traversal, pagination, and bounded parallelism over per-object loads."
    });
  }
  return guidance;
}

function sequentialOperations(spans: readonly LogicFunctionTelemetrySpanRecord[]): boolean {
  const ordered = [...spans].sort((left, right) => left.startedAt.localeCompare(right.startedAt));
  return ordered.slice(1).every((span, index) => {
    const previous = ordered[index];
    return Boolean(previous.completedAt && Date.parse(span.startedAt) >= Date.parse(previous.completedAt));
  });
}

function performanceOperationLabel(name: string): string {
  if (name === "foundry.function.execute") return "Execute function";
  if (/query_objects|ontology.*query|object.*load/i.test(name)) return "Load objects from arguments";
  if (/link/i.test(name)) return "Load objects from links";
  if (/model|llm/i.test(name)) return "Model call";
  if (/source|http|webhook/i.test(name)) return "External call";
  return name.replace(/^foundry\.function\./, "").replaceAll(".", " ").replaceAll("_", " ");
}

function runDurationMs(run: LogicFunctionRunRecord): number {
  if (!run.completedAt) return 0;
  return Math.max(0, Date.parse(run.completedAt) - Date.parse(run.startedAt));
}

function boundedPercent(value: number): number {
  return Math.max(0, Math.min(100, Number.isFinite(value) ? value : 0));
}

function roundSeconds(milliseconds: number): number {
  return Math.round(milliseconds) / 1000;
}

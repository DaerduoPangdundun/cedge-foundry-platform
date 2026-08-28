import type { LogicBlockDefinition, LogicFunctionDefinition, LogicFunctionRunRecord } from "../../../../shared/types";
import { primaryRunOutput, runInputDraftsFromDefinition } from "../logic-run-utils";

export interface LogicPreviewSummaryRow {
  label: string;
  value: string;
}

export interface LogicRunProposalSummary {
  actionTypeId?: string;
  inputRows: LogicPreviewSummaryRow[];
  key: string;
  objectLabel?: string;
  rationale?: string;
  reviewPolicy?: string;
  skipped: boolean;
}

export interface LogicRunResultSummary {
  blockSummaries: { id: string; label: string; status: LogicFunctionRunRecord["blocks"][number]["status"]; summary: string }[];
  featuredOutputKind: "function" | "llm" | null;
  featuredOutputRows: LogicPreviewSummaryRow[];
  proposalSummaries: LogicRunProposalSummary[];
  primaryOutput: unknown;
  rawOutputRows: LogicPreviewSummaryRow[];
  status: LogicFunctionRunRecord["status"];
  title: string;
}

export function displayProposalSummaries(
  run: LogicFunctionRunRecord,
  proposals: LogicRunProposalSummary[],
  options: {
    compact?: boolean;
    definition?: LogicFunctionDefinition;
    dedupeObjectLabels?: boolean;
  } = {}
): LogicRunProposalSummary[] {
  let visible = options.compact ? proposals.filter((proposal) => !proposal.skipped) : proposals.slice();
  const definition = options.definition;
  if (definition) {
    visible = visible.filter((proposal) => proposalMatchesActivePath(proposal, run, definition));
  }
  if (options.dedupeObjectLabels) {
    const seen = new Set<string>();
    visible = visible.filter((proposal) => {
      const key = proposal.objectLabel || proposal.key;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  }
  return visible;
}

export function configuredRunInputDraftsFromDefinition(
  definition: LogicFunctionDefinition,
  initialInputDrafts?: Record<string, string> | null
): Record<string, string> {
  const drafts = runInputDraftsFromDefinition(definition);
  if (!initialInputDrafts) return drafts;
  for (const input of definition.inputs) {
    const value = initialInputDrafts[input.id];
    if (typeof value === "string") drafts[input.id] = value;
  }
  return drafts;
}

export function summarizeRunResult(
  run: LogicFunctionRunRecord,
  title?: string | null,
  definition?: LogicFunctionDefinition
): LogicRunResultSummary {
  const proposalSummaries = proposalSummariesFromOutputs(run.outputs);
  const featuredOutput = featuredOutputFromRun(run, definition);
  return {
    blockSummaries: run.blocks.map((block) => ({
      id: block.blockId,
      label: block.label ?? block.blockId,
      status: block.status,
      summary: block.summary
    })),
    featuredOutputKind: featuredOutput?.kind ?? null,
    featuredOutputRows: featuredOutput ? summaryRowsForValue(featuredOutput.value, { maxRows: 6 }) : [],
    proposalSummaries,
    primaryOutput: primaryRunOutput(run, definition),
    rawOutputRows: summaryRowsForValue(run.outputs, {
      excludedKeys: new Set([
        ...proposalSummaries.map((proposal) => proposal.key),
        ...(featuredOutput ? [featuredOutput.key] : []),
        "conditionResult"
      ]),
      maxRows: 6
    }),
    status: run.status,
    title: title || run.functionId
  };
}

export function summaryRowsForValue(
  value: unknown,
  options: { excludedKeys?: Set<string>; maxRows?: number } = {}
): LogicPreviewSummaryRow[] {
  const maxRows = options.maxRows ?? 5;
  if (!isRecord(value)) {
    return [{ label: "value", value: previewValue(value) }];
  }
  return Object.entries(value)
    .filter(([key]) => !options.excludedKeys?.has(key))
    .slice(0, maxRows)
    .map(([key, item]) => ({ label: key, value: previewValue(item) }));
}

export function previewValue(value: unknown): string {
  if (value === null) return "null";
  if (value === undefined) return "";
  if (typeof value === "string") return compactText(value);
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  if (Array.isArray(value)) {
    if (!value.length) return "[]";
    const previewItems = value.slice(0, 3).map((item) => previewValue(item));
    return `[${previewItems.join(", ")}${value.length > previewItems.length ? ", ..." : ""}]`;
  }
  if (isRecord(value)) {
    const entries = Object.entries(value);
    if (!entries.length) return "{}";
    return entries
      .slice(0, 3)
      .map(([key, item]) => `${key}: ${previewValue(item)}`)
      .join(", ");
  }
  return String(value);
}

function featuredOutputFromRun(
  run: LogicFunctionRunRecord,
  definition?: LogicFunctionDefinition
): { key: string; kind: "function" | "llm"; value: unknown } | null {
  const llmBlockOutputKey = [...run.blocks].reverse().find((block) =>
    block.kind === "use_llm" && block.outputKey && block.outputKey in run.outputs
  )?.outputKey;
  if (llmBlockOutputKey) {
    return { key: llmBlockOutputKey, kind: "llm", value: run.outputs[llmBlockOutputKey] };
  }

  const declaredOutputKey = definition?.outputs.find((output) =>
    output.id in run.outputs && run.outputs[output.id] !== undefined && !isActionProposalValue(run.outputs[output.id])
  )?.id;
  if (declaredOutputKey) {
    return { key: declaredOutputKey, kind: "function", value: run.outputs[declaredOutputKey] };
  }

  const llmEntry = Object.entries(run.outputs).find(([key, value]) =>
    key.toLowerCase().includes("llm") && !isActionProposalValue(value)
  );
  return llmEntry ? { key: llmEntry[0], kind: "llm", value: llmEntry[1] } : null;
}

function isActionProposalValue(value: unknown): boolean {
  return isRecord(value) && isActionProposal(value);
}

function proposalSummariesFromOutputs(outputs: Record<string, unknown>): LogicRunProposalSummary[] {
  return Object.entries(outputs).flatMap(([key, value]) => {
    if (!isRecord(value) || !isActionProposal(value)) return [];
    const input = isRecord(value.input) ? value.input : {};
    return [{
      actionTypeId: typeof value.actionTypeId === "string" ? value.actionTypeId : undefined,
      inputRows: proposalInputRows(input),
      key,
      objectLabel: proposalObjectLabel(input),
      rationale: typeof value.rationale === "string" ? value.rationale : undefined,
      reviewPolicy: typeof value.reviewPolicy === "string" ? value.reviewPolicy : undefined,
      skipped: value.skipped === true || value.proposed === false
    }];
  });
}

function proposalInputRows(input: Record<string, unknown>): LogicPreviewSummaryRow[] {
  return orderedProposalInputEntries(input)
    .filter(([, value]) => value !== undefined && value !== "")
    .slice(0, 8)
    .map(([key, value]) => ({
      label: humanizeIdentifier(key),
      value: proposalInputValue(key, value)
    }));
}

function orderedProposalInputEntries(input: Record<string, unknown>): Array<[string, unknown]> {
  const preferredOrder = [
    "severity",
    "hazardsFound",
    "reportText",
    "followUpSteps",
    "reportTitle",
    "requestText",
    "assignedQueue",
    "reportingGuest",
    "category",
    "status"
  ];
  const entries = Object.entries(input);
  return [
    ...preferredOrder
      .filter((key) => Object.prototype.hasOwnProperty.call(input, key))
      .map((key): [string, unknown] => [key, input[key]]),
    ...entries.filter(([key]) => !preferredOrder.includes(key))
  ];
}

function proposalInputValue(key: string, value: unknown): string {
  const formatted = previewValue(value);
  if (
    typeof value === "string" &&
    (key === "status" || key === "assignedQueue" || key === "reportingGuest") &&
    /^[a-z][a-z\s-]*$/.test(formatted)
  ) {
    return formatted.replace(/\b[a-z]/g, (letter) => letter.toUpperCase());
  }
  return formatted;
}

function proposalObjectLabel(input: Record<string, unknown>): string | undefined {
  for (const key of ["reportTitle", "requestText", "title", "name", "label", "displayName", "summary", "description"]) {
    const value = input[key];
    if (typeof value === "string" && value.trim()) return previewValue(value);
  }
  const firstTextValue = Object.values(input).find((value) => typeof value === "string" && value.trim());
  return firstTextValue ? previewValue(firstTextValue) : undefined;
}

function proposalMatchesActivePath(
  proposal: LogicRunProposalSummary,
  run: LogicFunctionRunRecord,
  definition: LogicFunctionDefinition
): boolean {
  const block = definition.blocks.find((item) => item.outputKey === proposal.key);
  if (!block?.parentBlockId) return true;
  const parentBlock = definition.blocks.find((item) => item.id === block.parentBlockId);
  if (parentBlock?.kind !== "condition") return true;
  const conditionPassed = conditionRunPassed(run.blocks.find((item) => item.blockId === parentBlock.id));
  if (conditionPassed === null) return true;
  const parentPath = blockPlacement(block).parentPath;
  return conditionPassed ? parentPath !== "else" : parentPath === "else";
}

function conditionRunPassed(runBlock: LogicFunctionRunRecord["blocks"][number] | undefined): boolean | null {
  if (!runBlock) return null;
  const preview = runBlock.outputPreview;
  if (isRecord(preview) && typeof preview.passed === "boolean") return preview.passed;
  return runBlock.status === "completed" ? true : null;
}

function blockPlacement(block: LogicBlockDefinition): { parentPath?: "then" | "else" | "body" } {
  return block as LogicBlockDefinition & { parentPath?: "then" | "else" | "body" };
}

function humanizeIdentifier(value: string): string {
  const words = value
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/[_\-.]+/g, " ")
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  return words.map((word) => `${word.slice(0, 1).toUpperCase()}${word.slice(1)}`).join(" ") || value;
}

function isActionProposal(value: Record<string, unknown>): boolean {
  return value.proposed === true ||
    value.skipped === true ||
    typeof value.actionTypeId === "string" ||
    typeof value.reviewPolicy === "string";
}

function compactText(value: string): string {
  const compacted = value.replace(/\s+/g, " ").trim();
  return compacted.length > 260 ? `${compacted.slice(0, 257)}...` : compacted;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

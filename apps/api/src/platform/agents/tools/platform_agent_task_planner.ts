import type { PlatformAgentRunRequest, PlatformAgentToolBinding } from "#shared/agents";

export type PlatformAgentRuntimeTaskKind =
  | "direct_answer"
  | "file_inventory"
  | "single_file_inspection"
  | "multi_file_comparison"
  | "platform_lookup"
  | "logic_execution"
  | "knowledge_lookup";

export type PlatformAgentRuntimeEvidenceScope =
  | "prompt_only"
  | "current_session"
  | "current_project"
  | "configured_tools";

type RuntimeToolCapability =
  | "file_list"
  | "file_inspect"
  | "file_read"
  | "knowledge_search"
  | "platform_lookup"
  | "logic"
  | "other";

type RuntimeFileEvidenceKind = "spreadsheet" | "pdf" | "text" | "generic";

export interface PlatformAgentRuntimeTaskPlanTool {
  toolName: string;
  providerName?: string;
  reason: string;
}

export interface PlatformAgentRuntimeTaskPlan {
  version: 1;
  kind: PlatformAgentRuntimeTaskKind;
  summary: string;
  evidenceScope: PlatformAgentRuntimeEvidenceScope;
  targetFileNames: string[];
  candidateTools: PlatformAgentRuntimeTaskPlanTool[];
  completionTools: PlatformAgentRuntimeTaskPlanTool[];
  steps: string[];
  stopCriteria: string[];
  guidance: string[];
}

export interface CreateLightweightAgentTaskPlanInput {
  input: string;
  bindings: PlatformAgentToolBinding[];
  providerNameToToolName?: Map<string, string>;
  request?: Pick<PlatformAgentRunRequest, "runtimeSessionContext">;
}

type ClassifiedTool = {
  toolName: string;
  providerName?: string;
  capability: RuntimeToolCapability;
  fileKind: RuntimeFileEvidenceKind;
  scope: PlatformAgentRuntimeEvidenceScope;
};

const FILE_REFERENCE_PATTERN = /\.(xlsx|xls|csv|pdf|txt|docx?|pptx?)\b/i;
const FILE_REFERENCE_GLOBAL_PATTERN = /\S+\.(?:xlsx|xls|csv|pdf|txt|docx?|pptx?)\b/gi;
const FILE_NAME_GLOBAL_PATTERN = /(?:^|[\s"'“”‘’<>\[\](),，;；:：])([^\s"'“”‘’<>\[\](),，;；:：]+\.(?:xlsx|xls|csv|pdf|txt|docx?|pptx?))(?=$|[\s"'“”‘’<>\[\](),，;；:：])/giu;

const FILE_WORDS = [
  "file",
  "files",
  "upload",
  "uploads",
  "document",
  "documents",
  "excel",
  "pdf",
  "spreadsheet",
  "\u6587\u4ef6",
  "\u4e0a\u4f20",
  "\u8868\u683c",
  "\u6587\u6863"
];

const INVENTORY_WORDS = [
  "list files",
  "which files",
  "file list",
  "uploads",
  "uploaded",
  "\u6587\u4ef6\u5217\u8868",
  "\u6587\u4ef6\u6e05\u5355",
  "\u6709\u54ea\u4e9b\u6587\u4ef6",
  "\u4e0a\u4f20\u4e86\u4ec0\u4e48",
  "\u5012\u6570",
  "\u7b2c\u51e0\u4e2a\u6587\u4ef6"
];

const COMPARISON_WORDS = [
  "compare",
  "diff",
  "difference",
  "differences",
  "match",
  "mismatch",
  "validate",
  "reconcile",
  "check against",
  "\u5bf9\u6bd4",
  "\u6bd4\u8f83",
  "\u5dee\u5f02",
  "\u4e0d\u540c",
  "\u4e00\u81f4",
  "\u4e0d\u4e00\u81f4",
  "\u6821\u9a8c",
  "\u6838\u5bf9"
];

const INSPECTION_WORDS = [
  "read",
  "inspect",
  "parse",
  "extract",
  "summarize",
  "overview",
  "\u770b\u770b",
  "\u67e5\u770b",
  "\u8bfb\u53d6",
  "\u89e3\u6790",
  "\u63d0\u53d6",
  "\u5185\u5bb9",
  "\u6c47\u603b",
  "\u662f\u4ec0\u4e48"
];

const KNOWLEDGE_WORDS = [
  "knowledge",
  "memory",
  "search",
  "context",
  "\u77e5\u8bc6\u5e93",
  "\u68c0\u7d22",
  "\u8d44\u6599"
];

const LOGIC_WORDS = [
  "function",
  "logic",
  "run logic",
  "\u6267\u884c\u51fd\u6570",
  "\u903b\u8f91\u51fd\u6570"
];

const CALCULATION_REQUEST_PATTERN = /\b(?:calculat\w*|recalculat\w*|optimi[sz]\w*|evaluat\w*|simulat\w*|schedul\w*)\b|计算|测算|核算|估算|求解|优化|评估|排程|规划/iu;
const QUANTITATIVE_COMPARISON_PATTERN = /\b(?:cost|price|amount|quantity|capacity|risk|probability|throughput|rate|plans?)\b|成本|费用|金额|数量|容量|风险|概率|准时率|按期率|方案/iu;

const PLATFORM_WORDS = [
  "project",
  "resource",
  "dataset",
  "object",
  "pipeline",
  "\u9879\u76ee",
  "\u8d44\u6e90",
  "\u6570\u636e\u96c6"
];

function includesAny(value: string, needles: string[]): boolean {
  return needles.some((needle) => value.includes(needle));
}

function normalizedToolName(toolName: string): string {
  return toolName.toLowerCase().replace(/[^a-z0-9]+/g, "_");
}

function fileReferenceCount(input: string): number {
  return new Set(input.match(FILE_REFERENCE_GLOBAL_PATTERN)?.map((item) => item.toLowerCase()) ?? []).size;
}

function targetFileNames(input: string): string[] {
  const seen = new Set<string>();
  const names: string[] = [];
  for (const match of input.matchAll(FILE_NAME_GLOBAL_PATTERN)) {
    const fileName = match[1]?.trim();
    if (!fileName) continue;
    const key = normalizeFileName(fileName);
    if (seen.has(key)) continue;
    seen.add(key);
    names.push(fileName);
  }
  return names;
}

function normalizeFileName(value: string): string {
  return value.trim().toLowerCase();
}

function uniqueToolNames(bindings: PlatformAgentToolBinding[]): string[] {
  const seen = new Set<string>();
  const names: string[] = [];
  bindings.forEach((binding) => {
    if (seen.has(binding.toolName)) return;
    seen.add(binding.toolName);
    names.push(binding.toolName);
  });
  return names;
}

function providerNameByToolName(providerNameToToolName?: Map<string, string>): Map<string, string> {
  const providerByTool = new Map<string, string>();
  providerNameToToolName?.forEach((toolName, providerName) => {
    if (!providerByTool.has(toolName)) providerByTool.set(toolName, providerName);
  });
  return providerByTool;
}

function toolScope(normalized: string): PlatformAgentRuntimeEvidenceScope {
  if (normalized.includes("session")) return "current_session";
  if (normalized.includes("project") || normalized.includes("resource") || normalized.includes("platform")) return "current_project";
  return "configured_tools";
}

function fileEvidenceKind(normalized: string): RuntimeFileEvidenceKind {
  if (/(excel|xlsx|xls|csv|sheet|spreadsheet|table)/u.test(normalized)) return "spreadsheet";
  if (/(pdf|ocr)/u.test(normalized)) return "pdf";
  if (/(text|txt|raw)/u.test(normalized)) return "text";
  return "generic";
}

function toolCapability(toolName: string): RuntimeToolCapability {
  const normalized = normalizedToolName(toolName);
  if (toolName === "agent.cad") return "file_inspect";
  if (normalized.includes("list") && /(file|resource|upload)/u.test(normalized)) return "file_list";
  if (normalized.includes("inspect") && /(file|excel|xlsx|xls|csv|sheet|spreadsheet|table|pdf|ocr|document)/u.test(normalized)) return "file_inspect";
  if (normalized.includes("read") && /(file|resource|document|upload)/u.test(normalized)) return "file_read";
  if (normalized.includes("search") && /(knowledge|memory|context)/u.test(normalized)) return "knowledge_search";
  if ((normalized.includes("search") || normalized.includes("list")) && /(platform|project|resource|context)/u.test(normalized)) return "platform_lookup";
  if (/(logic|function)/u.test(normalized)) return "logic";
  return "other";
}

function classifyTools(
  toolNames: string[],
  providerNameToToolName?: Map<string, string>
): ClassifiedTool[] {
  const providerByTool = providerNameByToolName(providerNameToToolName);
  return toolNames.map((toolName) => {
    const normalized = normalizedToolName(toolName);
    return {
      toolName,
      ...(providerByTool.get(toolName) ? { providerName: providerByTool.get(toolName) } : {}),
      capability: toolCapability(toolName),
      fileKind: fileEvidenceKind(normalized),
      scope: toolScope(normalized)
    };
  });
}

function inferEvidenceScope(
  tools: ClassifiedTool[],
  request?: Pick<PlatformAgentRunRequest, "runtimeSessionContext">
): PlatformAgentRuntimeEvidenceScope {
  if (request?.runtimeSessionContext || tools.some((tool) => tool.scope === "current_session")) return "current_session";
  if (tools.some((tool) => tool.scope === "current_project")) return "current_project";
  return tools.length ? "configured_tools" : "prompt_only";
}

function inferTaskKind(input: string, tools: ClassifiedTool[]): PlatformAgentRuntimeTaskKind {
  const normalized = input.toLowerCase();
  const fileRefs = fileReferenceCount(input);
  const mentionsFile = FILE_REFERENCE_PATTERN.test(input) || includesAny(normalized, FILE_WORDS);
  if (includesAny(normalized, INVENTORY_WORDS)) return "file_inventory";
  // A business calculation does not need to mention the implementation word
  // "Function". In particular, comparing costs is not a multi-file comparison.
  // Keep explicit file evidence ahead of this advisory calculation routing.
  if (tools.some((tool) => tool.capability === "logic") && businessCalculationRequested(input, tools)) return "logic_execution";
  if (fileRefs >= 2 || includesAny(normalized, COMPARISON_WORDS)) return "multi_file_comparison";
  if (mentionsFile && includesAny(normalized, INSPECTION_WORDS)) return "single_file_inspection";
  if (includesAny(normalized, KNOWLEDGE_WORDS)) return tools.some((tool) => tool.capability === "knowledge_search") ? "knowledge_lookup" : "direct_answer";
  if (includesAny(normalized, LOGIC_WORDS)) return "logic_execution";
  if (includesAny(normalized, PLATFORM_WORDS)) return "platform_lookup";
  return "direct_answer";
}

function businessCalculationRequested(input: string, tools: ClassifiedTool[]): boolean {
  const normalized = input.toLowerCase();
  const hasFileTools = tools.some(tool => ["file_list", "file_inspect", "file_read"].includes(tool.capability));
  if (FILE_REFERENCE_PATTERN.test(input) || includesAny(normalized, INVENTORY_WORDS)
    || hasFileTools && includesAny(normalized, FILE_WORDS)) return false;
  return CALCULATION_REQUEST_PATTERN.test(input)
    || includesAny(normalized, COMPARISON_WORDS) && QUANTITATIVE_COMPARISON_PATTERN.test(input);
}

/** An opted-in calculation binding requires fresh tool evidence for calculation requests. */
export function requiredBoundLogicToolResults(input: string, bindings: PlatformAgentToolBinding[]): string[] {
  const tools = classifyTools(uniqueToolNames(bindings));
  if (!businessCalculationRequested(input, tools)) return [];
  return bindings.some(binding => binding.toolName === "agent.call_function"
    && binding.config?.requireCalculationEvidence === true
    && typeof binding.config?.functionId === "string" && Boolean(binding.config.functionId.trim()))
    ? ["agent.call_function"] : [];
}

function toolReason(tool: ClassifiedTool, kind: PlatformAgentRuntimeTaskKind): string {
  if (tool.capability === "file_list") return "Identify available files and upload order.";
  if (tool.capability === "file_inspect" && tool.fileKind === "spreadsheet") return "Inspect spreadsheet structure and relevant rows.";
  if (tool.capability === "file_inspect" && tool.fileKind === "pdf") return "Inspect PDF text and relevant page evidence.";
  if (tool.capability === "file_inspect") return "Inspect document evidence.";
  if (tool.capability === "file_read") return "Read raw text only when structured inspection cannot answer the request.";
  if (tool.capability === "knowledge_search") return "Search indexed knowledge only when direct evidence is insufficient.";
  if (tool.capability === "platform_lookup") return "Look up scoped platform metadata when the answer depends on platform state.";
  if (tool.capability === "logic" || kind === "logic_execution") return "Discover or run a configured Logic capability.";
  return "Configured tool that may provide required runtime evidence.";
}

function candidateTools(kind: PlatformAgentRuntimeTaskKind, tools: ClassifiedTool[]): ClassifiedTool[] {
  const byCapability = (...capabilities: RuntimeToolCapability[]) =>
    tools.filter((tool) => capabilities.includes(tool.capability));
  if (kind === "file_inventory") return byCapability("file_list");
  if (kind === "single_file_inspection") return byCapability("file_list", "file_inspect", "file_read", "knowledge_search");
  if (kind === "multi_file_comparison") return byCapability("file_list", "file_inspect", "file_read");
  if (kind === "knowledge_lookup") return byCapability("knowledge_search", "platform_lookup");
  if (kind === "platform_lookup") return byCapability("platform_lookup", "file_list", "knowledge_search");
  if (kind === "logic_execution") return byCapability("logic");
  return [];
}

function completionCandidates(kind: PlatformAgentRuntimeTaskKind, candidates: ClassifiedTool[]): ClassifiedTool[] {
  if (kind === "file_inventory") return candidates.filter((tool) => tool.capability === "file_list");
  if (kind === "single_file_inspection") return candidates.filter((tool) => tool.capability === "file_inspect" || tool.capability === "file_read");
  if (kind === "multi_file_comparison") return candidates.filter((tool) => tool.capability === "file_inspect" || tool.capability === "file_read");
  if (kind === "knowledge_lookup") return candidates.filter((tool) => tool.capability === "knowledge_search");
  if (kind === "platform_lookup") return candidates.filter((tool) => tool.capability === "platform_lookup" || tool.capability === "file_list");
  if (kind === "logic_execution") return candidates.filter((tool) => tool.capability === "logic");
  return [];
}

function renderPlanTool(tool: ClassifiedTool, kind: PlatformAgentRuntimeTaskKind): PlatformAgentRuntimeTaskPlanTool {
  return {
    toolName: tool.toolName,
    ...(tool.providerName ? { providerName: tool.providerName } : {}),
    reason: toolReason(tool, kind)
  };
}

function taskSummary(kind: PlatformAgentRuntimeTaskKind): string {
  if (kind === "file_inventory") return "Answer a file inventory or file-order question.";
  if (kind === "single_file_inspection") return "Inspect one requested file and answer from file evidence.";
  if (kind === "multi_file_comparison") return "Compare two or more files and report matched, different, or unread fields.";
  if (kind === "knowledge_lookup") return "Look up indexed knowledge before answering.";
  if (kind === "platform_lookup") return "Look up current platform context before answering.";
  if (kind === "logic_execution") return "Calculate with a configured Logic capability and answer from its result.";
  return "Answer directly from the prompt and already supplied context.";
}

function taskSteps(kind: PlatformAgentRuntimeTaskKind): string[] {
  if (kind === "file_inventory") return [
    "Resolve which file set the user is asking about.",
    "Use one listing tool if file names, order, or upload metadata are needed.",
    "Answer with only the requested file facts."
  ];
  if (kind === "single_file_inspection") return [
    "Resolve the target file by name or upload order.",
    "Inspect the focused file content with a structured inspection tool.",
    "Answer from inspected evidence and mark omitted values as not_read."
  ];
  if (kind === "multi_file_comparison") return [
    "Resolve the source and target files named by the user.",
    "Gather structured evidence for each side using inspection tools.",
    "Report matched, different, missing, or not_read fields without re-reading the same evidence."
  ];
  if (kind === "knowledge_lookup") return [
    "Search the relevant configured knowledge source.",
    "Use only retrieved evidence that matches the user's question.",
    "Answer with gaps called out explicitly."
  ];
  if (kind === "platform_lookup") return [
    "Search or list the current project context.",
    "Use the narrowest scoped evidence needed.",
    "Answer without broad account-level exploration."
  ];
  if (kind === "logic_execution") return [
    "Use an explicitly bound Logic Function directly; discover only when no function is bound.",
    "Prepare inputs from prompt or evidence.",
    "Run the capability before reporting calculated values, then summarize its governed result."
  ];
  return [
    "Check whether the prompt already contains enough information.",
    "Answer directly or ask one concise clarification if required."
  ];
}

function stopCriteria(kind: PlatformAgentRuntimeTaskKind): string[] {
  if (kind === "file_inventory") return [
    "The requested file names, order, count, or sizes are identified.",
    "Missing file metadata is reported as unavailable."
  ];
  if (kind === "single_file_inspection") return [
    "The requested file content is inspected with relevant evidence.",
    "Values outside the inspected evidence are reported as not_read."
  ];
  if (kind === "multi_file_comparison") return [
    "At least two file evidence packets are available, or one requested side is recorded as missing.",
    "Each requested field can be classified as matched, different, missing, or not_read.",
    "No same evidence request is re-read after it already returned usable evidence."
  ];
  if (kind === "knowledge_lookup") return [
    "Relevant retrieved context is enough to answer, or retrieval gaps are explicit."
  ];
  if (kind === "platform_lookup") return [
    "Scoped evidence is enough to answer, or the missing item is identified."
  ];
  if (kind === "logic_execution") return [
    "The Logic result is available, or required inputs are identified as missing."
  ];
  return [
    "The direct answer is available from the prompt, or a clarification is needed."
  ];
}

export function createLightweightAgentTaskPlan({
  input,
  bindings,
  providerNameToToolName,
  request
}: CreateLightweightAgentTaskPlanInput): PlatformAgentRuntimeTaskPlan {
  const tools = classifyTools(uniqueToolNames(bindings), providerNameToToolName);
  const kind = inferTaskKind(input, tools);
  const evidenceScope = inferEvidenceScope(tools, request);
  const targets = targetFileNames(input);
  const selectedTools = candidateTools(kind, tools).slice(0, 8);
  const completionNames = new Set(completionCandidates(kind, selectedTools).map((tool) => tool.toolName));
  const renderedTools = selectedTools.map((tool) => renderPlanTool(tool, kind));
  return {
    version: 1,
    kind,
    summary: taskSummary(kind),
    evidenceScope,
    targetFileNames: targets,
    candidateTools: renderedTools,
    completionTools: renderedTools.filter((tool) => completionNames.has(tool.toolName)),
    steps: taskSteps(kind),
    stopCriteria: stopCriteria(kind),
    guidance: [
      "This is an advisory runtime checklist generated from the latest user message and generic tool shapes.",
      "Use the smallest useful set of candidate tools and avoid broad exploration.",
      "If the plan does not match the user request, follow the user request and available evidence."
    ]
  };
}

export function renderTaskPlanForModel(plan: PlatformAgentRuntimeTaskPlan): Record<string, unknown> {
  return {
    kind: plan.kind,
    summary: plan.summary,
    evidenceScope: plan.evidenceScope,
    targetFileNames: plan.targetFileNames,
    candidateTools: plan.candidateTools.map((tool) => ({
      toolName: tool.toolName,
      ...(tool.providerName ? { providerName: tool.providerName } : {}),
      reason: tool.reason
    })),
    completionTools: plan.completionTools.map((tool) => ({
      toolName: tool.toolName,
      ...(tool.providerName ? { providerName: tool.providerName } : {}),
      reason: tool.reason
    })),
    steps: plan.steps,
    stopCriteria: plan.stopCriteria,
    guidance: plan.guidance
  };
}

import type { PlatformAgentDraftRecord, PlatformAgentRunRequest } from "#shared/agents";
import { separateLeadingReasoning } from "#agent";
import type { AipCredentialActor } from "../../../aip_control/aip_control.js";
import type { PlatformAgentProviderUsageScope } from "../platform_agent_contract.js";
import type { AgentFinalAnswerSynthesisResult, AgentToolCallPreview } from "./platform_agent_runtime_types.js";
import { agentToolBindings, recordValue, stringValue } from "./platform_agent_runtime_tools.js";

export function looksLikeToolCallMarkup(value: string): boolean {
  return /tool_calls|<\|.*invoke|<｜｜.*invoke|function_call/i.test(value)
    || /^\s*<tool_call>\s*<function[=\s>]/i.test(value);
}

const CAD_OPERATION_NAMES = ["list_drawings", "inspect", "query_evidence", "measure", "boq_candidates"] as const;

export function cadToolOperationClaimInstruction(answer: string, toolCalls: AgentToolCallPreview[]): string | null {
  const actual = new Set(toolCalls.flatMap(call => {
    if (call.name !== "agent.cad" || call.ok === false) return [];
    const operation = stringValue(recordValue(call.resultPreview).operation);
    return CAD_OPERATION_NAMES.includes(operation as typeof CAD_OPERATION_NAMES[number]) ? [operation] : [];
  }));
  if (!actual.size) return null;
  const operationAlternation = CAD_OPERATION_NAMES.join("|");
  const claimPattern = new RegExp(
    `(?:called|used|executed|invoked|ran|调用|調用|执行|執行|使用)[^\\n。.;；]{0,24}\\b(${operationAlternation})\\b`,
    "giu"
  );
  const unsupported = [...answer.matchAll(claimPattern)]
    .map(match => match[1]?.toLowerCase())
    .filter((operation): operation is string => Boolean(operation) && !actual.has(operation));
  if (!unsupported.length) return null;
  return [
    "The proposed answer misstates the CAD operation that actually ran.",
    `Successful current-run CAD operation(s): ${[...actual].join(", ")}.`,
    `Unsupported claimed operation(s): ${[...new Set(unsupported)].join(", ")}.`,
    "Rewrite the answer with the exact operation name from the tool result. You may mention other operations only as future options, not as operations already executed."
  ].join("\n");
}

function authoritativeVegaAnswer(input: string, toolCalls: AgentToolCallPreview[]): string | undefined {
  const commandCall = [...toolCalls].reverse().find((call) => {
    if (call.name !== "agent.commands" || call.ok === false) return false;
    return stringValue(recordValue(recordValue(call.resultPreview).artifact).kind) === "vega_chart";
  });
  if (!commandCall) return undefined;

  const artifact = recordValue(recordValue(commandCall.resultPreview).artifact);
  const rows = Array.isArray(artifact.data)
    ? artifact.data.filter((row): row is Record<string, unknown> => Boolean(row && typeof row === "object" && !Array.isArray(row)))
    : [];
  const xField = stringValue(artifact.xField);
  const yField = stringValue(artifact.yField);
  const chinese = /[\u3400-\u9fff]/u.test(input);
  if (!rows.length || !xField || !yField) {
    return chinese
      ? "已根据工具返回的原始数据生成真实 Vega 图表。"
      : "A real Vega chart was generated from the tool-returned source data.";
  }

  const totals = new Map<string, number>();
  for (const row of rows) {
    const category = stringValue(row[xField]);
    const rawValue = row[yField];
    const numericValue = typeof rawValue === "number"
      ? rawValue
      : typeof rawValue === "string"
        ? Number(rawValue.replace(/,/gu, ""))
        : Number.NaN;
    if (!category || !Number.isFinite(numericValue)) continue;
    totals.set(category, (totals.get(category) ?? 0) + numericValue);
  }
  const ranked = [...totals.entries()].sort((left, right) => right[1] - left[1]);
  const top = ranked[0];
  const bottom = ranked[ranked.length - 1];
  if (!top || !bottom) {
    return chinese
      ? `已根据原文件 ${rows.length} 行数据生成真实 Vega 图表。`
      : `A real Vega chart was generated from ${rows.length} source row(s).`;
  }
  const formatNumber = (value: number) => new Intl.NumberFormat(chinese ? "zh-CN" : "en-US", {
    maximumFractionDigits: 2
  }).format(value);
  return chinese
    ? `已根据原文件 ${rows.length} 行数据生成真实 Vega 图表；按“${xField}”汇总“${yField}”，${top[0]}最高（${formatNumber(top[1])}），${bottom[0]}最低（${formatNumber(bottom[1])}）。`
    : `A real Vega chart was generated from ${rows.length} source row(s); aggregating “${yField}” by “${xField}”, ${top[0]} is highest (${formatNumber(top[1])}) and ${bottom[0]} is lowest (${formatNumber(bottom[1])}).`;
}

export function finalAgentAnswer(
  draft: PlatformAgentDraftRecord,
  input: string,
  toolCalls: AgentToolCallPreview[],
  content: string
): AgentFinalAnswerSynthesisResult {
  const visibleContent = separateLeadingReasoning(content).content;
  const answer = visibleContent.trim();
  if (!answer || looksLikeToolCallMarkup(answer)) {
    const error = incompleteFinalAnswerReason(draft, toolCalls);
    return {
      status: "incomplete",
      answer: answer && !draft.outputContract && (toolCalls.some((call) => call.name === "agent.cad")
        || draft.toolBindings?.some((binding) => binding.toolName === "agent.cad"))
        ? visibleContent : incompleteAgentRunAnswer(error, input),
      error
    };
  }
  const vegaAnswer = authoritativeVegaAnswer(input, toolCalls);
  return {
    status: "completed",
    answer: vegaAnswer ?? answer
  };
}

export function appendMissingLogicScalarOutputs(
  answer: string,
  toolCalls: AgentToolCallPreview[],
  options: { enabled?: boolean } = {}
): string {
  if (options.enabled === false) return answer;
  const logicCall = [...toolCalls].reverse().find((call) => call.name === "agent.call_function" && call.ok !== false);
  if (!logicCall) return answer;
  const result = recordValue(logicCall.resultPreview);
  const preview = recordValue(result.preview);
  const run = recordValue(preview.run);
  const directOutputs = recordValue(run.outputs);
  const compactOutputValues = recordValue(preview.outputValues);
  const compactOutputs = recordValue(preview.outputs);
  const values: Record<string, string | number | boolean | null> = {};
  for (const [key, value] of Object.entries(Object.keys(directOutputs).length ? directOutputs : compactOutputValues)) {
    if (value === null || typeof value === "string" || typeof value === "number" || typeof value === "boolean") values[key] = value;
  }
  if (!Object.keys(values).length) {
    for (const [key, value] of Object.entries(compactOutputs)) {
      const scalar = recordValue(value).preview;
      if (scalar === null || typeof scalar === "string" || typeof scalar === "number" || typeof scalar === "boolean") values[key] = scalar;
    }
  }
  const missing = Object.entries(values).filter(([, value]) => !answer.includes(String(value)));
  return missing.length
    ? `${answer.trim()}\n\nLogic outputs: ${missing.map(([key, value]) => `${key}=${String(value)}`).join(", ")}.`
    : answer;
}

function incompleteFinalAnswerReason(
  draft: PlatformAgentDraftRecord,
  toolCalls: AgentToolCallPreview[]
): string {
  const successfulTools = toolCalls.filter((call) => call.ok !== false);
  if (configuredLogicCallPending(draft, successfulTools)) {
    return "Configured AIP Logic function was not called after file evidence was read.";
  }
  if (!successfulTools.length) {
    return "Model did not produce a final answer and no configured read tools completed.";
  }
  return "Model did not produce a final answer after tool execution.";
}

function incompleteAgentRunAnswer(reason: string, input: string): string {
  const zh = /[\u3400-\u9fff]/.test(input);
  if (zh) {
    return [
      "Agent 运行未完成，未生成最终模型答案。",
      `原因：${reason}`
    ].join("\n\n");
  }
  return [
    "Agent run did not complete and no final model answer was produced.",
    `Reason: ${reason}`
  ].join("\n\n");
}

function configuredLogicCallPending(
  draft: PlatformAgentDraftRecord,
  successfulTools: AgentToolCallPreview[]
): boolean {
  const hasConfiguredLogicFunction = agentToolBindings(draft).some((binding) => {
    const config = recordValue(binding.config);
    return binding.toolName === "agent.call_function" && Boolean(stringValue(config.functionId));
  });
  if (!hasConfiguredLogicFunction) return false;
  const readFileEvidence = successfulTools.some((call) => call.name === "agent.read_resource_file");
  if (!readFileEvidence) return false;
  return !successfulTools.some((call) => call.name === "agent.call_function");
}

export function deterministicAgentAnswer(
  draft: PlatformAgentDraftRecord,
  input: string,
  toolCalls: AgentToolCallPreview[],
  llmError?: string
): string {
  const successfulTools = toolCalls.filter((call) => call.ok !== false);
  const boundToolCount = agentToolBindings(draft).length;
  return [
    `${draft.name} received: ${input}`,
    successfulTools.length
      ? `It used ${successfulTools.length}/${boundToolCount} configured read tool(s): ${successfulTools.map((call) => call.name).join(", ")}.`
      : `No configured read tools completed for this run.`,
    llmError ? `LLM synthesis was unavailable: ${llmError}` : "LLM synthesis was not used for this run."
  ].filter(Boolean).join(" ");
}

export function agentCredentialActor(request: Pick<PlatformAgentRunRequest, "actor" | "credentialActor">): AipCredentialActor | undefined {
  const structuredActor = credentialActorFromRequest(request.credentialActor);
  if (structuredActor) return structuredActor;
  const value = request.actor?.trim();
  return value ? { userId: value, username: value } : undefined;
}

function credentialActorFromRequest(actor: PlatformAgentRunRequest["credentialActor"]): AipCredentialActor | undefined {
  const userId = cleanCredentialActorValue(actor?.userId);
  const username = cleanCredentialActorValue(actor?.username);
  const displayName = cleanCredentialActorValue(actor?.displayName);
  return userId || username || displayName
    ? {
        ...(userId ? { userId } : {}),
        ...(username ? { username } : {}),
        ...(displayName ? { displayName } : {})
      }
    : undefined;
}

function cleanCredentialActorValue(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

export function providerUsageActorScope(
  request: Pick<PlatformAgentRunRequest, "actor" | "credentialActor">
): Pick<PlatformAgentProviderUsageScope, "userId" | "teamId"> {
  const actor = agentCredentialActor(request);
  const teamId = cleanCredentialActorValue(request.credentialActor?.teamId ?? request.credentialActor?.teamIds?.[0]);
  return {
    ...(actor?.userId ? { userId: actor.userId } : actor?.username ? { userId: actor.username } : {}),
    ...(teamId ? { teamId } : {})
  };
}

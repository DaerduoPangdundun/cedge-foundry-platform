import type {
  AgentPlanStep,
  AgentRiskLevel,
  ToolCallRecord,
  ToolboxId
} from "#shared";
import type {
  AgentEvidencePackage,
  SearchResult
} from "#shared/evidence";
import type { AgentToolRegistry } from "./tool_registry.js";

export interface ScenarioDetector {
  english: string[];
  chinese: string[];
}

export interface ScenarioToolContext {
  question: string;
  evidence: SearchResult[];
  limit: number;
}

export interface ScenarioToolStep {
  id: string;
  title: string;
  description: string;
  tool: string;
  resultKey: string;
  input: (context: ScenarioToolContext) => Record<string, unknown>;
}

export interface AgentScenarioProfile {
  intent: string;
  scenarioId: string;
  title: string;
  description: string;
  detector: ScenarioDetector;
  baseRiskLevel: AgentRiskLevel;
  requiredToolboxes: ToolboxId[];
  requiredEvidence: string[];
  toolSteps: ScenarioToolStep[];
  nextActions: string[];
}

export interface ScenarioProfileToolRun {
  profile: AgentScenarioProfile;
  results: Record<string, unknown>;
  toolCalls: ToolCallRecord[];
  completedStepIds: string[];
  blockedStepIds: string[];
  riskLevel: AgentRiskLevel;
  error: string | null;
  evidencePackage?: AgentEvidencePackage;
}

export type ScenarioResultCompactor = (value: unknown) => unknown;

function hasAny(value: string, needles: string[]): boolean {
  return needles.some((needle) => value.includes(needle.toLowerCase()));
}

function maxRisk(...values: Array<AgentRiskLevel | undefined>): AgentRiskLevel {
  if (values.includes("high")) return "high";
  if (values.includes("medium")) return "medium";
  return "low";
}

function resultRisk(value: unknown): AgentRiskLevel | undefined {
  if (!value || typeof value !== "object") return undefined;
  const riskLevel = (value as Record<string, unknown>).riskLevel;
  return riskLevel === "low" || riskLevel === "medium" || riskLevel === "high" ? riskLevel : undefined;
}

export function detectScenarioIntentFromProfiles(profiles: AgentScenarioProfile[], question: string): string | null {
  const lower = question.toLowerCase();
  for (const profile of profiles) {
    if (hasAny(lower, profile.detector.english) || profile.detector.chinese.some((term) => question.includes(term))) {
      return profile.intent;
    }
  }
  return null;
}

export function getScenarioProfileFromProfiles(
  profiles: AgentScenarioProfile[],
  intent: string
): AgentScenarioProfile | undefined {
  return profiles.find((profile) => profile.intent === intent);
}

export function riskForScenarioQuestionFromProfiles(
  profiles: AgentScenarioProfile[],
  question: string,
  intent: string
): AgentRiskLevel | undefined {
  const profile = getScenarioProfileFromProfiles(profiles, intent);
  if (!profile) return undefined;
  const lower = question.toLowerCase();
  const high = lower.includes("confirmed") ||
    lower.includes("nonconformance") ||
    lower.includes("patient") ||
    lower.includes("safety") ||
    question.includes("\u5df2\u786e\u8ba4") ||
    question.includes("\u4e0d\u5408\u683c") ||
    question.includes("\u5b89\u5168") ||
    question.includes("\u98ce\u9669");
  return high ? "high" : profile.baseRiskLevel;
}

export function buildScenarioAgentPlan(profile: AgentScenarioProfile, useLlm: boolean): AgentPlanStep[] {
  return [
    {
      id: "scope",
      title: `Scope ${profile.title}`,
      description: profile.description,
      status: "pending",
      permission: "read"
    },
    {
      id: "dataset",
      title: "Load dataset context",
      description: "Read exported source state before evidence planning.",
      status: "pending",
      permission: "read",
      tool: "dataset.summary"
    },
    {
      id: "evidence",
      title: "Retrieve evidence",
      description: "Search relevant objects, relationships, and extracted content.",
      status: "pending",
      permission: "read",
      tool: "search.evidence"
    },
    ...profile.toolSteps.map((step): AgentPlanStep => ({
      id: step.id,
      title: step.title,
      description: step.description,
      status: "pending",
      permission: "read",
      tool: step.tool
    })),
    {
      id: "synthesize",
      title: useLlm ? "Synthesize with LLM" : "Synthesize locally",
      description: useLlm
        ? "Send compact evidence and scenario tool results to the configured provider."
        : "Use deterministic local synthesis without calling the provider.",
      status: "pending",
      permission: "read"
    },
    {
      id: "audit",
      title: "Record audit trail",
      description: "Return evidence, tool calls, risk level, next actions, and session id.",
      status: "pending",
      permission: "read"
    }
  ];
}

export function scenarioNextActionsFromProfiles(
  profiles: AgentScenarioProfile[],
  intent: string
): string[] | undefined {
  return getScenarioProfileFromProfiles(profiles, intent)?.nextActions;
}

export function scenarioToolboxesFromProfiles(
  profiles: AgentScenarioProfile[],
  intent: string
): Array<{ id: ToolboxId; reason: string }> {
  const profile = getScenarioProfileFromProfiles(profiles, intent);
  if (!profile) return [];
  return profile.requiredToolboxes.map((id) => ({
    id,
    reason: `required by ${profile.scenarioId}`
  }));
}

export async function runScenarioProfileTools(
  registry: AgentToolRegistry,
  profile: AgentScenarioProfile,
  context: ScenarioToolContext
): Promise<ScenarioProfileToolRun> {
  const output: ScenarioProfileToolRun = {
    profile,
    results: {},
    toolCalls: [],
    completedStepIds: [],
    blockedStepIds: [],
    riskLevel: profile.baseRiskLevel,
    error: null
  };
  const errors: string[] = [];

  for (const step of profile.toolSteps) {
    try {
      const run = await registry.run(step.tool, step.input(context));
      output.results[step.resultKey] = run.result;
      output.toolCalls.push(run.call);
      output.completedStepIds.push(step.id);
      output.riskLevel = maxRisk(output.riskLevel, resultRisk(run.result));
      if (step.resultKey === "evidencePackage" && run.result && typeof run.result === "object") {
        output.evidencePackage = run.result as AgentEvidencePackage;
      }
    } catch (error) {
      output.blockedStepIds.push(step.id);
      errors.push(`${step.tool}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  output.error = errors.length ? errors.join("; ") : null;
  return output;
}

function defaultCompactResult(value: unknown): unknown {
  if (!value || typeof value !== "object") return value;
  if (Array.isArray(value)) return value.slice(0, 8);
  const compact: Record<string, unknown> = {};
  for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
    compact[key] = Array.isArray(item) ? item.slice(0, 8) : item;
  }
  return compact;
}

export function buildScenarioToolContext(
  run: ScenarioProfileToolRun | undefined,
  compactResult: ScenarioResultCompactor = defaultCompactResult
): string {
  if (!run) return "";
  const results = Object.fromEntries(
    Object.entries(run.results).map(([key, value]) => [key, compactResult(value)])
  );
  return JSON.stringify({
    profile: {
      scenarioId: run.profile.scenarioId,
      intent: run.profile.intent,
      title: run.profile.title
    },
    riskLevel: run.riskLevel,
    error: run.error,
    results
  }, null, 2);
}

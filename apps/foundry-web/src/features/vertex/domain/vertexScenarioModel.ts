import type { ActionTypeDefinition } from "#shared/actions";
import type {
  SimulationActionIntentInput,
  SimulationShadowComparisonResponse
} from "#shared/simulation";
import type {
  VertexGraphLayer,
  VertexGraphScenarioActionStep,
  VertexGraphScenarioBinding,
  VertexGraphScenarioCandidate,
  VertexGraphScenarioObjective,
  VertexGraphScenarioParameter
} from "#shared/vertex";
import { vertexGraphScenarioParameterValue } from "#shared/vertex";

export interface VertexScenarioActionIssue {
  stepId: string;
  message: string;
}

export interface VertexScenarioCandidateRanking {
  candidate: VertexGraphScenarioCandidate;
  score?: number;
  objectiveScores: Array<{ objective: VertexGraphScenarioObjective; score?: number }>;
  status: "ranked" | "awaiting_evidence";
}

export function vertexActionDefaultParameters(action: ActionTypeDefinition): Record<string, VertexGraphScenarioParameter> {
  return Object.fromEntries(action.parameters.flatMap((parameter) => {
    const value = vertexGraphScenarioParameterValue(parameter.defaultValue?.value);
    return value === undefined ? [] : [[parameter.id, value] as const];
  }));
}

export function vertexScenarioActionIssues(input: {
  binding: VertexGraphScenarioBinding;
  actions: readonly ActionTypeDefinition[];
  layers: readonly VertexGraphLayer[];
  allowedActionTypeIds?: readonly string[];
}): VertexScenarioActionIssue[] {
  const actions = new Map(input.actions.map((action) => [action.id, action]));
  const layerIds = new Set(input.layers.map((layer) => layer.id));
  const stepIds = new Set(input.binding.actionSteps.map((step) => step.id));
  const allowed = new Set(input.allowedActionTypeIds ?? []);
  const issues: VertexScenarioActionIssue[] = [];
  for (const step of input.binding.actionSteps) {
    const action = actions.get(step.actionTypeId);
    if (!action) issues.push({ stepId: step.id, message: "Action Type is not visible in this project and resource scope." });
    if (allowed.size && !allowed.has(step.actionTypeId)) {
      issues.push({ stepId: step.id, message: "The selected Simulation scenario does not allow this Action Type." });
    }
    if (!layerIds.has(step.targetLayerId)) issues.push({ stepId: step.id, message: "The governed target layer no longer exists." });
    if (step.dependsOnStepIds.some((dependencyId) => !stepIds.has(dependencyId))) {
      issues.push({ stepId: step.id, message: "A chained Action dependency no longer exists." });
    }
    if (action) {
      for (const parameter of action.parameters) {
        const configured = step.parameters[parameter.id];
        const hasDefault = vertexGraphScenarioParameterValue(parameter.defaultValue?.value) !== undefined;
        if (parameter.required && configured === undefined && !hasDefault && parameter.visibility !== "hidden") {
          issues.push({ stepId: step.id, message: `Required parameter '${parameter.label}' is not configured.` });
        }
      }
    }
  }
  try {
    orderVertexScenarioActionSteps(input.binding.actionSteps);
  } catch (error) {
    issues.push({ stepId: "chain", message: error instanceof Error ? error.message : "The Action chain is invalid." });
  }
  return issues;
}

export function orderVertexScenarioActionSteps(
  steps: readonly VertexGraphScenarioActionStep[]
): VertexGraphScenarioActionStep[] {
  const byId = new Map(steps.map((step) => [step.id, step]));
  const pending = new Set(byId.keys());
  const ordered: VertexGraphScenarioActionStep[] = [];
  while (pending.size) {
    const ready = steps.filter((step) => pending.has(step.id)
      && step.dependsOnStepIds.every((dependencyId) => !pending.has(dependencyId) && byId.has(dependencyId)));
    if (!ready.length) throw new Error("The Action chain contains a cycle or an unresolved dependency.");
    for (const step of ready) {
      ordered.push(step);
      pending.delete(step.id);
    }
  }
  return ordered;
}

export function buildVertexScenarioActionIntents(
  binding: VertexGraphScenarioBinding,
  layers: readonly VertexGraphLayer[]
): SimulationActionIntentInput[] {
  const savedObjectSetByLayer = new Map(layers.map((layer) => [layer.id, layer.savedObjectSetId]));
  return orderVertexScenarioActionSteps(binding.actionSteps).map((step, index) => {
    const targetObjectSetId = savedObjectSetByLayer.get(step.targetLayerId);
    if (!targetObjectSetId) throw new Error(`Action step '${step.label}' has no governed Saved ObjectSet target.`);
    return {
      intentId: `vertex-${binding.scenarioId}-${step.id}`,
      actionTypeId: step.actionTypeId,
      actorType: "user",
      evidenceSource: `vertex:scenario:${binding.scenarioId}:step:${step.id}`,
      priorityScore: Math.max(0, 100 - index),
      targetObjectSetId,
      parameters: step.parameters
    };
  });
}

function objectiveScore(
  objective: VertexGraphScenarioObjective,
  comparison: SimulationShadowComparisonResponse
): number | undefined {
  const metrics = comparison.metrics.filter((metric) => metric.metricKey === objective.metricKey
    && metric.baselineValue !== undefined && metric.candidateValue !== undefined);
  if (!metrics.length) return undefined;
  const scores = metrics.map((metric) => {
    const baseline = metric.baselineValue!;
    const candidate = metric.candidateValue!;
    if (objective.direction === "target") {
      const target = objective.targetValue ?? 0;
      const baselineError = Math.abs(baseline - target);
      const candidateError = Math.abs(candidate - target);
      return baselineError ? (baselineError - candidateError) / baselineError : -candidateError;
    }
    const delta = candidate - baseline;
    const normalized = Math.abs(baseline) > Number.EPSILON ? delta / Math.abs(baseline) : delta;
    return objective.direction === "minimize" ? -normalized : normalized;
  });
  return scores.reduce((sum, score) => sum + score, 0) / scores.length;
}

export function rankVertexScenarioCandidates(
  binding: VertexGraphScenarioBinding,
  comparisons: ReadonlyMap<string, SimulationShadowComparisonResponse>
): VertexScenarioCandidateRanking[] {
  return binding.candidates.map((candidate): VertexScenarioCandidateRanking => {
    const comparison = comparisons.get(candidate.runId);
    const objectiveScores = binding.objectives.map((objective) => ({
      objective,
      ...(comparison ? { score: objectiveScore(objective, comparison) } : {})
    }));
    const scored = objectiveScores.filter((item): item is typeof item & { score: number } => item.score !== undefined);
    const totalWeight = scored.reduce((sum, item) => sum + item.objective.weight, 0);
    return {
      candidate,
      ...(totalWeight ? { score: scored.reduce((sum, item) => sum + item.score * item.objective.weight, 0) / totalWeight } : {}),
      objectiveScores,
      status: totalWeight ? "ranked" : "awaiting_evidence"
    };
  }).sort((left, right) => (right.score ?? Number.NEGATIVE_INFINITY) - (left.score ?? Number.NEGATIVE_INFINITY));
}

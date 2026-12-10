import type {
  SimulationMetric,
  SimulationRun,
  SimulationShadowComparisonRequest,
  SimulationShadowComparisonResponse,
  SimulationShadowMetricDelta
} from "#shared/simulation";
import { SimulationServiceError } from "../contracts/simulation_errors.js";
import type { SimulationStore } from "../stores/simulation_store.js";

const MAX_SHADOW_METRICS = 10_000;

export function createSimulationShadowComparisonService(options: {
  ledger: Pick<SimulationStore, "listMetrics">;
  now?: () => string;
}) {
  return {
    async compare(input: SimulationShadowComparisonRequest & { run: SimulationRun; baselineRun: SimulationRun })
      : Promise<SimulationShadowComparisonResponse> {
      assertComparable(input.run, input.baselineRun);
      const limit = Math.min(Math.max(input.limit ?? MAX_SHADOW_METRICS, 1), MAX_SHADOW_METRICS);
      const keys = input.metricKeys?.map((key) => key.trim()).filter(Boolean);
      const [candidate, baseline] = await Promise.all([
        options.ledger.listMetrics(input.run.runId, {}, limit, input.run),
        options.ledger.listMetrics(input.baselineRun.runId, {}, limit, input.baselineRun)
      ]);
      const candidateLatest = latestBySeries(candidate, keys, input.identityDimensionKeys);
      const baselineLatest = latestBySeries(baseline, keys, input.identityDimensionKeys);
      const series = [...new Set([...candidateLatest.keys(), ...baselineLatest.keys()])].sort();
      return {
        ok: true,
        kind: "simulation_shadow_comparison",
        generatedAt: options.now?.() ?? new Date().toISOString(),
        runId: input.run.runId,
        baselineRunId: input.baselineRun.runId,
        comparisonMode: input.comparisonMode,
        snapshotId: input.run.snapshot.snapshotId!,
        profileBinding: input.run.profileBinding!,
        metrics: series.map((key) => deltaFor(candidateLatest.get(key), baselineLatest.get(key)))
      };
    }
  };
}

function assertComparable(candidate: SimulationRun, baseline: SimulationRun): void {
  if (candidate.runId === baseline.runId) {
    throw new SimulationServiceError("scenario-delta comparison requires two distinct runs", 409);
  }
  if (!candidate.snapshot.snapshotId || !baseline.snapshot.snapshotId
    || candidate.snapshot.snapshotId !== baseline.snapshot.snapshotId) {
    throw new SimulationServiceError("scenario-delta comparison requires the same frozen snapshot identity", 409);
  }
  if (!candidate.profileBinding || !baseline.profileBinding) {
    throw new SimulationServiceError("shadow comparison requires frozen profile bindings", 409);
  }
  const left = candidate.profileBinding;
  const right = baseline.profileBinding;
  if (left.profileId !== right.profileId || left.profileVersion !== right.profileVersion
    || left.inputSchemaVersion !== right.inputSchemaVersion || left.rulePack.id !== right.rulePack.id
    || left.rulePack.version !== right.rulePack.version || left.solver?.id !== right.solver?.id
    || left.solver?.version !== right.solver?.version || left.predictionModel?.id !== right.predictionModel?.id
    || left.predictionModel?.version !== right.predictionModel?.version) {
    throw new SimulationServiceError("shadow comparison requires matching profile, rule-pack, model, and solver versions", 409);
  }
  if (left.parametersHash === right.parametersHash) {
    throw new SimulationServiceError("scenario-delta comparison requires different governed parameter hashes", 409);
  }
}

function latestBySeries(
  metrics: readonly SimulationMetric[],
  filter?: readonly string[],
  identityDimensionKeys?: readonly string[]
): Map<string, SimulationMetric> {
  const result = new Map<string, SimulationMetric>();
  for (const metric of metrics) {
    if (filter?.length && !filter.includes(metric.metricKey)) continue;
    const identityDimensions = identityDimensionKeys === undefined
      ? metric.dimensions
      : Object.fromEntries(identityDimensionKeys.filter((key) => key in metric.dimensions).map((key) => [key, metric.dimensions[key]!]));
    const key = `${metric.metricKey}|${metric.scopeType}|${metric.scopeId ?? ""}|${JSON.stringify(sorted(identityDimensions))}`;
    const existing = result.get(key);
    if (!existing || metric.tickIndex > existing.tickIndex || (metric.tickIndex === existing.tickIndex && metric.metricId > existing.metricId)) result.set(key, metric);
  }
  return result;
}

function deltaFor(candidate?: SimulationMetric, baseline?: SimulationMetric): SimulationShadowMetricDelta {
  const source = candidate ?? baseline!;
  return {
    metricKey: source.metricKey,
    scopeType: source.scopeType,
    ...(source.scopeId ? { scopeId: source.scopeId } : {}),
    ...(source.unit ? { unit: source.unit } : {}),
    dimensions: { ...source.dimensions },
    ...(baseline ? { baselineValue: baseline.metricValue } : {}),
    ...(candidate ? { candidateValue: candidate.metricValue } : {}),
    ...(baseline && candidate ? { delta: candidate.metricValue - baseline.metricValue } : {})
  };
}

function sorted(value: Record<string, string | number | boolean>): Record<string, string | number | boolean> {
  return Object.fromEntries(Object.entries(value).sort(([left], [right]) => left.localeCompare(right)));
}

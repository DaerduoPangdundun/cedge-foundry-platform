import type {
  SimulationLimits,
  SimulationRunnerDiagnostic,
  SimulationRunnerDiagnosticInput,
  SimulationRunnerDiagnosticSeverity,
  SimulationRunnerDiagnosticSource,
  SimulationRunnerResourceUsage
} from "#shared/simulation";
import type { SimulationRuleEngineMode } from "./simulation_adapters.js";
import { SimulationServiceError } from "../contracts/simulation_errors.js";

export interface SimulationRunnerDiagnosticCounts {
  events: number;
  metrics: number;
  statePatches: number;
}

export interface SimulationRunnerDiagnosticNormalizationOptions {
  counts: SimulationRunnerDiagnosticCounts;
  limits: SimulationLimits;
  runnerMode: SimulationRuleEngineMode;
}

export function normalizeSimulationRunnerDiagnostics(
  diagnostics: SimulationRunnerDiagnosticInput[] | undefined,
  options: SimulationRunnerDiagnosticNormalizationOptions
): SimulationRunnerDiagnostic[] {
  if (!diagnostics?.length) return [];
  if (diagnostics.length > options.limits.maxRunnerDiagnosticsPerTick) {
    throw new SimulationServiceError("simulation runner diagnostic limit exceeded", 409);
  }
  return diagnostics.map((diagnostic, index) => normalizeDiagnostic(diagnostic, index, options));
}

function normalizeDiagnostic(
  diagnostic: SimulationRunnerDiagnosticInput,
  index: number,
  options: SimulationRunnerDiagnosticNormalizationOptions
): SimulationRunnerDiagnostic {
  if (typeof diagnostic === "string") {
    return normalizeObjectDiagnostic({
      code: "runner.message",
      message: diagnostic,
      source: "runner",
      severity: "info"
    }, index, options);
  }
  return normalizeObjectDiagnostic(diagnostic, index, options);
}

function normalizeObjectDiagnostic(
  diagnostic: Exclude<SimulationRunnerDiagnosticInput, string>,
  index: number,
  options: SimulationRunnerDiagnosticNormalizationOptions
): SimulationRunnerDiagnostic {
  const message = boundedMessage(diagnostic.message, options.limits.maxRunnerDiagnosticMessageLength);
  const normalized: SimulationRunnerDiagnostic = {
    severity: severityOrDefault(diagnostic.severity),
    code: codeOrDefault(diagnostic.code, index),
    message: message.value,
    source: sourceOrDefault(diagnostic.source, options.runnerMode),
    resourceUsage: resourceUsageWithCounts(diagnostic.resourceUsage, options.counts)
  };
  copyStringFields(normalized, diagnostic);
  if (diagnostic.details || message.truncated) {
    normalized.details = {
      ...(diagnostic.details ?? {}),
      ...(message.truncated ? { messageTruncated: true, originalMessageLength: message.originalLength } : {})
    };
  }
  return normalized;
}

function boundedMessage(value: string, maxLength: number): { value: string; truncated: boolean; originalLength: number } {
  const trimmed = value.trim();
  if (trimmed.length <= maxLength) {
    return {
      value: trimmed || "runner diagnostic",
      truncated: false,
      originalLength: trimmed.length
    };
  }
  return {
    value: trimmed.slice(0, maxLength),
    truncated: true,
    originalLength: trimmed.length
  };
}

function severityOrDefault(value: SimulationRunnerDiagnosticSeverity | undefined): SimulationRunnerDiagnosticSeverity {
  return value ?? "info";
}

function sourceOrDefault(
  value: SimulationRunnerDiagnosticSource | undefined,
  runnerMode: SimulationRuleEngineMode
): SimulationRunnerDiagnosticSource {
  if (value) return value;
  return runnerMode === "worker" ? "worker" : "runner";
}

function codeOrDefault(value: string | undefined, index: number): string {
  const trimmed = value?.trim();
  if (trimmed && /^[A-Za-z0-9_.:-]+$/.test(trimmed) && trimmed.length <= 128) return trimmed;
  return `runner.diagnostic.${index}`;
}

function resourceUsageWithCounts(
  value: SimulationRunnerResourceUsage | undefined,
  counts: SimulationRunnerDiagnosticCounts
): SimulationRunnerResourceUsage {
  return {
    ...finiteUsage(value),
    outputEventCount: counts.events,
    outputMetricCount: counts.metrics,
    outputStatePatchCount: counts.statePatches
  };
}

function finiteUsage(value: SimulationRunnerResourceUsage | undefined): SimulationRunnerResourceUsage {
  return {
    ...(finiteNonNegative(value?.durationMs) !== undefined ? { durationMs: value?.durationMs } : {}),
    ...(finiteNonNegative(value?.cpuMs) !== undefined ? { cpuMs: value?.cpuMs } : {}),
    ...(finiteNonNegative(value?.memoryMb) !== undefined ? { memoryMb: value?.memoryMb } : {})
  };
}

function finiteNonNegative(value: number | undefined): number | undefined {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : undefined;
}

function copyStringFields(
  target: SimulationRunnerDiagnostic,
  source: Exclude<SimulationRunnerDiagnosticInput, string>
): void {
  for (const key of ["rulePackId", "rulePackVersion", "workerVersion", "inputHash", "outputHash"] as const) {
    const value = source[key]?.trim();
    if (value) target[key] = value;
  }
}

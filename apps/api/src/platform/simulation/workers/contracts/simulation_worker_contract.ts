import { createHash } from "node:crypto";
import type {
  SimulationEventInput,
  SimulationMetricInput,
  SimulationObjectStatePatch,
  SimulationRunnerDiagnosticInput,
  SimulationWorkerResultEnvelope,
  SimulationWorkerResultStatus
} from "#shared/simulation";
import type { SimulationTickRunnerOutput } from "../../runtime/simulation_adapters.js";
import { SimulationServiceError } from "../../contracts/simulation_errors.js";

export interface SimulationWorkerResultExpectation {
  jobId?: string;
  runId: string;
  tickIndex: number;
}

export interface NormalizedSimulationWorkerResultEnvelope {
  jobId: string;
  runId: string;
  tickIndex: number;
  status: SimulationWorkerResultStatus;
  workerVersion: string;
  events: SimulationEventInput[];
  metrics: SimulationMetricInput[];
  statePatches: SimulationObjectStatePatch[];
  diagnostics: SimulationRunnerDiagnosticInput[];
  inputHash?: string;
  outputHash: string;
  durationMs?: number;
  completedAt?: string;
}

interface SimulationWorkerResultEnvelopeShape extends Omit<NormalizedSimulationWorkerResultEnvelope, "outputHash"> {
  outputHash?: string;
}

export function normalizeSimulationWorkerResultEnvelope(
  result: SimulationWorkerResultEnvelope,
  expectation: SimulationWorkerResultExpectation
): NormalizedSimulationWorkerResultEnvelope {
  const normalized = normalizeEnvelopeShape(result);
  assertEnvelopeMatchesExpectation(normalized, expectation);
  assertStatusOutputContract(normalized);
  const outputHash = simulationWorkerOutputHash(normalized);
  if (normalized.outputHash && normalized.outputHash !== outputHash) {
    throw new SimulationServiceError("simulation worker output hash mismatch", 409);
  }
  return {
    ...normalized,
    outputHash
  };
}

export function simulationWorkerResultToTickRunnerOutput(
  result: NormalizedSimulationWorkerResultEnvelope
): SimulationTickRunnerOutput {
  return {
    events: result.status === "completed" ? result.events : [],
    metrics: result.status === "completed" ? result.metrics : [],
    statePatches: result.status === "completed" ? result.statePatches : [],
    diagnostics: workerDiagnosticsWithHash(result)
  };
}

export function simulationWorkerOutputHash(result: Pick<
  NormalizedSimulationWorkerResultEnvelope,
  "runId" | "tickIndex" | "status" | "workerVersion" | "inputHash" | "events" | "metrics" | "statePatches"
>): string {
  const payload = {
    events: result.events,
    inputHash: result.inputHash ?? null,
    metrics: result.metrics,
    runId: result.runId,
    statePatches: result.statePatches,
    status: result.status,
    tickIndex: result.tickIndex,
    workerVersion: result.workerVersion
  };
  return `sha256:${createHash("sha256").update(canonicalJson(payload)).digest("hex")}`;
}

function normalizeEnvelopeShape(result: SimulationWorkerResultEnvelope): SimulationWorkerResultEnvelopeShape {
  return {
    jobId: requiredEnvelopeString(result.jobId, "jobId"),
    runId: requiredEnvelopeString(result.runId, "runId"),
    tickIndex: requiredPositiveInteger(result.tickIndex, "tickIndex"),
    status: normalizeWorkerResultStatus(result.status),
    workerVersion: requiredEnvelopeString(result.workerVersion, "workerVersion"),
    events: result.events ?? [],
    metrics: result.metrics ?? [],
    statePatches: result.statePatches ?? [],
    diagnostics: result.diagnostics ?? [],
    ...(result.inputHash ? { inputHash: result.inputHash.trim() } : {}),
    ...(result.outputHash ? { outputHash: result.outputHash.trim() } : {}),
    ...(finiteNonNegative(result.durationMs) !== undefined ? { durationMs: result.durationMs } : {}),
    ...(result.completedAt ? { completedAt: result.completedAt } : {})
  };
}

function assertEnvelopeMatchesExpectation(
  result: SimulationWorkerResultEnvelopeShape,
  expectation: SimulationWorkerResultExpectation
): void {
  if (expectation.jobId && result.jobId !== expectation.jobId) {
    throw new SimulationServiceError("simulation worker result job mismatch", 409);
  }
  if (result.runId !== expectation.runId || result.tickIndex !== expectation.tickIndex) {
    throw new SimulationServiceError("simulation worker result tick mismatch", 409);
  }
}

function assertStatusOutputContract(result: SimulationWorkerResultEnvelopeShape): void {
  if (result.status === "failed" && (result.events.length || result.metrics.length || result.statePatches.length)) {
    throw new SimulationServiceError("failed simulation worker result cannot include ledger output", 409);
  }
}

function workerDiagnosticsWithHash(result: NormalizedSimulationWorkerResultEnvelope): SimulationRunnerDiagnosticInput[] {
  return result.diagnostics.map((diagnostic) => {
    if (typeof diagnostic === "string") {
      return {
        message: diagnostic,
        source: "worker",
        workerVersion: result.workerVersion,
        inputHash: result.inputHash,
        outputHash: result.outputHash,
        resourceUsage: result.durationMs === undefined ? undefined : { durationMs: result.durationMs }
      };
    }
    return {
      ...diagnostic,
      source: diagnostic.source ?? "worker",
      workerVersion: diagnostic.workerVersion ?? result.workerVersion,
      inputHash: diagnostic.inputHash ?? result.inputHash,
      outputHash: diagnostic.outputHash ?? result.outputHash,
      resourceUsage: {
        ...(diagnostic.resourceUsage ?? {}),
        ...(result.durationMs === undefined ? {} : { durationMs: diagnostic.resourceUsage?.durationMs ?? result.durationMs })
      }
    };
  });
}

function requiredEnvelopeString(value: string | undefined, field: string): string {
  const trimmed = value?.trim();
  if (!trimmed) {
    throw new SimulationServiceError(`simulation worker result ${field} is required`, 400);
  }
  return trimmed;
}

function requiredPositiveInteger(value: number, field: string): number {
  if (!Number.isInteger(value) || value <= 0) {
    throw new SimulationServiceError(`simulation worker result ${field} must be a positive integer`, 400);
  }
  return value;
}

function normalizeWorkerResultStatus(value: SimulationWorkerResultStatus): SimulationWorkerResultStatus {
  if (value === "completed" || value === "failed") return value;
  throw new SimulationServiceError("simulation worker result status is invalid", 400);
}

function finiteNonNegative(value: number | undefined): number | undefined {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : undefined;
}

function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  const record = value as Record<string, unknown>;
  const entries = Object.keys(record)
    .filter((key) => record[key] !== undefined)
    .sort()
    .map((key) => `${JSON.stringify(key)}:${canonicalJson(record[key])}`);
  return `{${entries.join(",")}}`;
}

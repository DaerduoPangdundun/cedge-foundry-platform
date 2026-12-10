import type { SimulationWorkerResultEnvelope } from "#shared/simulation";
import {
  normalizeSimulationWorkerResultEnvelope,
  type NormalizedSimulationWorkerResultEnvelope,
  type SimulationWorkerResultExpectation
} from "../contracts/simulation_worker_contract.js";
import { SimulationServiceError } from "../../contracts/simulation_errors.js";

export interface SimulationWorkerCallbackRouteParams {
  jobId: string;
  runId: string;
  tickIndex: number | string;
}

export interface SimulationWorkerCallbackRequestInput {
  actor?: string;
  body: SimulationWorkerResultEnvelope;
  leaseOwner?: string;
  leaseToken?: string;
  params: SimulationWorkerCallbackRouteParams;
  receivedAt: string;
}

export interface NormalizedSimulationWorkerCallbackRequest {
  actor?: string;
  expectation: SimulationWorkerResultExpectation;
  leaseOwner?: string;
  leaseToken?: string;
  receivedAt: string;
  result: NormalizedSimulationWorkerResultEnvelope;
}

export function normalizeSimulationWorkerCallbackRequest(
  input: SimulationWorkerCallbackRequestInput
): NormalizedSimulationWorkerCallbackRequest {
  const expectation = callbackExpectationFromRouteParams(input.params);
  return {
    ...(optionalText(input.actor) ? { actor: optionalText(input.actor) } : {}),
    expectation,
    ...(optionalText(input.leaseOwner) ? { leaseOwner: optionalText(input.leaseOwner) } : {}),
    ...(optionalText(input.leaseToken) ? { leaseToken: optionalText(input.leaseToken) } : {}),
    receivedAt: requiredText(input.receivedAt, "receivedAt"),
    result: normalizeSimulationWorkerResultEnvelope(input.body, expectation)
  };
}

export function callbackExpectationFromRouteParams(
  params: SimulationWorkerCallbackRouteParams
): SimulationWorkerResultExpectation {
  return {
    jobId: requiredText(params.jobId, "jobId"),
    runId: requiredText(params.runId, "runId"),
    tickIndex: requiredPositiveInteger(params.tickIndex, "tickIndex")
  };
}

function requiredPositiveInteger(value: number | string, field: string): number {
  const parsed = typeof value === "number" ? value : Number(value);
  if (!Number.isInteger(parsed) || parsed <= 0) {
    throw new SimulationServiceError(`simulation worker callback ${field} must be a positive integer`, 400);
  }
  return parsed;
}

function requiredText(value: string, field: string): string {
  const text = value.trim();
  if (!text) throw new SimulationServiceError(`simulation worker callback ${field} is required`, 400);
  return text;
}

function optionalText(value: string | undefined): string | undefined {
  return value?.trim() || undefined;
}

import type {
  LogicBlockDefinition,
  LogicFunctionDefinition,
  LogicFunctionRunRequest,
  LogicIdentityResolutionConfiguration,
  LogicIdentityResolutionSignalConfiguration
} from "#shared/logic";
import type {
  PlatformObjectRecord,
  PlatformObjectSetAccessRequest,
  PlatformObjectSetPrincipal
} from "#shared/objects";
import type { PlatformObjectService } from "../../../core/runtime/platform_runtime_services.js";
import { resolveLogicValueRef } from "../models/platform_logic_block_input_model.js";
import { LogicServiceError } from "../models/platform_logic_errors.js";
import { readLogicObjectQueryRecords } from "../support/platform_logic_object_query_reader.js";
import type { PlatformTenantScope } from "../../tenancy/platform_tenant_scope.js";
import { logicObjectReadAccess } from "../access/platform_logic_object_access.js";

interface IdentityResolutionRuntime {
  objects?: PlatformObjectService;
  signal?: AbortSignal;
  tenant?: PlatformTenantScope;
  principal?: PlatformObjectSetPrincipal;
  objectAccess?: PlatformObjectSetAccessRequest;
}

interface ResolvedSignal {
  configuration: LogicIdentityResolutionSignalConfiguration;
  normalizedSource: string;
}

interface RankedCandidate {
  objectTypeId: string;
  objectId: string;
  displayName?: string;
  score: number;
  matchedSignals: Array<{
    signalId: string;
    label: string;
    targetPropertyId: string;
    normalizer: string;
    weight: number;
  }>;
}

export async function createIdentityResolutionOutput(
  block: LogicBlockDefinition,
  definition: LogicFunctionDefinition,
  request: LogicFunctionRunRequest,
  executionContext: Record<string, unknown>,
  runtime: IdentityResolutionRuntime
): Promise<Record<string, unknown>> {
  const configuration = block.identityResolution;
  if (!configuration) throw new LogicServiceError("Identity resolution configuration is required.", 400);
  if (!runtime.objects) throw new LogicServiceError("Identity resolution requires the Ontology object service.", 503);
  const projectId = definition.projectBinding?.projectId?.trim();
  if (!projectId) throw new LogicServiceError("Identity resolution requires a project-bound Function.", 400);
  const actor = request.actor?.trim();
  if (!actor) throw new LogicServiceError("Identity resolution requires an authenticated actor.", 401);
  validateRuntimeConfiguration(configuration, definition);
  const resolvedSignals = configuration.signals.flatMap((signal) => {
    const raw = resolveLogicValueRef(executionContext, signal.sourceRef)
      ?? resolveLogicValueRef(request.input, signal.sourceRef);
    const normalizedSource = normalizeIdentityValue(raw, signal.normalizer);
    return normalizedSource ? [{ configuration: signal, normalizedSource }] : [];
  });
  if (!resolvedSignals.length) {
    return identityResolutionResult(configuration, "needs_review", [], ["No configured identity signal contained a usable value."]);
  }
  throwIfAborted(runtime.signal);
  const access = logicObjectReadAccess(definition, request, runtime);
  const read = await readLogicObjectQueryRecords(
    runtime.objects,
    { objectTypeId: configuration.objectTypeId, projectId, scope: "project" },
    access,
    configuration.scanLimit,
    runtime.signal
  );
  if (!read.ok) throw new LogicServiceError(read.message, read.code.includes("limit") ? 422 : 503);
  const candidates = read.records
    .map((record) => rankCandidate(record, resolvedSignals))
    .filter((candidate) => candidate.score >= configuration.candidateMinimumScore)
    .sort((left, right) => right.score - left.score || left.objectId.localeCompare(right.objectId))
    .slice(0, configuration.maxCandidates);
  const top = candidates[0];
  const runnerUp = candidates[1];
  if (!top) {
    return identityResolutionResult(configuration, "needs_review", [], ["No governed object reached the configured candidate threshold."]);
  }
  const uniqueMargin = top.score - (runnerUp?.score ?? 0);
  const matched = top.score >= configuration.matchedMinimumScore
    && top.matchedSignals.length >= configuration.minimumMatchedSignals
    && (!runnerUp || uniqueMargin >= configuration.uniqueMatchMargin);
  return identityResolutionResult(
    configuration,
    matched ? "matched" : "candidate",
    candidates,
    matched
      ? ["The leading candidate satisfied score, signal-count, and uniqueness thresholds."]
      : [runnerUp && uniqueMargin < configuration.uniqueMatchMargin
          ? "The leading candidates are too close for automatic identity resolution."
          : "The leading candidate requires staff review under the configured thresholds."]
  );
}

function rankCandidate(record: PlatformObjectRecord, signals: ResolvedSignal[]): RankedCandidate {
  const totalWeight = signals.reduce((sum, signal) => sum + signal.configuration.weight, 0);
  const matchedSignals = signals.flatMap(({ configuration, normalizedSource }) => {
    const normalizedTarget = normalizeIdentityValue(record.properties[configuration.targetPropertyId], configuration.normalizer);
    if (!normalizedTarget || normalizedTarget !== normalizedSource) return [];
    return [{
      signalId: configuration.id,
      label: configuration.label?.trim() || configuration.id,
      targetPropertyId: configuration.targetPropertyId,
      normalizer: configuration.normalizer,
      weight: configuration.weight
    }];
  });
  const matchedWeight = matchedSignals.reduce((sum, signal) => sum + signal.weight, 0);
  return {
    objectTypeId: record.objectTypeId,
    objectId: record.objectId,
    ...(record.displayName ? { displayName: record.displayName } : {}),
    score: roundScore(totalWeight ? matchedWeight / totalWeight : 0),
    matchedSignals
  };
}

function identityResolutionResult(
  configuration: LogicIdentityResolutionConfiguration,
  status: "matched" | "candidate" | "needs_review",
  candidates: RankedCandidate[],
  reasons: string[]
): Record<string, unknown> {
  return {
    status,
    objectTypeId: configuration.objectTypeId,
    confidence: candidates[0]?.score ?? 0,
    selectedObject: status === "matched" ? candidates[0] : null,
    candidates,
    reasons,
    governance: {
      autoWriteAllowed: false,
      humanReviewRequired: status !== "matched",
      evaluatedCandidateCount: candidates.length,
      configuredSignalCount: configuration.signals.length,
      rawSignalValuesIncluded: false
    }
  };
}

function validateRuntimeConfiguration(
  configuration: LogicIdentityResolutionConfiguration,
  definition: LogicFunctionDefinition
): void {
  if (!configuration.objectTypeId.trim() || !definition.ontologyBinding.objectTypeIds.includes(configuration.objectTypeId)) {
    throw new LogicServiceError("Identity resolution object type is not declared by the Function ontology binding.", 400);
  }
  if (!configuration.signals.length) throw new LogicServiceError("Identity resolution requires at least one signal.", 400);
}

function normalizeIdentityValue(value: unknown, normalizer: LogicIdentityResolutionSignalConfiguration["normalizer"]): string {
  if (value === null || value === undefined) return "";
  const text = String(value).trim();
  if (!text) return "";
  if (normalizer === "digits") return text.replace(/\D/g, "");
  if (normalizer === "trim_lowercase" || normalizer === "email") return text.toLocaleLowerCase("en-US");
  return text;
}

function roundScore(value: number): number {
  return Math.round(value * 1_000_000) / 1_000_000;
}

function throwIfAborted(signal: AbortSignal | undefined): void {
  if (!signal?.aborted) return;
  throw signal.reason instanceof Error ? signal.reason : new Error("logic execution aborted");
}

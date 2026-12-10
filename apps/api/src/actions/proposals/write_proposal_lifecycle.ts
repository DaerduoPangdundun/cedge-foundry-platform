import { createHash } from "node:crypto";
import type {
  WriteDecisionReviewRecord,
  WriteDecisionReviewRequest,
  WriteOutcomeObservationMetric,
  WriteOutcomeObservationRecord,
  WriteOutcomeObservationRequest,
  WriteProposalRecord,
  WriteShadowExecutionRecord,
  WriteShadowExecutionRequest
} from "#shared/actions";
import type { PlatformWriteProposalService } from "../../core/runtime/platform_runtime_services.js";
import type { ResolvedPlatformTenantScope } from "../../platform/tenancy/platform_tenant_scope.js";
import { HttpRouteError } from "../../http/route_helpers.js";
import type { PlatformWriteProposalServicesOptions } from "./write_proposal_service.js";

type ProposalScope = Parameters<PlatformWriteProposalService["list"]>[1] | undefined;
type ActionWriteTenantScope = {
  organizationId?: string;
  spaceId?: string;
};

const SHA256_DIGEST = /^sha256:[a-f0-9]{64}$/;
const OUTCOME_SOURCE_KINDS = new Set(["ontology_object_version", "dataset_release", "external_record"]);
const OUTCOME_SOURCE_VERIFICATIONS = new Set(["platform_verified", "signer_attested"]);
const DECISION_REVIEW_ASSESSMENTS = new Set(["confirmed", "partially_confirmed", "not_confirmed", "inconclusive"]);

export function buildShadowExecutionRecord(
  proposal: WriteProposalRecord,
  actor: string,
  request: WriteShadowExecutionRequest
): WriteShadowExecutionRecord {
  const approvedAt = proposal.approvedAt;
  const approvedBy = proposal.approvedBy;
  if (!approvedAt || !approvedBy) {
    throw new HttpRouteError("proposal approval evidence is required for shadow execution", 409);
  }
  const rationale = request.rationale?.trim();
  const expectedChanges = proposal.actions.map((action) => ({
    actionId: action.id,
    label: action.label,
    target: action.target,
    ...(action.payloadPreview !== undefined ? { payloadPreview: action.payloadPreview } : {})
  }));
  const digestPayload = {
    proposalId: proposal.proposalId,
    projectId: proposal.projectId ?? "",
    resourceId: proposal.resourceId ?? "",
    resourceType: proposal.resourceType ?? "",
    actionTypeId: proposal.actionTypeId ?? proposal.operation,
    actionTypeVersion: proposal.actionTypeVersion ?? "",
    approvedAt,
    approvedBy,
    simulationEvidence: proposal.simulationEvidence ?? null,
    ...(proposal.logicEvidence ? { logicEvidence: proposal.logicEvidence } : {}),
    expectedChanges,
    rationale: rationale ?? ""
  };
  const inputDigest = `sha256:${createHash("sha256").update(canonicalJson(digestPayload)).digest("hex")}`;
  return {
    shadowExecutionId: `shadow-${createHash("sha256").update(`${proposal.proposalId}:${inputDigest}`).digest("hex").slice(0, 32)}`,
    proposalId: proposal.proposalId,
    mode: "shadow",
    status: "completed",
    recordedAt: new Date().toISOString(),
    recordedBy: actor,
    inputDigest,
    ...(proposal.actionTypeId ? { actionTypeId: proposal.actionTypeId } : {}),
    ...(proposal.actionTypeVersion ? { actionTypeVersion: proposal.actionTypeVersion } : {}),
    ...(proposal.simulationEvidence?.candidateRunId ? { candidateRunId: proposal.simulationEvidence.candidateRunId } : {}),
    ...(proposal.simulationEvidence?.baselineRunId ? { baselineRunId: proposal.simulationEvidence.baselineRunId } : {}),
    eventIds: [...(proposal.simulationEvidence?.eventIds ?? [])].sort(),
    expectedChanges,
    ...(rationale ? { rationale } : {}),
    approval: { approvedAt, approvedBy },
    externalWriteSubmitted: false,
    externalWriteReason: "Shadow execution records expected changes only; no external production mutation was submitted.",
    actualOutcomeStatus: "not_observed"
  };
}

export function buildOutcomeObservationRecord(
  proposal: WriteProposalRecord,
  actor: string,
  request: WriteOutcomeObservationRequest,
  verifiedSource: WriteOutcomeObservationRecord["source"]
): WriteOutcomeObservationRecord {
  const shadowExecution = proposal.shadowExecution!;
  const observedAt = normalizedPastTimestamp(request.observedAt, "observedAt");
  const measurementBasis = requiredText(request.measurementBasis, "measurementBasis");
  const sourceId = requiredText(request.source?.sourceId, "source.sourceId");
  const sourceVersion = requiredText(request.source?.sourceVersion, "source.sourceVersion");
  const evidenceDigest = request.source?.evidenceDigest?.trim().toLowerCase();
  if (!SHA256_DIGEST.test(evidenceDigest ?? "")) {
    throw new HttpRouteError("source.evidenceDigest must be a sha256 digest", 400);
  }
  if (!OUTCOME_SOURCE_KINDS.has(request.source?.kind)) {
    throw new HttpRouteError("outcome source kind must be an authoritative object version, dataset release, or external record", 400);
  }
  if (!OUTCOME_SOURCE_VERIFICATIONS.has(verifiedSource.verification)) {
    throw new HttpRouteError("source.verification is required", 400);
  }
  const simulationIds = new Set([
    proposal.simulationEvidence?.candidateRunId,
    proposal.simulationEvidence?.baselineRunId,
    shadowExecution.candidateRunId,
    shadowExecution.baselineRunId
  ].filter((value): value is string => Boolean(value)));
  if (simulationIds.has(sourceId) || /^simulation(?::|\/)/i.test(sourceId)) {
    throw new HttpRouteError("simulation runs cannot be recorded as authoritative actual outcomes", 409);
  }
  const metrics = normalizedOutcomeMetrics(request.metrics);
  const supersedesObservationId = request.supersedesObservationId?.trim();
  if (supersedesObservationId) {
    const superseded = proposal.outcomeObservations?.find((candidate) => candidate.observationId === supersedesObservationId);
    if (!superseded) throw new HttpRouteError("superseded outcome observation does not exist on this proposal", 409);
  }
  const source = {
    kind: verifiedSource.kind,
    sourceId,
    sourceVersion,
    evidenceDigest: evidenceDigest!,
    verification: verifiedSource.verification
  };
  const digestPayload = {
    proposalId: proposal.proposalId,
    shadowExecutionId: shadowExecution.shadowExecutionId,
    observedAt,
    measurementBasis,
    source,
    metrics,
    supersedesObservationId: supersedesObservationId ?? "",
    recordedBy: actor
  };
  const inputDigest = `sha256:${createHash("sha256").update(canonicalJson(digestPayload)).digest("hex")}`;
  return {
    observationId: `outcome-${createHash("sha256").update(`${proposal.proposalId}:${inputDigest}`).digest("hex").slice(0, 32)}`,
    proposalId: proposal.proposalId,
    shadowExecutionId: shadowExecution.shadowExecutionId,
    status: "observed",
    observedAt,
    recordedAt: new Date().toISOString(),
    recordedBy: actor,
    measurementBasis,
    source,
    metrics,
    ...(supersedesObservationId ? { supersedesObservationId } : {}),
    inputDigest,
    simulationDerived: false,
    actualOutcomeStatus: "observed"
  };
}

export async function verifiedOutcomeSource(
  proposal: WriteProposalRecord,
  request: WriteOutcomeObservationRequest,
  scope: ProposalScope,
  options: PlatformWriteProposalServicesOptions
): Promise<WriteOutcomeObservationRecord["source"]> {
  const requested = request.source;
  if (requested.verification === "signer_attested") {
    return { ...requested, verification: "signer_attested" };
  }
  if (requested.verification !== "request_platform_verification") {
    throw new HttpRouteError("platform verification cannot be self-asserted; request trusted evidence resolution instead", 400);
  }
  if (requested.kind === "external_record") {
    throw new HttpRouteError("external outcome records cannot be platform verified; signer attestation is required", 409);
  }
  if (!options.outcomeEvidenceVerifier) {
    throw new HttpRouteError("trusted outcome evidence resolver is unavailable", 503);
  }
  const verified = await options.outcomeEvidenceVerifier({
    proposal,
    observedAt: request.observedAt,
    source: requested,
    scope
  });
  if (
    verified.verification !== "platform_verified"
    || verified.kind !== requested.kind
    || verified.sourceId !== requested.sourceId.trim()
    || verified.sourceVersion !== requested.sourceVersion.trim()
    || verified.evidenceDigest.toLowerCase() !== requested.evidenceDigest.trim().toLowerCase()
  ) {
    throw new HttpRouteError("trusted outcome evidence resolver returned a mismatched verification", 409);
  }
  return verified;
}

export function buildDecisionReviewRecord(
  proposal: WriteProposalRecord,
  actor: string,
  request: WriteDecisionReviewRequest
): WriteDecisionReviewRecord {
  const shadowExecution = proposal.shadowExecution!;
  const observationIds = [...new Set((request.observationIds ?? []).map((value) => value.trim()).filter(Boolean))].sort();
  if (!observationIds.length) throw new HttpRouteError("decision review requires at least one outcome observation", 400);
  if (!DECISION_REVIEW_ASSESSMENTS.has(request.assessment)) throw new HttpRouteError("invalid decision review assessment", 400);
  const observations = observationIds.map((observationId) => {
    const observation = proposal.outcomeObservations?.find((candidate) => candidate.observationId === observationId);
    if (!observation) throw new HttpRouteError(`outcome observation does not exist on this proposal: ${observationId}`, 409);
    return observation;
  });
  if (
    samePrincipal(proposal.requestedBy, actor)
    || samePrincipal(proposal.approvedBy, actor)
    || samePrincipal(shadowExecution.recordedBy, actor)
    || observations.some((observation) => samePrincipal(observation.recordedBy, actor))
  ) {
    throw new HttpRouteError("decision reviewer must be independent from the proposal requester, approver, shadow recorder, and outcome observation signer", 403);
  }
  const findings = (request.findings ?? []).map((finding, index) => requiredText(finding, `findings[${index}]`));
  if (!findings.length) throw new HttpRouteError("decision review requires at least one finding", 400);
  const rationale = requiredText(request.rationale, "rationale");
  const reviewedAt = new Date().toISOString();
  const digestPayload = {
    proposalId: proposal.proposalId,
    shadowExecutionId: shadowExecution.shadowExecutionId,
    observationIds,
    observationDigests: observations.map((observation) => observation.inputDigest),
    assessment: request.assessment,
    findings,
    rationale,
    reviewedBy: actor
  };
  const inputDigest = `sha256:${createHash("sha256").update(canonicalJson(digestPayload)).digest("hex")}`;
  return {
    reviewId: `review-${createHash("sha256").update(`${proposal.proposalId}:${inputDigest}`).digest("hex").slice(0, 32)}`,
    proposalId: proposal.proposalId,
    shadowExecutionId: shadowExecution.shadowExecutionId,
    observationIds,
    assessment: request.assessment,
    findings,
    rationale,
    reviewedAt,
    reviewedBy: actor,
    inputDigest,
    independentReview: true,
    actualOutcomeStatus: "reviewed"
  };
}

export function requiredActionWriteTenantScope<T extends ActionWriteTenantScope>(
  scope: T | undefined
): T & ResolvedPlatformTenantScope {
  const organizationId = scope?.organizationId?.trim();
  const spaceId = scope?.spaceId?.trim();
  if (!organizationId || !spaceId) {
    throw new HttpRouteError("governed write tenant context is required", 400);
  }
  return {
    ...(scope ?? {} as T),
    organizationId,
    spaceId
  };
}

function normalizedOutcomeMetrics(metrics: WriteOutcomeObservationMetric[] | undefined): WriteOutcomeObservationMetric[] {
  if (!Array.isArray(metrics) || !metrics.length) throw new HttpRouteError("at least one observed metric is required", 400);
  const seen = new Set<string>();
  return metrics.map((metric, index) => {
    const metricId = requiredText(metric?.metricId, `metrics[${index}].metricId`);
    if (seen.has(metricId)) throw new HttpRouteError(`duplicate observed metric: ${metricId}`, 400);
    seen.add(metricId);
    const semantics = requiredText(metric?.semantics, `metrics[${index}].semantics`);
    if (!["number", "string", "boolean"].includes(typeof metric?.value) || (typeof metric.value === "number" && !Number.isFinite(metric.value))) {
      throw new HttpRouteError(`metrics[${index}].value must be a finite number, string, or boolean`, 400);
    }
    const unit = metric.unit?.trim();
    return { metricId, semantics, value: metric.value, ...(unit ? { unit } : {}) };
  }).sort((left, right) => left.metricId.localeCompare(right.metricId));
}

function normalizedPastTimestamp(value: string | undefined, field: string): string {
  const normalized = requiredText(value, field);
  const timestamp = new Date(normalized);
  if (Number.isNaN(timestamp.getTime())) throw new HttpRouteError(`${field} must be an ISO-8601 timestamp`, 400);
  if (timestamp.getTime() > Date.now() + 5 * 60 * 1000) throw new HttpRouteError(`${field} cannot be in the future`, 400);
  return timestamp.toISOString();
}

function requiredText(value: string | undefined, field: string): string {
  const normalized = value?.trim();
  if (!normalized) throw new HttpRouteError(`${field} is required`, 400);
  return normalized;
}

export function samePrincipal(left: string | undefined, right: string | undefined): boolean {
  return Boolean(left?.trim() && right?.trim() && left.trim().toLocaleLowerCase() === right.trim().toLocaleLowerCase());
}

function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map((item) => canonicalJson(item)).join(",")}]`;
  return `{${Object.entries(value as Record<string, unknown>)
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([key, item]) => `${JSON.stringify(key)}:${canonicalJson(item)}`)
    .join(",")}}`;
}

import { createHash } from "node:crypto";

export interface CommunicationEvidencePolicy {
  policyId: string;
  retentionPolicyId: string;
  collectionAuthority: string;
  residency: string;
}

export interface CommunicationEvidenceEnvelopeInput {
  sourceSystemId: string;
  sourceScopeId: string;
  sourceRecordId: string;
  sourceVersion: string;
  sourceUri: string;
  capturedAt: string;
  content: unknown;
  policy: CommunicationEvidencePolicy;
}

export interface CommunicationEvidenceEnvelope {
  evidenceId: string;
  evidenceVersion: string;
  evidenceContentSha256: string;
  evidenceSourceUri: string;
  evidenceCapturedAt: string;
  evidencePolicyId: string;
  evidenceRetentionPolicyId: string;
  evidenceCollectionAuthority: string;
  evidenceResidency: string;
  evidenceImmutable: true;
}

/**
 * Creates a provider-neutral, version-specific evidence identity. The digest is
 * calculated from canonical content so connectors can prove that a proposal
 * still points at the exact message or transcript version originally reviewed.
 */
export function createCommunicationEvidenceEnvelope(
  input: CommunicationEvidenceEnvelopeInput
): CommunicationEvidenceEnvelope {
  const contentDigest = sha256(canonicalJson(input.content));
  const evidenceDigest = sha256(canonicalJson({
    sourceSystemId: required(input.sourceSystemId, "sourceSystemId"),
    sourceScopeId: required(input.sourceScopeId, "sourceScopeId"),
    sourceRecordId: required(input.sourceRecordId, "sourceRecordId"),
    sourceVersion: required(input.sourceVersion, "sourceVersion"),
    sourceUri: governedSourceUri(input.sourceUri),
    contentDigest
  }));
  const policy = validatedCommunicationEvidencePolicy(input.policy);
  return {
    evidenceId: `communication-evidence-${evidenceDigest.slice(0, 32)}`,
    evidenceVersion: input.sourceVersion.trim(),
    evidenceContentSha256: contentDigest,
    evidenceSourceUri: governedSourceUri(input.sourceUri),
    evidenceCapturedAt: isoTimestamp(input.capturedAt, "capturedAt"),
    evidencePolicyId: policy.policyId,
    evidenceRetentionPolicyId: policy.retentionPolicyId,
    evidenceCollectionAuthority: policy.collectionAuthority,
    evidenceResidency: policy.residency,
    evidenceImmutable: true
  };
}

export function communicationEvidencePolicyBlockers(
  policy: Partial<CommunicationEvidencePolicy> | undefined
): string[] {
  return [
    ...(!clean(policy?.policyId) ? ["Communication evidence policyId is required."] : []),
    ...(!clean(policy?.retentionPolicyId) ? ["Communication evidence retentionPolicyId is required."] : []),
    ...(!clean(policy?.collectionAuthority) ? ["Communication evidence collectionAuthority is required."] : []),
    ...(!clean(policy?.residency) ? ["Communication evidence residency is required."] : [])
  ];
}

export function validatedCommunicationEvidencePolicy(
  policy: Partial<CommunicationEvidencePolicy> | undefined
): CommunicationEvidencePolicy {
  const blockers = communicationEvidencePolicyBlockers(policy);
  if (blockers.length) throw new Error(blockers.join(" "));
  return {
    policyId: policy!.policyId!.trim(),
    retentionPolicyId: policy!.retentionPolicyId!.trim(),
    collectionAuthority: policy!.collectionAuthority!.trim(),
    residency: policy!.residency!.trim()
  };
}

function canonicalJson(value: unknown): string {
  return JSON.stringify(canonicalValue(value));
}

function canonicalValue(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonicalValue);
  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>)
        .sort(([left], [right]) => left.localeCompare(right))
        .map(([key, item]) => [key, canonicalValue(item)])
    );
  }
  return value;
}

function sha256(value: string): string {
  return createHash("sha256").update(value, "utf8").digest("hex");
}

function governedSourceUri(value: string): string {
  const selected = required(value, "sourceUri");
  const url = new URL(selected);
  if (url.protocol !== "https:") throw new Error("Communication evidence sourceUri must use HTTPS.");
  url.username = "";
  url.password = "";
  return url.toString();
}

function isoTimestamp(value: string, field: string): string {
  const selected = required(value, field);
  const parsed = new Date(selected);
  if (!Number.isFinite(parsed.getTime())) throw new Error(`Communication evidence ${field} must be an ISO timestamp.`);
  return parsed.toISOString();
}

function required(value: string, field: string): string {
  const selected = value?.trim();
  if (!selected) throw new Error(`Communication evidence ${field} is required.`);
  return selected;
}

function clean(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

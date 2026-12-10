import { createHash } from "node:crypto";
import type {
  PipelineEventReplaySourceDeclaration,
  PipelineEventReplaySourceLifecycleAction,
  PipelineEventReplaySourceRegistration,
  PipelineLocalOutputRecord
} from "#shared/pipeline";

export interface PipelineEventReplaySourceScope {
  projectId: string;
  resourceId: string;
  outputId: string;
  outputCreatedAt: string;
}

export interface PipelineEventReplaySourceContractEvidence {
  onboardingValidated: boolean;
  licencePolicyValidated: boolean;
  retentionPolicyValidated: boolean;
  declarationDigest: string;
  contractDigest: string;
  blockers: string[];
}

export function pipelineEventReplayDeclarationDigest(
  declaration: PipelineEventReplaySourceDeclaration
): string {
  return sha256(declaration);
}

export function pipelineEventReplayContractDigest(
  scope: PipelineEventReplaySourceScope,
  declaration: PipelineEventReplaySourceDeclaration
): string {
  return sha256({ scope, declaration });
}

export function appendEventReplayRegistrationHistory(
  history: PipelineEventReplaySourceRegistration[] | undefined,
  current: PipelineEventReplaySourceRegistration | undefined,
  next: PipelineEventReplaySourceRegistration
): PipelineEventReplaySourceRegistration[] {
  const records = [...(history ?? [])];
  if (current && !records.some((record) => record.registeredAt === current.registeredAt && record.contractDigest === current.contractDigest)) {
    records.push(current);
  }
  records.push(next);
  return records;
}

export function registerPipelineEventReplaySource(
  scope: PipelineEventReplaySourceScope,
  declaration: PipelineEventReplaySourceDeclaration,
  actor: string,
  registeredAt: string,
  lifecycle?: {
    action: PipelineEventReplaySourceLifecycleAction;
    approvalId: string;
    approvedAt: string;
    approvedBy: string;
    predecessorContractDigest?: string;
  }
): PipelineEventReplaySourceRegistration {
  return {
    version: 1,
    ...scope,
    declarationDigest: pipelineEventReplayDeclarationDigest(declaration),
    contractDigest: pipelineEventReplayContractDigest(scope, declaration),
    registeredAt,
    registeredBy: actor,
    ...(lifecycle ? {
      lifecycleAction: lifecycle.action,
      lifecycleStatus: lifecycle.action === "revoke" ? "revoked" : "active",
      approvalId: lifecycle.approvalId,
      approvedAt: lifecycle.approvedAt,
      approvedBy: lifecycle.approvedBy,
      ...(lifecycle.predecessorContractDigest
        ? { predecessorContractDigest: lifecycle.predecessorContractDigest }
        : {})
    } : {})
  };
}

export function evaluatePipelineEventReplaySourceContract(input: {
  scope: PipelineEventReplaySourceScope;
  declaration: PipelineEventReplaySourceDeclaration;
  registration?: PipelineEventReplaySourceRegistration;
  evaluatedAt: string;
  requestedAt?: string;
}): PipelineEventReplaySourceContractEvidence {
  const declarationDigest = pipelineEventReplayDeclarationDigest(input.declaration);
  const contractDigest = pipelineEventReplayContractDigest(input.scope, input.declaration);
  const blockers: string[] = [];
  const registration = input.registration;
  const onboardingValidated = Boolean(
    registration &&
    registration.version === 1 &&
    registration.projectId === input.scope.projectId &&
    registration.resourceId === input.scope.resourceId &&
    registration.outputId === input.scope.outputId &&
    registration.outputCreatedAt === input.scope.outputCreatedAt &&
    registration.declarationDigest === declarationDigest &&
    registration.contractDigest === contractDigest &&
    registration.lifecycleStatus !== "revoked" &&
    registration.registeredBy.trim() &&
    Number.isFinite(Date.parse(registration.registeredAt))
  );
  if (!onboardingValidated) blockers.push("event_replay_source_not_onboarded");

  const licence = input.declaration.sourceContract?.licence;
  const evaluatedAtMs = Date.parse(input.evaluatedAt);
  const requestedAtMs = input.requestedAt ? Date.parse(input.requestedAt) : evaluatedAtMs;
  const validFromMs = Date.parse(licence?.validFrom ?? "");
  const validUntilMs = Date.parse(licence?.validUntil ?? "");
  const validityMode = licence?.validityMode ?? "fixed_term";
  const validityValidated = validityMode === "perpetual"
    ? !licence?.validUntil?.trim()
    : validityMode === "fixed_term" && Number.isFinite(validUntilMs) &&
      validUntilMs >= requestedAtMs && validUntilMs >= evaluatedAtMs;
  const licencePolicyValidated = Boolean(
    input.declaration.sourceContract?.version === 1 &&
    licence?.policyId.trim() &&
    licence?.grantId.trim() &&
    input.declaration.allowedUse === "operational_replay" &&
    Number.isFinite(validFromMs) &&
    Number.isFinite(evaluatedAtMs) &&
    Number.isFinite(requestedAtMs) &&
    validFromMs <= requestedAtMs &&
    validFromMs <= evaluatedAtMs &&
    validityValidated
  );
  if (!licencePolicyValidated) blockers.push("operational_replay_licence_evidence_invalid");

  const retention = input.declaration.sourceContract?.retention;
  const retentionPolicyValidated = Boolean(
    retention?.policyId.trim() &&
    ["append_only", "compacted_with_replay_guarantee"].includes(retention?.mode ?? "") &&
    retention?.retentionStartColumnKey.trim() &&
    Number.isInteger(retention?.minimumRetentionDays) &&
    (retention?.minimumRetentionDays ?? 0) > 0
  );
  if (!retentionPolicyValidated) blockers.push("event_replay_retention_policy_invalid");
  return {
    onboardingValidated,
    licencePolicyValidated,
    retentionPolicyValidated,
    declarationDigest,
    contractDigest,
    blockers
  };
}

export function preserveRegisteredEventReplaySources(
  persisted: PipelineLocalOutputRecord[],
  candidate: PipelineLocalOutputRecord[]
): PipelineLocalOutputRecord[] {
  const persistedById = new Map(persisted.map((output) => [output.id, output]));
  return candidate.map((output) => {
    const existing = persistedById.get(output.id);
    const declaration = output.governance?.eventReplay;
    const existingDeclaration = existing?.governance?.eventReplay;
    const existingRegistration = existing?.governance?.eventReplayRegistration;
    const existingHistory = existing?.governance?.eventReplayRegistrationHistory;
    const sameDeclaration = Boolean(
      declaration && existingDeclaration &&
      pipelineEventReplayDeclarationDigest(declaration) === pipelineEventReplayDeclarationDigest(existingDeclaration)
    );
    const governance = output.governance;
    if (!governance) return output;
    return {
      ...output,
      governance: {
        ...governance,
        ...(sameDeclaration && existingRegistration
          ? {
              eventReplayRegistration: existingRegistration,
              ...(existingHistory ? { eventReplayRegistrationHistory: existingHistory } : {})
            }
          : {
              eventReplayRegistration: undefined,
              eventReplayRegistrationHistory: existingHistory
            })
      }
    };
  });
}

function sha256(value: unknown): string {
  return createHash("sha256").update(canonicalJson(value)).digest("hex");
}

function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  if (value && typeof value === "object") {
    const record = value as Record<string, unknown>;
    return `{${Object.keys(record).sort().map((key) => `${JSON.stringify(key)}:${canonicalJson(record[key])}`).join(",")}}`;
  }
  return JSON.stringify(value) ?? "null";
}

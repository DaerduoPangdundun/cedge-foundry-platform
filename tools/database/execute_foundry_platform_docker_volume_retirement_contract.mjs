import {
  DOCKER_VOLUME_RETIREMENT_PLAN_SCHEMA,
  PROTECTED_FOUNDRY_VOLUME_NAMES,
  assertExternalRetirementCandidate,
  dockerVolumeCandidateFingerprint,
  dockerVolumeRetirementSha256
} from "./platform_docker_volume_retirement_contract.mjs";
import { isAbsolute } from "node:path";

const SHA256 = /^[a-f0-9]{64}$/u;
const VOLUME_NAME = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,254}$/u;
const SAFE_EVIDENCE_TEXT = /^[^\0\r\n]{1,1000}$/u;
const COMPOSE_SERVICE = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,127}$/u;
const IMMUTABLE_IMAGE_DIGEST = /^[^\s@]+@sha256:[a-f0-9]{64}$/u;
export const MAX_RETIREMENT_PLAN_AGE_HOURS = 24;
export const MAX_RETIREMENT_PLAN_FUTURE_SKEW_MS = 5 * 60 * 1000;
export const MAX_RETIREMENT_EVIDENCE_AGE_DAYS = 30;
export const DOCKER_VOLUME_RETIREMENT_EVIDENCE_SCHEMA = "foundry-platform-docker-volume-retirement-evidence/v4";

function nextValue(args, index, name) {
  const value = args[index + 1];
  if (!value || value.startsWith("--")) throw new Error(`${name} requires a value`);
  return value;
}

export function parseDockerVolumeRetirementExecutionArgs(args) {
  const options = { apply: false, confirmedVolumes: [], evidencePaths: [] };
  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index];
    if (arg === "--plan") {
      options.planPath = nextValue(args, index, arg);
      index += 1;
    } else if (arg === "--expect-plan-sha256") {
      options.expectedPlanSha256 = nextValue(args, index, arg).toLowerCase();
      index += 1;
    } else if (arg === "--confirm-volume") {
      options.confirmedVolumes.push(nextValue(args, index, arg));
      index += 1;
    } else if (arg === "--evidence") {
      options.evidencePaths.push(nextValue(args, index, arg));
      index += 1;
    } else if (arg === "--output-dir") {
      options.outputDir = nextValue(args, index, arg);
      index += 1;
    } else if (arg === "--apply") {
      options.apply = true;
    } else if (arg === "--acknowledge-no-recovery") {
      throw new Error("--acknowledge-no-recovery has been retired; exact verified recovery evidence is mandatory");
    } else if (arg === "--help" || arg === "-h") {
      options.help = true;
    } else {
      throw new Error(`unknown argument: ${arg}`);
    }
  }
  if (options.help) return options;
  if (!options.planPath) throw new Error("--plan is required");
  if (options.expectedPlanSha256 && !SHA256.test(options.expectedPlanSha256)) {
    throw new Error("--expect-plan-sha256 must be a SHA-256 digest");
  }
  if (new Set(options.confirmedVolumes).size !== options.confirmedVolumes.length) {
    throw new Error("duplicate --confirm-volume values are not allowed");
  }
  if (new Set(options.evidencePaths).size !== options.evidencePaths.length) {
    throw new Error("duplicate --evidence paths are not allowed");
  }
  for (const name of options.confirmedVolumes) {
    if (!VOLUME_NAME.test(name)) throw new Error(`unsupported Docker volume name: ${name}`);
  }
  if (options.apply && !options.expectedPlanSha256) throw new Error("--apply requires --expect-plan-sha256");
  if (options.apply && options.evidencePaths.length === 0) throw new Error("--apply requires one --evidence file for every volume");
  return options;
}

export function verifyDockerVolumeRetirementPlanIntegrity(plan, options = {}) {
  if (plan?.schema !== DOCKER_VOLUME_RETIREMENT_PLAN_SCHEMA) throw new Error("retirement plan schema is unsupported");
  if (!SHA256.test(String(plan.planSha256 ?? ""))) throw new Error("retirement plan SHA-256 is missing or invalid");
  const { planSha256, ...body } = plan;
  const calculated = dockerVolumeRetirementSha256(body);
  if (calculated !== planSha256) throw new Error("retirement plan content does not match its SHA-256");
  if (options.expectedPlanSha256 && options.expectedPlanSha256 !== planSha256) {
    throw new Error("retirement plan SHA-256 does not match --expect-plan-sha256");
  }
  if (plan.status !== "recovery_evidence_required"
    || plan.selection?.exactNamesOnly !== true
    || plan.execution?.deletionSupportedByThisTool !== true
    || plan.execution?.deletionAuthorized !== false
    || plan.execution?.requiresRecoveryEvidence !== true
    || plan.execution?.permitsNoRecoveryAcknowledgement !== false) {
    throw new Error("retirement plan safety contract is incomplete");
  }
  const generatedAt = Date.parse(plan.generatedAt ?? "");
  const nowValue = options.now ?? new Date();
  const nowMs = nowValue instanceof Date ? nowValue.getTime() : Date.parse(nowValue);
  if (!Number.isFinite(generatedAt) || !Number.isFinite(nowMs)
    || generatedAt - nowMs > MAX_RETIREMENT_PLAN_FUTURE_SKEW_MS) {
    throw new Error("retirement plan timestamp is invalid");
  }
  if ((nowMs - generatedAt) / 3_600_000 > MAX_RETIREMENT_PLAN_AGE_HOURS) {
    throw new Error(`retirement plan is older than ${MAX_RETIREMENT_PLAN_AGE_HOURS} hours`);
  }
  return plan;
}

function requiredText(value, label) {
  const normalized = String(value ?? "").trim();
  if (!SAFE_EVIDENCE_TEXT.test(normalized)) throw new Error(`${label} must be non-empty bounded single-line text`);
  return normalized;
}

function verifiedEvidenceTime(value, now, label) {
  const timestamp = Date.parse(String(value ?? ""));
  const nowMs = now instanceof Date ? now.getTime() : Date.parse(now);
  if (!Number.isFinite(timestamp) || !Number.isFinite(nowMs)
    || timestamp - nowMs > MAX_RETIREMENT_PLAN_FUTURE_SKEW_MS) {
    throw new Error(`${label} timestamp is invalid`);
  }
  if ((nowMs - timestamp) / 86_400_000 > MAX_RETIREMENT_EVIDENCE_AGE_DAYS) {
    throw new Error(`${label} is older than ${MAX_RETIREMENT_EVIDENCE_AGE_DAYS} days`);
  }
  return new Date(timestamp).toISOString();
}

function candidateFromPlan(plan, name) {
  const candidate = planCandidates(plan).find((item) => item.name === name);
  if (!candidate) throw new Error(`retirement evidence names unplanned volume '${name}'`);
  return candidate;
}

function validateRecoveryEvidence(candidate, recovery, now) {
  if (!recovery || typeof recovery !== "object") throw new Error("retirement recovery evidence is required");
  if (!Array.isArray(candidate.requiredEvidenceModes)
    || !candidate.requiredEvidenceModes.includes(recovery.mode)) {
    throw new Error(`recovery mode '${recovery.mode ?? "missing"}' is not allowed for '${candidate.name}'`);
  }
  if (recovery.mode === "verified_archive") {
    if (!SHA256.test(String(recovery.archiveSha256 ?? ""))) throw new Error("verified archive SHA-256 is missing or invalid");
    if (!Number.isSafeInteger(recovery.archiveSizeBytes) || recovery.archiveSizeBytes <= 0) {
      throw new Error("verified archive size must be a positive safe integer");
    }
    verifiedEvidenceTime(recovery.restoreVerifiedAt, now, "archive restore verification");
    if (!SHA256.test(String(recovery.restoredStreamSha256 ?? ""))) {
      throw new Error("restored stream SHA-256 is missing or invalid");
    }
    requiredText(recovery.archiveArtifact, "archive artifact reference");
    requiredText(recovery.restoreManifestArtifact, "archive restore manifest reference");
    if (!SHA256.test(String(recovery.restoreManifestSha256 ?? ""))) {
      throw new Error("archive restore manifest SHA-256 is missing or invalid");
    }
    return;
  }
  if (recovery.mode === "verified_rebuild_contract") {
    if (candidate.contentClass !== "nominatim_flatnode_candidate") {
      throw new Error("verified rebuild contracts are allowed only for Nominatim flatnode volumes");
    }
    requiredText(recovery.rebuildRoot, "external rebuild root");
    if (!isAbsolute(recovery.rebuildRoot)) throw new Error("external rebuild root must be absolute");
    requiredText(recovery.sourceArtifact, "rebuild source artifact reference");
    requiredText(recovery.runbookArtifact, "rebuild runbook artifact reference");
    if (isAbsolute(recovery.sourceArtifact) || isAbsolute(recovery.runbookArtifact)) {
      throw new Error("rebuild artifact references must be relative to the external rebuild root");
    }
    requiredText(recovery.composeArtifact, "rebuild Compose artifact reference");
    if (isAbsolute(recovery.composeArtifact)) {
      throw new Error("rebuild Compose artifact reference must be relative to the external rebuild root");
    }
    if (!Number.isSafeInteger(recovery.composeArtifactBytes) || recovery.composeArtifactBytes <= 0) {
      throw new Error("rebuild Compose artifact size must be a positive safe integer");
    }
    if (!SHA256.test(String(recovery.composeArtifactSha256 ?? ""))) {
      throw new Error("rebuild Compose artifact SHA-256 is missing or invalid");
    }
    if (!COMPOSE_SERVICE.test(String(recovery.composeService ?? ""))) {
      throw new Error("rebuild Compose service is missing or invalid");
    }
    if (recovery.composeBinding?.serviceName !== recovery.composeService
      || recovery.composeBinding?.composeProject !== candidate.composeProject
      || recovery.composeBinding?.composeVolume !== candidate.composeVolume
      || !String(recovery.composeBinding?.pbfTarget ?? "").startsWith("/nominatim/data/")) {
      throw new Error("rebuild Compose binding does not match the planned volume and service");
    }
    if (!Number.isSafeInteger(recovery.sourceArtifactBytes) || recovery.sourceArtifactBytes <= 0) {
      throw new Error("rebuild source artifact size must be a positive safe integer");
    }
    if (!Number.isSafeInteger(recovery.runbookArtifactBytes) || recovery.runbookArtifactBytes <= 0) {
      throw new Error("rebuild runbook artifact size must be a positive safe integer");
    }
    if (!SHA256.test(String(recovery.sourceArtifactSha256 ?? ""))) {
      throw new Error("rebuild source artifact SHA-256 is missing or invalid");
    }
    if (!SHA256.test(String(recovery.runbookSha256 ?? ""))) {
      throw new Error("rebuild runbook SHA-256 is missing or invalid");
    }
    if (!IMMUTABLE_IMAGE_DIGEST.test(String(recovery.rebuildImageDigest ?? ""))) {
      throw new Error("rebuild image must use an immutable SHA-256 digest");
    }
    requiredText(recovery.owner, "rebuild owner");
    verifiedEvidenceTime(recovery.lastVerifiedAt, now, "rebuild verification");
    if (!SHA256.test(String(recovery.expectedSourceSha256 ?? ""))) {
      throw new Error("rebuild source SHA-256 is missing or invalid");
    }
    if (recovery.expectedSourceSha256 !== recovery.sourceArtifactSha256) {
      throw new Error("rebuild source expectation must equal the verified source artifact SHA-256");
    }
    return;
  }
  throw new Error(`unsupported recovery evidence mode '${recovery.mode ?? "missing"}'`);
}

export function buildDockerVolumeRetirementEvidence(plan, volumeName, recovery, approval, options = {}) {
  const candidate = candidateFromPlan(plan, volumeName);
  const issuedAt = new Date(options.issuedAt ?? new Date()).toISOString();
  const volume = dockerVolumeCandidateFingerprint(candidate);
  const body = {
    schema: DOCKER_VOLUME_RETIREMENT_EVIDENCE_SCHEMA,
    issuedAt,
    planSha256: plan.planSha256,
    volume,
    recovery,
    approval: {
      mode: "explicit_operator_attestation",
      approvedBy: approval?.approvedBy,
      approvedAt: approval?.approvedAt,
      reason: approval?.reason,
      planSha256: plan.planSha256,
      volumeFingerprintSha256: dockerVolumeRetirementSha256(volume)
    }
  };
  return { ...body, evidenceSha256: dockerVolumeRetirementSha256(body) };
}

export function verifyDockerVolumeRetirementEvidence(plan, evidence, options = {}) {
  if (evidence?.schema !== DOCKER_VOLUME_RETIREMENT_EVIDENCE_SCHEMA) {
    throw new Error("retirement evidence schema is unsupported");
  }
  if (!SHA256.test(String(evidence.evidenceSha256 ?? ""))) {
    throw new Error("retirement evidence SHA-256 is missing or invalid");
  }
  const { evidenceSha256, ...body } = evidence;
  if (dockerVolumeRetirementSha256(body) !== evidenceSha256) {
    throw new Error("retirement evidence content does not match its SHA-256");
  }
  if (evidence.planSha256 !== plan.planSha256) throw new Error("retirement evidence is bound to a different plan");
  const now = options.now ?? new Date();
  verifiedEvidenceTime(evidence.issuedAt, now, "retirement evidence");
  const candidate = candidateFromPlan(plan, evidence.volume?.name);
  if (dockerVolumeRetirementSha256(dockerVolumeCandidateFingerprint(candidate))
    !== dockerVolumeRetirementSha256(evidence.volume)) {
    throw new Error(`retirement evidence fingerprint differs for '${candidate.name}'`);
  }
  validateRecoveryEvidence(candidate, evidence.recovery, now);
  if (evidence.approval?.mode !== "explicit_operator_attestation") {
    throw new Error("retirement approval must be an explicit operator attestation");
  }
  requiredText(evidence.approval?.approvedBy, "retirement approver");
  requiredText(evidence.approval?.reason, "retirement approval reason");
  verifiedEvidenceTime(evidence.approval?.approvedAt, now, "retirement approval");
  if (evidence.approval?.planSha256 !== plan.planSha256) {
    throw new Error("retirement approval is bound to a different plan");
  }
  if (evidence.approval?.volumeFingerprintSha256 !== dockerVolumeRetirementSha256(evidence.volume)) {
    throw new Error("retirement approval is bound to a different volume fingerprint");
  }
  return {
    volumeName: candidate.name,
    evidenceSha256,
    recoveryMode: evidence.recovery.mode,
    issuedAt: evidence.issuedAt
  };
}

export function verifyExactDockerVolumeRetirementEvidence(plan, evidenceItems, options = {}) {
  const summaries = evidenceItems.map((evidence) => verifyDockerVolumeRetirementEvidence(plan, evidence, options));
  const expected = planCandidates(plan).map((candidate) => candidate.name).sort();
  const actual = summaries.map((item) => item.volumeName).sort();
  if (new Set(actual).size !== actual.length
    || expected.length !== actual.length
    || expected.some((name, index) => name !== actual[index])) {
    throw new Error("retirement evidence must contain exactly one item for every planned candidate");
  }
  return summaries.sort((left, right) => left.volumeName.localeCompare(right.volumeName));
}

export function assertCurrentFoundryVolumesProtected(report) {
  if (report?.kind !== "foundry_docker_volume_ownership_audit") throw new Error("live Docker volume audit kind is unsupported");
  if (report?.summary?.currentPostgresVolumeCount !== 1) throw new Error("current Foundry PostgreSQL volume identity is not singular");
  const byName = new Map((report.volumes ?? []).map((volume) => [volume.name, volume]));
  for (const name of PROTECTED_FOUNDRY_VOLUME_NAMES) {
    const volume = byName.get(name);
    if (!volume || (!volume.active && !volume.declaredByCompose)) {
      throw new Error(`protected Foundry volume '${name}' is not live or declared`);
    }
  }
}

function planCandidates(plan) {
  const candidates = plan?.selection?.candidates;
  if (!Array.isArray(candidates) || candidates.length === 0) throw new Error("retirement plan has no candidates");
  const names = candidates.map((candidate) => candidate.name);
  if (new Set(names).size !== names.length || [...names].sort().some((name, index) => name !== names[index])) {
    throw new Error("retirement plan candidate names must be unique and sorted");
  }
  return candidates;
}

export function verifyDockerVolumeRetirementPlanAgainstAudit(plan, report) {
  assertCurrentFoundryVolumesProtected(report);
  if (report.summary.inventorySha256 !== plan.audit?.inventorySha256) {
    throw new Error("live Docker volume inventory differs from the retirement plan");
  }
  const byName = new Map(report.volumes.map((volume) => [volume.name, volume]));
  const fingerprints = planCandidates(plan).map((candidate) => {
    const live = assertExternalRetirementCandidate(byName.get(candidate.name));
    return dockerVolumeCandidateFingerprint(live);
  });
  if (dockerVolumeRetirementSha256(fingerprints) !== plan.selection.selectionSha256) {
    throw new Error("live retirement candidate fingerprint differs from the plan");
  }
  return fingerprints;
}

export function verifyDockerVolumeRetirementTarget(candidate, report) {
  assertCurrentFoundryVolumesProtected(report);
  const live = assertExternalRetirementCandidate((report.volumes ?? []).find((volume) => volume.name === candidate.name));
  const expected = dockerVolumeRetirementSha256(dockerVolumeCandidateFingerprint(candidate));
  const actual = dockerVolumeRetirementSha256(dockerVolumeCandidateFingerprint(live));
  if (actual !== expected) throw new Error(`live volume '${candidate.name}' changed after planning`);
  return live;
}

export function assertExactVolumeConfirmations(plan, confirmedVolumes) {
  const expected = planCandidates(plan).map((candidate) => candidate.name).sort();
  const confirmed = [...confirmedVolumes].sort();
  if (expected.length !== confirmed.length || expected.some((name, index) => name !== confirmed[index])) {
    throw new Error("--confirm-volume values must exactly match every planned candidate");
  }
}

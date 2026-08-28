import { open } from "node:fs/promises";
import { join, resolve } from "node:path";

export type PlatformPersistenceScaleEvidenceStatusLevel = "ok" | "attention" | "critical" | "missing";

export interface PlatformPersistenceScaleEvidenceFinding {
  severity: "attention" | "critical";
  code: string;
  message: string;
  [key: string]: unknown;
}

export interface PlatformPersistenceScaleEvidenceLatestRun {
  startedAt?: string;
  completedAt?: string;
  profile?: string;
  status?: string;
  completedAgeMs?: number;
  queryPlanOkSnapshots?: number;
  queryPlanAttentionSnapshots?: number;
  queryPlanCriticalSnapshots?: number;
  benchmarkOkSnapshots?: number;
  benchmarkAttentionSnapshots?: number;
  benchmarkCriticalSnapshots?: number;
  archiveProbeFamilies?: number;
  archiveProbeExportedRows?: number;
  archiveProbeResidualRows?: number;
}

export interface PlatformPersistenceScaleSnapshot {
  checkedAt?: string;
  status?: string;
  ageMs?: number;
  plannedChecks?: number;
  attentionChecks?: number;
  criticalChecks?: number;
  productionReviewStatus?: string;
  productionReviewCheckedQueries?: number;
  productionReviewAttentionQueries?: number;
  partitionMaintenanceStatus?: string;
  partitionParentRebuildFamilies?: number;
  partitionDeferredParentRebuildFamilies?: number;
}

export interface PlatformPersistenceScaleEvidenceStatus {
  ok: boolean;
  kind: "platform_persistence_scale_evidence_status";
  generatedAt: string;
  outputDir: string;
  snapshotOutputDir: string;
  status: PlatformPersistenceScaleEvidenceStatusLevel;
  requiredProfile: string;
  requireCompletedWithinMs: number;
  requiredCompletedFreshnessStatus: "fresh" | "stale" | "missing";
  requiredCompletedRunStatus?: string;
  requiredCompletedRunProfile?: string;
  requiredCompletedRunCompletedAgeMs?: number;
  requiredCompletedProfileContractStatus?: "ok" | "attention";
  requiredCompletedActualEvidenceContractStatus?: "ok" | "attention" | "critical";
  latest?: PlatformPersistenceScaleEvidenceLatestRun;
  latestSnapshot?: PlatformPersistenceScaleSnapshot;
  findings: PlatformPersistenceScaleEvidenceFinding[];
}

export interface ReadPlatformPersistenceScaleEvidenceStatusOptions {
  rootDir?: string;
  outputDir?: string;
  snapshotOutputDir?: string;
  generatedAt?: string;
  now?: string;
  requiredProfile?: string;
  requireCompletedWithinMs?: number;
}

const DEFAULT_SCALE_EVIDENCE_OUTPUT_DIR = "artifacts/db-scale-evidence";
const DEFAULT_SCALE_SNAPSHOT_OUTPUT_DIR = "artifacts/db-scale-snapshots";
const DEFAULT_REQUIRED_PROFILE = "multi-hour";
const DEFAULT_REQUIRE_COMPLETED_WITHIN_MS = 604_800_000;
export const PLATFORM_PERSISTENCE_SCALE_EVIDENCE_MAX_BYTES = 16 * 1024 * 1024;

export async function readPlatformPersistenceScaleEvidenceStatus(
  options: ReadPlatformPersistenceScaleEvidenceStatusOptions = {}
): Promise<PlatformPersistenceScaleEvidenceStatus> {
  const generatedAt = options.generatedAt ?? new Date().toISOString();
  const nowMs = timestampMs(options.now ?? generatedAt) ?? Date.now();
  const requiredProfile = options.requiredProfile ?? process.env.FOUNDRY_SCALE_EVIDENCE_REQUIRED_PROFILE ?? DEFAULT_REQUIRED_PROFILE;
  const requireCompletedWithinMs = positiveNumber(
    options.requireCompletedWithinMs ?? process.env.FOUNDRY_SCALE_EVIDENCE_WITHIN_MS,
    DEFAULT_REQUIRE_COMPLETED_WITHIN_MS
  );
  const outputDir = resolve(options.rootDir ?? process.cwd(), options.outputDir ?? process.env.FOUNDRY_SCALE_EVIDENCE_DIR ?? DEFAULT_SCALE_EVIDENCE_OUTPUT_DIR);
  const snapshotOutputDir = resolve(options.rootDir ?? process.cwd(), options.snapshotOutputDir ?? process.env.FOUNDRY_SCALE_SNAPSHOT_DIR ?? DEFAULT_SCALE_SNAPSHOT_OUTPUT_DIR);
  const latestPath = join(outputDir, "latest.json");
  const findings: PlatformPersistenceScaleEvidenceFinding[] = [];
  const snapshot = await readScaleSnapshot(snapshotOutputDir, nowMs);
  findings.push(...snapshot.findings);
  let latestReport: Record<string, unknown>;

  try {
    latestReport = JSON.parse(await readBoundedScaleEvidence(latestPath)) as Record<string, unknown>;
  } catch (error) {
    const code = (error as { code?: string }).code;
    if (code === "ENOENT") {
      findings.push({
        severity: "attention",
        code: "scale_evidence_artifact_missing",
        message: "scale evidence latest artifact is missing",
        latestPath
      });
      return scaleEvidenceStatusResponse({
        generatedAt,
        outputDir,
        snapshotOutputDir,
        requiredProfile,
        requireCompletedWithinMs,
        requiredCompletedFreshnessStatus: "missing",
        latestSnapshot: snapshot.latest,
        findings
      });
    }
    findings.push({
      severity: "critical",
      code: "scale_evidence_artifact_unreadable",
      message: "scale evidence latest artifact could not be read or parsed",
      latestPath,
      error: error instanceof Error ? error.message : String(error)
    });
    return scaleEvidenceStatusResponse({
      generatedAt,
      outputDir,
      snapshotOutputDir,
      requiredProfile,
      requireCompletedWithinMs,
      requiredCompletedFreshnessStatus: "missing",
      latestSnapshot: snapshot.latest,
      findings
    });
  }

  const summary = objectValue(latestReport.summary);
  const runManifest = objectValue(latestReport.runManifest);
  const optionsObject = objectValue(latestReport.options);
  const startedAt = textValue(latestReport.startedAt);
  const completedAt = textValue(latestReport.completedAt);
  const completedAtMs = timestampMs(completedAt);
  const completedAgeMs = completedAtMs === undefined ? undefined : nowMs - completedAtMs;
  const profile = textValue(runManifest.profile) ?? textValue(optionsObject.profile);
  const runStatus = textValue(summary.status);
  const requiredCompletedFreshnessStatus = completedAt
    && completedAtMs !== undefined
    && completedAgeMs !== undefined
    && completedAgeMs >= 0
    ? completedAgeMs <= requireCompletedWithinMs ? "fresh" : "stale"
    : "missing";
  const requiredCompletedProfileContractStatus = profile === requiredProfile ? "ok" : "attention";
  const requiredCompletedActualEvidenceContractStatus = runStatus === "critical"
    ? "critical"
    : runStatus === "ok"
      ? "ok"
      : "attention";

  if (!completedAt) {
    findings.push({
      severity: "attention",
      code: "scale_evidence_completed_run_missing",
      message: "scale evidence latest artifact is not a completed run",
      startedAt
    });
  } else if (completedAtMs === undefined) {
    findings.push({
      severity: "critical",
      code: "scale_evidence_completed_run_timestamp_invalid",
      message: "scale evidence latest artifact has an invalid completion timestamp",
      completedAt
    });
  } else if (completedAgeMs !== undefined && completedAgeMs < 0) {
    findings.push({
      severity: "critical",
      code: "scale_evidence_completed_run_timestamp_future",
      message: "scale evidence latest completion timestamp is in the future",
      completedAt,
      completedAgeMs
    });
  } else if (requiredCompletedFreshnessStatus === "stale") {
    findings.push({
      severity: "attention",
      code: "scale_evidence_completed_run_stale",
      message: "scale evidence latest completed run is older than the configured freshness window",
      completedAt,
      completedAgeMs,
      requireCompletedWithinMs
    });
  }
  if (profile !== requiredProfile) {
    findings.push({
      severity: "attention",
      code: "scale_evidence_completed_run_profile_mismatch",
      message: "scale evidence latest completed run does not match the required profile",
      profile,
      requiredProfile
    });
  }
  if (runStatus !== "ok") {
    findings.push({
      severity: runStatus === "critical" ? "critical" : "attention",
      code: "scale_evidence_completed_run_status_not_ok",
      message: "scale evidence latest completed run did not report ok status",
      runStatus
    });
  }

  return scaleEvidenceStatusResponse({
    generatedAt,
    outputDir,
    snapshotOutputDir,
    requiredProfile,
    requireCompletedWithinMs,
    requiredCompletedFreshnessStatus,
    requiredCompletedRunStatus: runStatus,
    requiredCompletedRunProfile: profile,
    requiredCompletedRunCompletedAgeMs: completedAgeMs,
    requiredCompletedProfileContractStatus,
    requiredCompletedActualEvidenceContractStatus,
    latest: {
      startedAt,
      completedAt,
      profile,
      status: runStatus,
      completedAgeMs,
      queryPlanOkSnapshots: numberValue(summary.queryPlanOkSnapshots),
      queryPlanAttentionSnapshots: numberValue(summary.queryPlanAttentionSnapshots),
      queryPlanCriticalSnapshots: numberValue(summary.queryPlanCriticalSnapshots),
      benchmarkOkSnapshots: numberValue(summary.benchmarkOkSnapshots),
      benchmarkAttentionSnapshots: numberValue(summary.benchmarkAttentionSnapshots),
      benchmarkCriticalSnapshots: numberValue(summary.benchmarkCriticalSnapshots),
      archiveProbeFamilies: numberValue(summary.archiveProbeFamilies),
      archiveProbeExportedRows: numberValue(summary.archiveProbeExportedRows),
      archiveProbeResidualRows: numberValue(summary.archiveProbeResidualRows)
    },
    latestSnapshot: snapshot.latest,
    findings
  });
}

async function readScaleSnapshot(
  outputDir: string,
  nowMs: number
): Promise<{ latest?: PlatformPersistenceScaleSnapshot; findings: PlatformPersistenceScaleEvidenceFinding[] }> {
  const latestPath = join(outputDir, "latest.json");
  try {
    const report = JSON.parse(await readBoundedScaleEvidence(latestPath)) as Record<string, unknown>;
    const summary = objectValue(report.summary);
    const checkedAt = textValue(report.checkedAt);
    const checkedAtMs = timestampMs(checkedAt);
    const ageMs = checkedAtMs === undefined ? undefined : nowMs - checkedAtMs;
    const status = textValue(summary.status);
    const findings: PlatformPersistenceScaleEvidenceFinding[] = [];
    if (status !== "ok") {
      findings.push({
        severity: status === "critical" ? "critical" : "attention",
        code: "scale_snapshot_status_not_ok",
        message: "lightweight scale snapshot did not report ok status",
        status,
        checkedAt
      });
    }
    if (!checkedAt) {
      findings.push({
        severity: "attention",
        code: "scale_snapshot_checked_at_missing",
        message: "lightweight scale snapshot is missing its checkedAt timestamp"
      });
    } else if (checkedAtMs === undefined) {
      findings.push({
        severity: "critical",
        code: "scale_snapshot_checked_at_invalid",
        message: "lightweight scale snapshot has an invalid checkedAt timestamp",
        checkedAt
      });
    } else if (ageMs !== undefined && ageMs < 0) {
      findings.push({
        severity: "critical",
        code: "scale_snapshot_checked_at_future",
        message: "lightweight scale snapshot checkedAt timestamp is in the future",
        checkedAt,
        ageMs
      });
    }
    return {
      latest: {
        checkedAt,
        status,
        ageMs,
        plannedChecks: numberValue(summary.plannedChecks),
        attentionChecks: numberValue(summary.attentionChecks),
        criticalChecks: numberValue(summary.criticalChecks),
        productionReviewStatus: textValue(summary.productionReviewStatus),
        productionReviewCheckedQueries: numberValue(summary.productionReviewCheckedQueries),
        productionReviewAttentionQueries: numberValue(summary.productionReviewAttentionQueries),
        partitionMaintenanceStatus: textValue(summary.partitionMaintenanceStatus),
        partitionParentRebuildFamilies: numberValue(summary.partitionParentRebuildFamilies),
        partitionDeferredParentRebuildFamilies: numberValue(summary.partitionDeferredParentRebuildFamilies)
      },
      findings
    };
  } catch (error) {
    const code = (error as { code?: string }).code;
    return {
      findings: [{
        severity: code === "ENOENT" ? "attention" : "critical",
        code: code === "ENOENT" ? "scale_snapshot_artifact_missing" : "scale_snapshot_artifact_unreadable",
        message: code === "ENOENT"
          ? "lightweight scale snapshot latest artifact is missing"
          : "lightweight scale snapshot latest artifact could not be read or parsed",
        latestPath,
        ...(code === "ENOENT" ? {} : { error: error instanceof Error ? error.message : String(error) })
      }]
    };
  }
}

function scaleEvidenceStatusResponse(input: Omit<PlatformPersistenceScaleEvidenceStatus, "ok" | "kind" | "status">): PlatformPersistenceScaleEvidenceStatus {
  const status = input.findings.some((finding) => finding.severity === "critical")
    ? "critical"
    : input.findings.length
      ? input.requiredCompletedFreshnessStatus === "missing"
        ? "missing"
        : "attention"
      : "ok";
  return {
    ok: status === "ok",
    kind: "platform_persistence_scale_evidence_status",
    status,
    ...input
  };
}

function positiveNumber(value: unknown, fallback: number): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

function objectValue(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
}

function textValue(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value : undefined;
}

function numberValue(value: unknown): number | undefined {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : undefined;
}

function timestampMs(value: unknown): number | undefined {
  if (typeof value !== "string") return undefined;
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? parsed : undefined;
}

async function readBoundedScaleEvidence(path: string): Promise<string> {
  const handle = await open(path, "r");
  try {
    const info = await handle.stat();
    if (!info.isFile() || info.size <= 0 || info.size > PLATFORM_PERSISTENCE_SCALE_EVIDENCE_MAX_BYTES) {
      throw new Error(
        `Scale evidence artifact must be between 1 and ${PLATFORM_PERSISTENCE_SCALE_EVIDENCE_MAX_BYTES} bytes`
      );
    }
    const body = Buffer.allocUnsafe(info.size);
    let offset = 0;
    while (offset < body.length) {
      const { bytesRead } = await handle.read(body, offset, body.length - offset, offset);
      if (!bytesRead) throw new Error("Scale evidence artifact ended before its declared size");
      offset += bytesRead;
    }
    return body.toString("utf8");
  } finally {
    await handle.close();
  }
}

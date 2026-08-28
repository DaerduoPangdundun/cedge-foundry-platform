import { createHash } from "node:crypto";
import { mkdir, readdir, rm, writeFile } from "node:fs/promises";
import { basename, join, relative, resolve } from "node:path";
import { pathToFileURL } from "node:url";

import { resolveRepoRoot } from "./check_foundry_platform_db_schema.mjs";
import { parseDockerByteSize } from "./check_foundry_platform_db_storage_docker.mjs";
import { runBoundedCommand } from "./check_foundry_platform_db_storage_host.mjs";
import {
  DEFAULT_EVIDENCE_CLOCK_SKEW_TOLERANCE_MS,
  normalizeEvidenceAge
} from "./platform_time_evidence.mjs";

const DAY_MS = 24 * 60 * 60 * 1000;

export const defaultDockerVolumeAuditOptions = {
  outputDir: "artifacts/db-volume-audits",
  composeFile: "compose.yaml",
  reportRetention: 64,
  maximumVolumes: 2000,
  maximumContainers: 1000,
  inspectBatchSize: 50,
  commandTimeoutMs: 30_000,
  commandMaxOutputBytes: 16 * 1024 * 1024,
  clockSkewToleranceMs: DEFAULT_EVIDENCE_CLOCK_SKEW_TOLERANCE_MS,
  writeArtifacts: true
};

function printHelp() {
  console.log([
    "Foundry Docker volume ownership audit",
    "",
    "Usage:",
    "  npm run db:storage:volumes:audit",
    "  npm run db:storage:volumes:audit -- --no-write --maximum-volumes 500",
    "",
    "Behavior:",
    "  Reads bounded Docker volume and container metadata without mounting or deleting volumes.",
    "  Reads only Docker Compose volume names; rendered service environments and secrets are never requested.",
    "  Protects every referenced volume and identifies the current Foundry PostgreSQL data volume.",
    "  Writes a bounded manual-review inventory; no volume is ever marked for automatic removal."
  ].join("\n"));
}

function integerArg(args, name, fallback, minimum, maximum) {
  const index = args.indexOf(name);
  const value = index >= 0 ? Number(args[index + 1]) : NaN;
  return Number.isFinite(value) ? Math.max(minimum, Math.min(maximum, Math.floor(value))) : fallback;
}

function stringArg(args, name, fallback) {
  const index = args.indexOf(name);
  const value = index >= 0 ? args[index + 1] : undefined;
  return typeof value === "string" && value.trim() ? value.trim() : fallback;
}

export function parseDockerVolumeAuditArgs(args) {
  return {
    outputDir: stringArg(args, "--output-dir", defaultDockerVolumeAuditOptions.outputDir),
    composeFile: stringArg(args, "--compose-file", defaultDockerVolumeAuditOptions.composeFile),
    reportRetention: integerArg(args, "--report-retention", defaultDockerVolumeAuditOptions.reportRetention, 4, 1000),
    maximumVolumes: integerArg(args, "--maximum-volumes", defaultDockerVolumeAuditOptions.maximumVolumes, 1, 5000),
    maximumContainers: integerArg(args, "--maximum-containers", defaultDockerVolumeAuditOptions.maximumContainers, 1, 5000),
    inspectBatchSize: integerArg(args, "--inspect-batch-size", defaultDockerVolumeAuditOptions.inspectBatchSize, 1, 100),
    clockSkewToleranceMs: integerArg(args, "--clock-skew-tolerance-minutes", defaultDockerVolumeAuditOptions.clockSkewToleranceMs / 60_000, 1, 60) * 60_000,
    writeArtifacts: !args.includes("--no-write")
  };
}

function insideRoot(root, path) {
  const rel = relative(root, path);
  return rel && !rel.startsWith("..") && resolve(root, rel) === path;
}

function parseJson(value, fallback) {
  try { return JSON.parse(String(value ?? "")); } catch { return fallback; }
}

function knownPurpose(name, labels) {
  const purpose = labels?.["foundry.platform.purpose"];
  if (purpose === "restore-verification" && name.startsWith("foundry-postgres-restore-verify-")) return purpose;
  if (purpose === "pitr-local-s3-integration" && name.startsWith("foundry-pitr-int-")) return purpose;
  if (purpose === "pitr-recovery-drill" && name.startsWith("foundry-pitr-recovery-")) return purpose;
  if (purpose === "scale-evidence" && name.startsWith("foundry-scale-evidence-")) return purpose;
  if (purpose === "volume_restore_drill" && name.startsWith("foundry-platform-volume-restore-drill-")) return purpose;
  if (purpose === "volume_inspection_clone" && name.startsWith("foundry-platform-volume-inspection-")) return purpose;
  return undefined;
}

function dataRisk(name, composeVolume, currentPostgres, active, purpose) {
  if (currentPostgres) return "critical";
  if (active) return "high";
  if (purpose) return "low";
  const identity = `${name} ${composeVolume ?? ""}`.toLowerCase();
  if (/postgres|postgis|database|pg[_-]?data/u.test(identity)) return "high";
  if (/data|state|volume|milvus|minio|etcd|redis|qdrant|flatnode/u.test(identity)) return "medium";
  return "unknown";
}

function recommendation({ currentPostgres, active, declaredByCompose, ownership, purpose, risk }) {
  if (currentPostgres) return "protect_current_postgres_data";
  if (active) return "protect_container_referenced_volume";
  if (declaredByCompose) return "protect_declared_compose_volume";
  if (purpose) return "verify_test_cleanup_completed_then_review";
  if (ownership === "foundry_project") return "backup_or_prove_obsolete_before_manual_removal";
  if (risk === "high") return "contact_owning_project_and_backup_before_review";
  return "identify_owner_before_manual_review";
}

function volumeReferences(containers) {
  const byVolume = new Map();
  for (const container of Array.isArray(containers) ? containers : []) {
    const name = String(container?.Name ?? "").replace(/^\//u, "");
    const status = String(container?.State?.Status ?? "unknown");
    const composeProject = container?.Config?.Labels?.["com.docker.compose.project"];
    const composeService = container?.Config?.Labels?.["com.docker.compose.service"];
    for (const mount of Array.isArray(container?.Mounts) ? container.Mounts : []) {
      if (mount?.Type !== "volume" || !mount?.Name) continue;
      const reference = {
        container: name,
        status,
        composeProject,
        composeService,
        destination: mount.Destination
      };
      if (!byVolume.has(mount.Name)) byVolume.set(mount.Name, []);
      byVolume.get(mount.Name).push(reference);
    }
  }
  for (const refs of byVolume.values()) {
    refs.sort((left, right) => left.container.localeCompare(right.container)
      || String(left.destination ?? "").localeCompare(String(right.destination ?? "")));
  }
  return byVolume;
}

function projectSummary(volumes) {
  const projects = new Map();
  for (const volume of volumes) {
    const project = volume.composeProject ?? (volume.anonymous ? "anonymous" : "external_or_unknown");
    const current = projects.get(project) ?? { project, volumes: 0, activeVolumes: 0, danglingVolumes: 0, totalBytes: 0, danglingBytes: 0, highRiskDanglingVolumes: 0 };
    current.volumes += 1;
    current.totalBytes += volume.bytes;
    if (volume.active) current.activeVolumes += 1;
    else {
      current.danglingVolumes += 1;
      current.danglingBytes += volume.bytes;
      if (["critical", "high"].includes(volume.dataRisk)) current.highRiskDanglingVolumes += 1;
    }
    projects.set(project, current);
  }
  return [...projects.values()].sort((left, right) => right.danglingBytes - left.danglingBytes || left.project.localeCompare(right.project));
}

export function summarizeDockerVolumeOwnership({
  detail,
  volumeInspections,
  containerInspections,
  declaredComposeVolumes = [],
  composeDeclarationsAvailable = false
}, options = {}) {
  const nowMs = Date.parse(options.checkedAt ?? new Date().toISOString());
  const sizes = new Map((Array.isArray(detail?.Volumes) ? detail.Volumes : []).map((volume) => [String(volume.Name ?? ""), {
    bytes: parseDockerByteSize(volume.Size),
    reportedLinks: Number(volume.Links ?? 0)
  }]));
  const references = volumeReferences(containerInspections);
  const declaredVolumeNames = new Set(declaredComposeVolumes.map(String));
  const volumes = (Array.isArray(volumeInspections) ? volumeInspections : []).map((volume) => {
    const name = String(volume?.Name ?? "");
    const labels = volume?.Labels ?? {};
    const refs = references.get(name) ?? [];
    const active = refs.length > 0;
    const composeProject = labels["com.docker.compose.project"];
    const composeVolume = labels["com.docker.compose.volume"];
    const purpose = knownPurpose(name, labels);
    const foundryProject = composeProject === "foundry_platform" || name.startsWith("foundry_platform_");
    const ownership = purpose ? "known_test_resource" : foundryProject ? "foundry_project" : composeProject ? "external_compose_project" : "external_or_unknown";
    const declaredByCompose = composeDeclarationsAvailable
      && composeProject === "foundry_platform"
      && declaredVolumeNames.has(String(composeVolume ?? ""));
    const currentPostgres = foundryProject && refs.some((ref) => ref.status === "running"
      && ((ref.composeProject === "foundry_platform" && ref.composeService === "postgres")
        || ref.container === "foundry-platform-postgres")
      && String(ref.destination ?? "").startsWith("/var/lib/postgresql"));
    const createdAtMs = Date.parse(volume?.CreatedAt ?? "");
    const createdAge = normalizeEvidenceAge(createdAtMs, nowMs, {
      clockSkewToleranceMs: options.clockSkewToleranceMs
    });
    const risk = dataRisk(name, composeVolume, currentPostgres, active, purpose);
    const size = sizes.get(name) ?? { bytes: 0, reportedLinks: 0 };
    const anonymous = labels["com.docker.volume.anonymous"] !== undefined || /^[a-f0-9]{64}$/u.test(name);
    return {
      name,
      bytes: size.bytes,
      reportedLinks: Number.isFinite(size.reportedLinks) ? size.reportedLinks : 0,
      references: refs,
      referenceCount: refs.length,
      active,
      declaredByCompose,
      currentFoundryPostgresData: currentPostgres,
      createdAt: Number.isFinite(createdAtMs) ? new Date(createdAtMs).toISOString() : undefined,
      ageDays: createdAge.valid ? createdAge.ageMs / DAY_MS : undefined,
      futureSkewMs: createdAge.valid ? createdAge.futureSkewMs : undefined,
      clockSkewToleranceMs: createdAge.clockSkewToleranceMs,
      clockSkewCompliant: createdAge.valid ? createdAge.clockSkewCompliant : undefined,
      driver: volume?.Driver,
      scope: volume?.Scope,
      composeProject,
      composeVolume,
      purpose,
      anonymous,
      ownership,
      dataRisk: risk,
      removalEligibility: active
        ? "blocked_active_reference"
        : declaredByCompose
          ? "blocked_declared_compose_volume"
          : "manual_review_required",
      autoRemovalAllowed: false,
      recoveryDisposition: currentPostgres || active
        ? "required_live"
        : declaredByCompose
          ? "required_declared"
          : purpose
            ? "ephemeral_cleanup_review"
            : ["critical", "high", "medium"].includes(risk)
              ? "archive_before_retire"
              : "owner_identification_required",
      recommendation: recommendation({ currentPostgres, active, declaredByCompose, ownership, purpose, risk }),
      linkReferenceMismatch: Number.isFinite(size.reportedLinks) && size.reportedLinks !== refs.length
    };
  }).sort((left, right) => right.bytes - left.bytes || left.name.localeCompare(right.name));

  const dangling = volumes.filter((volume) => !volume.active);
  const declaredDangling = dangling.filter((volume) => volume.declaredByCompose);
  const manualReview = dangling.filter((volume) => !volume.declaredByCompose);
  const currentPostgresVolumes = volumes.filter((volume) => volume.currentFoundryPostgresData);
  const highRiskDangling = manualReview.filter((volume) => ["critical", "high"].includes(volume.dataRisk));
  const foundryManualReview = manualReview.filter((volume) => volume.ownership === "foundry_project");
  const externalManualReview = manualReview.filter((volume) => volume.ownership !== "foundry_project"
    && volume.ownership !== "known_test_resource");
  const foundryHighRiskDangling = foundryManualReview.filter((volume) => ["critical", "high"].includes(volume.dataRisk));
  const externalHighRiskDangling = externalManualReview.filter((volume) => ["critical", "high"].includes(volume.dataRisk));
  const linkReferenceMismatches = volumes.filter((volume) => volume.linkReferenceMismatch);
  const futureDatedVolumes = volumes.filter((volume) => volume.clockSkewCompliant === false);
  const total = (rows) => rows.reduce((sum, row) => sum + row.bytes, 0);
  const findings = [];
  if (currentPostgresVolumes.length !== 1) findings.push({ severity: "critical", code: "docker_volume_current_postgres_identity_invalid", message: `expected one running Foundry PostgreSQL data volume, found ${currentPostgresVolumes.length}` });
  if (!composeDeclarationsAvailable) findings.push({ severity: "attention", code: "docker_volume_compose_declarations_unavailable", message: "current Compose volume declarations could not be proven without rendering service environments" });
  if (linkReferenceMismatches.length) findings.push({ severity: "attention", code: "docker_volume_reference_count_drift", message: `${linkReferenceMismatches.length} Docker volume link counts differ from container inspection evidence` });
  if (foundryHighRiskDangling.length) findings.push({ severity: "attention", code: "docker_volume_foundry_high_risk_dangling_review", message: `${foundryHighRiskDangling.length} Foundry dangling data volumes require backup and owner review` });
  if (futureDatedVolumes.length) findings.push({ severity: "critical", code: "docker_volume_clock_skew_detected", message: `${futureDatedVolumes.length} Docker volume creation timestamps exceed the future clock-skew tolerance` });
  const stableInventory = volumes.map(({
    ageDays: _ageDays,
    futureSkewMs: _futureSkewMs,
    clockSkewToleranceMs: _clockSkewToleranceMs,
    clockSkewCompliant: _clockSkewCompliant,
    bytes: _bytes,
    references: refs,
    ...volume
  }) => ({
    ...volume,
    references: refs.map(({ status: _status, ...reference }) => reference)
  }));
  const sizeInventory = volumes.map((volume) => ({ name: volume.name, bytes: volume.bytes }));
  return {
    kind: "foundry_docker_volume_ownership_audit",
    checkedAt: new Date(nowMs).toISOString(),
    status: findings.some((item) => item.severity === "critical") ? "critical" : findings.length ? "attention" : "ok",
    summary: {
      volumeCount: volumes.length,
      activeVolumeCount: volumes.length - dangling.length,
      danglingVolumeCount: dangling.length,
      totalBytes: total(volumes),
      danglingBytes: total(dangling),
      currentPostgresVolumeCount: currentPostgresVolumes.length,
      currentPostgresVolume: currentPostgresVolumes[0]?.name,
      currentPostgresBytes: currentPostgresVolumes[0]?.bytes ?? 0,
      foundryDanglingCount: dangling.filter((volume) => volume.ownership === "foundry_project").length,
      foundryDanglingBytes: total(dangling.filter((volume) => volume.ownership === "foundry_project")),
      declaredDanglingCount: declaredDangling.length,
      declaredDanglingBytes: total(declaredDangling),
      foundryDeclaredDanglingCount: declaredDangling.filter((volume) => volume.ownership === "foundry_project").length,
      foundryDeclaredDanglingBytes: total(declaredDangling.filter((volume) => volume.ownership === "foundry_project")),
      highRiskDanglingCount: highRiskDangling.length,
      highRiskDanglingBytes: total(highRiskDangling),
      foundryManualReviewCount: foundryManualReview.length,
      foundryManualReviewBytes: total(foundryManualReview),
      foundryHighRiskDanglingCount: foundryHighRiskDangling.length,
      foundryHighRiskDanglingBytes: total(foundryHighRiskDangling),
      externalManualReviewCount: externalManualReview.length,
      externalManualReviewBytes: total(externalManualReview),
      externalHighRiskDanglingCount: externalHighRiskDangling.length,
      externalHighRiskDanglingBytes: total(externalHighRiskDangling),
      knownTestDanglingCount: dangling.filter((volume) => volume.ownership === "known_test_resource").length,
      automaticRemovalCandidates: 0,
      manualReviewCandidates: manualReview.length,
      manualReviewBytes: total(manualReview),
      linkReferenceMismatches: linkReferenceMismatches.length,
      futureDatedVolumeCount: futureDatedVolumes.length,
      maximumFutureSkewMs: futureDatedVolumes.reduce((maximum, volume) => Math.max(maximum, volume.futureSkewMs ?? 0), 0),
      clockSkewToleranceMs: options.clockSkewToleranceMs ?? DEFAULT_EVIDENCE_CLOCK_SKEW_TOLERANCE_MS,
      clockSkewCompliant: futureDatedVolumes.length === 0,
      inventorySha256: createHash("sha256").update(JSON.stringify(stableInventory)).digest("hex"),
      sizeInventorySha256: createHash("sha256").update(JSON.stringify(sizeInventory)).digest("hex"),
      findings
    },
    projects: projectSummary(volumes),
    composeDeclarationsAvailable,
    declaredComposeVolumes: [...declaredVolumeNames].sort(),
    manualReviewCandidates: manualReview,
    protectedVolumes: volumes.filter((volume) => volume.active || volume.declaredByCompose),
    volumes
  };
}

function lines(value, maximum) {
  return String(value ?? "").split(/\r?\n/u).map((line) => line.trim()).filter(Boolean).slice(0, maximum);
}

function batches(values, size) {
  const result = [];
  for (let index = 0; index < values.length; index += size) result.push(values.slice(index, index + size));
  return result;
}

async function checkedCommand(runCommand, command, args, options) {
  const result = await runCommand(command, args, options);
  if (result.exitCode !== 0 || result.overflow || result.timedOut) {
    throw new Error(`${command} ${args[0] ?? ""} failed or exceeded bounded execution`);
  }
  return result.stdout;
}

async function inspectBatches(runCommand, kind, names, options) {
  const rows = [];
  for (const batch of batches(names, options.inspectBatchSize)) {
    const output = await checkedCommand(runCommand, "docker", [kind, "inspect", ...batch], options.commandOptions);
    const parsed = parseJson(output, undefined);
    if (!Array.isArray(parsed)) throw new Error(`docker ${kind} inspect returned invalid JSON`);
    rows.push(...parsed);
  }
  return rows;
}

async function writeAuditArtifacts(report, root, options) {
  const outputDir = resolve(root, options.outputDir);
  if (!insideRoot(root, outputDir)) throw new Error("outputDir must resolve below the repository root");
  await mkdir(outputDir, { recursive: true });
  const timestamp = report.checkedAt.replace(/[:.]/gu, "-");
  const reportPath = join(outputDir, `${timestamp}-docker-volume-audit.json`);
  const latestPath = join(outputDir, "latest.json");
  const payload = JSON.stringify(report, null, 2);
  await writeFile(reportPath, payload, "utf8");
  await writeFile(latestPath, payload, "utf8");
  const reports = (await readdir(outputDir)).filter((name) => name.endsWith("-docker-volume-audit.json")).sort().reverse();
  for (const name of reports.slice(options.reportRetention)) await rm(join(outputDir, basename(name)), { force: true });
  return { outputDir, reportPath, latestPath };
}

export async function runDockerVolumeAudit(options = {}, dependencies = {}) {
  const resolvedOptions = { ...defaultDockerVolumeAuditOptions, ...options };
  const root = resolve(dependencies.root ?? resolveRepoRoot(process.cwd()));
  const composePath = resolve(root, resolvedOptions.composeFile);
  if (!insideRoot(root, composePath)) throw new Error("composeFile must resolve below the repository root");
  const runCommand = dependencies.runCommand ?? runBoundedCommand;
  const commandOptions = {
    timeoutMs: resolvedOptions.commandTimeoutMs,
    maxOutputBytes: resolvedOptions.commandMaxOutputBytes
  };
  const detailOutput = await checkedCommand(runCommand, "docker", ["system", "df", "-v", "--format", "{{json .}}"], commandOptions);
  const detail = parseJson(detailOutput, undefined);
  if (!detail || !Array.isArray(detail.Volumes)) throw new Error("docker system df volume evidence is invalid");
  if (detail.Volumes.length > resolvedOptions.maximumVolumes) throw new Error(`Docker volume inventory exceeds ${resolvedOptions.maximumVolumes}`);
  const volumeNames = detail.Volumes.map((volume) => String(volume.Name ?? "")).filter(Boolean);
  const containerIds = lines(await checkedCommand(runCommand, "docker", ["ps", "-aq", "--no-trunc"], commandOptions), resolvedOptions.maximumContainers + 1);
  if (containerIds.length > resolvedOptions.maximumContainers) throw new Error(`Docker container inventory exceeds ${resolvedOptions.maximumContainers}`);
  const composeResult = await runCommand("docker", ["compose", "-f", composePath, "config", "--volumes"], {
    ...commandOptions,
    cwd: root
  });
  const composeDeclarationsAvailable = composeResult.exitCode === 0 && !composeResult.overflow && !composeResult.timedOut;
  const declaredComposeVolumes = composeDeclarationsAvailable
    ? lines(composeResult.stdout, resolvedOptions.maximumVolumes + 1)
    : [];
  if (declaredComposeVolumes.length > resolvedOptions.maximumVolumes) throw new Error(`Compose volume inventory exceeds ${resolvedOptions.maximumVolumes}`);
  const [volumeInspections, containerInspections] = await Promise.all([
    inspectBatches(runCommand, "volume", volumeNames, { ...resolvedOptions, commandOptions }),
    containerIds.length ? inspectBatches(runCommand, "container", containerIds, { ...resolvedOptions, commandOptions }) : []
  ]);
  if (volumeInspections.length !== volumeNames.length) throw new Error("Docker volume inspection coverage is incomplete");
  const report = summarizeDockerVolumeOwnership({
    detail,
    volumeInspections,
    containerInspections,
    declaredComposeVolumes,
    composeDeclarationsAvailable
  }, {
    checkedAt: dependencies.now?.().toISOString() ?? new Date().toISOString()
  });
  const artifacts = resolvedOptions.writeArtifacts ? await writeAuditArtifacts(report, root, resolvedOptions) : undefined;
  return { ...report, artifacts };
}

function isMainModule() {
  return process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
}

async function main() {
  const args = process.argv.slice(2);
  if (args.includes("--help") || args.includes("-h")) return printHelp();
  const report = await runDockerVolumeAudit(parseDockerVolumeAuditArgs(args));
  console.log(JSON.stringify({
    kind: report.kind,
    checkedAt: report.checkedAt,
    status: report.status,
    summary: report.summary,
    projects: report.projects,
    largestManualReviewCandidates: report.manualReviewCandidates.slice(0, 20),
    artifacts: report.artifacts
  }, null, 2));
}

if (isMainModule()) {
  main().catch((error) => {
    console.error(error instanceof Error ? error.stack ?? error.message : error);
    process.exitCode = 1;
  });
}

import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import {
  parseDockerVolumeAuditArgs,
  runDockerVolumeAudit,
  summarizeDockerVolumeOwnership
} from "./audit_foundry_platform_docker_volumes.mjs";

const checkedAt = "2026-08-10T05:00:00.000Z";

function fixtures() {
  const detail = {
    Volumes: [
      { Name: "foundry_platform_foundry_platform_postgres_data", Size: "300MB", Links: "1" },
      { Name: "foundry_platform_foundry_platform_map_postgis_data", Size: "15.66GB", Links: "0" },
      { Name: "foundry_platform_foundry_platform_state", Size: "50MB", Links: "0" },
      { Name: "other_postgres_data", Size: "2GB", Links: "0" },
      { Name: "foundry-postgres-restore-verify-old", Size: "20MB", Links: "0" },
      { Name: "foundry-platform-volume-restore-drill-old", Size: "30MB", Links: "0" }
    ]
  };
  const volumeInspections = [
    {
      Name: "foundry_platform_foundry_platform_postgres_data",
      CreatedAt: "2026-07-14T05:39:28Z",
      Driver: "local",
      Scope: "local",
      Labels: { "com.docker.compose.project": "foundry_platform", "com.docker.compose.volume": "foundry_platform_postgres_data" }
    },
    {
      Name: "foundry_platform_foundry_platform_map_postgis_data",
      CreatedAt: "2026-07-21T15:48:45Z",
      Driver: "local",
      Scope: "local",
      Labels: { "com.docker.compose.project": "foundry_platform", "com.docker.compose.volume": "foundry_platform_map_postgis_data" }
    },
    {
      Name: "other_postgres_data",
      CreatedAt: "2026-06-01T00:00:00Z",
      Driver: "local",
      Scope: "local",
      Labels: { "com.docker.compose.project": "other", "com.docker.compose.volume": "postgres_data" }
    },
    {
      Name: "foundry_platform_foundry_platform_state",
      CreatedAt: "2026-07-14T05:48:41Z",
      Driver: "local",
      Scope: "local",
      Labels: { "com.docker.compose.project": "foundry_platform", "com.docker.compose.volume": "foundry_platform_state" }
    },
    {
      Name: "foundry-postgres-restore-verify-old",
      CreatedAt: "2026-08-09T00:00:00Z",
      Driver: "local",
      Scope: "local",
      Labels: { "foundry.platform.purpose": "restore-verification" }
    },
    {
      Name: "foundry-platform-volume-restore-drill-old",
      CreatedAt: "2026-08-09T00:00:00Z",
      Driver: "local",
      Scope: "local",
      Labels: { "foundry.platform.purpose": "volume_restore_drill" }
    }
  ];
  const containerInspections = [{
    Name: "/foundry-platform-postgres",
    State: { Status: "running" },
    Config: { Labels: { "com.docker.compose.project": "foundry_platform", "com.docker.compose.service": "postgres" } },
    Mounts: [{ Type: "volume", Name: "foundry_platform_foundry_platform_postgres_data", Destination: "/var/lib/postgresql" }]
  }];
  return {
    detail,
    volumeInspections,
    containerInspections,
    declaredComposeVolumes: ["foundry_platform_postgres_data", "foundry_platform_state"],
    composeDeclarationsAvailable: true
  };
}

test("Docker volume audit arguments remain bounded and read-only by default", () => {
  const defaults = parseDockerVolumeAuditArgs([]);
  assert.equal(defaults.writeArtifacts, true);
  assert.equal(defaults.maximumVolumes, 2000);
  assert.equal(defaults.clockSkewToleranceMs, 5 * 60 * 1000);
  const bounded = parseDockerVolumeAuditArgs(["--no-write", "--maximum-volumes", "99999", "--inspect-batch-size", "0"]);
  assert.equal(bounded.writeArtifacts, false);
  assert.equal(bounded.maximumVolumes, 5000);
  assert.equal(bounded.inspectBatchSize, 1);
});

test("Docker volume ownership rejects future creation timestamps", () => {
  const values = fixtures();
  values.volumeInspections.find((volume) => volume.Name.endsWith("map_postgis_data")).CreatedAt = "2026-08-10T09:00:00Z";
  const report = summarizeDockerVolumeOwnership(values, { checkedAt });
  const future = report.volumes.find((volume) => volume.name.endsWith("map_postgis_data"));
  assert.equal(report.status, "critical");
  assert.equal(report.summary.futureDatedVolumeCount, 1);
  assert.equal(report.summary.maximumFutureSkewMs, 4 * 60 * 60 * 1000);
  assert.equal(report.summary.clockSkewCompliant, false);
  assert.equal(future.ageDays, 0);
  assert.equal(future.clockSkewCompliant, false);
  assert.ok(report.summary.findings.some((finding) => finding.code === "docker_volume_clock_skew_detected"));
  assert.ok(report.volumes.every((volume) => volume.autoRemovalAllowed === false));
});

test("Docker volume ownership protects current data and never allows automatic deletion", () => {
  const report = summarizeDockerVolumeOwnership(fixtures(), { checkedAt });
  assert.equal(report.status, "attention");
  assert.equal(report.summary.currentPostgresVolumeCount, 1);
  assert.equal(report.summary.currentPostgresVolume, "foundry_platform_foundry_platform_postgres_data");
  assert.equal(report.summary.automaticRemovalCandidates, 0);
  assert.equal(report.summary.manualReviewCandidates, 4);
  assert.ok(report.volumes.every((volume) => volume.autoRemovalAllowed === false));
  const current = report.volumes.find((volume) => volume.currentFoundryPostgresData);
  assert.equal(current.removalEligibility, "blocked_active_reference");
  assert.equal(current.dataRisk, "critical");
  const foundryOld = report.volumes.find((volume) => volume.name.endsWith("map_postgis_data"));
  assert.equal(foundryOld.ownership, "foundry_project");
  assert.equal(foundryOld.removalEligibility, "manual_review_required");
  assert.equal(foundryOld.dataRisk, "high");
  const declaredState = report.volumes.find((volume) => volume.name.endsWith("foundry_platform_state"));
  assert.equal(declaredState.declaredByCompose, true);
  assert.equal(declaredState.removalEligibility, "blocked_declared_compose_volume");
  assert.equal(declaredState.recoveryDisposition, "required_declared");
  assert.equal(report.summary.foundryDeclaredDanglingCount, 1);
  assert.equal(report.summary.foundryHighRiskDanglingCount, 1);
  assert.equal(report.summary.externalHighRiskDanglingCount, 1);
  assert.ok(report.summary.findings.some((finding) => finding.code === "docker_volume_foundry_high_risk_dangling_review"));
  const testVolumes = report.volumes.filter((volume) => volume.ownership === "known_test_resource");
  assert.equal(testVolumes.length, 2);
  assert.ok(testVolumes.every((volume) => volume.dataRisk === "low"));
  assert.equal(report.summary.knownTestDanglingCount, 2);
  const later = summarizeDockerVolumeOwnership(fixtures(), { checkedAt: "2026-08-11T05:00:00.000Z" });
  assert.equal(later.summary.inventorySha256, report.summary.inventorySha256);
  const resized = fixtures();
  resized.detail.Volumes[0].Size = "301MB";
  const resizedReport = summarizeDockerVolumeOwnership(resized, { checkedAt });
  assert.equal(resizedReport.summary.inventorySha256, report.summary.inventorySha256);
  assert.notEqual(resizedReport.summary.sizeInventorySha256, report.summary.sizeInventorySha256);
});

test("external Compose postgres services never satisfy the Foundry PostgreSQL identity", () => {
  const values = fixtures();
  values.containerInspections.push({
    Name: "/other-postgres",
    State: { Status: "running" },
    Config: { Labels: { "com.docker.compose.project": "other", "com.docker.compose.service": "postgres" } },
    Mounts: [{ Type: "volume", Name: "other_postgres_data", Destination: "/var/lib/postgresql/data" }]
  });
  values.detail.Volumes.find((volume) => volume.Name === "other_postgres_data").Links = "1";
  const report = summarizeDockerVolumeOwnership(values, { checkedAt });
  assert.equal(report.summary.currentPostgresVolumeCount, 1);
  assert.equal(report.summary.currentPostgresVolume, "foundry_platform_foundry_platform_postgres_data");
  assert.equal(report.volumes.find((volume) => volume.name === "other_postgres_data").currentFoundryPostgresData, false);
});

test("isolated scale evidence volumes are classified as bounded test resources", () => {
  const values = fixtures();
  values.detail.Volumes.push({ Name: "foundry-scale-evidence-20260820-data", Size: "1GB", Links: "0" });
  values.volumeInspections.push({
    Name: "foundry-scale-evidence-20260820-data",
    CreatedAt: "2026-08-10T04:00:00Z",
    Driver: "local",
    Scope: "local",
    Labels: { "foundry.platform.purpose": "scale-evidence" }
  });
  const report = summarizeDockerVolumeOwnership(values, { checkedAt });
  const volume = report.volumes.find((item) => item.name === "foundry-scale-evidence-20260820-data");
  assert.equal(volume.ownership, "known_test_resource");
  assert.equal(volume.dataRisk, "low");
  assert.equal(volume.autoRemovalAllowed, false);
});

test("Docker volume ownership fails closed when the current PostgreSQL volume is not proven", () => {
  const values = fixtures();
  values.containerInspections = [];
  const report = summarizeDockerVolumeOwnership(values, { checkedAt });
  assert.equal(report.status, "critical");
  assert.equal(report.summary.currentPostgresVolumeCount, 0);
  assert.ok(report.summary.findings.some((finding) => finding.code === "docker_volume_current_postgres_identity_invalid"));
});

test("Docker volume audit runs only bounded read commands and writes retained evidence", async () => {
  const root = await mkdtemp(join(tmpdir(), "foundry-volume-audit-"));
  const values = fixtures();
  const calls = [];
  const runCommand = async (command, args) => {
    calls.push([command, ...args]);
    if (args[0] === "system") return { exitCode: 0, stdout: JSON.stringify(values.detail), stderr: "", overflow: false, timedOut: false };
    if (args[0] === "ps") return { exitCode: 0, stdout: "container-1\n", stderr: "", overflow: false, timedOut: false };
    if (args[0] === "compose") return { exitCode: 0, stdout: values.declaredComposeVolumes.join("\n"), stderr: "", overflow: false, timedOut: false };
    if (args[0] === "volume") return { exitCode: 0, stdout: JSON.stringify(values.volumeInspections), stderr: "", overflow: false, timedOut: false };
    if (args[0] === "container") return { exitCode: 0, stdout: JSON.stringify(values.containerInspections), stderr: "", overflow: false, timedOut: false };
    throw new Error(`unexpected command ${args.join(" ")}`);
  };
  try {
    const report = await runDockerVolumeAudit({ outputDir: "audit", inspectBatchSize: 10 }, {
      root,
      runCommand,
      now: () => new Date(checkedAt)
    });
    assert.equal(report.summary.currentPostgresVolumeCount, 1);
    assert.ok(calls.every((call) => call[0] === "docker"));
    assert.ok(calls.every((call) => !call.includes("rm") && !call.includes("prune")));
    const persisted = JSON.parse(await readFile(report.artifacts.reportPath, "utf8"));
    assert.equal(persisted.summary.automaticRemovalCandidates, 0);
    assert.equal(persisted.summary.inventorySha256, report.summary.inventorySha256);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("Docker volume audit rejects incomplete or oversized inventories", async () => {
  const values = fixtures();
  const root = await mkdtemp(join(tmpdir(), "foundry-volume-audit-bounds-"));
  const runCommand = async (_command, args) => {
    if (args[0] === "system") return { exitCode: 0, stdout: JSON.stringify(values.detail), overflow: false, timedOut: false };
    if (args[0] === "ps") return { exitCode: 0, stdout: "", overflow: false, timedOut: false };
    if (args[0] === "compose") return { exitCode: 1, stdout: "", overflow: false, timedOut: false };
    if (args[0] === "volume") return { exitCode: 0, stdout: "[]", overflow: false, timedOut: false };
    throw new Error("unexpected command");
  };
  try {
    await assert.rejects(runDockerVolumeAudit({ maximumVolumes: 2, writeArtifacts: false }, { root, runCommand }), /exceeds 2/);
    await assert.rejects(runDockerVolumeAudit({ maximumVolumes: 10, writeArtifacts: false }, { root, runCommand }), /coverage is incomplete/);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

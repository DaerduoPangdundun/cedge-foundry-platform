import assert from "node:assert/strict";
import test from "node:test";

import {
  parseDockerByteSize,
  readDockerStorageInventory,
  summarizeDockerStorageEvidence
} from "./check_foundry_platform_db_storage_docker.mjs";

function line(value) {
  return `${JSON.stringify(value)}\n`;
}

function summaryOutput() {
  return [
    { Type: "Images", TotalCount: "3", Active: "1", Size: "12.5GB", Reclaimable: "4.5GB (36%)" },
    { Type: "Local Volumes", TotalCount: "4", Active: "1", Size: "138GB", Reclaimable: "128GB (92%)" },
    { Type: "Build Cache", TotalCount: "9", Active: "0", Size: "3GiB", Reclaimable: "2GiB" }
  ].map(line).join("");
}

function evidence(overrides = {}) {
  const detail = {
    Volumes: [
      { Name: "foundry_platform_postgres_data", Links: "1", Size: "10GB" },
      { Name: "foundry_platform_old_map", Links: "0", Size: "6GB" },
      { Name: "nominatim_flatnode", Links: "0", Size: "120GB" },
      { Name: "foundry-pitr-int-source-abc", Links: "0", Size: "2GB" }
    ]
  };
  const labels = [
    { Name: "foundry_platform_postgres_data", Labels: "com.docker.compose.project=foundry_platform" },
    { Name: "foundry_platform_old_map", Labels: "com.docker.compose.project=foundry_platform" },
    { Name: "nominatim_flatnode", Labels: "com.docker.compose.project=nominatim" },
    { Name: "foundry-pitr-int-source-abc", Labels: "foundry.platform.purpose=pitr-local-s3-integration" }
  ];
  return {
    summaryOutput: summaryOutput(),
    detailOutput: JSON.stringify(detail),
    volumeOutput: labels.map(line).join(""),
    ...overrides
  };
}

test("Docker byte sizes accept decimal Docker units and explicit binary units", () => {
  assert.equal(parseDockerByteSize("482.3GB (94%)"), 482_300_000_000);
  assert.equal(parseDockerByteSize("2GiB"), 2 * 1024 ** 3);
  assert.equal(parseDockerByteSize("16.38kB"), 16_380);
  assert.equal(parseDockerByteSize("N/A"), 0);
});

test("Docker storage summary separates active Foundry data from unknown dangling pressure", () => {
  const report = summarizeDockerStorageEvidence(evidence(), { backingAvailableBytes: 200 * 1024 ** 3 });
  assert.equal(report.status, "attention");
  assert.deepEqual(report.reasons, [
    "external_dangling_volume_pressure",
    "foundry_project_dangling_volume_review_required"
  ]);
  assert.equal(report.foundryCount, 2);
  assert.equal(report.foundryActiveCount, 1);
  assert.equal(report.foundryDanglingCount, 1);
  assert.equal(report.externalDanglingCount, 1);
  assert.equal(report.knownTestDanglingCount, 1);
  assert.equal(report.reclaimableVolumeBytes, 128_000_000_000);
  assert.equal(report.largestDanglingVolumes[0].name, "nominatim_flatnode");
  assert.ok(report.largestDanglingVolumes.every((volume) => volume.autoRemovalAllowed === false));
});

test("a test-like volume name without the matching purpose label remains unknown", () => {
  const report = summarizeDockerStorageEvidence(evidence({
    detailOutput: JSON.stringify({ Volumes: [{ Name: "foundry-postgres-restore-verify-user-data", Links: 0, Size: "1GB" }] }),
    volumeOutput: line({ Name: "foundry-postgres-restore-verify-user-data", Labels: "owner=user" })
  }));
  assert.equal(report.knownTestDanglingCount, 0);
  assert.equal(report.externalDanglingCount, 1);
  assert.equal(report.largestDanglingVolumes[0].ownership, "external_or_unknown");
});

test("Docker pressure thresholds are configurable and can escalate to critical", () => {
  const report = summarizeDockerStorageEvidence(evidence(), {
    backingAvailableBytes: 100 * 1024 ** 3,
    thresholds: { criticalExternalToAvailableRatio: 1 }
  });
  assert.equal(report.status, "critical");
  assert.ok(report.reasons.includes("critical_external_dangling_volume_pressure"));
});

test("Docker storage health reports reclaimable build cache pressure independently", () => {
  const report = summarizeDockerStorageEvidence(evidence({
    summaryOutput: [
      { Type: "Images", TotalCount: "1", Active: "1", Size: "2GB", Reclaimable: "0B" },
      { Type: "Local Volumes", TotalCount: "1", Active: "1", Size: "2GB", Reclaimable: "0B" },
      { Type: "Build Cache", TotalCount: "100", Active: "0", Size: "80GiB", Reclaimable: "60GiB" }
    ].map(line).join(""),
    detailOutput: JSON.stringify({ Volumes: [{ Name: "foundry_platform_postgres_data", Links: "1", Size: "2GB" }] }),
    volumeOutput: line({ Name: "foundry_platform_postgres_data", Labels: "com.docker.compose.project=foundry_platform" })
  }), { backingAvailableBytes: 300 * 1024 ** 3 });
  assert.equal(report.status, "attention");
  assert.deepEqual(report.reasons, ["reclaimable_build_cache_pressure"]);
  assert.equal(report.reclaimableBuildCacheBytes, 60 * 1024 ** 3);
  assert.equal(report.reclaimableBuildCacheToBackingAvailableRatio, 0.2);
});

test("Docker inventory execution is bounded and read only", async () => {
  const calls = [];
  const outputs = evidence();
  const report = await readDockerStorageInventory({
    runCommand: async (_command, args, options) => {
      calls.push({ args, options });
      if (args[0] === "volume") return { exitCode: 0, stdout: outputs.volumeOutput, stderr: "" };
      if (args.includes("-v")) return { exitCode: 0, stdout: outputs.detailOutput, stderr: "" };
      return { exitCode: 0, stdout: outputs.summaryOutput, stderr: "" };
    }
  });
  assert.equal(report.available, true);
  assert.equal(calls.length, 3);
  assert.ok(calls.every((call) => call.options.timeoutMs === 10_000));
  assert.ok(calls.every((call) => call.options.maxOutputBytes === 2 * 1024 * 1024));
  const destructiveSubcommands = new Set(["prune", "rm", "remove"]);
  assert.ok(calls.every((call) => !call.args.some((value) => destructiveSubcommands.has(value))));
});

test("overflowed Docker output fails closed", async () => {
  const report = await readDockerStorageInventory({
    runCommand: async () => ({ exitCode: 0, stdout: "{}", stderr: "", overflow: true })
  });
  assert.equal(report.available, false);
  assert.equal(report.status, "unavailable");
});

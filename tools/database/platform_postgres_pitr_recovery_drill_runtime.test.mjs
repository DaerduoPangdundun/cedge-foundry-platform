import assert from "node:assert/strict";
import test from "node:test";

import { PITR_IMAGE } from "./check_foundry_platform_postgres_pitr_config.mjs";
import { createPitrRecoveryDrillRuntime, postgresRecoveryTarget } from "./platform_postgres_pitr_recovery_drill_runtime.mjs";

const systemId = "1234567890123456789";
const verifiedImageId = `sha256:${"a".repeat(64)}`;
const config = {
  stanza: "foundry-platform",
  sourceId: "foundry-dev-01",
  bucket: "off-host",
  region: "ap-east-1",
  endpoint: "s3.ap-east-1.amazonaws.com",
  uriStyle: "host",
  retentionFull: 7,
  retentionDiff: 14,
  retentionHistoryDays: 30,
  processMax: 2
};
const options = {
  sourceContainer: "foundry-platform-postgres",
  timeoutMs: 60_000,
  readyTimeoutMs: 30_000
};

function successfulExecutor(calls, overrides = {}) {
  return async (step) => {
    calls.push(step);
    if (overrides[step.id]) return overrides[step.id](step);
    const outputs = {
      "source-container-inspect": JSON.stringify([{
        State: { Running: true, Health: { Status: "healthy" } },
        Config: { Image: PITR_IMAGE, Env: ["POSTGRES_USER=foundry_platform", "POSTGRES_DB=foundry_platform"] },
        Image: verifiedImageId
      }]),
      "source-pitr-identity": `180004|on|pgbackrest --stanza=foundry-platform archive-push %p|replica|${systemId}\n`,
      "source-probe-name-check": "t\n",
      "source-probe-before": "2026-08-10T00:10:00.000000Z\n",
      "source-probe-target-time": "2026-08-10T00:10:01.000000Z\n",
      "source-probe-after": "2026-08-10T00:10:02.000000Z\n",
      "source-probe-cleanup-verify": "t\n",
      "recovery-container-start": "container-id\n",
      "recovery-isolation-inspect": JSON.stringify([{
        HostConfig: { PortBindings: {}, RestartPolicy: { Name: "no" } },
        NetworkSettings: { Networks: { "foundry-pitr-recovery-abcdef123456": {} } },
        Mounts: [{ Type: "volume", Name: "foundry-pitr-recovery-abcdef123456", Destination: "/var/lib/postgresql" }]
      }]),
      "recovery-boundary-reconciliation": "1|0|2026-08-10T00:10:00.000000Z\n",
      "recovery-control-reconciliation": `f|${systemId}|2|2026-08-10T00:10:00.500000Z\n`,
      "recovery-application-tables": "360\n"
    };
    if (!step.id && step.args?.includes("select 1")) return { exitCode: 0, timedOut: false, stdout: "1\n", stderr: "" };
    return { exitCode: 0, timedOut: false, stdout: outputs[step.id] ?? "", stderr: "" };
  };
}

test("PITR drill runtime emits a selected target-time restore and verifies isolated reconciliation", async () => {
  const calls = [];
  const runtime = createPitrRecoveryDrillRuntime({ root: process.cwd(), config, options, suffix: "abcdef123456", verifiedImageId }, {
    runCommand: successfulExecutor(calls)
  });
  const source = await runtime.inspectSource();
  assert.equal(source.systemId, systemId);
  await runtime.verifyDrillTargetsAvailable();
  const probe = await runtime.createBoundaryProbe();
  assert.equal(probe.targetTime, "2026-08-10T00:10:01.000Z");
  await runtime.archiveBoundaryProbe();
  await runtime.cleanupSourceProbe();
  await runtime.createIsolatedResources();
  await runtime.restoreBaseBackup({ backupLabel: "20260810-000000F", databaseSystemId: systemId });
  await runtime.startRecoveryContainer();
  const isolation = await runtime.inspectIsolation();
  const recovered = await runtime.reconcile({ databaseSystemId: systemId }, isolation);
  await runtime.cleanupIsolatedResources();
  assert.equal(await runtime.verifyCleanup(), true);
  assert.equal(recovered.applicationTables, 360);
  assert.ok(recovered.reconciliation.every((item) => item.matched));

  const restore = calls.find((step) => step.id === "pgbackrest-target-time-restore");
  assert.ok(restore.args.includes("--set=20260810-000000F"));
  assert.ok(restore.args.includes("--type=time"));
  assert.ok(restore.args.includes("--target=2026-08-10 00:10:01.000+00"));
  assert.ok(restore.args.includes("--target-action=promote"));
  assert.ok(restore.args.some((value) => value.includes("platform_pgbackrest_cipher_pass") && value.includes("readonly")));
  assert.ok(!restore.args.some((value) => value.includes("dedicated-secret")));

  const start = calls.find((step) => step.id === "recovery-container-start");
  assert.ok(start.args.includes("listen_addresses="));
  assert.equal(start.args.some((value) => String(value).startsWith("max_connections=")), false);
  assert.ok(!start.args.includes("--publish"));
  assert.ok(!start.args.includes("-p"));
});

test("PITR recovery target uses PostgreSQL timestamp syntax instead of ISO T and Z", () => {
  assert.equal(postgresRecoveryTarget("2026-08-10T00:10:01.123Z"), "2026-08-10 00:10:01.123+00");
  assert.throws(() => postgresRecoveryTarget("not-a-time"), /valid timestamp/);
});

test("PITR drill runtime fails before mutation when any target resource name already exists", async () => {
  const calls = [];
  const runtime = createPitrRecoveryDrillRuntime({ root: process.cwd(), config, options, suffix: "abcdef123456", verifiedImageId }, {
    runCommand: successfulExecutor(calls, {
      "container-resource-list": async () => ({ exitCode: 0, timedOut: false, stdout: "foundry-pitr-recovery-abcdef123456\n", stderr: "" })
    })
  });
  await runtime.inspectSource();
  await assert.rejects(runtime.verifyDrillTargetsAvailable(), /target resource name already exists/);
  assert.equal(calls.some((step) => step.id === "source-probe-before"), false);
});

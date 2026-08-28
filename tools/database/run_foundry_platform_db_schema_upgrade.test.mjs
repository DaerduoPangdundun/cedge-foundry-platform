import assert from "node:assert/strict";
import { resolve } from "node:path";
import test from "node:test";

import {
  runSchemaUpgradeWorkflow,
  schemaUpgradeCommandPlan
} from "./run_foundry_platform_db_schema_upgrade.mjs";

const root = resolve("C:/foundry-fixture");

test("protected schema upgrade defaults to a non-mutating complete plan", async () => {
  let calls = 0;
  const result = await runSchemaUpgradeWorkflow({ root, runCommand: async () => { calls += 1; } });
  assert.equal(result.status, "planned");
  assert.equal(result.changed, false);
  assert.equal(calls, 0);
  assert.deepEqual(result.plan.map((step) => step.id), [
    "stop-managed-runtime",
    "stop-martin",
    "encrypted-backup",
    "isolated-full-table-restore-verification",
    "protected-schema-upgrade",
    "post-upgrade-readiness",
    "start-martin",
    "start-managed-runtime"
  ]);
});

test("protected schema upgrade apply requires explicit maintenance acknowledgement", async () => {
  await assert.rejects(runSchemaUpgradeWorkflow({ root, apply: true }), /acknowledge-maintenance-window/);
});

test("protected schema upgrade binds backup, restore proof, atomic apply, and readiness", async () => {
  const calls = [];
  const backupPath = resolve(root, "backups/postgres/foundry_platform-fixture.dump.enc");
  const evidencePath = resolve(root, "backups/postgres/restore-verification-fixture.json");
  const result = await runSchemaUpgradeWorkflow({
    root,
    apply: true,
    acknowledgeMaintenanceWindow: true,
    runCommand: async (step) => {
      calls.push(step);
      if (step.id === "encrypted-backup") {
        return { ...step, exitCode: 0, timedOut: false, stdout: `backup=${backupPath}\n`, stderr: "" };
      }
      if (step.id === "isolated-full-table-restore-verification") {
        return { ...step, exitCode: 0, timedOut: false, stdout: `evidence=${evidencePath}\n`, stderr: "" };
      }
      return { ...step, exitCode: 0, timedOut: false, stdout: "ok\n", stderr: "" };
    }
  });
  assert.equal(result.status, "completed");
  assert.equal(result.readinessVerified, true);
  assert.deepEqual(calls.map((step) => step.id), [
    "stop-managed-runtime",
    "stop-martin",
    "encrypted-backup",
    "isolated-full-table-restore-verification",
    "protected-schema-upgrade",
    "post-upgrade-readiness",
    "start-martin",
    "start-managed-runtime"
  ]);
  assert.ok(calls[2].args.includes("-ProtectionGrade"));
  assert.ok(calls[3].args.includes("-FullReconciliation"));
  assert.ok(calls[4].args.includes("--migration-protection-evidence"));
  assert.ok(calls[4].args.includes("--acknowledge-maintenance-window"));
  assert.ok(calls[4].args.includes(evidencePath));
});

test("protected schema upgrade stops before migration when restore verification fails", async () => {
  const calls = [];
  const backupPath = resolve(root, "backups/postgres/foundry_platform-fixture.dump.enc");
  await assert.rejects(runSchemaUpgradeWorkflow({
    root,
    apply: true,
    acknowledgeMaintenanceWindow: true,
    runCommand: async (step) => {
      calls.push(step.id);
      if (step.id === "encrypted-backup") {
        return { ...step, exitCode: 0, timedOut: false, stdout: `backup=${backupPath}\n`, stderr: "" };
      }
      if (["stop-managed-runtime", "stop-martin", "start-martin", "start-managed-runtime"].includes(step.id)) {
        return { ...step, exitCode: 0, timedOut: false, stdout: "", stderr: "" };
      }
      return { ...step, exitCode: 1, timedOut: false, stdout: "", stderr: "restore mismatch" };
    }
  }), /restore mismatch/);
  assert.deepEqual(calls, [
    "stop-managed-runtime",
    "stop-martin",
    "encrypted-backup",
    "isolated-full-table-restore-verification",
    "start-martin",
    "start-managed-runtime"
  ]);
});

test("protected schema upgrade refuses to report success when readiness fails", async () => {
  const backupPath = resolve(root, "backups/postgres/foundry_platform-fixture.dump.enc");
  const evidencePath = resolve(root, "backups/postgres/restore-verification-fixture.json");
  await assert.rejects(runSchemaUpgradeWorkflow({
    root,
    apply: true,
    acknowledgeMaintenanceWindow: true,
    runCommand: async (step) => {
      if (step.id === "encrypted-backup") return { ...step, exitCode: 0, timedOut: false, stdout: `backup=${backupPath}\n`, stderr: "" };
      if (step.id === "isolated-full-table-restore-verification") return { ...step, exitCode: 0, timedOut: false, stdout: `evidence=${evidencePath}\n`, stderr: "" };
      if (step.id === "post-upgrade-readiness") return { ...step, exitCode: 1, timedOut: false, stdout: "not_ready", stderr: "" };
      return { ...step, exitCode: 0, timedOut: false, stdout: "", stderr: "" };
    }
  }), /post-upgrade-readiness failed/);
});

test("schema upgrade command plan has no reset or rebuild bypass", () => {
  const plan = schemaUpgradeCommandPlan(root);
  const applyArgs = plan.find((step) => step.id === "protected-schema-upgrade").args;
  assert.ok(!applyArgs.includes("--rebuild"));
  assert.ok(!applyArgs.includes("--acknowledge-data-reset"));
  assert.ok(applyArgs.includes("--migration-protection-evidence"));
});

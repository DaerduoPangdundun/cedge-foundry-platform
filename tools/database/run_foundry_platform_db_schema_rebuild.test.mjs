import assert from "node:assert/strict";
import { resolve } from "node:path";
import test from "node:test";

import {
  runSchemaRebuildWorkflow,
  schemaRebuildCommandPlan
} from "./run_foundry_platform_db_schema_rebuild.mjs";

const root = resolve("C:/foundry-fixture");

test("protected schema rebuild defaults to a non-mutating plan", async () => {
  let calls = 0;
  const result = await runSchemaRebuildWorkflow({
    root,
    runCommand: async () => { calls += 1; }
  });
  assert.equal(result.status, "planned");
  assert.equal(result.changed, false);
  assert.equal(calls, 0);
  assert.deepEqual(result.plan.map((step) => step.id), [
    "stop-managed-runtime",
    "stop-martin",
    "encrypted-backup",
    "isolated-full-table-restore-verification",
    "protected-schema-rebuild",
    "start-martin",
    "start-managed-runtime"
  ]);
});
test("protected schema rebuild apply requires explicit data reset acknowledgement", async () => {
  await assert.rejects(
    runSchemaRebuildWorkflow({ root, apply: true }),
    /acknowledge-data-reset/
  );
});

test("protected schema rebuild executes backup, full restore verification, then evidence-bound rebuild", async () => {
  const calls = [];
  const backupPath = resolve(root, "backups/postgres/foundry_platform-fixture.dump.enc");
  const evidencePath = resolve(root, "backups/postgres/restore-verification-fixture.json");
  const result = await runSchemaRebuildWorkflow({
    root,
    apply: true,
    acknowledgeDataReset: true,
    runCommand: async (step) => {
      calls.push(step);
      if (step.id === "encrypted-backup") return { ...step, exitCode: 0, timedOut: false, stdout: `backup=${backupPath}\n`, stderr: "" };
      if (step.id === "isolated-full-table-restore-verification") return { ...step, exitCode: 0, timedOut: false, stdout: `evidence=${evidencePath}\n`, stderr: "" };
      return { ...step, exitCode: 0, timedOut: false, stdout: "applied\n", stderr: "" };
    }
  });
  assert.equal(result.status, "completed");
  assert.deepEqual(calls.map((step) => step.id), [
    "stop-managed-runtime",
    "stop-martin",
    "encrypted-backup",
    "isolated-full-table-restore-verification",
    "protected-schema-rebuild",
    "start-martin",
    "start-managed-runtime"
  ]);
  assert.ok(calls[2].args.includes("-ProtectionGrade"));
  assert.ok(calls[3].args.includes("-FullReconciliation"));
  assert.ok(calls[3].args.includes(backupPath));
  assert.ok(calls[4].args.includes("--acknowledge-data-reset"));
  assert.ok(calls[4].args.includes(evidencePath));
});

test("protected schema rebuild stops before reset when restore verification fails", async () => {
  const calls = [];
  const backupPath = resolve(root, "backups/postgres/foundry_platform-fixture.dump.enc");
  await assert.rejects(
    runSchemaRebuildWorkflow({
      root,
      apply: true,
      acknowledgeDataReset: true,
      runCommand: async (step) => {
        calls.push(step.id);
        if (step.id === "encrypted-backup") return { ...step, exitCode: 0, timedOut: false, stdout: `backup=${backupPath}\n`, stderr: "" };
        if (step.id === "stop-managed-runtime" || step.id === "stop-martin"
          || step.id === "start-martin" || step.id === "start-managed-runtime") {
          return { ...step, exitCode: 0, timedOut: false, stdout: "", stderr: "" };
        }
        return { ...step, exitCode: 1, timedOut: false, stdout: "", stderr: "reconciliation failed" };
      }
    }),
    /reconciliation failed/
  );
  assert.deepEqual(calls, [
    "stop-managed-runtime",
    "stop-martin",
    "encrypted-backup",
    "isolated-full-table-restore-verification",
    "start-martin",
    "start-managed-runtime"
  ]);
});

test("schema rebuild command plan binds the direct reset to proof arguments", () => {
  const plan = schemaRebuildCommandPlan(root);
  assert.ok(plan[2].args.includes("-ProtectionGrade"));
  assert.ok(plan[4].args.includes("--rebuild-protection-evidence"));
  assert.ok(plan[4].args.includes("--acknowledge-data-reset"));
  assert.deepEqual(plan.slice(5).map((step) => step.id), ["start-martin", "start-managed-runtime"]);
});

test("protected schema rebuild reports service recovery failure without hiding the primary failure", async () => {
  await assert.rejects(
    runSchemaRebuildWorkflow({
      root,
      apply: true,
      acknowledgeDataReset: true,
      runCommand: async (step) => {
        if (step.id === "stop-managed-runtime") return { ...step, exitCode: 0, timedOut: false, stdout: "", stderr: "" };
        if (step.id === "start-martin") return { ...step, exitCode: 1, timedOut: false, stdout: "", stderr: "martin unavailable" };
        if (step.id === "start-managed-runtime") return { ...step, exitCode: 0, timedOut: false, stdout: "", stderr: "" };
        return { ...step, exitCode: 1, timedOut: false, stdout: "", stderr: "maintenance failed" };
      }
    }),
    /stop-martin failed.*service recovery also failed.*martin unavailable/u
  );
});

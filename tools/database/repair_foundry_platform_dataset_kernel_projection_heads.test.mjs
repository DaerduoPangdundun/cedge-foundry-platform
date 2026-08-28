import assert from "node:assert/strict";
import test from "node:test";

import {
  parseProjectionHeadRepairArgs,
  projectionHeadOrphanCandidatesSql,
  projectionHeadOrphanDeleteSql,
  projectionHeadRepairPrerequisiteSql,
  repairPostgresDatasetKernelProjectionHeads
} from "./repair_foundry_platform_dataset_kernel_projection_heads.mjs";

test("projection-head repair defaults to bounded read-only mode", () => {
  const options = parseProjectionHeadRepairArgs([]);
  assert.equal(options.apply, false);
  assert.equal(options.batchSize, 100);
  assert.equal(options.maxBatches, 10);
});

test("projection-head repair apply remains explicit and bounded", () => {
  const options = parseProjectionHeadRepairArgs([
    "--yes",
    "--namespace",
    "foundry",
    "--batch-size",
    "5000",
    "--max-batches",
    "2"
  ]);
  assert.equal(options.apply, true);
  assert.equal(options.namespace, "foundry");
  assert.equal(options.batchSize, 1000);
  assert.equal(options.maxBatches, 2);
});

test("projection-head repair SQL matches exact ledger identity and never deletes ledger rows", () => {
  const candidates = projectionHeadOrphanCandidatesSql();
  const deletion = projectionHeadOrphanDeleteSql();
  assert.match(candidates, /transactions\.transaction_seq = heads\.transaction_seq/s);
  assert.match(candidates, /transactions\.created_at = heads\.created_at/s);
  assert.match(candidates, /limit \$4/s);
  assert.match(deletion, /for update of heads skip locked/s);
  assert.match(deletion, /delete from platform_dataset_kernel_projection_heads/s);
  assert.doesNotMatch(deletion, /delete from platform_transactions/s);
  assert.match(projectionHeadRepairPrerequisiteSql(), /head_ledger_fk_present/s);
});

test("read-only projection-head repair reports candidates without deletes", async () => {
  const queries = [];
  const client = {
    async query(sql) {
      queries.push(sql);
      if (sql.includes("heads_present")) {
        return {
          rows: [{
            heads_present: true,
            transactions_present: true,
            head_ledger_fk_present: false,
            head_ledger_fk_validated: false
          }],
          rowCount: 1
        };
      }
      if (sql.includes("from platform_dataset_kernel_projection_heads heads")) {
        return { rows: [{ dataset_id: "legacy" }], rowCount: 1 };
      }
      return { rows: [], rowCount: 0 };
    }
  };
  const result = await repairPostgresDatasetKernelProjectionHeads(client, { apply: false });
  assert.equal(result.mode, "read_only");
  assert.equal(result.candidates.length, 1);
  assert.equal(result.applyReady, false);
  assert.equal(queries.some((sql) => sql.includes("delete from")), false);
  assert.equal(queries.at(-1), "commit");
});

test("apply refuses to delete until the head ledger FK exists", async () => {
  const queries = [];
  const client = {
    async query(sql) {
      queries.push(sql);
      if (sql.includes("heads_present")) {
        return {
          rows: [{
            heads_present: true,
            transactions_present: true,
            head_ledger_fk_present: false,
            head_ledger_fk_validated: false
          }],
          rowCount: 1
        };
      }
      if (sql.includes("from platform_dataset_kernel_projection_heads heads")) {
        return { rows: [{ dataset_id: "legacy" }], rowCount: 1 };
      }
      return { rows: [], rowCount: 0 };
    }
  };
  await assert.rejects(
    () => repairPostgresDatasetKernelProjectionHeads(client, { apply: true }),
    /requires platform_dataset_kernel_projection_heads_ledger_fk/u
  );
  assert.equal(queries.at(-1), "rollback");
  assert.equal(queries.some((sql) => sql.includes("delete from")), false);
});

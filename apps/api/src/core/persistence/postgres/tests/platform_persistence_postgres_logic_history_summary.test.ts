import assert from "node:assert/strict";
import test from "node:test";
import type { LogicFunctionRunRecord } from "#shared/logic";
import {
  platformDatasetKernelLogicRunContentDigestEntry,
  platformDatasetKernelLogicRunHistoryContentDigestFromEntries
} from "#shared/platform-dataset-kernel";
import {
  POSTGRES_LOGIC_HISTORY_SUMMARY_PAGE_SIZE,
  summarizePostgresLogicRunHistory
} from "../domains/platform_persistence_postgres_logic_history_summary.js";
import { LOGIC_RUN_EXECUTION_KIND } from "../domains/platform_persistence_postgres_logic_draft_writes.js";

const TEST_TENANT = { organizationId: "platform", spaceId: "platform-default" } as const;

test("Logic history summary scans with a bounded keyset page and replaces pending rows", async () => {
  const persisted = Array.from(
    { length: POSTGRES_LOGIC_HISTORY_SUMMARY_PAGE_SIZE + 2 },
    (_, index) => historyRow(index)
  );
  const replacement = logicRun("run-000005", "logic-replacement");
  const addition = logicRun("run-new", "logic-addition");
  const pageQueries: Query[] = [];
  const client = {
    query: async (sql: string, params?: unknown[]) => {
      if (sql.includes("digest_entry")) {
        pageQueries.push({ sql, params });
        const rows = pageQueries.length === 1
          ? persisted.slice(0, POSTGRES_LOGIC_HISTORY_SUMMARY_PAGE_SIZE)
          : persisted.slice(POSTGRES_LOGIC_HISTORY_SUMMARY_PAGE_SIZE);
        return { rows, rowCount: rows.length };
      }
      return { rows: [], rowCount: 0 };
    },
    release: () => undefined
  };

  const summary = await summarizePostgresLogicRunHistory({
    pool: { connect: async () => client } as never,
    namespace: "foundry",
    filters: TEST_TENANT,
    pending: { runs: [replacement, addition] }
  });

  const expectedEntries = persisted
    .filter((row) => row.record_id !== replacement.runId)
    .map((row) => row.digest_entry)
    .concat(
      platformDatasetKernelLogicRunContentDigestEntry(replacement),
      platformDatasetKernelLogicRunContentDigestEntry(addition)
    );
  assert.equal(summary.rowCount, persisted.length + 1);
  assert.equal(summary.contentDigest, platformDatasetKernelLogicRunHistoryContentDigestFromEntries({
    runEntries: expectedEntries,
    evalRunEntries: []
  }));
  assert.equal(pageQueries.length, 2);
  assert.match(pageQueries[0]!.sql, /order by kind_id, execution_id/);
  assert.doesNotMatch(pageQueries[0]!.sql, /\(kind_id, execution_id\) >/);
  assert.match(pageQueries[1]!.sql, /\(kind_id, execution_id\) > \(\$4, \$5\)/);
  assert.deepEqual(pageQueries[1]!.params?.slice(3), [
    LOGIC_RUN_EXECUTION_KIND,
    persisted[POSTGRES_LOGIC_HISTORY_SUMMARY_PAGE_SIZE - 1]!.cursor_id,
    POSTGRES_LOGIC_HISTORY_SUMMARY_PAGE_SIZE
  ]);
});

test("Logic history summary updates a current multiset digest without rescanning history", async () => {
  const oldEntry = "persisted:run-one";
  const keptEntry = "persisted:run-two";
  const currentDigest = platformDatasetKernelLogicRunHistoryContentDigestFromEntries({
    runEntries: [oldEntry, keptEntry],
    evalRunEntries: []
  });
  const replacement = logicRun("run-one", "logic-replacement");
  const addition = logicRun("run-three", "logic-addition");
  let fullScanQueries = 0;
  const client = {
    query: async (sql: string) => {
      if (sql.includes("from platform_dataset_kernel_primitives")) {
        return { rows: [{ content_digest: currentDigest }], rowCount: 1 };
      }
      if (sql.includes("execution_id = any($4::text[])")) {
        return {
          rows: [{
            kind_id: LOGIC_RUN_EXECUTION_KIND,
            cursor_id: "logic/run/run-one",
            record_id: "run-one",
            digest_entry: oldEntry
          }],
          rowCount: 1
        };
      }
      if (sql.includes("order by kind_id, execution_id")) fullScanQueries += 1;
      return { rows: [], rowCount: 0 };
    },
    release: () => undefined
  };

  const summary = await summarizePostgresLogicRunHistory({
    pool: { connect: async () => client } as never,
    namespace: "foundry",
    filters: TEST_TENANT,
    pending: { runs: [replacement, addition] }
  });

  assert.equal(fullScanQueries, 0);
  assert.equal(summary.rowCount, 3);
  assert.equal(summary.contentDigest, platformDatasetKernelLogicRunHistoryContentDigestFromEntries({
    runEntries: [
      keptEntry,
      platformDatasetKernelLogicRunContentDigestEntry(replacement),
      platformDatasetKernelLogicRunContentDigestEntry(addition)
    ],
    evalRunEntries: []
  }));
});

function historyRow(index: number): {
  kind_id: string;
  cursor_id: string;
  record_id: string;
  digest_entry: string;
} {
  const recordId = `run-${index.toString().padStart(6, "0")}`;
  return {
    kind_id: LOGIC_RUN_EXECUTION_KIND,
    cursor_id: `logic/run/${recordId}`,
    record_id: recordId,
    digest_entry: `persisted:${recordId}`
  };
}

function logicRun(runId: string, functionId: string): LogicFunctionRunRecord {
  return {
    runId,
    functionId,
    status: "completed",
    mode: "read_only",
    startedAt: "2026-08-10T00:00:00.000Z",
    completedAt: "2026-08-10T00:01:00.000Z",
    input: {},
    outputs: {},
    blocks: [],
    trace: [],
    problems: [],
    proposalRequired: false,
    audit: { toolCalls: 0, actionProposals: 0, llmBlocks: 0 }
  };
}

interface Query {
  sql: string;
  params?: unknown[];
}

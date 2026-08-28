import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type {
  LogicDraftRecord,
  LogicEvalRunComparisonRecord,
  LogicEvalRunRecord,
  LogicFunctionRunRecord
} from "#shared/logic";
import { createMemoryPlatformPersistence } from "../../core/persistence/platform_persistence_memory.test_support.js";
import {
  listPlatformDatasetKernelActiveViewTestRecords,
  listPlatformDatasetKernelPrimitiveTestRecords,
  listPlatformDatasetKernelProjectionTestEntries
} from "../../core/persistence/platform_dataset_kernel_projection_test_support.js";
import {
  getPersistedLogicDraft,
  listAllPersistedLogicDrafts,
  listPersistedLogicDrafts,
  persistLogicDraft
} from "./platform_logic_drafts.js";
import {
  getPersistedLogicRun,
  getPersistedLogicRunHistoryActiveView,
  getPersistedLogicRunHistoryKernelRead,
  listPersistedLogicRuns,
  persistLogicRun
} from "./platform_logic_runs.js";
import {
  getPersistedLogicEvalRun,
  listPersistedLogicEvalRuns,
  persistLogicEvalRun
} from "./platform_logic_eval_runs.js";
import {
  getPersistedLogicEvalRunComparison,
  listPersistedLogicEvalRunComparisons,
  persistLogicEvalRunComparison
} from "./platform_logic_eval_comparisons.js";

const STORAGE = { namespace: "logic-storage-test" };
const TENANT_A = { organizationId: "org-logic-a", spaceId: "space-logic-a" };
const TENANT_B = { organizationId: "org-logic-b", spaceId: "space-logic-b" };

describe("platform logic PostgreSQL storage", () => {
  it("fails closed when Logic draft pagination stalls", async () => {
    const persistence = createMemoryPlatformPersistence();
    const logicDrafts = persistence.logicDrafts;
    assert.ok(logicDrafts);
    const stalledCursor = {
      updatedAt: "2026-07-22T00:00:00.000Z",
      draftId: "logic-draft-stalled"
    };
    logicDrafts.listDraftsPage = async () => ({
      drafts: [],
      nextCursor: stalledCursor
    });

    await assert.rejects(
      listAllPersistedLogicDrafts("unused", STORAGE, persistence),
      /Logic draft pagination cursor did not advance/
    );
  });

  it("fails closed when a complete Logic draft scan exceeds its safety budget", async () => {
    const persistence = createMemoryPlatformPersistence();
    const logicDrafts = persistence.logicDrafts;
    assert.ok(logicDrafts);
    const drafts = Array.from({ length: 5_001 }, (_, index) => logicDraft({
      draftId: `logic-draft-bounded-${String(index).padStart(4, "0")}`,
      updatedAt: new Date(Date.UTC(2026, 6, 23, 0, 0, index)).toISOString()
    })).sort((left, right) =>
      right.updatedAt.localeCompare(left.updatedAt) || right.draftId.localeCompare(left.draftId)
    );
    logicDrafts.listDraftsPage = async (_namespace, options = {}) => {
      const start = options.cursor
        ? drafts.findIndex((draft) =>
            draft.updatedAt === options.cursor?.updatedAt
            && draft.draftId === options.cursor?.draftId
          ) + 1
        : 0;
      const page = drafts.slice(start, start + (options.limit ?? 500));
      const next = start + page.length < drafts.length ? page.at(-1) : undefined;
      return {
        drafts: page,
        ...(next ? {
          nextCursor: {
            updatedAt: next.updatedAt,
            draftId: next.draftId
          }
        } : {})
      };
    };

    await assert.rejects(
      listAllPersistedLogicDrafts("unused", STORAGE, persistence),
      /Logic draft complete scan exceeds the 5000-record safety limit/
    );
  });

  it("requires PostgreSQL persistence for Logic state", async () => {
    await assert.rejects(
      () => persistLogicDraft("unused", logicDraft(), STORAGE),
      /PostgreSQL persistence is required for Logic draft storage/
    );
    await assert.rejects(
      () => listPersistedLogicDrafts("unused", 10, STORAGE),
      /PostgreSQL persistence is required for Logic draft storage/
    );
    await assert.rejects(
      () => persistLogicRun("unused", logicRun(), STORAGE),
      /PostgreSQL persistence is required for Logic run storage/
    );
    await assert.rejects(
      () => listPersistedLogicRuns("unused", 10, STORAGE),
      /PostgreSQL persistence is required for Logic run storage/
    );
    await assert.rejects(
      () => persistLogicEvalRun("unused", logicEvalRun(), STORAGE),
      /PostgreSQL persistence is required for Logic eval run storage/
    );
    await assert.rejects(
      () => listPersistedLogicEvalRuns("unused", 10, STORAGE),
      /PostgreSQL persistence is required for Logic eval run storage/
    );
    await assert.rejects(
      () => persistLogicEvalRunComparison("unused", logicComparison(), STORAGE),
      /PostgreSQL persistence is required for Logic eval comparison storage/
    );
    await assert.rejects(
      () => listPersistedLogicEvalRunComparisons("unused", 10, STORAGE),
      /PostgreSQL persistence is required for Logic eval comparison storage/
    );
  });

  it("stores Logic drafts, runs, eval runs, and comparisons only through persistence", async () => {
    const persistence = createMemoryPlatformPersistence();

    await persistLogicDraft("unused", logicDraft(), STORAGE, persistence);
    await persistLogicRun("unused", logicRun(), STORAGE, persistence, TENANT_A);
    await persistLogicEvalRun("unused", logicEvalRun(), STORAGE, persistence, TENANT_A);
    await persistLogicRun("unused", logicRun("run-other-tenant"), STORAGE, persistence, TENANT_B);
    await persistLogicEvalRunComparison("unused", logicComparison(), STORAGE, persistence, TENANT_A);

    assert.equal((await getPersistedLogicDraft("unused", "logic-draft-one", STORAGE, persistence))?.draftId, "logic-draft-one");
    assert.equal((await listPersistedLogicDrafts("unused", 10, STORAGE, persistence, { projectId: "project-one" })).length, 1);
    assert.equal((await getPersistedLogicRun("unused", "run-one", STORAGE, persistence, TENANT_A))?.runId, "run-one");
    assert.equal((await listPersistedLogicRuns("unused", 10, STORAGE, persistence, { projectId: "project-one", ...TENANT_A })).length, 1);
    assert.equal((await getPersistedLogicEvalRun("unused", "eval-one", STORAGE, persistence, TENANT_A))?.evalRunId, "eval-one");
    assert.equal((await listPersistedLogicEvalRuns("unused", 10, STORAGE, persistence, { projectId: "project-one", ...TENANT_A })).length, 1);
    assert.equal((await getPersistedLogicEvalRunComparison("unused", "comparison-one", STORAGE, persistence, TENANT_A))?.comparisonId, "comparison-one");
    assert.equal(await getPersistedLogicEvalRunComparison("unused", "comparison-one", STORAGE, persistence, TENANT_B), null);
    assert.equal((await listPersistedLogicEvalRunComparisons("unused", 10, STORAGE, persistence, TENANT_A)).length, 1);
    assert.equal((await listPersistedLogicEvalRunComparisons("unused", 10, STORAGE, persistence, TENANT_B)).length, 0);

    const summary = await persistence.summary();
    assert.equal(summary.totals.records, 14);
    assert.equal(summary.totals.logicDrafts, 5);
    assert.equal(summary.totals.events, 5);

    const ledgerEntries = await listPlatformDatasetKernelProjectionTestEntries(persistence, {
      namespace: STORAGE.namespace,
      ...TENANT_A
    });
    assert.deepEqual(ledgerEntries.map((entry) => entry.transactionId), [
      "dataset-kernel:logic_run_history:logic-run:run-one",
      "dataset-kernel:logic_run_history:logic-eval-run:eval-one"
    ]);

    const activeViews = await listPlatformDatasetKernelActiveViewTestRecords(persistence, {
      namespace: STORAGE.namespace,
      datasetId: "logic-run-history:project-one:resource-one",
      limit: 10,
      ...TENANT_A
    });
    assert.equal(activeViews.length, 1);
    assert.equal(activeViews[0]?.payload.transactionId, "logic-eval-run:eval-one");
    assert.equal(activeViews[0]?.payload.rowCount, 2);
    const confirmedActiveView = await getPersistedLogicRunHistoryActiveView(STORAGE, persistence, {
      projectId: "project-one",
      resourceId: "resource-one",
      ...TENANT_A
    });
    assert.ok(confirmedActiveView);
    assert.equal(confirmedActiveView.transactionId, "logic-eval-run:eval-one");
    assert.equal(confirmedActiveView.rowCount, 2);
    const historyRead = await getPersistedLogicRunHistoryKernelRead(STORAGE, persistence, {
      projectId: "project-one",
      resourceId: "resource-one",
      ...TENANT_A
    });
    assert.equal(historyRead?.kernelRead.kind, "execution_history_dataset_kernel_read_diagnostic");
    assert.equal(historyRead?.kernelRead.datasetId, "logic-run-history:project-one:resource-one");
    assert.equal(historyRead?.kernelRead.status, "ready");
    assert.equal(historyRead?.kernelRead.recommendedAction, "serve_current_view");
    assert.equal(historyRead?.kernelRead.activeViewTransactionId, "logic-eval-run:eval-one");
    assert.equal(historyRead?.kernelRead.ledgerTransactionId, "dataset-kernel:logic_run_history:logic-eval-run:eval-one");
    assert.equal("proofChain" in (historyRead?.kernelRead ?? {}), false);

    const rowEvents = await listPlatformDatasetKernelPrimitiveTestRecords(persistence, "row_event", {
      namespace: STORAGE.namespace,
      provider: "logic_run_history",
      limit: 10,
      ...TENANT_A
    });
    assert.deepEqual(rowEvents.map((record) => {
      assert.equal("rowId" in record.payload, true);
      return (record.payload as { rowId: string }).rowId;
    }).sort(), [
      "eval-run:eval-one",
      "function-run:run-one"
    ]);

    const schemaGovernance = await listPlatformDatasetKernelPrimitiveTestRecords(persistence, "schema_governance", {
      namespace: STORAGE.namespace,
      limit: 10,
      ...TENANT_A
    });
    assert.deepEqual(schemaGovernance.map((record) => {
      assert.equal("schemaVersion" in record.payload, true);
      return (record.payload as { schemaVersion: string }).schemaVersion;
    }).sort(), [
      "logic-run-history.eval-run.v1",
      "logic-run-history.function-run.v1"
    ]);

    const otherTenantActiveView = await getPersistedLogicRunHistoryActiveView(STORAGE, persistence, {
      projectId: "project-one",
      resourceId: "resource-one",
      ...TENANT_B
    });
    assert.ok(otherTenantActiveView);
    assert.equal(otherTenantActiveView.transactionId, "logic-run:run-other-tenant");
    assert.equal(otherTenantActiveView.rowCount, 1);
  });

  it("summarizes Logic run history without capping active views at the list page size", async () => {
    const persistence = createMemoryPlatformPersistence();

    for (let index = 0; index < 502; index += 1) {
      await persistLogicRun("unused", logicRun(`run-page-${index}`), STORAGE, persistence, TENANT_A);
    }

    const runActiveView = await getPersistedLogicRunHistoryActiveView(STORAGE, persistence, {
      projectId: "project-one",
      resourceId: "resource-one",
      ...TENANT_A
    });
    assert.equal(runActiveView?.rowCount, 502);

    await persistLogicEvalRun("unused", logicEvalRun(), STORAGE, persistence, TENANT_A);

    const evalActiveView = await getPersistedLogicRunHistoryActiveView(STORAGE, persistence, {
      projectId: "project-one",
      resourceId: "resource-one",
      ...TENANT_A
    });
    assert.equal(evalActiveView?.rowCount, 503);
  });

  it("lists all Logic drafts through persistence pages without stopping at the first draft page", async () => {
    const persistence = createMemoryPlatformPersistence();

    for (let index = 0; index < 620; index += 1) {
      await persistLogicDraft(
        "unused",
        logicDraft({
          draftId: `logic-draft-page-${String(index).padStart(3, "0")}`,
          updatedAt: `2026-06-06T00:${String(index % 60).padStart(2, "0")}:00.000Z`,
          publishedFunctionId: `logic.published.logic-draft-page-${String(index).padStart(3, "0")}`
        }),
        STORAGE,
        persistence
      );
    }

    const drafts = await listAllPersistedLogicDrafts("unused", STORAGE, persistence, { projectId: "project-one" });
    assert.equal(drafts.length, 620);
    assert.equal(drafts.some((draft) => draft.draftId === "logic-draft-page-619"), true);
    assert.equal(drafts.some((draft) => draft.draftId === "logic-draft-page-000"), true);
  });
});

function logicDraft(overrides: Partial<LogicDraftRecord> = {}): LogicDraftRecord {
  const draftId = overrides.draftId ?? "logic-draft-one";
  const updatedAt = overrides.updatedAt ?? "2026-06-06T00:00:00.000Z";
  return {
    draftId,
    projectId: "project-one",
    resourceId: "resource-one",
    status: "publish_ready",
    title: { default: "Logic Draft One" },
    definition: {
      id: "logic.test.one",
      title: { default: "Logic Test One" },
      description: { default: "Test logic function" },
      status: "beta",
      inputs: [],
      outputs: [],
      blocks: [],
      toolBindings: [],
      ontologyBinding: { objectTypeIds: [] },
      execution: {
        defaultMode: "read_only",
        allowedModes: ["read_only"]
      },
      evalSuiteIds: [],
      tags: []
    },
    validationProblems: [],
    createdBy: "admin",
    createdAt: "2026-06-06T00:00:00.000Z",
    updatedAt,
    publishedFunctionId: `logic.published.${draftId}`,
    publishedAt: "2026-06-06T00:00:00.000Z",
    publishedBy: "admin",
    ...overrides
  } as unknown as LogicDraftRecord;
}

function logicRun(runId = "run-one"): LogicFunctionRunRecord {
  return {
    runId,
    functionId: "logic.test.one",
    projectId: "project-one",
    resourceId: "resource-one",
    status: "completed",
    mode: "read_only",
    startedAt: "2026-06-06T00:00:00.000Z",
    completedAt: "2026-06-06T00:00:01.000Z",
    input: {},
    outputs: {},
    blocks: [],
    trace: [],
    problems: [],
    proposalRequired: false,
    audit: { toolCalls: 0, actionProposals: 0, llmBlocks: 0 }
  };
}

function logicEvalRun(): LogicEvalRunRecord {
  return {
    evalRunId: "eval-one",
    suiteId: "suite-one",
    functionId: "logic.test.one",
    projectId: "project-one",
    resourceId: "resource-one",
    status: "passing",
    startedAt: "2026-06-06T00:00:00.000Z",
    completedAt: "2026-06-06T00:00:01.000Z",
    mode: "read_only",
    dryRun: true,
    cases: [],
    summary: {
      total: 0,
      passed: 0,
      failed: 0,
      blocked: 0,
      metrics: {}
    },
    problems: []
  };
}

function logicComparison(): LogicEvalRunComparisonRecord {
  return {
    comparisonId: "comparison-one",
    baselineEvalRunId: "eval-baseline",
    candidateEvalRunId: "eval-one",
    suiteId: "suite-one",
    functionId: "logic.test.one",
    generatedAt: "2026-06-06T00:00:00.000Z",
    summary: {
      passRateDelta: 0,
      recoveredCases: 0,
      regressedCases: 0,
      newFailedCases: 0
    },
    cases: []
  } as unknown as LogicEvalRunComparisonRecord;
}

import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import type {
  LogicEvalRunRecord,
  LogicFunctionRunRecord
} from "#shared/logic";
import type { PlatformPersistenceService } from "../../core/persistence/platform_persistence_service.js";
import type {
  PlatformPersistenceRecord
} from "../../core/persistence/platform_persistence_primitives.js";
import { listPersistedLogicEvalRuns } from "./platform_logic_eval_runs.js";
import { listPersistedLogicRuns } from "./platform_logic_runs.js";

describe("platform logic persistence filters", () => {
  it("applies project filters after persistence list queries for function runs", async () => {
    const appRoot = await mkdtemp(join(tmpdir(), "foundry-platform-logic-run-filters-"));
    try {
      const persistence = persistenceIgnoringFilters([
        persistenceRecord("logic-run", "run-a", logicRun("run-a", "project-a")),
        persistenceRecord("logic-run", "run-b", logicRun("run-b", "project-b"))
      ]);

      const rows = await listPersistedLogicRuns(
        appRoot,
        10,
        { namespace: "logic-run-filters" },
        persistence,
        { projectId: "project-a" }
      );

      assert.deepEqual(rows.map((row) => row.runId), ["run-a"]);
    } finally {
      await rm(appRoot, { recursive: true, force: true });
    }
  });

  it("applies project filters after persistence list queries for eval runs", async () => {
    const appRoot = await mkdtemp(join(tmpdir(), "foundry-platform-logic-eval-run-filters-"));
    try {
      const persistence = persistenceIgnoringFilters([
        persistenceRecord("logic-eval-run", "eval-a", logicEvalRun("eval-a", "project-a")),
        persistenceRecord("logic-eval-run", "eval-b", logicEvalRun("eval-b", "project-b"))
      ]);

      const rows = await listPersistedLogicEvalRuns(
        appRoot,
        10,
        { namespace: "logic-eval-run-filters" },
        persistence,
        { projectId: "project-a" }
      );

      assert.deepEqual(rows.map((row) => row.evalRunId), ["eval-a"]);
    } finally {
      await rm(appRoot, { recursive: true, force: true });
    }
  });

  it("keeps user-scoped and legacy function runs private while sharing explicit project runs", async () => {
    const appRoot = await mkdtemp(join(tmpdir(), "foundry-platform-logic-run-identity-"));
    try {
      const persistence = persistenceIgnoringFilters([
        persistenceRecord("logic-run", "own", logicRun("own", "project-a", "owner")),
        persistenceRecord("logic-run", "other", logicRun("other", "project-a", "other")),
        persistenceRecord("logic-run", "shared", {
          ...logicRun("shared", "project-a", "other"),
          executionScope: "project_scoped",
          executionPrincipal: { kind: "project", principalId: "project-runtime-a", projectId: "project-a" }
        }),
        persistenceRecord("logic-run", "legacy-shared-label", {
          ...logicRun("legacy-shared-label", "project-a", "other"),
          executionScope: "project_scoped"
        })
      ]);

      const rows = await listPersistedLogicRuns(
        appRoot,
        10,
        { namespace: "logic-run-identity" },
        persistence,
        { projectId: "project-a", actorId: "owner" }
      );

      assert.deepEqual(rows.map((row) => row.runId).sort(), ["own", "shared"]);
    } finally {
      await rm(appRoot, { recursive: true, force: true });
    }
  });

  it("keeps user-scoped and legacy eval runs private while sharing explicit project runs", async () => {
    const appRoot = await mkdtemp(join(tmpdir(), "foundry-platform-logic-eval-identity-"));
    try {
      const persistence = persistenceIgnoringFilters([
        persistenceRecord("logic-eval-run", "own", logicEvalRun("own", "project-a", "owner")),
        persistenceRecord("logic-eval-run", "other", logicEvalRun("other", "project-a", "other")),
        persistenceRecord("logic-eval-run", "shared", {
          ...logicEvalRun("shared", "project-a", "other"),
          executionScope: "project_scoped",
          executionPrincipal: { kind: "project", principalId: "project-runtime-a", projectId: "project-a" }
        }),
        persistenceRecord("logic-eval-run", "legacy-shared-label", {
          ...logicEvalRun("legacy-shared-label", "project-a", "other"),
          executionScope: "project_scoped"
        })
      ]);

      const rows = await listPersistedLogicEvalRuns(
        appRoot,
        10,
        { namespace: "logic-eval-identity" },
        persistence,
        { projectId: "project-a", actorId: "owner" }
      );

      assert.deepEqual(rows.map((row) => row.evalRunId).sort(), ["own", "shared"]);
    } finally {
      await rm(appRoot, { recursive: true, force: true });
    }
  });
});

function persistenceIgnoringFilters(records: PlatformPersistenceRecord[]): PlatformPersistenceService {
  return {
    status: () => ({ enabled: true, backend: "postgres", state: "ready" }),
    logicDrafts: {
      listRuns: async (_namespace: string, limit: number) => records
        .filter((record) => record.recordType === "logic-run")
        .slice(0, limit)
        .map((record) => record.payload as LogicFunctionRunRecord),
      listEvalRuns: async (_namespace: string, limit: number) => records
        .filter((record) => record.recordType === "logic-eval-run")
        .slice(0, limit)
        .map((record) => record.payload as LogicEvalRunRecord)
    }
  } as unknown as PlatformPersistenceService;
}

function persistenceRecord<T>(recordType: string, recordId: string, payload: T): PlatformPersistenceRecord<T> {
  return {
    namespace: "logic-test",
    area: "logic",
    recordType,
    recordId,
    payload,
    createdAt: "2026-05-24T00:00:00.000Z",
    updatedAt: "2026-05-24T00:00:00.000Z"
  };
}

function logicRun(runId: string, projectId: string, actor?: string): LogicFunctionRunRecord {
  return {
    runId,
    functionId: "logic.filter.test",
    projectId,
    resourceId: `${projectId}-resource`,
    status: "completed",
    mode: "read_only",
    ...(actor ? { actor } : {}),
    startedAt: "2026-05-24T00:00:00.000Z",
    completedAt: "2026-05-24T00:01:00.000Z",
    input: {},
    outputs: {},
    blocks: [],
    trace: [],
    problems: [],
    proposalRequired: false,
    audit: { toolCalls: 0, actionProposals: 0, llmBlocks: 0 }
  };
}

function logicEvalRun(evalRunId: string, projectId: string, actor?: string): LogicEvalRunRecord {
  return {
    evalRunId,
    suiteId: "suite-filter-test",
    functionId: "logic.filter.test",
    projectId,
    resourceId: `${projectId}-resource`,
    status: "passing",
    ...(actor ? { actor } : {}),
    startedAt: "2026-05-24T00:00:00.000Z",
    completedAt: "2026-05-24T00:01:00.000Z",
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

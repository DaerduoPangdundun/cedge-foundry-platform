import assert from "node:assert/strict";
import test from "node:test";
import type { LogicEvalRunRecord, LogicFunctionRunRecord } from "#shared/logic";
import { platformDatasetKernelLogicRunHistoryContentDigest } from "#shared/platform-dataset-kernel";
import {
  LOGIC_EVAL_RUN_EXECUTION_KIND,
  LOGIC_RUN_EXECUTION_KIND,
  PostgresPlatformLogicDraftPersistence,
  upsertPostgresLogicFunctionMonitor,
  upsertPostgresLogicFunctionMonitoringAlert,
  upsertPostgresLogicFunctionAlertNotification,
  upsertPostgresLogicFunctionAlertSubscription
} from "../domains/platform_persistence_postgres_logic_drafts.js";

const startedAt = "2026-07-17T08:00:00.000Z";
const completedAt = "2026-07-17T08:01:00.000Z";
const TEST_TENANT = { organizationId: "platform", spaceId: "platform-default" } as const;

test("Logic run reads use the shared execution kernel and preserve product ordering and filters", async () => {
  const queries: Query[] = [];
  const run = logicRun("run-one");
  const evalRun = logicEvalRun("eval-one");
  const client = {
    query: async (sql: string, params?: unknown[]) => {
      queries.push({ sql, params });
      if (sql.includes("select * from platform_execution_records")) {
        return { rows: [executionRow(LOGIC_RUN_EXECUTION_KIND, "logic/run/run-one", run)], rowCount: 1 };
      }
      if (sql.includes("digest_entry")) {
        return {
          rows: [
            {
              kind_id: LOGIC_RUN_EXECUTION_KIND,
              record_id: run.runId,
              digest_entry: [
                run.runId,
                run.functionId,
                run.status,
                run.startedAt,
                run.completedAt,
                run.blocks.length,
                run.trace.length,
                run.problems.length
              ].join(":")
            },
            {
              kind_id: LOGIC_EVAL_RUN_EXECUTION_KIND,
              record_id: evalRun.evalRunId,
              digest_entry: [
                evalRun.evalRunId,
                evalRun.suiteId,
                evalRun.functionId,
                evalRun.status,
                evalRun.startedAt,
                evalRun.completedAt,
                evalRun.summary.total,
                evalRun.summary.passed,
                evalRun.summary.failed,
                evalRun.summary.blocked
              ].join(":")
            }
          ],
          rowCount: 2
        };
      }
      if (sql.includes("select body") && params?.[3] === LOGIC_RUN_EXECUTION_KIND) {
        return { rows: [{ body: run }], rowCount: 1 };
      }
      if (sql.includes("select body") && params?.[3] === LOGIC_EVAL_RUN_EXECUTION_KIND) {
        return { rows: [{ body: evalRun }], rowCount: 1 };
      }
      return { rows: [], rowCount: 0 };
    },
    release: () => undefined
  };
  const persistence = new PostgresPlatformLogicDraftPersistence({
    connect: async () => client
  } as never, async () => undefined);

  assert.equal((await persistence.getRun("foundry", "run-one", TEST_TENANT))?.runId, "run-one");
  assert.equal((await persistence.listRuns("foundry", 20, {
    ...TEST_TENANT,
    projectId: "project-one",
    resourceId: "logic-one",
    actorId: "member-one"
  }))[0]?.runId, "run-one");
  assert.equal((await persistence.listEvalRuns("foundry", 20, {
    ...TEST_TENANT,
    actorId: "member-one"
  }))[0]?.evalRunId, "eval-one");
  const historySummary = await persistence.summarizeRunHistory("foundry", TEST_TENANT);
  assert.equal(historySummary.rowCount, 2);
  assert.equal(
    historySummary.contentDigest,
    platformDatasetKernelLogicRunHistoryContentDigest({ runs: [run], evalRuns: [evalRun] })
  );
  assert.ok(historySummary.contentDigest.length < 256);

  const sql = queries.map((query) => query.sql).join("\n");
  assert.match(sql, /from platform_execution_records/);
  assert.match(sql, /kind_id = \$4/);
  assert.match(sql, /order by started_at desc, execution_id desc/);
  assert.match(sql, /kind_id in \('platform\.logic\.run', 'platform\.logic\.eval-run'\)/);
  assert.match(sql, /digest_entry/);
  assert.match(sql, /metadata ->> 'logicHistoryDigestEntry'/);
  assert.doesNotMatch(sql, /select kind_id, body/);
  assert.doesNotMatch(sql, /platform_logic_(?:run_refs|runs|eval_run_refs|eval_runs)/);
  const filtered = queries.find((query) =>
    query.sql.includes("select body") && query.params?.[3] === LOGIC_RUN_EXECUTION_KIND
  );
  assert.deepEqual(filtered?.params, [
    "platform",
    "platform-default",
    "foundry",
    LOGIC_RUN_EXECUTION_KIND,
    "project-one",
    "logic-one",
    "member-one",
    20
  ]);
  assert.match(filtered?.sql ?? "", /body->>'executionScope' = 'project_scoped'/);
  assert.match(filtered?.sql ?? "", /body->'executionPrincipal'->>'kind' = 'project'/);
  assert.match(filtered?.sql ?? "", /body->'executionPrincipal'->>'projectId'/);
  assert.match(filtered?.sql ?? "", /body->>'actor' = \$7/);
  const filteredEval = queries.find((query) =>
    query.sql.includes("select body") && query.params?.[3] === LOGIC_EVAL_RUN_EXECUTION_KIND
  );
  assert.deepEqual(filteredEval?.params, [
    "platform",
    "platform-default",
    "foundry",
    LOGIC_EVAL_RUN_EXECUTION_KIND,
    "member-one",
    20
  ]);
  assert.match(filteredEval?.sql ?? "", /body->'executionPrincipal'->>'kind' = 'project'/);
  assert.match(filteredEval?.sql ?? "", /body->>'actor' = \$5/);
});

test("Function monitoring aggregates p95 and failure audiences in PostgreSQL scope", async () => {
  const queries: Query[] = [];
  const client = {
    query: async (sql: string, params?: unknown[]) => {
      queries.push({ sql, params });
      if (sql.includes("with matching as")) {
        return {
          rows: [{
            runs: 3,
            completed: 1,
            failures: 2,
            user_facing_failures: 1,
            duration_p95_ms: 290,
            last_run_at: new Date("2026-07-25T00:00:00.000Z"),
            versions: [{
              version: "1.0.0",
              runs: 3,
              failures: 2,
              userFacingFailures: 1,
              nonUserFacingFailures: 1,
              durationP95Ms: 290
            }]
          }],
          rowCount: 1
        };
      }
      return { rows: [], rowCount: 0 };
    },
    release: () => undefined
  };
  const persistence = new PostgresPlatformLogicDraftPersistence({
    connect: async () => client
  } as never, async () => undefined);

  const summary = await persistence.summarizeFunctionMonitoring(
    "foundry",
    "logic.search",
    "2026-07-24T00:00:00.000Z",
    "2026-07-26T00:00:00.000Z",
    { ...TEST_TENANT, projectId: "project-one", resourceId: "logic-one" }
  );
  assert.equal(summary.durationP95Ms, 290);
  assert.equal(summary.userFacingFailures, 1);
  assert.equal(summary.nonUserFacingFailures, 1);
  const query = queries.find((candidate) => candidate.sql.includes("with matching as"));
  assert.match(query?.sql ?? "", /percentile_cont\(0\.95\)/);
  assert.match(query?.sql ?? "", /problem ->> 'audience' = 'user'/);
  assert.deepEqual(query?.params, [
    "platform",
    "platform-default",
    "foundry",
    LOGIC_RUN_EXECUTION_KIND,
    ["logic.search"],
    "2026-07-24T00:00:00.000Z",
    "2026-07-26T00:00:00.000Z",
    "project-one",
    "logic-one"
  ]);
});

test("summarizes a dynamic Function scope with one tenant-scoped query", async () => {
  const queries: Array<{ sql: string; params?: unknown[] }> = [];
  const client = {
    query: async (sql: string, params?: unknown[]) => {
      queries.push({ sql, params });
      if (sql.includes("with matching as")) {
        return {
          rows: [{
            runs: 2,
            completed: 0,
            failures: 2,
            user_facing_failures: 0,
            duration_p95_ms: 100,
            last_run_at: new Date("2026-07-25T00:00:00.000Z"),
            versions: []
          }],
          rowCount: 1
        };
      }
      return { rows: [], rowCount: 0 };
    },
    release: () => undefined
  };
  const persistence = new PostgresPlatformLogicDraftPersistence({
    connect: async () => client
  } as never, async () => undefined);

  const summary = await persistence.summarizeFunctionsMonitoring(
    "foundry",
    ["logic.beta", "logic.alpha", "logic.beta"],
    "2026-07-24T00:00:00.000Z",
    "2026-07-26T00:00:00.000Z",
    { ...TEST_TENANT, projectId: "project-one" }
  );
  assert.equal(summary.failures, 2);
  const query = queries.find((candidate) => candidate.sql.includes("with matching as"));
  assert.match(query?.sql ?? "", /metadata ->> 'functionId' = any\(\$5::text\[\]\)/);
  assert.deepEqual(query?.params?.[4], ["logic.beta", "logic.alpha"]);
  assert.equal(query?.params?.[7], "project-one");
});

test("Function monitor configuration and alert transitions use dedicated tables", async () => {
  const queries: Query[] = [];
  const client = {
    query: async (sql: string, params?: unknown[]) => {
      queries.push({ sql, params });
      return { rows: [], rowCount: 1 };
    }
  };
  const tenant = { organizationId: "org", spaceId: "space" };
  await upsertPostgresLogicFunctionMonitor(client as never, {
    kind: "logic-function-monitor.upsert",
    namespace: "foundry",
    ...tenant,
    monitor: {
      monitorId: "monitor-one",
      functionId: "logic.search",
      title: "Reliability",
      rules: [{
        ruleId: "failures",
        kind: "failures",
        threshold: 1,
        windowMinutes: 60,
        severity: "critical",
        enabled: true
      }],
      createdAt: startedAt,
      createdBy: "operator",
      updatedAt: startedAt,
      updatedBy: "operator",
      nextEvaluationAt: completedAt
    }
  });
  await upsertPostgresLogicFunctionMonitoringAlert(client as never, {
    kind: "logic-function-monitoring-alert.upsert",
    namespace: "foundry",
    ...tenant,
    alert: {
      alertId: "monitor-one:failures",
      monitorId: "monitor-one",
      ruleId: "failures",
      functionId: "logic.search",
      status: "active",
      severity: "critical",
      observedValue: 2,
      threshold: 1,
      windowMinutes: 60,
      openedAt: startedAt,
      changedAt: startedAt
    },
    event: {
      eventId: "event-one",
      alertId: "monitor-one:failures",
      monitorId: "monitor-one",
      ruleId: "failures",
      functionId: "logic.search",
      action: "opened",
      severity: "critical",
      observedValue: 2,
      threshold: 1,
      timestamp: startedAt
    }
  });
  await upsertPostgresLogicFunctionAlertSubscription(client as never, {
    kind: "logic-function-alert-subscription.upsert",
    namespace: "foundry",
    ...tenant,
    subscription: {
      subscriptionId: "subscription-one",
      functionId: "logic.search",
      monitorId: "monitor-one",
      userId: "subscriber",
      enabled: true,
      minimumSeverity: "warning",
      notifyOn: ["opened", "resolved"],
      createdAt: startedAt,
      updatedAt: startedAt
    }
  });
  await upsertPostgresLogicFunctionAlertNotification(client as never, {
    kind: "logic-function-alert-notification.upsert",
    namespace: "foundry",
    ...tenant,
    notification: {
      notificationId: "notification-one",
      subscriptionId: "subscription-one",
      functionId: "logic.search",
      monitorId: "monitor-one",
      alertId: "monitor-one:failures",
      eventId: "event-one",
      userId: "subscriber",
      channel: "foundry_inbox",
      subject: "Critical Function monitor opened",
      body: "Reliability: observed 2, threshold 1.",
      severity: "critical",
      action: "opened",
      deliveredAt: startedAt
    }
  });
  const sql = queries.map((query) => query.sql).join("\n");
  assert.match(sql, /insert into platform_logic_function_monitors/);
  assert.match(sql, /next_evaluation_at/);
  assert.match(sql, /insert into platform_logic_function_monitoring_alerts/);
  assert.match(sql, /insert into platform_logic_function_monitoring_alert_events/);
  assert.match(sql, /insert into platform_logic_function_alert_subscriptions/);
  assert.match(sql, /insert into platform_logic_function_alert_notifications/);
  assert.doesNotMatch(sql, /platform_records/);
});

test("Function monitor scheduler queries due rows through tenant-scoped dedicated storage", async () => {
  const queries: Query[] = [];
  const monitor = {
    monitorId: "monitor-one",
    functionId: "logic.search",
    title: "Reliability",
    rules: [],
    createdAt: startedAt,
    createdBy: "operator",
    updatedAt: startedAt,
    updatedBy: "operator",
    nextEvaluationAt: completedAt
  };
  const client = {
    query: async (sql: string, params?: unknown[]) => {
      queries.push({ sql, params });
      if (sql.includes("from platform_logic_function_monitors")) {
        return { rows: [{ payload: monitor }], rowCount: 1 };
      }
      return { rows: [], rowCount: 0 };
    },
    release: () => undefined
  };
  const persistence = new PostgresPlatformLogicDraftPersistence({
    connect: async () => client
  } as never, async () => undefined);

  const due = await persistence.listDueFunctionMonitors(
    "foundry",
    "2026-07-25T08:00:00.000Z",
    25,
    { organizationId: "org", spaceId: "space" }
  );
  assert.equal(due[0]?.monitorId, "monitor-one");
  const query = queries.find((candidate) => candidate.sql.includes("next_evaluation_at <="));
  assert.deepEqual(query?.params, [
    "org",
    "space",
    "foundry",
    "2026-07-25T08:00:00.000Z",
    25
  ]);
});

interface Query {
  sql: string;
  params?: unknown[];
}

function executionRow(kindId: string, executionId: string, body: unknown) {
  return {
    organization_id: "platform",
    space_id: "platform-default",
    namespace: "foundry",
    execution_id: executionId,
    kind_id: kindId,
    parent_execution_id: null,
    project_id: "project-one",
    resource_id: "logic-one",
    status: "completed",
    current_attempt: 1,
    max_attempts: 1,
    priority: 0,
    queued_at: startedAt,
    started_at: startedAt,
    finished_at: completedAt,
    body,
    metadata: {},
    revision: 1,
    created_at: startedAt,
    created_by: null,
    updated_at: completedAt,
    updated_by: null
  };
}

function logicRun(runId: string): LogicFunctionRunRecord {
  return {
    runId,
    functionId: "logic-one",
    projectId: "project-one",
    resourceId: "logic-one",
    status: "completed",
    mode: "read_only",
    startedAt,
    completedAt,
    input: {},
    outputs: {},
    blocks: [],
    trace: [],
    problems: [],
    proposalRequired: false,
    audit: { toolCalls: 0, actionProposals: 0, llmBlocks: 0 }
  };
}

function logicEvalRun(evalRunId: string): LogicEvalRunRecord {
  return {
    evalRunId,
    suiteId: "suite-one",
    functionId: "logic-one",
    status: "passing",
    mode: "read_only",
    dryRun: true,
    startedAt,
    completedAt,
    cases: [],
    summary: { total: 0, passed: 0, failed: 0, blocked: 0, metrics: {} },
    problems: []
  };
}

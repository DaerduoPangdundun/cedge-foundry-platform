import assert from "node:assert/strict";
import test from "node:test";
import type { LogicFunctionDefinition, LogicFunctionRunRecord } from "#shared/logic";
import { createMemoryPlatformPersistence } from "../../core/persistence/platform_persistence_memory.test_support.js";
import {
  listDueLogicFunctionMonitors,
  listLogicFunctionMonitors,
  reconcileLogicFunctionMonitors,
  upsertLogicFunctionAlertSubscription,
  upsertLogicFunctionMonitor
} from "./platform_logic_monitor_rules.js";

test("persists Function monitor rules and opens then resolves alert lifecycle state", async () => {
  const persistence = createMemoryPlatformPersistence();
  const storage = { namespace: "test" };
  const tenant = { organizationId: "org", spaceId: "space" };
  const definition = functionDefinition();
  const monitor = await upsertLogicFunctionMonitor(
    persistence,
    storage,
    {
      functionId: definition.id,
      title: "Production reliability",
      rules: [{
        ruleId: "failures",
        kind: "failures",
        threshold: 1,
        windowMinutes: 30,
        severity: "critical",
        enabled: true
      }]
    },
    definition,
    "operator",
    tenant
  );
  assert.match(monitor.monitorId, /^function-monitor-/);
  const subscription = await upsertLogicFunctionAlertSubscription(
    persistence,
    storage,
    {
      functionId: definition.id,
      monitorId: monitor.monitorId,
      enabled: true,
      minimumSeverity: "warning",
      notifyOn: ["opened", "resolved"]
    },
    definition,
    "subscriber",
    tenant
  );
  assert.equal(subscription.userId, "subscriber");
  assert.equal(
    (await listDueLogicFunctionMonitors(
      persistence,
      storage,
      monitor.nextEvaluationAt ?? monitor.updatedAt,
      10,
      tenant
    )).length,
    1
  );

  await persistence.writeBatch([{
    kind: "logic-run.upsert",
    namespace: "test",
    ...tenant,
    run: failedRun()
  }]);

  const opened = await reconcileLogicFunctionMonitors(
    persistence,
    storage,
    definition,
    tenant,
    new Date("2026-07-25T00:10:00.000Z")
  );
  assert.equal(opened[0]?.status, "active");
  assert.equal(opened[0]?.observedValue, 1);
  const afterEvaluation = await listLogicFunctionMonitors(persistence, storage, definition.id, tenant);
  assert.equal(afterEvaluation.monitors[0]?.lastEvaluatedAt, "2026-07-25T00:10:00.000Z");
  assert.equal(afterEvaluation.monitors[0]?.nextEvaluationAt, "2026-07-25T00:13:00.000Z");
  assert.equal(
    (await listDueLogicFunctionMonitors(
      persistence,
      storage,
      "2026-07-25T00:10:00.000Z",
      10,
      tenant
    )).length,
    0
  );

  const resolved = await reconcileLogicFunctionMonitors(
    persistence,
    storage,
    definition,
    tenant,
    new Date("2026-07-25T02:00:00.000Z")
  );
  assert.equal(resolved[0]?.status, "resolved");
  const listed = await listLogicFunctionMonitors(persistence, storage, definition.id, tenant);
  assert.equal(listed.monitors.length, 1);
  assert.equal(listed.alerts[0]?.status, "resolved");
  assert.deepEqual(listed.events.map((event) => event.action), ["resolved", "opened"]);
  assert.deepEqual(listed.notifications.map((notification) => notification.action), ["resolved", "opened"]);
  assert.equal(listed.notifications[0]?.channel, "foundry_inbox");
});

test("rejects unsupported or non-integral Function failure rules", async () => {
  const persistence = createMemoryPlatformPersistence();
  await assert.rejects(
    upsertLogicFunctionMonitor(
      persistence,
      { namespace: "test" },
      {
        functionId: "logic.search",
        title: "Invalid",
        rules: [{
          ruleId: "failures",
          kind: "failures",
          threshold: 1.5,
          windowMinutes: 30,
          severity: "warning",
          enabled: true
        }]
      },
      functionDefinition(),
      "operator",
      { organizationId: "org", spaceId: "space" }
    ),
    /failure thresholds must be integers/
  );
});

test("re-resolves dynamic monitor scopes as scoped Functions change", async () => {
  const persistence = createMemoryPlatformPersistence();
  const storage = { namespace: "test" };
  const tenant = { organizationId: "org", spaceId: "space" };
  const definition = functionDefinition();
  let resolvedFunctionIds = ["logic.worker-a"];
  const resolveScope = async () => ({
    functionIds: resolvedFunctionIds,
    diagnostics: [],
    resourceFound: true
  });
  const monitor = await upsertLogicFunctionMonitor(
    persistence,
    storage,
    {
      functionId: definition.id,
      title: "Workshop reliability",
      scope: {
        kind: "workshop",
        projectId: "project",
        resourceId: "workshop-one"
      },
      rules: [{
        ruleId: "failures",
        kind: "failures",
        threshold: 1,
        windowMinutes: 30,
        severity: "warning",
        enabled: true
      }]
    },
    definition,
    "operator",
    tenant,
    resolveScope
  );
  assert.deepEqual(monitor.resolvedFunctionIds, ["logic.worker-a"]);

  resolvedFunctionIds = ["logic.worker-b"];
  await persistence.writeBatch([
    {
      kind: "logic-run.upsert",
      namespace: "test",
      ...tenant,
      run: failedRunFor("worker-a-failure", "logic.worker-a")
    },
    {
      kind: "logic-run.upsert",
      namespace: "test",
      ...tenant,
      run: failedRunFor("worker-b-failure", "logic.worker-b")
    }
  ]);
  const alerts = await reconcileLogicFunctionMonitors(
    persistence,
    storage,
    definition,
    tenant,
    new Date("2026-07-25T00:10:00.000Z"),
    undefined,
    resolveScope
  );
  assert.equal(alerts[0]?.observedValue, 1);
  const listed = await listLogicFunctionMonitors(persistence, storage, definition.id, tenant);
  assert.deepEqual(listed.monitors[0]?.resolvedFunctionIds, ["logic.worker-b"]);
  assert.equal(listed.monitors[0]?.scopeResolvedAt, "2026-07-25T00:10:00.000Z");
});

test("records a missing dynamic resource as a diagnostic without poisoning reconciliation", async () => {
  const persistence = createMemoryPlatformPersistence();
  const storage = { namespace: "test" };
  const tenant = { organizationId: "org", spaceId: "space" };
  const definition = functionDefinition();
  let resourceFound = true;
  const resolveScope = async () => resourceFound
    ? { functionIds: ["logic.worker"], diagnostics: [], resourceFound: true }
    : {
        functionIds: [],
        diagnostics: ["Workshop resource 'workshop-one' is no longer available."],
        resourceFound: false
      };
  await upsertLogicFunctionMonitor(
    persistence,
    storage,
    {
      functionId: definition.id,
      title: "Workshop lifecycle",
      scope: { kind: "workshop", projectId: "project", resourceId: "workshop-one" },
      rules: [{
        ruleId: "failures",
        kind: "failures",
        threshold: 1,
        windowMinutes: 30,
        severity: "warning",
        enabled: true
      }]
    },
    definition,
    "operator",
    tenant,
    resolveScope
  );

  resourceFound = false;
  await reconcileLogicFunctionMonitors(
    persistence,
    storage,
    definition,
    tenant,
    new Date("2026-07-25T00:10:00.000Z"),
    undefined,
    resolveScope
  );
  const listed = await listLogicFunctionMonitors(persistence, storage, definition.id, tenant);
  assert.deepEqual(listed.monitors[0]?.resolvedFunctionIds, []);
  assert.deepEqual(listed.monitors[0]?.scopeDiagnostics, [
    "Workshop resource 'workshop-one' is no longer available."
  ]);
  assert.equal(listed.monitors[0]?.nextEvaluationAt, "2026-07-25T00:13:00.000Z");
});

function functionDefinition(): LogicFunctionDefinition {
  return {
    id: "logic.search",
    title: "Search",
    description: "Search",
    version: "1.0.0",
    status: "stable",
    inputs: [],
    outputs: [],
    blocks: [],
    toolBindings: [],
    actionBindings: [],
    ontologyBinding: { objectTypeIds: [], readPolicy: "current_user" },
    execution: {
      defaultMode: "read_only",
      allowedModes: ["read_only"],
      reviewPolicy: "none",
      auditLevel: "full"
    },
    evalSuiteIds: [],
    tags: [],
    projectBinding: { projectId: "project", resourceId: "resource" },
    updatedAt: "2026-07-25T00:00:00.000Z"
  };
}

function failedRun(): LogicFunctionRunRecord {
  return failedRunFor("failed-run", "logic.search");
}

function failedRunFor(runId: string, functionId: string): LogicFunctionRunRecord {
  return {
    runId,
    functionId,
    functionVersion: "1.0.0",
    projectId: "project",
    resourceId: "resource",
    status: "failed",
    mode: "read_only",
    startedAt: "2026-07-25T00:05:00.000Z",
    completedAt: "2026-07-25T00:05:01.000Z",
    input: {},
    outputs: {},
    blocks: [],
    trace: [],
    problems: [{
      id: "failure",
      severity: "error",
      code: "RUNTIME_FAILURE",
      message: "failure",
      audience: "operator"
    }],
    proposalRequired: false,
    audit: { toolCalls: 0, actionProposals: 0, llmBlocks: 0 }
  };
}

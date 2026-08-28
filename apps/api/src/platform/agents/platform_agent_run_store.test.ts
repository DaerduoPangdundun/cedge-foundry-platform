import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { PlatformAgentRunRecord } from "#shared/agents";
import { createMemoryPlatformPersistence } from "../../core/persistence/platform_persistence_memory.test_support.js";
import {
  listPlatformDatasetKernelActiveViewTestRecords,
  listPlatformDatasetKernelPrimitiveTestRecords,
  listPlatformDatasetKernelProjectionTestEntries
} from "../../core/persistence/platform_dataset_kernel_projection_test_support.js";
import { createPlatformAgentRunStore } from "./platform_agent_run_store.js";
import { createPlatformAgentRuntimeSession } from "./platform_agent_runtime_session.js";

const NAMESPACE = "agent-run-store-lightweight-test";
const TENANT_A = { organizationId: "org-agent-a", spaceId: "space-agent-a" };
const TENANT_B = { organizationId: "org-agent-b", spaceId: "space-agent-b" };

describe("platform agent run store lightweight history records", () => {
  it("writes compact Agent run records without DatasetKernel history primitives", async () => {
    const persistence = createMemoryPlatformPersistence();
    const store = createPlatformAgentRunStore({
      area: "agents",
      namespace: NAMESPACE,
      persistence
    });
    const longRun = agentRunRecord("agent-run-one", "2026-06-22T05:00:00.000Z");
    longRun.input = "I".repeat(2_400);
    longRun.answer = "A".repeat(16_245);
    const restorableRun = agentRunRecord("agent-run-two", "2026-06-22T05:01:00.000Z");
    restorableRun.answer = JSON.stringify({ summary: "S".repeat(1_700) });
    restorableRun.conversationId = "ri.aip-agents..session.session-two";
    restorableRun.sessionLogEvents = [
      {
        time: restorableRun.generatedAt,
        uid: restorableRun.audit.actor,
        traceId: restorableRun.runId,
        owning_rid: restorableRun.resourceId,
        content: {
          event_name: "final_response",
          payload: {
            session_rid: restorableRun.conversationId,
            response: {
              type: "chatbot_response",
              content: [{ text: { content: restorableRun.answer } }]
            }
          }
        }
      }
    ];

    const returned = await store.saveRun(longRun, TENANT_A);
    await store.saveRun(restorableRun, TENANT_A);
    await store.saveRun(agentRunRecord("agent-run-other-tenant", "2026-06-22T05:02:00.000Z"), TENANT_B);

    assert.equal(returned.input.length, 2_400);
    assert.equal(returned.answer.length, 16_245);
    assert.equal(returned.toolCalls.length, 1);

    const runs = await store.listRunRecords("agent-one", 10, {
      projectId: "project-one",
      resourceId: "resource-one",
      resourceType: "runtime-agent",
      ...TENANT_A
    });
    assert.deepEqual(
      runs.map((run) => run.runId),
      ["agent-run-two", "agent-run-one"]
    );
    const compactRun = runs.find((run) => run.runId === "agent-run-one");
    assert.ok(compactRun);
    assert.equal(compactRun.input.length, 2_000);
    assert.equal(compactRun.answer.length, 16_000);
    assert.deepEqual(compactRun.toolCalls, [
      {
        name: "agent.search_platform_context",
        permission: "read",
        ok: true,
        resultSummary: "Found context"
      }
    ]);
    assert.deepEqual(compactRun.trace, []);
    assert.deepEqual(compactRun.validation.issues, []);
    assert.equal(compactRun.audit.toolCalls, 1);
    assert.deepEqual(compactRun.audit.resultRefs, []);
    assert.equal(runs.find((run) => run.runId === "agent-run-two")?.answer, restorableRun.answer);

    const sessionEvents = await persistence.listEvents?.({
      namespace: NAMESPACE,
      area: "agents",
      eventTypes: ["agents.session.log"],
      limit: 10,
      ...TENANT_A
    });
    assert.equal(sessionEvents?.length, 1);
    assert.equal(sessionEvents?.[0]?.recordId, "agent-run-two:0");
    assert.deepEqual(sessionEvents?.[0]?.payload.sessionLogEvent, restorableRun.sessionLogEvents[0]);

    const ledgerEntries = await listPlatformDatasetKernelProjectionTestEntries(persistence, {
      namespace: NAMESPACE,
      ...TENANT_A
    });
    assert.deepEqual(
      ledgerEntries.map((entry) => entry.transactionId),
      []
    );

    const activeViews = await listPlatformDatasetKernelActiveViewTestRecords(persistence, {
      namespace: NAMESPACE,
      datasetId: "agent-run-history:agent-one:project-one:resource-one",
      limit: 10,
      ...TENANT_A
    });
    assert.equal(activeViews.length, 0);
    const confirmedActiveView = await store.runHistoryActiveView("agent-one", {
      projectId: "project-one",
      resourceId: "resource-one",
      resourceType: "runtime-agent",
      ...TENANT_A
    });
    assert.equal(confirmedActiveView, undefined);
    const historyRead = await store.runHistoryKernelRead("agent-one", {
      projectId: "project-one",
      resourceId: "resource-one",
      resourceType: "runtime-agent",
      ...TENANT_A
    });
    assert.equal(historyRead, undefined);

    const rowEvents = await listPlatformDatasetKernelPrimitiveTestRecords(persistence, "row_event", {
      namespace: NAMESPACE,
      provider: "agent_run_history",
      limit: 10,
      ...TENANT_A
    });
    assert.deepEqual(rowEvents, []);

    const schemaGovernance = await listPlatformDatasetKernelPrimitiveTestRecords(persistence, "schema_governance", {
      namespace: NAMESPACE,
      provider: "agent_run_history",
      limit: 10,
      ...TENANT_A
    });
    assert.deepEqual(schemaGovernance, []);

    const otherTenantActiveView = await store.runHistoryActiveView("agent-one", {
      projectId: "project-one",
      resourceId: "resource-one",
      resourceType: "runtime-agent",
      ...TENANT_B
    });
    assert.equal(otherTenantActiveView, undefined);
  });

  it("writes Agent run feedback updates without DatasetKernel history primitives", async () => {
    const persistence = createMemoryPlatformPersistence();
    const store = createPlatformAgentRunStore({
      area: "agents",
      namespace: NAMESPACE,
      persistence
    });
    const run = agentRunRecord("agent-run-feedback", "2026-06-22T05:10:00.000Z");

    await store.saveRun(run, TENANT_A);
    await store.saveRunFeedback(
      run,
      {
        rating: "helpful",
        comment: "Good answer",
        actor: "reviewer",
        createdAt: "2026-06-22T05:11:00.000Z"
      },
      TENANT_A
    );

    const runs = await store.listRunRecords("agent-one", 10, {
      projectId: "project-one",
      resourceId: "resource-one",
      resourceType: "runtime-agent",
      ...TENANT_A
    });
    assert.equal(runs[0]?.runId, "agent-run-feedback");
    assert.equal(runs[0]?.feedback?.rating, "helpful");

    const rowEvents = await listPlatformDatasetKernelPrimitiveTestRecords(persistence, "row_event", {
      namespace: NAMESPACE,
      provider: "agent_run_history",
      limit: 10,
      ...TENANT_A
    });
    assert.deepEqual(rowEvents, []);

    const activeView = await store.runHistoryActiveView("agent-one", {
      projectId: "project-one",
      resourceId: "resource-one",
      resourceType: "runtime-agent",
      ...TENANT_A
    });
    assert.equal(activeView, undefined);

    const ledgerEntries = await listPlatformDatasetKernelProjectionTestEntries(persistence, {
      namespace: NAMESPACE,
      ...TENANT_A
    });
    assert.deepEqual(
      ledgerEntries.map((entry) => entry.transactionId),
      []
    );
  });

  it("deletes only scoped Agent Studio test runs and records an audit event", async () => {
    const persistence = createMemoryPlatformPersistence();
    const store = createPlatformAgentRunStore({
      area: "agents",
      namespace: NAMESPACE,
      persistence
    });
    const testRun = agentRunRecord("agent-test-run-delete", "2026-06-22T05:15:00.000Z");
    testRun.runMode = "test";
    const publishedRun = agentRunRecord("agent-published-run-keep", "2026-06-22T05:16:00.000Z");
    publishedRun.runMode = "published";
    await store.saveRun(testRun, TENANT_A);
    await store.saveRun(publishedRun, TENANT_A);

    await store.deleteTestRunRecord(testRun.runId, {
      projectId: testRun.projectId,
      resourceId: testRun.resourceId,
      resourceType: testRun.resourceType,
      ...TENANT_A
    });

    assert.equal((await store.loadRunRecord(testRun.runId, TENANT_A))?.historyStatus, "deleted");
    assert.equal(
      (
        await store.listRunRecords(testRun.agentId, 10, {
          projectId: testRun.projectId,
          resourceId: testRun.resourceId,
          resourceType: testRun.resourceType,
          ...TENANT_A
        })
      ).some((run) => run.runId === testRun.runId),
      false
    );
    await assert.rejects(
      () =>
        store.deleteTestRunRecord(publishedRun.runId, {
          projectId: publishedRun.projectId,
          resourceId: publishedRun.resourceId,
          resourceType: publishedRun.resourceType,
          ...TENANT_A
        }),
      /only Agent Studio test runs can be deleted/u
    );
    const deletionEvents = await persistence.listEvents?.({
      namespace: NAMESPACE,
      area: "agents",
      eventTypes: ["agents.test_run.deleted"],
      limit: 10,
      ...TENANT_A
    });
    assert.equal(deletionEvents?.length, 1);
    assert.equal(deletionEvents?.[0]?.payload.runId, testRun.runId);
  });

  it("soft-deletes every run in a conversation while preserving unrelated history", async () => {
    const persistence = createMemoryPlatformPersistence();
    const store = createPlatformAgentRunStore({
      area: "agents",
      namespace: NAMESPACE,
      persistence
    });
    const first = agentRunRecord("agent-conversation-run-one", "2026-06-22T05:17:00.000Z");
    first.conversationId = "conversation-delete";
    first.runMode = "published";
    const second = agentRunRecord("agent-conversation-run-two", "2026-06-22T05:18:00.000Z");
    second.conversationId = "conversation-delete";
    second.runMode = "test";
    const unrelated = agentRunRecord("agent-conversation-run-keep", "2026-06-22T05:19:00.000Z");
    unrelated.conversationId = "conversation-keep";
    await store.saveRun(first, TENANT_A);
    await store.saveRun(second, TENANT_A);
    await store.saveRun(unrelated, TENANT_A);

    const deleted = await store.deleteConversationRunRecords(first.agentId, "conversation-delete", {
      projectId: first.projectId,
      resourceId: first.resourceId,
      resourceType: first.resourceType,
      ...TENANT_A
    });

    assert.deepEqual(deleted.map((run) => run.runId).sort(), [first.runId, second.runId].sort());
    assert.equal((await store.loadRunRecord(first.runId, TENANT_A))?.historyStatus, "deleted");
    assert.equal((await store.loadRunRecord(second.runId, TENANT_A))?.historyStatus, "deleted");
    assert.deepEqual(
      (
        await store.listRunRecords(first.agentId, 10, {
          projectId: first.projectId,
          resourceId: first.resourceId,
          resourceType: first.resourceType,
          ...TENANT_A
        })
      ).map((run) => run.runId),
      [unrelated.runId]
    );
    const events = await persistence.listEvents?.({
      namespace: NAMESPACE,
      area: "agents",
      eventTypes: ["agents.conversation.deleted"],
      limit: 10,
      ...TENANT_A
    });
    assert.equal(events?.length, 2);
  });

  it("preserves speech media outputs when mapping a published run response", () => {
    const store = createPlatformAgentRunStore({
      area: "agents",
      namespace: NAMESPACE
    });
    const run = agentRunRecord("agent-run-speech", "2026-06-22T05:20:00.000Z");
    run.mediaOutputs = [
      {
        kind: "audio",
        blobRef:
          "local://platform-blobs/agent-run-store-lightweight-test/aip-media/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
        contentType: "audio/wav",
        sizeBytes: 115_244,
        sha256: "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
        model: "mimo-v2.5-tts",
        voice: "mimo_default",
        responseFormat: "wav"
      }
    ];

    const response = store.agentRunResponseFromRecord(run);

    assert.deepEqual(response.mediaOutputs, run.mediaOutputs);
  });

  it("preserves official parameter updates when mapping a published run response", () => {
    const store = createPlatformAgentRunStore({
      area: "agents",
      namespace: NAMESPACE
    });
    const run = agentRunRecord("agent-run-parameter-update", "2026-06-22T05:21:00.000Z");
    run.parameterUpdates = {
      region: { type: "string", value: "Singapore" }
    };

    const response = store.agentRunResponseFromRecord(run);

    assert.deepEqual(response.parameterUpdates, run.parameterUpdates);
  });

  it("stores runtime session events separately and replays them within the owning tenant", async () => {
    const persistence = createMemoryPlatformPersistence();
    const store = createPlatformAgentRunStore({
      area: "agents",
      namespace: NAMESPACE,
      persistence
    });
    const run = agentRunRecord("agent-run-runtime-session", "2026-08-24T08:00:00.000Z");
    const session = createPlatformAgentRuntimeSession({
      agentId: run.agentId,
      projectId: run.projectId,
      resourceId: run.resourceId,
      resourceType: run.resourceType,
      draftVersion: 3
    }, { sessionId: "runtime-session-store-test" });
    const messages = [{ role: "user" as const, content: run.input }];
    session.startModelRequest({ step: 1, messages });
    session.recordModelResponse({
      step: 1,
      content: run.answer,
      finishReason: "stop",
      toolCalls: []
    });
    session.finish("completed");
    run.runtimeSession = session.snapshot();

    await store.saveRun(run, TENANT_A);
    await store.saveRun(run, TENANT_A);

    assert.equal((await store.loadRunRecord(run.runId, TENANT_A))?.runtimeSession, undefined);
    assert.deepEqual(await store.loadRuntimeSession(run.runId, TENANT_A), run.runtimeSession);
    assert.equal(await store.loadRuntimeSession(run.runId, TENANT_B), null);
    const storedEvents = await persistence.listEvents?.({
      namespace: NAMESPACE,
      area: "agents",
      eventTypes: ["agents.runtime.session.v1"],
      recordId: run.runId,
      limit: 100,
      ...TENANT_A
    });
    assert.equal(storedEvents?.length, run.runtimeSession.events.length * 2);
    assert.equal(storedEvents?.every((event) => event.recordId === run.runId), true);
    const conflictingEvent = structuredClone(run.runtimeSession.events[0]!);
    conflictingEvent.time = "2026-08-24T09:00:00.000Z";
    await persistence.appendEvent({
      namespace: NAMESPACE,
      area: "agents",
      eventType: "agents.runtime.session.v1",
      recordId: run.runId,
      ...TENANT_A,
      payload: {
        runId: run.runId,
        sessionId: run.runtimeSession.sessionId,
        runtimeSessionEvent: conflictingEvent
      }
    });
    await assert.rejects(
      () => store.loadRuntimeSession(run.runId, TENANT_A),
      /sequence 1 has conflicting events/
    );
  });

  it("keeps fallback runtime sessions detached from compact run history", async () => {
    const store = createPlatformAgentRunStore({ area: "agents", namespace: NAMESPACE });
    const run = agentRunRecord("agent-run-runtime-session-fallback", "2026-08-24T08:01:00.000Z");
    const session = createPlatformAgentRuntimeSession({
      agentId: run.agentId,
      projectId: run.projectId,
      resourceId: run.resourceId,
      resourceType: run.resourceType,
      draftVersion: 4
    }, { sessionId: "runtime-session-fallback-test" });
    session.finish("completed");
    run.runtimeSession = session.snapshot();

    await store.saveRun(run, TENANT_A);
    const replayed = await store.loadRuntimeSession(run.runId, TENANT_A);
    assert.deepEqual(replayed, run.runtimeSession);
    assert.equal((await store.loadRunRecord(run.runId, TENANT_A))?.runtimeSession, undefined);
    replayed!.events[0]!.seq = 99;
    assert.equal((await store.loadRuntimeSession(run.runId, TENANT_A))?.events[0]?.seq, 1);
  });
});

function agentRunRecord(runId: string, generatedAt: string): PlatformAgentRunRecord {
  return {
    ok: true,
    kind: "agent_run",
    generatedAt,
    createdAt: generatedAt,
    runId,
    agentId: "agent-one",
    projectId: "project-one",
    resourceId: "resource-one",
    resourceType: "runtime-agent",
    projectBinding: {
      projectId: "project-one",
      resourceId: "resource-one",
      resourceType: "runtime-agent"
    },
    status: "completed",
    input: "Summarize the platform state",
    answer: "Done",
    toolCalls: [
      {
        name: "agent.search_platform_context",
        permission: "read",
        ok: true,
        resultSummary: "Found context"
      }
    ],
    trace: [
      {
        id: `${runId}-trace`,
        type: "tool_execution",
        createdAt: generatedAt,
        title: "Search platform context",
        status: "completed",
        toolName: "agent.search_platform_context"
      }
    ],
    validation: {
      ok: true,
      generatedAt,
      summary: {
        variables: 0,
        objectSetVariables: 0,
        savedObjectSets: 0,
        errors: 0,
        warnings: 0
      },
      issues: []
    },
    llm: {
      used: true,
      dryRun: false,
      model: "gpt-ops",
      provider: "openai-compatible",
      usage: {
        inputTokens: 10,
        outputTokens: 8,
        totalTokens: 18
      }
    },
    audit: {
      actor: "operator",
      persisted: true,
      variables: 0,
      objectSets: 0,
      toolCalls: 1,
      resultRefs: []
    }
  };
}

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  runWriteBatch,
  sqlStudioWorkspaceStateUpsert,
  applicationWorkbenchUpsert,
  agentRunUpsert,
  agentHarnessRunUpsert,
  agentHarnessSuiteUpsert,
  agentJobUpsert,
  logicRunUpsert,
  logicEvalRunUpsert,
  modelTrainingJobUpsert,
  toolResultUpsert,
  memoryEntryUpsert,
  memoryProposalUpsert,
  memorySkillUpsert,
  marketplaceInstallationUpsert,
  workshopDraftUpsert,
  workshopPublishedAppUpsert,
  agentSessionUpsert,
  scenarioRunUpsert,
  workflowRelationshipUpsert,
  workflowRemovedEdgeUpsert
} from "./platform_persistence_postgres_upsert_batch.test_support.js";
import { POSTGRES_JSONB_BATCH_MAX_BYTES } from "../platform_persistence_postgres_jsonb_batches.js";

describe("PostgresPlatformPersistenceService runtime upsert batching", () => {
  it("bulk upserts consecutive SQL Studio and application workbench records", async () => {
    const queries = await runWriteBatch([
      sqlStudioWorkspaceStateUpsert("project-a"),
      sqlStudioWorkspaceStateUpsert("project-b"),
      applicationWorkbenchUpsert("app-a"),
      applicationWorkbenchUpsert("app-b")
    ]);

    const resourceUpserts = queries.filter((query) => query.sql.includes("insert into platform_resources") && query.params?.[0]);
    const sqlStudioUpserts = resourceUpserts.filter((query) => JSON.parse(String(query.params?.[0]))[0]?.kind_id === "platform.sql-studio.workspace-state");
    const workbenchUpserts = resourceUpserts.filter((query) => JSON.parse(String(query.params?.[0]))[0]?.kind_id === "platform.application-workbench.app");
    assert.equal(sqlStudioUpserts.length, 1);
    assert.equal(workbenchUpserts.length, 1);
    assert.match(sqlStudioUpserts[0]?.sql ?? "", /jsonb_to_recordset\(\$1::jsonb\)/);
    assert.match(workbenchUpserts[0]?.sql ?? "", /jsonb_to_recordset\(\$1::jsonb\)/);
    assert.deepEqual(JSON.parse(String(sqlStudioUpserts[0]?.params?.[0])).map((row: { project_id: string }) => row.project_id), [
      "project-a",
      "project-b"
    ]);
    assert.deepEqual(JSON.parse(String(workbenchUpserts[0]?.params?.[0])).map((row: { resource_id: string }) => row.resource_id), [
      "application-workbench/app-a",
      "application-workbench/app-b"
    ]);
  });

  it("bulk upserts consecutive agent histories, jobs, and logic runs", async () => {
    const queries = await runWriteBatch([
      agentRunUpsert("agent-run-a"),
      agentRunUpsert("agent-run-b"),
      agentHarnessRunUpsert("harness-run-a"),
      agentHarnessRunUpsert("harness-run-b"),
      agentHarnessSuiteUpsert("suite-a"),
      agentHarnessSuiteUpsert("suite-b"),
      agentJobUpsert("job-a"),
      agentJobUpsert("job-b"),
      logicRunUpsert("logic-run-a"),
      logicRunUpsert("logic-run-b")
    ]);

    const executionUpserts = queries.filter((query) => query.sql.includes("insert into platform_executions") && query.params?.[0]);
    const agentRunUpserts = executionUpserts.filter((query) => JSON.parse(String(query.params?.[0]))[0]?.kind_id === "platform.agent.run");
    const harnessRunUpserts = executionUpserts.filter((query) => JSON.parse(String(query.params?.[0]))[0]?.kind_id === "platform.agent.harness-run");
    const harnessSuiteUpserts = queries.filter((query) => query.sql.includes("insert into platform_agent_harness_suites"));
    const agentJobUpserts = queries.filter((query) => query.sql.includes("insert into platform_agent_jobs"));
    const logicRunUpserts = executionUpserts.filter((query) => JSON.parse(String(query.params?.[0]))[0]?.kind_id === "platform.logic.run");
    assert.equal(agentRunUpserts.length, 1);
    assert.equal(harnessRunUpserts.length, 1);
    assert.equal(harnessSuiteUpserts.length, 1);
    assert.equal(agentJobUpserts.length, 1);
    assert.equal(logicRunUpserts.length, 1);
    assert.match(agentRunUpserts[0]?.sql ?? "", /jsonb_to_recordset\(\$1::jsonb\)/);
    assert.match(harnessRunUpserts[0]?.sql ?? "", /jsonb_to_recordset\(\$1::jsonb\)/);
    assert.match(harnessSuiteUpserts[0]?.sql ?? "", /jsonb_to_recordset\(\$1::jsonb\)/);
    assert.match(agentJobUpserts[0]?.sql ?? "", /jsonb_to_recordset\(\$1::jsonb\)/);
    assert.match(logicRunUpserts[0]?.sql ?? "", /jsonb_to_recordset\(\$1::jsonb\)/);
    assert.match(agentRunUpserts[0]?.sql ?? "", /insert into platform_execution_attempt_refs/);
    assert.match(agentRunUpserts[0]?.sql ?? "", /insert into platform_execution_attempts/);
    assert.match(logicRunUpserts[0]?.sql ?? "", /insert into platform_execution_attempt_refs/);
    assert.match(logicRunUpserts[0]?.sql ?? "", /insert into platform_execution_attempts/);
    assert.deepEqual(JSON.parse(String(logicRunUpserts[0]?.params?.[0])).map((row: { execution_id: string }) => row.execution_id), [
      "logic/run/logic-run-a",
      "logic/run/logic-run-b"
    ]);
    assert.match(harnessRunUpserts[0]?.sql ?? "", /insert into platform_execution_attempt_refs/);
    assert.match(harnessRunUpserts[0]?.sql ?? "", /insert into platform_execution_attempts/);
    assert.deepEqual(JSON.parse(String(agentRunUpserts[0]?.params?.[0])).map((row: { execution_id: string }) => row.execution_id), [
      "agent/run/agent-run-a",
      "agent/run/agent-run-b"
    ]);
    assert.deepEqual(JSON.parse(String(harnessRunUpserts[0]?.params?.[0])).map((row: { execution_id: string }) => row.execution_id), [
      "agent/harness-run/harness-run-a",
      "agent/harness-run/harness-run-b"
    ]);
    assert.deepEqual(JSON.parse(String(harnessSuiteUpserts[0]?.params?.[0])).map((row: { suite_id: string }) => row.suite_id), [
      "suite-a",
      "suite-b"
    ]);
    assert.deepEqual(JSON.parse(String(agentJobUpserts[0]?.params?.[0])).map((row: { job_id: string }) => row.job_id), [
      "job-a",
      "job-b"
    ]);
    assert.deepEqual(JSON.parse(String(logicRunUpserts[0]?.params?.[0])).map((row: { execution_id: string }) => row.execution_id), [
      "logic/run/logic-run-a",
      "logic/run/logic-run-b"
    ]);
  });

  it("bounds Execution Kernel Agent run upserts by encoded bytes", async () => {
    const operations = ["large-run-a", "large-run-b", "large-run-c"].map((runId) => {
      const operation = agentRunUpsert(runId);
      if (operation.kind !== "agent-run.upsert") throw new Error("expected Agent run upsert");
      return { ...operation, run: { ...operation.run, answer: "x".repeat(3 * 1024 * 1024) } };
    });
    const queries = await runWriteBatch(operations);
    const batches = queries.filter((query) =>
      query.sql.includes("insert into platform_executions")
      && JSON.parse(String(query.params?.[0]))[0]?.kind_id === "platform.agent.run"
    );

    assert.deepEqual(batches.map((query) => JSON.parse(String(query.params?.[0])).length), [2, 1]);
    assert.equal(batches.every((query) =>
      Buffer.byteLength(String(query.params?.[0]), "utf8") <= POSTGRES_JSONB_BATCH_MAX_BYTES
    ), true);
  });

  it("bulk upserts consecutive logic eval runs and model training jobs", async () => {
    const queries = await runWriteBatch([
      logicEvalRunUpsert("eval-run-a"),
      logicEvalRunUpsert("eval-run-b"),
      modelTrainingJobUpsert("training-job-a"),
      modelTrainingJobUpsert("training-job-b")
    ]);

    const evalRunUpserts = queries.filter((query) => query.sql.includes("insert into platform_executions")
      && query.params?.[0]
      && JSON.parse(String(query.params[0]))[0]?.kind_id === "platform.logic.eval-run");
    const trainingJobUpserts = queries.filter((query) => query.sql.includes("insert into platform_executions")
      && query.sql.includes("select count(*)::int as saved_count")
      && JSON.parse(String(query.params?.[0]))[0]?.kind_id === "platform.model-studio.training-job");
    assert.equal(evalRunUpserts.length, 1);
    assert.equal(trainingJobUpserts.length, 1);
    assert.match(evalRunUpserts[0]?.sql ?? "", /jsonb_to_recordset\(\$1::jsonb\)/);
    assert.match(trainingJobUpserts[0]?.sql ?? "", /jsonb_to_recordset\(\$1::jsonb\)/);
    assert.match(evalRunUpserts[0]?.sql ?? "", /insert into platform_execution_attempt_refs/);
    assert.match(evalRunUpserts[0]?.sql ?? "", /insert into platform_execution_attempts/);
    assert.deepEqual(JSON.parse(String(evalRunUpserts[0]?.params?.[0])).map((row: { execution_id: string }) => row.execution_id), [
      "logic/eval-run/eval-run-a",
      "logic/eval-run/eval-run-b"
    ]);
    assert.deepEqual(JSON.parse(String(trainingJobUpserts[0]?.params?.[0])).map((row: { execution_id: string }) => row.execution_id), [
      "model-studio/training-job/training-job-a",
      "model-studio/training-job/training-job-b"
    ]);
  });

  it("bulk upserts consecutive tool results and memory records", async () => {
    const queries = await runWriteBatch([
      toolResultUpsert("tool-result-a"),
      toolResultUpsert("tool-result-b"),
      memoryEntryUpsert("memory-a"),
      memoryEntryUpsert("memory-b"),
      memoryProposalUpsert("proposal-a"),
      memoryProposalUpsert("proposal-b"),
      memorySkillUpsert("skill-a"),
      memorySkillUpsert("skill-b")
    ]);

    const toolResultUpserts = queries.filter((query) => query.sql.includes("insert into platform_tool_results"));
    const memoryEntryUpserts = queries.filter((query) => query.sql.includes("insert into platform_memory_entries"));
    const memoryProposalUpserts = queries.filter((query) => query.sql.includes("insert into platform_memory_proposals"));
    const memorySkillUpserts = queries.filter((query) => query.sql.includes("insert into platform_memory_skills"));
    assert.equal(toolResultUpserts.length, 1);
    assert.equal(memoryEntryUpserts.length, 1);
    assert.equal(memoryProposalUpserts.length, 1);
    assert.equal(memorySkillUpserts.length, 1);
    assert.match(toolResultUpserts[0]?.sql ?? "", /jsonb_to_recordset\(\$1::jsonb\)/);
    assert.match(memoryEntryUpserts[0]?.sql ?? "", /jsonb_to_recordset\(\$1::jsonb\)/);
    assert.match(memoryProposalUpserts[0]?.sql ?? "", /jsonb_to_recordset\(\$1::jsonb\)/);
    assert.match(memorySkillUpserts[0]?.sql ?? "", /jsonb_to_recordset\(\$1::jsonb\)/);
    assert.deepEqual(JSON.parse(String(toolResultUpserts[0]?.params?.[0])).map((row: { result_id: string }) => row.result_id), [
      "tool-result-a",
      "tool-result-b"
    ]);
    assert.deepEqual(JSON.parse(String(memoryEntryUpserts[0]?.params?.[0])).map((row: { memory_id: string }) => row.memory_id), [
      "memory-a",
      "memory-b"
    ]);
    assert.deepEqual(JSON.parse(String(memoryProposalUpserts[0]?.params?.[0])).map((row: { proposal_id: string }) => row.proposal_id), [
      "proposal-a",
      "proposal-b"
    ]);
    assert.deepEqual(JSON.parse(String(memorySkillUpserts[0]?.params?.[0])).map((row: { name: string }) => row.name), [
      "skill-a",
      "skill-b"
    ]);
  });

  it("bounds large Core Audit tool results by encoded bytes", async () => {
    const largeDetail = "x".repeat(3 * 1024 * 1024);
    const queries = await runWriteBatch(Array.from({ length: 3 }, (_, index) =>
      toolResultUpsert(`large-tool-result-${index}`, `${largeDetail}-${index}`)
    ));

    const writes = queries.filter((query) => query.sql.includes("insert into platform_tool_results"));
    assert.deepEqual(writes.map((query) => JSON.parse(String(query.params?.[0])).length), [2, 1]);
    assert.ok(writes.every((query) => Buffer.byteLength(String(query.params?.[0]), "utf8") <= 8 * 1024 * 1024));
  });

  it("bounds large Memory payloads by encoded bytes", async () => {
    const largeContent = "x".repeat(3 * 1024 * 1024);
    const queries = await runWriteBatch(Array.from({ length: 3 }, (_, index) =>
      memoryEntryUpsert(`large-memory-${index}`, `${largeContent}-${index}`)
    ));

    const writes = queries.filter((query) => query.sql.includes("insert into platform_memory_entries"));
    assert.deepEqual(writes.map((query) => JSON.parse(String(query.params?.[0])).length), [2, 1]);
    assert.ok(writes.every((query) => Buffer.byteLength(String(query.params?.[0]), "utf8") <= 8 * 1024 * 1024));
  });

  it("bulk upserts consecutive marketplace and workshop records", async () => {
    const queries = await runWriteBatch([
      marketplaceInstallationUpsert("installation-a"),
      marketplaceInstallationUpsert("installation-b"),
      workshopDraftUpsert("draft-a"),
      workshopDraftUpsert("draft-b"),
      workshopPublishedAppUpsert("published-a"),
      workshopPublishedAppUpsert("published-b")
    ]);

    const installationUpserts = queries.filter((query) => query.sql.includes("insert into platform_marketplace_installations"));
    const workshopResourceUpserts = queries.filter((query) => query.sql.includes("insert into platform_resources") && query.params?.[0]);
    const draftUpserts = workshopResourceUpserts.filter((query) => JSON.parse(String(query.params?.[0]))[0]?.kind_id === "platform.workshop.draft");
    const publishedUpserts = workshopResourceUpserts.filter((query) => JSON.parse(String(query.params?.[0]))[0]?.kind_id === "platform.workshop.published-app");
    const publishedFromRelations = queries.filter((query) => query.sql.includes("insert into platform_resource_relations") && query.params?.[0]);
    assert.equal(installationUpserts.length, 1);
    assert.equal(draftUpserts.length, 1);
    assert.equal(publishedUpserts.length, 1);
    assert.equal(publishedFromRelations.length, 1);
    assert.match(installationUpserts[0]?.sql ?? "", /jsonb_to_recordset\(\$1::jsonb\)/);
    assert.match(draftUpserts[0]?.sql ?? "", /jsonb_to_recordset\(\$1::jsonb\)/);
    assert.match(publishedUpserts[0]?.sql ?? "", /jsonb_to_recordset\(\$1::jsonb\)/);
    assert.deepEqual(JSON.parse(String(installationUpserts[0]?.params?.[0])).map((row: { installation_id: string }) => row.installation_id), [
      "installation-a",
      "installation-b"
    ]);
    assert.deepEqual(JSON.parse(String(draftUpserts[0]?.params?.[0])).map((row: { body: { draftId: string } }) => row.body.draftId), ["draft-a", "draft-b"]);
    assert.deepEqual(JSON.parse(String(publishedUpserts[0]?.params?.[0])).map((row: { body: { draftId: string } }) => row.body.draftId), ["published-a", "published-b"]);
    assert.deepEqual(JSON.parse(String(publishedFromRelations[0]?.params?.[0])).map((row: { relation_kind: string }) => row.relation_kind), [
      "platform.workshop.published-from",
      "platform.workshop.published-from"
    ]);
  });

  it("bulk upserts consecutive agent sessions and scenario runs", async () => {
    const queries = await runWriteBatch([
      agentSessionUpsert("session-a"),
      agentSessionUpsert("session-b"),
      scenarioRunUpsert("scenario-run-a"),
      scenarioRunUpsert("scenario-run-b")
    ]);

    const sessionUpserts = queries.filter((query) => query.sql.includes("insert into platform_agent_sessions"));
    const scenarioRunUpserts = queries.filter((query) =>
      query.sql.includes("insert into platform_executions")
      && query.sql.includes("select count(*)::int as saved_count")
      && JSON.parse(String(query.params?.[0]))[0]?.kind_id === "platform.ai.scenario-run"
    );
    assert.equal(sessionUpserts.length, 1);
    assert.equal(scenarioRunUpserts.length, 1);
    assert.match(sessionUpserts[0]?.sql ?? "", /jsonb_to_recordset\(\$1::jsonb\)/);
    assert.match(scenarioRunUpserts[0]?.sql ?? "", /jsonb_to_recordset\(\$1::jsonb\)/);
    assert.deepEqual(JSON.parse(String(sessionUpserts[0]?.params?.[0])).map((row: { session_id: string }) => row.session_id), [
      "session-a",
      "session-b"
    ]);
    assert.match(scenarioRunUpserts[0]?.sql ?? "", /platform_execution_attempt_refs/);
    assert.match(scenarioRunUpserts[0]?.sql ?? "", /platform_execution_attempts/);
    assert.deepEqual(JSON.parse(String(scenarioRunUpserts[0]?.params?.[0])).map((row: { execution_id: string }) => row.execution_id), [
      "ai/scenario-run/scenario-run-a",
      "ai/scenario-run/scenario-run-b"
    ]);
  });

  it("bulk upserts consecutive workflow lineage relationship states", async () => {
    const queries = await runWriteBatch([
      workflowRelationshipUpsert("relationship-a"),
      workflowRelationshipUpsert("relationship-b", "deleted"),
      workflowRemovedEdgeUpsert("edge-a"),
      workflowRemovedEdgeUpsert("edge-b", "inactive")
    ]);

    const relationshipUpserts = queries.filter((query) => query.sql.includes("insert into platform_workflow_lineage_relationships"));
    const relationshipTombstoneUpserts = queries.filter((query) => query.sql.includes("insert into platform_workflow_lineage_relationship_tombstones"));
    const removedEdgeUpserts = queries.filter((query) => query.sql.includes("insert into platform_workflow_lineage_removed_edges"));
    const removedEdgeTombstoneUpserts = queries.filter((query) => query.sql.includes("insert into platform_workflow_lineage_removed_edge_tombstones"));
    const runtimeSummaryRefreshes = queries.filter((query) => query.sql.includes("insert into platform_workflow_lineage_runtime_summary"));
    const runtimeSummaryCleanups = queries.filter((query) => query.sql.includes("delete from platform_workflow_lineage_runtime_summary"));
    assert.equal(relationshipUpserts.length, 1);
    assert.equal(relationshipTombstoneUpserts.length, 1);
    assert.equal(removedEdgeUpserts.length, 1);
    assert.equal(removedEdgeTombstoneUpserts.length, 1);
    assert.equal(runtimeSummaryRefreshes.length, 2);
    assert.equal(runtimeSummaryCleanups.length, 2);
    assert.match(relationshipUpserts[0]?.sql ?? "", /jsonb_to_recordset\(\$1::jsonb\)/);
    assert.match(relationshipTombstoneUpserts[0]?.sql ?? "", /jsonb_to_recordset\(\$1::jsonb\)/);
    assert.match(removedEdgeUpserts[0]?.sql ?? "", /jsonb_to_recordset\(\$1::jsonb\)/);
    assert.match(removedEdgeTombstoneUpserts[0]?.sql ?? "", /jsonb_to_recordset\(\$1::jsonb\)/);
    assert.match(runtimeSummaryRefreshes[0]?.sql ?? "", /on conflict \(organization_id, space_id, namespace, runtime_id\) do update/);
    assert.match(runtimeSummaryRefreshes[0]?.sql ?? "", /from platform_workflow_lineage_relationships relationships/);
    assert.match(runtimeSummaryRefreshes[0]?.sql ?? "", /from platform_workflow_lineage_removed_edges removed_edges/);
    assert.deepEqual(JSON.parse(String(relationshipUpserts[0]?.params?.[0])).map((row: { relationship_id: string }) => row.relationship_id), [
      "relationship-a",
      "relationship-b"
    ]);
    assert.deepEqual(JSON.parse(String(relationshipTombstoneUpserts[0]?.params?.[0])).map((row: { relationship_id: string }) => row.relationship_id), [
      "relationship-b"
    ]);
    assert.deepEqual(JSON.parse(String(removedEdgeUpserts[0]?.params?.[0])).map((row: { edge_id: string }) => row.edge_id), [
      "edge-a",
      "edge-b"
    ]);
    assert.deepEqual(JSON.parse(String(removedEdgeTombstoneUpserts[0]?.params?.[0])).map((row: { edge_id: string }) => row.edge_id), [
      "edge-b"
    ]);
    for (const refresh of runtimeSummaryRefreshes) {
      assert.deepEqual(JSON.parse(String(refresh.params?.[0])), [
        {
          organization_id: "platform",
          space_id: "platform-default",
          namespace: "foundry",
          runtime_id: "runtime-1"
        }
      ]);
    }
  });

  it("bounds large Workflow Lineage relationship payloads by encoded bytes", async () => {
    const largeLabel = "x".repeat(3 * 1024 * 1024);
    const queries = await runWriteBatch(Array.from({ length: 3 }, (_, index) =>
      workflowRelationshipUpsert(`large-relationship-${index}`, "active", `${largeLabel}-${index}`)
    ));

    const writes = queries.filter((query) => query.sql.includes("insert into platform_workflow_lineage_relationships"));
    assert.ok(writes.length > 1);
    assert.equal(writes.reduce((total, query) => total + JSON.parse(String(query.params?.[0])).length, 0), 3);
    assert.ok(writes.every((query) => Buffer.byteLength(String(query.params?.[0]), "utf8") <= POSTGRES_JSONB_BATCH_MAX_BYTES));
  });
});

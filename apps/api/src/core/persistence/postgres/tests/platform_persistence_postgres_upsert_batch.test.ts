import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  runWriteBatch,
  primitiveRecordUpsert,
  projectResourceUpsert,
  projectUpsert,
  platformSecretUpsert,
  objectSetPolicyUpsert,
  objectSetUpsert,
  savedObjectSetUpsert,
  eventAppend,
  codeBuildUpsert,
  codeProposalUpsert,
  codeRepositoryUpsert,
  codeBranchUpsert,
  codeFileUpsert,
  codeCommitUpsert,
  dataConnectionOperationUpsert,
  connectorAgentUpsert,
  dataConnectionSyncRunUpsert,
  dataConnectionSyncSnapshotUpsert,
  agentDraftUpsert,
  logicDraftUpsert,
  modelStudioModelUpsert,
  logicEvalComparisonUpsert
} from "./platform_persistence_postgres_upsert_batch.test_support.js";
import { POSTGRES_JSONB_BATCH_MAX_BYTES } from "../platform_persistence_postgres_jsonb_batches.js";

describe("PostgresPlatformPersistenceService upsert batching", () => {
  it("bulk upserts consecutive DatasetKernel primitives and maintains grouped summaries", async () => {
    const queries = await runWriteBatch([
      primitiveRecordUpsert("row_event", "event-a", "2026-07-21T00:00:01.000Z"),
      primitiveRecordUpsert("row_event", "event-b", "2026-07-21T00:00:02.000Z"),
      primitiveRecordUpsert("active_view", "view-a", "2026-07-21T00:00:03.000Z")
    ]);

    const primitiveUpserts = queries.filter((query) => query.sql.includes("insert into platform_dataset_kernel_primitives"));
    const summaryUpserts = queries.filter((query) => query.sql.includes("insert into platform_record_summary"));
    assert.equal(primitiveUpserts.length, 1);
    assert.equal(summaryUpserts.length, 1);
    assert.match(primitiveUpserts[0]?.sql ?? "", /jsonb_to_recordset\(\$3::jsonb\)/);
    const rows = JSON.parse(String(primitiveUpserts[0]?.params?.[2])) as Array<{
      primitive_type: string;
      primitive_id: string;
    }>;
    assert.deepEqual(rows.map((row) => `${row.primitive_type}:${row.primitive_id}`), [
      "row_event:event-a",
      "row_event:event-b",
      "active_view:view-a"
    ]);
    const summaries = JSON.parse(String(summaryUpserts[0]?.params?.[2])) as Array<{
      record_type: string;
      records: number;
      latest_updated_at: string;
    }>;
    assert.deepEqual(summaries, [
      { namespace: "foundry", record_type: "row_event", records: 2, latest_updated_at: "2026-07-21T00:00:02.000Z" },
      { namespace: "foundry", record_type: "active_view", records: 1, latest_updated_at: "2026-07-21T00:00:03.000Z" }
    ]);
  });

  it("splits DatasetKernel primitive upserts by encoded byte size", async () => {
    const payload = { text: "x".repeat(3 * 1024 * 1024) };
    const queries = await runWriteBatch([
      primitiveRecordUpsert("row_event", "large-a", "2026-07-21T00:00:01.000Z", payload),
      primitiveRecordUpsert("row_event", "large-b", "2026-07-21T00:00:02.000Z", payload),
      primitiveRecordUpsert("row_event", "large-c", "2026-07-21T00:00:03.000Z", payload)
    ]);

    const primitiveUpserts = queries.filter((query) => query.sql.includes("insert into platform_dataset_kernel_primitives"));
    assert.equal(primitiveUpserts.length, 2);
    assert.ok(primitiveUpserts.every((query) => (
      Buffer.byteLength(String(query.params?.[2]), "utf8") <= 8 * 1024 * 1024
    )));
    assert.deepEqual(primitiveUpserts.map((query) => (
      JSON.parse(String(query.params?.[2])) as unknown[]
    ).length), [2, 1]);
    assert.deepEqual(primitiveUpserts.flatMap((query) => (
      JSON.parse(String(query.params?.[2])) as Array<{ primitive_id: string }>
    ).map((row) => row.primitive_id)), ["large-a", "large-b", "large-c"]);
  });

  it("bulk upserts consecutive project resources", async () => {
    const queries = await runWriteBatch([
      projectResourceUpsert("resource-a"),
      projectResourceUpsert("resource-b")
    ]);

    const resourceUpserts = queries.filter((query) => query.sql.includes("insert into platform_project_resource_search_projection"));
    assert.equal(resourceUpserts.length, 1);
    assert.match(resourceUpserts[0]?.sql ?? "", /jsonb_to_recordset\(\$1::jsonb\)/);
    assert.match(resourceUpserts[0]?.sql ?? "", /insert into platform_resources/);
    assert.match(resourceUpserts[0]?.sql ?? "", /insert into platform_resource_versions/);
    assert.match(resourceUpserts[0]?.sql ?? "", /on conflict \(organization_id, space_id, namespace, project_id, resource_id\)/);
    const rows = JSON.parse(String(resourceUpserts[0]?.params?.[0])) as Array<{
      public_resource_id: string;
      search_text: string;
    }>;
    assert.deepEqual(rows.map((row) => row.public_resource_id), [
      "resource-a",
      "resource-b"
    ]);
    assert.match(rows[0]?.search_text ?? "", /resource resource-a/);
    assert.match(rows[0]?.search_text ?? "", /dataset/);
    assert.match(rows[0]?.search_text ?? "", /a\.csv/);
    assert.match(rows[0]?.search_text ?? "", /source/);

    const summaryDeleteIndex = queries.findIndex((query) => query.sql.includes("delete from platform_project_resource_summary"));
    const summaryInsertIndex = queries.findIndex((query) => query.sql.includes("insert into platform_project_resource_summary"));
    assert.notEqual(summaryDeleteIndex, -1);
    assert.notEqual(summaryInsertIndex, -1);
    assert.ok(summaryDeleteIndex < summaryInsertIndex);
    assert.match(queries[summaryDeleteIndex]?.sql ?? "", /from jsonb_to_recordset\(\$1::jsonb\)/);
    assert.match(queries[summaryInsertIndex]?.sql ?? "", /from jsonb_to_recordset\(\$1::jsonb\)/);
    assert.match(queries[summaryInsertIndex]?.sql ?? "", /group by resources\.organization_id, resources\.space_id, resources\.namespace, resources\.project_id, resources\.resource_type, resources\.status/);
    assert.deepEqual(JSON.parse(String(queries[summaryDeleteIndex]?.params?.[0])), [
      {
        organization_id: "platform",
        space_id: "platform-default",
        namespace: "foundry",
        project_id: "project-1"
      }
    ]);
    assert.deepEqual(JSON.parse(String(queries[summaryInsertIndex]?.params?.[0])), [
      {
        organization_id: "platform",
        space_id: "platform-default",
        namespace: "foundry",
        project_id: "project-1"
      }
    ]);
  });

  it("bounds large project resource payloads by encoded bytes", async () => {
    const largeMetadata = "x".repeat(3 * 1024 * 1024);
    const queries = await runWriteBatch(Array.from({ length: 3 }, (_, index) =>
      projectResourceUpsert(`large-resource-${index}`, { details: `${largeMetadata}-${index}` })
    ));

    const writes = queries.filter((query) => query.sql.includes("insert into platform_project_resource_search_projection"));
    assert.ok(writes.length > 1);
    assert.equal(writes.reduce((total, query) => total + JSON.parse(String(query.params?.[0])).length, 0), 3);
    assert.ok(writes.every((query) => Buffer.byteLength(String(query.params?.[0]), "utf8") <= 8 * 1024 * 1024));
  });

  it("bulk upserts consecutive projects, secrets, and object set policies", async () => {
    const queries = await runWriteBatch([
      projectUpsert("project-a"),
      projectUpsert("project-b"),
      platformSecretUpsert("secret-a"),
      platformSecretUpsert("secret-b"),
      objectSetPolicyUpsert("policy-a"),
      objectSetPolicyUpsert("policy-b")
    ]);

    const projectUpserts = queries.filter((query) => query.sql.includes("insert into platform_projects"));
    const secretUpserts = queries.filter((query) => query.sql.includes("insert into platform_secrets"));
    const policyUpserts = queries.filter((query) => query.sql.includes("insert into platform_object_set_policies"));
    assert.equal(projectUpserts.length, 1);
    assert.equal(secretUpserts.length, 1);
    assert.equal(policyUpserts.length, 1);
    assert.match(projectUpserts[0]?.sql ?? "", /jsonb_to_recordset\(\$1::jsonb\)/);
    assert.match(secretUpserts[0]?.sql ?? "", /jsonb_to_recordset\(\$1::jsonb\)/);
    assert.match(policyUpserts[0]?.sql ?? "", /jsonb_to_recordset\(\$1::jsonb\)/);
    assert.deepEqual(JSON.parse(String(projectUpserts[0]?.params?.[0])).map((row: { project_id: string }) => row.project_id), [
      "project-a",
      "project-b"
    ]);
    assert.deepEqual(JSON.parse(String(secretUpserts[0]?.params?.[0])).map((row: { ref: string }) => row.ref), [
      "secret-a",
      "secret-b"
    ]);
    assert.deepEqual(JSON.parse(String(policyUpserts[0]?.params?.[0])).map((row: { policy_id: string }) => row.policy_id), [
      "policy-a",
      "policy-b"
    ]);
  });

  it("bounds large project payloads by encoded bytes", async () => {
    const largeMetadata = "x".repeat(3 * 1024 * 1024);
    const queries = await runWriteBatch(Array.from({ length: 3 }, (_, index) =>
      projectUpsert(`large-project-${index}`, { details: `${largeMetadata}-${index}` })
    ));

    const writes = queries.filter((query) => query.sql.includes("insert into platform_projects"));
    assert.ok(writes.length > 1);
    assert.equal(writes.reduce((total, query) => total + JSON.parse(String(query.params?.[0])).length, 0), 3);
    assert.ok(writes.every((query) => Buffer.byteLength(String(query.params?.[0]), "utf8") <= 8 * 1024 * 1024));
  });

  it("bounds large ObjectSet policy payloads by encoded bytes", async () => {
    const largeDescription = "p".repeat(3 * 1024 * 1024);
    const queries = await runWriteBatch(Array.from({ length: 3 }, (_, index) =>
      objectSetPolicyUpsert(`large-policy-${index}`, `${largeDescription}-${index}`)
    ));

    const writes = queries.filter((query) => query.sql.includes("insert into platform_object_set_policies"));
    assert.ok(writes.length > 1);
    assert.equal(writes.reduce((total, query) => total + JSON.parse(String(query.params?.[0])).length, 0), 3);
    assert.ok(writes.every((query) => Buffer.byteLength(String(query.params?.[0]), "utf8") <= POSTGRES_JSONB_BATCH_MAX_BYTES));
  });

  it("bulk upserts consecutive object sets and replaces members in recordset batches", async () => {
    const queries = await runWriteBatch([
      objectSetUpsert("object-set-a", ["object-a1", "object-a2"]),
      objectSetUpsert("object-set-b", ["object-b1"]),
      savedObjectSetUpsert("saved-set-a", ["saved-a1", "saved-a2"]),
      savedObjectSetUpsert("saved-set-b", ["saved-b1"])
    ]);

    const objectSetUpserts = queries.filter((query) => query.sql.includes("insert into platform_object_sets"));
    const savedObjectSetUpserts = queries.filter((query) => query.sql.includes("insert into platform_saved_object_sets"));
    const memberDeletes = queries.filter((query) => query.sql.includes("delete from platform_object_set_members"));
    const memberInserts = queries.filter((query) => query.sql.includes("insert into platform_object_set_members"));
    assert.equal(objectSetUpserts.length, 1);
    assert.equal(savedObjectSetUpserts.length, 1);
    assert.equal(memberDeletes.length, 2);
    assert.equal(memberInserts.length, 2);
    assert.match(objectSetUpserts[0]?.sql ?? "", /jsonb_to_recordset\(\$1::jsonb\)/);
    assert.match(savedObjectSetUpserts[0]?.sql ?? "", /jsonb_to_recordset\(\$1::jsonb\)/);
    assert.match(memberDeletes[0]?.sql ?? "", /using jsonb_to_recordset\(\$1::jsonb\)/);
    assert.match(memberInserts[0]?.sql ?? "", /jsonb_to_recordset\(\$1::jsonb\)/);
    assert.deepEqual(JSON.parse(String(objectSetUpserts[0]?.params?.[0])).map((row: { object_set_id: string }) => row.object_set_id), [
      "object-set-a",
      "object-set-b"
    ]);
    assert.deepEqual(JSON.parse(String(savedObjectSetUpserts[0]?.params?.[0])).map((row: { object_set_id: string }) => row.object_set_id), [
      "saved-set-a",
      "saved-set-b"
    ]);
    assert.deepEqual(JSON.parse(String(memberDeletes[0]?.params?.[0])).map((row: { object_set_id: string }) => row.object_set_id), [
      "object-set-a",
      "object-set-b"
    ]);
    assert.deepEqual(JSON.parse(String(memberInserts[0]?.params?.[0])).map((row: { object_set_id: string; object_id: string }) => ({
      objectSetId: row.object_set_id,
      objectId: row.object_id
    })), [
      { objectSetId: "object-set-a", objectId: "object-a1" },
      { objectSetId: "object-set-a", objectId: "object-a2" },
      { objectSetId: "object-set-b", objectId: "object-b1" }
    ]);
  });

  it("bounds large ObjectSet and saved ObjectSet payloads by encoded bytes", async () => {
    const largeQuery = "q".repeat(2 * 1024 * 1024);
    const objectSetQueries = await runWriteBatch(Array.from({ length: 3 }, (_, index) =>
      objectSetUpsert(`large-object-set-${index}`, [], `${largeQuery}-${index}`)
    ));
    const objectSetWrites = objectSetQueries.filter((query) => query.sql.includes("insert into platform_object_sets"));
    assert.ok(objectSetWrites.length > 1);
    assert.equal(objectSetWrites.reduce((total, query) => total + JSON.parse(String(query.params?.[0])).length, 0), 3);
    assert.ok(objectSetWrites.every((query) => (
      Buffer.byteLength(String(query.params?.[0]), "utf8") <= POSTGRES_JSONB_BATCH_MAX_BYTES
    )));

    const largeDescription = "s".repeat(3 * 1024 * 1024);
    const savedSetQueries = await runWriteBatch(Array.from({ length: 3 }, (_, index) =>
      savedObjectSetUpsert(`large-saved-set-${index}`, [], `${largeDescription}-${index}`)
    ));
    const savedSetWrites = savedSetQueries.filter((query) => query.sql.includes("insert into platform_saved_object_sets"));
    assert.ok(savedSetWrites.length > 1);
    assert.equal(savedSetWrites.reduce((total, query) => total + JSON.parse(String(query.params?.[0])).length, 0), 3);
    assert.ok(savedSetWrites.every((query) => (
      Buffer.byteLength(String(query.params?.[0]), "utf8") <= POSTGRES_JSONB_BATCH_MAX_BYTES
    )));
  });

  it("does not batch project resource upserts across write ordering boundaries", async () => {
    const queries = await runWriteBatch([
      projectResourceUpsert("resource-a"),
      eventAppend("resource-a.updated"),
      projectResourceUpsert("resource-b")
    ]);

    const resourceUpserts = queries.filter((query) => query.sql.includes("insert into platform_project_resource_search_projection"));
    const eventInserts = queries.filter((query) => query.sql.includes("insert into platform_events"));
    assert.equal(resourceUpserts.length, 2);
    assert.equal(eventInserts.length, 1);
    assert.match(resourceUpserts[0]?.sql ?? "", /jsonb_to_recordset\(\$1::jsonb\)/);
    assert.match(resourceUpserts[1]?.sql ?? "", /jsonb_to_recordset\(\$1::jsonb\)/);
  });

  it("bulk upserts consecutive code metadata records", async () => {
    const queries = await runWriteBatch([
      codeBuildUpsert("build-a"),
      codeBuildUpsert("build-b"),
      codeProposalUpsert("proposal-a"),
      codeProposalUpsert("proposal-b"),
      codeRepositoryUpsert("repo-a"),
      codeRepositoryUpsert("repo-b"),
      codeBranchUpsert("repo-a", "main"),
      codeBranchUpsert("repo-b", "release")
    ]);

    const buildUpserts = queries.filter((query) => query.sql.includes("insert into platform_executions")
      && query.sql.includes("select count(*)::int as saved_count")
      && JSON.parse(String(query.params?.[0]))[0]?.kind_id === "platform.code.build");
    const proposalUpserts = queries.filter((query) => query.sql.includes("insert into platform_code_proposals"));
    const repositoryUpserts = queries.filter((query) => query.sql.includes("insert into platform_code_repositories"));
    const branchUpserts = queries.filter((query) => query.sql.includes("insert into platform_code_branches"));
    assert.equal(buildUpserts.length, 1);
    assert.equal(proposalUpserts.length, 1);
    assert.equal(repositoryUpserts.length, 1);
    assert.equal(branchUpserts.length, 1);
    assert.match(buildUpserts[0]?.sql ?? "", /jsonb_to_recordset\(\$1::jsonb\)/);
    assert.match(proposalUpserts[0]?.sql ?? "", /jsonb_to_recordset\(\$1::jsonb\)/);
    assert.match(repositoryUpserts[0]?.sql ?? "", /jsonb_to_recordset\(\$1::jsonb\)/);
    assert.match(branchUpserts[0]?.sql ?? "", /jsonb_to_recordset\(\$1::jsonb\)/);
    assert.deepEqual(JSON.parse(String(buildUpserts[0]?.params?.[0])).map((row: { execution_id: string }) => row.execution_id), [
      "code/build/build-a",
      "code/build/build-b"
    ]);
    assert.deepEqual(JSON.parse(String(proposalUpserts[0]?.params?.[0])).map((row: { proposal_id: string }) => row.proposal_id), [
      "proposal-a",
      "proposal-b"
    ]);
    assert.deepEqual(JSON.parse(String(repositoryUpserts[0]?.params?.[0])).map((row: { repo_id: string }) => row.repo_id), [
      "repo-a",
      "repo-b"
    ]);
    assert.deepEqual(JSON.parse(String(branchUpserts[0]?.params?.[0])).map((row: { branch_id: string }) => row.branch_id), [
      "repo-a:main",
      "repo-b:release"
    ]);
  });

  it("bulk upserts consecutive code files", async () => {
    const queries = await runWriteBatch([
      codeFileUpsert("src/index.ts"),
      codeFileUpsert("src/runtime/service.ts")
    ]);

    const fileUpserts = queries.filter((query) => query.sql.includes("insert into platform_code_files"));
    assert.equal(fileUpserts.length, 1);
    assert.match(fileUpserts[0]?.sql ?? "", /jsonb_to_recordset\(\$1::jsonb\)/);
    assert.match(fileUpserts[0]?.sql ?? "", /on conflict \(organization_id, space_id, namespace, file_id\)/);
    assert.deepEqual(JSON.parse(String(fileUpserts[0]?.params?.[0])).map((row: { file_id: string; path: string }) => ({
      fileId: row.file_id,
      path: row.path
    })), [
      {
        fileId: `repo-1:${Buffer.from("src/index.ts", "utf8").toString("base64url")}`,
        path: "src/index.ts"
      },
      {
        fileId: `repo-1:${Buffer.from("src/runtime/service.ts", "utf8").toString("base64url")}`,
        path: "src/runtime/service.ts"
      }
    ]);
  });

  it("bounds large Code file payloads by encoded bytes", async () => {
    const largeContent = "x".repeat(3 * 1024 * 1024);
    const queries = await runWriteBatch(Array.from({ length: 3 }, (_, index) =>
      codeFileUpsert(`src/large-${index}.ts`, `${largeContent}-${index}`)
    ));

    const writes = queries.filter((query) => query.sql.includes("insert into platform_code_files"));
    assert.ok(writes.length > 1);
    assert.equal(writes.reduce((total, query) => total + JSON.parse(String(query.params?.[0])).length, 0), 3);
    assert.ok(writes.every((query) => Buffer.byteLength(String(query.params?.[0]), "utf8") <= 8 * 1024 * 1024));
  });

  it("bulk upserts consecutive code commits and data connection operations", async () => {
    const queries = await runWriteBatch([
      codeCommitUpsert("commit-a"),
      codeCommitUpsert("commit-b"),
      dataConnectionOperationUpsert("operation-a"),
      dataConnectionOperationUpsert("operation-b")
    ]);

    const commitUpserts = queries.filter((query) => query.sql.includes("insert into platform_code_commits"));
    const operationUpserts = queries.filter((query) =>
      query.sql.includes("insert into platform_executions")
      && query.sql.includes("select count(*)::int as saved_count")
      && JSON.parse(String(query.params?.[0]))[0]?.kind_id === "platform.data-connection.operation"
    );
    assert.equal(commitUpserts.length, 1);
    assert.equal(operationUpserts.length, 1);
    assert.match(commitUpserts[0]?.sql ?? "", /jsonb_to_recordset\(\$1::jsonb\)/);
    assert.match(operationUpserts[0]?.sql ?? "", /jsonb_to_recordset\(\$1::jsonb\)/);
    assert.match(operationUpserts[0]?.sql ?? "", /platform_execution_attempt_refs/);
    assert.match(operationUpserts[0]?.sql ?? "", /platform_execution_attempts/);
    assert.match(operationUpserts[0]?.sql ?? "", /on conflict \(organization_id, space_id, namespace, execution_id\)/);
    assert.deepEqual(JSON.parse(String(commitUpserts[0]?.params?.[0])).map((row: { commit_id: string }) => row.commit_id), [
      "repo-1:commit-a",
      "repo-1:commit-b"
    ]);
    assert.deepEqual(JSON.parse(String(operationUpserts[0]?.params?.[0])).map((row: { execution_id: string }) => row.execution_id), [
      "data-connection/operation/operation-a",
      "data-connection/operation/operation-b"
    ]);
  });

  it("bulk upserts consecutive connector agents and logic eval comparisons", async () => {
    const queries = await runWriteBatch([
      connectorAgentUpsert("connector-agent-a"),
      connectorAgentUpsert("connector-agent-b"),
      logicEvalComparisonUpsert("comparison-a"),
      logicEvalComparisonUpsert("comparison-b")
    ]);

    const connectorAgentUpserts = queries.filter((query) => query.sql.includes("insert into platform_data_connection_connector_agents"));
    const comparisonUpserts = queries.filter((query) => query.sql.includes("insert into platform_logic_eval_comparisons"));
    assert.equal(connectorAgentUpserts.length, 1);
    assert.equal(comparisonUpserts.length, 1);
    assert.match(connectorAgentUpserts[0]?.sql ?? "", /jsonb_to_recordset\(\$1::jsonb\)/);
    assert.match(comparisonUpserts[0]?.sql ?? "", /jsonb_to_recordset\(\$1::jsonb\)/);
    assert.deepEqual(JSON.parse(String(connectorAgentUpserts[0]?.params?.[0])).map((row: { agent_id: string }) => row.agent_id), [
      "connector-agent-a",
      "connector-agent-b"
    ]);
    assert.deepEqual(JSON.parse(String(comparisonUpserts[0]?.params?.[0])).map((row: { comparison_id: string }) => row.comparison_id), [
      "comparison-a",
      "comparison-b"
    ]);
  });

  it("bounds large Logic Eval comparison payloads by encoded bytes", async () => {
    const largeTitle = "c".repeat(3 * 1024 * 1024);
    const queries = await runWriteBatch(Array.from({ length: 3 }, (_, index) =>
      logicEvalComparisonUpsert(`large-comparison-${index}`, `${largeTitle}-${index}`)
    ));

    const writes = queries.filter((query) => query.sql.includes("insert into platform_logic_eval_comparisons"));
    assert.ok(writes.length > 1);
    assert.equal(writes.reduce((total, query) => total + JSON.parse(String(query.params?.[0])).length, 0), 3);
    assert.ok(writes.every((query) => Buffer.byteLength(String(query.params?.[0]), "utf8") <= POSTGRES_JSONB_BATCH_MAX_BYTES));
  });

  it("bounds large connector agent payloads by encoded bytes", async () => {
    const largeDiagnostic = "x".repeat(3 * 1024 * 1024);
    const queries = await runWriteBatch(Array.from({ length: 3 }, (_, index) =>
      connectorAgentUpsert(`large-agent-${index}`, `${largeDiagnostic}-${index}`)
    ));

    const writes = queries.filter((query) => query.sql.includes("insert into platform_data_connection_connector_agents"));
    assert.deepEqual(writes.map((query) => JSON.parse(String(query.params?.[0])).length), [2, 1]);
    assert.ok(writes.every((query) => Buffer.byteLength(String(query.params?.[0]), "utf8") <= 8 * 1024 * 1024));
  });

  it("bulk upserts consecutive data connection sync runs and snapshots", async () => {
    const queries = await runWriteBatch([
      dataConnectionSyncRunUpsert("run-a"),
      dataConnectionSyncRunUpsert("run-b"),
      dataConnectionSyncSnapshotUpsert("snapshot-a", "run-a"),
      dataConnectionSyncSnapshotUpsert("snapshot-b", "run-b")
    ]);

    const runUpserts = queries.filter((query) =>
      query.sql.includes("insert into platform_executions")
      && query.sql.includes("select count(*)::int as saved_count")
      && JSON.parse(String(query.params?.[0]))[0]?.kind_id === "platform.data-connection.sync-run"
    );
    const snapshotUpserts = queries.filter((query) =>
      query.sql.includes("insert into platform_executions")
      && query.sql.includes("select count(*)::int as saved_count")
      && JSON.parse(String(query.params?.[0]))[0]?.kind_id === "platform.data-connection.sync-snapshot"
    );
    assert.equal(runUpserts.length, 1);
    assert.equal(snapshotUpserts.length, 1);
    assert.match(runUpserts[0]?.sql ?? "", /jsonb_to_recordset\(\$1::jsonb\)/);
    assert.match(snapshotUpserts[0]?.sql ?? "", /jsonb_to_recordset\(\$1::jsonb\)/);
    assert.match(runUpserts[0]?.sql ?? "", /platform_execution_attempt_refs/);
    assert.match(runUpserts[0]?.sql ?? "", /platform_execution_attempts/);
    assert.match(snapshotUpserts[0]?.sql ?? "", /platform_execution_attempt_refs/);
    assert.match(snapshotUpserts[0]?.sql ?? "", /platform_execution_attempts/);
    assert.deepEqual(JSON.parse(String(runUpserts[0]?.params?.[0])).map((row: { execution_id: string }) => row.execution_id), [
      "data-connection/sync-run/run-a",
      "data-connection/sync-run/run-b"
    ]);
    assert.deepEqual(JSON.parse(String(snapshotUpserts[0]?.params?.[0])).map((row: { execution_id: string; body: { runId: string } }) => ({
      snapshotId: row.execution_id,
      runId: row.body.runId
    })), [
      { snapshotId: "data-connection/sync-snapshot/snapshot-a", runId: "run-a" },
      { snapshotId: "data-connection/sync-snapshot/snapshot-b", runId: "run-b" }
    ]);
    const snapshotRows = JSON.parse(String(snapshotUpserts[0]?.params?.[0])) as Array<{
      body: { artifacts?: unknown[] };
      attempt_body: { artifacts?: unknown[] };
    }>;
    assert.ok(snapshotRows.every((row) => Array.isArray(row.body.artifacts)));
    assert.ok(snapshotRows.every((row) => !("artifacts" in row.attempt_body)));
  });

  it("bulk upserts consecutive runtime drafts and model studio models", async () => {
    const queries = await runWriteBatch([
      agentDraftUpsert("agent-a"),
      agentDraftUpsert("agent-b"),
      logicDraftUpsert("logic-draft-a"),
      logicDraftUpsert("logic-draft-b"),
      modelStudioModelUpsert("model-a"),
      modelStudioModelUpsert("model-b")
    ]);

    const agentDraftUpserts = queries.filter((query) => query.sql.includes("insert into platform_agent_drafts"));
    const logicDraftUpserts = queries.filter((query) => query.sql.includes("insert into platform_logic_drafts"));
    const modelUpserts = queries.filter((query) => query.sql.includes("insert into platform_model_studio_models"));
    assert.equal(agentDraftUpserts.length, 1);
    assert.equal(logicDraftUpserts.length, 1);
    assert.equal(modelUpserts.length, 1);
    assert.match(agentDraftUpserts[0]?.sql ?? "", /jsonb_to_recordset\(\$1::jsonb\)/);
    assert.match(logicDraftUpserts[0]?.sql ?? "", /jsonb_to_recordset\(\$1::jsonb\)/);
    assert.match(modelUpserts[0]?.sql ?? "", /jsonb_to_recordset\(\$1::jsonb\)/);
    assert.deepEqual(JSON.parse(String(agentDraftUpserts[0]?.params?.[0])).map((row: { agent_id: string }) => row.agent_id), [
      "agent-a",
      "agent-b"
    ]);
    assert.deepEqual(JSON.parse(String(logicDraftUpserts[0]?.params?.[0])).map((row: { draft_id: string }) => row.draft_id), [
      "logic-draft-a",
      "logic-draft-b"
    ]);
    const logicDraftScopeReads = queries.filter((query) => (
      query.sql.includes("select distinct drafts.organization_id") &&
      query.sql.includes("from platform_logic_drafts drafts") &&
      query.sql.includes("jsonb_to_recordset($1::jsonb)")
    ));
    assert.equal(logicDraftScopeReads.length, 1);
    assert.deepEqual(JSON.parse(String(logicDraftScopeReads[0]?.params?.[0])).map((row: { draft_id: string }) => row.draft_id), [
      "logic-draft-a",
      "logic-draft-b"
    ]);
    const logicDraftSummaryDeletes = queries.filter((query) => query.sql.includes("delete from platform_logic_draft_summary"));
    const logicDraftSummaryInserts = queries.filter((query) => query.sql.includes("insert into platform_logic_draft_summary"));
    assert.equal(logicDraftSummaryDeletes.length, 1);
    assert.equal(logicDraftSummaryInserts.length, 1);
    assert.match(logicDraftSummaryInserts[0]?.sql ?? "", /group by drafts\.organization_id, drafts\.space_id, drafts\.namespace, coalesce\(drafts\.project_id, ''\), drafts\.status/);
    assert.deepEqual(JSON.parse(String(logicDraftSummaryDeletes[0]?.params?.[0])), [
      {
        organization_id: "platform",
        space_id: "platform-default",
        namespace: "foundry",
        project_id: "project-1"
      }
    ]);
    assert.deepEqual(JSON.parse(String(logicDraftSummaryInserts[0]?.params?.[0])), JSON.parse(String(logicDraftSummaryDeletes[0]?.params?.[0])));
    assert.deepEqual(JSON.parse(String(modelUpserts[0]?.params?.[0])).map((row: { model_id: string }) => row.model_id), [
      "model-a",
      "model-b"
    ]);
  });

  it("bounds large Logic Draft payloads and summary scopes independently", async () => {
    const largeDescription = "l".repeat(3 * 1024 * 1024);
    const queries = await runWriteBatch(Array.from({ length: 3 }, (_, index) =>
      logicDraftUpsert(`large-logic-draft-${index}`, `${largeDescription}-${index}`)
    ));

    const writes = queries.filter((query) => query.sql.includes("insert into platform_logic_drafts"));
    assert.ok(writes.length > 1);
    assert.equal(writes.reduce((total, query) => total + JSON.parse(String(query.params?.[0])).length, 0), 3);
    assert.ok(writes.every((query) => Buffer.byteLength(String(query.params?.[0]), "utf8") <= POSTGRES_JSONB_BATCH_MAX_BYTES));

    const scopeParameters = queries
      .filter((query) => query.sql.includes("platform_logic_draft_summary") || query.sql.includes("select distinct drafts.organization_id"))
      .map((query) => String(query.params?.[0]));
    assert.ok(scopeParameters.length >= 3);
    assert.ok(scopeParameters.every((parameter) => Buffer.byteLength(parameter, "utf8") <= POSTGRES_JSONB_BATCH_MAX_BYTES));
  });

  it("bounds Agent draft bulk upserts by encoded bytes", async () => {
    const operations = ["large-a", "large-b", "large-c"].map((agentId) => {
      const operation = agentDraftUpsert(agentId);
      if (operation.kind !== "agent-draft.upsert") throw new Error("expected Agent draft upsert");
      return {
        ...operation,
        draft: { ...operation.draft, instructions: "x".repeat(3 * 1024 * 1024) }
      };
    });
    const queries = await runWriteBatch(operations);
    const batches = queries.filter((query) => query.sql.includes("insert into platform_agent_drafts"));

    assert.deepEqual(batches.map((query) => JSON.parse(String(query.params?.[0])).length), [2, 1]);
    assert.equal(batches.every((query) =>
      Buffer.byteLength(String(query.params?.[0]), "utf8") <= POSTGRES_JSONB_BATCH_MAX_BYTES
    ), true);
  });

});

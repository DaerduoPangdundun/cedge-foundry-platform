import assert from "node:assert/strict";
import test from "node:test";

import { checkConnectorRuntimeTextBoundary } from "./connector_runtime_checks.mjs";

test("checkConnectorRuntimeTextBoundary rejects connector-agent schemas without normalized dispatch indexes", () => {
  const errors = [];
  checkConnectorRuntimeTextBoundary(
    "apps/api/schema/baseline/99_data_connection_connector_agent_dispatch_convergence.sql",
    "create table platform_data_connection_connector_agents (payload jsonb not null);",
    errors
  );
  assert.equal(errors.some((error) => error.includes("normalized and queryable")), true);
});

test("checkConnectorRuntimeTextBoundary rejects whole-response readers in connector runtimes", () => {
  const vendorErrors = [];
  checkConnectorRuntimeTextBoundary(
    "apps/connectors/src/vendors/example/service.ts",
    "const value = await response.json();",
    vendorErrors
  );
  assert.match(vendorErrors.join("\n"), /whole-response readers are retired/);

  const operationErrors = [];
  checkConnectorRuntimeTextBoundary(
    "apps/api/src/data_connection/connectors/operation_executor.ts",
    "const value = await response.text();",
    operationErrors
  );
  assert.match(operationErrors.join("\n"), /must not restore whole-response readers/);
});

test("checkConnectorRuntimeTextBoundary requires byte-count and cancellation contracts", () => {
  const errors = [];
  checkConnectorRuntimeTextBoundary(
    "apps/connectors/src/bounded_http_response.ts",
    "export async function readResponse() {}",
    errors
  );
  assert.match(errors.join("\n"), /declared and streamed byte limits with cancellation/);

  const apiErrors = [];
  checkConnectorRuntimeTextBoundary(
    "apps/api/src/data_connection/connectors/bounded_http_response.ts",
    "export async function readResponse() {}",
    apiErrors
  );
  assert.match(apiErrors.join("\n"), /shared Data Connection response reads/);
});

test("checkConnectorRuntimeTextBoundary rejects whole-history and whole-page connector state", () => {
  const healthErrors = [];
  checkConnectorRuntimeTextBoundary(
    "apps/api/src/data_connection/connectors/service.ts",
    "const operations = []; operations.push(...page.operations);",
    healthErrors
  );
  assert.match(healthErrors.join("\n"), /must not be accumulated as whole operation records/);

  const codebeamerErrors = [];
  checkConnectorRuntimeTextBoundary(
    "apps/connectors/src/vendors/codebeamer/service_operations.ts",
    "const signature = JSON.stringify(items.map((item) => item));",
    codebeamerErrors
  );
  assert.match(codebeamerErrors.join("\n"), /must not retain serialized page bodies/);
});

test("checkConnectorRuntimeTextBoundary rejects retired School Knowledge whole-document extraction", () => {
  const errors = [];
  checkConnectorRuntimeTextBoundary(
    "apps/connectors/src/vendors/school_knowledge/service.ts",
    'async function fetchBytes(response) { return response.arrayBuffer(); }\nJSON.parse(raw)\ntype ExtractionKind = "json" | "html"',
    errors
  );
  assert.match(errors.join("\n"), /must not restore whole-document memory extraction/);
  assert.match(errors.join("\n"), /must remain byte-bounded/);
});

test("checkConnectorRuntimeTextBoundary rejects the removed connector job relay", () => {
  const errors = [];

  checkConnectorRuntimeTextBoundary(
    "apps/connectors/src/agent_platform_client.ts",
    "async function pollRelay() { return fetch('/api/data-connection/agents/relay/poll'); }",
    errors
  );

  assert.match(errors.join("\n"), /connector execution relay is removed/);
});

test("checkConnectorRuntimeTextBoundary rejects fixed-window connector agent registry listings", () => {
  const errors = [];

  checkConnectorRuntimeTextBoundary(
    "apps/api/src/data_connection/storage/connector_agent_registry_store.ts",
    [
      "export function createPersistentConnectorAgentRegistryStore() {",
      "  const connectorAgents = requireConnectorAgentPersistence(persistence);",
      "  return {",
      "    list: () => connectorAgents.listConnectorAgents(namespace, 500),",
      "    get: () => connectorAgents.getConnectorAgent(namespace, agentId)",
      "  };",
      "}"
    ].join("\n"),
    errors
  );

  assert.match(errors.join("\n"), /must expose bounded pages and exact dispatch selection instead of full-registry reads/);
});

test("checkConnectorRuntimeTextBoundary rejects connector-agent persistence without direct dispatch selection", () => {
  const errors = [];

  checkConnectorRuntimeTextBoundary(
    "apps/api/src/data_connection/storage/data_connection_connector_agent_persistence.ts",
    "export interface DataConnectionConnectorAgentPersistence { listConnectorAgents(namespace: string): Promise<unknown[]>; }",
    errors
  );
  checkConnectorRuntimeTextBoundary(
    "apps/api/src/core/persistence/postgres/domains/platform_persistence_postgres_connector_agents.ts",
    "export class PostgresDataConnectionConnectorAgentPersistence { async listConnectorAgents() { return []; } }",
    errors
  );

  assert.match(errors.join("\n"), /must expose bounded management pages and direct dispatch selection/);
  assert.match(errors.join("\n"), /must not expose a full or fixed-window registry list/);
  assert.match(errors.join("\n"), /must select one indexed, lease-valid candidate directly/);
  assert.match(errors.join("\n"), /must not restore a registry-wide list method/);
});

test("checkConnectorRuntimeTextBoundary rejects S3 health full-count claims from bounded samples", () => {
  const errors = [];

  checkConnectorRuntimeTextBoundary(
    "apps/api/src/data_connection/connectors/s3/s3_connector_client.ts",
    [
      "export async function s3Health(config) {",
      "  const objects = await listObjects(client, config, 1000);",
      "  return {",
      "    rowCount: objects.length,",
      "    summary: `Connected to ${publicEndpoint}; ${objects.length} objects under configured prefix.`",
      "  };",
      "}"
    ].join("\n"),
    errors
  );

  assert.match(errors.join("\n"), /S3 object listings must expose sample truncation/);
  assert.match(errors.join("\n"), /S3 health must not present a bounded object sample as a full object count/);
});

test("checkConnectorRuntimeTextBoundary rejects S3 schema rowCount from bounded samples", () => {
  const errors = [];

  checkConnectorRuntimeTextBoundary(
    "apps/api/src/data_connection/connectors/s3/s3_connector_snapshots.ts",
    [
      "export async function s3SourceSchemaSnapshot(generatedAt, config) {",
      "  const objects = await listObjects(client, config, 1000);",
      "  return {",
      "    rowCount: objects.length,",
      "    provenance: { diagnostics: [] }",
      "  };",
      "}"
    ].join("\n"),
    errors
  );

  assert.match(errors.join("\n"), /S3 schema and preview snapshots must label bounded object listings as samples/);
  assert.match(errors.join("\n"), /S3 schema snapshots must not present a bounded object sample as a full rowCount/);
});

test("checkConnectorRuntimeTextBoundary rejects tenantless configured source credentials", () => {
  const runtimeErrors = [];
  checkConnectorRuntimeTextBoundary(
    "apps/api/src/data_connection/connectors/configured_source_runtime.ts",
    [
      'source.kind !== "rest-api"',
      'source.kind !== "oceans-x-weather"',
      'source.kind !== "oceans-x-vessel"',
      "createRestApiInstanceConnectorAdapter",
      'source.kind === "rest-api" || source.kind === "oceans-x-weather" || source.kind === "oceans-x-vessel"',
      "sourceType?.vendor",
      "secrets.getSecret(ref)"
    ].join("\n"),
    runtimeErrors
  );
  assert.match(runtimeErrors.join("\n"), /credentials must be read inside the Data Connection tenant scope/);

  const credentialErrors = [];
  checkConnectorRuntimeTextBoundary(
    "apps/api/src/data_connection/credentials/source_credentials.ts",
    "store.deleteSecret(ref)\nstore.listSecrets(options)\nstore.putSecret(request)",
    credentialErrors
  );
  assert.match(credentialErrors.join("\n"), /must share the Data Connection tenant scope/);
});

test("checkConnectorRuntimeTextBoundary rejects tenantless Data Connection operation persistence", () => {
  const storeErrors = [];
  checkConnectorRuntimeTextBoundary(
    "apps/api/src/data_connection/storage/operation_store.ts",
    [
      "write(operation: DataConnectionOperationRecord)",
      "writeDataConnectionOperation(options.appRoot, operation",
      'kind: "data-connection.operation.upsert"',
      'eventType: "data_connection.operation.recorded"'
    ].join("\n"),
    storeErrors
  );
  assert.match(storeErrors.join("\n"), /must write into the calling tenant/);
  assert.match(storeErrors.join("\n"), /records and their audit events must share the calling tenant/);

  const executionErrors = [];
  checkConnectorRuntimeTextBoundary(
    "apps/api/src/data_connection/operations/operations.ts",
    "await store.write(operation);",
    executionErrors
  );
  assert.match(executionErrors.join("\n"), /execution must pass its trusted tenant scope/);

  const writebackErrors = [];
  checkConnectorRuntimeTextBoundary(
    "apps/api/src/data_connection/writeback/writeback.ts",
    "await operationStore.write(operation);",
    writebackErrors
  );
  assert.match(writebackErrors.join("\n"), /writeback operation history must preserve its tenant scope/);
});

test("checkConnectorRuntimeTextBoundary rejects tenantless Data Connection sync persistence", () => {
  const storeErrors = [];
  checkConnectorRuntimeTextBoundary(
    "apps/api/src/data_connection/storage/sync_run_store.ts",
    [
      "prepareWrite(registry, run)",
      'kind: "data-connection.sync-run.upsert"',
      'kind: "data-connection.sync-snapshot.upsert"',
      'eventType: "data_connection.sync_run.created"',
      'eventType: "data_connection.sync_snapshot.materialized"'
    ].join("\n"),
    storeErrors
  );
  assert.match(storeErrors.join("\n"), /must persist in the calling tenant/);
  assert.match(storeErrors.join("\n"), /writes must share one tenant/);

  const executionErrors = [];
  checkConnectorRuntimeTextBoundary(
    "apps/api/src/data_connection/sync/runs.ts",
    "store.prepareWrite(registry, run)",
    executionErrors
  );
  assert.match(executionErrors.join("\n"), /must pass its trusted tenant scope into atomic persistence/);
});

test("checkConnectorRuntimeTextBoundary rejects tenantless Data Connection source mirror persistence", () => {
  const storeErrors = [];
  checkConnectorRuntimeTextBoundary(
    "apps/api/src/data_connection/storage/source_mirror_store.ts",
    [
      "writeRun(run: DataConnectionSourceMirrorRunRecord)",
      'kind: "data-connection.source-mirror.upsert"',
      'kind: "data-connection.source-mirror-run.upsert"',
      'kind: "data-connection.source-mirror-checkpoint.upsert"',
      'kind: "data-connection.mirror-schema-snapshot.upsert"',
      'kind: "data-connection.mirror-schema-review.upsert"',
      'eventType: "data_connection.source_mirror_run.recorded"'
    ].join("\n"),
    storeErrors
  );
  assert.match(storeErrors.join("\n"), /state must persist in the calling tenant/);
  assert.match(storeErrors.join("\n"), /writes must share one tenant/);

  const serviceErrors = [];
  checkConnectorRuntimeTextBoundary(
    "apps/api/src/data_connection/connectors/service.ts",
    "sourceMirrorStore.writeRun(trustedSourceMirrorRun(request, filters))",
    serviceErrors
  );
  assert.match(serviceErrors.join("\n"), /must pass their trusted tenant scope to persistence/);

  const workerErrors = [];
  checkConnectorRuntimeTextBoundary(
    "apps/api/src/data_connection/sync/source_mirror_worker.ts",
    "await sourceMirrorStore.writeCheckpoint(checkpoint);",
    workerErrors
  );
  assert.match(workerErrors.join("\n"), /must persist checkpoint transitions in their drain tenant/);
});

test("checkConnectorRuntimeTextBoundary rejects live truncated syncs before mirror projection", () => {
  const executorErrors = [];
  checkConnectorRuntimeTextBoundary(
    "apps/api/src/data_connection/connectors/sync_executor.ts",
    "const blockers = uniqueBlockers(run.blockers);",
    executorErrors
  );
  assert.match(executorErrors.join("\n"), /must fail closed on truncated artifacts/);

  const projectionErrors = [];
  checkConnectorRuntimeTextBoundary(
    "apps/api/src/data_connection/sync/mirror_projection.ts",
    "return run.status === \"completed\" && snapshot.status === \"completed\";",
    projectionErrors
  );
  assert.match(projectionErrors.join("\n"), /must reject truncated connector artifacts/);
});

test("checkConnectorRuntimeTextBoundary accepts reference-backed live artifact completeness", () => {
  const errors = [];
  checkConnectorRuntimeTextBoundary(
    "apps/api/src/data_connection/connectors/sync_executor.ts",
    [
      "blockersForIncompleteArtifacts",
      "artifact.truncated === true",
      "artifact.kind !== \"snapshot_table\" && artifact.kind !== \"change_events\"",
      "artifact.rowDataReference?.rowCount ?? artifact.rows?.length ?? 0",
      "artifact.rowCount !== materializedRowCount",
      "incomplete (truncated or rowCount inconsistent)",
      "Previous governed mirror state was retained."
    ].join("\n"),
    errors
  );
  assert.deepEqual(errors, []);
});

test("checkConnectorRuntimeTextBoundary rejects tenantless Data Connection writeback proposal updates", () => {
  const storeErrors = [];
  checkConnectorRuntimeTextBoundary(
    "apps/api/src/data_connection/writeback/writeback_proposal_store.ts",
    [
      "recordExecution(proposalId, execution)",
      "audit.getWriteBackProposal(namespace, proposalId)",
      'event: { namespace, area: DATA_CONNECTION_AREA, eventType: "data_connection.writeback.proposal_recorded" }'
    ].join("\n"),
    storeErrors
  );
  assert.match(storeErrors.join("\n"), /must read the proposal in the calling tenant/);
  assert.match(storeErrors.join("\n"), /lifecycle events must share the proposal tenant/);

  const executionErrors = [];
  checkConnectorRuntimeTextBoundary(
    "apps/api/src/data_connection/writeback/writeback.ts",
    "proposalStore.recordExecution(proposal.proposalId, execution);",
    executionErrors
  );
  assert.match(executionErrors.join("\n"), /must pass its loaded proposal scope/);
});

test("checkConnectorRuntimeTextBoundary rejects cross-tenant webhook rate-limit buckets", () => {
  const errors = [];
  checkConnectorRuntimeTextBoundary(
    "apps/api/src/data_connection/connectors/operation_executor.ts",
    [
      '"data-connection-webhook"',
      'request.projectId ?? "global-project"',
      "webhook.id"
    ].join("\n"),
    errors
  );
  assert.match(errors.join("\n"), /rate limits must isolate tenant and project resource identities/);
});

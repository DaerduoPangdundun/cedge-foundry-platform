import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { PostgresPlatformAipControlPersistence } from "../domains/platform_persistence_postgres_aip_control.js";
import { PostgresPlatformMapControlPersistence } from "../domains/platform_persistence_postgres_map_control.js";
import {
  PostgresPlatformAgentPersistence,
  upsertPostgresAgentJob
} from "../domains/platform_persistence_postgres_agents.js";
import {
  nextApplicationWorkbenchVersionCursor,
  PostgresPlatformApplicationWorkbenchPersistence
} from "../domains/platform_persistence_postgres_application_workbench.js";
import { PostgresDeveloperApplicationPersistence } from "../domains/platform_persistence_postgres_developer_applications.js";
import { PostgresPlatformAssetGraphPersistence } from "../domains/platform_persistence_postgres_asset_graph.js";
import { PostgresPlatformCodePersistence } from "../domains/platform_persistence_postgres_code.js";
import { PostgresDataConnectionConnectorAgentPersistence } from "../domains/platform_persistence_postgres_connector_agents.js";
import { PostgresPlatformCoreAuditPersistence } from "../domains/platform_persistence_postgres_core_audit.js";
import {
  PostgresDataConnectionAuditPersistence,
  PostgresDataConnectionMirrorGenerationPersistence,
  PostgresDataConnectionMirrorDatasetPersistence,
  PostgresDataConnectionStreamPersistence
} from "../domains/platform_persistence_postgres_data_connection.js";
import {
  createPostgresPlatformPersistenceDomains,
  type PostgresPlatformPersistenceDomains
} from "../platform_persistence_postgres_domains.js";
import { PostgresPlatformExperiencePersistence } from "../domains/platform_persistence_postgres_experience.js";
import { PostgresPlatformExecutionKernelPersistence } from "../domains/platform_persistence_postgres_execution_kernel.js";
import { PostgresFoundryConfigPersistence } from "../domains/platform_persistence_postgres_foundry_config.js";
import { PostgresPlatformGlobalSearchPersistence } from "../domains/platform_persistence_postgres_global_search.js";
import { PostgresPlatformLogicDraftPersistence } from "../domains/platform_persistence_postgres_logic_drafts.js";
import { PostgresPlatformMemoryPersistence } from "../domains/platform_persistence_postgres_memory.js";
import { PostgresPlatformMaterializationPersistence } from "../domains/platform_persistence_postgres_materializations.js";
import { PostgresPlatformModelResourceRegistryPersistence } from "../domains/platform_persistence_postgres_model_resources.js";
import { PostgresPlatformModelStudioPersistence } from "../domains/platform_persistence_postgres_model_studio.js";
import { PostgresPlatformObjectIndexPersistence } from "../domains/platform_persistence_postgres_object_index.js";
import { PostgresPlatformNotepadAiAuditPersistence } from "../domains/platform_persistence_postgres_notepad_ai_audit.js";
import { PostgresPlatformNotepadAiJobPersistence } from "../domains/platform_persistence_postgres_notepad_ai_jobs.js";
import { PostgresPlatformNotepadAiSessionPersistence } from "../domains/platform_persistence_postgres_notepad_ai_sessions.js";
import { PostgresPlatformOntologyDefinitionPersistence } from "../domains/platform_persistence_postgres_ontology.js";
import { PostgresPlatformGeneratedJoinEdgePersistence } from "../domains/platform_persistence_postgres_generated_join_edges.js";
import { PostgresPlatformOntologyManagerPersistence } from "../domains/platform_persistence_postgres_ontology_manager.js";
import { PostgresPlatformProjectResourceFilePersistence } from "../domains/platform_persistence_postgres_project_file_reads.js";
import { PostgresPlatformProjectResourcePersistence } from "../domains/platform_persistence_postgres_project_resources.js";
import { PostgresPlatformResourceManagementPersistence } from "../domains/platform_persistence_postgres_resource_management.js";
import { PostgresPlatformScenarioRunPersistence } from "../domains/platform_persistence_postgres_scenario_runs.js";
import { PostgresPlatformSecretPersistence } from "../domains/platform_persistence_postgres_secrets.js";
import { PostgresPlatformSqlStudioPersistence } from "../domains/platform_persistence_postgres_sql_studio.js";
import { PostgresPlatformSubscriptionPersistence } from "../domains/platform_persistence_postgres_subscriptions.js";
import { PostgresPlatformWorkflowLineagePersistence } from "../domains/platform_persistence_postgres_workflow_lineage.js";
import { PostgresPlatformWriteProposalPersistence } from "../domains/platform_persistence_postgres_write_proposals.js";
import { PostgresPlatformDatasetKernelProjectionHeadPersistence } from "../domains/platform_persistence_postgres_dataset_kernel.js";
import { PostgresPipelineEventReplayGovernancePersistence } from "../domains/platform_persistence_postgres_pipeline_event_replay.js";
import { PostgresPipelineVersionControlPersistence } from "../domains/platform_persistence_postgres_pipeline_version_control.js";
import { PostgresMarketplaceCatalogProjectionPersistence } from "../domains/platform_persistence_postgres_marketplace_catalog.js";

const TEST_TENANT = { organizationId: "platform", spaceId: "platform-default" } as const;

function readBaselineSchemaSource(): string {
  const baselineDir = new URL("../../../../../schema/baseline/", import.meta.url);
  return readdirSync(baselineDir)
    .filter((filename) => /^[a-z0-9][a-z0-9_-]*\.sql$/.test(filename))
    .sort()
    .map((filename) => readFileSync(new URL(filename, baselineDir), "utf8"))
    .join("\n");
}

function readAgentRepositorySource(): string {
  return readFileSync(
    new URL("../domains/platform_persistence_postgres_agents_repository.ts", import.meta.url),
    "utf8"
  );
}

function readAgentRuntimeClaimsSource(): string {
  return readFileSync(
    new URL("../domains/platform_persistence_postgres_agents_runtime_claims.ts", import.meta.url),
    "utf8"
  );
}

function readAgentWritesSource(): string {
  return readFileSync(
    new URL("../domains/platform_persistence_postgres_agents_writes.ts", import.meta.url),
    "utf8"
  );
}

describe("PostgresPlatformPersistence domains", () => {
  it("wires every domain persistence implementation from one helper", () => {
    const domains = createPostgresPlatformPersistenceDomains({} as never, async () => undefined);
    const expected: Record<keyof PostgresPlatformPersistenceDomains, Function> = {
      executions: PostgresPlatformExecutionKernelPersistence,
      ontologyManager: PostgresPlatformOntologyManagerPersistence,
      datasetKernelProjectionHeads: PostgresPlatformDatasetKernelProjectionHeadPersistence,
      pipelineEventReplayGovernance: PostgresPipelineEventReplayGovernancePersistence,
      pipelineVersionControl: PostgresPipelineVersionControlPersistence,
      assetGraph: PostgresPlatformAssetGraphPersistence,
      aipControl: PostgresPlatformAipControlPersistence,
      mapControl: PostgresPlatformMapControlPersistence,
      code: PostgresPlatformCodePersistence,
      connectorAgents: PostgresDataConnectionConnectorAgentPersistence,
      workflowLineage: PostgresPlatformWorkflowLineagePersistence,
      ontologyDefinitions: PostgresPlatformOntologyDefinitionPersistence,
      ontologyGeneratedJoinEdges: PostgresPlatformGeneratedJoinEdgePersistence,
      objectIndex: PostgresPlatformObjectIndexPersistence,
      foundryConfig: PostgresFoundryConfigPersistence,
      marketplaceCatalog: PostgresMarketplaceCatalogProjectionPersistence,
      agents: PostgresPlatformAgentPersistence,
      logicDrafts: PostgresPlatformLogicDraftPersistence,
      modelResourceRegistry: PostgresPlatformModelResourceRegistryPersistence,
      dataConnectionAudit: PostgresDataConnectionAuditPersistence,
      dataConnectionMirrorGenerations: PostgresDataConnectionMirrorGenerationPersistence,
      dataConnectionMirrorDataset: PostgresDataConnectionMirrorDatasetPersistence,
      dataConnectionStream: PostgresDataConnectionStreamPersistence,
      coreAudit: PostgresPlatformCoreAuditPersistence,
      memory: PostgresPlatformMemoryPersistence,
      materializations: PostgresPlatformMaterializationPersistence,
      scenarioRuns: PostgresPlatformScenarioRunPersistence,
      sqlStudio: PostgresPlatformSqlStudioPersistence,
      applicationWorkbench: PostgresPlatformApplicationWorkbenchPersistence,
      developerApplications: PostgresDeveloperApplicationPersistence,
      modelStudio: PostgresPlatformModelStudioPersistence,
      secrets: PostgresPlatformSecretPersistence,
      experience: PostgresPlatformExperiencePersistence,
      projectResources: PostgresPlatformProjectResourcePersistence,
      projectResourceFiles: PostgresPlatformProjectResourceFilePersistence,
      writeProposals: PostgresPlatformWriteProposalPersistence,
      subscriptions: PostgresPlatformSubscriptionPersistence,
      resourceManagement: PostgresPlatformResourceManagementPersistence,
      globalSearch: PostgresPlatformGlobalSearchPersistence,
      notepadAiAudit: PostgresPlatformNotepadAiAuditPersistence,
      notepadAiJobs: PostgresPlatformNotepadAiJobPersistence,
      notepadAiSessions: PostgresPlatformNotepadAiSessionPersistence
    };

    assert.deepEqual(Object.keys(domains).sort(), Object.keys(expected).sort());
    for (const [key, implementation] of Object.entries(expected)) {
      assert.ok(
        domains[key as keyof PostgresPlatformPersistenceDomains] instanceof implementation,
        `${key} should be wired to ${implementation.name}`
      );
    }
  });

  it("orders Code repository branches by the physical branch_name column", async () => {
    const queries: Array<{ sql: string; params?: unknown[] }> = [];
    const branch = {
      repoId: "repo-one",
      name: "master",
      createdAt: "2026-07-17T00:00:00.000Z",
      createdBy: "admin"
    };
    const client = {
      query: async (sql: string, params?: unknown[]) => {
        queries.push({ sql, params });
        return sql.includes("from platform_code_branches")
          ? { rows: [{ payload: branch }], rowCount: 1 }
          : { rows: [], rowCount: 0 };
      },
      release: () => undefined
    };
    const persistence = new PostgresPlatformCodePersistence(
      { connect: async () => client } as never,
      async () => undefined
    );

    assert.deepEqual(await persistence.listBranches("foundry", "repo-one", TEST_TENANT), [branch]);
    const branchQuery = queries.find((query) => query.sql.includes("from platform_code_branches"));
    assert.match(branchQuery?.sql ?? "", /order by branch_name asc/);
    assert.doesNotMatch(branchQuery?.sql ?? "", /order by name asc/);
  });

  it("pages and counts Control Panel approvals through indexed tuple queries", async () => {
    const queries: Array<{ sql: string; params?: unknown[] }> = [];
    const approval = (approvalId: string, createdAt: string) => ({
      approvalId,
      kind: "control_panel_approval" as const,
      moduleId: "authentication",
      title: approvalId,
      status: "pending" as const,
      createdAt,
      updatedAt: createdAt,
      requestedAt: createdAt
    });
    const client = {
      query: async (sql: string, params?: unknown[]) => {
        queries.push({ sql, params });
        if (sql.includes("select payload, created_at, approval_id")) {
          return {
            rows: [
              { payload: approval("approval-3", "2026-07-11T03:00:00.000Z"), created_at: new Date("2026-07-11T03:00:00.000Z"), approval_id: "approval-3" },
              { payload: approval("approval-2", "2026-07-11T02:00:00.000Z"), created_at: new Date("2026-07-11T02:00:00.000Z"), approval_id: "approval-2" },
              { payload: approval("approval-1", "2026-07-11T01:00:00.000Z"), created_at: new Date("2026-07-11T01:00:00.000Z"), approval_id: "approval-1" }
            ],
            rowCount: 3
          };
        }
        if (sql.includes("group by status")) {
          return { rows: [{ status: "pending", count: 7 }, { status: "approved", count: 2 }], rowCount: 2 };
        }
        return { rows: [], rowCount: 0 };
      },
      release: () => undefined
    };
    const persistence = new PostgresPlatformExperiencePersistence({ connect: async () => client } as never, async () => undefined);

    const page = await persistence.listControlPanelApprovalPage("foundry", {
      ...TEST_TENANT,
      limit: 2,
      status: "pending",
      moduleId: "authentication",
      cursor: { createdAt: "2026-07-12T00:00:00.000Z", approvalId: "approval-z" }
    });
    assert.deepEqual(page.approvals.map((item) => item.approvalId), ["approval-3", "approval-2"]);
    assert.deepEqual(page.nextCursor, { createdAt: "2026-07-11T02:00:00.000Z", approvalId: "approval-2" });
    const pageQuery = queries.find((query) => query.sql.includes("select payload, created_at, approval_id"));
    assert.match(pageQuery?.sql ?? "", /\(created_at, approval_id\) </);
    assert.match(pageQuery?.sql ?? "", /status = \$4/);
    assert.match(pageQuery?.sql ?? "", /module_id = \$5/);
    assert.equal(pageQuery?.params?.at(-1), 3);

    const counts = await persistence.countControlPanelApprovals("foundry", {
      ...TEST_TENANT,
      moduleId: "authentication"
    });
    assert.deepEqual(counts, { pending: 7, approved: 2, rejected: 0, total: 9 });
    const countQuery = queries.find((query) => query.sql.includes("group by status"));
    assert.match(countQuery?.sql ?? "", /module_id = \$4/);
  });

  it("keeps Marketplace installation page limits small and pushes status filters into SQL", async () => {
    const queries: Array<{ sql: string; params?: unknown[] }> = [];
    const installation = {
      installationId: "installation-1",
      productId: "product-1",
      productName: "Product 1",
      version: "1.0.0",
      projectId: "project-1",
      projectName: "Project 1",
      status: "installing" as const,
      installedAt: "2026-07-11T03:00:00.000Z",
      installedBy: "operator",
      inputValues: {},
      generatedDraftIds: []
    };
    const client = {
      query: async (sql: string, params?: unknown[]) => {
        queries.push({ sql, params });
        if (sql.includes("select payload, installed_at, installation_id")) {
          return {
            rows: [
              {
                payload: installation,
                installed_at: new Date("2026-07-11T03:00:00.000Z"),
                installation_id: "installation-1"
              },
              {
                payload: { ...installation, installationId: "installation-0" },
                installed_at: new Date("2026-07-11T02:00:00.000Z"),
                installation_id: "installation-0"
              }
            ],
            rowCount: 2
          };
        }
        return { rows: [], rowCount: 0 };
      },
      release: () => undefined
    };
    const persistence = new PostgresPlatformExperiencePersistence(
      { connect: async () => client } as never,
      async () => undefined
    );

    const page = await persistence.listMarketplaceInstallationsPage("foundry", {
      organizationId: "org-one",
      spaceId: "space-one",
      limit: 1,
      statuses: ["installing", "installed"],
      productId: "product-one",
      installationId: "installation-1"
    });

    assert.deepEqual(page.installations.map((item) => item.installationId), ["installation-1"]);
    assert.deepEqual(page.nextCursor, {
      installedAt: "2026-07-11T03:00:00.000Z",
      installationId: "installation-1"
    });
    const pageQuery = queries.find((query) => query.sql.includes("select payload, installed_at, installation_id"));
    assert.match(pageQuery?.sql ?? "", /status = any\(\$4::text\[\]\)/);
    assert.match(pageQuery?.sql ?? "", /product_id = \$5/);
    assert.match(pageQuery?.sql ?? "", /installation_id = \$6/);
    assert.match(pageQuery?.sql ?? "", /order by installed_at desc, installation_id desc/);
    assert.match(pageQuery?.sql ?? "", /limit \$7/);
    assert.deepEqual(pageQuery?.params?.[3], ["installing", "installed"]);
    assert.equal(pageQuery?.params?.[5], "installation-1");
    assert.equal(pageQuery?.params?.at(-1), 2);
  });

  it("routes exact Marketplace installation lookups through the tenant-scoped primary key", async () => {
    const queries: Array<{ sql: string; params?: unknown[] }> = [];
    const client = {
      query: async (sql: string, params?: unknown[]) => {
        queries.push({ sql, params });
        if (sql.includes("select payload, installed_at, installation_id")) {
          return {
            rows: [{
              payload: { installationId: "installation-1" },
              installed_at: new Date("2026-07-11T03:00:00.000Z"),
              installation_id: "installation-1"
            }],
            rowCount: 1
          };
        }
        return { rows: [], rowCount: 0 };
      },
      release: () => undefined
    };
    const persistence = new PostgresPlatformExperiencePersistence(
      { connect: async () => client } as never,
      async () => undefined
    );

    const page = await persistence.listMarketplaceInstallationsPage("foundry", {
      organizationId: "org-one",
      spaceId: "space-one",
      limit: 1,
      installationId: "installation-1"
    });

    assert.deepEqual(page.installations.map((item) => item.installationId), ["installation-1"]);
    const pageQuery = queries.find((query) => query.sql.includes("select payload, installed_at, installation_id"));
    assert.match(pageQuery?.sql ?? "", /where organization_id = \$1 and space_id = \$2 and namespace = \$3/);
    assert.match(pageQuery?.sql ?? "", /and installation_id = \$4/);
    assert.doesNotMatch(pageQuery?.sql ?? "", /project_id/);
    assert.match(pageQuery?.sql ?? "", /order by organization_id, space_id, namespace, installation_id/);
    assert.match(pageQuery?.sql ?? "", /limit \$5/);
    assert.deepEqual(pageQuery?.params, ["org-one", "space-one", "foundry", "installation-1", 2]);
  });

  it("pushes due managed Foundry product report selection into PostgreSQL", async () => {
    const queries: Array<{ sql: string; params?: unknown[] }> = [];
    const client = {
      query: async (sql: string, params?: unknown[]) => {
        queries.push({ sql, params });
        return { rows: [], rowCount: 0 };
      },
      release: () => undefined
    };
    const persistence = new PostgresPlatformExperiencePersistence(
      { connect: async () => client } as never,
      async () => undefined
    );

    await persistence.listMarketplaceInstallationsPage("foundry", {
      organizationId: "org-one",
      spaceId: "space-one",
      foundryProductOnly: true,
      foundryProductReportDueAt: "2026-08-14T03:00:00.000Z",
      limit: 25
    });

    const pageQuery = queries.find((query) => query.sql.includes("select payload, installed_at, installation_id"));
    assert.match(pageQuery?.sql ?? "", /payload \? 'foundryProduct'/);
    assert.match(pageQuery?.sql ?? "", /foundryProduct,deliveryMode.*= 'managed'/s);
    assert.match(pageQuery?.sql ?? "", /foundryProduct,reporting,nextAttemptAt/s);
    assert.match(pageQuery?.sql ?? "", /foundryProduct,reporting,leaseUntil/s);
    assert.match(pageQuery?.sql ?? "", /order by installed_at desc, installation_id desc/);
    assert.deepEqual(pageQuery?.params, [
      "org-one",
      "space-one",
      "foundry",
      "2026-08-14T03:00:00.000Z",
      26
    ]);
  });

  it("pages Application Workbench apps with keyset cursors", async () => {
    const queries: Array<{ sql: string; params?: unknown[] }> = [];
    const client = {
      query: async (sql: string, params?: unknown[]) => {
        queries.push({ sql, params });
        if (sql.includes("from platform_resources")) {
          return {
            rows: [{
              organization_id: "platform",
              space_id: "platform-default",
              namespace: "foundry",
              resource_id: "application-workbench/app-next",
              kind_id: "platform.application-workbench.app",
              project_id: "project-a",
              name: "App next",
              status: "active",
              schema_version: 1,
              revision: 1,
              body: {
                applicationId: "app-next",
                updatedAt: "2026-06-20T00:00:00.000Z"
              },
              metadata: {},
              created_at: new Date("2026-06-20T00:00:00.000Z"),
              created_by: null,
              updated_at: new Date("2026-06-20T00:00:00.000Z"),
              updated_by: null,
              archived_at: null
            }],
            rowCount: 1
          };
        }
        return { rows: [], rowCount: 0 };
      },
      release: () => undefined
    };
    const persistence = new PostgresPlatformApplicationWorkbenchPersistence({
      connect: async () => client
    } as never, async () => undefined);

    const page = await persistence.listWorkbenchAppsPage("foundry", {
      ...TEST_TENANT,
      status: "published",
      cursor: {
        updatedAt: "2026-06-21T00:00:00.000Z",
        applicationId: "app-before"
      },
      limit: 250
    });

    assert.equal(page.apps[0]?.applicationId, "app-next");
    assert.equal(page.nextCursor, undefined);
    const query = queries.find((item) => item.sql.includes("from platform_resources"));
    assert.ok(query, "Application Workbench should read the resource kernel");
    assert.match(query.sql, /updated_at < \$6::timestamptz/);
    assert.match(query.sql, /resource_id > \$7/);
    assert.match(query.sql, /order by updated_at desc, resource_id asc/);
    assert.deepEqual(query.params, [
      "platform",
      "platform-default",
      "foundry",
      "platform.application-workbench.app",
      "active",
      "2026-06-21T00:00:00.000Z",
      "application-workbench/app-before",
      251
    ]);
  });

  it("resolves the latest immutable Application Workbench publication at a replay time", async () => {
    const queries: Array<{ sql: string; params?: unknown[] }> = [];
    const body = (version: number, updatedAt: string, publishedAt: string, bindingId: string) => ({
      applicationId: "history-app",
      title: `History v${version}`,
      description: "Historical app",
      projectId: "project-a",
      status: "published",
      icon: "applications",
      template: "operations",
      routePath: "/foundry/?section=gotham",
      previewUrl: "/foundry/?section=applications",
      createdAt: "2026-07-20T00:00:00.000Z",
      createdBy: "author",
      updatedAt,
      updatedBy: "publisher",
      draftVersion: version,
      version,
      publishedAt,
      publishedBy: "publisher",
      references: { ontologyObjectTypes: [], savedObjectSets: [bindingId], actionTypes: [], tools: [] },
      bindings: [{ kind: "saved_object_set", id: bindingId, required: true }]
    });
    const row = (revision: number, changedAt: string, record: ReturnType<typeof body>) => ({
      organization_id: "platform",
      space_id: "platform-default",
      namespace: "foundry",
      resource_id: "application-workbench/history-app",
      revision,
      kind_id: "platform.application-workbench.app",
      project_id: "project-a",
      name: record.title,
      status: "active",
      schema_version: 1,
      body: record,
      metadata: {},
      change_kind: "updated",
      changed_at: changedAt,
      changed_by: "publisher"
    });
    const client = {
      query: async (sql: string, params?: unknown[]) => {
        queries.push({ sql, params });
        if (sql.includes("from platform_resource_versions")) {
          return {
            rows: [
              row(3, "2026-07-20T03:00:00.000Z", body(2, "2026-07-20T03:00:00.000Z", "2026-07-20T03:00:00.000Z", "set-v2")),
              row(2, "2026-07-20T02:00:00.000Z", body(1, "2026-07-20T02:00:00.000Z", "2026-07-20T01:00:00.000Z", "set-edit")),
              row(1, "2026-07-20T01:00:00.000Z", body(1, "2026-07-20T01:00:00.000Z", "2026-07-20T01:00:00.000Z", "set-v1"))
            ],
            rowCount: 3
          };
        }
        return { rows: [], rowCount: 0 };
      },
      release: () => undefined
    };
    const persistence = new PostgresPlatformApplicationWorkbenchPersistence({ connect: async () => client } as never, async () => undefined);
    const resolved = await persistence.getWorkbenchAppAt(
      "foundry",
      "history-app",
      "2026-07-20T02:30:00.000Z",
      TEST_TENANT
    );

    assert.equal(resolved?.version, 1);
    assert.deepEqual(resolved?.references.savedObjectSets, ["set-v1"]);
    const query = queries.find((item) => item.sql.includes("from platform_resource_versions"));
    assert.ok(query);
    assert.match(query.sql, /order by revision desc/);
    assert.deepEqual(query.params, ["platform", "platform-default", "foundry", "application-workbench/history-app", 501]);
  });

  it("rejects a stalled Application Workbench version cursor", () => {
    const seen = new Set<number>();
    assert.deepEqual(nextApplicationWorkbenchVersionCursor({ revision: 42 }, seen), { revision: 42 });
    assert.throws(
      () => nextApplicationWorkbenchVersionCursor({ revision: 42 }, seen),
      /version pagination cursor did not advance/
    );
  });

  it("pages platform secrets with keyset cursors", async () => {
    const queries: Array<{ sql: string; params?: unknown[] }> = [];
    const client = {
      query: async (sql: string, params?: unknown[]) => {
        queries.push({ sql, params });
        if (sql.includes("from platform_secrets")) {
          return {
            rows: [{
              ref: "integration:token:next",
              scope: "platform",
              purpose: "integration_token",
              label: null,
              owner_user_id: null,
              owner_username: null,
              created_at: new Date("2026-06-20T00:00:00.000Z"),
              updated_at: new Date("2026-06-20T00:00:00.000Z"),
              updated_by: null
            }],
            rowCount: 1
          };
        }
        return { rows: [], rowCount: 0 };
      },
      release: () => undefined
    };
    const persistence = new PostgresPlatformSecretPersistence({
      connect: async () => client
    } as never, async () => undefined);

    const page = await persistence.listSecretsPage("foundry", {
      ...TEST_TENANT,
      purpose: "integration_token",
      cursor: {
        updatedAt: "2026-06-21T00:00:00.000Z",
        ref: "integration:token:before"
      },
      limit: 250
    });

    assert.equal(page.secrets[0]?.ref, "integration:token:next");
    assert.equal(page.nextCursor, undefined);
    const query = queries.find((item) => item.sql.includes("from platform_secrets"));
    assert.ok(query, "Platform secrets should read the dedicated table");
    assert.match(query.sql, /updated_at < \$5::timestamptz/);
    assert.match(query.sql, /ref > \$6/);
    assert.match(query.sql, /order by updated_at desc, ref asc/);
    assert.deepEqual(query.params, [
      "platform",
      "platform-default",
      "foundry",
      "integration_token",
      "2026-06-21T00:00:00.000Z",
      "integration:token:before",
      251
    ]);
  });

  it("counts platform secret key ids without loading ciphertext payloads", async () => {
    const queries: Array<{ sql: string; params?: unknown[] }> = [];
    const client = {
      query: async (sql: string, params?: unknown[]) => {
        queries.push({ sql, params });
        return {
          rows: [
            { key_id: "active-key-id", secret_count: "41" },
            { key_id: "retired-key-id", secret_count: "2" }
          ],
          rowCount: 2
        };
      },
      release: () => undefined
    };
    const persistence = new PostgresPlatformSecretPersistence({
      connect: async () => client
    } as never, async () => undefined);

    assert.deepEqual(
      await persistence.countSecretsByKeyId(
        "foundry",
        "__platform_secret_root_key_v1",
        { organizationId: "org-a", spaceId: "space-a" }
      ),
      [
        { keyId: "active-key-id", secretCount: 41 },
        { keyId: "retired-key-id", secretCount: 2 }
      ]
    );
    const query = queries.find((item) => item.sql.includes("count(*)::bigint"));
    assert.ok(query);
    assert.match(query.sql, /count\(\*\)::bigint/u);
    assert.match(query.sql, /payload ->> 'keyId'/u);
    assert.doesNotMatch(query.sql, /select payload(?:\s|,)/u);
    assert.deepEqual(query.params, [
      "org-a",
      "space-a",
      "foundry",
      "__platform_secret_root_key_v1"
    ]);
  });

  it("pages memory proposals with keyset cursors", async () => {
    const queries: Array<{ sql: string; params?: unknown[] }> = [];
    const client = {
      query: async (sql: string, params?: unknown[]) => {
        queries.push({ sql, params });
        if (sql.includes("from platform_memory_proposals")) {
          return {
            rows: [{
              proposal_id: "proposal-next",
              created_at: new Date("2026-06-20T00:00:00.000Z"),
              payload: {
                proposalId: "proposal-next",
                createdAt: "2026-06-20T00:00:00.000Z"
              }
            }],
            rowCount: 1
          };
        }
        return { rows: [], rowCount: 0 };
      },
      release: () => undefined
    };
    const persistence = new PostgresPlatformMemoryPersistence({
      connect: async () => client
    } as never, async () => undefined);

    const page = await persistence.listProposalsPage("foundry", {
      ...TEST_TENANT,
      cursor: {
        createdAt: "2026-06-21T00:00:00.000Z",
        proposalId: "proposal-before"
      },
      limit: 250
    });

    assert.equal(page.proposals[0]?.proposalId, "proposal-next");
    assert.equal(page.nextCursor, undefined);
    const query = queries.find((item) => item.sql.includes("from platform_memory_proposals"));
    assert.ok(query, "Memory proposals should read the dedicated table");
    assert.match(query.sql, /created_at < \$4::timestamptz/);
    assert.match(query.sql, /proposal_id < \$5/);
    assert.match(query.sql, /order by created_at desc, proposal_id desc/);
    assert.deepEqual(query.params, [
      "platform",
      "platform-default",
      "foundry",
      "2026-06-21T00:00:00.000Z",
      "proposal-before",
      251
    ]);
  });

  it("keeps agent job claim ordering continuation-aware when requested", () => {
    const source = readAgentRepositorySource();

    for (const token of [
      "options.preferRuntimeContinuations === true",
      "const orderTerms = [\"priority desc\"]",
      "payload->>'jobType' = 'agent_run'",
      "payload #>> '{progress,contextCompaction,status}' = 'compacted'",
      "payload #>> '{progress,plan,resumeHint,retryable}' = 'true'",
      "payload #>> '{progress,plan,resumeHint,nodeId}' like 'agent-plan:model:turn:%'",
      "payload #>> '{progress,plan,resumeHint,nodeId}' like 'agent-plan:tools:turn:%'",
      "jsonb_array_elements(coalesce(payload #> '{progress,contextCompaction,summary,modelToolCallCheckpoints}', '[]'::jsonb)) checkpoint",
      "checkpoint->>'turn' = substring(payload #>> '{progress,plan,resumeHint,nodeId}' from '^agent-plan:tools:turn:([0-9]+)$')",
      "jsonb_array_length(coalesce(checkpoint->'toolCalls', '[]'::jsonb)) > 0",
      "payload #>> '{progress,plan,resumeHint,nodeId}' like 'agent-plan:tool:%'",
      "jsonb_array_length(coalesce(checkpoint->'toolCalls', '[]'::jsonb)) = 1",
      "regexp_replace(lower(checkpoint #>> '{toolCalls,0,id}'), '[^a-z0-9_.:-]+', '-', 'g') = substring(payload #>> '{progress,plan,resumeHint,nodeId}' from '^agent-plan:tool:[^:]+:([^:]+)$')",
      "payload #> '{progress,contextCompaction,storeRef}' is not null",
      "payload #> '{progress,contextCompaction,summary}' is null",
      "orderTerms.push(\"queued_at asc\", \"job_id asc\")",
      "order by ${orderBy}",
      "for update skip locked"
    ]) {
      assert.ok(source.includes(token), `agent job claim SQL must preserve continuation-aware ordering token: ${token}`);
    }
  });

  it("keeps agent job claim ordering dynamic-subplan-aware when requested", () => {
    const source = readAgentRepositorySource();

    for (const token of [
      "options.preferRuntimeDynamicSubplans === true",
      "jsonb_array_elements_text(coalesce(payload #> '{progress,plan,scheduling,runnableNodeIds}', '[]'::jsonb)) runnable(node_id)",
      "jsonb_array_elements(coalesce(payload #> '{progress,plan,nodes}', '[]'::jsonb)) node",
      "node->>'status' = 'pending'",
      "node->>'status' = 'running'",
      "node #>> '{lease,leaseUntil}' ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}(\\\\.[0-9]{3})?Z$'",
      "node #>> '{lease,leaseUntil}' <= $4",
      "runnable.node_id like 'agent-plan:model:turn:%'",
      "runnable.node_id like 'agent-plan:tools:turn:%'",
      "checkpoint->>'turn' = substring(runnable.node_id from '^agent-plan:tools:turn:([0-9]+)$')",
      "node->>'nodeId' like 'agent-plan:model:turn:%'",
      "checkpoint->>'turn' = substring(node->>'nodeId' from '^agent-plan:tools:turn:([0-9]+)$')",
      "runnable.node_id like 'agent-plan:tool:%'",
      "substring(node->>'nodeId' from '^agent-plan:tool:[^:]+:([^:]+)$')",
      "regexp_replace(lower(checkpoint #>> '{toolCalls,0,id}'), '[^a-z0-9_.:-]+', '-', 'g') = substring(runnable.node_id from '^agent-plan:tool:[^:]+:([^:]+)$')",
      "orderTerms.push(\"queued_at asc\", \"job_id asc\")",
      "order by ${orderBy}",
      "for update skip locked"
    ]) {
      assert.ok(source.includes(token), `agent job claim SQL must preserve dynamic-subplan-aware ordering token: ${token}`);
    }
    assert.equal(
      source.includes("nullif(node #>> '{lease,leaseUntil}', '')::timestamptz"),
      false,
      "dynamic-subplan claim affinity must not cast untrusted node lease strings"
    );
  });

  it("keeps direct runtime dynamic node claims row-backed, job-serialized, and helper-backed", () => {
    const source = `${readAgentRepositorySource()}\n${readAgentRuntimeClaimsSource()}`;

    for (const token of [
      "async claimAgentJobRuntimeDynamicNodes",
      "PlatformAgentRuntimeDynamicNodeClaimOptions",
      "platformAgentRuntimeDynamicNodeQueueItemId(options.jobId, item.nodeId)",
      "const directClaimLockKey = advisoryLockKey(",
      "select pg_advisory_xact_lock($1, $2)",
      "from platform_agent_runtime_dynamic_nodes nodes",
      "nodes.queue_item_id = any($5::text[])",
      "jobs.lease_until > $6::timestamptz",
      "order by array_position($5::text[], nodes.queue_item_id)",
      "for update of nodes, jobs skip locked",
      "(row.queue_payload as PlatformAgentRuntimeDynamicNodeQueueItem).workItem",
      "const projectionPresence = await client.query",
      "nodes.status in ('queued', 'running')",
      "claimPlatformAgentRuntimeDynamicSubplanLease(current.progress",
      "for update",
      "lease_until > $5::timestamptz",
      "set updated_at = $5::timestamptz",
      "payload = $7::jsonb",
      "claimedWorkItems: claim.claimedWorkItems"
    ]) {
      assert.ok(source.includes(token), `agent runtime dynamic node claim must preserve token: ${token}`);
    }
  });

  it("keeps next runtime dynamic node claims worker-owned and row-backed before owner-payload fallback", () => {
    const source = `${readAgentRepositorySource()}\n${readAgentRuntimeClaimsSource()}`;

    for (const token of [
      "async claimNextAgentJobRuntimeDynamicNodes",
      "PlatformAgentNextRuntimeDynamicNodeClaimOptions",
      "from platform_agent_runtime_dynamic_nodes nodes",
      "with candidate_owner as",
      "for update of nodes, jobs skip locked",
      "select nodes.payload as queue_payload, jobs.payload as job_payload",
      "(row.queue_payload as PlatformAgentRuntimeDynamicNodeQueueItem).workItem",
      "rowParams.slice(0, -1)",
      "return null;",
      "workItems,",
      "addQualifiedProjectFilters(rowWhere, rowParams, options, \"nodes\")",
      "status = 'running'",
      "worker_id = $4",
      "lease_until > $5::timestamptz",
      "payload->>'jobType' = 'agent_run'",
      "jsonb_array_elements_text(coalesce(payload #> '{progress,plan,scheduling,runnableNodeIds}', '[]'::jsonb)) runnable(node_id)",
      "node->>'status' = 'pending'",
      "order by priority desc, queued_at asc, job_id asc",
      "for update skip locked",
      "claimPlatformAgentRuntimeDynamicSubplanLease(current.progress",
      "claimedWorkItems: claim.claimedWorkItems"
    ]) {
      assert.ok(source.includes(token), `next runtime dynamic node claim must preserve token: ${token}`);
    }
  });

  it("keeps runtime dynamic node queue reads row-backed with owner-payload fallback", () => {
    const source = readAgentRepositorySource();

    for (const token of [
      "async listAgentRuntimeDynamicNodeQueueItems",
      "PlatformAgentRuntimeDynamicNodeQueueItem",
      "from platform_agent_runtime_dynamic_nodes",
      "status in ('queued', 'running')",
      "order by priority desc, queued_at asc, owner_job_id asc, node_id asc",
      "const rowItems = result.rows.map((row) =>",
      "platformAgentRuntimeDynamicNodeQueueItemWithActiveRowLifecycle(",
      "const remainingLimit = cappedLimit - rowItems.length",
      "nodes.owner_job_id = platform_agent_jobs.job_id",
      "platformAgentJobsRuntimeDynamicNodeQueueItems",
      "sortPlatformAgentRuntimeDynamicNodeQueueItems",
      "from platform_agent_jobs",
      "status in ('queued', 'running')",
      "payload->>'jobType' = 'agent_run'",
      "payload #> '{progress,plan,nodes}' is not null",
      "this.addProjectFilters(where, params, filters)",
      "this.addProjectFilters(fallbackWhere, fallbackParams, filters)",
      "order by priority desc, queued_at asc, job_id asc"
    ]) {
      assert.ok(source.includes(token), `runtime dynamic node queue read must preserve token: ${token}`);
    }
  });

  it("keeps runtime dynamic node terminal evidence row-backed and separate from active queue reads", () => {
    const source = readAgentRepositorySource();

    for (const token of [
      "async listAgentRuntimeDynamicNodeTerminalEvidence",
      "PlatformAgentRuntimeDynamicNodeTerminalEvidenceItem",
      "status in ('completed', 'failed', 'canceled')",
      "select queue_item_id",
      "owner_job_id",
      "updated_at",
      "from platform_agent_runtime_dynamic_node_terminal_history",
      "order by terminal_at desc, queued_at desc, owner_job_id asc, node_id asc",
      "storage: \"platform_agent_runtime_dynamic_nodes\"",
      "terminalAuthority: \"owning_agent_run_job\""
    ]) {
      assert.ok(source.includes(token), `runtime dynamic node terminal evidence read must preserve token: ${token}`);
    }
  });

  it("keeps runtime dynamic node queue aggregate diagnostics row-backed", () => {
    const source = readAgentRepositorySource();

    for (const token of [
      "async summarizeAgentRuntimeDynamicNodeQueue",
      "PlatformAgentRuntimeDynamicNodeQueueSummary",
      "sum(case when status in ('queued', 'running') then 1 else 0 end)::integer as item_count",
      "status = 'queued'",
      "status = 'running'",
      "status in ('completed', 'failed', 'canceled')",
      "status = 'completed'",
      "status = 'failed'",
      "status = 'canceled'",
      "lease_until <= now()",
      "status in ('queued', 'running') and payload->>'executable' = 'true'",
      "status = 'running'",
      "status in ('queued', 'running') and standalone_execution->>'eligible' = 'true'",
      "status in ('queued', 'running') and kind = 'model_turn'",
      "status in ('queued', 'running') and kind = 'tool_batch'",
      "status in ('queued', 'running') and kind = 'tool_call'",
      "status in ('queued', 'running') and reason = 'requires_model_tool_call_payload'",
      "min(queued_at) filter (where status in ('queued', 'running')) as oldest_queued_at",
      "max(queued_at) filter (where status in ('queued', 'running')) as newest_queued_at",
      "min(lease_until) filter (where status = 'running') as oldest_lease_until",
      "max(lease_until) filter (where status = 'running') as newest_lease_until",
      "max(priority) filter (where status in ('queued', 'running')) as highest_priority",
      "min(priority) filter (where status in ('queued', 'running')) as lowest_priority",
      "from platform_agent_runtime_dynamic_nodes",
      "this.addProjectFilters(where, params, filters)"
    ]) {
      assert.ok(source.includes(token), `runtime dynamic node queue aggregate must preserve token: ${token}`);
    }
  });

  it("maps terminal dynamic-node row evidence into backlog summaries without inflating active work", async () => {
    const queries: Array<{ sql: string; params?: unknown[] }> = [];
    const client = {
      query: async (sql: string, params?: unknown[]) => {
        queries.push({ sql, params });
        if (sql.includes("from platform_agent_runtime_dynamic_nodes")) {
          return {
            rows: [{
              item_count: 0,
              queued_items: 0,
              running_items: 0,
              terminal_items: 0,
              completed_items: 0,
              failed_items: 0,
              canceled_items: 0,
              expired_running_items: 0,
              executable_items: 0,
              claimed_items: 0,
              standalone_eligible_items: 0,
              model_turn_items: 0,
              tool_batch_items: 0,
              tool_call_items: 0,
              payload_missing_items: 0,
              oldest_queued_at: null,
              newest_queued_at: null,
              oldest_lease_until: null,
              newest_lease_until: null,
              highest_priority: null,
              lowest_priority: null
            }],
            rowCount: 1
          };
        }
        return { rows: [], rowCount: 0 };
      },
      release: () => undefined
    };
    const persistence = new PostgresPlatformAgentPersistence({
      connect: async () => client
    } as never, async () => undefined);

    const summary = await persistence.summarizeAgentRuntimeDynamicNodeQueue("foundry", {
      ...TEST_TENANT,
      projectId: "project-one",
      resourceId: "resource-one",
      resourceType: "runtime-agent"
    });

    assert.deepEqual(summary, {
      itemCount: 0,
      queuedItems: 0,
      runningItems: 0,
      terminalItems: 0,
      completedItems: 0,
      failedItems: 0,
      canceledItems: 0,
      expiredRunningItems: 0,
      executableItems: 0,
      claimedItems: 0,
      standaloneEligibleItems: 0,
      modelTurnItems: 0,
      toolBatchItems: 0,
      toolCallItems: 0,
      payloadMissingItems: 0
    });
    assert.equal(queries.some((query) =>
      query.sql.includes("sum(case when status in ('completed', 'failed', 'canceled') then 1 else 0 end)::integer as terminal_items")
    ), true);
  });

  it("maps terminal dynamic-node row evidence into diagnostic items", async () => {
    const queries: Array<{ sql: string; params?: unknown[] }> = [];
    const client = {
      query: async (sql: string, params?: unknown[]) => {
        queries.push({ sql, params });
        if (sql.includes("from platform_agent_runtime_dynamic_node_terminal_history")) {
          return {
            rows: [{
              queue_item_id: "agent-run-dynamic-node:job-terminal:agent-plan:tools:turn:1",
              owner_job_id: "job-terminal",
              agent_id: "agent-one",
              project_id: "project-one",
              resource_id: "resource-one",
              resource_type: "runtime-agent",
              node_id: "agent-plan:tools:turn:1",
              kind: "tool_batch",
              status: "completed",
              reason: "no_runnable_dynamic_nodes",
              priority: 50,
              queued_at: "2026-06-16T00:00:00.000Z",
              updated_at: "2026-06-16T00:01:00.000Z"
            }],
            rowCount: 1
          };
        }
        return { rows: [], rowCount: 0 };
      },
      release: () => undefined
    };
    const persistence = new PostgresPlatformAgentPersistence({
      connect: async () => client
    } as never, async () => undefined);

    const evidence = await persistence.listAgentRuntimeDynamicNodeTerminalEvidence("foundry", 5, {
      ...TEST_TENANT,
      projectId: "project-one",
      resourceId: "resource-one",
      resourceType: "runtime-agent"
    });

    assert.deepEqual(evidence, [{
      queueItemId: "agent-run-dynamic-node:job-terminal:agent-plan:tools:turn:1",
      ownerJobId: "job-terminal",
      agentId: "agent-one",
      projectId: "project-one",
      resourceId: "resource-one",
      resourceType: "runtime-agent",
      nodeId: "agent-plan:tools:turn:1",
      kind: "tool_batch",
      status: "completed",
      reason: "no_runnable_dynamic_nodes",
      priority: 50,
      queuedAt: "2026-06-16T00:00:00.000Z",
      updatedAt: "2026-06-16T00:01:00.000Z",
      storage: "platform_agent_runtime_dynamic_nodes",
      terminalAuthority: "owning_agent_run_job"
    }]);
    assert.equal(queries.some((query) =>
      query.sql.includes("from platform_agent_runtime_dynamic_node_terminal_history") &&
      query.sql.includes("status in ('completed', 'failed', 'canceled')")
    ), true);
  });

});

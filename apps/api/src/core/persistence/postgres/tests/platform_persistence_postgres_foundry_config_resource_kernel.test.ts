import assert from "node:assert/strict";
import test from "node:test";
import type { FoundryConfigDraftRecord } from "../../../../platform/foundry-config/foundry_config_types.js";
import {
  FOUNDRY_CONFIG_DRAFT_RESOURCE_KIND,
  FOUNDRY_CONFIG_LATEST_PUBLISHED_RELATION_KIND,
  FOUNDRY_CONFIG_PUBLISHED_DRAFT_RESOURCE_KIND,
  FOUNDRY_CONFIG_PUBLISHED_FROM_RELATION_KIND,
  FOUNDRY_CONFIG_WORKSPACE_RESOURCE_ID,
  FOUNDRY_CONFIG_WORKSPACE_RESOURCE_KIND,
  foundryConfigDraftResourceId,
  foundryConfigPublishedDraftResourceId,
  setPostgresFoundryConfigWorkspace,
  upsertPostgresFoundryConfigDraft,
  upsertPostgresFoundryConfigPublishedDraft,
  type PostgresFoundryConfigTransactionAppender
} from "../domains/platform_persistence_postgres_foundry_config.js";

const changedAt = "2026-07-17T05:00:00.000Z";
const tenant = {
  organizationId: "org-a",
  spaceId: "space-a",
  namespace: "foundry-platform"
};

test("Foundry Config draft writes one governed resource, immutable version, and audit transaction", async () => {
  const draft = foundryConfigDraft("draft-a", "draft");
  const queries: Query[] = [];
  const transactions: CapturedTransaction[] = [];
  const client = resourceKernelClient(queries, {
    body: draft,
    kindId: FOUNDRY_CONFIG_DRAFT_RESOURCE_KIND,
    resourceId: foundryConfigDraftResourceId(draft.draftId),
    status: "draft"
  });

  await upsertPostgresFoundryConfigDraft(client as never, {
    kind: "foundry-config.draft.upsert",
    ...tenant,
    draft
  }, transactionAppender(transactions));

  const sql = queries.map((query) => query.sql).join("\n");
  assert.match(sql, /insert into platform_resource_kinds/);
  assert.match(sql, /insert into platform_resources/);
  assert.match(sql, /insert into platform_resource_versions/);
  assert.doesNotMatch(sql, /platform_foundry_config_drafts/);
  assert.deepEqual(transactions.map((transaction) => transaction.transactionType), ["APPEND"]);
  assert.equal(transactions[0]?.subjectId, draft.draftId);
});

test("published Foundry Config resource points back to its governed draft", async () => {
  const draft = foundryConfigDraft("draft-a", "published");
  const recordId = `${draft.draftId}-v1`;
  const queries: Query[] = [];
  const transactions: CapturedTransaction[] = [];
  const client = resourceKernelClient(queries, {
    body: draft,
    kindId: FOUNDRY_CONFIG_PUBLISHED_DRAFT_RESOURCE_KIND,
    resourceId: foundryConfigPublishedDraftResourceId(recordId),
    status: "active",
    existingResourceIds: [foundryConfigDraftResourceId(draft.draftId)]
  });

  await upsertPostgresFoundryConfigPublishedDraft(client as never, {
    kind: "foundry-config.published-draft.upsert",
    ...tenant,
    recordId,
    draft,
    updatedAt: changedAt
  }, transactionAppender(transactions));

  const relation = queries.find((query) => query.sql.includes("insert into platform_resource_relations"));
  assert.ok(relation);
  assert.equal(relation.params?.[3], `foundry-config/published-from/${recordId}`);
  assert.equal(relation.params?.[4], FOUNDRY_CONFIG_PUBLISHED_FROM_RELATION_KIND);
  assert.equal(relation.params?.[5], foundryConfigPublishedDraftResourceId(recordId));
  assert.equal(relation.params?.[6], foundryConfigDraftResourceId(draft.draftId));
  assert.deepEqual(transactions.map((transaction) => transaction.transactionType), ["SNAPSHOT"]);
  assert.doesNotMatch(queries.map((query) => query.sql).join("\n"), /platform_foundry_config_published_drafts/);
});

test("Foundry Config workspace points to the exact latest published record", async () => {
  const draftId = "draft-a";
  const recordId = `${draftId}-v1`;
  const latestPublished = {
    latestPublishedDraftId: draftId,
    latestPublishedVersion: "v1",
    latestPublishedRecordId: recordId,
    latestPublishedAt: changedAt
  };
  const queries: Query[] = [];
  const transactions: CapturedTransaction[] = [];
  const client = resourceKernelClient(queries, {
    body: latestPublished,
    kindId: FOUNDRY_CONFIG_WORKSPACE_RESOURCE_KIND,
    resourceId: FOUNDRY_CONFIG_WORKSPACE_RESOURCE_ID,
    status: "active",
    existingResourceIds: [foundryConfigPublishedDraftResourceId(recordId)]
  });

  await setPostgresFoundryConfigWorkspace(client as never, {
    kind: "foundry-config.workspace.set",
    ...tenant,
    latestPublished,
    updatedAt: changedAt
  }, transactionAppender(transactions));

  const relation = queries.find((query) => query.sql.includes("insert into platform_resource_relations"));
  assert.ok(relation);
  assert.equal(relation.params?.[3], "foundry-config/workspace/latest-published");
  assert.equal(relation.params?.[4], FOUNDRY_CONFIG_LATEST_PUBLISHED_RELATION_KIND);
  assert.equal(relation.params?.[5], FOUNDRY_CONFIG_WORKSPACE_RESOURCE_ID);
  assert.equal(relation.params?.[6], foundryConfigPublishedDraftResourceId(recordId));
  assert.deepEqual(transactions.map((transaction) => transaction.transactionType), ["UPDATE"]);
  assert.doesNotMatch(queries.map((query) => query.sql).join("\n"), /platform_foundry_config_workspace/);
});

interface Query {
  sql: string;
  params?: unknown[];
}

interface CapturedTransaction {
  transactionType: string;
  subjectId?: string;
}

function transactionAppender(
  transactions: CapturedTransaction[]
): PostgresFoundryConfigTransactionAppender {
  return async (_client, transaction) => {
    transactions.push(transaction);
    return transaction;
  };
}

function resourceKernelClient(
  queries: Query[],
  input: {
    body: Record<string, unknown> | FoundryConfigDraftRecord;
    kindId: string;
    resourceId: string;
    status: "active" | "draft";
    existingResourceIds?: readonly string[];
  }
) {
  return {
    query: async (sql: string, params?: unknown[]) => {
      queries.push({ sql, params });
      if (sql.includes("select 1") && sql.includes("from platform_resources")) {
        return {
          rows: input.existingResourceIds?.includes(String(params?.[3])) ? [{ exists: 1 }] : [],
          rowCount: input.existingResourceIds?.includes(String(params?.[3])) ? 1 : 0
        };
      }
      if (sql.includes("with saved as")) {
        return {
          rows: [{
            organization_id: tenant.organizationId,
            space_id: tenant.spaceId,
            namespace: tenant.namespace,
            resource_id: input.resourceId,
            kind_id: input.kindId,
            project_id: null,
            name: "Foundry Config test resource",
            status: input.status,
            schema_version: 1,
            revision: 1,
            body: input.body,
            metadata: {},
            created_at: changedAt,
            created_by: "tester",
            updated_at: changedAt,
            updated_by: "tester",
            archived_at: null
          }],
          rowCount: 1
        };
      }
      if (sql.includes("insert into platform_resource_relations")) {
        return {
          rows: [{
            organization_id: tenant.organizationId,
            space_id: tenant.spaceId,
            namespace: tenant.namespace,
            relation_id: params?.[3],
            relation_kind: params?.[4],
            source_resource_id: params?.[5],
            target_resource_id: params?.[6],
            metadata: params?.[7],
            created_at: changedAt,
            created_by: "tester"
          }],
          rowCount: 1
        };
      }
      return { rows: [], rowCount: 0 };
    }
  };
}

function foundryConfigDraft(
  draftId: string,
  status: FoundryConfigDraftRecord["status"]
): FoundryConfigDraftRecord {
  return {
    draftId,
    kind: "ontology",
    title: `Foundry Config ${draftId}`,
    status,
    projectId: "project-a",
    resourceId: "ontology-a",
    resourceType: "ontology",
    payload: { objectTypes: [] },
    notes: [],
    createdAt: changedAt,
    createdBy: "tester",
    updatedAt: changedAt,
    ...(status === "published" ? {
      publishedAt: changedAt,
      publishedBy: "tester",
      publishedVersion: "v1"
    } : {})
  };
}

import assert from "node:assert/strict";
import test from "node:test";
import { PostgresFoundryConfigPersistence } from "../domains/platform_persistence_postgres_foundry_config.js";
import { encodeFoundryConfigPublishedDraftCursor } from "../../../../platform/foundry-config/foundry_config_persistence.js";

const TEST_TENANT = { organizationId: "platform", spaceId: "platform-default" } as const;

test("PostgresFoundryConfigPersistence lists published ontology resources from the resource kernel", async () => {
  const queries: Array<{ sql: string; params?: unknown[] }> = [];
  const client = {
    query: async (sql: string, params?: unknown[]) => {
      queries.push({ sql, params });
      return {
        rows: [{
          body: {
            draftId: "ontology-draft",
            kind: "ontology",
            status: "published",
            title: "Ontology draft",
            payload: {},
            notes: [],
            createdAt: "2026-06-20T00:00:00.000Z",
            createdBy: "admin",
            updatedAt: "2026-06-20T00:00:00.000Z"
          }
        }],
        rowCount: 1
      };
    },
    release: () => undefined
  };
  const persistence = new PostgresFoundryConfigPersistence({
    connect: async () => client
  } as never, async () => undefined);

  const drafts = await persistence.listPublishedOntologyDrafts("foundry", TEST_TENANT);

  assert.equal(drafts[0]?.draftId, "ontology-draft");
  const query = queries.find((item) => item.sql.includes("from platform_resources"));
  assert.ok(query, "published ontology drafts should read the resource kernel");
  assert.doesNotMatch(query.sql, /platform_records/);
  assert.match(query.sql, /kind_id = \$4/);
  assert.match(query.sql, /body ->> 'kind' in \('ontology_object_type', 'ontology'\)/);
  assert.match(query.sql, /metadata ->> 'publishedAt'/);
  assert.deepEqual(query.params, ["platform", "platform-default", "foundry", "platform.foundry-config.published-draft"]);
});

test("PostgresFoundryConfigPersistence pages published action type resources", async () => {
  const queries: Array<{ sql: string; params?: unknown[] }> = [];
  const client = {
    query: async (sql: string, params?: unknown[]) => {
      queries.push({ sql, params });
      return {
        rows: [{
          record_id: "action-draft-v1",
          body: {
            draftId: "action-draft",
            kind: "action_type",
            status: "published",
            title: "Action draft",
            payload: {},
            notes: [],
            createdAt: "2026-06-20T00:00:00.000Z",
            createdBy: "admin",
            updatedAt: "2026-06-20T00:00:00.000Z",
            publishedAt: "2026-06-21T00:00:00.000Z",
            publishedVersion: "v1",
            projectId: "project-one",
            resourceId: "resource-one",
            resourceType: "ontology-action"
          }
        }],
        rowCount: 1
      };
    },
    release: () => undefined
  };
  const persistence = new PostgresFoundryConfigPersistence({
    connect: async () => client
  } as never, async () => undefined);

  const cursor = encodeFoundryConfigPublishedDraftCursor({
    draftId: "action-before",
    updatedAt: "2026-06-19T00:00:00.000Z",
    publishedAt: "2026-06-19T00:00:00.000Z",
    publishedVersion: "v1",
    recordId: "action-before-v1"
  });
  const drafts = await persistence.listPublishedDrafts("foundry", {
    ...TEST_TENANT,
    kind: "action_type",
    projectId: "project-one",
    resourceId: "resource-one",
    resourceType: "ontology-action",
    publishedAtTo: "2026-06-21T12:00:00.000Z",
    cursor,
    limit: 500
  });

  assert.equal(drafts[0]?.draftId, "action-draft");
  assert.equal((drafts[0] as typeof drafts[number] & { recordId?: string })?.recordId, "action-draft-v1");
  const query = queries.find((item) => item.sql.includes("from platform_resources"));
  assert.ok(query, "published action type drafts should read the resource kernel");
  assert.doesNotMatch(query.sql, /platform_records/);
  assert.match(query.sql, /kind_id = \$4/);
  assert.match(query.sql, /body @> \$5::jsonb/);
  assert.match(query.sql, /metadata ->> 'publishedAt'/);
  assert.match(query.sql, /metadata ->> 'publishedAt'\)::timestamptz <= \$6::timestamptz/);
  assert.match(query.sql, /metadata ->> 'recordId' > \$10/);
  assert.deepEqual(query.params, [
    "platform",
    "platform-default",
    "foundry",
    "platform.foundry-config.published-draft",
    JSON.stringify({
      kind: "action_type",
      projectId: "project-one",
      resourceId: "resource-one",
      resourceType: "ontology-action"
    }),
    "2026-06-21T12:00:00.000Z",
    "2026-06-19T00:00:00.000Z",
    "action-before",
    "v1",
    "action-before-v1",
    500
  ]);
});

test("PostgresFoundryConfigPersistence pushes published payload-key filters into SQL", async () => {
  const queries: Array<{ sql: string; params?: unknown[] }> = [];
  const client = {
    query: async (sql: string, params?: unknown[]) => {
      queries.push({ sql, params });
      return {
        rows: [{
          record_id: "marketplace-product-v1",
          body: {
            draftId: "marketplace-product",
            kind: "workspace",
            status: "published",
            payload: { marketplaceProduct: { productId: "product-one" } },
            createdAt: "2026-06-20T00:00:00.000Z",
            createdBy: "publisher",
            updatedAt: "2026-06-20T00:00:00.000Z",
            publishedAt: "2026-06-20T00:00:00.000Z",
            publishedVersion: "v1"
          }
        }],
        rowCount: 1
      };
    },
    release: () => undefined
  };
  const persistence = new PostgresFoundryConfigPersistence({
    connect: async () => client
  } as never, async () => undefined);

  const drafts = await persistence.listPublishedDrafts("foundry", {
    ...TEST_TENANT,
    kind: "workspace",
    payloadKeys: ["marketplaceProduct", "marketplaceStore"],
    limit: 500
  });

  assert.equal(drafts[0]?.draftId, "marketplace-product");
  const query = queries.find((item) => item.sql.includes("from platform_resources"));
  assert.ok(query, "published payload-key reads should use the resource kernel");
  assert.match(query.sql, /body @> \$5::jsonb/);
  assert.match(query.sql, /body @> \$6::jsonb or body @> \$7::jsonb/);
  assert.match(query.sql, /limit \$8/);
  assert.deepEqual(query.params, [
    "platform",
    "platform-default",
    "foundry",
    "platform.foundry-config.published-draft",
    JSON.stringify({ kind: "workspace" }),
    JSON.stringify({ payload: { marketplaceProduct: {} } }),
    JSON.stringify({ payload: { marketplaceStore: {} } }),
    500
  ]);
});

test("PostgresFoundryConfigPersistence pages overlay approvals with keyset cursors", async () => {
  const queries: Array<{ sql: string; params?: unknown[] }> = [];
  const client = {
    query: async (sql: string, params?: unknown[]) => {
      queries.push({ sql, params });
      return {
        rows: [{
          approval_id: "approval-next",
          updated_at: "2026-06-20T00:00:00.000Z",
          payload: {
            approvalId: "approval-next",
            kind: "foundry_config_ontology_overlay_approval",
            status: "approved",
            createdAt: "2026-06-20T00:00:00.000Z",
            updatedAt: "2026-06-20T00:00:00.000Z",
            approvedAt: "2026-06-20T00:00:00.000Z",
            approvedBy: "admin",
            notes: [],
            artifact: {
              artifactId: "artifact-one",
              digestAlgorithm: "sha256",
              digest: "digest-one",
              digestVerified: true,
              signaturePolicy: "required",
              signatureConfigured: true,
              signatureProvided: true,
              signatureVerified: true
            },
            preview: {
              generatedAt: "2026-06-20T00:00:00.000Z",
              overlays: 0,
              promoted: {
                objectTypeIds: [],
                linkIds: [],
                dataSourceIds: [],
                queryPatternIds: [],
                sharedPropertyIds: [],
                groupIds: [],
                interfaceIds: [],
                valueTypeIds: [],
                ontologyCodeRepositoryIds: []
              },
              diff: {
                added: 0,
                updated: 0,
                deleted: 0,
                unchanged: 0,
                total: 0
              },
              warnings: []
            }
          }
        }],
        rowCount: 1
      };
    },
    release: () => undefined
  };
  const persistence = new PostgresFoundryConfigPersistence({
    connect: async () => client
  } as never, async () => undefined);

  const page = await persistence.listOverlayApprovalsPage("foundry", {
    ...TEST_TENANT,
    cursor: {
      updatedAt: "2026-06-21T00:00:00.000Z",
      approvalId: "approval-before"
    },
    limit: 250
  });

  assert.equal(page.approvals[0]?.approvalId, "approval-next");
  assert.equal(page.nextCursor, undefined);
  const query = queries.find((item) => item.sql.includes("from platform_foundry_config_overlay_approvals"));
  assert.ok(query, "overlay approvals should read the dedicated Foundry Config table");
  assert.doesNotMatch(query.sql, /platform_records/);
  assert.match(query.sql, /updated_at < \$4::timestamptz/);
  assert.match(query.sql, /approval_id < \$5/);
  assert.match(query.sql, /order by updated_at desc, approval_id desc/);
  assert.deepEqual(query.params, [
    "platform",
    "platform-default",
    "foundry",
    "2026-06-21T00:00:00.000Z",
    "approval-before",
    251
  ]);
});

test("PostgresFoundryConfigPersistence reads immutable working state history from the append-only audit table", async () => {
  const queries: Array<{ sql: string; params?: unknown[] }> = [];
  const client = {
    query: async (sql: string, params?: unknown[]) => {
      queries.push({ sql, params });
      return {
        rows: [
          {
            event_id: "12",
            event_type: "ontology_working_state.resource_approved",
            draft_id: "working-one",
            payload: { actor: "reviewer-one", decision: "approved" },
            created_at: "2026-07-17T02:00:00.000Z"
          },
          {
            event_id: "11",
            event_type: "draft.review_requested",
            draft_id: "working-one",
            payload: { actor: "author-one" },
            created_at: "2026-07-17T01:00:00.000Z"
          }
        ],
        rowCount: 2
      };
    },
    release: () => undefined
  };
  const persistence = new PostgresFoundryConfigPersistence({
    connect: async () => client
  } as never, async () => undefined);

  const events = await persistence.listAuditEvents("foundry", {
    draftId: "working-one",
    organizationId: "org-one",
    spaceId: "space-one",
    limit: 100
  });

  assert.deepEqual(events.map((event) => event.eventId), ["11", "12"]);
  assert.equal(events[1]?.payload.actor, "reviewer-one");
  const query = queries.find((item) => item.sql.includes("from platform_foundry_config_audit_events"));
  assert.ok(query, "working state history must read the append-only Foundry Config audit table");
  assert.match(query.sql, /draft_id = \$4/);
  assert.match(query.sql, /order by created_at desc, event_id desc/);
  assert.deepEqual(query.params, ["org-one", "space-one", "foundry", "working-one", 100]);
});

test("PostgresFoundryConfigPersistence restores published Marketplace sources in one bounded read", async () => {
  const queries: Array<{ sql: string; params?: unknown[] }> = [];
  const client = {
    query: async (sql: string, params?: unknown[]) => {
      queries.push({ sql, params });
      return {
        rows: [{
          resource_id: "foundry-config/published/record-one",
          record_id: "record-one",
          body: {
            draftId: "marketplace-product",
            kind: "workspace",
            status: "published",
            title: "Marketplace product",
            payload: { marketplaceProduct: { productId: "product-one" } },
            notes: [],
            createdAt: "2026-08-07T00:00:00.000Z",
            updatedAt: "2026-08-07T00:00:00.000Z",
            createdBy: "publisher"
          }
        }],
        rowCount: 1
      };
    },
    release: () => undefined
  };
  const persistence = new PostgresFoundryConfigPersistence({
    connect: async () => client
  } as never, async () => undefined);

  const drafts = await persistence.getPublishedDraftsByRecordIds!(
    "foundry",
    ["record-one", "record-two"],
    { organizationId: "org-one", spaceId: "space-one" }
  );

  assert.equal(drafts[0]?.recordId, "record-one");
  assert.equal(drafts[0]?.payload.marketplaceProduct && typeof drafts[0].payload.marketplaceProduct, "object");
  const query = queries.find((item) => item.sql.includes("resource_id = any"));
  assert.ok(query, "published source restore should use a single resource-kernel bulk query");
  assert.match(query.sql, /kind_id = \$4/);
  assert.match(query.sql, /resource_id = any\(\$5::text\[\]\)/);
  assert.deepEqual(query.params, [
    "org-one",
    "space-one",
    "foundry",
    "platform.foundry-config.published-draft",
    ["foundry-config/published/record-one", "foundry-config/published/record-two"]
  ]);
});

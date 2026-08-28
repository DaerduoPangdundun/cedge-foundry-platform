import assert from "node:assert/strict";
import test from "node:test";
import { normalizeWorkshopDraftPayload, type WorkshopDraftRecord, type WorkshopPublishedAppRecord } from "#shared/workshop";
import {
  WORKSHOP_DRAFT_RESOURCE_KIND,
  WORKSHOP_PUBLISHED_APP_RESOURCE_KIND,
  WORKSHOP_PUBLISHED_FROM_RELATION_KIND,
  deletePostgresWorkshopDraft,
  upsertPostgresWorkshopDraft,
  upsertPostgresWorkshopPublishedApp,
  workshopDraftResourceId,
  workshopPublishedAppResourceId,
  workshopPublishedFromRelationId
} from "../domains/platform_persistence_postgres_experience.js";

const changedAt = "2026-07-17T04:00:00.000Z";

test("Workshop identity preserves project and project-resource boundaries", () => {
  const base = { projectId: "project-a", resourceId: "resource-a", draftId: "draft-a" };
  assert.notEqual(
    workshopDraftResourceId(base),
    workshopDraftResourceId({ ...base, projectId: "project-b" })
  );
  assert.notEqual(
    workshopDraftResourceId(base),
    workshopDraftResourceId({ ...base, resourceId: "resource-b" })
  );
  assert.notEqual(workshopDraftResourceId(base), workshopPublishedAppResourceId(base));
});

test("Workshop draft writes one project-scoped resource and immutable version", async () => {
  const draft = workshopDraft("draft-a");
  const queries: Array<{ sql: string; params?: unknown[] }> = [];
  const client = resourceKernelClient(queries, draft, WORKSHOP_DRAFT_RESOURCE_KIND, workshopDraftResourceId(draft));

  await upsertPostgresWorkshopDraft(client as never, {
    kind: "workshop-draft.upsert",
    organizationId: "org-a",
    spaceId: "space-a",
    namespace: "foundry-platform",
    draft
  });

  const sql = queries.map((query) => query.sql).join("\n");
  assert.match(sql, /insert into platform_resource_kinds/);
  assert.match(sql, /insert into platform_resources/);
  assert.match(sql, /insert into platform_resource_versions/);
  assert.doesNotMatch(sql, /platform_workshop_drafts/);
});

test("Workshop draft deletion targets only the exact project-scoped resource", async () => {
  const queries: Array<{ sql: string; params?: unknown[] }> = [];
  const client = {
    query: async (sql: string, params?: unknown[]) => {
      queries.push({ sql, params });
      return { rows: [], rowCount: 1 };
    }
  };

  await deletePostgresWorkshopDraft(client as never, {
    kind: "workshop-draft.delete",
    organizationId: "org-a",
    spaceId: "space-a",
    namespace: "foundry-platform",
    draftId: "draft-a",
    projectId: "project-a",
    resourceId: "resource-a"
  });

  const deletion = queries.find((query) => query.sql.includes("delete from platform_resources"));
  assert.ok(deletion);
  assert.match(deletion.sql, /organization_id = \$1/);
  assert.match(deletion.sql, /space_id = \$2/);
  assert.match(deletion.sql, /kind_id = \$5/);
  assert.match(deletion.sql, /project_id = \$6/);
  assert.equal(deletion.params?.[0], "org-a");
  assert.equal(deletion.params?.[1], "space-a");
  assert.equal(deletion.params?.[2], "foundry-platform");
  assert.equal(deletion.params?.[3], workshopDraftResourceId({
    projectId: "project-a",
    resourceId: "resource-a",
    draftId: "draft-a"
  }));
  assert.equal(deletion.params?.[4], WORKSHOP_DRAFT_RESOURCE_KIND);
  assert.equal(deletion.params?.[5], "project-a");
});

test("published Workshop app writes a versioned resource linked to its draft", async () => {
  const app = workshopPublishedApp("draft-a");
  const queries: Array<{ sql: string; params?: unknown[] }> = [];
  const client = resourceKernelClient(queries, app, WORKSHOP_PUBLISHED_APP_RESOURCE_KIND, workshopPublishedAppResourceId(app));

  await upsertPostgresWorkshopPublishedApp(client as never, {
    kind: "workshop-published-app.upsert",
    organizationId: "org-a",
    spaceId: "space-a",
    namespace: "foundry-platform",
    app
  });

  const relation = queries.find((query) => query.sql.includes("insert into platform_resource_relations"));
  assert.ok(relation);
  assert.equal(relation.params?.[3], workshopPublishedFromRelationId(app));
  assert.equal(relation.params?.[4], WORKSHOP_PUBLISHED_FROM_RELATION_KIND);
  assert.equal(relation.params?.[5], workshopPublishedAppResourceId(app));
  assert.equal(relation.params?.[6], workshopDraftResourceId(app));
  assert.doesNotMatch(queries.map((query) => query.sql).join("\n"), /platform_workshop_published_apps/);
});

function resourceKernelClient(
  queries: Array<{ sql: string; params?: unknown[] }>,
  body: WorkshopDraftRecord | WorkshopPublishedAppRecord,
  kindId: string,
  resourceId: string
) {
  return {
    query: async (sql: string, params?: unknown[]) => {
      queries.push({ sql, params });
      if (sql.includes("with saved as")) {
        return {
          rows: [{
            organization_id: "org-a",
            space_id: "space-a",
            namespace: "foundry-platform",
            resource_id: resourceId,
            kind_id: kindId,
            project_id: body.projectId,
            name: body.title,
            status: kindId === WORKSHOP_DRAFT_RESOURCE_KIND ? "draft" : "active",
            schema_version: 1,
            revision: 1,
            body,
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
            organization_id: "org-a",
            space_id: "space-a",
            namespace: "foundry-platform",
            relation_id: workshopPublishedFromRelationId(body),
            relation_kind: WORKSHOP_PUBLISHED_FROM_RELATION_KIND,
            source_resource_id: workshopPublishedAppResourceId(body),
            target_resource_id: workshopDraftResourceId(body),
            metadata: {},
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

function workshopDraft(draftId: string): WorkshopDraftRecord {
  return {
    draftId,
    appId: `app-${draftId}`,
    projectId: "project-a",
    resourceId: "resource-a",
    resourceType: "runtime-workshop",
    title: `Draft ${draftId}`,
    purpose: "Resource-kernel test",
    payload: normalizeWorkshopDraftPayload({
      schemaVersion: 1,
      id: `app-${draftId}`,
      name: `Draft ${draftId}`,
      description: "Resource-kernel test",
      variables: [],
      widgets: [],
      layout: {
        pages: [{ id: "main", title: "Main", externalId: "main", root: { id: "main:root", kind: "container", direction: "columns", children: [] } }],
        overlays: []
      },
      events: [],
      settings: {
        defaultPageId: "main",
        routing: { enabled: true, preservePage: true },
        stateSaving: { enabled: false, preservePage: true },
        theme: "system"
      }
    }),
    createdAt: changedAt,
    updatedAt: changedAt,
    savedBy: "tester",
    version: 1
  };
}

function workshopPublishedApp(draftId: string): WorkshopPublishedAppRecord {
  const draft = workshopDraft(draftId);
  return {
    ...draft,
    publishedAt: changedAt,
    publishedBy: "tester",
    draftVersion: draft.version,
    version: 1,
    notes: "Published for test"
  };
}

import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import type pg from "pg";
import * as Y from "yjs";
import type { NotepadCollaborationRoomId } from "#shared/notepad";
import {
  platformDatabaseUrl,
  PostgresPlatformPersistenceService
} from "../../../core/persistence/postgres/platform_persistence_postgres.js";
import { queryPostgresTenant } from "../../../core/persistence/postgres/platform_persistence_postgres_tenant.js";
import { PlatformNotepadPostgresCollaborationStore } from "./platform_notepad_collaboration_store.js";

const RUN_POSTGRES_INTEGRATION = process.env.FOUNDRY_NOTEPAD_POSTGRES_TEST === "1";
const FIXTURE_NAMESPACE = "notepad-postgres-integration";
const ROOM_A: NotepadCollaborationRoomId = {
  organizationId: "notepad-postgres-org-a",
  spaceId: "notepad-postgres-space-a",
  projectId: "notepad-postgres-project",
  documentId: "notepad-postgres-document"
};
const ROOM_B: NotepadCollaborationRoomId = {
  ...ROOM_A,
  organizationId: "notepad-postgres-org-b",
  spaceId: "notepad-postgres-space-b"
};

let persistence: PostgresPlatformPersistenceService | undefined;
let store: PlatformNotepadPostgresCollaborationStore | undefined;

describe("PlatformNotepadPostgresCollaborationStore", {
  skip: RUN_POSTGRES_INTEGRATION
    ? false
    : "Set FOUNDRY_NOTEPAD_POSTGRES_TEST=1 with FOUNDRY_DATABASE_URL or DATABASE_URL to run this gate."
}, () => {
  before(async () => {
    const connectionString = platformDatabaseUrl();
    if (!connectionString) throw new Error("PostgreSQL database URL is required");
    persistence = new PostgresPlatformPersistenceService(process.cwd(), connectionString);
    await persistence.ready();
    store = new PlatformNotepadPostgresCollaborationStore({
      pool: persistence.postgresPoolForInternalAdapters(),
      ready: () => persistence?.ready() ?? Promise.resolve()
    });
    await cleanup();
  });

  after(async () => {
    await cleanup();
    await persistence?.postgresPoolForInternalAdapters().end();
    persistence = undefined;
    store = undefined;
  });

  it("transactionally merges concurrent Yjs states and isolates tenants", async () => {
    const first = yjsUpdate("first", "alpha");
    const second = yjsUpdate("second", "beta");
    await store?.store(ROOM_A, first);
    await store?.store(ROOM_A, second);

    const merged = await store?.load(ROOM_A);
    assert.ok(merged);
    const document = new Y.Doc();
    Y.applyUpdate(document, merged);
    assert.equal(document.getMap("values").get("first"), "alpha");
    assert.equal(document.getMap("values").get("second"), "beta");
    document.destroy();

    const pool = persistence?.postgresPoolForInternalAdapters();
    assert.ok(pool);
    const row = await queryPostgresTenant<{
      protocol_version: number;
      revision: string;
      state_bytes: string;
      vector_bytes: string;
    }>(
      pool,
      ROOM_A,
      `select protocol_version,
              revision::text,
              octet_length(yjs_state)::text as state_bytes,
              octet_length(yjs_state_vector)::text as vector_bytes
       from platform_notepad_collaboration_snapshots
       where organization_id = $1
         and space_id = $2
         and project_id = $3
         and document_id = $4`,
      [ROOM_A.organizationId, ROOM_A.spaceId, ROOM_A.projectId, ROOM_A.documentId]
    );
    assert.equal(row.rows[0]?.protocol_version, 1);
    assert.equal(row.rows[0]?.revision, "2");
    assert.ok(Number(row.rows[0]?.state_bytes) > 0);
    assert.ok(Number(row.rows[0]?.vector_bytes) > 0);

    await store?.store(ROOM_B, yjsUpdate("tenant", "b"));
    const tenantAVisible = await queryPostgresTenant<{ count: string }>(
      pool,
      ROOM_A,
      "select count(*)::text as count from platform_notepad_collaboration_snapshots"
    );
    const tenantBVisible = await queryPostgresTenant<{ count: string }>(
      pool,
      ROOM_B,
      "select count(*)::text as count from platform_notepad_collaboration_snapshots"
    );
    assert.equal(tenantAVisible.rows[0]?.count, "1");
    assert.equal(tenantBVisible.rows[0]?.count, "1");
    assert.equal(await store?.load({ ...ROOM_A, documentId: "missing" }), null);

    await createProjectResourceFixture(pool, ROOM_A);
    await queryPostgresTenant(
      pool,
      ROOM_A,
      `delete from platform_resources
       where organization_id = $1
         and space_id = $2
         and namespace = $3
         and project_id = $4
         and resource_id = 'project-resource/' || $4 || '/' || $5
         and kind_id = 'platform.project-resource'`,
      [
        ROOM_A.organizationId,
        ROOM_A.spaceId,
        FIXTURE_NAMESPACE,
        ROOM_A.projectId,
        ROOM_A.documentId
      ]
    );
    assert.equal(await store?.load(ROOM_A), null);
  });
});

function yjsUpdate(key: string, value: string): Uint8Array {
  const document = new Y.Doc();
  document.getMap("values").set(key, value);
  const update = Y.encodeStateAsUpdate(document);
  document.destroy();
  return update;
}

async function cleanup(): Promise<void> {
  const pool = persistence?.postgresPoolForInternalAdapters();
  if (!pool) return;
  for (const room of [ROOM_A, ROOM_B]) {
    await queryPostgresTenant(
      pool,
      room,
      `delete from platform_resources
       where organization_id = $1 and space_id = $2 and namespace = $3
         and kind_id = 'platform.project-resource'`,
      [room.organizationId, room.spaceId, FIXTURE_NAMESPACE]
    );
    await queryPostgresTenant(
      pool,
      room,
      `delete from platform_projects
       where organization_id = $1 and space_id = $2 and namespace = $3`,
      [room.organizationId, room.spaceId, FIXTURE_NAMESPACE]
    );
    await queryPostgresTenant(
      pool,
      room,
      `delete from platform_notepad_collaboration_snapshots
       where organization_id = $1 and space_id = $2`,
      [room.organizationId, room.spaceId]
    );
  }
}

async function createProjectResourceFixture(
  pool: pg.Pool,
  room: NotepadCollaborationRoomId
): Promise<void> {
  const timestamp = new Date().toISOString();
  await queryPostgresTenant(
    pool,
    room,
    `insert into platform_projects (
       organization_id, space_id, namespace, project_id, name, status, icon,
       tags, members, payload, created_at, created_by, updated_at, updated_by
     ) values ($1, $2, $3, $4, 'Notepad integration', 'active', 'folder',
               '[]'::jsonb, '[]'::jsonb, '{}'::jsonb, $5, 'test', $5, 'test')
     on conflict (organization_id, space_id, namespace, project_id) do nothing`,
    [room.organizationId, room.spaceId, FIXTURE_NAMESPACE, room.projectId, timestamp]
  );
  await queryPostgresTenant(
    pool,
    room,
    `with kind as (
       insert into platform_resource_kinds
         (organization_id, space_id, namespace, kind_id, display_name, description, scope, lifecycle,
          current_schema_version, json_schema, metadata, created_at, updated_at)
       values ($1, $2, $3, 'platform.project-resource', 'Project resource',
               'Notepad integration fixture', 'project', 'versioned', 1,
               '{"type":"object"}'::jsonb, '{"owner":"test"}'::jsonb, $6, $6)
       on conflict (organization_id, space_id, namespace, kind_id) do nothing
     ), resource as (
       insert into platform_resources (
         organization_id, space_id, namespace, resource_id, kind_id, project_id, name, status,
         schema_version, revision, body, metadata, created_at, created_by, updated_at, updated_by
       ) values (
         $1, $2, $3, 'project-resource/' || $4 || '/' || $5, 'platform.project-resource', $4,
         'Notepad integration document', 'active', 1, 1,
         jsonb_build_object('projectId', $4, 'resourceId', $5, 'name', 'Notepad integration document',
                            'kind', 'file', 'resourceType', 'runtime-notepad', 'status', 'active'),
         jsonb_build_object('publicResourceId', $5, 'resourceType', 'runtime-notepad'),
         $6, 'test', $6, 'test'
       )
       on conflict (organization_id, space_id, namespace, resource_id) do nothing
       returning resource_id
     )
     insert into platform_project_resource_search_projection (
       organization_id, space_id, namespace, project_id, resource_id, kernel_resource_id,
       resource_type, status, search_text, updated_at
     )
     select $1, $2, $3, $4, $5, resource_id, 'runtime-notepad', 'active', '', $6
     from resource
     on conflict (organization_id, space_id, namespace, project_id, resource_id) do nothing`,
    [
      room.organizationId,
      room.spaceId,
      FIXTURE_NAMESPACE,
      room.projectId,
      room.documentId,
      timestamp
    ]
  );
}

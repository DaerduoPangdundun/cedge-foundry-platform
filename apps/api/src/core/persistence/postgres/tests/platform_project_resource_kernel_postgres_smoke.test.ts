import assert from "node:assert/strict";
import test from "node:test";
import pg from "pg";
import {
  PostgresPlatformProjectResourcePersistence,
  upsertPostgresProjectResource
} from "../domains/platform_persistence_postgres_project_resources.js";

const enabled = process.env.FOUNDRY_PROJECT_RESOURCE_KERNEL_POSTGRES_SMOKE === "1";
const connectionString = process.env.FOUNDRY_DATABASE_URL || process.env.DATABASE_URL;

test("project resource facts persist in the Resource Kernel and read through the search projection", {
  skip: enabled && connectionString ? false : "Set FOUNDRY_PROJECT_RESOURCE_KERNEL_POSTGRES_SMOKE=1 with a disposable database URL."
}, async () => {
  const pool = new pg.Pool({ connectionString });
  const client = await pool.connect();
  const namespace = `project-resource-kernel-smoke-${Date.now()}`;
  const projectId = "project-one";
  const resourceId = "resource-one";
  const at = "2026-07-17T00:00:00.000Z";
  const updatedAt = "2026-07-17T00:01:00.000Z";
  try {
    await client.query("begin");
    await client.query(
      `insert into platform_projects
        (organization_id, space_id, namespace, project_id, name, status, icon, payload,
         created_at, created_by, updated_at, updated_by)
       values ('platform', 'platform-default', $1, $2, 'Project', 'active', 'folder', '{}'::jsonb,
               $3::timestamptz, 'admin', $3::timestamptz, 'admin')`,
      [namespace, projectId, at]
    );
    await upsertPostgresProjectResource(client, {
      kind: "project-resource.upsert",
      namespace,
      resource: {
        projectId,
        resourceId,
        name: "Resource one",
        kind: "file",
        resourceType: "dataset",
        status: "active",
        icon: "document",
        tags: ["smoke"],
        createdAt: at,
        createdBy: "admin",
        updatedAt: at,
        updatedBy: "admin"
      }
    });
    await upsertPostgresProjectResource(client, {
      kind: "project-resource.upsert",
      namespace,
      expectedUpdatedAt: at,
      resource: {
        projectId,
        resourceId,
        name: "Resource one updated",
        kind: "file",
        resourceType: "dataset",
        status: "active",
        icon: "document",
        tags: ["smoke", "updated"],
        createdAt: at,
        createdBy: "admin",
        updatedAt,
        updatedBy: "admin"
      }
    });
    await client.query("commit");

    const evidence = await pool.query<{
      resources: string;
      versions: string;
      projections: string;
    }>(
      `select
         (select count(*) from platform_resources where namespace = $1 and kind_id = 'platform.project-resource') as resources,
         (select count(*) from platform_resource_versions where namespace = $1 and kind_id = 'platform.project-resource') as versions,
         (select count(*) from platform_project_resource_search_projection where namespace = $1) as projections`,
      [namespace]
    );
    assert.deepEqual(evidence.rows[0], { resources: "1", versions: "2", projections: "1" });

    const persistence = new PostgresPlatformProjectResourcePersistence(pool, async () => undefined);
    const resource = await persistence.getResource(namespace, projectId, resourceId);
    assert.equal(resource?.resourceId, resourceId);
    assert.equal(resource?.resourceType, "dataset");
    assert.equal(resource?.name, "Resource one updated");
    assert.equal(resource?.updatedAt, updatedAt);
  } finally {
    await client.query("rollback").catch(() => undefined);
    client.release();
    await pool.query("delete from platform_projects where namespace = $1 and project_id = $2", [namespace, projectId]);
    await pool.end();
  }
});

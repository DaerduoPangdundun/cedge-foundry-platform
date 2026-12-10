import type pg from "pg";
import type {
  ProjectResourceFileTenant,
  ProjectResourceFileTransactionScope
} from "./platform_persistence_postgres_project_files.js";

/** Call while holding the resource's file lock and after removing stale manifests. */
export async function prunePostgresProjectResourceFileContents(
  client: pg.PoolClient,
  tenant: ProjectResourceFileTenant,
  scope: ProjectResourceFileTransactionScope
): Promise<void> {
  await client.query(
    `delete from platform_project_resource_file_contents stored
     where (stored.organization_id, stored.space_id, stored.namespace, stored.project_id, stored.resource_id) =
           ($1, $2, $3, $4, $5)
       and not exists (
         select 1 from platform_project_resource_file_manifests manifest
         where (manifest.organization_id, manifest.space_id, manifest.namespace, manifest.project_id,
                manifest.resource_id, manifest.shared_content_sha256) =
               (stored.organization_id, stored.space_id, stored.namespace, stored.project_id,
                stored.resource_id, stored.sha256)
       )
       and not exists (
         select 1 from platform_project_resource_files active
         where (active.organization_id, active.space_id, active.namespace, active.project_id,
                active.resource_id, active.shared_content_sha256) =
               (stored.organization_id, stored.space_id, stored.namespace, stored.project_id,
                stored.resource_id, stored.sha256)
       )`,
    [tenant.organizationId, tenant.spaceId, scope.namespace, scope.projectId, scope.resourceId]
  );
}

import type pg from "pg";
import { parseOntologyProjectDatasetDataSourceId } from "#shared/ontology";
import type { PlatformObjectIndexReplaceOperation } from "../../../../platform/objects/index/platform_object_index_persistence.js";
import { PlatformPersistenceConflictError } from "../../platform_persistence_helpers.js";

// Run under the publication lock. A rebuild can finish long after a project was
// archived, even after retention removed the directory row. Historical replay
// and empty project replacements must still be able to preserve or remove data.
export async function requirePublishableObjectIndexProjects(
  client: pg.PoolClient,
  tenant: { organizationId: string; spaceId: string },
  operation: Pick<PlatformObjectIndexReplaceOperation, "namespace" | "objects" | "providers">
): Promise<void> {
  const sources = new Set<string>();
  for (const provider of operation.providers) sources.add(provider.dataSourceId);
  for (const record of operation.objects) {
    if (record.source?.dataSourceId) sources.add(record.source.dataSourceId);
  }
  const projects = new Set<string>();
  for (const source of sources) {
    const binding = parseOntologyProjectDatasetDataSourceId(source);
    if (binding) projects.add(binding.projectId);
  }
  if (!projects.size) return;

  const scope = [tenant.organizationId, tenant.spaceId, operation.namespace];
  const current = await client.query<{ project_id: string; status: string }>(
    `select project_id, status from platform_projects
     where organization_id = $1 and space_id = $2 and namespace = $3 and project_id = any($4::text[])
     order by project_id for share`,
    [...scope, [...projects].sort()]
  );
  for (const row of current.rows) {
    if (row.status === "archived") throw new PlatformPersistenceConflictError("Object Index project is archived");
    projects.delete(row.project_id);
  }
  if (!projects.size) return;

  // Imported providers may lack a directory. Only a matching last lifecycle
  // event proves retirement. A previous archive followed by a restore does not.
  const archived = await client.query(
    `select 1 from (
       select distinct on (record_id) record_id, event_type, payload ->> 'status' as status
       from platform_events
       where organization_id = $1 and space_id = $2 and namespace = $3
         and record_id = any($4::text[]) and event_type like 'project.%'
         and payload ->> 'projectId' = record_id
       order by record_id, created_at desc, event_id desc
     ) latest where event_type = 'project.updated' and status = 'archived' limit 1`,
    [...scope, [...projects].sort()]
  );
  if (archived.rows.length) throw new PlatformPersistenceConflictError("Object Index project is archived");
}

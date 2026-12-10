import { createHash } from "node:crypto";
import pg from "pg";
import { queryPostgresTenant, withPostgresTenantClient } from "../core/persistence/postgres/platform_persistence_postgres_tenant.js";
import { platformTenantScope } from "../platform/tenancy/platform_tenant_scope.js";
import type { WorkflowDefinition, WorkflowDraftDefinition, WorkflowDefinitionProblem } from "./workflow_definition.js";
import { normalizeWorkflowDraft } from "./workflow_draft_definition.js";
import { validateWorkflowDefinition } from "./workflow_definition_validation.js";

export interface WorkflowCatalogScope {
  organizationId: string;
  spaceId: string;
  namespace: string;
  projectId: string;
}
export interface WorkflowDraftRecord {
  revision: number;
  publishedVersion?: number | null;
  definition: WorkflowDraftDefinition;
  problems: WorkflowDefinitionProblem[];
  digest: string;
  createdAt: string;
  createdBy: string;
  updatedAt: string;
  updatedBy: string;
}
export interface WorkflowVersionRecord {
  version: number;
  definition: WorkflowDefinition;
  digest: string;
  publishedAt: string;
  publishedBy: string;
}
export interface WorkflowCatalogCursor { updatedAt: string; workflowId: string }
export interface WorkflowCatalogItem {
  workflowId: string;
  title: string;
  revision: number;
  publishedVersion: number | null;
  updatedAt: string;
  updatedBy: string;
}
export class WorkflowCatalogError extends Error {
  constructor(readonly code: "invalid_scope" | "invalid_definition" | "invalid_revision" | "revision_conflict" | "not_found", readonly status: number) { super(code); }
}
type DraftRow = { revision: string; published_version?: string | null; definition: WorkflowDraftDefinition; definition_digest: string; created_at: Date; created_by: string; updated_at: Date; updated_by: string };
type VersionRow = { version: string; definition: WorkflowDefinition; definition_digest: string; published_at: Date; published_by: string };
const draftRecord = (row: DraftRow): WorkflowDraftRecord => ({ revision: Number(row.revision), ...(row.published_version !== undefined ? { publishedVersion: row.published_version === null ? null : Number(row.published_version) } : {}), definition: row.definition, problems: validateWorkflowDefinition(row.definition).problems, digest: row.definition_digest, createdAt: new Date(row.created_at).toISOString(), createdBy: row.created_by, updatedAt: new Date(row.updated_at).toISOString(), updatedBy: row.updated_by });
const versionRecord = (row: VersionRow): WorkflowVersionRecord => ({ version: Number(row.version), definition: row.definition, digest: row.definition_digest, publishedAt: new Date(row.published_at).toISOString(), publishedBy: row.published_by });

function keys(scope: WorkflowCatalogScope, workflowId: string): string[] {
  platformTenantScope(scope);
  const values = [scope.organizationId, scope.spaceId, scope.namespace, scope.projectId, workflowId];
  if (values.some(value => typeof value !== "string" || !value.trim() || value !== value.trim() || value.length > 512)) throw new WorkflowCatalogError("invalid_scope", 400);
  return values;
}
function actor(value: string): void {
  if (typeof value !== "string" || !value.trim() || value !== value.trim() || value.length > 512) throw new WorkflowCatalogError("invalid_scope", 400);
}
function revision(value: number): void {
  if (!Number.isSafeInteger(value) || value < 1 || value >= Number.MAX_SAFE_INTEGER) throw new WorkflowCatalogError("invalid_revision", 400);
}
function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  if (value && typeof value === "object") return `{${Object.entries(value).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0).map(([key, child]) => `${JSON.stringify(key)}:${canonical(child)}`).join(",")}}`;
  return JSON.stringify(value);
}

/** Callers must authorize project access before using this repository. No HTTP identity is inferred here. */
export class PostgresWorkflowCatalog {
  constructor(private readonly pool: pg.Pool, private readonly now: () => string = () => new Date().toISOString(), private readonly ready: () => Promise<void> = async () => undefined) {}

  async listDrafts(scope: WorkflowCatalogScope, limit = 50, cursor?: WorkflowCatalogCursor): Promise<{ items: WorkflowCatalogItem[]; nextCursor?: WorkflowCatalogCursor }> {
    await this.ready();
    const key = keys(scope, "catalog").slice(0, 4);
    if (!Number.isInteger(limit) || limit < 1 || limit > 100) throw new WorkflowCatalogError("invalid_scope", 400);
    if (cursor && (!Number.isFinite(Date.parse(cursor.updatedAt)) || !cursor.workflowId?.trim())) throw new WorkflowCatalogError("invalid_scope", 400);
    const rows = await queryPostgresTenant<{ workflow_id: string; title: string; revision: string; published_version: string | null; updated_at: Date; updated_by: string }>(this.pool, scope,
      `select d.workflow_id,d.definition->>'title' as title,d.revision,d.updated_at,d.updated_by,
        (select max(v.version) from platform_workflow_versions v where v.organization_id=d.organization_id and v.space_id=d.space_id and v.namespace=d.namespace and v.project_id=d.project_id and v.workflow_id=d.workflow_id) as published_version
       from platform_workflow_drafts d where d.organization_id=$1 and d.space_id=$2 and d.namespace=$3 and d.project_id=$4
         and ($5::timestamptz is null or d.updated_at<$5 or (d.updated_at=$5 and d.workflow_id>$6))
       order by d.updated_at desc,d.workflow_id asc limit $7`, [...key, cursor?.updatedAt ?? null, cursor?.workflowId ?? null, limit + 1]);
    const items = rows.rows.slice(0, limit).map(row => ({ workflowId: row.workflow_id, title: row.title, revision: Number(row.revision), publishedVersion: row.published_version === null ? null : Number(row.published_version), updatedAt: new Date(row.updated_at).toISOString(), updatedBy: row.updated_by }));
    const last = items.at(-1);
    return { items, ...(rows.rows.length > limit && last ? { nextCursor: { updatedAt: last.updatedAt, workflowId: last.workflowId } } : {}) };
  }

  async getDraft(scope: WorkflowCatalogScope, workflowId: string): Promise<WorkflowDraftRecord | null> {
    await this.ready();
    const result = await queryPostgresTenant<DraftRow>(this.pool, scope, `select d.*, (select max(v.version) from platform_workflow_versions v
      where v.organization_id=d.organization_id and v.space_id=d.space_id and v.namespace=d.namespace and v.project_id=d.project_id and v.workflow_id=d.workflow_id) as published_version
      from platform_workflow_drafts d where d.organization_id=$1 and d.space_id=$2 and d.namespace=$3 and d.project_id=$4 and d.workflow_id=$5`, keys(scope, workflowId));
    return result.rows[0] ? draftRecord(result.rows[0]) : null;
  }

  async saveDraft(scope: WorkflowCatalogScope, actorId: string, expectedRevision: number | null, value: unknown): Promise<WorkflowDraftRecord> {
    await this.ready();
    actor(actorId);
    const definition = normalizeWorkflowDraft(value);
    if (!definition || definition.projectId !== scope.projectId) throw new WorkflowCatalogError("invalid_definition", 400);
    const key = keys(scope, definition.id);
    if (expectedRevision !== null) revision(expectedRevision);
    const body = canonical(definition);
    if (Buffer.byteLength(body, "utf8") > 2_000_000) throw new WorkflowCatalogError("invalid_definition", 400);
    const digest = createHash("sha256").update(body).digest("hex"), time = this.now();
    const result = expectedRevision === null
      ? await queryPostgresTenant<DraftRow>(this.pool, scope, `insert into platform_workflow_drafts
          (organization_id,space_id,namespace,project_id,workflow_id,revision,definition,definition_digest,created_at,created_by,updated_at,updated_by)
          values ($1,$2,$3,$4,$5,1,$6::jsonb,$7,$8,$9,$8,$9) on conflict do nothing returning *`, [...key, body, digest, time, actorId])
      : await queryPostgresTenant<DraftRow>(this.pool, scope, `update platform_workflow_drafts set revision=revision+1,definition=$6::jsonb,definition_digest=$7,updated_at=$8,updated_by=$9
          where organization_id=$1 and space_id=$2 and namespace=$3 and project_id=$4 and workflow_id=$5 and revision=$10 returning *`, [...key, body, digest, time, actorId, expectedRevision]);
    if (!result.rows[0]) throw new WorkflowCatalogError("revision_conflict", 409);
    return draftRecord(result.rows[0]);
  }

  async getVersion(scope: WorkflowCatalogScope, workflowId: string, version: number): Promise<WorkflowVersionRecord | null> {
    await this.ready();
    revision(version);
    const result = await queryPostgresTenant<VersionRow>(this.pool, scope, `select * from platform_workflow_versions where organization_id=$1 and space_id=$2 and namespace=$3 and project_id=$4 and workflow_id=$5 and version=$6`, [...keys(scope, workflowId), version]);
    return result.rows[0] ? versionRecord(result.rows[0]) : null;
  }

  async publish(scope: WorkflowCatalogScope, workflowId: string, actorId: string, expectedRevision: number): Promise<WorkflowVersionRecord> {
    await this.ready();
    const key = keys(scope, workflowId);
    actor(actorId); revision(expectedRevision);
    return withPostgresTenantClient(this.pool, scope, async client => {
      await client.query("begin");
      try {
        const draft = await client.query<DraftRow>(`select * from platform_workflow_drafts where organization_id=$1 and space_id=$2 and namespace=$3 and project_id=$4 and workflow_id=$5 for update`, key);
        if (!draft.rows[0]) throw new WorkflowCatalogError("not_found", 404);
        if (Number(draft.rows[0].revision) !== expectedRevision) throw new WorkflowCatalogError("revision_conflict", 409);
        const validation = validateWorkflowDefinition(draft.rows[0].definition);
        if (!validation.definition || validation.problems.length) throw new WorkflowCatalogError("invalid_definition", 400);
        const expectedDigest = createHash("sha256").update(canonical(validation.definition)).digest("hex");
        if (draft.rows[0].definition_digest !== expectedDigest) throw new WorkflowCatalogError("invalid_definition", 400);
        const existing = await client.query<VersionRow>(`select * from platform_workflow_versions where organization_id=$1 and space_id=$2 and namespace=$3 and project_id=$4 and workflow_id=$5 and version=$6`, [...key, expectedRevision]);
        if (existing.rows[0] && existing.rows[0].definition_digest !== expectedDigest) throw new WorkflowCatalogError("revision_conflict", 409);
        const result = existing.rows[0] ? existing : await client.query<VersionRow>(`insert into platform_workflow_versions
          (organization_id,space_id,namespace,project_id,workflow_id,version,definition,definition_digest,published_at,published_by)
          select organization_id,space_id,namespace,project_id,workflow_id,revision,definition,definition_digest,$6,$7
          from platform_workflow_drafts where organization_id=$1 and space_id=$2 and namespace=$3 and project_id=$4 and workflow_id=$5 returning *`, [...key, this.now(), actorId]);
        await client.query("commit");
        return versionRecord(result.rows[0]!);
      } catch (error) {
        await client.query("rollback");
        throw error;
      }
    });
  }
}

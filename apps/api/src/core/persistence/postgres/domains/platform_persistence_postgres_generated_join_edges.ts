import { createHash } from "node:crypto";
import pg from "pg";
import type {
  PlatformGeneratedJoinEdgeActivation,
  PlatformGeneratedJoinEdgeActivationInput,
  PlatformGeneratedJoinEdgeCandidate,
  PlatformGeneratedJoinEdgeHead,
  PlatformGeneratedJoinEdgeMutation,
  PlatformGeneratedJoinEdgePage,
  PlatformGeneratedJoinEdgePersistence,
  PlatformGeneratedJoinEdgeScope
} from "../../../../ontology/storage/platform_ontology_generated_join_edge_persistence.js";
import { serializedPostgresJsonbBatches } from "../platform_persistence_postgres_jsonb_batches.js";
import { writeBatchTransactionGuardStatements } from "../platform_persistence_postgres_model.js";
import { withPostgresTenantClient } from "../platform_persistence_postgres_tenant.js";
import { applyPostgresWriteOperation } from "../platform_persistence_postgres_write_operation_dispatch.js";

const MAX_MUTATIONS_PER_BATCH = 1_000;

type HeadRow = pg.QueryResultRow & {
  revision: string | number;
  row_count: string | number;
  updated_at: string | Date;
};

type EdgeRow = pg.QueryResultRow & { from_value: string; to_value: string };

type CandidateRow = pg.QueryResultRow & {
  candidate_id: string;
  base_revision: string | number;
  status: PlatformGeneratedJoinEdgeCandidate["status"];
  mutation_count: string | number;
  content_digest: string;
  created_at: string | Date;
  created_by: string;
  sealed_at: string | Date | null;
  activated_at: string | Date | null;
  activated_by: string | null;
  activated_revision: string | number | null;
};

export class PostgresPlatformGeneratedJoinEdgePersistence implements PlatformGeneratedJoinEdgePersistence {
  constructor(
    private readonly pool: pg.Pool,
    private readonly ready: () => Promise<void>
  ) {}

  async getHead(scope: PlatformGeneratedJoinEdgeScope): Promise<PlatformGeneratedJoinEdgeHead> {
    await this.ready();
    return withPostgresTenantClient(this.pool, scope, async (client, tenant) => {
      const result = await client.query<HeadRow>(
        `${headSelectSql()}
         where organization_id = $1 and space_id = $2 and namespace = $3
           and project_id = $4 and resource_id = $5`,
        scopeParams(scope, tenant)
      );
      return result.rows[0] ? mapHead(result.rows[0]) : emptyHead();
    });
  }

  async listEdges(
    scope: PlatformGeneratedJoinEdgeScope,
    options: { limit: number; after?: { fromValue: string; toValue: string } }
  ): Promise<PlatformGeneratedJoinEdgePage> {
    await this.ready();
    const limit = boundedLimit(options.limit);
    return withPostgresTenantClient(this.pool, scope, async (client, tenant) => {
      const params: unknown[] = scopeParams(scope, tenant);
      const after = options.after;
      if (after) params.push(after.fromValue, after.toValue);
      params.push(limit + 1);
      const result = await client.query<EdgeRow>(
        `select from_value, to_value
         from platform_ontology_generated_join_edges
         where organization_id = $1 and space_id = $2 and namespace = $3
           and project_id = $4 and resource_id = $5
           ${after ? "and (from_value, to_value) > ($6, $7)" : ""}
         order by from_value asc, to_value asc
         limit $${params.length}`,
        params
      );
      const headResult = await client.query<HeadRow>(
        `${headSelectSql()}
         where organization_id = $1 and space_id = $2 and namespace = $3
           and project_id = $4 and resource_id = $5`,
        scopeParams(scope, tenant)
      );
      const pageRows = result.rows.slice(0, limit);
      const last = pageRows.at(-1);
      return {
        edges: pageRows.map((row) => ({ fromValue: row.from_value, toValue: row.to_value })),
        head: headResult.rows[0] ? mapHead(headResult.rows[0]) : emptyHead(),
        ...(result.rows.length > limit && last
          ? { nextCursor: { fromValue: last.from_value, toValue: last.to_value } }
          : {})
      };
    });
  }

  async createCandidate(
    scope: PlatformGeneratedJoinEdgeScope,
    input: { candidateId: string; baseRevision: number; createdAt: string; createdBy: string }
  ): Promise<PlatformGeneratedJoinEdgeCandidate> {
    await this.ready();
    return withPostgresTenantClient(this.pool, scope, async (client, tenant) => {
      await beginGuardedTransaction(client);
      try {
        await ensureHead(client, scope, tenant);
        const head = await lockHead(client, scope, tenant);
        if (head.revision !== input.baseRevision) throw new Error("generated join edge base revision is stale");
        const result = await client.query<CandidateRow>(
          `insert into platform_ontology_generated_join_edge_candidates (
             organization_id, space_id, namespace, project_id, resource_id,
             candidate_id, base_revision, status, mutation_count, content_digest, created_at, created_by
           ) values ($1, $2, $3, $4, $5, $6, $7, 'draft', 0, $8, $9::timestamptz, $10)
           returning ${candidateColumns()}`,
          [...scopeParams(scope, tenant), input.candidateId, input.baseRevision, emptyDigest(), input.createdAt, input.createdBy]
        );
        await client.query("commit");
        return mapCandidate(result.rows[0]!);
      } catch (error) {
        await client.query("rollback");
        throw error;
      }
    });
  }

  async appendCandidateMutations(
    scope: PlatformGeneratedJoinEdgeScope,
    candidateId: string,
    expectedMutationCount: number,
    mutations: PlatformGeneratedJoinEdgeMutation[]
  ): Promise<PlatformGeneratedJoinEdgeCandidate> {
    await this.ready();
    if (!mutations.length || mutations.length > MAX_MUTATIONS_PER_BATCH) {
      throw new Error(`generated join edge mutation batch must contain 1-${MAX_MUTATIONS_PER_BATCH} rows`);
    }
    return withPostgresTenantClient(this.pool, scope, async (client, tenant) => {
      await beginGuardedTransaction(client);
      try {
        const candidate = await lockCandidate(client, scope, tenant, candidateId);
        if (!candidate || candidate.status !== "draft") throw new Error("generated join edge candidate is not mutable");
        if (candidate.mutationCount !== expectedMutationCount) {
          throw new Error("generated join edge candidate mutation count is stale");
        }
        for (const batch of serializedPostgresJsonbBatches(mutations, (mutation) => ({
              from_value: mutation.fromValue,
              to_value: mutation.toValue,
              operation: mutation.operation
            }), { maxRows: MAX_MUTATIONS_PER_BATCH })) {
          await client.query(
            `insert into platform_ontology_generated_join_edge_candidate_mutations (
               organization_id, space_id, namespace, project_id, resource_id,
               candidate_id, from_value, to_value, operation
             )
             select $1, $2, $3, $4, $5, $6, mutation.from_value, mutation.to_value, mutation.operation
             from jsonb_to_recordset($7::jsonb)
               as mutation(from_value text, to_value text, operation text)
             on conflict (
               organization_id, space_id, namespace, project_id, resource_id,
               candidate_id, from_value, to_value
             ) do update set operation = excluded.operation, created_at = now()`,
            [...scopeParams(scope, tenant), candidateId, batch.json]
          );
        }
        const contentDigest = chainedDigest(candidate.contentDigest, mutations);
        const result = await client.query<CandidateRow>(
          `update platform_ontology_generated_join_edge_candidates candidate
           set mutation_count = mutation.total, content_digest = $7
           from (
             select count(*)::bigint as total
             from platform_ontology_generated_join_edge_candidate_mutations
             where organization_id = $1 and space_id = $2 and namespace = $3
               and project_id = $4 and resource_id = $5 and candidate_id = $6
           ) mutation
           where candidate.organization_id = $1 and candidate.space_id = $2
             and candidate.namespace = $3 and candidate.project_id = $4
             and candidate.resource_id = $5 and candidate.candidate_id = $6
           returning ${candidateColumns("candidate")}`,
          [...scopeParams(scope, tenant), candidateId, contentDigest]
        );
        await client.query("commit");
        return mapCandidate(result.rows[0]!);
      } catch (error) {
        await client.query("rollback");
        throw error;
      }
    });
  }

  async sealCandidate(
    scope: PlatformGeneratedJoinEdgeScope,
    candidateId: string,
    expectedMutationCount: number,
    sealedAt: string
  ): Promise<PlatformGeneratedJoinEdgeCandidate> {
    await this.ready();
    return withPostgresTenantClient(this.pool, scope, async (client, tenant) => {
      const result = await client.query<CandidateRow>(
        `update platform_ontology_generated_join_edge_candidates
         set status = 'pending', sealed_at = $8::timestamptz
         where organization_id = $1 and space_id = $2 and namespace = $3
           and project_id = $4 and resource_id = $5 and candidate_id = $6
           and status = 'draft' and mutation_count = $7
         returning ${candidateColumns()}`,
        [...scopeParams(scope, tenant), candidateId, expectedMutationCount, sealedAt]
      );
      if (!result.rows[0]) throw new Error("generated join edge candidate could not be sealed");
      return mapCandidate(result.rows[0]);
    });
  }

  async getCandidate(
    scope: PlatformGeneratedJoinEdgeScope,
    candidateId: string
  ): Promise<PlatformGeneratedJoinEdgeCandidate | null> {
    await this.ready();
    return withPostgresTenantClient(this.pool, scope, async (client, tenant) => {
      const result = await client.query<CandidateRow>(
        `select ${candidateColumns()}
         from platform_ontology_generated_join_edge_candidates
         where organization_id = $1 and space_id = $2 and namespace = $3
           and project_id = $4 and resource_id = $5 and candidate_id = $6`,
        [...scopeParams(scope, tenant), candidateId]
      );
      return result.rows[0] ? mapCandidate(result.rows[0]) : null;
    });
  }

  async activateCandidate(
    scope: PlatformGeneratedJoinEdgeScope,
    candidateId: string,
    input: PlatformGeneratedJoinEdgeActivationInput
  ): Promise<PlatformGeneratedJoinEdgeActivation> {
    await this.ready();
    return withPostgresTenantClient(this.pool, scope, async (client, tenant) => {
      await beginGuardedTransaction(client);
      try {
        const head = await lockHead(client, scope, tenant);
        const candidate = await lockCandidate(client, scope, tenant, candidateId);
        if (!candidate) throw new Error("generated join edge candidate was not found");
        if (candidate.status === "activated") {
          return await commitActivation(client, input, { candidate, head, inserted: 0, deleted: 0 });
        }
        if (candidate.status !== "pending") throw new Error("generated join edge candidate is not pending");
        if (candidate.baseRevision !== head.revision) throw new Error("generated join edge candidate base revision is stale");
        const deleted = await client.query(
          `delete from platform_ontology_generated_join_edges edge
           using platform_ontology_generated_join_edge_candidate_mutations mutation
           where mutation.organization_id = $1 and mutation.space_id = $2 and mutation.namespace = $3
             and mutation.project_id = $4 and mutation.resource_id = $5 and mutation.candidate_id = $6
             and mutation.operation = 'delete'
             and edge.organization_id = mutation.organization_id and edge.space_id = mutation.space_id
             and edge.namespace = mutation.namespace and edge.project_id = mutation.project_id
             and edge.resource_id = mutation.resource_id
             and edge.from_value = mutation.from_value and edge.to_value = mutation.to_value`,
          [...scopeParams(scope, tenant), candidateId]
        );
        const inserted = await client.query(
          `insert into platform_ontology_generated_join_edges (
             organization_id, space_id, namespace, project_id, resource_id, from_value, to_value
           )
           select organization_id, space_id, namespace, project_id, resource_id, from_value, to_value
           from platform_ontology_generated_join_edge_candidate_mutations
           where organization_id = $1 and space_id = $2 and namespace = $3
             and project_id = $4 and resource_id = $5 and candidate_id = $6
             and operation = 'upsert'
           on conflict do nothing`,
          [...scopeParams(scope, tenant), candidateId]
        );
        const revision = head.revision + 1;
        const rowCount = head.rowCount + (inserted.rowCount ?? 0) - (deleted.rowCount ?? 0);
        const headResult = await client.query<HeadRow>(
          `update platform_ontology_generated_join_edge_heads
           set revision = $6, row_count = $7, updated_at = $8::timestamptz
           where organization_id = $1 and space_id = $2 and namespace = $3
             and project_id = $4 and resource_id = $5
           returning revision, row_count, updated_at`,
          [...scopeParams(scope, tenant), revision, rowCount, input.activatedAt]
        );
        const candidateResult = await client.query<CandidateRow>(
          `update platform_ontology_generated_join_edge_candidates
           set status = 'activated', activated_at = $7::timestamptz,
               activated_by = $8, activated_revision = $9
           where organization_id = $1 and space_id = $2 and namespace = $3
             and project_id = $4 and resource_id = $5 and candidate_id = $6
           returning ${candidateColumns()}`,
          [...scopeParams(scope, tenant), candidateId, input.activatedAt, input.activatedBy, revision]
        );
        return await commitActivation(client, input, {
          candidate: mapCandidate(candidateResult.rows[0]!),
          head: mapHead(headResult.rows[0]!),
          inserted: inserted.rowCount ?? 0,
          deleted: deleted.rowCount ?? 0
        });
      } catch (error) {
        await client.query("rollback");
        throw error;
      }
    });
  }

  async discardCandidate(scope: PlatformGeneratedJoinEdgeScope, candidateId: string): Promise<boolean> {
    await this.ready();
    return withPostgresTenantClient(this.pool, scope, async (client, tenant) => {
      const result = await client.query(
        `update platform_ontology_generated_join_edge_candidates
         set status = 'discarded'
         where organization_id = $1 and space_id = $2 and namespace = $3
           and project_id = $4 and resource_id = $5 and candidate_id = $6
           and status in ('draft', 'pending')`,
        [...scopeParams(scope, tenant), candidateId]
      );
      return result.rowCount === 1;
    });
  }
}

async function commitActivation(
  client: pg.PoolClient,
  input: PlatformGeneratedJoinEdgeActivationInput,
  activation: PlatformGeneratedJoinEdgeActivation
): Promise<PlatformGeneratedJoinEdgeActivation> {
  for (const operation of input.commitOperations?.(activation) ?? []) {
    await applyPostgresWriteOperation(client, operation);
  }
  await client.query("commit");
  return activation;
}

function boundedLimit(value: number): number {
  return Number.isFinite(value) ? Math.max(1, Math.min(1_000, Math.floor(value))) : 200;
}

function scopeParams(
  scope: PlatformGeneratedJoinEdgeScope,
  tenant: { organizationId: string; spaceId: string }
): unknown[] {
  return [tenant.organizationId, tenant.spaceId, scope.namespace, scope.projectId, scope.resourceId];
}

async function ensureHead(
  client: pg.PoolClient,
  scope: PlatformGeneratedJoinEdgeScope,
  tenant: { organizationId: string; spaceId: string }
): Promise<void> {
  await client.query(
    `insert into platform_ontology_generated_join_edge_heads (
       organization_id, space_id, namespace, project_id, resource_id
     ) values ($1, $2, $3, $4, $5) on conflict do nothing`,
    scopeParams(scope, tenant)
  );
}

async function lockHead(
  client: pg.PoolClient,
  scope: PlatformGeneratedJoinEdgeScope,
  tenant: { organizationId: string; spaceId: string }
): Promise<PlatformGeneratedJoinEdgeHead> {
  await ensureHead(client, scope, tenant);
  const result = await client.query<HeadRow>(
    `${headSelectSql()}
     where organization_id = $1 and space_id = $2 and namespace = $3
       and project_id = $4 and resource_id = $5
     for update`,
    scopeParams(scope, tenant)
  );
  return mapHead(result.rows[0]!);
}

async function lockCandidate(
  client: pg.PoolClient,
  scope: PlatformGeneratedJoinEdgeScope,
  tenant: { organizationId: string; spaceId: string },
  candidateId: string
): Promise<PlatformGeneratedJoinEdgeCandidate | null> {
  const result = await client.query<CandidateRow>(
    `select ${candidateColumns()}
     from platform_ontology_generated_join_edge_candidates
     where organization_id = $1 and space_id = $2 and namespace = $3
       and project_id = $4 and resource_id = $5 and candidate_id = $6
     for update`,
    [...scopeParams(scope, tenant), candidateId]
  );
  return result.rows[0] ? mapCandidate(result.rows[0]) : null;
}

function headSelectSql(): string {
  return "select revision, row_count, updated_at from platform_ontology_generated_join_edge_heads";
}

function candidateColumns(prefix?: string): string {
  const qualifier = prefix ? `${prefix}.` : "";
  return [
    "candidate_id", "base_revision", "status", "mutation_count", "content_digest", "created_at", "created_by",
    "sealed_at", "activated_at", "activated_by", "activated_revision"
  ].map((column) => `${qualifier}${column}`).join(", ");
}

function mapHead(row: HeadRow): PlatformGeneratedJoinEdgeHead {
  return {
    revision: Number(row.revision),
    rowCount: Number(row.row_count),
    updatedAt: iso(row.updated_at)
  };
}

function emptyHead(): PlatformGeneratedJoinEdgeHead {
  return { revision: 0, rowCount: 0, updatedAt: new Date(0).toISOString() };
}

function mapCandidate(row: CandidateRow): PlatformGeneratedJoinEdgeCandidate {
  return {
    candidateId: row.candidate_id,
    baseRevision: Number(row.base_revision),
    status: row.status,
    mutationCount: Number(row.mutation_count),
    contentDigest: row.content_digest,
    createdAt: iso(row.created_at),
    createdBy: row.created_by,
    ...(row.sealed_at ? { sealedAt: iso(row.sealed_at) } : {}),
    ...(row.activated_at ? { activatedAt: iso(row.activated_at) } : {}),
    ...(row.activated_by ? { activatedBy: row.activated_by } : {}),
    ...(row.activated_revision === null ? {} : { activatedRevision: Number(row.activated_revision) })
  };
}

function iso(value: string | Date): string {
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

function emptyDigest(): string {
  return createHash("sha256").update("generated-join-edge-candidate-v2\n").digest("hex");
}

function chainedDigest(previous: string, mutations: PlatformGeneratedJoinEdgeMutation[]): string {
  const hash = createHash("sha256");
  hash.update("generated-join-edge-candidate-v2-batch\n");
  hash.update(previous);
  hash.update("\n");
  for (const mutation of mutations) {
    hash.update(`${mutation.operation.length}:${mutation.operation}`);
    hash.update(`${mutation.fromValue.length}:${mutation.fromValue}`);
    hash.update(`${mutation.toValue.length}:${mutation.toValue}`);
    hash.update("\n");
  }
  return hash.digest("hex");
}

async function beginGuardedTransaction(client: pg.PoolClient): Promise<void> {
  await client.query("begin");
  for (const statement of writeBatchTransactionGuardStatements()) {
    await client.query(statement);
  }
}

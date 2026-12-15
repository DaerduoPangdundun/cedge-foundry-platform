import { isDeepStrictEqual } from "node:util";
import pg from "pg";
import { appendPostgresTransaction } from "../platform_persistence_postgres_append.js";
import type { PlatformPersistenceTransaction } from "../../platform_persistence_primitives.js";
import {
  PLATFORM_DATASET_KERNEL_PRIMITIVE_TABLE_IDS,
  type PlatformDatasetKernelContractPrimitive
} from "#shared/platform-dataset-kernel";
import {
  decodeProjectionHeadCursor,
  encodeProjectionHeadCursor,
  platformDatasetKernelDatasetScopeFields,
  type PlatformDatasetKernelProjectionHead,
  type PlatformDatasetKernelProjectionHeadPage,
  type PlatformDatasetKernelProjectionHeadPageQuery,
  type PlatformDatasetKernelProjectionHeadReadQuery,
  type PlatformDatasetKernelProjectionHeadPersistence
} from "../../platform_dataset_kernel_projection_head_persistence.js";
import {
  PLATFORM_DATASET_KERNEL_PROJECTION_AREA,
  PLATFORM_DATASET_KERNEL_PROJECTION_STREAM,
  type PlatformDatasetKernelProjectionLedgerPayload,
  type PlatformDatasetKernelActiveViewInventoryItem
} from "../../platform_dataset_kernel_projection_model.js";
import { platformTenantScope } from "../../../../platform/tenancy/platform_tenant_scope.js";
import { queryPostgresTenant } from "../platform_persistence_postgres_tenant.js";

interface ProjectionHeadRow {
  transaction_seq: string | number;
  ledger_transaction_id: string;
  dataset: PlatformDatasetKernelProjectionHead["dataset"];
  provider: PlatformDatasetKernelProjectionHead["provider"];
  dataset_transaction_id: string;
  row_event_count: string | number;
  projection_status: PlatformDatasetKernelProjectionHead["projectionStatus"];
  created_at: Date | string;
  created_by: string | null;
  dataset_id: string;
  dataset_scope: string[];
}

interface PrimitiveCountRow {
  record_type: string;
  records: string | number;
}

interface ActiveViewInventoryRow {
  record_id: string;
  dataset_id: string;
  view_id: string;
  transaction_id: string | null;
  coverage: string | null;
  row_count: string | number | null;
  updated_at: Date | string;
}

export class PostgresPlatformDatasetKernelProjectionHeadPersistence
implements PlatformDatasetKernelProjectionHeadPersistence {
  constructor(private readonly pool: pg.Pool, private readonly ready: () => Promise<void>) {}

  async getLatest(query: PlatformDatasetKernelProjectionHeadReadQuery): Promise<PlatformDatasetKernelProjectionHead | null> {
    await this.ready();
    const tenant = platformTenantScope(query);
    const params: unknown[] = [tenant.organizationId, tenant.spaceId, query.namespace, query.datasetId];
    const scopeFilters = platformDatasetKernelDatasetScopeFields.flatMap((field, index) => {
      const value = query[field];
      return value ? [`and dataset_scope[${index + 1}] = $${params.push(value)}`] : [];
    });
    if (query.datasetTransactionId) {
      scopeFilters.push(`and dataset_transaction_id = $${params.push(query.datasetTransactionId)}`);
    }
    // Fence the tenant and dataset lookup before ordering by the global ledger sequence.
    const result = await queryPostgresTenant<ProjectionHeadRow>(this.pool, tenant, `
      with scoped_heads as materialized (
        select transaction_seq, ledger_transaction_id, dataset, dataset_id, dataset_scope, provider,
               dataset_transaction_id, row_event_count, projection_status, created_at, created_by
        from platform_dataset_kernel_projection_heads
        where organization_id = $1 and space_id = $2 and namespace = $3
          and dataset_id = $4
          ${scopeFilters.join("\n          ")}
      )
      select transaction_seq,
             ledger_transaction_id,
             dataset,
             dataset_id,
             provider,
             dataset_transaction_id,
             row_event_count,
             projection_status,
             created_at,
             created_by
      from scoped_heads
      order by transaction_seq desc, created_at desc, dataset_scope
      limit 1
    `, params);
    return result.rows[0] ? projectionHeadFromRow(result.rows[0]) : null;
  }

  async listLatestPage(query: PlatformDatasetKernelProjectionHeadPageQuery): Promise<PlatformDatasetKernelProjectionHeadPage> {
    await this.ready();
    const tenant = platformTenantScope(query);
    const limit = Math.max(1, Math.min(query.limit ?? 100, 500));
    const cursor = query.cursor ? decodeProjectionHeadCursor(query.cursor) : undefined;
    const params: unknown[] = [tenant.organizationId, tenant.spaceId, query.namespace, cursor?.[0] ?? query.cursorDatasetId ?? ""];
    const after = cursor
      ? `(dataset_id, dataset_scope) > ($4, $${params.push(cursor[1])}::text[])`
      : "dataset_id > $4";
    const result = await queryPostgresTenant<ProjectionHeadRow>(this.pool, tenant, `
      select transaction_seq,
             ledger_transaction_id,
             dataset,
             dataset_id,
             dataset_scope,
             provider,
             dataset_transaction_id,
             row_event_count,
             projection_status,
             created_at,
             created_by
      from platform_dataset_kernel_projection_heads
      where organization_id = $1 and space_id = $2 and namespace = $3
        and ${after}
      order by dataset_id asc, dataset_scope asc
      limit $${params.push(limit + 1)}
    `, params);
    const pageRows = result.rows.slice(0, limit);
    const last = pageRows.at(-1);
    return {
      items: pageRows.map(projectionHeadFromRow),
      ...(last && result.rows.length > limit ? { nextCursor: encodeProjectionHeadCursor(last.dataset_id, last.dataset_scope) } : {})
    };
  }

  async readPrimitiveCounts(
    query: PlatformDatasetKernelProjectionHeadPageQuery
  ): Promise<Record<PlatformDatasetKernelContractPrimitive, number>> {
    await this.ready();
    const tenant = platformTenantScope(query);
    const result = await queryPostgresTenant<PrimitiveCountRow>(this.pool, tenant, `
      select record_type, records
      from platform_record_summary
      where organization_id = $1 and space_id = $2 and namespace = $3
        and area = 'dataset-kernel'
        and record_type = any($4::text[])
    `, [tenant.organizationId, tenant.spaceId, query.namespace, Object.values(PLATFORM_DATASET_KERNEL_PRIMITIVE_TABLE_IDS)]);
    const counts = Object.fromEntries(
      Object.keys(PLATFORM_DATASET_KERNEL_PRIMITIVE_TABLE_IDS).map((primitive) => [primitive, 0])
    ) as Record<PlatformDatasetKernelContractPrimitive, number>;
    const primitiveByRecordType = new Map<string, PlatformDatasetKernelContractPrimitive>(
      Object.entries(PLATFORM_DATASET_KERNEL_PRIMITIVE_TABLE_IDS).map(([primitive, recordType]) => [
        recordType,
        primitive as PlatformDatasetKernelContractPrimitive
      ])
    );
    for (const row of result.rows) {
      const primitive = primitiveByRecordType.get(row.record_type);
      if (primitive) counts[primitive] = Number(row.records);
    }
    return counts;
  }

  async listActiveViewInventory(
    query: PlatformDatasetKernelProjectionHeadPageQuery
  ): Promise<PlatformDatasetKernelActiveViewInventoryItem[]> {
    await this.ready();
    const tenant = platformTenantScope(query);
    const limit = Math.max(1, Math.min(query.limit ?? 20, 200));
    const result = await queryPostgresTenant<ActiveViewInventoryRow>(this.pool, tenant, `
      select primitive_id as record_id,
             payload_dataset_id as dataset_id,
             payload ->> 'viewId' as view_id,
             payload_transaction_id as transaction_id,
             payload ->> 'coverage' as coverage,
             payload ->> 'rowCount' as row_count,
             updated_at
      from platform_dataset_kernel_primitives
      where organization_id = $1 and space_id = $2 and namespace = $3
        and primitive_type = $4
      order by updated_at desc, primitive_id desc
      limit $5
    `, [
      tenant.organizationId,
      tenant.spaceId,
      query.namespace,
      PLATFORM_DATASET_KERNEL_PRIMITIVE_TABLE_IDS.active_view,
      limit
    ]);
    return result.rows.map((row) => ({
      recordId: row.record_id,
      datasetId: row.dataset_id,
      viewId: row.view_id,
      ...(row.transaction_id ? { transactionId: row.transaction_id } : {}),
      ...(row.coverage === "full_snapshot" || row.coverage === "change_batch" ? { coverage: row.coverage } : {}),
      ...(row.row_count === null ? {} : { rowCount: Number(row.row_count) }),
      updatedAt: new Date(row.updated_at).toISOString()
    }));
  }
}

function projectionHeadFromRow(row: ProjectionHeadRow): PlatformDatasetKernelProjectionHead {
  return {
    dataset: row.dataset,
    datasetTransactionId: row.dataset_transaction_id,
    ledgerTransactionId: row.ledger_transaction_id,
    transactionSeq: Number(row.transaction_seq),
    provider: row.provider,
    rowEventCount: Number(row.row_event_count),
    projectionStatus: row.projection_status,
    createdAt: new Date(row.created_at).toISOString(),
    ...(row.created_by ? { createdBy: row.created_by } : {})
  };
}

type RetirementSource = Pick<ProjectionHeadRow,
  "provider" | "transaction_seq" | "dataset" | "dataset_transaction_id" | "row_event_count"
> & { payload: PlatformDatasetKernelProjectionLedgerPayload | null };

type RetirementScope = { organizationId: string; spaceId: string; namespace: string };

type ArchivedProjectEvidence = {
  reason: "project_directory_archived";
  projectId: string;
  eventId: string;
};

export function projectionRetirementTransaction(
  scope: RetirementScope,
  current: RetirementSource,
  reason: "project_resource_permanently_deleted" | "mirror_source_detached" | ArchivedProjectEvidence,
  createdAt: string
): PlatformPersistenceTransaction<PlatformDatasetKernelProjectionLedgerPayload> {
  const source = current.payload;
  const archive = typeof reason === "object" ? reason : undefined;
  const provider = archive ? current.provider
    : reason === "project_resource_permanently_deleted" ? "project_resource_files" : "data_connection_mirror";
  if (archive && (archive.reason !== "project_directory_archived" || !archive.projectId
    || current.dataset.projectId !== archive.projectId || !/^[1-9]\d*$/u.test(archive.eventId)
    || !["project_resource_files", "action_write_proposal", "logic_run_history", "marketplace_installation"].includes(provider))) {
    throw new Error("Cannot retire a projection without matching project archive evidence.");
  }
  if (!source || source.kind !== "platform_dataset_kernel_write_projection_ledger_entry"
    || source.projectionStatus !== "ready" || source.provider !== provider || current.provider !== provider
    || !isDeepStrictEqual(source.dataset, current.dataset)
    || source.transaction?.transactionId !== current.dataset_transaction_id
    || source.rowEventCount !== Number(current.row_event_count)
    || !/^[1-9]\d*$/u.test(String(current.transaction_seq))) {
    throw new Error("Cannot retire a projection without matching ledger evidence.");
  }
  // Retain the original dataset transaction and its proofs. Only the ledger
  // sequence advances. Do not duplicate an embedded legacy projection.
  const { writeProjection: _legacy, ...proof } = source;
  return {
    organizationId: scope.organizationId, spaceId: scope.spaceId, namespace: scope.namespace,
    area: PLATFORM_DATASET_KERNEL_PROJECTION_AREA,
    stream: PLATFORM_DATASET_KERNEL_PROJECTION_STREAM,
    transactionId: `dataset-kernel:retire:${current.transaction_seq}`,
    transactionType: "UPDATE",
    subjectId: `${provider}:${source.dataset.datasetId}`,
    createdAt,
    createdBy: "system:dataset-kernel",
    payload: {
      ...proof, projectionStatus: "blocked", blockers: [typeof reason === "string" ? reason : reason.reason],
      ...(archive ? { projectArchiveEventId: archive.eventId } : {})
    }
  };
}

// Called under the project resource and file locks, before removing manifests.
// The append atomically advances the scoped head through the normal ledger path.
export async function retirePostgresProjectFileProjections(
  client: pg.PoolClient,
  scope: RetirementScope & { projectId: string; resourceId: string }
): Promise<void> {
  const { organizationId, spaceId, namespace, projectId, resourceId } = scope;
  const { rows } = await client.query<RetirementSource>(
    `select h.provider, h.transaction_seq, h.dataset, h.dataset_transaction_id, h.row_event_count, ledger.payload
       from platform_dataset_kernel_projection_heads h
       left join lateral (
         select r.payload from platform_transaction_records r
          where r.organization_id = h.organization_id and r.space_id = h.space_id and r.namespace = h.namespace
            and r.area = $6 and r.stream = $7 and r.transaction_seq = h.transaction_seq
            and r.created_at = h.created_at and r.transaction_id = h.ledger_transaction_id
          limit 1
       ) ledger on true
      where h.organization_id = $1 and h.space_id = $2 and h.namespace = $3
        and h.dataset ->> 'projectId' = $4 and h.dataset ->> 'resourceId' = $5
        and h.provider = 'project_resource_files' and h.projection_status = 'ready'
      order by h.dataset_id, h.dataset_scope for update of h`,
    [organizationId, spaceId, namespace, projectId, resourceId,
      PLATFORM_DATASET_KERNEL_PROJECTION_AREA, PLATFORM_DATASET_KERNEL_PROJECTION_STREAM]
  );
  const createdAt = new Date().toISOString();
  for (const row of rows) {
    const transaction = projectionRetirementTransaction(scope, row, "project_resource_permanently_deleted", createdAt);
    const saved = await appendPostgresTransaction(client, transaction);
    if (!saved.transactionSeq || BigInt(saved.transactionSeq) <= BigInt(row.transaction_seq)) {
      throw new Error("Projection retirement did not advance the ledger.");
    }
  }
}

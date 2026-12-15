import { createHash } from "node:crypto";
import { mirrorJournalProofMatchSql } from "./foundry_platform_db_mirror_journal.mjs";

export { mirrorJournalProofMatchSql };

export const mirrorGenerationKeyColumns = Object.freeze([
  "organization_id", "space_id", "namespace", "mirror_id", "generation_id"
]);

export const retentionMirrorDependents = Object.freeze([
  Object.freeze({ kind: "rows", table: "platform_data_connection_mirror_generation_rows", idColumn: "row_id" }),
  Object.freeze({ kind: "events", table: "platform_data_connection_mirror_generation_events", idColumn: "event_id" })
]);

export function isRetentionMirrorGenerationFamily(familyId) {
  return familyId === "data-connection-mirror-incomplete-generations"
    || familyId === "data-connection-mirror-retired-generations";
}

export function retentionMirrorParentRowJsonSql(rowJson) {
  return `(${rowJson} - 'row_provenance_default')`;
}

export function releaseDiscardedMirrorStagingProofCtes(schemaName) {
  if (schemaName !== undefined && (typeof schemaName !== "string" || !/^[a-z_][a-z0-9_]*$/i.test(schemaName))) {
    throw new Error("Invalid Mirror retention schema.");
  }
  const schema = schemaName === undefined ? "" : `"${schemaName}".`;
  const generations = `${schema}platform_data_connection_mirror_generations`;
  const generationEvents = `${schema}platform_data_connection_mirror_generation_events`;
  const primitives = `${schema}platform_dataset_kernel_primitives`;
  const mirrorScope = mirrorGenerationKeyColumns.slice(0, -1).join(", ");
  // The journal rows remain visible to the statement snapshot while their parents cascade.
  // Only a parent actually deleted in this statement can release its staged proofs.
  return `, retained_generation_keys as materialized (
    select ${mirrorGenerationKeyColumns.join(", ")}
    from ${generations} retained
    join (select distinct ${mirrorScope} from deleted_generations) affected using (${mirrorScope})
    where not exists (
      select 1 from deleted_generations removed
      where (${mirrorGenerationKeyColumns.map(column => `removed.${column}`).join(", ")}) =
            (${mirrorGenerationKeyColumns.map(column => `retained.${column}`).join(", ")})
    )
  ), released_proofs as materialized (
    select distinct proof.proof_table, proof.proof_row
    from deleted_generations
    join ${generationEvents} source_event using (${mirrorGenerationKeyColumns.join(", ")})
    cross join lateral (
      select candidate.*, candidate.tableoid as proof_table, candidate.ctid as proof_row
      from ${primitives} candidate
      where (candidate.organization_id, candidate.space_id, candidate.namespace) =
            (source_event.organization_id, source_event.space_id, source_event.namespace)
        and candidate.primitive_type = 'platform_storage_kernel.primitive.row_event'
        and candidate.primitive_id = 'platform_storage_kernel.primitive.row_event:' || source_event.event_id
      limit 1
    ) proof
    where deleted_generations.status in ('staging', 'sealed', 'aborted')
      and proof.payload_transaction_id = source_event.run_id
      and ${mirrorJournalProofMatchSql}
      and not exists (
        select 1 from retained_generation_keys retained
        where (retained.organization_id, retained.space_id, retained.namespace, retained.mirror_id) =
              (source_event.organization_id, source_event.space_id, source_event.namespace,
               source_event.mirror_id)
          and exists (
            select 1 from ${generationEvents} retained_event
            where (retained_event.organization_id, retained_event.space_id, retained_event.namespace,
                   retained_event.mirror_id, retained_event.generation_id, retained_event.event_id) =
                  (retained.organization_id, retained.space_id, retained.namespace, retained.mirror_id,
                   retained.generation_id, source_event.event_id)
          )
      )
  ), deleted_proofs as (
    delete from ${primitives} proof
    using released_proofs released
    where proof.tableoid = released.proof_table and proof.ctid = released.proof_row
    returning proof.organization_id, proof.space_id, proof.namespace, proof.primitive_type
  )`;
}

export const updateDatasetKernelSummaryAfterDelete = `, removed_counts as (
  select organization_id, space_id, namespace, primitive_type, count(*) as total
  from deleted_proofs
  group by organization_id, space_id, namespace, primitive_type
), summary_update as (
  update platform_record_summary summary
  set records = greatest(0, summary.records - removed.total), refreshed_at = now()
  from removed_counts removed
  where (summary.organization_id, summary.space_id, summary.namespace, summary.record_type) =
        (removed.organization_id, removed.space_id, removed.namespace, removed.primitive_type)
    and summary.area = 'dataset-kernel'
)`;

export function retentionMirrorParentParameters(keys) {
  return JSON.stringify(keys.map(({ ordinal, row_key }) => ({ ...row_key, ordinal })));
}

function retentionMirrorParentSource(columns) {
  return `jsonb_to_recordset($1::jsonb) as parents(ordinal integer, ${columns.map(column => `${column} text`).join(", ")})`;
}

export function retentionMirrorDependentSelectSql(dependent, schemaName, { includeRowJson = false } = {}) {
  if (!retentionMirrorDependents.includes(dependent) || typeof schemaName !== "string"
    || !/^[a-z_][a-z0-9_]*$/i.test(schemaName)) {
    throw new Error("Invalid Mirror retention dependent table or schema.");
  }
  const columns = mirrorGenerationKeyColumns;
  const isGenerationRows = dependent.kind === "rows";
  // An unresolved shared payload leaves both the image and its hash SQL NULL.
  const rowJson = isGenerationRows
    ? `(case when child.row_payload is null and payload_event.payload is null then null
             else (to_jsonb(child) - 'payload_event_id')
               || case when child.provenance is null then jsonb_build_object('provenance', inherited.provenance)
                       else '{}'::jsonb end
               || case when child.row_payload is null then jsonb_build_object('row_payload', payload_event.payload)
                       else '{}'::jsonb end
        end)::text`
    : "(to_jsonb(child) - 'row_payload_canonical')::text";
  // The lateral lookups skip inline values. Read the storage-only columns
  // through JSONB so the same query works before migrations 97 and 98.
  const rowStorageJoins = isGenerationRows
    ? `
          left join lateral (
            select to_jsonb(generation)->'row_provenance_default' as provenance
            from "${schemaName}"."platform_data_connection_mirror_generations" generation
            where child.provenance is null
              and ${columns.map(column => `generation.${column} = child.${column}`).join("\n              and ")}
            limit 1
          ) inherited on true
          left join lateral (
            select event.event_payload -> 'payload' as payload
            from "${schemaName}"."platform_data_connection_mirror_generation_events" event
            where child.row_payload is null
              and event.event_id = to_jsonb(child) ->> 'payload_event_id'
              and event.row_id = child.row_id
              and event.event_digest = child.row_digest
              and event.content_digest = child.content_digest
              and event.operation = 'upsert' and event.deleted_at is null
              and to_jsonb(event) -> 'row_payload_canonical' = 'true'::jsonb
              and jsonb_typeof(event.event_payload -> 'payload') = 'object'
              and ${columns.map(column => `event.${column} = child.${column}`).join("\n              and ")}
            limit 1
          ) payload_event on true`
    : "";
  return `select parents.ordinal as parent_ordinal,
                 ${includeRowJson ? `${rowJson} as row_json,\n                 ` : ""}
                 encode(sha256(convert_to(${rowJson}, 'UTF8')), 'hex') as row_sha256
          from ${retentionMirrorParentSource(columns)}
          join "${schemaName}"."${dependent.table}" child using (${columns.join(", ")})${rowStorageJoins}
          order by parents.ordinal, child.${dependent.idColumn} collate "C"`;
}

export function retentionMirrorScopeLockSql() {
  const columns = mirrorGenerationKeyColumns.slice(0, -1);
  return `with parents as materialized (
            select ordinal, hashtextextended(concat_ws(chr(31),
              ${columns.map(column => `row_key ->> '${column}'`).join(", ")}), 0) as lock_key
            from jsonb_to_recordset($1::jsonb) as archive(ordinal integer, row_key jsonb)
          ),
          lock_keys as materialized (
            select distinct lock_key from parents
          ), locked_scopes as materialized (
            select lock_key, pg_try_advisory_xact_lock(lock_key) as acquired
            from lock_keys
          )
          select parents.ordinal
          from parents
          join locked_scopes using (lock_key)
          where locked_scopes.acquired`;
}

export function addRetentionMirrorDependentDigest(digests, ordinal, rowSha256) {
  if (rowSha256 === null) {
    throw new Error(`Mirror retention could not resolve a shared payload for archive parent ${ordinal}.`);
  }
  let digest = digests.get(ordinal);
  if (!digest) {
    digest = { count: 0, hash: createHash("sha256") };
    digests.set(ordinal, digest);
  }
  digest.count++;
  digest.hash.update(rowSha256, "ascii");
}

export function finishRetentionMirrorDependentDigests(digests) {
  return new Map([...digests].map(([ordinal, { count, hash }]) => [ordinal, `${count}:${hash.digest("hex")}`]));
}

export const objectIndexStorageWatchTables = [
  ["platform_object_index_snapshots", "object index immutable snapshot metadata"],
  ["platform_object_index_snapshot_object_refs", "narrow logical-to-physical object snapshot references"],
  ["platform_object_index_link_endpoint_refs", "retained links' physical object endpoints"],
  ["platform_indexed_objects", "object index projected object rows"],
  ["platform_object_providers", "object index projected provider rows"],
  ["platform_object_links", "object index projected link rows"],
  ["platform_active_indexed_objects", "bounded active object routing locators"],
  ["platform_active_object_providers", "bounded active provider routing locators"],
  ["platform_active_object_links", "bounded active link routing locators"],
  ["platform_materialization_jobs", "materialization queue and compaction backlog"]
].map(([table, purpose]) => ({ table, area: "object-index", purpose }));

export const defaultObjectIndexDeltaHealthThresholds = {
  warnDeltaDepth: 12,
  squashDeltaDepth: 16,
  criticalDeltaDepth: 32,
  warnAmplificationRatio: 4,
  criticalAmplificationRatio: 16,
  staleCompactionSeconds: 15 * 60
};

function numberValue(value, fallback = 0) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function nullableIso(value) {
  if (!value) return undefined;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? undefined : date.toISOString();
}

function amplificationRatio(physicalRows, activeRows) {
  if (activeRows > 0) return physicalRows / activeRows;
  return physicalRows > 0 ? null : 1;
}

export function objectIndexDeltaTablesPresent(tables) {
  const required = new Set(objectIndexStorageWatchTables.map(({ table }) => table));
  for (const table of tables) {
    if (table.present) required.delete(table.table);
  }
  return required.size === 0;
}

export function normalizeObjectIndexDeltaHealth(
  row = {},
  candidateRows = [],
  thresholds = defaultObjectIndexDeltaHealthThresholds
) {
  const latestNamespaces = numberValue(row.latest_namespaces);
  const deltaNamespaces = numberValue(row.delta_namespaces);
  const maxDeltaDepth = numberValue(row.max_delta_depth);
  const warningDepthNamespaces = numberValue(row.warning_depth_namespaces);
  const squashDueNamespaces = numberValue(row.squash_due_namespaces);
  const criticalDepthNamespaces = numberValue(row.critical_depth_namespaces);
  const chainMismatchNamespaces = numberValue(row.chain_mismatch_namespaces);
  const latestTotalMismatchNamespaces = numberValue(row.latest_total_mismatch_namespaces);
  const danglingObjectLocators = numberValue(row.dangling_object_locators);
  const danglingProviderLocators = numberValue(row.dangling_provider_locators);
  const danglingLinkLocators = numberValue(row.dangling_link_locators);
  const danglingSnapshotObjectReferences = numberValue(row.dangling_snapshot_object_refs);
  const referenceCoverageMismatchNamespaces = numberValue(row.reference_coverage_mismatch_namespaces);
  const logicalReferenceRows = numberValue(row.logical_reference_rows);
  const storageSegments = numberValue(row.storage_segments);
  const orphanStorageSegments = numberValue(row.orphan_storage_segments);
  const storageSegmentsWithObjects = numberValue(row.storage_segments_with_objects);
  const unscannedStorageSegments = numberValue(row.unscanned_storage_segments);
  const staleStorageSegmentGc = numberValue(row.stale_storage_segment_gc);
  const oldestStorageSegmentGcScannedAt = nullableIso(row.oldest_storage_segment_gc_scanned_at);
  const physicalObjects = numberValue(row.physical_objects);
  const activeObjects = numberValue(row.active_objects);
  const physicalProviders = numberValue(row.physical_providers);
  const activeProviders = numberValue(row.active_providers);
  const physicalLinks = numberValue(row.physical_links);
  const activeLinks = numberValue(row.active_links);
  const objectAmplificationRatio = amplificationRatio(physicalObjects, activeObjects);
  const providerAmplificationRatio = amplificationRatio(physicalProviders, activeProviders);
  const linkAmplificationRatio = amplificationRatio(physicalLinks, activeLinks);
  const queuedCompactions = numberValue(row.queued_compactions);
  const runningCompactions = numberValue(row.running_compactions);
  const staleCompactions = numberValue(row.stale_compactions);
  const recentFailedCompactions = numberValue(row.recent_failed_compactions);
  const reasons = [];
  const criticalReasons = [];

  if (danglingObjectLocators > 0) criticalReasons.push("dangling_object_locators");
  if (danglingProviderLocators > 0) criticalReasons.push("dangling_provider_locators");
  if (danglingLinkLocators > 0) criticalReasons.push("dangling_link_locators");
  if (danglingSnapshotObjectReferences > 0) criticalReasons.push("dangling_snapshot_object_references");
  if (referenceCoverageMismatchNamespaces > 0) criticalReasons.push("snapshot_reference_coverage_mismatch");
  if (latestTotalMismatchNamespaces > 0) criticalReasons.push("latest_snapshot_total_mismatch");
  if (chainMismatchNamespaces > 0) criticalReasons.push("delta_chain_depth_mismatch");
  if (criticalDepthNamespaces > 0 || maxDeltaDepth >= thresholds.criticalDeltaDepth) {
    criticalReasons.push("delta_depth_exceeds_critical_threshold");
  } else if (squashDueNamespaces > 0 || maxDeltaDepth >= thresholds.squashDeltaDepth) {
    reasons.push("delta_squash_due");
  } else if (warningDepthNamespaces > 0 || maxDeltaDepth >= thresholds.warnDeltaDepth) {
    reasons.push("delta_depth_nears_squash_threshold");
  }

  for (const [name, ratio] of [
    ["object", objectAmplificationRatio],
    ["provider", providerAmplificationRatio],
    ["link", linkAmplificationRatio]
  ]) {
    if (ratio !== null && ratio >= thresholds.criticalAmplificationRatio) {
      criticalReasons.push(`${name}_storage_amplification_critical`);
    } else if (ratio !== null && ratio >= thresholds.warnAmplificationRatio) {
      reasons.push(`${name}_storage_amplification_high`);
    }
  }
  if (staleCompactions > 0) reasons.push("stale_object_index_compaction");
  if (recentFailedCompactions > 0) reasons.push("recent_failed_object_index_compaction");
  if (orphanStorageSegments > 0) reasons.push("orphan_object_index_storage_segments");
  if (staleStorageSegmentGc > 0) reasons.push("stale_object_index_storage_segment_gc");

  const candidates = candidateRows.map((candidate) => {
    const deltaDepth = numberValue(candidate.delta_depth);
    const totalObjects = numberValue(candidate.total_objects);
    const activeCandidateObjects = numberValue(candidate.active_objects);
    const totalLinks = numberValue(candidate.total_links);
    const activeCandidateLinks = numberValue(candidate.active_links);
    return {
      organizationId: candidate.organization_id,
      spaceId: candidate.space_id,
      namespace: candidate.namespace,
      snapshotId: candidate.snapshot_id,
      deltaDepth,
      totalObjects,
      activeObjects: activeCandidateObjects,
      totalLinks,
      activeLinks: activeCandidateLinks,
      generatedAt: nullableIso(candidate.generated_at),
      reasons: [
        ...(deltaDepth >= thresholds.squashDeltaDepth ? ["delta_squash_due"] : []),
        ...(deltaDepth >= thresholds.warnDeltaDepth && deltaDepth < thresholds.squashDeltaDepth
          ? ["delta_depth_nears_squash_threshold"] : []),
        ...(totalObjects !== activeCandidateObjects || totalLinks !== activeCandidateLinks
          ? ["latest_snapshot_total_mismatch"] : [])
      ]
    };
  });

  return {
    status: criticalReasons.length ? "critical" : reasons.length ? "attention" : "ok",
    thresholds,
    reasons: [...criticalReasons, ...reasons],
    latestNamespaces,
    deltaNamespaces,
    maxDeltaDepth,
    warningDepthNamespaces,
    squashDueNamespaces,
    criticalDepthNamespaces,
    chainMismatchNamespaces,
    latestTotalMismatchNamespaces,
    danglingObjectLocators,
    danglingProviderLocators,
    danglingLinkLocators,
    danglingSnapshotObjectReferences,
    referenceCoverageMismatchNamespaces,
    logicalReferenceRows,
    storageSegments,
    orphanStorageSegments,
    storageSegmentsWithObjects,
    unscannedStorageSegments,
    staleStorageSegmentGc,
    oldestStorageSegmentGcScannedAt,
    physicalObjects,
    activeObjects,
    objectAmplificationRatio,
    physicalProviders,
    activeProviders,
    providerAmplificationRatio,
    physicalLinks,
    activeLinks,
    linkAmplificationRatio,
    queuedCompactions,
    runningCompactions,
    staleCompactions,
    recentFailedCompactions,
    candidates
  };
}

const objectIndexDeltaHealthSummarySql = `/* object_index_delta_health_summary */
with recursive latest as (
  select organization_id, space_id, namespace, snapshot_id, parent_snapshot_id,
         delta_depth, total_objects, total_links, payload
  from platform_object_index_snapshots
  where is_latest = true
), chain as (
  select latest.organization_id, latest.space_id, latest.namespace,
         latest.snapshot_id as root_snapshot_id, latest.snapshot_id,
         latest.parent_snapshot_id, latest.delta_depth as declared_depth,
         0::integer as traversed_depth, array[latest.snapshot_id]::text[] as path,
         false as cycle
  from latest
  union all
  select chain.organization_id, chain.space_id, chain.namespace,
         chain.root_snapshot_id, parent.snapshot_id, parent.parent_snapshot_id,
         chain.declared_depth, chain.traversed_depth + 1,
         chain.path || parent.snapshot_id, parent.snapshot_id = any(chain.path)
  from chain
  join platform_object_index_snapshots parent
    on parent.organization_id = chain.organization_id
   and parent.space_id = chain.space_id
   and parent.namespace = chain.namespace
   and parent.snapshot_id = chain.parent_snapshot_id
  where chain.parent_snapshot_id is not null
    and chain.cycle = false
    and chain.traversed_depth < 65
), chain_health as (
  select organization_id, space_id, namespace, root_snapshot_id,
         max(traversed_depth)::integer as actual_depth, bool_or(cycle) as has_cycle
  from chain
  group by organization_id, space_id, namespace, root_snapshot_id
), active_object_counts as (
  select organization_id, space_id, namespace, count(*)::bigint as active_objects
  from platform_active_indexed_objects
  group by organization_id, space_id, namespace
), active_link_counts as (
  select organization_id, space_id, namespace, count(*)::bigint as active_links
  from platform_active_object_links
  group by organization_id, space_id, namespace
), logical_reference_counts as (
  select organization_id, space_id, namespace, logical_snapshot_id,
         count(*)::bigint as logical_reference_rows
  from platform_object_index_snapshot_object_refs
  group by organization_id, space_id, namespace, logical_snapshot_id
), latest_health as (
  select latest.*,
         coalesce(active_object_counts.active_objects, 0)::bigint as active_objects,
         coalesce(active_link_counts.active_links, 0)::bigint as active_links,
         coalesce(logical_reference_counts.logical_reference_rows, 0)::bigint as logical_reference_rows,
         chain_health.actual_depth, chain_health.has_cycle
  from latest
  left join active_object_counts using (organization_id, space_id, namespace)
  left join active_link_counts using (organization_id, space_id, namespace)
  left join logical_reference_counts
    on logical_reference_counts.organization_id = latest.organization_id
   and logical_reference_counts.space_id = latest.space_id
   and logical_reference_counts.namespace = latest.namespace
   and logical_reference_counts.logical_snapshot_id = latest.snapshot_id
  left join chain_health
    on chain_health.organization_id = latest.organization_id
   and chain_health.space_id = latest.space_id
   and chain_health.namespace = latest.namespace
   and chain_health.root_snapshot_id = latest.snapshot_id
), compaction_jobs as (
  select count(*) filter (where status = 'queued')::bigint as queued_compactions,
         count(*) filter (where status = 'running')::bigint as running_compactions,
         count(*) filter (
           where status in ('queued', 'running')
             and now() - coalesce(started_at, queued_at) > ($4::integer * interval '1 second')
         )::bigint as stale_compactions,
         count(*) filter (
           where status = 'failed' and updated_at >= now() - interval '24 hours'
         )::bigint as recent_failed_compactions
  from platform_materialization_jobs
  where kind = 'object_index_compaction'
), storage_segment_health as (
  select count(*)::bigint as storage_segments_with_objects,
         count(*) filter (where gc_scanned_at is null)::bigint as unscanned_storage_segments,
         count(*) filter (
           where coalesce(gc_scanned_at, indexed_at) < now() - ($4::integer * interval '1 second')
             and exists (
               select 1 from platform_indexed_objects objects
               where (objects.organization_id, objects.space_id, objects.namespace, objects.snapshot_id) =
                 (segments.organization_id, segments.space_id, segments.namespace, segments.snapshot_id)
                 and not exists (
                   select 1 from platform_object_index_snapshot_object_refs refs
                   where (refs.organization_id, refs.space_id, refs.namespace, refs.physical_snapshot_id, refs.object_key) =
                     (objects.organization_id, objects.space_id, objects.namespace, objects.snapshot_id, objects.object_key)
                 )
                 and not exists (
                   select 1 from platform_active_indexed_objects active
                   where (active.organization_id, active.space_id, active.namespace, active.snapshot_id, active.object_key) =
                     (objects.organization_id, objects.space_id, objects.namespace, objects.snapshot_id, objects.object_key)
                 )
                 and not exists (
                   select 1 from platform_object_index_link_endpoint_refs endpoint
                   where (endpoint.organization_id, endpoint.space_id, endpoint.namespace) =
                     (objects.organization_id, objects.space_id, objects.namespace)
                     and (
                       (endpoint.source_physical_snapshot_id, endpoint.source_object_key) = (objects.snapshot_id, objects.object_key)
                       or (endpoint.target_physical_snapshot_id, endpoint.target_object_key) = (objects.snapshot_id, objects.object_key)
                     )
                 )
                 and not exists (
                   select 1 from platform_object_links legacy_link
                   where segments.legacy_local_endpoints
                     and (legacy_link.organization_id, legacy_link.space_id, legacy_link.namespace, legacy_link.snapshot_id) =
                       (objects.organization_id, objects.space_id, objects.namespace, objects.snapshot_id)
                     and (
                       (legacy_link.source_object_type_id, legacy_link.source_object_id) = (objects.object_type_id, objects.object_id)
                       or (legacy_link.target_object_type_id, legacy_link.target_object_id) = (objects.object_type_id, objects.object_id)
                     )
                 )
             )
         )::bigint as stale_storage_segment_gc,
         min(gc_scanned_at) as oldest_storage_segment_gc_scanned_at
  from (
    select segments.organization_id, segments.space_id, segments.namespace, segments.snapshot_id, segments.indexed_at,
           not coalesce(segments.payload ->> 'linkEndpointReferencesCaptured' = 'true', false)
             and not coalesce(segments.payload ->> 'objectReferenceCompacted' = 'true', false)
             and not coalesce(segments.payload ->> 'linkReferenceCompacted' = 'true', false) as legacy_local_endpoints,
           case when segments.payload ? 'storageGcScannedAt'
             then (segments.payload ->> 'storageGcScannedAt')::timestamptz
           end as gc_scanned_at
    from platform_object_index_snapshots segments
    where segments.is_storage_segment = true
      and exists (
        select 1 from platform_indexed_objects objects
        where objects.organization_id = segments.organization_id
          and objects.space_id = segments.space_id
          and objects.namespace = segments.namespace
          and objects.snapshot_id = segments.snapshot_id
      )
  ) segments
)
select count(*)::bigint as latest_namespaces,
       count(*) filter (where parent_snapshot_id is not null)::bigint as delta_namespaces,
       coalesce(max(delta_depth), 0)::integer as max_delta_depth,
       count(*) filter (where delta_depth >= $1::integer)::bigint as warning_depth_namespaces,
       count(*) filter (where delta_depth >= $2::integer)::bigint as squash_due_namespaces,
       count(*) filter (where delta_depth >= $3::integer)::bigint as critical_depth_namespaces,
       count(*) filter (
         where coalesce(actual_depth, -1) <> delta_depth or coalesce(has_cycle, false)
       )::bigint as chain_mismatch_namespaces,
       count(*) filter (
         where total_objects::bigint <> active_objects or total_links::bigint <> active_links
       )::bigint as latest_total_mismatch_namespaces,
       count(*) filter (
         where payload ? 'referenceCompactedAt' and logical_reference_rows <> active_objects
       )::bigint as reference_coverage_mismatch_namespaces,
       (select count(*)::bigint from platform_object_index_snapshot_object_refs) as logical_reference_rows,
       (select count(*)::bigint from platform_object_index_snapshots where is_storage_segment = true) as storage_segments,
       max(storage_segment_health.storage_segments_with_objects)::bigint as storage_segments_with_objects,
       max(storage_segment_health.unscanned_storage_segments)::bigint as unscanned_storage_segments,
       max(storage_segment_health.stale_storage_segment_gc)::bigint as stale_storage_segment_gc,
       max(storage_segment_health.oldest_storage_segment_gc_scanned_at) as oldest_storage_segment_gc_scanned_at,
       (select count(*)::bigint
        from platform_object_index_snapshots segments
        where segments.is_storage_segment = true
          and not exists (
            select 1 from platform_object_index_snapshot_object_refs refs
            where refs.organization_id = segments.organization_id
              and refs.space_id = segments.space_id
              and refs.namespace = segments.namespace
              and refs.physical_snapshot_id = segments.snapshot_id
          )
          and not exists (
            select 1 from platform_active_indexed_objects active
            where active.organization_id = segments.organization_id
              and active.space_id = segments.space_id
              and active.namespace = segments.namespace
              and active.snapshot_id = segments.snapshot_id
          )
          and not exists (
            select 1 from platform_active_object_providers active
            where active.organization_id = segments.organization_id
              and active.space_id = segments.space_id
              and active.namespace = segments.namespace
              and active.snapshot_id = segments.snapshot_id
          )
          and not exists (
            select 1 from platform_active_object_links active
            where active.organization_id = segments.organization_id
              and active.space_id = segments.space_id
              and active.namespace = segments.namespace
              and active.snapshot_id = segments.snapshot_id
          )) as orphan_storage_segments,
       (select count(*)::bigint from platform_indexed_objects) as physical_objects,
       (select count(*)::bigint from platform_active_indexed_objects) as active_objects,
       (select count(*)::bigint from platform_object_providers) as physical_providers,
       (select count(*)::bigint from platform_active_object_providers) as active_providers,
       (select count(*)::bigint from platform_object_links) as physical_links,
       (select count(*)::bigint from platform_active_object_links) as active_links,
       (select count(*)::bigint from platform_active_indexed_objects active
        where not exists (
          select 1 from platform_indexed_objects physical
          where physical.organization_id = active.organization_id
            and physical.space_id = active.space_id
            and physical.namespace = active.namespace
            and physical.snapshot_id = active.snapshot_id
            and physical.object_key = active.object_key
        )) as dangling_object_locators,
       (select count(*)::bigint from platform_active_object_providers active
        where not exists (
          select 1 from platform_object_providers physical
          where physical.organization_id = active.organization_id
            and physical.space_id = active.space_id
            and physical.namespace = active.namespace
            and physical.snapshot_id = active.snapshot_id
            and physical.provider_id = active.provider_id
        )) as dangling_provider_locators,
       (select count(*)::bigint from platform_active_object_links active
        where not exists (
          select 1 from platform_object_links physical
          where physical.organization_id = active.organization_id
            and physical.space_id = active.space_id
            and physical.namespace = active.namespace
            and physical.snapshot_id = active.snapshot_id
            and physical.link_key = active.link_key
        )) as dangling_link_locators,
       (select count(*)::bigint from platform_object_index_snapshot_object_refs refs
        where not exists (
          select 1 from platform_object_index_snapshots logical
          where logical.organization_id = refs.organization_id
            and logical.space_id = refs.space_id
            and logical.namespace = refs.namespace
            and logical.snapshot_id = refs.logical_snapshot_id
        ) or not exists (
          select 1 from platform_indexed_objects physical
          where physical.organization_id = refs.organization_id
            and physical.space_id = refs.space_id
            and physical.namespace = refs.namespace
            and physical.snapshot_id = refs.physical_snapshot_id
            and physical.object_key = refs.object_key
        )) as dangling_snapshot_object_refs,
       max(compaction_jobs.queued_compactions)::bigint as queued_compactions,
       max(compaction_jobs.running_compactions)::bigint as running_compactions,
       max(compaction_jobs.stale_compactions)::bigint as stale_compactions,
       max(compaction_jobs.recent_failed_compactions)::bigint as recent_failed_compactions
from latest_health
cross join compaction_jobs
cross join storage_segment_health`;

const objectIndexDeltaHealthCandidatesSql = `/* object_index_delta_health_candidates */
with active_object_counts as (
  select organization_id, space_id, namespace, count(*)::bigint as active_objects
  from platform_active_indexed_objects
  group by organization_id, space_id, namespace
), active_link_counts as (
  select organization_id, space_id, namespace, count(*)::bigint as active_links
  from platform_active_object_links
  group by organization_id, space_id, namespace
)
select snapshots.organization_id, snapshots.space_id, snapshots.namespace,
       snapshots.snapshot_id, snapshots.delta_depth, snapshots.total_objects,
       coalesce(active_object_counts.active_objects, 0)::bigint as active_objects,
       snapshots.total_links,
       coalesce(active_link_counts.active_links, 0)::bigint as active_links,
       snapshots.indexed_at as generated_at
from platform_object_index_snapshots snapshots
left join active_object_counts using (organization_id, space_id, namespace)
left join active_link_counts using (organization_id, space_id, namespace)
where snapshots.is_latest = true
  and (
    snapshots.delta_depth >= $1::integer
    or snapshots.total_objects::bigint <> coalesce(active_object_counts.active_objects, 0)
    or snapshots.total_links::bigint <> coalesce(active_link_counts.active_links, 0)
  )
order by snapshots.delta_depth desc, snapshots.indexed_at asc
limit $2::integer`;

export async function loadObjectIndexDeltaHealth(
  client,
  candidateLimit,
  thresholds = defaultObjectIndexDeltaHealthThresholds
) {
  const summaryResult = await client.query(objectIndexDeltaHealthSummarySql, [
    thresholds.warnDeltaDepth,
    thresholds.squashDeltaDepth,
    thresholds.criticalDeltaDepth,
    thresholds.staleCompactionSeconds
  ]);
  const candidatesResult = await client.query(objectIndexDeltaHealthCandidatesSql, [
    thresholds.warnDeltaDepth,
    candidateLimit
  ]);
  return normalizeObjectIndexDeltaHealth(summaryResult.rows[0], candidatesResult.rows, thresholds);
}

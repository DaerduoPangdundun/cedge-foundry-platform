export const dataConnectionStorageLifecycleContract = Object.freeze([
  currentState("platform_data_connection_connector_agents", "one mutable row per connector-agent identity"),
  directRetention("platform_data_connection_writeback_proposals", "data-connection-writeback-terminal-proposals"),
  currentState("platform_data_connection_sync_schedules", "one mutable row per schedule identity"),
  currentState("platform_data_connection_source_mirrors", "current mirror configuration and ownership"),
  currentState("platform_data_connection_source_mirror_checkpoints", "current source checkpoint per mirror"),
  directRetention("platform_data_connection_mirror_schema_snapshots", "data-connection-mirror-schema-snapshots"),
  directRetention("platform_data_connection_mirror_schema_reviews", "data-connection-mirror-schema-reviews"),
  retiredSchema("platform_data_connection_mirrored_dataset_row_event_refs"),
  retiredSchema("platform_data_connection_mirrored_dataset_row_events"),
  retiredSchema("platform_data_connection_mirrored_dataset_rows"),
  retiredSchema("platform_data_connection_mirrored_dataset_row_tombstones"),
  directRetention("platform_data_connection_source_accesses", "data-connection-stale-source-accesses"),
  directRetention("platform_data_connection_source_mirror_alerts", "data-connection-source-mirror-resolved-alerts"),
  directRetention("platform_data_connection_source_mirror_alert_events", "data-connection-source-mirror-alert-events"),
  currentState("platform_data_connection_source_mirror_alert_subscriptions", "one mutable subscription per user and source"),
  directRetention("platform_data_connection_source_mirror_alert_notifications", "data-connection-source-mirror-alert-notifications"),
  directRetention("platform_data_connection_stream_alerts", "data-connection-stream-resolved-alerts"),
  directRetention("platform_data_connection_stream_alert_events", "data-connection-stream-alert-events"),
  currentState("platform_data_connection_stream_alert_subscriptions", "one mutable subscription per user and stream"),
  directRetention("platform_data_connection_stream_alert_notifications", "data-connection-stream-alert-notifications"),
  currentState("platform_data_connection_stream_definitions", "current stream configuration and ownership"),
  directRetention("platform_data_connection_stream_records", "data-connection-stream-records"),
  currentState("platform_data_connection_stream_checkpoints", "current committed checkpoint per stream partition"),
  referenceGuardedManifest(
    "platform_data_connection_stream_archives",
    "platform_data_connection_stream_records",
    "platform_dc_stream_records_archive_fk"
  ),
  directRetention("platform_data_connection_mirror_generations", [
    "data-connection-mirror-incomplete-generations",
    "data-connection-mirror-retired-generations"
  ]),
  cascadeOwned(
    "platform_data_connection_mirror_generation_rows",
    "platform_data_connection_mirror_generations",
    "platform_dc_mirror_generation_rows_generation_fk"
  ),
  cascadeOwned(
    "platform_data_connection_mirror_generation_events",
    "platform_data_connection_mirror_generations",
    "platform_dc_mirror_generation_events_generation_fk"
  ),
  currentState("platform_data_connection_mirror_heads", "single active immutable generation pointer per mirror")
]);

function currentState(table, reason) {
  return Object.freeze({ table, lifecycle: "current_state", reason });
}

function directRetention(table, familyIds) {
  return Object.freeze({
    table,
    lifecycle: "direct_retention",
    familyIds: Object.freeze(Array.isArray(familyIds) ? [...familyIds] : [familyIds])
  });
}

function cascadeOwned(table, parentTable, constraintName) {
  return Object.freeze({ table, lifecycle: "cascade_owned", parentTable, constraintName });
}

function referenceGuardedManifest(table, referenceTable, constraintName) {
  return Object.freeze({ table, lifecycle: "reference_guarded_manifest", referenceTable, constraintName });
}

function retiredSchema(table) {
  return Object.freeze({ table, lifecycle: "retired_schema" });
}

export function validateDataConnectionStorageLifecycleContract(input) {
  const declaredTables = new Set(input.declaredTables ?? []);
  const droppedTables = new Set(input.droppedTables ?? []);
  const retentionFamilies = new Map((input.retentionFamilies ?? []).map((family) => [family.id, family]));
  const schemaSql = String(input.schemaSql ?? "").toLowerCase();
  const errors = [];
  const seen = new Set();

  for (const entry of dataConnectionStorageLifecycleContract) {
    if (seen.has(entry.table)) errors.push(`duplicate lifecycle classification: ${entry.table}`);
    seen.add(entry.table);
    if (!declaredTables.has(entry.table)) errors.push(`classified table is not declared: ${entry.table}`);

    if (entry.lifecycle === "direct_retention") {
      for (const familyId of entry.familyIds) {
        const family = retentionFamilies.get(familyId);
        if (!family) errors.push(`retention family is missing: ${familyId}`);
        else if (family.table !== entry.table) {
          errors.push(`retention family ${familyId} targets ${family.table}, expected ${entry.table}`);
        }
      }
    } else if (entry.lifecycle === "cascade_owned") {
      requireSqlEvidence(schemaSql, entry.constraintName, errors);
      requireSqlEvidence(schemaSql, `references ${entry.parentTable}`, errors);
      requireSqlEvidence(schemaSql, "on delete cascade", errors, entry.constraintName);
    } else if (entry.lifecycle === "reference_guarded_manifest") {
      requireSqlEvidence(schemaSql, entry.constraintName, errors);
      requireSqlEvidence(schemaSql, `references ${entry.table}`, errors);
      requireSqlEvidence(schemaSql, "on delete restrict", errors, entry.constraintName);
    } else if (entry.lifecycle === "retired_schema" && !droppedTables.has(entry.table)) {
      errors.push(`retired table is not dropped by the final baseline: ${entry.table}`);
    }
  }

  for (const table of declaredTables) {
    if (!seen.has(table)) errors.push(`unclassified Data Connection table: ${table}`);
  }
  const classifiedFamilyIds = new Set(
    dataConnectionStorageLifecycleContract.flatMap((entry) =>
      entry.lifecycle === "direct_retention" ? entry.familyIds : []
    )
  );
  for (const family of retentionFamilies.values()) {
    if (
      family.area === "data-connection"
      && family.table.startsWith("platform_data_connection_")
      && !classifiedFamilyIds.has(family.id)
    ) {
      errors.push(`Data Connection retention family is not lifecycle-classified: ${family.id}`);
    }
  }
  return errors;
}

function requireSqlEvidence(schemaSql, token, errors, context) {
  if (!schemaSql.includes(token.toLowerCase())) {
    errors.push(`schema lifecycle evidence is missing${context ? ` for ${context}` : ""}: ${token}`);
  }
}

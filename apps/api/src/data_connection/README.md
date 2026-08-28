# Data Connection API Modules

This directory is organized by responsibility:

- `agents/`: connector agent registration and heartbeat registry.
- `catalog/`: source type catalog definitions and public-safe connector metadata helpers.
- `config/`: runtime config loading, overlays, validation, and patch models.
- `connectors/`: built-in connector adapters, connector service transport, and vendor implementations.
- `credentials/`: source-scoped credential metadata, platform secret-store rotation, and credential readiness responses.
- `manufacturing_seed/`: local manufacturing demo connector and object materialization.
- `operations/`: operation planning and connector-backed operation execution use cases.
- `registry/`: registry assembly from config and connector catalogs.
- `resources/`: project resource projections for discovered data connection sources.
- `routes/`: HTTP-independent route controller and response model shaping.
- `scope/`: project scope normalization and registry/run/operation filtering.
- `storage/`: persistence contracts, storage paths, and persistence-backed stores.
- `sync/`: sync planning, explicit sync schedule drain use cases, lineage, health records, source snapshots, and schema/preview fallback logic.
- `writeback/`: governed writeback execution, proposal storage, and projection worker.

Keep `service_contract.ts` at the root as the public service boundary used by platform runtime wiring.

Recurring syncs are modeled as persisted Data Connection records rather than
hidden process timers. The public service exposes schedule list/upsert/drain
methods, `storage/sync_schedule_store.ts` owns persistence under
`recordType: sync-schedule`, and `sync/schedules.ts` drains due schedules by
calling the same connector-backed `runSyncs` path used by manual sync runs.

Source mirrors are modeled as worker-owned runtime records rather than UI-only
status. The public service exposes source mirror list, source mirror run list,
source mirror run recording, and source mirror checkpoint drain methods.
`storage/source_mirror_store.ts` owns the atomic persistence contract: a
worker-submitted run updates the current source mirror row, appends durable
partitioned run history, and records a Data Connection audit event. This is the
control-plane ingress for mirror-first connectors. Non-dry-run connector syncs
also project completed sync artifacts through `sync/mirror_projection.ts`, so a
successful connector-backed sync can record the mirror run and mirrored source
rows without a separate manual API write. `sync/source_mirror_worker.ts` is the
first explicit worker ingress over that state: it drains due or replay-required
source mirror checkpoints by resolving the matching registry sync and running
the same non-dry-run connector sync path. Mirror runs also carry schema
governance metadata: schema digest, field fingerprint, artifact ids, run/source
lineage, publication mode, review state, and evidence. Changed schema
fingerprints create deterministic
`DataConnectionMirrorSchemaReviewRecord` rows through
`storage/mirror_schema_review_store.ts`, and the public service exposes list and
approve/reject methods so an application surface can attach directly to the
durable review queue. The list path supports project/resource isolation plus
status, change status, mirror id, source id, source instance id, and field
fingerprint filters so review queues can stay indexed as they grow.
Connector-specific file/object journals, richer schema-diff UI, background
worker scheduling, and CDC replay policy remain separate data-plane work.
When a sync mirror projection is persisted, it reads the previous current
mirror by exact `mirrorId` and records `first_seen`, `unchanged`, or `changed`
schema state with added/removed/changed field summaries. Changed schemas keep
publishing the governed projection in this development phase, but they are
marked `schema_changed_review_recommended`, persisted as pending mirror schema
reviews, and emit an audit event so an approval UI can attach to existing
evidence instead of recomputing drift.

Mirrored dataset rows are the first source-row data plane for that mirror-first
model. The public service exposes current-row listing, row-event listing, and
row-event writes. `storage/mirror_dataset_store.ts` writes source row events and
keeps the compact current-row view in the same persistence batch. Events remain
append/replay oriented, while current rows are the read path for project-scoped
datasets, search, and future ontology materialization. Connector sync artifact
projection uses the same write operation as external mirror workers, keeping
manual syncs, scheduled drains, and future worker-owned ingestion on one
mirrored-row contract. Global Search rebuilds and no-snapshot system-search
fallbacks now scan active current rows through keyset pages and emit
`data_connection_mirrored_row` documents, so mirrored source data has a governed
search projection. The core object record source also scans active mirrored rows
through the same persistence contract and materializes them as project-scoped
`PlatformObjectRecord` instances, so Object Index rebuilds can expose mirrored
source rows through governed physical reads. The mirrored-row provider is a
physical Dataset Kernel adapter, not a semantic Ontology object type. Non-dry-run
connector sync projection emits a physical datasource definition plus a
`source_mapping` definition for each artifact. It does not emit source-specific
object types or query patterns. Source-mapping records preserve mirror governance
metadata and schema fingerprints so review, diff, and explicit promotion tooling
can reason from published evidence without re-reading raw connector snapshots.

Source credentials are modeled as source-scoped platform secret references
rather than registry JSON secrets. The public service exposes
`listSourceCredentials` and `rotateSourceCredential`; `credentials/` maps
sources to `PlatformSecretPurpose: data_connection_credential`, reports
missing/configured/rotation-due/expired state, and writes rotated values through
the dedicated platform secret store. Registry and SourceInstance responses may
show secret refs and rotation metadata, but never secret material.

Saved discovered project sources are modeled as scoped registry projections.
`resources/project_source_resources.ts` maps built-in source type ids to
canonical connector source ids, then virtualizes the connector source plus its
syncs, agents, and webhooks under the project resource id. This keeps saved
project sources executable for schedule, credential, and webhook operation
flows instead of dropping connector-contributed execution surfaces after save.

Outbound webhook execution is modeled as a governed operation audit, not as
browser-owned runtime behavior. Connector catalogs may contribute a
`DataConnectionWebhook.execution` policy with JSON payload limits and rate
limits. `connectors/operation_executor.ts` validates payloads, records
`webhookDispatch` metadata, performs dry-runs by default, and only sends live
HTTP when the policy is `dispatchMode: "live"` and the operation request sets
`dryRun: false`. Generic webhook records must not include credential material;
source credential refs need a connector/runtime resolver before production live
dispatch.

`npm run foundry:data-connection:smoke:isolated` is the authenticated local
regression smoke for the productized flow: save-discovered project sources,
sync schedule upsert/drain, credential rotation without secret echo, and webhook
dry-run audit persistence.

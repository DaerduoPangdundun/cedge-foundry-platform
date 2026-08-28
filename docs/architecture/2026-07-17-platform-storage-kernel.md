# Platform Storage Kernel Convergence

## Decision

Foundry Platform converges on three stable write kernels, one shared event ledger, and rebuildable read projections:

1. The resource kernel owns governed platform configuration, drafts, registries, applications, and project assets.
2. The object kernel owns ontology-driven objects, links, versions, and object sets.
3. The execution kernel owns runs, jobs, attempts, leases, idempotency, and outbox delivery.
4. `platform_events` remains the immutable cross-kernel event ledger.
5. Search, summaries, graphs, and query-specific shapes are projections and never become a second source of truth.

Adding a business type is a catalog write, not a schema change. A dedicated PostgreSQL table requires evidence that at least one of these conditions is true:

- transactional queue claims require indexed `for update skip locked` semantics;
- a high-cardinality query misses its SLO after the generic kernel has appropriate indexes and bounded pagination;
- the data needs independent retention, partitioning, encryption, or row-security behavior;
- relational constraints cannot be expressed safely by the kernel contract;
- the table is an explicitly rebuildable projection with a named source stream and checkpoint.

## Resource kernel

The canonical resource tables are:

- `platform_resource_kinds`: governed kind catalog and schema version;
- `platform_resources`: current resource head with explicit tenant/project/query columns and JSONB body;
- `platform_resource_versions`: immutable version history;
- `platform_resource_relations`: typed resource relationships.

Kind identifiers use dotted, governed names such as `platform.aip-control.settings` and `ontology.source-mapping`. Schema evolution increments `current_schema_version`; it does not edit a SQL CHECK list.

## Migration order

| Wave | Domains | Result |
| --- | --- | --- |
| 1 | AIP Control settings, Memory settings, model resource registry, SQL Studio workspace state | Remove singleton/config tables after parity verification |
| 2 | Workshop drafts/apps, application workbench, Foundry Config drafts/workspace | Consolidate low-volume project resources and version history |
| 3 | Agent/Logic/Data Connection/Simulation runs | Move canonical run state to the execution kernel and terminal history to shared partitions |
| 4 | Asset Graph, Workflow Lineage, global search and summaries | Retain only rebuildable projections with checkpoints |
| 5 | Legacy generic records/key-values and duplicated project-resource tables | Remove superseded primitives after inventory reaches zero readers/writers |

Authentication, sessions, secrets, file manifests/blob references, and active lease queues remain dedicated until their invariants have equivalent kernel support and measured query plans.

## Current first cut

The first cut introduces the resource-kind catalog and resource/version/relation storage, including bounded keyset reads for resource heads, immutable versions, typed inbound/outbound relations, and a shared bulk-upsert path. AIP Control settings, Memory settings, the model resource registry, project-scoped SQL Studio workspace state, and Application Workbench apps are the first production readers and writers moved to this kernel. Guarded convergence modules copy any legacy state into governed resource heads and immutable version history, verify that no legacy row is newer or divergent, and then remove all five old singleton/config tables. Clean rebuilds never create those legacy tables.

## Execution-kernel checkpoint

The execution kernel now owns Logic runs/evaluations, Agent runs/harness runs, four Data Connection execution kinds (operation, sync run, sync snapshot, and source-mirror run), and Simulation runs. Data Connection keeps only true current state, queue/checkpoint state, schema evidence, and rebuildable mirrored-row projections in dedicated domain tables.

Migration module 74 stages every legacy Data Connection execution row, registers its governed kind, writes canonical execution heads/attempts/refs, verifies identity, correlation, body, status, timestamps, and attempt parity, and only then drops the eight legacy parent/ref tables (including their child partitions). Clean baselines never create those tables. Project/resource cursor reads use shared started/finished indexes; optional connector attributes use the shared metadata GIN index. Retention, conflict-key, storage, partition, purge, scale, and query-plan tools all address the shared execution family rather than reconstructing the removed table taxonomy.

Migration module 75 classifies Simulation storage instead of flattening every table. The canonical run lifecycle now lives in `platform_executions` as governed kind `platform.simulation.run`. `platform_simulation_run_cursors` is a deliberately small rebuildable projection containing only execution identity, scenario identity, clock mode, current tick, and update time; it is the row locked by tick commits so concurrent advancement has one atomic fence without duplicating the execution body or status.

Simulation scenarios remain domain resource definitions. Ticks, action intents, events, metrics, and object-state history remain the immutable deterministic ledger/evidence needed for replay and inspection; current object state is a rebuildable projection over that ledger. Worker jobs/results, output replay, retry state, and scheduler state remain dedicated because their lease, claim, idempotency, or coordination invariants meet the dedicated-table criteria above. The removed `platform_simulation_runs` table was the only duplicate lifecycle authority.

Module 75 stages and migrates non-empty legacy runs into execution heads, refs, attempts, and cursor rows; verifies body, status, timestamps, attempt, and cursor parity; rewires tick and object-state foreign keys to the cursor; and only then drops the legacy run table. It is idempotent, and clean baselines never create the legacy table. Verification includes a non-empty upgrade fixture with retained tick/object-state rows and rewired foreign keys, a clean manifest baseline, strict schema/index/query-plan checks, PostgreSQL integration tests, TypeScript, and architecture gates.

Migration module 76 moves terminal AI Scenario results from `platform_ai_scenario_runs` to governed execution kind `platform.ai.scenario-run`. The domain has no queue, lease, claim, or retry state, so no companion table is retained. Project-only scenario history exposed a reusable kernel index gap; `platform_executions_project_kind_started_idx` now serves that bounded history shape for every execution kind. A non-empty idempotent upgrade proof preserves the complete body plus head/ref/attempt identity, and the clean baseline never creates the legacy table.

Migration module 77 moves Code analysis builds from `platform_code_builds` to governed execution kind `platform.code.build`. The current production path performs repository analysis synchronously and persists a terminal `succeeded` or `failed` result; it owns no claim, lease, or retry queue. Repository history uses the shared execution correlation/start-time index, while the complete build report remains the execution body. Non-empty migration and repeated execution preserve the head/ref/attempt contract before removing the legacy table.

Migration module 78 moves Model Studio training lifecycle mirrors from `platform_model_studio_training_jobs` to governed execution kind `platform.model-studio.training-job`. The external worker remains authoritative for submission and runtime progress; PostgreSQL owns the governed local mirror but no worker claim or lease. Non-terminal rows keep `finished_at` null, terminal statuses set it to the latest runtime update, and public cursors continue to expose raw training job ids rather than execution-id prefixes. A non-empty running-job upgrade proves body/head/ref/attempt parity and idempotency before the legacy table is removed.

## Notepad AI checkpoint

Notepad AI jobs, sessions/messages, and audit records remain dedicated. Jobs have queue, cancellation, retry, lease, and claim invariants; session messages and audit records are ordered append histories with independent retention and pagination. Module 79 migrates their exact legacy generic-record tuples into typed tables, verifies parity, removes only those tuples from `platform_records`, and is repeatable. This is deliberate specialization, not a parallel resource authority.

## Project-resource checkpoint

Project resources now have one canonical owner: `platform_resources` under governed kind `platform.project-resource`. Public resource ids remain stable while the kernel uses collision-safe ids of the form `project-resource/<projectId>/<resourceId>`. Immutable revisions live in `platform_resource_versions`.

`platform_project_resource_search_projection` contains only tenant/project identity, public and kernel ids, resource type, status, normalized search text, and update time. It is explicitly rebuildable and never owns the resource payload. `platform_project_resource_read_model` is a read-only join to the canonical body. Project-resource file manifests, branches, transactions, blob references, and active file views remain dedicated because they have independent version, retention, and compaction invariants.

The convergence module stages non-empty legacy rows, writes and verifies the canonical head/version plus search projection, removes matching generic-record duplicates, and drops `platform_project_resources`. Clean baselines never create that table. High-cardinality verification proves the trigram projection index before joining canonical bodies, and the rollback-scoped probe leaves no fixture rows.

## Generic primitive checkpoint

PostgreSQL no longer exposes `platform_records` or `platform_key_values` as open-ended business storage. Dataset Kernel active views, transaction proofs, row events, repair lifecycle records, and external references share the explicitly governed `platform_dataset_kernel_primitives` table because they have one primitive contract and the same tenant/type/cursor access shape. Its record-shaped service surface accepts only `area = dataset-kernel`.

Materialization failure review state is governed kind `platform.materialization.failure-review` in Resource Kernel; its transition audit remains in `platform_events`. Generic key-values had no production callers or live rows and were removed together with their summary table. The convergence blocks rather than drops if it encounters an unclassified generic record or any key-value row, so unknown data cannot be silently discarded.

## State-machine hardening checkpoint

Module 86 turns governed-write Outbox delivery into an explicit concurrent state machine. Eligible rows are claimed atomically with `for update skip locked`; the claim records worker ownership, a unique lease token, claim/expiry timestamps, and a monotonically increasing fence. Completion and retry persistence must match both token and fence, so an expired worker cannot overwrite a newer executor. Ordinary proposal upserts cannot replace a live claim.

Module 87 removes the duplicated `platform_auth_users.groups[]` authority after validating and backfilling every legacy membership. `platform_auth_user_group_memberships` is now canonical, public user reads aggregate that relation into the compatibility `groups` shape, and user plus membership writes commit in one tenant transaction.

Retention is an archive-authorized state transition, not an age-only delete. Manifest v2 records complete bounded JSONL exports with byte length and SHA-256. Apply mode refuses deletion unless the manifest, cutoff, family/table identity, file hash, and every current row image match. Partitioned deletes identify physical rows by `(tableoid, ctid)`, never by `ctid` alone. The rollback-scoped archive probe covers all 11 non-core families, including support-contact PII: it inserts 22 rows, exports and verifies 22, exercises exact-row deletion of 22, rolls back, and proves zero residual rows.

Operational authority follows least privilege. The API runtime role remains non-owner, `NOBYPASSRLS`, and write-only for support contact intake. Schema, retention, archive, purge, and partition maintenance prefer the separate migration/maintenance connection rather than granting the runtime broader read or delete access.

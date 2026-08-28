# Platform Storage Daily Plan - 2026-06-27

Date: 2026-06-27

Starting checkpoint: `c8aab2e5b feat: register code repositories with dataset kernel`

## Current Read

The 2026-06-24 storage push moved the platform past a single "current view is
present" check and into a database-style proof boundary. DatasetKernel governed
reads now fail closed on transaction identity, commit status, temporal cursors,
active-view cursor closure, schema-governance identity, lineage identity,
row-event identity, row-event payload shape, content digests, and ledger
snapshot alignment. That means product reads are increasingly judged by whether
the database proof chain closes, not by whether a convenient materialized view
can be found.

The work after 2026-06-24 extended that proof boundary in two directions:

1. Product write paths now converge on a named DatasetKernel commit gateway.
   Major write surfaces use `commitPlatformDatasetKernelProjectionWriteBatch(...)`
   so business records, audit facts, projection primitives, publish receipts,
   and active-view confirmations can be reasoned about as one governed write.
2. StorageKernel has a database-shaped planned-read contract. Product-facing
   reads can now carry a plan, projected rows, readable columns, paging, filters,
   row/cell/page integrity, governance blockers, recommended actions, and stable
   audit digests instead of exposing raw record helpers.

The current state is therefore stronger than the 2026-06-24 checkpoint, but it
should still be treated as a progress frontier rather than a finished storage
operating system. The architecture has a real proof spine; the remaining work is
to reduce partial adoption, cleanly close the current working-tree tail, and turn
the new proof facts into operational control-plane workflows.

## Evidence Snapshot

- Current storage checkpoint is `c8aab2e5b feat: register code repositories with
  dataset kernel`.
- The latest committed storage arc after `e609971a5` includes read diagnostics,
  active-view proof requirements, committed publish receipt requirements,
  DatasetKernel-backed code repositories, and StorageKernel architecture boundary
  alignment.
- The working tree is currently dirty. Storage-relevant uncommitted files include
  Code provider changes, Data Connection mirror/resource changes, ontology
  promotion validation changes, DatasetKernel code-provider contracts, and shared
  registry/index exports.
- There are also substantial unrelated or only loosely related uncommitted
  simulation/frontend changes in the workspace. They should not be treated as
  part of the storage optimization completion state until intentionally scoped.

## 2026-06-27 Priorities

1. Close the current storage tail before adding new concepts.
   - Separate storage-relevant changes from simulation/frontend worktree noise.
   - Confirm whether the uncommitted Code, Data Connection, ontology promotion,
     and DatasetKernel registry changes are one coherent storage slice.
   - Keep the next commit focused on storage proof-chain adoption, not broad
     product behavior.
2. Treat Code Repository as the next provider-hardening slice.
   - Keep `code_repository` registered as a first-class DatasetKernel provider.
   - Confirm repository create/update/delete flows publish through the commit
     gateway and return projection receipts.
   - Confirm the shared read model emits transaction, row-event,
     schema-governance, lineage, active-view, and publish receipt facts.
3. Finish Data Connection mirror proof convergence.
   - Keep mirrored row writes behind the DatasetKernel commit gateway.
   - Preserve tenant/project/source scope on projection writes.
   - Keep governed-query diagnostics tied to the same active-view and receipt
     proof chain that inventory and repair planning use.
4. Keep StorageKernel planned reads database-shaped.
   - Keep callers on `platformStorageKernelDatabaseReadPlan(...)` and
     `platformStorageKernelDatabaseReadResult(...)`.
   - Preserve row projection, primary-key ordering, cursor paging, equality
     filters, filter index evidence, and read-contract digests.
   - Continue blocking direct public access to raw database record helpers.
5. Preserve thin-kernel architecture.
   - Avoid turning DatasetKernel or StorageKernel barrels into implementation
     modules.
   - Keep proof phases, read planning, repair routing, and product adapters in
     coarse responsibility-based files.
   - Run architecture guards after changing allowed provider surfaces or public
     exports.

## Detailed Progress Since 2026-06-24

### DatasetKernel Governed Reads

- Governed active-view reads now behave like a proof pipeline rather than a
  materialization lookup. Active-view proof, transaction proof, governance
  proof, row-event proof, ledger proof, schema-closure proof, and current-view
  proof are separated into named phases.
- Read failures are classified into typed statuses and proof steps, allowing
  inventory and repair planning to route a problem without re-parsing the
  underlying primitive records.
- Product and worker reads have been moved behind the lightweight read-planner
  facade, so callers ask for a planned governed read instead of directly
  invoking the low-level proof engine.
- Runtime inventory now carries action counts and proof-step attention reasons,
  making DatasetKernel health inspectable without requiring every caller to
  know proof internals.

### DatasetKernel Repair Loop

- Read-plan results now map to deterministic repair intents such as
  `refresh_materialization`, `repair_projection`, `repair_governance`, and
  `inspect_ledger`.
- Side-effect-free inventory can preview repair dispatch plans before execution.
- The dispatch route can enqueue eligible materialization or projection rebuild
  jobs while leaving governance and ledger problems in manual review.
- Dispatch receipts are persisted as storage-kernel audit facts, so a repair
  attempt is queryable after the HTTP response is gone.
- Manual-review dockets now group governance and ledger work by stable review
  ids, review subjects, lanes, recommended actions, provider counts, duplicate
  counts, and high-priority backlog ids.
- Review lifecycle facts support claim, close, and reopen records with transition
  policy checks, reducing the chance of orphan review state drifting away from
  actual repair receipts.

### DatasetKernel Write Convergence

- A shared commit gateway now anchors product write batches that need to commit
  business records and DatasetKernel projection facts together.
- Data Connection mirrored rows, Object Index rebuilds, Workflow Lineage
  relationship rebuilds, Asset Graph snapshots, Project Resource file writes,
  materialization worker completions, Logic and Agent history, Marketplace
  installs, Foundry Config ontology projections, ontology overlay imports, and
  Code Repository writes have all moved or started moving toward this gateway.
- Recent commits tightened publish receipt and active-view requirements so a
  write cannot be considered fully published merely because the product record
  exists.
- The current worktree continues that direction for Code Repository and Data
  Connection, but it still needs focused verification before it should be treated
  as closed.

### Code Repository Provider

- `code_repository` is now registered as a DatasetKernel provider.
- The shared code read model can produce DatasetKernel transaction and row-event
  facts for repository state.
- The Postgres code provider imports and uses
  `commitPlatformDatasetKernelProjectionWriteBatch(...)`, which puts repository
  writes on the same governed projection path as other product providers.
- This is important because ontology-as-code and repository-backed auxiliary
  resources should not remain a side channel outside the storage proof chain.
- Remaining risk: Code Repository needs focused tests proving create, update,
  delete, and read-model publication all leave the expected receipt and
  active-view evidence.

### Data Connection Provider

- Data Connection mirror projection already moved toward DatasetKernel-governed
  writes earlier in the storage arc.
- The current worktree has additional Data Connection resource, connector,
  route, and mirror projection changes. These appear related to persistent
  source resources, governed query diagnostics, and mirror projection scope.
- The important storage target is clear: mirror rows, source metadata, runtime
  diagnostics, and repair-review references should all resolve to DatasetKernel
  provider evidence instead of loose product-local state.
- Remaining risk: this area touches visible product workflows and connector
  behavior, so it needs route/service tests plus at least one UI smoke if the
  frontend Data Connection changes are intentionally part of the same slice.

### StorageKernel Planned Database Reads

- StorageKernel now exposes database read planning and planned read results as
  public contracts while keeping implementation helpers in the database access
  boundary.
- Planned reads include requested, available, missing, duplicate, and readable
  columns; record-access mode; filter-index evidence; governance contract;
  recommended action; and stable digests.
- Planned read results project column-shaped rows from readable columns, sort by
  primary key, support cursor paging, support equality filters, report
  page/row/cell integrity, and bind result digests to the root read-plan
  contract.
- The contract now catches malformed filters, duplicate filter columns,
  unsupported operators, JSON filter targets, invalid enum values, point-read
  conflicts, missing records, duplicate primary keys, missing required cells,
  invalid cell types, and invalid enum cells.
- This is the clearest sign that StorageKernel is becoming a database-style
  storage interface rather than a bag of projection records.

## Current Open Work

1. Working tree triage.
   - Decide which modified files belong to the storage slice.
   - Split or defer unrelated simulation/frontend changes.
   - Avoid committing a broad mixed workspace under a storage label.
2. Focused verification.
   - Run DatasetKernel architecture guards.
   - Run DatasetKernel contract tests for provider coverage and transaction
     projection providers.
   - Run Code provider tests after the uncommitted repository changes settle.
   - Run Data Connection route/service/mirror tests if those changes remain in
     scope.
   - Run StorageKernel database read plan/result tests if planned-read files are
     touched again.
   - Finish with typecheck and `git diff --check`.
3. Control-plane surface.
   - Inventory already exposes repair and review facts, but there is still no
     full operator workflow for claiming, inspecting, closing, and reopening
     storage repair work from a visible control-plane page.
4. Runtime evidence.
   - The architecture has strong unit and contract proof, but still needs
     longer-running evidence across real materialization workers, source syncs,
     replay, and repair dispatches.
5. Large-scale storage boundaries.
   - PostgreSQL remains the platform control-plane store.
   - External source systems remain authoritative for source rows.
   - Object-storage-backed large artifact handling, CDC/incremental sync, and
     replay are still broader platform gaps rather than solved 2026-06-27 work.

## Recommended Next Slice

Use Code Repository as the next bounded completion slice.

Done means:

- repository create, update, delete, and read-model publication use
  `commitPlatformDatasetKernelProjectionWriteBatch(...)`;
- `code_repository` appears in the DatasetKernel provider registry and provider
  coverage tests;
- shared code read-model tests prove transaction, row-event, schema-governance,
  lineage, active-view, and publish receipt facts;
- Postgres provider tests prove projection receipts are returned and duplicate
  publication semantics remain stable;
- architecture guards keep Code Repository on the provider boundary instead of
  letting it import low-level primitive writers directly.

After that, return to Data Connection mirror/resource changes as a separate
slice, because that area has a wider product surface and a higher chance of
mixing storage proof work with UX or connector behavior.

## Verification Plan

Suggested focused commands for the next storage closure pass:

```powershell
npm --prefix packages/shared test -- platform_dataset_kernel_contract/transaction_projection_providers.test.ts
npm --prefix packages/shared test -- platform_dataset_kernel_architecture/provider_runtime_product_reads.test.ts
npm --prefix packages/shared test -- platform_storage_kernel/database_read_plans.test.ts platform_storage_kernel/database_read_results.test.ts
npm --prefix apps/api test -- core/persistence/platform_dataset_kernel_commit_gateway.test.ts
npm --prefix apps/api test -- code/providers/postgres_code.test.ts
npm --prefix apps/api test -- data_connection
npm --prefix apps/api run typecheck
npm --prefix packages/shared run typecheck
git diff --check
```

Adjust the exact test command names to the package scripts that are available in
the current checkout before treating this as a release-quality verification run.

## Completion Criteria

The 2026-06-27 storage slice is complete when:

- the worktree has a storage-only commit or a clearly scoped storage change set;
- Code Repository's DatasetKernel provider path is covered by tests and
  architecture guards;
- Data Connection mirror/resource storage changes are either verified or split
  into a follow-up slice;
- StorageKernel planned-read contracts remain green;
- no public product surface is relying on raw primitive record helpers where a
  governed read plan or planned database read result should be used;
- the next daily log can start from a clean checkpoint rather than reconstructing
  state from a mixed working tree.

## Continuation Progress

### Code Repository DatasetKernel Provider

- Moved Code Repository create, update, and delete writes onto
  `commitPlatformDatasetKernelProjectionWriteBatch(...)`.
- Added `platformDatasetKernelWriteProjectionFromCodeRepositories(...)` with
  dataset transactions, row events, schema governance, lineage, active views,
  and publish receipts.
- Registered `code_repository` with DatasetKernel transaction, row-event,
  schema-governance, active-view, lineage, and read-model capabilities.
- Closed the Code Repository proof-chain blockers by carrying transaction source
  lineage and aligning commit cursors to the DatasetKernel projection commit.
- Added provider tests proving create, update, and delete return DatasetKernel
  write projections, publish receipts, and active views.

Verified with:

```powershell
npx tsx --test apps/api/src/code/providers/postgres_code.test.ts apps/api/src/routes/code.test.ts
npx tsx --test packages/shared/src/platform_dataset_kernel_contract/transaction_projection_providers.test.ts packages/shared/src/platform_dataset_kernel_contract/catalog_coverage.test.ts
npx tsx --test packages/shared/src/platform_dataset_kernel_architecture/provider_runtime_product_reads.test.ts packages/shared/src/platform_dataset_kernel_architecture/storage_facade.test.ts packages/shared/src/platform_dataset_kernel_architecture/budgets.test.ts
npm --prefix apps/api run typecheck
npm --prefix packages/shared run typecheck
```

### Data Connection Mirror And Source Resources

- Enabled Codebeamer fallback sync execution so selected tracker/project refs
  can produce sync artifacts without a live connector service.
- Projected multi-tracker Codebeamer fallback sync artifacts into mirrored
  dataset rows while preserving separate run ids.
- Scoped newly saved discovered source resource ids by project and kept legacy
  source ids updatable to avoid duplicate project resources.
- Split multi-run Data Connection mirror projection commits by run before
  publishing DatasetKernel projection evidence.
- Changed mirror schema governance field identity from artifact id to stable
  entity ref, so schema drift reviews track the semantic source table instead
  of a transient artifact label.
- Aligned Data Connection mirror transaction ids and active-view cursors in the
  DatasetKernel projection contract.
- Cleaned the remaining Data Connection Japanese and German locale debt that
  blocked the repository i18n gate. The updated wording removes retired literal
  Japanese phrasing, Japanese `ください` imperatives, and German ASCII
  transliterations in the source creation, explore sync, resource scope, and
  source deletion surfaces.

Verified with:

```powershell
npx tsx --test apps/api/src/data_connection/sync/mirror_projection.test.ts
npx tsx --test apps/api/src/data_connection/connectors/codebeamer/codebeamer_connector.test.ts apps/api/src/data_connection/connectors/service.test.ts apps/api/src/data_connection/resources/project_source_resources.test.ts apps/api/src/routes/data_connection.test.ts
npx tsx --test packages/shared/src/platform_dataset_kernel_contract/data_connection.test.ts packages/shared/src/platform_dataset_kernel_contract/transaction_projection_providers.test.ts packages/shared/src/platform_dataset_kernel_architecture/provider_runtime_product_reads.test.ts
npm run i18n:check
npm --prefix apps/api run typecheck
npm --prefix packages/shared run typecheck
```

### Repair Review External Ownership

- Added a platform-admin DatasetKernel repair review external-reference route at
  `POST /api/runtime/persistence/dataset-kernel/repairs/reviews/external-reference`.
- The route writes tenant-scoped
  `platform_storage_kernel.repair_review_external_reference` facts only for
  review ids currently present in the manual-review docket.
- The external-reference request contract now accepts only `pending`,
  `approved`, or `rejected` external statuses and requires non-empty evidence,
  preventing typo statuses or evidence-free calls from changing storage review
  routing.
- The route returns the updated repair receipt inventory immediately, allowing
  storage control-plane callers to see routing change from storage-owned review
  to external-owner wait or reconciliation.
- This closes a control-plane gap where tests and internal code could model
  external ownership but operators had no HTTP control action for recording it.

Verified with:

```powershell
npx tsx --test apps/api/src/routes/persistence_dataset_kernel_repair_review.test.ts apps/api/src/routes/persistence_dataset_kernel_repair_review_transitions.test.ts
npx tsx --test apps/api/src/core/persistence/platform_dataset_kernel_repair_review_external_reference.test.ts apps/api/src/core/persistence/platform_dataset_kernel_repair_review_lifecycle.test.ts
npx tsx --test packages/shared/src/platform_dataset_kernel_architecture/provider_runtime_product_reads.test.ts packages/shared/src/platform_dataset_kernel_architecture/budgets.test.ts
npm --prefix apps/api run typecheck
npm --prefix packages/shared run typecheck
git diff --check
```

### Control Panel Repair Queue

- Extended the existing Control Panel Persistence surface to load
  `/api/runtime/persistence/dataset-kernel` alongside persistence health and
  usage data.
- Added a small frontend model that summarizes DatasetKernel repair receipt
  inventory into operator-facing review rows, routing status, storage-owned
  review counts, external-reference counts, proof-step counts, and lifecycle
  status.
- Added claim, close, and reopen actions in the Persistence page. The buttons
  call the platform-admin repair review lifecycle route and refresh the repair
  receipt inventory from the route result, turning repair facts into a visible
  operator workflow instead of an API-only control action.
- Added a row-level external-owner handoff action. The `Wait external` button
  calls
  `POST /api/runtime/persistence/dataset-kernel/repairs/reviews/external-reference`
  with the selected namespace, review id, provider/lane subject, `pending`
  external status, and non-empty control-panel evidence so operators can move a
  storage-owned review into an externally owned wait state from the UI.
- Added repair dispatch visibility and action controls to the same surface. The
  page now shows dispatch counts, queued dispatches, manual-review dispatches,
  and dispatch action counts from the DatasetKernel repair dispatch plan, and
  can call `POST /api/runtime/persistence/dataset-kernel/repairs/dispatch`
  directly from the operator panel.
- Made the repair namespace operator-selectable instead of hard-coding the
  DatasetKernel inventory query to `foundry-platform`. The frontend model now
  normalizes blank namespaces to the default and builds the inventory URL with
  `URLSearchParams`, so namespace-specific repair queues can be inspected
  without changing code.
- Added a happy-dom UI behavior test proving the Persistence panel loads the
  default DatasetKernel repair namespace, refreshes inventory with an
  operator-entered namespace, and sends that namespace in the repair dispatch
  and external-reference request bodies.
- Kept the implementation inside the existing Persistence panel and added
  locale keys for the visible repair queue, avoiding a new navigation surface
  while still closing part of the 6/27 control-plane gap.

Verified with:

```powershell
npx vitest run --config vitest.config.ts apps/foundry-web/src/features/control-panel/panels/PersistencePanel.test.tsx apps/foundry-web/src/features/control-panel/panels/PersistencePanelModel.test.ts
npm run foundry:typecheck 2>&1 | Select-String -Pattern "PersistencePanel|control-panel.ts|persistence.ts|plugins-runtime-resources|ControlPanelResponsive"
npm run i18n:check
```

Resolved verification boundary:

```text
npm run foundry:typecheck
```

previously failed in unrelated uncommitted Simulation Resource Network tests
because scenario fixtures inferred optional `undefined` inventory keys. The
fixture helpers now declare `SimulationResourceNetworkScenario` return types,
and the full Foundry frontend typecheck passes.

```text
npm run i18n:check
```

now passes after the same 6/27 pass cleaned up the remaining Data Connection
Japanese and German locale findings.

### Persistence Diagnostics And Ontology Promotion Compatibility

- Tightened configured persistence error reporting so write failures from a
  ready backend are reported as ready-backend write failures instead of a false
  "persistence is not ready" state.
- Redacted PostgreSQL credentials in public ready-backend failure messages,
  preserving operator diagnostics without leaking connection secrets.
- Extended ontology promotion validation to accept vector properties, creation
  `groupIds` / `interfaceIds`, and short interface property ids when implemented
  object types provide those fields.
- This keeps Data Connection mirror ontology projections and ontology-as-code
  promotion closer to the same governed storage contract instead of requiring
  lossy payload rewrites before promotion.

Verified with:

```powershell
npx tsx --test apps/api/src/core/persistence/platform_persistence_helpers.test.ts apps/api/src/ontology/promotion/platform_ontology_promotion_validation.test.ts
npm --prefix apps/api run typecheck
npm --prefix packages/shared run typecheck
git diff --check
```

### Current-State Storage Reverification

- Re-ran the Code Repository storage slice against the current dirty worktree.
  The Postgres provider and Code routes still pass, and the DatasetKernel
  transaction-provider, catalog-coverage, provider-runtime-read, storage-facade,
  and architecture-budget guards still prove the `code_repository` provider is
  on the governed projection boundary.
- Re-ran the Data Connection mirror/source-resource storage slice. Mirror
  projection, connector service, Codebeamer fallback sync, project source
  resources, Data Connection routes, shared Data Connection DatasetKernel
  adapters, transaction-provider coverage, and provider-runtime-read guards
  still pass in the current checkout.
- Re-ran the repository i18n gate. It still passes after the Data Connection and
  Control Panel locale cleanup.
- Re-ran the StorageKernel planned database read proof boundary. Database read
  plans and planned read results still pass, and the storage catalog architecture
  guard still keeps read-plan/read-result APIs out of the catalog facade while
  database integrity, relation graph, and trust-gate tests remain green.
- Re-ran the repair-control proof chain. Repair review routes, lifecycle
  transitions, external-reference routing, and repair receipt inventory
  reconciliation still pass against the current worktree, including the policy
  that blocks storage claims while a review is pending external ownership.
- Re-ran the Persistence Control Panel repair queue tests. The UI model and
  happy-dom behavior tests still prove namespace-specific inventory refresh,
  repair dispatch request bodies, and external-owner handoff request bodies.
- Re-ran persistence diagnostics and ontology promotion compatibility tests.
  Ready-backend persistence write failures still surface without false
  not-ready states, public failure messages still redact credentials, and
  ontology promotion still accepts the mirror/projection payload shapes needed
  by the current storage convergence work.
- Re-ran the full Foundry frontend typecheck. It now passes after a narrow
  non-storage cleanup in Simulation Resource Network tests: scenario fixture
  helpers now declare `SimulationResourceNetworkScenario` return types so
  TypeScript no longer infers mutually exclusive inventory keys as
  `undefined`. This unblocks the storage closure's frontend gate without moving
  Simulation/Sandbox product work into the storage slice.
- Re-ran shared and API typechecks. `packages/shared` typecheck passes directly.
  API typecheck also passes after refreshing the shared package build output;
  before that build refresh it read a stale `@foundry-platform/shared/simulation`
  declaration that was missing `SimulationTickPreviewResponse`.
- Re-ran `git diff --check` across the current worktree. It reports no
  whitespace errors, only existing CRLF/LF normalization warnings in touched
  frontend/CSS locale files.
- Re-ran the consolidated closure gates after refreshing shared build output and
  unblocking the Simulation Resource Network fixture type inference issue.
  Shared build, shared typecheck, API typecheck, Foundry frontend typecheck,
  i18n, and `git diff --check` now all pass in the current worktree. The
  remaining closure risk is not a red gate; it is worktree scope, because
  storage changes still sit beside broader Simulation/Sandbox and temporary
  probe files.
- Added `docs/platform-storage/2026-06-27-storage-closure-manifest.md` as the
  explicit staging boundary for the verified storage closure, the separate
  Simulation gate-unblocker, and the files that must stay out of a storage
  commit.
- Staged the storage closure core according to that manifest. The staged index
  now contains the Code Repository, Data Connection storage convergence,
  Persistence/repair-control, ontology promotion compatibility, locale gate,
  and storage evidence documents. A staged-name scan found no Simulation,
  `apps/sim-sandbox-web`, plugin registry, temporary probe, PowerPoint lock, or
  `package.json` paths in the storage index.
- Re-ran the manifest verification commands after staging the storage closure
  core. Code Repository, Data Connection storage convergence, StorageKernel
  planned reads, repair-control, persistence diagnostics, ontology promotion,
  Control Panel repair queue, shared build/typecheck, API typecheck, Foundry
  frontend typecheck, i18n, cached diff check, and full worktree diff check all
  pass. The full worktree diff check still reports only CRLF/LF normalization
  warnings in unstaged frontend files.
- Followed the storage commit with a separately verified Data Connection product
  surface slice. This keeps the backend source-resource/storage convergence
  visible in the UI without mixing Simulation/Sandbox work back into the storage
  commit: source exploration now exposes sync-scope/resource-status affordances,
  the source wizard can persist Windchill discovered sources, sync runs can opt
  out of dry-run mode, and Object Preview routing can open the Data Connection
  source-resource surface.

Verified with:

```powershell
npx tsx --test apps/api/src/code/providers/postgres_code.test.ts apps/api/src/routes/code.test.ts
npx tsx --test packages/shared/src/platform_dataset_kernel_contract/transaction_projection_providers.test.ts packages/shared/src/platform_dataset_kernel_contract/catalog_coverage.test.ts
npx tsx --test packages/shared/src/platform_dataset_kernel_architecture/provider_runtime_product_reads.test.ts packages/shared/src/platform_dataset_kernel_architecture/storage_facade.test.ts packages/shared/src/platform_dataset_kernel_architecture/budgets.test.ts
npx tsx --test apps/api/src/data_connection/sync/mirror_projection.test.ts
npx tsx --test apps/api/src/data_connection/connectors/codebeamer/codebeamer_connector.test.ts apps/api/src/data_connection/connectors/service.test.ts apps/api/src/data_connection/resources/project_source_resources.test.ts apps/api/src/routes/data_connection.test.ts
npx tsx --test packages/shared/src/platform_dataset_kernel_contract/data_connection.test.ts packages/shared/src/platform_dataset_kernel_contract/transaction_projection_providers.test.ts packages/shared/src/platform_dataset_kernel_architecture/provider_runtime_product_reads.test.ts
npx tsx --test packages/shared/src/platform_storage_kernel/database_read_plans.test.ts packages/shared/src/platform_storage_kernel/database_read_results.test.ts
npx tsx --test packages/shared/src/platform_dataset_kernel_architecture/storage_catalog_contract_governance.test.ts
npx tsx --test packages/shared/src/platform_storage_kernel/database_integrity.test.ts packages/shared/src/platform_storage_kernel/database_graph.test.ts packages/shared/src/platform_storage_kernel/trust_gates.test.ts
npx tsx --test apps/api/src/routes/persistence_dataset_kernel_repair_review.test.ts apps/api/src/routes/persistence_dataset_kernel_repair_review_transitions.test.ts
npx tsx --test apps/api/src/core/persistence/platform_dataset_kernel_repair_review_external_reference.test.ts apps/api/src/core/persistence/platform_dataset_kernel_repair_review_lifecycle.test.ts
npx tsx --test apps/api/src/core/persistence/platform_persistence_helpers.test.ts apps/api/src/ontology/promotion/platform_ontology_promotion_validation.test.ts
npx vitest run --config vitest.config.ts apps/foundry-web/src/features/control-panel/panels/PersistencePanel.test.tsx apps/foundry-web/src/features/control-panel/panels/PersistencePanelModel.test.ts
npx vitest run --config vitest.config.ts apps/foundry-web/src/features/simulation/clients/simulationResourceNetworkKernel.test.ts apps/foundry-web/src/features/simulation/clients/simulationResourceNetworkPlanner.test.ts apps/foundry-web/src/features/simulation/clients/simulationResourceNetworkRecoveryPlanner.test.ts apps/foundry-web/src/features/simulation/clients/simulationResourceNetworkRobustPlanner.test.ts apps/foundry-web/src/features/simulation/clients/simulationResourceNetworkShock.test.ts
npm run foundry:typecheck
npm --prefix packages/shared run typecheck
npm --prefix packages/shared run build
npm --prefix apps/api run typecheck
npm run i18n:check
npm run foundry:typecheck
git diff --check
```

### Worktree Boundary Snapshot

Current `git status --short` has 164 entries: 78 tracked files with diffs and
124 untracked files. The next storage closure should not stage the whole
worktree. The storage-relevant closure candidate is narrower:

- Code Repository DatasetKernel provider files:
  `apps/api/src/code/providers/postgres_code.ts`,
  `apps/api/src/code/providers/postgres_code.test.ts`,
  `apps/api/src/routes/code.test.ts`, `packages/shared/src/code.ts`,
  `packages/shared/src/platform_dataset_kernel_code.ts`,
  `packages/shared/src/platform_dataset_kernel_registry.ts`, and the related
  DatasetKernel contract/architecture coverage files.
- Data Connection mirror/source-resource storage files:
  `apps/api/src/data_connection/sync/mirror_projection.ts`,
  `apps/api/src/data_connection/sync/mirror_projection.test.ts`,
  `apps/api/src/data_connection/resources/project_source_resources.ts`,
  `apps/api/src/data_connection/resources/project_source_resources.test.ts`,
  Data Connection route/service/connector tests touched by project-scoped source
  resources, and `packages/shared/src/platform_dataset_kernel_data_connection.ts`.
- Persistence and repair-control files:
  `apps/api/src/core/persistence/platform_dataset_kernel_projection_writer.ts`,
  `apps/api/src/core/persistence/platform_persistence_helpers.ts`,
  `apps/api/src/core/persistence/platform_persistence_helpers.test.ts`,
  `apps/api/src/routes/persistence.ts`,
  `apps/api/src/routes/persistence_dataset_kernel_repair_review.test.ts`, and
  the Control Panel Persistence repair queue files.
- Storage-adjacent promotion compatibility:
  `apps/api/src/ontology/promotion/platform_ontology_promotion_validation*.ts`
  and the matching test, because mirror ontology projections need these payload
  contracts to survive promotion without lossy rewrites.
- Locale files required to keep the storage/control-plane verification gate
  green: Control Panel persistence locale keys plus the Data Connection locale
  cleanup that makes `npm run i18n:check` pass.
- This daily plan remains part of the storage evidence set:
  `docs/platform-storage/2026-06-27-daily-plan.md`.
- The storage closure manifest is also part of the evidence set:
  `docs/platform-storage/2026-06-27-storage-closure-manifest.md`.

Defer or split from the storage closure:

- Simulation runtime, simulation routes, shared simulation types, and the new
  `apps/sim-sandbox-web` tree. These changes are useful to their own product
  line but should not be bundled into a DatasetKernel storage commit.
- The tiny Simulation Resource Network test-fixture type cleanup can be staged
  separately as a gate-unblocker if the storage commit wants a fully green
  `foundry:typecheck` proof without absorbing broader Simulation/Sandbox work.
- `package.json` sim-sandbox scripts, unless the next slice explicitly switches
  to simulation delivery.
- Data Connection frontend UX files under `apps/foundry-web/src/features/data-connection`
  should be committed only with a visible Data Connection workflow slice, not as
  hidden storage proof work.
- Temporary Windchill probe files, `.tmp_platform_cookie.txt`, `DEV-SPEC-V2.md`,
  and the deleted PowerPoint lock file are outside the storage closure.

Recommended staging rule for the next commit: stage only the storage closure
candidate above, re-run the focused Code Repository, Data Connection,
Control Panel repair queue, shared/API typecheck, i18n, and `git diff --check`
commands, then leave simulation/sandbox and temporary files unstaged.

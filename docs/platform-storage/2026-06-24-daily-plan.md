# Platform Storage Daily Plan - 2026-06-24

Date: 2026-06-24

Starting checkpoint: `e609971a5 feat: validate governed row event relations`

## Current Read

The 2026-06-23 push moved DatasetKernel reads from "active view exists" toward
"the database proof chain closes". Governed reads now validate projection
ledger payloads, schema-governance primitives, lineage primitives, row-event
primitive counts, row-event payload relations, and publish-inventory status.

The next useful work is to keep tightening database-style invariants without
turning the kernel into a large catalog or product-behavior bucket. The focus
for 2026-06-24 is current-view correctness: an active view should be readable
only when its transaction cursor, commit timestamp, row events, schema, and
lineage all agree with the dataset transaction.

## 2026-06-24 Priorities

1. Strengthen governed active-view cursor closure.
   - Treat `active_view.transactionCommittedAt` as a database cursor, not
     response decoration.
   - Reject current views whose commit cursor does not match the dataset
     transaction commit timestamp.
   - Reject views generated before the transaction they claim to expose.
2. Keep the kernel thin and architected.
   - Prefer small helper functions and typed statuses over broad rewrites.
   - Keep shared status/type modules small.
   - Continue guarding architecture boundaries with focused tests.
3. Preserve product surface convergence.
   - Product code should keep reading via governed DatasetKernel readers.
   - Control-plane inventory should expose the exact governed status rather
     than requiring callers to infer it.
4. Keep proof close to the slice.
   - Add one focused malformed-primitive test per new invariant.
   - Run the projection reader test, architecture guard, API/shared typecheck,
     and `git diff --check` before commit.

## Progress

- Started the 2026-06-24 storage log from checkpoint
  `e609971a5 feat: validate governed row event relations`.
- Tightened governed active-view reads to validate active-view commit cursor
  closure. Readiness now fails with `active_view_commit_mismatch` when an
  active-view primitive points at the right transaction id but its
  `transactionCommittedAt` cursor does not match the dataset transaction commit,
  or when the view was generated before that transaction committed.
- Tightened governed active-view reads to require an active-view content digest.
  Readiness now fails with `active_view_content_digest_mismatch` when a current
  view has a valid transaction cursor but no content fingerprint, keeping the
  current-view contract closer to a database snapshot proof.
- Tightened governed active-view reads to compare the projection-ledger
  active-view snapshot against the actual `active_view` primitive. A ledger
  payload can no longer drift on view id, commit cursor, row count, content
  digest, schema digest, or generation timestamp while the primitive still
  makes the publish appear ready.
- Tightened governed active-view reads to reject non-committed dataset
  transactions. A current view can no longer become ready when the
  `dataset_transaction` primitive exists but its status is still `open` or
  otherwise not `committed`.
- Tightened governed active-view reads to validate dataset-transaction temporal
  cursors. Readiness now fails with `dataset_transaction_temporal_mismatch`
  when a committed transaction has a missing/invalid timestamp or a `createdAt`
  cursor later than `committedAt`.
- Tightened governed active-view reads to validate the dataset-transaction
  primitive identity. Readiness now fails with
  `dataset_transaction_identity_mismatch` when the transaction payload has the
  wrong DatasetKernel version/table id or lacks its primitive record identity,
  even if the persistence record type and transaction id filters still match.
- Tightened governed active-view reads to validate the active-view primitive
  identity before following its transaction cursor. Readiness now fails with
  `active_view_identity_mismatch` when the current-view payload has the wrong
  table id or lacks its primitive record/view identity, even if the persistence
  record type lookup found it.
- Tightened governed active-view reads to validate the schema-governance
  primitive identity. Readiness now fails with
  `schema_governance_identity_mismatch` when the governance payload has the
  wrong table id, lacks required schema columns, or has missing/duplicate
  evidence even if the record id lookup found it.
- Tightened governed active-view reads to validate the lineage-contract
  primitive identity before row events are read. Readiness now fails with
  `lineage_contract_identity_mismatch` when the lineage payload has the wrong
  table id, lacks a primitive record id, has malformed lineage ref collections,
  or carries missing/duplicate evidence.
- Tightened governed active-view reads to validate row-event primitive
  identities before relation closure. Readiness now fails with
  `row_event_identity_mismatch` when a row-event payload has the wrong kernel
  version, table id, primitive record id, event id, row id, transaction cursor,
  dataset id, or provider.
- Tightened governed active-view reads to require row-event content digests
  before relation closure. Readiness now fails with
  `row_event_content_digest_mismatch` when a row-event primitive lacks a
  content fingerprint, keeping row-level facts tied to a reproducible snapshot
  proof instead of only transaction membership.
- Tightened governed active-view reads to enforce row-event key uniqueness
  before relation closure. Readiness now fails with `row_event_key_mismatch`
  when row events in one dataset transaction reuse an event id, row id, or
  source primary key, keeping row-level facts aligned with database primary-key
  semantics.
- Tightened governed active-view reads to validate row-event temporal cursors
  before relation closure. Readiness now fails with
  `row_event_temporal_mismatch` when a row event has a missing/invalid commit
  cursor, commits outside the dataset transaction window, has malformed optional
  temporal cursors, or deletes without a tombstone cursor.
- Tightened governed active-view reads to validate row-event source identity
  before row-level proof checks. Readiness now fails with
  `row_event_source_mismatch` when a row event lacks source id, source system,
  run id, or source primary key, keeping row facts tied to their upstream
  provenance keys.
- Tightened governed active-view reads to validate row-event payload shape
  before row-level proof checks. Readiness now fails with
  `row_event_payload_mismatch` when a row event payload is not a plain record,
  has malformed optional search text, or carries malformed diagnostics.
- Tightened governed active-view reads to validate row-event operation domains
  before row-level proof checks. Readiness now fails with
  `row_event_operation_mismatch` when a row event operation is outside the
  kernel row-operation set of `upsert` or `delete`.
- Tightened governed active-view reads to validate row-event schema-governance
  attachments before digest relation closure. Readiness now fails with
  `row_event_schema_governance_mismatch` when a row event carries the right
  schema digest but a malformed governance primitive identity, version,
  fingerprint, review state, change status, or evidence chain.
- Refactored governed active-view reads so row-event primitive, source,
  payload, operation, schema-governance, digest, key, and temporal checks now
  run through one `platformDatasetKernelGovernedRowEventProofStatus` phase.
  This keeps the reader closer to a small proof pipeline instead of expanding
  the main read path with another long list of inline row-level checks.
- Refactored governed active-view reads so dataset-transaction identity,
  committed status, and temporal cursor checks now run through one
  `platformDatasetKernelGovernedTransactionProofStatus` phase. The reader now
  separates transaction proof from ledger lookup, row-event proof, and relation
  closure while preserving the same fail-closed statuses.
- Refactored governed active-view reads so schema-governance and lineage
  primitive existence and identity checks now run through one
  `platformDatasetKernelGovernedGovernanceProofStatus` phase. Later row-event
  and relation phases now consume explicitly proven governance primitives
  instead of relying on inline checks in the main read path.
- Refactored governed active-view reads so projection-ledger existence and
  primitive alignment checks now run through one
  `platformDatasetKernelGovernedLedgerProofStatus` phase. The main read path
  now moves from transaction proof into a named ledger proof before fetching
  governed schema, lineage, and row-event primitives.
- Refactored governed active-view reads so active-view transaction cursor and
  primitive identity checks now run through one
  `platformDatasetKernelGovernedActiveViewProofStatus` phase. The reader entry
  now performs a small active-view proof before resolving the dataset
  transaction and continuing into the rest of the proof pipeline.
- Refactored governed active-view reads so relation closure and ledger
  active-view snapshot checks now run through one
  `platformDatasetKernelGovernedCurrentViewProofStatus` phase. The reader now
  reaches `ready` only after a named current-view proof closes transaction,
  schema, lineage, row-count, content-digest, and ledger snapshot invariants.
- Tightened governed active-view reads to enforce schema field-fingerprint
  closure across dataset transactions and row events. Readiness now fails with
  `schema_fingerprint_mismatch` when the schema digest still matches but the
  governed column-shape fingerprint drifts between the approved governance
  primitive and the persisted transaction or row-event primitives.
- Tightened governed active-view reads to enforce schema-version closure across
  dataset transactions and row events. Readiness now fails with
  `schema_version_mismatch` when the schema digest and field fingerprint still
  match but the governed schema-version declaration drifts between the approved
  governance primitive and persisted transaction or row-event primitives.
- Tightened governed active-view reads to enforce schema review-state and
  change-status closure across dataset transactions and row events. Readiness
  now fails with `schema_review_state_mismatch` or
  `schema_change_status_mismatch` when the approved governance decision drifts
  from the persisted transaction or row-event primitives.
- Tightened governed active-view reads to enforce schema evidence closure on
  dataset transactions. Readiness now fails with `schema_evidence_mismatch`
  when a transaction keeps the approved schema digest, version, fingerprint,
  review state, and change status but drops or rewrites the evidence chain,
  closing another governance-proof hole without adding a larger kernel surface.
- Split the governed projection-reader proof tests by proof phase so the main
  reader suite stays below the 1000-line architecture budget. Schema closure
  cases now live in `platform_dataset_kernel_projection_reader_schema.test.ts`,
  current-view closure cases live in
  `platform_dataset_kernel_projection_reader_current_view.test.ts`, and the
  architecture budget guard now enforces this persistence-test partition.
- Added the first lightweight DatasetKernel read planner. Governed active-view
  reads can now be represented as a typed
  `platform_dataset_kernel_read_plan` with an explicit proof chain before
  execution, and governed publish inventory now executes through that planner
  instead of calling the governed reader directly.
- Extended read-plan execution to return a typed
  `platform_dataset_kernel_read_plan_result` with a recommended action. Ready
  reads recommend `serve_current_view`, missing materialization recommends
  `refresh_materialization`, governance defects recommend `repair_governance`,
  ledger defects recommend `inspect_ledger`, and projection defects recommend
  `repair_projection`; publish inventory now exposes the chosen read-plan
  action next to the governed status.
- Promoted read-plan actions into a lightweight repair-intent queue on the
  DatasetKernel publish inventory. The inventory now aggregates
  `readPlanActionCounts` and emits typed
  `platform_dataset_kernel_read_plan_repair_intent` records for non-ready
  reads, separating materialization refresh, governance repair, ledger
  inspection, and projection repair before those intents are handed to a
  concrete executor.
- Moved product and worker governed active-view reads behind the lightweight
  DatasetKernel read planner facade. Foundry Config, Project Resources, Data
  Connection mirror reads, Object Index, Asset Graph, Workflow Lineage, Logic,
  Agent run history, Ontology, Global Search diagnostics, and materialization
  confirmation now call the planner-backed `readPlatformDatasetKernelGovernedActiveViewViaPlan(...)`
  instead of reaching directly into the governed reader, while the low-level
  governed reader remains the proof engine used by the planner.
- Added a lightweight DatasetKernel repair dispatcher boundary. Read-plan
  repair intents can now be converted into deterministic
  `platform_dataset_kernel_repair_dispatch_plan` records; known
  `refresh_materialization` intents for Global Search, Object Index, and
  Workflow Lineage map to materialization queue jobs, while governance, ledger,
  projection, and unknown-provider repairs stay in manual review. The runtime
  DatasetKernel inventory now returns a side-effect-free `repairDispatchPlan`
  preview beside the publish inventory.
- Added an explicit DatasetKernel repair dispatch execution route at
  `POST /api/runtime/persistence/dataset-kernel/repairs/dispatch`. It re-reads
  the tenant-scoped publish inventory, dispatches its repair intents through
  the same repair dispatcher, and writes only eligible materialization refresh
  jobs into the materialization queue, keeping GET inventory side-effect free.
- Added execution receipts to DatasetKernel repair dispatch. POST dispatch now
  returns a `platform_dataset_kernel_repair_dispatch_execution_receipt` with
  per-dispatch receipts, materialization queued counts, and manual-review
  counts, so repair execution is auditable instead of inferred from queue
  writes alone.
- Persisted DatasetKernel repair dispatch receipts as tenant-scoped
  `platform_storage_kernel.repair_dispatch_receipt` records in the
  `dataset-kernel` area. Repair dispatch execution now leaves a queryable
  storage-kernel audit fact in addition to the immediate POST response.
- Surfaced persisted DatasetKernel repair dispatch receipts back through the
  runtime inventory as `repairReceiptInventory`. GET DatasetKernel inventory and
  POST repair dispatch now both expose the tenant-scoped receipt facts, closing
  the first loop from read-plan repair intent to execution receipt to
  control-plane inventory.
- Promoted read-plan projection repairs into deterministic provider rebuild
  dispatches for the DatasetKernel-backed projections that already have
  materialization workers. `repair_projection` intents for Global Search, Object
  Index, and Workflow Lineage now queue rebuild jobs instead of staying in
  manual review, while governance and ledger repairs remain review-gated.
- Carried read-plan proof context into repair dispatches and persisted receipts.
  Repair records now retain priority, governed read status, and attention
  reasons, so governance and ledger review items are actionable control-plane
  facts instead of opaque manual-review counters.
- Added a `manualReviewDocket` to DatasetKernel repair receipt inventory. The
  docket groups persisted manual-review receipts by target, action, provider,
  and high-priority count so governance and ledger repairs can be triaged from
  the storage control plane without reinterpreting raw receipt lists.
- Added the same manual-review docket to side-effect-free repair dispatch plans.
  Runtime DatasetKernel inventory can now preview which current repair intents
  will queue automatically and which ones require governance or ledger review
  before any dispatch route is executed.
- Split DatasetKernel repair review docket construction out of the dispatcher
  into a dedicated repair-docket module. The dispatcher stays focused on repair
  planning and execution, while governance/ledger review summarization has its
  own small extension point for future policy work.
- Added review lanes and recommended review actions to DatasetKernel manual
  repair dockets. Governance defects now route to schema/lineage contract
  review, ledger defects route to projection-ledger inspection, and unsupported
  provider repairs identify the handler registration lane.
- Added stable review identity to DatasetKernel manual repair docket items.
  Each governance or ledger review now carries a `reviewId` and provider-scoped
  `reviewSubject`, giving the future storage control plane a durable key for
  claim, dedupe, and closure instead of relying on docket counts alone.
- Added review de-duplication summaries to DatasetKernel manual repair dockets.
  The docket now reports unique review count, duplicate receipt count, and
  review-id/subject counts while keeping the raw receipt items intact for audit.
- Added manual-review backlog identifiers to DatasetKernel repair dockets.
  Dockets now expose open, duplicate, and high-priority review id lists so the
  storage control plane can address review work by stable identity before the
  fuller claim/close lifecycle is introduced.
- Added a lightweight DatasetKernel repair review lifecycle read model. Claim,
  close, and reopen facts now have a dedicated
  `platform_storage_kernel.repair_review_lifecycle` record type and inventory
  summary beside dispatch receipts, keeping repair execution audit separate
  from review work-state audit.
- Added the first DatasetKernel repair review lifecycle control route at
  `POST /api/runtime/persistence/dataset-kernel/repairs/reviews/lifecycle`.
  Platform admins can now append tenant-scoped claim, close, or reopen facts and
  receive the updated repair receipt inventory with lifecycle state included.
- Tightened DatasetKernel repair review lifecycle writes to known manual-review
  work. The control route now rejects review ids that are not present in the
  tenant-scoped manual-review docket, preventing orphan lifecycle records from
  drifting away from dispatch receipts.
- Split the DatasetKernel repair review lifecycle route coverage into a focused
  route test. `internal_security.test.ts` keeps the permission guard, while the
  lifecycle route behavior now lives beside the persistence route slice instead
  of expanding the broad internal-security suite.
- Added a DatasetKernel route-test budget guard so focused persistence route
  coverage stays partitioned instead of drifting back into oversized route
  suites.
- Added a synthesized DatasetKernel repair review backlog beside raw dispatch
  receipts and lifecycle facts. The backlog subtracts closed reviews from the
  actionable set, marks claimed actionable reviews, and exposes orphan lifecycle
  facts so control-plane work queues can use one reconciled view.
- Added DatasetKernel repair review lifecycle transition policy. Closed reviews
  now reject claim/close until reopened, non-closed reviews reject reopen, and
  the HTTP route delegates those checks to the shared lifecycle helper.
- Added a thin DatasetKernel commit gateway for product write batches. Data
  Connection mirrored row writes now hand product row persistence plus the
  DatasetKernel projection to one core commit boundary, which publishes the
  projection and confirms the active-view primitive instead of expanding publish
  operations in the business store.
- Moved Object Index rebuild writes onto the same DatasetKernel commit gateway.
  Object index replacement and the audit event now commit beside the
  DatasetKernel projection through one core boundary, removing another direct
  business-side publish-operation expansion.
- Moved Logic run and Logic eval-run history writes onto the DatasetKernel
  commit gateway. Execution-history records and audit events now commit beside
  their DatasetKernel history projections through the shared core boundary
  instead of expanding publish operations inside the Logic stores.
- Moved Agent run history writes onto the DatasetKernel commit gateway. Agent
  run records and completion audit events now share the same commit boundary as
  the DatasetKernel agent-run history projection, matching the Logic execution
  history path.
- Moved Foundry Config ontology projection rebuild writes onto the DatasetKernel
  commit gateway. Ontology-definition projection replacement and its audit event
  now commit beside the DatasetKernel ontology projection through one core
  boundary instead of expanding publish operations inside the Foundry Config
  service.
- Moved Asset Graph snapshot persistence onto the DatasetKernel commit gateway.
  New graph snapshots now persist beside their DatasetKernel projection through
  one core boundary, while the existing already-published active-view fast path
  remains read-planner based.
- Moved Workflow Lineage relationship rebuild writes onto the DatasetKernel
  commit gateway. Relationship snapshots, rebuild audit events, and the
  DatasetKernel lineage projection now share the same product-write boundary.
- Moved Project Resource file writes and compaction onto the DatasetKernel
  commit gateway. Resource file create/append/delete transactions and compaction
  events now commit beside their DatasetKernel file projection through one core
  boundary, while file-list reads stay on the governed read planner.
- Tightened Project Resource file projections to the DatasetKernel current-view
  contract. Append/delete projections now close transaction metrics, row events,
  and active views against the current file view, and the kernel contract allows
  governed empty active views when the transaction row count is zero.
- Moved Data Connection sync mirror projections onto the DatasetKernel commit
  gateway. Mirror business writes now share the core commit boundary with their
  DatasetKernel projection while preserving the existing ledger replay guard so
  repeated sync-run projection writes do not duplicate DatasetKernel ledger
  entries.
- Moved Materialization worker terminal projection writes onto the DatasetKernel
  commit gateway. Terminal job completion now commits beside the DatasetKernel
  projection through the shared core boundary with active-view confirmation
  disabled, preserving the worker lease semantics while removing the last
  direct publish-operation expansion outside the writer and gateway.
- Added a Data Connection governed-query read diagnostic bridge. Governed
  dataset queries now expose a narrow `storage.kernelRead` summary with the
  DatasetKernel read-plan status and recommended action, while keeping proof
  internals out of the API response and leaving DatasetKernel core unchanged.
- Routed Data Connection sync schedule drains through the same kernel-read
  signal. Successful sync runs now persist the governed `kernelRead` summary
  back onto schedule results, and non-servable read-plan actions block the
  schedule with provider-aware diagnostics instead of letting the scheduler
  report a green drain while the DatasetKernel current view still needs repair.
- Routed Data Connection `repair_governance` read-plan actions into the
  existing schema review lane. DatasetKernel governance repair signals now
  create deterministic pending mirror-schema reviews with read-plan evidence,
  so source mirror governance can triage the issue without moving Data
  Connection scheduler or schema-review semantics into DatasetKernel core.
- Added a structured DatasetKernel repair-review key to Data Connection schema
  reviews that originate from read-plan governance repairs. The schema review
  lane now carries `datasetKernelRepairReviewId` and supports filtering by it,
  giving the storage control plane a durable bridge between DatasetKernel
  manual-review dockets and product governance review facts without
  auto-closing repair backlog entries before the governed read is proven ready.
- Added neutral DatasetKernel repair-review external references. Product
  governance lanes can now publish a
  `platform_storage_kernel.repair_review_external_reference` fact keyed by the
  DatasetKernel review id, and repair receipt inventory reads those references
  beside lifecycle state. Data Connection schema reviews now upsert that
  reference on request and decision, so the storage control plane can see
  which product governance queue owns a repair review while closure remains an
  explicit DatasetKernel lifecycle action.
- Tightened repair-review external reference integrity. The reconciled
  DatasetKernel repair backlog now reports orphan external-reference ids
  separately from matched external references and orphan lifecycle facts, so
  the storage control plane can detect product governance queues that point at
  non-existent DatasetKernel manual-review work.
- Split actionable repair-review backlog by external ownership. The reconciled
  backlog now exposes externally referenced actionable review ids and
  unreferenced actionable review ids, so storage work queues can distinguish
  manual reviews already owned by a product governance lane from reviews that
  still need routing.
- Added the storage-owned repair routing queue. The backlog now exposes
  unclaimed, unreferenced actionable review ids as the exact set that still
  needs storage-control routing, instead of making operators intersect claim
  state and external ownership manually.
- Added the high-priority storage-owned repair routing queue. The backlog now
  exposes high-priority unclaimed, unreferenced actionable review ids directly,
  so urgent governance repairs can be routed without rescanning docket priority
  fields.
- Added lane-count indexes for the storage-owned repair routing queue. The
  backlog now reports review-lane counts for all unclaimed, unreferenced
  actionable reviews and for the high-priority subset, so storage routing can
  see the schema-governance versus ledger-inspection shape without scanning
  docket items.
- Added provider-count indexes for the storage-owned repair routing queue. The
  backlog now reports provider counts for all unclaimed, unreferenced actionable
  reviews and for the high-priority subset, making the storage-control backlog
  routable by both lane and DatasetKernel provider without rescanning docket
  items.
- Added a DatasetKernel repair-review routing decision read model. The backlog
  now derives the next storage-control action from the structured routing queue,
  preferring high-priority storage-owned reviews, then normal storage-owned
  reviews, then externally owned work, so product surfaces do not need to
  reinterpret repair ownership, priority, lane, and provider facts themselves.
- Locked the repair-review routing decision into the runtime DatasetKernel
  inventory contract. The focused persistence route test now proves that a
  high-priority governance manual review surfaces as
  `route_high_priority_storage_review` with the next review id, keeping repair
  routing interpretation inside the storage kernel read model.
- Added an explicit control action to repair-review routing decisions. Storage
  control surfaces can now read `claim_storage_review`,
  `wait_for_external_owner`, or `none` directly from the DatasetKernel backlog
  instead of deriving the next operator action from status and ownership fields.
- Added external-owner summaries to repair-review routing. The routing queue
  and `wait_for_external_owner` decision now carry matched external system and
  status counts, so storage control can see which product governance queue owns
  blocked actionable work without counting orphan external references.
- Split pending external ownership from completed external ownership in
  repair-review routing decisions. External-owned actionable reviews with a
  pending product-governance status still return `wait_for_external_owner`,
  while decided external queues now return `reconcile_external_owner` so the
  storage control plane can explicitly close or reopen the DatasetKernel review.
- Partitioned external-owned repair-review ids by pending versus decided
  ownership. `wait_for_external_owner` now returns only pending external ids,
  while `reconcile_external_owner` returns only decided external ids, removing
  another piece of product-side queue filtering from storage control surfaces.
- Prioritized decided external ownership over pending external ownership in
  mixed repair queues. When a product governance queue has already decided one
  DatasetKernel review while other external-owned reviews remain pending, the
  routing decision now returns the reconcilable review ids first instead of
  hiding executable storage work behind a wait state.
- Locked the runtime inventory contract for decided external repair ownership.
  The focused persistence route test now proves the API surfaces
  `reconcile_external_owner` and its next review ids after a matched external
  governance reference is approved, while still preserving the storage-owned
  `claim_storage_review` path before that reference exists.
- Added a claimed-review monitoring decision to repair routing. When all
  actionable reviews are already claimed and no storage-owned or external-owned
  queue remains routable, the DatasetKernel backlog now returns
  `monitor_claimed_review` instead of `empty`, so empty means no active repair
  work rather than merely no unclaimed routing work.
- Locked the runtime inventory contract for claimed repair monitoring. The
  focused persistence route test now proves the API moves from
  `claim_storage_review` to `monitor_claimed_review` after a lifecycle claim,
  then to `reconcile_external_owner` after a matched external governance
  decision arrives.
- Added orphan repair-fact inspection to routing decisions. If lifecycle or
  external-reference facts point at reviews that are no longer in the manual
  docket and no active routing work remains, DatasetKernel now returns
  `inspect_orphan_repair_facts` instead of `empty`, keeping integrity cleanup
  inside the storage-kernel read model.
- Collapsed repair-review external references by their latest external identity
  state before routing. If a product governance queue updates a DatasetKernel
  repair reference from `pending` to a decided status, storage routing now
  follows the current reference state instead of letting stale pending facts hide
  reconcilable work.
- Added an explicit repair inventory storage-kernel status. Runtime repair
  inventories now expose the namespace, storage area, receipt/lifecycle/external
  reference record types, and current routing owner/action/status, so control
  surfaces can read the kernel's state directly instead of re-deriving it from
  nested repair facts.
- Tightened repair-review lifecycle transitions against the routing queue.
  Storage can now claim only reviews routed to storage ownership, and a review
  can close only after it is claimed or after an external owner has produced a
  decided reference, keeping lifecycle writes aligned with the kernel's current
  repair-control state machine.
- Returned the repair-review lifecycle transition policy in successful write
  receipts. Control-plane callers now see the exact storage-kernel policy that
  allowed a claim, close, or reopen instead of treating lifecycle writes as
  unaudited side effects.
- Enriched repair-review lifecycle transition policies with routing context.
  Each policy now carries the routing status, owner, and control action observed
  when the write was evaluated, making lifecycle receipts replayable from the
  same storage-kernel state machine that gated the write.
- Persisted repair-review lifecycle facts with the same routing context. Claim,
  close, and reopen records now carry the routing status, owner, and control
  action that authorized the write, so the storage-kernel audit fact remains
  self-describing after the immediate API response is gone.
- Projected repair-review lifecycle routing context into the current state read
  model. Operators can now read the latest claim, close, or reopen state with
  the routing status, owner, and control action that produced it without
  re-scanning raw lifecycle records.
- Added lifecycle routing summary indexes to the repair lifecycle inventory.
  The current-state read model now reports lifecycle-status, routing-status,
  routing-owner, and control-action counts, so control surfaces can see the
  lifecycle state shape without re-counting individual state rows.
- Lifted lifecycle summary indexes into the repair storage-kernel status. The
  top-level inventory status now carries lifecycle status, routing-status,
  routing-owner, and control-action counts beside the current routing decision.
- Lifted external-reference summary indexes into the repair storage-kernel
  status. The top-level inventory status now also carries external system and
  external status counts beside lifecycle and routing summaries.
- Split repair storage-kernel status projection into its own small module. The
  repair dispatcher now keeps dispatch and receipt orchestration, while the
  storage status read model owns the top-level kernel-control summary shape.
- Split repair receipt inventory reads into a dedicated inventory module. The
  dispatcher now owns repair dispatch and receipt writes, while the inventory
  reader owns persisted repair facts, lifecycle facts, external references,
  backlog reconciliation, and storage-status assembly.
- Split repair-review backlog and routing decisions out of lifecycle facts.
  Lifecycle now owns claim/close/reopen fact state and transition policy, while
  the backlog module owns routing queues, external ownership, orphan-fact
  inspection, and next storage-control decisions.
- Split repair-review external-reference facts out of lifecycle. Product
  governance ownership references now have their own record/inventory module,
  leaving lifecycle focused on claim/close/reopen state.
- Split repair-review lifecycle transition policy out of lifecycle facts.
  Lifecycle now owns persisted review state, while the policy module owns the
  claim/close/reopen control rules evaluated from the reconciled backlog.
- Split repair-review routing decisions out of backlog construction. The
  backlog module now builds the reconciled routing queue, while the routing
  module owns next-action selection and control-action priorities.
- Split DatasetKernel materialization repair handlers out of the dispatcher.
  The dispatcher now orchestrates repair dispatches, while the materialization
  module owns provider-specific rebuild job mapping for Global Search, Object
  Index, and Workflow Lineage.
- Split DatasetKernel repair dispatch receipts into their own fact module.
  Dispatch now orchestrates execution, receipt facts own their persisted record
  type and payload projection, and storage status only reports the current
  repair-control summary.
- Split DatasetKernel read-plan action selection into a small policy module.
  The read planner now owns plan construction and execution, while the policy
  owns governed-status to repair-action classification for future scheduling
  and governance hooks.
- Moved DatasetKernel read-plan repair-intent construction into the same policy
  module. Governed inventory now aggregates published ledger items and counts,
  while the policy owns repair target and priority classification.
- Moved governed read attention-reason classification into the read-plan policy.
  Governed inventory now consumes policy output instead of translating read
  statuses itself.
- Moved full publish attention-reason assembly into read-plan policy. Governed
  inventory now passes projection and governed-read status into the policy
  instead of owning `projection_not_ready` classification.
- Split DatasetKernel active-view reading into its own reader module. The
  projection ledger now appends ledger facts and re-exports the active-view
  facade, while active-view record reads and inventory projection live beside
  the read model.
- Split DatasetKernel primitive record reads into their own reader module. The
  projection ledger now re-exports primitive read helpers for compatibility,
  while governed reads and inventories can depend on the read model directly.
- Split DatasetKernel publish and primitive-runtime inventory reads into their
  own reader module. The projection ledger now keeps the append stream, while
  inventory assembly lives in the read model.
- Split DatasetKernel projection model contracts out of the projection ledger.
  Ledger now depends on a small typed model for stream constants, queries,
  primitive payloads, publish inventories, and repair intents instead of
  serving as the type warehouse for readers and repair modules.
- Split DatasetKernel projection primitive materialization out of the ledger.
  The ledger now assembles the append transaction and delegates primitive
  record upserts to a dedicated writer, keeping dataset facts closer to a
  database table projection layer.
- Split DatasetKernel projection ledger transaction construction out of the
  ledger. Stream ids, persistence transaction types, created-at cursor
  selection, and ledger payload assembly now live in a small transaction
  builder, leaving the ledger focused on append/list/idempotent write flow.
- Split DatasetKernel projection publish receipt construction into a dedicated
  receipt builder. Ledger append receipts and writer fast-path receipts now use
  one receipt shape instead of duplicating active-view envelope assembly.
- Split DatasetKernel projection ledger stream reads into a dedicated reader.
  Governed reads and publish inventories now query ledger entries through the
  read-side module, while the raw ledger stays focused on append and
  idempotent write flow.
- Removed DatasetKernel active-view, primitive, and ledger-reader facades from
  the raw projection ledger. Tests and support helpers now import read-side
  helpers from their dedicated reader modules, keeping the ledger as the write
  stream boundary instead of a convenience barrel.
- Split DatasetKernel projection append-result assembly out of the raw ledger.
  Active-view confirmation, published/already-published receipt creation, and
  the `alreadyAppended` flag now live in a small result helper, leaving the
  ledger focused on transaction append and idempotence control.
- Split DatasetKernel projection write-operation assembly out of the raw
  ledger. Transaction append plus primitive upsert batches now live in a
  dedicated write-operations builder, and the architecture guard keeps the raw
  ledger away from primitive materialization internals.
- Split governed active-view proof checks out of the governed reader. The
  reader now stays focused on persistence reads and proof-phase orchestration,
  while primitive identity, schema closure, row-event, lineage, and current-view
  validators live in a side-effect-free proof-check module.
- Split governed row-event proof out of the general proof-check module. Row
  event identity, source, payload, operation, schema-governance, digest, key,
  and temporal checks now have their own side-effect-free database-row proof
  boundary.
- Split governed schema-closure proof out of the general proof-check module.
  Schema digest, version, field fingerprint, review state, change status, and
  evidence closure now live in a side-effect-free schema proof boundary.
- Split governed current-view proof out of the general proof-check module.
  Active-view cursor/content closure, row-event and lineage relation closure,
  row-count closure, and ledger active-view snapshot alignment now share a
  dedicated side-effect-free current-view proof boundary.
- Split governed dataset-transaction proof out of the general proof-check
  module. Transaction primitive identity, committed status, and created/commit
  cursor validation now live in a dedicated side-effect-free transaction proof
  boundary.
- Split governed active-view entry proof out of the general proof-check module.
  Active-view primitive identity and missing transaction-cursor detection now
  live in a dedicated side-effect-free active-view proof boundary.
- Split governed governance proof out of the general proof-check module. Schema
  governance and lineage-contract primitive identity checks now live in their
  own side-effect-free governance proof boundary, and the remaining general
  proof-check module budget is tightened.
- Split governed projection-ledger proof out of the general proof-check module.
  Missing-ledger and ledger-to-primitive alignment checks now live in their own
  side-effect-free ledger proof boundary, leaving the general proof-check module
  as a thin proof-phase export surface.
- Split governed primitive record lookups out of the governed reader. Dataset
  transaction, schema governance, lineage contract, and row-event primitive
  reads now live in a dedicated read-side lookup boundary, leaving the governed
  reader focused on proof-phase orchestration.
- Split governed read-result construction out of the governed reader. The
  ready/attention result envelope now has its own small contract and factory,
  keeping the governed reader focused on proof ordering rather than response
  object assembly.
- Split governed projection-ledger lookup out of the governed reader. Ledger
  transaction-id construction and tenant-scoped ledger entry reads now live in
  a dedicated read-side boundary before the ledger proof phase runs.
- Split governed active-view lookup out of the governed reader. The governed
  reader now enters through a dedicated active-view read boundary before the
  proof pipeline begins.
- Added failed proof-step classification to DatasetKernel read-plan results.
  Read-plan execution now reports which proof phase stopped the read, giving
  repair routing and control-plane diagnostics a planner-level cursor instead
  of forcing callers to reinterpret governed statuses.
- Carried read-plan failed proof-step cursors into publish inventory and repair
  intents. Repair dispatch, receipts, and manual-review dockets now preserve
  the planner proof phase that produced the repair work.
- Added read-plan failed proof-step counts to DatasetKernel publish inventory.
  Control-plane inventory can now see the active-view, transaction, ledger,
  governance, row-event, or current-view failure distribution without scanning
  every item.
- Split DatasetKernel publish-inventory projection out of the governed
  inventory reader. The reader now remains a persistence/planner orchestration
  boundary, while provider counts, read-plan action counts, failed proof-step
  counts, and repair-intent projection live in a small side-effect-free read
  model module.
- Added read-plan failed proof-step counts to DatasetKernel manual-review
  dockets. Governance and ledger repair queues can now route review work by
  the proof phase that produced it without rescanning persisted repair
  receipts.
- Lifted manual-review proof-step counts into the repair storage-kernel status.
  Control surfaces can now read the current repair queue's proof-phase shape
  from the top-level status object instead of drilling into docket items.
- Added dispatch status/action counts and execution receipt status counts to
  DatasetKernel repair dispatch plans. Side-effect-free repair previews and
  execution receipts now expose their routing shape without requiring callers
  to scan dispatch or receipt rows.
- Consolidated two over-small helper modules back into their larger
  responsibilities. Dispatch status/action counting now lives with the repair
  dispatcher, and read-plan failed-proof-step classification lives with
  read-plan policy, keeping the kernel organized by coarse responsibility while
  staying below the 1000-line budget without splitting coarse responsibilities too finely.

- Re-baselined the storage-kernel architecture budget to 1000 lines per coarse module/test file. The guard now rejects the older temporary ceiling, keeps production modules under the new budget, and moves only the oversized provider-runtime and projection-reader tests into coarse adjacent partitions.
- Tightened DatasetKernel write-time schema governance enforcement. Projection
  publish plans now reject transaction and row-event primitives whose
  schema-governance digest matches but schema version, field fingerprint,
  review state, or change status drift from the approved governance primitive,
  moving another read-side proof invariant into the database-style write gate.
- Consolidated the second-level StorageKernel proof-read module chain into
  four coarse proof modules: proof receipts, proof receipt models, proof
  surface refs, and proof surface ref models. The read-surface contract now
  depends on those coarse boundaries instead of recursive
  `active_view_read_receipt_ref_read_receipt_view_ref_read_receipt...`
  modules, and the architecture budget guard rejects that recursive module
  shape from returning.
- Consolidated the next StorageKernel proof-view layer into four coarse
  modules: proof views, proof view models, proof view reads, and proof view
  read models. Snapshot, trust, ref-update, view, read-manifest, and read-ledger
  proof responsibilities now live under those coarse database-style proof
  boundaries, and the architecture guard rejects the recursive
  `active_view_read_receipt_ref_read_receipt_view...` module shape from
  returning.
- Consolidated the StorageKernel active-view read-receipt ref layer into six
  coarse proof modules for receipt refs, ref reads, and ref read receipts plus
  their models. The former `active_view_read_receipt_ref...` snapshot, trust,
  read, read-ledger, receipt, receipt-ledger, and ref-update modules are now
  grouped by database proof responsibility, and the architecture guard rejects
  that recursive ref-file shape from returning.
- Consolidated the StorageKernel active-view read-receipt ledger and view layer
  into coarse proof read-receipt modules. The former receipt-ledger and
  receipt-view files now share one database-style read-receipt proof boundary,
  while the architecture guard rejects that temporary active-view
  read-receipt file shape from returning.
- Consolidated the StorageKernel active-view read manifest, read receipt, and
  read-ledger layer into coarse proof active-view read modules. The proof chain
  now treats read request, checkpointed read ledger, and read receipt as one
  database-style responsibility instead of four small active-view read files,
  and the architecture guard rejects those temporary files from returning.
- Consolidated the StorageKernel active-view trust gate, snapshot, and
  snapshot-ledger layer into coarse proof active-view modules. The proof chain
  now treats transaction-ref trust, snapshot drift, and checkpointed snapshot
  ledger as one database-style active-view responsibility, and the architecture
  guard rejects the older active-view snapshot file shape from returning.
- Consolidated StorageKernel transaction views and rollback manifests into a
  single transaction-views boundary. Head/target view projection and rollback
  delta manifests now share one database-style transaction view responsibility,
  and the architecture guard rejects the older split view/rollback file shape
  from returning.
- Consolidated StorageKernel transaction records and transaction ledger into
  the transaction fact boundary. Dataset/row-event transaction facts and their
  append-only checkpoint chain now live together, and the architecture guard
  rejects the older standalone transaction-ledger file shape from returning.
- Consolidated StorageKernel read surfaces and read-surface refs into the read
  surface boundary. Product-facing read contracts and their stable ref/update
  manifests now share one read-side kernel responsibility, and the architecture
  guard rejects the older standalone read-surface-ref file shape from returning.
- Consolidated StorageKernel database schema drift and relation-graph drift
  into their owning database schema and relation-graph boundaries. Schema
  baselines, schema drift audits, relation graph baselines, and graph drift
  audits now stay with the database structures they verify instead of living in
  separate tiny drift modules.
- Consolidated StorageKernel database constraint integrity into the database
  assembly/model boundary. Constraint-integrity issue types now live with the
  database model, and the table-level audit stays with the database assembly
  that creates constraints, indexes, and relation edges.
- Consolidated StorageKernel database record lookup into the database access
  boundary. Projection-integrity records, record indexes, and table record
  lookup now live with the rest of the database access surface instead of a
  separate records module.
- Consolidated StorageKernel database governance promotion and promotion ledger
  into the database governance boundary. Governance baseline drift, promotion
  gates, promotion manifests, ledger entries, and checkpoint reconciliation now
  share one governance responsibility instead of two extra tiny modules.
- Consolidated StorageKernel system-table model types into the system-table
  boundary. System-table ids, sources, relation-integrity summaries, and table
  column contracts now live with the system-table builder instead of a separate
  tiny model module.
- Consolidated StorageKernel read-surface model types into the read-surface
  boundary. Product-facing read-surface ids, contract summaries, ref records,
  drift audits, and ref-update manifests now live with the read-surface builder
  at 591 lines, while the architecture guard rejects the older
  read-surface-model file from returning.
- Consolidated StorageKernel transaction-ref model types into the
  transaction-ref boundary. Stable transaction refs, drift audits, update
  manifests, ledger entries, checkpoint drift, and reconciliation gates now live
  with the transaction-ref builders at 609 lines, while the architecture guard
  rejects the older transaction-ref-model file from returning.
- Consolidated StorageKernel primitive-projection model types into the
  projection boundary. Projection records, issue types, table audits, aggregate
  audits, and issue indexes now live with the projection audit builder at 263
  lines, while the architecture guard rejects the older projection-model file
  from returning.
- Consolidated StorageKernel database relation-graph model types into the
  relation-graph boundary. Relation edges, graph baselines, drift issues, and
  drift audits now live with dependency-order and lineage-index builders at 279
  lines, while the architecture guard rejects the older relation-graph-model
  file from returning.
- Consolidated StorageKernel transaction-view model types into the
  transaction-view boundary. Head/target transaction views, rollback manifests,
  view issues, and rollback blockers now live with the view and rollback
  builders at 300 lines, while the architecture guard rejects the older
  transaction-view-model file from returning.
- Consolidated StorageKernel transaction fact and ledger model types into the
  transaction boundary. Transaction ids, transaction records, ledger entries,
  chain audits, checkpoint drift, and reconciliation gates now live with the
  transaction and ledger builders at 502 lines, while the architecture guard
  rejects the older transactions-model file from returning.
- Consolidated StorageKernel database schema model types into the database
  schema boundary. Schema ids, table schema entries, schema baselines,
  expectations, and drift audits now live with the table-schema and schema-drift
  builders at 323 lines, while the architecture guard rejects the older
  database-schema-model file from returning.
- Consolidated StorageKernel active-view read-receipt-ref read-receipt model
  types into the read-receipt proof boundary. Receipt ids, read receipts,
  receipt-ledger entries, checkpoint drift audits, and reconciliation gates now
  live with the read-receipt builders at 475 lines, while the architecture guard
  rejects the older read-receipt-ref model file from returning.
- Consolidated StorageKernel active-view read model types into the active-view
  read proof boundary. Read manifests, read blockers, read receipts,
  read-ledger entries, checkpoint drift audits, and reconciliation gates now
  live with the active-view read builders at 580 lines, while the architecture
  guard rejects the older active-view-read model file from returning.
- Consolidated StorageKernel active-view read-receipt ledger/view model types
  into the read-receipt proof boundary. Receipt-ledger entries, ledger
  checkpoint drift audits, receipt views, view drift audits, and view
  reconciliation gates now live with the read-receipt builders at 657 lines,
  while the architecture guard rejects the older read-receipt model file from
  returning.
- Consolidated StorageKernel active-view trust/snapshot model types into the
  active-view proof boundary. Trust gates, snapshots, snapshot drift audits,
  snapshot-ledger entries, checkpoint drift audits, and reconciliation gates
  now live with the active-view builders at 682 lines, while the architecture
  guard rejects the older active-view model file from returning.
- Consolidated StorageKernel database-governance model types into the
  database-governance boundary. Governance audits, governance baselines,
  promotion gates, promotion manifests, promotion-ledger entries, checkpoint
  drift audits, and reconciliation gates now live with the governance builders
  at 658 lines, while the architecture guard rejects the older governance model
  file from returning.
- Consolidated StorageKernel active-view read-receipt-ref model types into the
  receipt-ref proof boundary. Stable receipt refs, ref drift audits, update
  manifests, update-ledger entries, checkpoint drift audits, and trust gates now
  live with the receipt-ref builders at 739 lines, while the architecture guard
  rejects the older receipt-ref model file from returning.
- Consolidated StorageKernel final proof surface-ref model types into the
  surface-ref proof boundary. Final receipt-view refs, ref drift audits, update
  manifests, update-ledger entries, checkpoint drift audits, and trust gates now
  live with the surface-ref builders at 792 lines, while the architecture guard
  rejects the older surface-ref model file from returning.
- Consolidated StorageKernel final proof receipt model types into the proof
  receipt boundary. Read receipts, receipt-ledger entries, checkpoint drift
  audits, receipt views, view drift audits, and reconciliation gates now live
  with the proof receipt builders at 814 lines, while the architecture guard
  rejects the older proof-receipt model file from returning.
- Re-cut StorageKernel active-view read-receipt-ref read-receipt view into two
  coarse proof boundaries instead of one bulky kernel. The final proof view and
  reconciliation builders now live in `platform_storage_kernel_proof_views.ts`
  at 316 lines, while view refs, ref-update ledgers, and trust gates live in
  `platform_storage_kernel_proof_view_refs.ts` at 739 lines. The older
  proof-views model file is removed and rejected by the architecture guard.
- Re-cut StorageKernel active-view read-receipt-ref reads into coarse
  snapshot/read proof boundaries. Ref snapshots and snapshot-ledger checkpoint
  reconciliation now live in `platform_storage_kernel_proof_receipt_ref_snapshots.ts`
  at 577 lines, while read manifests and read-ledger checkpoint reconciliation
  live in `platform_storage_kernel_proof_receipt_ref_reads.ts` at 496 lines.
  The older receipt-ref-reads model file is removed and rejected by the
  architecture guard.
- Re-cut StorageKernel active-view read-receipt-ref read-receipt view-ref reads
  into coarse snapshot/read proof boundaries. View-ref snapshots and
  snapshot-ledger checkpoint reconciliation now live in
  `platform_storage_kernel_proof_view_ref_snapshots.ts` at 588 lines, while
  view-ref read manifests and read-ledger checkpoint reconciliation live in
  `platform_storage_kernel_proof_view_reads.ts` at 508 lines. The older
  view-reads model file is removed and rejected by the architecture guard.
- Consolidated StorageKernel database table and constraint-integrity model
  types into the database assembly boundary. Database table ids, columns,
  constraints, indexes, database read model shape, and constraint-integrity
  audit records now live with the database assembly at 422 lines. The older
  database model file is removed and rejected by the architecture guard.
- Added a StorageKernel database read planner in the database access boundary.
  `platformStorageKernelDatabaseReadPlan` now gives product and provider
  readers a single database-style allow/block decision with requested,
  available, missing, and readable columns plus database readiness,
  constraint-integrity, and dependency-cycle blockers before record access.
- Extended the StorageKernel database access boundary with planned read
  results. `platformStorageKernelDatabaseReadResult` now couples the database
  read plan with table or record retrieval, returning records only when the
  planner allows the read and otherwise preserving the blocker-carrying plan.
- Promoted planned database reads to the public StorageKernel surface. The root
  barrel now exports `platformStorageKernelDatabaseReadPlan` and
  `platformStorageKernelDatabaseReadResult`, while the facade guard keeps their
  implementations in database access instead of growing the database barrel.
- Connected the public catalog storage-database contract to planned database
  read results. The shared catalog context now carries ready and partial
  `platformStorageKernelDatabaseReadResult` evidence so contract tests prove
  catalog reads pass through a database-style plan before exposing records.
- Removed direct database record helpers from the DatasetKernel public-contract
  helper surface. Contract tests no longer import table-record index, records,
  or record lookup helpers; the facade guard now keeps that layer on planned
  database read results.
- Removed direct database record helpers from the public StorageKernel database
  barrel and root package surface. The low-level helpers remain in database
  access for internal tests, while product-facing imports must use planned
  database read results.
- Added database-style row projection to planned read results.
  `platformStorageKernelDatabaseReadResult` now returns `rows`, `row`, and
  `rowCount` derived only from `readableColumnIds`, so public callers can
  consume a column-shaped result set without reaching for raw record helpers.
- Added a stable result digest to planned database read results. The digest
  ties database id/version, table id, schema digest, readable columns, and row
  values into one comparable string so result sets can be audited without
  exposing direct record helper access.
- Added column-contract metadata to planned database read results. Read results
  now carry typed readable columns, required flags, ordinals, and primary-key
  markers alongside projected rows, keeping product reads on a database-shaped
  contract instead of raw record inspection.
- Added deterministic primary-key ordering to planned database read results.
  Results now declare `orderBy` and sort records/rows by the table primary key
  before digesting, so repeated reads get stable row order independent of
  projection record insertion order.
- Added primary-key cursor paging to planned database read results. Read
  results now carry `page` metadata with `limit`, `afterRecordId`, `hasMore`,
  and `nextAfterRecordId`, and result digests include the page contract so
  paged reads stay auditable.
- Added required-cell integrity reporting to planned database read results.
  When readiness gates are explicitly relaxed, read results now surface
  `rowIntegrityStatus`, `cellIssueCount`, and `cellIssues` for rows missing
  required readable column values instead of silently returning undefined cells.
- Consolidated planned read-result readiness onto the result contract. Read
  results now expose an aggregate `issueCount`, and `status` becomes `partial`
  whenever either the read plan blocks or row-cell integrity reports issues.
- Added read-result column type enforcement for projected cells. The database
  access boundary now reports `invalid_column_type` cell issues when relaxed
  reads expose values that do not match the declared readable column type.
- Connected schema-governance drift checks to planned database reads. Read
  plans now accept expected schema baselines or schema expectations, expose
  schema-drift status and schema ids, and block record access on drift.
- Connected relation-graph drift checks to planned database reads. Read plans
  now accept expected relation-graph baselines, expose relation-graph drift
  status and baseline evidence, and block record access on dependency drift.
- Added DatasetKernel-aligned recommended actions to StorageKernel database read
  plans. Ready reads recommend `serve_current_view`, readiness blockers
  recommend `refresh_materialization`, projection-shape blockers recommend
  `repair_projection`, and governance blockers recommend `repair_governance`.
- Added stable audit digests to StorageKernel database read plans. `planDigest`
  now captures the database version, requested/readable columns, governance
  baseline digests, decision, recommended action, and blocker summary.
- Bound planned read-result digests to their read-plan digest, so identical
  rows read under different governance baselines now produce distinct audited
  result fingerprints.
- Added row/cell integrity evidence to planned read-result digests. Result
  fingerprints now include row integrity status, cell issue counts, and
  per-cell issue fingerprints alongside the row values.
- Re-cut StorageKernel database read-plan contract and policy into a coarse
  `platform_storage_kernel_database_read_plan.ts` boundary. Database access
  keeps catalog and record execution, while read-plan types, blocker policy,
  recommended actions, and plan digests now live together below 1000 lines.
- Added enum-domain constraints to StorageKernel database columns. System and
  primitive table enum columns now expose allowed values, schema digests include
  those domains, and planned read results report `invalid_enum_value` cell
  issues when relaxed reads surface values outside the database contract.
- Materialized StorageKernel provider-relation system tables into the planned
  database read path. The catalog read model now carries provider relation,
  relation-index, and relation-integrity rows, and database read results page
  them by their declared primary keys instead of leaving system tables as
  schema-only metadata.
- Materialized StorageKernel primitive-projection system tables through the
  same catalog `systemTableRecords` contract. Projection integrity,
  integrity-index, and record-index system tables now read through planned
  database results instead of database access carrying projection-system-table
  special cases.
- Tightened planned database read-result paging so cursors are part of the
  audited read contract. Invalid limits and missing `afterRecordId` cursors now
  surface page-integrity issues, return no page rows, and enter the result
  digest instead of looking like normal empty reads.
- Tightened planned database read-result row identity. System-table reads now
  preserve raw rows before index lookup, and relaxed reads report
  `duplicate_primary_key` row-integrity issues when primary-key values repeat
  instead of silently collapsing duplicate rows through a record index.
- Split planned database read-result integrity into explicit page, row, and
  cell layers. Row integrity now covers primary-key identity only, cell
  integrity covers required/type/enum value checks, and result digests carry
  the three layers separately.
- Tightened planned database point reads so missing `recordId` lookups surface
  `missing_record` row-integrity issues. A primary-key point read can no longer
  return a ready empty result when the requested record is absent.
- Tightened planned database read shapes so primary-key point reads and cursor
  paging cannot be mixed. Supplying `recordId` with `limit` or `afterRecordId`
  now produces a page-integrity conflict instead of returning an ambiguous
  partial page.
- Tightened planned database column projection so duplicate requested columns
  are blocked by the read planner. Duplicate column ids now produce
  `duplicate_column` projection issues before row projection can collapse them
  into a single object key.
- Tightened planned database column projection so explicitly empty `columnIds`
  are blocked as `empty_projection` instead of being treated like an omitted
  column list. Omitting `columnIds` still means default table columns.
- Added a StorageKernel read-result contract summary over planner, page, row,
  and cell issues. Product surfaces can now distinguish `serve_current_view`,
  `blocked_plan`, and `partial_result` without reassembling low-level issues.
- Bound StorageKernel read-result contracts to a stable `readContractDigest`
  that includes the governed plan digest and page/row/cell integrity statuses.
- Added a read-plan governance contract status and digest over constraint
  integrity, schema drift, relation-graph drift, and dependency cycles.
- Exposed read-plan governance issue types directly so repair and scheduling
  callers can route governance defects without parsing the digest string.
- Bound read-plan governance issue types into the governance digest, keeping
  scheduler routing and audit fingerprints on the same contract.
- Bound read-plan governance status into the same digest so scheduler audits
  can compare ready/partial state without inferring it from issue counters.
- Moved read-plan governance contract assembly into the read-plan boundary so
  database access only orchestrates planner inputs instead of owning governance
  digest construction.
- Added a read-plan recommended-action digest that binds decision, action,
  governance contract, and blocker issues for scheduler and repair-intent
  auditing.
- Bound read-plan recommended-action digests to the exact read-plan id so
  scheduler and repair audits stay scoped to the planned read shape.
- Exposed read-plan recommended-action issue types and bound them into the
  action digest, giving scheduler and repair flows a compact blocker route.
- Centralized read-plan recommended-action contract assembly in the read-plan
  boundary, leaving database access to orchestrate inputs instead of composing
  action issue routes and digests itself.
- Bound read-plan recommended-action digests to the full plan digest, so action
  audits change whenever the governed planner fingerprint changes.
- Added a root read-plan contract digest over planner, governance, and action
  digests so scheduler audits can compare one stable database-read contract.
- Centralized read-plan object assembly behind the read-plan boundary, reducing
  database access back to context preparation while keeping files under budget.
- Added public-surface guards for database read-plan/read-result contract types
  so product callers can rely on the unified StorageKernel read contract.
- Bound database read-result digests to the root read-plan contract digest and
  guarded public catalog reads against losing that root contract.
- Centralized read-result contract assembly, compacted it into one factory,
  guarded page/row issue types, and removed flat contract fields.
- Canonicalized read-plan contracts behind the plan contract object and added
  the recommended-action contract there.
- Added equality filters to planned database reads, carrying filter scope,
  missing-filter blockers, ordered/paged execution, and public filter exports.
- Split database-read tests into coarse plan/result partitions while keeping
  both files under the 1000-line budget.
- Tightened filter planning to fail closed for unsupported operators, malformed
  values, JSON targets, duplicate filter columns, and invalid enum values.
- Added canonical record/filter access-path evidence, residual point predicates,
  execution counts, and stable filter fingerprints to read contracts.
- Tightened WHERE execution: filters now match through column schema, avoid
  string coercion, and can target table columns outside the returned projection.
- Added `point_read_filter_conflict` planning so contradictory point reads and
  primary-key WHERE predicates fail closed before result execution.
- Fixed point-read residual misses so existing records filtered out by WHERE
  return clean empty reads instead of `missing_record`.

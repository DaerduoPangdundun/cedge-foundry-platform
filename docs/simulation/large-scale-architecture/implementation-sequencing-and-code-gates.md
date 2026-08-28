# Implementation Sequencing And Code Gates 设计

日期：6-25

## 目标

当前 `core.simulation` 已经有较完整的设计地图，但进入代码阶段前必须控制顺序。第一批代码只应该把现有地基变得更可替换、更可验证，而不是直接上 PostgreSQL、worker、地图或 proposal。

本文件定义从设计切到代码的阶段顺序和每个阶段的进入/退出闸门。

## 总原则

- 设计先行，代码后写。
- 第一批代码只加 contract 和拆分，不扩大产品面。
- 每个文件必须低于 1000 行，800 行进入拆分预警。
- 不接真实对象，除非进入 snapshot adapter 阶段。
- 不接真实写入，除非进入 proposal bridge 阶段。
- 不接 TimescaleDB/PostGIS，除非压测证明需要。
- 每一阶段必须有验证命令和回滚路径。

## Phase 0: Freeze Current Foundation

目标：

- 确认当前 shared contract、service、store、route、tests 仍然通过。
- 不新增能力，只锁定基线。

允许改动：

```text
tests
docs
minor type exports
```

不允许：

```text
new API endpoints
PostgreSQL schema
UI feature
snapshot adapter
runner implementation
```

退出条件：

```text
focused simulation tests pass
api typecheck pass
root typecheck pass
diff check pass
line count under 1000
```

## Phase 1: Store Contract Tests

目标：

- 把 `SimulationStore` 行为做成 reusable contract suite。
- 让 memory store 通过 contract suite。
- 不改变 public API。

允许改动：

```text
simulation_store_contract.test.ts
simulation_store.test.ts
test fixtures
minor store exports if needed
```

不允许：

```text
PostgresSimulationStore
schema migration
metric rollup
runner
snapshot
```

退出条件：

```text
contract suite covers scope isolation
contract suite covers commitTick atomic semantics
contract suite covers stale conflict
contract suite covers query filters
contract suite covers defensive copy
all files under 1000 lines
```

## Phase 2: Store File Split

状态：已完成第一轮拆分。

目标：

- 把 interface、errors、memory implementation 拆开。
- 为 PostgreSQL store 留出位置，但不实现 PostgreSQL。

允许改动：

```text
simulation_store.ts
memory_simulation_store.ts
simulation_store_errors.ts
imports in platform_simulation.ts
```

不允许：

```text
new behavior
schema migration
route behavior change
```

退出条件：

```text
focused simulation tests unchanged
contract suite still passes
platform_simulation.ts remains below 800 if possible
store files under 600 target
```

## Phase 3: Service Internal Split

状态：已完成第一轮拆分。

目标：

- 防止 `platform_simulation.ts` 继续长成巨文件。
- 拆出 validation、tick builder、limits。

允许改动：

```text
simulation_validation.ts
simulation_tick_builder.ts
simulation_limits.ts
simulation_errors.ts
```

不允许：

```text
new API endpoints
new adapter behavior
PostgreSQL store
```

退出条件：

```text
public response shape unchanged
all existing tests pass
platform_simulation.ts line count decreases
new files under 600 target
```

## Phase 4: API Boundary Tests

状态：已完成第一轮 route guard 测试加固。

目标：

- 补 route 层 read/write 权限和 project scope 验证。
- 不新增 endpoint，只巩固当前 endpoint。

允许改动：

```text
routes/simulation.test.ts
shared route test helpers
```

不允许：

```text
metric series endpoint
spatial endpoint
proposal endpoint
UI route
```

退出条件：

```text
capabilities open path tested
write without projectId rejected
viewer write rejected
member write succeeds
route does not call service after failed access
```

## Phase 5: PostgreSQL Design-To-Code Gate

Status: started 6-25. The current pass adds the PostgreSQL ledger
baseline and a non-wired `PostgresSimulationStore`; runtime defaults still use
the detached memory store until integration tests and readiness gates exist.

目标：

- 只在 store contract 稳定后开始 PostgreSQL store。

进入条件：

```text
Phase 1 complete
Phase 2 complete
schema design reviewed
RLS/readiness plan exists
backup/restore runbook exists
```

第一批允许改动：

```text
schema migration draft
postgres_simulation_store skeleton
readiness descriptor
postgres contract tests marked integration
```

Current code pass:

```text
apps/api/schema/baseline/45_simulation_runtime.sql
apps/api/src/platform/simulation/postgres_simulation_readiness.ts
apps/api/src/platform/simulation/postgres_simulation_runtime.ts
apps/api/src/platform/simulation/postgres_simulation_store.ts
apps/api/src/platform/simulation/postgres_simulation_store.integration.test.ts
apps/api/src/presets/core/platform_core_runtime_simulation_postgres.integration.test.ts
apps/api/src/routes/simulation_postgres.integration.test.ts
npm run db:simulation:persistence:test
SimulationStore methods accept optional tenant/project scope for PostgreSQL RLS
GET /api/simulations/capabilities exposes runtime/store/schema/migrations readiness descriptor
configured PostgreSQL route gate injects store/schema/migrations readiness evidence
PLATFORM_SIMULATION_PERSISTENCE_MODE=postgres wires platform core runtime to configured PostgreSQL simulation
PostgreSQL route gate proves failed project access does not call Postgres-backed simulation service
no capability persistence flip
no TimescaleDB/PostGIS
```

不允许：

```text
TimescaleDB
PostGIS
proposal bridge
worker runner
```

## Phase 6: Snapshot Adapter Gate

进入条件：

```text
snapshot-materializer-contract.md reviewed
object-set-snapshot-materializer/README.md reviewed before object_set code
run creation failure semantics tested
scope access options defined
snapshot size limits defined
```

第一批允许改动：

```text
simulation_snapshot_materializer.ts
simulation_snapshot_materializer.test.ts
manual materializer tests
object_set materializer skeleton only after object_set design review
```

当前完成状态：

```text
manual snapshot materializer fills lineage without real object reads
manual snapshot materializer rejects unauditable snapshot summaries
materializer failure does not create a simulation run
default detached runtime remains unchanged
object_set materializer design folder defines getSavedObjectSet-only boundary
object_set materializer skeleton calls getSavedObjectSet with scoped access
object_set access denied response creates no run
PlatformSimulationService still does not import PlatformObjectService
simulation route createRun passes ObjectSet use access without reading ObjectSet
runtime object/analysis/simulation service types split keeps platform_runtime_services.ts at 1000 lines
```

不允许：

```text
service direct object reads
full object JSON in run.snapshot
proposal generation
```

## Phase 7: Runner Gate

进入条件：

```text
runner-worker-contract.md reviewed
store commit semantics stable
limits stable
worker job model designed
```

第一批允许改动：

```text
simulation_tick_runner.ts
simulation_runner_diagnostics.ts
simulation_worker_contract.ts
simulation_worker_coordinator.ts
simulation_worker_job_lifecycle.ts
simulation_worker_store.ts
memory_simulation_worker_store.ts
simulation_worker_commit_handoff.ts
simulation_worker_service_commit.ts
simulation_worker_callback_contract.ts
simulation_worker_callback_route_contract.ts
simulation_worker_callback_service.ts
postgres_simulation_worker_store.ts
simulation_worker_pending_commit_recovery.ts
simulation_worker_output_replay.ts
simulation_worker_output_replay_source.ts
simulation_worker_output_replay_chain.ts
simulation_worker_output_replay_query_runtime_handler.ts
memory_simulation_worker_output_replay_source.ts
simulation_worker_output_replay_query_route_contract.ts
simulation_runtime_capability_descriptor.ts
platform_simulation.ts
simulation_worker_closed_loop_test_helpers.ts
simulation_worker_pending_commit_scheduler.ts
simulation_worker_pending_commit_executor.ts
simulation_worker_pending_commit_batch_executor.ts
simulation_worker_pending_commit_diagnostics.ts
simulation_worker_pending_commit_retry_policy.ts
simulation_worker_pending_commit_retry_state.ts
simulation_worker_pending_commit_reload.ts
simulation_worker_pending_commit_reload_planner.ts
simulation_worker_pending_commit_reload_diagnostics.ts
simulation_worker_pending_commit_retry_application.ts
simulation_worker_pending_commit_recovery_cycle.ts
simulation_worker_pending_commit_recovery_cycle_summary.ts
simulation_worker_pending_commit_recovery_cycle_event.ts
simulation_worker_pending_commit_recovery_cycle_event_sink.ts
simulation_worker_pending_commit_recovery_cycle_event_sink_memory.ts
simulation_worker_pending_commit_recovery_scheduler.ts
simulation_worker_pending_commit_recovery_scheduler_runner.ts
simulation_worker_pending_commit_recovery_scheduler_state.ts
simulation_worker_pending_commit_recovery_scheduler_state_runner.ts
simulation_worker_pending_commit_recovery_scheduler_failure_event.ts
simulation_worker_pending_commit_recovery_scheduler_failure_event_sink.ts
simulation_worker_pending_commit_recovery_scheduler_failure_event_sink_memory.ts
simulation_worker_pending_commit_recovery_scheduler_timer.ts
simulation_worker_pending_commit_recovery_scheduler_timer_node.ts
simulation_worker_pending_commit_recovery_scheduler_runtime_wiring.ts
simulation_worker_pending_commit_recovery_scheduler_runtime_config.ts
simulation_worker_pending_commit_recovery_scheduler_runtime_env.ts
simulation_worker_pending_commit_recovery_scheduler_shutdown_hook.ts
simulation_worker_pending_commit_recovery_scheduler_process_lifecycle.ts
simulation_worker_pending_commit_recovery_scheduler_status.ts
simulation_tick_runner.test.ts
simulation_worker_contract.test.ts
simulation_worker_coordinator.test.ts
simulation_worker_job_lifecycle.test.ts
simulation_worker_store_contract.test.ts
simulation_worker_store.test.ts
simulation_worker_commit_handoff.test.ts
simulation_worker_service_commit.test.ts
simulation_worker_service_commit_orchestration.test.ts
simulation_worker_callback_contract.test.ts
simulation_worker_callback_route_contract.test.ts
simulation_worker_callback_service.test.ts
postgres_simulation_worker_store.integration.test.ts
simulation_worker_pending_commit_recovery.test.ts
simulation_worker_output_replay.test.ts
simulation_worker_output_replay_source.test.ts
simulation_worker_output_replay_chain.test.ts
simulation_worker_output_replay_query_runtime_handler.test.ts
memory_simulation_worker_output_replay_source.test.ts
simulation_worker_output_replay_query_route_contract.test.ts
simulation_runtime_capability_descriptor.test.ts
platform_simulation.test.ts
simulation_worker_minimal_closed_loop.test.ts
simulation_worker_pending_commit_scheduler.test.ts
simulation_worker_pending_commit_executor.test.ts
simulation_worker_pending_commit_batch_executor.test.ts
simulation_worker_pending_commit_diagnostics.test.ts
simulation_worker_pending_commit_retry_policy.test.ts
simulation_worker_pending_commit_retry_state.test.ts
simulation_worker_pending_commit_reload.test.ts
simulation_worker_pending_commit_reload_planner.test.ts
simulation_worker_pending_commit_reload_diagnostics.test.ts
simulation_worker_pending_commit_retry_application.test.ts
simulation_worker_pending_commit_recovery_cycle.test.ts
simulation_worker_pending_commit_recovery_cycle_summary.test.ts
simulation_worker_pending_commit_recovery_cycle_event.test.ts
simulation_worker_pending_commit_recovery_cycle_event_sink.test.ts
simulation_worker_pending_commit_recovery_cycle_event_sink_memory.test.ts
simulation_worker_pending_commit_recovery_scheduler.test.ts
simulation_worker_pending_commit_recovery_scheduler_runner.test.ts
simulation_worker_pending_commit_recovery_scheduler_state.test.ts
simulation_worker_pending_commit_recovery_scheduler_state_runner.test.ts
simulation_worker_pending_commit_recovery_scheduler_failure_event.test.ts
simulation_worker_pending_commit_recovery_scheduler_failure_event_sink.test.ts
simulation_worker_pending_commit_recovery_scheduler_failure_event_sink_memory.test.ts
simulation_worker_pending_commit_recovery_scheduler_timer.test.ts
simulation_worker_pending_commit_recovery_scheduler_timer_node.test.ts
simulation_worker_pending_commit_recovery_scheduler_runtime_wiring.test.ts
simulation_worker_pending_commit_recovery_scheduler_runtime_config.test.ts
simulation_worker_pending_commit_recovery_scheduler_runtime_env.test.ts
simulation_worker_pending_commit_recovery_scheduler_shutdown_hook.test.ts
simulation_worker_pending_commit_recovery_scheduler_process_lifecycle.test.ts
simulation_worker_pending_commit_recovery_scheduler_status.test.ts
simulation_runtime_capability_descriptor.ts
simulation_runtime_capability_descriptor.test.ts
platform_runtime_scheduler_lifecycle.ts
platform_runtime_scheduler_lifecycle.test.ts
simulation_worker_pending_commit_recovery_scheduler_runtime_service.ts
simulation_worker_pending_commit_recovery_scheduler_runtime_service.test.ts
platform_core_runtime_services.test.ts
manual/inline runner contract tests
diagnostics shape
worker result envelope hash tests
worker coordinator decision tests
worker job lifecycle transition tests
worker job/result store boundary tests
worker result commit handoff tests
worker service commit payload builder tests
worker service commit orchestration order tests
worker callback request contract tests
worker callback route contract tests
worker callback service flow tests
worker callback output replay persistence wiring tests
worker callback HTTP route registration tests
worker callback runtime handler composition tests
postgres worker store integration gate
pending commit recovery tests
pending commit queue view tests
output replay adapter tests
output replay source resolver tests
output replay source chain tests
output replay query runtime handler tests
memory output replay source tests
output replay query route contract tests
worker closed-loop runtime capability descriptor tests
simulation capabilities worker surface readiness tests
minimal closed-loop output replay evidence proof tests
pending recovery scheduler planner tests
pending recovery executor tests
pending recovery batch executor tests
pending recovery diagnostics sink tests
pending recovery retry policy tests
pending recovery retry state provider tests
pending recovery due-work query tests
pending recovery pending-result reload tests
pending recovery reload-to-planner adapter tests
pending recovery reload skip diagnostics tests
pending recovery retry decision application tests
pending recovery bounded cycle tests
pending recovery cycle observability summary tests
pending recovery cycle observability event tests
pending recovery cycle observability sink tests
pending recovery cycle observability memory sink adapter tests
pending recovery scheduler tick planner tests
pending recovery one-shot scheduler runner tests
pending recovery scheduler state store tests
pending recovery state-backed one-shot scheduler runner tests
pending recovery scheduler failure observability tests
pending recovery scheduler timer registration tests
pending recovery production timer adapter tests
pending recovery runtime timer wiring tests
pending recovery runtime timer config parser tests
pending recovery runtime timer env mapping tests
pending recovery runtime timer shutdown hook tests
pending recovery process signal lifecycle adapter tests
pending recovery scheduler status capability tests
pending recovery runtime capability descriptor integration tests
pending recovery runtime preset lifecycle entry tests
pending recovery runtime service factory tests
pending recovery state-backed runner dependency factory tests
pending recovery runtime env adapter invocation tests
pending recovery core runtime attachment implementation tests
pending recovery PostgreSQL scheduler state persistence tests
pending recovery core runtime PostgreSQL scheduler state injection tests
pending recovery PostgreSQL retry state persistence tests
pending recovery PostgreSQL output replay source tests
worker callback to output replay persistence wiring tests
worker callback HTTP route registration tests
worker callback runtime handler composition tests
worker callback idempotent replay tests
worker callback lease token validation tests
worker callback lease expiry tests
worker job claim acquisition tests
worker pull route contract tests
worker job enqueue service tests
worker job enqueue runtime handler tests
worker job manual enqueue route contract tests
worker route test split keeps worker control-plane route coverage out of the main simulation route test file
worker job query service tests
worker job query runtime handler tests
worker job query route contract tests
worker result query service tests
worker result query runtime handler tests
worker result query route contract tests
```

当前完成状态：

```text
manual tick request remains valid with none runner
inline runner output is additive and committed by service
runner output limit violation creates no partial tick
runner receives no SimulationStore handle
runner diagnostics are normalized into tick.diagnostics
diagnostic count overflow creates no partial tick
worker result envelope computes stable outputHash
worker coordinator decides ready/already/conflict without store writes
worker job lifecycle is explicit without DB/schema changes
worker job/result store is explicit without queue poller or ledger commit
worker result commit handoff adds outputHash evidence without committing ledger
worker service commit payload builder prepares commit data without calling commitTick
worker service commit orchestration marks result only after commitTick succeeds
worker callback request contract normalizes input before service orchestration
worker callback route contract matches path/access before full route registration
worker callback service flow records and commits without public service or HTTP route
worker job/result PostgreSQL persistence gate is designed before route registration
pending commit recovery separates replay, mark-committed, and conflict outcomes
pending commit queue view lists recoverable results without claiming or committing
output replay adapter validates replayed worker output before recovery commit
output replay source resolver normalizes external replay output without source-specific storage
output replay source chain orders replay sources without scheduler, locks, or routes
output replay query runtime handler checks scoped run/result evidence before source-chain diagnostics without routes, scheduler, recovery mutation, or real-world object access
memory output replay source stores callback-written replay envelopes behind the same source interface without PostgreSQL, route, scheduler, recovery mutation, or real-world object access
output replay query route delegates read-scoped evidence checks through an injected handler without UI, scheduler, recovery mutation, result-list payload expansion, or real-world object access
worker closed-loop runtime capability descriptor advertises route and minimal-closed-loop readiness metadata without UI, scheduler, worker pool, metrics, leader election, or real-world object access
simulation capabilities worker surface readiness reports worker and replay evidence surfaces without live probes, UI, scheduler, rollups, spatial computation, proposal bridge, or real-world object access
minimal closed-loop output replay evidence proof resolves callback-written replay evidence through the replay query handler without adding routes, UI, scheduler, recovery mutation, or real-world object access
pending recovery scheduler planner classifies work without loops, locks, routes, or store writes
pending recovery executor handles one work item without batch loop, lease, route, or schema
pending recovery batch executor bounds already-planned work without queue reads, lease, route, or schema
pending recovery diagnostics sink maps outcomes without retry state, route, schema, or store writes
pending recovery retry policy classifies diagnostics without queue writes, route, schema, or scheduler loop
pending recovery retry state provider stores retry state behind an interface without PostgreSQL, route, or scheduler loop
pending recovery due-work query filters retry_wait states without loading pending results, lease, route, or schema
pending recovery result reload maps due retry state back to planner evidence without claim, lease, route, or schema
pending recovery reload-to-planner adapter maps ready reload outcomes to planner work and keeps reload skips separate
pending recovery reload skip diagnostics maps reload skips to diagnostics without retry state writes, route, schema, or scheduler loop
pending recovery retry decision application writes retry state only through provider without route, schema, claim, lease, or scheduler loop
pending recovery bounded cycle composes due query, reload, planner, executor, diagnostics, and retry application without route, schema, claim, lease, or scheduler loop
pending recovery cycle observability summary counts cycle outcomes without store reads, route, schema, claim, lease, or scheduler loop
pending recovery cycle observability event wraps summary as a stable event without logs, metrics store, route, schema, claim, lease, or scheduler loop
pending recovery cycle observability sink records events only through an injected interface without logger, metrics store, route, schema, claim, lease, or scheduler loop
pending recovery cycle observability memory sink adapter records defensive in-memory event copies without external writes, route, schema, claim, lease, or scheduler loop
pending recovery scheduler tick planner chooses disabled, already_running, run_once, or wait without timer, route, schema, claim, lease, or cycle invocation
pending recovery one-shot scheduler runner invokes bounded cycle only for run_once without timer, route, schema, claim, or lease
pending recovery scheduler state store records inProgress, started, completed, and failure state without timer, route, schema, ownership, or external writes
pending recovery state-backed one-shot scheduler runner reads scheduler state and records started/completed/failed state without timer, route, schema, claim, or lease
pending recovery scheduler failure observability records failure events through injected sinks without logger, metrics store, route, schema, claim, or lease
pending recovery timer registration design defines lifecycle, shutdown, and code gate without registering timers or runtime wiring
pending recovery timer registration uses an injected timer driver to call the state-backed wrapper without global timers, runtime wiring, route, schema, claim, or lease
pending recovery production timer adapter design separates Node timer API adaptation from runtime wiring, configuration, route, schema, claim, or lease
pending recovery production timer adapter wraps Node timer APIs behind the injected timer driver without starting the scheduler facade, runtime wiring, route, schema, claim, or lease
pending recovery runtime timer wiring design defines enablement, shutdown, status, and single-process limits without runtime code, route, schema, claim, or lease
pending recovery runtime timer wiring code gate provides explicit disabled-by-default lifecycle control without runtime preset auto-start, route, schema, claim, or lease
pending recovery runtime timer config parser normalizes raw enabled and interval values without environment reads, runtime preset imports, route, schema, claim, or lease
pending recovery runtime timer env mapper maps env-like objects to raw config without reading process.env, runtime preset imports, route, schema, claim, or lease
pending recovery runtime timer shutdown hook registers injected host lifecycle callbacks to stop runtime wiring without process signal binding, runtime preset imports, route, schema, claim, or lease
pending recovery process signal lifecycle adapter maps injected process-like signals to host lifecycle callbacks without importing Node process, runtime preset, route, schema, claim, or lease
pending recovery scheduler status capability builds defensive read-only snapshots without route, runtime preset, PostgreSQL, scheduler state store, timer facade, process, claim, or lease
pending recovery runtime capability descriptor advertises status metadata through the simulation service without routes, runtime preset wiring, PostgreSQL, timer start, process binding, claim, or lease
pending recovery runtime preset lifecycle entry keeps simulation scheduler disabled by default and only starts an already-composed service through injected config without concrete runner, route, schema, process, claim, or lease
pending recovery runtime service factory composes normalized config, injected timer driver, and injected state-backed runner without attaching to core preset services, env reads, route, schema, process, claim, or lease
pending recovery state-backed runner dependency factory turns injected recovery dependencies into a timer-facing runner without core attachment, env reads, route, PostgreSQL, Node timer, process, claim, or lease
pending recovery runtime env adapter invocation maps env-like input, parses config, composes the state-backed runner, and creates a runtime service without process.env, core attachment, route, PostgreSQL, Node timer, process, claim, or lease
pending recovery core runtime service attachment implementation attaches a default-disabled memory-scope scheduler service without PostgreSQL scheduler state, route, UI, metrics, claim, lease, or leader election
pending recovery PostgreSQL scheduler state persistence stores scheduler state behind the existing state-store interface without worker result persistence changes, core injection, route, UI, metrics, claim, lease, or leader election
pending recovery core runtime PostgreSQL scheduler state injection attaches PostgreSQL ledger, worker result, and scheduler state adapters while keeping retry state, replay source persistence, route, UI, metrics, claim, lease, and leader election separate
pending recovery PostgreSQL retry state persistence stores retry state behind the provider interface and injects it in PostgreSQL simulation mode while keeping replay source persistence, route, UI, metrics, claim, lease, and leader election separate
pending recovery PostgreSQL output replay source stores replay envelopes behind the source interface and injects it in PostgreSQL simulation mode while keeping callback wiring, route, UI, metrics, claim, lease, and leader election separate
worker callback to output replay persistence writes callback envelopes after result creation and before ledger commit while keeping route, UI, metrics, claim, lease, and leader election separate
worker callback HTTP route registration delegates normalized callbacks through an injected handler while keeping runtime handler composition, idempotency, UI, metrics, claim, lease, and leader election separate
worker callback runtime handler composition loads runs and delegates to the callback service through injected stores while keeping idempotency, worker tokens, UI, metrics, claim, lease, and leader election separate
worker callback idempotent replay reuses existing result evidence and repairs output replay before ledger commit while keeping worker tokens, UI, metrics, claim, lease, and leader election separate
worker callback lease token validation checks callback claims against existing job lease evidence before result/replay/ledger side effects while keeping token issuance, UI, metrics, claim, lease ownership, and leader election separate
worker callback lease expiry rejects stale new result evidence while allowing valid pending replay repair after expiry without adding claim-next-job, UI, metrics, lease ownership, or leader election
worker job claim acquisition leases one oldest queued or retry_wait job through the worker store while keeping scheduler loops, routes, UI, metrics, priority queues, and leader election separate
worker pull route contract delegates one HTTP claim request through an injected handler while keeping scheduler loops, worker pools, UI, metrics, and leader election separate
worker job enqueue service creates one idempotent next-tick queued job through the worker store while keeping scheduler loops, worker pools, routes, UI, metrics, priority queues, and leader election separate
worker job enqueue runtime handler loads scoped run evidence and delegates to the enqueue service while keeping routes, scheduler loops, worker pools, UI, metrics, priority queues, and leader election separate
worker job manual enqueue route delegates one write-scoped request through an injected handler while keeping scheduler loops, worker pools, UI, metrics, priority queues, and leader election separate
worker route test split moves callback, claim, and manual enqueue route tests into an independent file while keeping production behavior unchanged
worker job query service reads bounded run-scoped worker job state through the worker store while keeping routes, UI, metrics, scheduler loops, worker pools, and leader election separate
worker job query runtime handler loads scoped run evidence before worker job reads while keeping routes, UI, metrics, scheduler loops, worker pools, and leader election separate
worker job query route delegates read-scoped list/get requests through an injected handler while keeping UI, metrics, scheduler loops, worker pools, queue mutation, and leader election separate
worker result query service reads bounded worker result records through keyed store operations while keeping routes, UI, replay payload reads, scheduler loops, worker pools, and leader election separate
worker result query runtime handler loads scoped run evidence before worker result reads while keeping routes, UI, replay payload reads, scheduler loops, worker pools, and leader election separate
worker result query route delegates read-scoped list/get requests through an injected handler while keeping UI, replay payload reads, scheduler loops, worker pools, queue mutation, and leader election separate
```

不允许：

```text
runner direct commitTick
runner direct proposal
runner direct source writes
```

## Phase 7B: API-Owned Playable Loop Proof

Status: design gate added 2026-07-04.

Goal:

```text
Prove the town sandbox can bootstrap, advance, read snapshot/world state,
observe optional worker evidence, and feed B-side proof summaries through a
single backend-owned ledger/read-model path before larger city behavior is
added.
```

Entry conditions:

```text
Phase 7 worker route/query/write surfaces exist
town bootstrap and town read-model services exist
shared simulation guards/builders are the public contract boundary
api-owned-playable-loop-proof-boundary.md reviewed
api-owned-loop-and-profile-boundary-test-spec.md reviewed
```

Allowed first changes:

```text
API closed-loop proof tests for town bootstrap -> advance -> snapshot/world
sim-sandbox runtime tests for worker evidence readiness and authority gates
foundry-web closed-loop proof tests for worker write and ledger evidence drift
test groups A/B/C from api-owned-loop-and-profile-boundary-test-spec.md
small helper extraction from App composition into runtime helpers if needed
shared simulation guard/path changes only when tests prove a contract gap
```

Not allowed:

```text
new city-scale population generation
new AI resident generation
new UI surface
proposal bridge writes
direct real-world object writes
TimescaleDB/PostGIS
worker pool orchestration
leader election
```

Exit conditions:

```text
bootstrap returns backend-ledger committed tick plus coherent townSnapshot/townWorld
advance moves the same run ledger and direct snapshot/world reads observe the advanced state
worker evidence can be attached and read without replacing the normal ledger snapshot path
sim-sandbox automation remains gated for client_projection and zero-commit backend ledgers
B-side reports preserve ledger authority, committed tick, worker write, and callback commit evidence
packages/shared rebuilt before API typecheck when shared runtime values change
test groups A/B/C have passing evidence or documented remaining gaps
focused API, sim-sandbox, foundry-web, typecheck, and diff checks pass
```

Current evidence:

```text
apps/api/src/routes/simulation_town_loop.test.ts now covers bootstrap and advance readback
apps/api/src/routes/simulation_town_bootstrap.test.ts now covers bootstrap ObjectSet/source/readiness/preview proof
apps/api/src/routes/simulation_worker_minimal_closed_loop.test.ts now covers worker callback/result/replay evidence feeding town snapshot/world
apps/sim-sandbox-web/src/runtime/townRunStatus.test.ts now covers client_projection, zero-commit ledger, committed ledger, and worker-evidence-only automation gates
apps/foundry-web/src/features/simulation/clients/simulationSystemDraftPlanningClosedLoopProofSummary.test.ts now covers ledger and worker evidence survival through B-side proof summaries
apps/foundry-web/src/features/simulation/clients/simulationSystemDraftPlanningClosedLoopProofBundleDiff.test.ts now covers ledger and worker evidence drift in B-side proof bundle diffs
```

## Phase 7C: Scenario Profile Read Model Boundary

Status: design gate added 2026-07-04.

Goal:

```text
Define which read-model concepts belong to generic core simulation mechanics
and which stay inside profile-specific town, city, factory, supply-chain, or
throughput modules before broader profile expansion begins.
```

Entry conditions:

```text
Phase 7B API-owned playable loop proof boundary reviewed
town read-model services exist as profile-owned modules
shared simulation contract already separates generic guards from town responses
scenario-profile-read-model-boundary.md reviewed
api-owned-loop-and-profile-boundary-test-spec.md reviewed
```

Allowed first changes:

```text
contract tests that reject wrong profile response kinds
architecture checks that keep town imports out of generic core files
test groups D/E from api-owned-loop-and-profile-boundary-test-spec.md
small profile-neutral envelope helpers only when two profiles need the same shape
town read-model tests proving town fields remain profile-owned
documentation updates for profile ownership and promotion criteria
```

Not allowed:

```text
new city/factory/supply-chain endpoints before the boundary tests exist
moving resident/district/facility/policy semantics into generic core contracts
weakening town response guards to accept arbitrary profile JSON
profile registry runtime loading
AI-generated profile entities
new UI profile navigation
```

Exit conditions:

```text
generic simulation contracts remain free of profile-specific domain fields
town response guards remain explicit and kind-specific
profile-owned API/runtime modules are listed and bounded
promotion criteria require at least two profile consumers and tests
test groups D/E have passing evidence or documented remaining gaps
focused shared/API/sandbox typecheck and diff checks pass when code changes
```

Current evidence:

```text
apps/api/src/routes/simulation.test.ts now keeps generic simulation route proof under 600 lines
apps/api/src/routes/simulation_town_loop.test.ts owns town bootstrap -> advance -> snapshot/world route proof
apps/api/src/routes/simulation_town_bootstrap.test.ts owns town bootstrap ObjectSet/source/readiness/preview proof
apps/api/src/routes/simulation_worker_closed_loop_test_helpers.ts shares the route harness across profile-owned route proof files
tools/architecture_checks/import_boundary_checks.test.mjs now covers generic shared simulation export rejection for town-specific field names
tools/quality/check_architecture_boundaries.mjs runs checkSimulationSharedContractProfileNeutrality on packages/shared/src/simulation.ts
tools/architecture_checks/import_boundary_checks.test.mjs now covers generic shared/foundry-web simulation client rejection of sim-sandbox town runtime imports
tools/quality/check_architecture_boundaries.mjs runs checkSimulationGenericClientTownRuntimeBoundary across TypeScript imports
tools/architecture_checks/import_boundary_checks.test.mjs now covers future city/factory/supply-chain profile module layout rejection from generic simulation core
tools/quality/check_architecture_boundaries.mjs runs checkSimulationFutureProfileModuleLayout before scanning imports
```

## Phase 8: Metric/Spatial/Proposal Gates

进入条件：

```text
metric/spatial/proposal design docs reviewed
API/UI workflow docs reviewed
capacity/readiness docs reviewed
```

按顺序进入：

```text
metric raw query hardening
metric series/rollup
spatial semantic adapter
proposal bridge draft
```

不要同时开三条重型分支。

Current evidence:

```text
apps/api/src/platform/simulation/platform_simulation.ts now normalizes raw metric queries before store reads
apps/api/src/platform/simulation/platform_simulation.test.ts now covers metric query tick-range and scope-pair rejection plus trimmed query values
apps/api/src/routes/simulation.test.ts now covers raw metric route 400 responses for inverted tick ranges and scopeId without scopeType
apps/api/src/platform/simulation/simulation_metric_rollup_query_service.ts now enforces the same scope-pair query contract before rollup raw metric reads
packages/shared/src/simulation.ts and simulation_metric_rollup_query_service.ts now expose rollup sourceMetricCount/sourceTruncated so dashboard series can detect bounded raw metric truncation
packages/shared/src/simulation.ts, apps/api/src/routes/simulation.ts, and simulationMetricSeriesClient.ts now expose a read-scoped metric-series endpoint with distinct response kind and the same bounded source visibility contract
apps/foundry-web/src/features/simulation/clients/simulationMinimalClosedLoopClient.ts now accepts seriesQuery, plans load_metric_series, and returns series evidence through the existing rollups readiness surface
packages/shared/src/simulation.ts and simulation_semantic_spatial_query_service.ts now expose spatial sourceStateCount/sourceTruncated so semantic region membership reads can detect bounded state truncation
packages/shared/src/simulation.ts, apps/api/src/routes/simulation.ts, and simulationSpatialClient.ts now expose semantic spatial region summaries with sourceStateCount/sourceTruncated before any PostGIS adapter is attached
```

## 每次代码前检查

提交代码前先写下：

```text
Phase:
Files touched:
Expected line counts:
New public API:
Real-world read path:
Real-world write path:
Contract test:
Focused verification:
Rollback path:
```

如果任何项不清楚，回到设计，不写代码。

## 验证命令基线

第一批代码默认至少运行：

```text
npx tsx --test apps/api/src/platform/simulation/*.test.ts apps/api/src/routes/simulation.test.ts apps/api/src/core/runtime/runtime_capabilities.test.ts
npm --prefix apps/api run typecheck
npm run typecheck
git diff --check
```

涉及前端时再加：

```text
npm --prefix apps/foundry-web run typecheck
```

涉及 docs 时加：

```text
rg -n "[ \t]+$" docs/simulation docs/README.md
```

## 不做清单

下一批代码不要做：

- 新增 UI。
- 新增 PostgreSQL schema。
- 新增 snapshot adapter。
- 新增 runner worker。
- 新增 proposal bridge。
- 一次性重构所有 simulation 文件。

先用 contract test 和拆分把地基变稳。

## 结论

代码阶段的第一目标不是增加功能，而是让现有地基更可替换、更可验证、更不容易长成巨文件。只有 Phase 1 到 Phase 4 稳住后，才适合接 PostgreSQL、snapshot、runner 和 proposal。

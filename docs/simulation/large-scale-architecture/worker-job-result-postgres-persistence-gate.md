# Worker Job Result PostgreSQL Persistence Gate

## 目的

worker job/result store 已经有内存实现和服务内 callback flow，但大规模 worker 模式不能长期依赖进程内 Map。下一步需要把 job/result 放进 PostgreSQL，同时继续保持它只是仿真计算控制面，不是主 ledger，也不是公共调度 API。

本文件定义第一版 PostgreSQL persistence gate：

- job/result 表只保存 worker 调度和回调证据。
- 完整仿真 tick 仍由 simulation ledger 表提交。
- `ready_to_commit` result 可以进入内部 service commit helper。
- callback route、scheduler、worker pool、真实对象读写都不在本 gate 内。

## 当前阶段

允许落最小 Postgres worker store：

```text
apps/api/schema/baseline/45_simulation_runtime.sql
apps/api/src/platform/simulation/postgres_simulation_worker_store.ts
apps/api/src/platform/simulation/postgres_simulation_worker_store.integration.test.ts
apps/api/src/platform/simulation/simulation_worker_store_contract.test.ts
apps/api/src/platform/simulation/simulation_worker_store.test.ts
```

允许同步：

```text
apps/api/schema/baseline/00_reset_and_schema_status.sql
apps/api/schema/baseline/80_storage_parameters.sql
apps/api/schema/baseline/99_row_level_security.sql
docs/simulation/large-scale-architecture/README.md
docs/simulation/large-scale-architecture/implementation-sequencing-and-code-gates.md
```

当前不做：

```text
HTTP callback route registration
PlatformSimulationService public worker method
scheduler claimNextJob
worker pool selection
priority queue
large worker output blob store
cross-store transaction wrapper with ledger commit
UI job/result pages
```

## 表边界

第一版只需要两张当前态表：

```text
platform_simulation_worker_jobs
platform_simulation_worker_results
```

它们属于 `45_simulation_runtime.sql`，和 simulation ledger 同一 schema 模块，但职责不同：

```text
ledger tables -> committed scenario/run/tick/event/metric/state facts
worker tables -> pending or terminal compute-control records
```

不要把 job/result 混进 `platform_simulation_ticks`，也不要让 result 表保存完整 worker output。完整 output 在第一阶段只经过 normalized callback、decision、handoff 和 ledger commit helper。

## Job Table

列化字段：

```text
organization_id
space_id
job_id
run_id
scenario_id
tick_index
status
attempt
max_attempts
rule_pack_id
input_hash
lease_owner
lease_token
lease_expires_at
output_hash
last_error
payload
created_at
updated_at
completed_at
```

主键：

```text
organization_id
space_id
job_id
```

约束：

```text
tick_index > 0
attempt >= 0
max_attempts > 0
status in queued, leased, retry_wait, succeeded, failed, cancelled, expired, conflict
```

索引：

```text
run/tick lookup:
  organization_id, space_id, run_id, tick_index, job_id

status listing:
  organization_id, space_id, status, updated_at, job_id

lease expiration review:
  organization_id, space_id, status, lease_expires_at, job_id
```

第一版 store 仍然只支持显式 `leaseJob(jobId)`，不提供 `claimNextJob`。状态索引是为后续 scheduler 预留，不改变当前 API。

## Result Table

列化字段：

```text
organization_id
space_id
result_id
job_id
run_id
tick_index
status
decision_kind
output_hash
input_hash
worker_version
diagnostics
payload
created_at
completed_at
committed_at
duration_ms
```

主键：

```text
organization_id
space_id
result_id
```

幂等唯一键：

```text
organization_id
space_id
run_id
tick_index
output_hash
```

约束：

```text
tick_index > 0
duration_ms is null or duration_ms >= 0
status in pending_commit, committed, duplicate, conflict, failed, not_ready
```

索引：

```text
job result listing:
  organization_id, space_id, job_id, created_at, result_id

tick result listing:
  organization_id, space_id, run_id, tick_index, created_at, result_id

pending commit review:
  organization_id, space_id, status, created_at, result_id
```

## Store Semantics

Postgres store 必须满足和内存 store 相同的 contract：

```text
createJob rejects duplicate jobId
getJob returns defensive payload copy
listJobs filters runId/scenarioId/tickIndex/status and orders by createdAt, jobId
leaseJob applies lifecycle helper
applyDecisionToJob applies lifecycle helper
cancelJob applies lifecycle helper
expireJob applies lifecycle helper
createResult is idempotent on runId + tickIndex + outputHash
createResult rejects reused resultId with different output evidence
markResultCommitted is idempotent for committed result
markResultCommitted rejects non pending_commit result
```

Postgres implementation should load payload, run the same lifecycle helper as memory, then update both column fields and payload together. This keeps one source of semantic truth and avoids SQL-only state machines drifting from TypeScript state machines.

## Transaction Boundary

Each store method owns one small database write transaction or single statement. It does not combine job/result with ledger commit yet.

Current order in callback service remains:

```text
applyDecisionToJob
createResult
commitSimulationWorkerServiceTick for ready_to_commit only
```

If `commitSimulationWorkerServiceTick` fails after `createResult`, the result remains `pending_commit`. This is intentional for the first gate. A later transaction-alignment gate can discuss whether job/result/ledger should share one PostgreSQL transaction when all stores are Postgres-backed.

## RLS And Tenant Scope

Tables must include:

```text
organization_id
space_id
```

and use the same tenant policy shape as other simulation tables:

```text
organization_id = platform_current_organization_id()
space_id = platform_current_space_id()
```

This gate does not introduce project/resource columns to worker tables. Project access is still enforced before run/job/result orchestration, and run visibility remains owned by simulation service/route boundaries.

## Integration Gate

The integration test must be skip-by-default, using the existing flag:

```text
FOUNDRY_SIMULATION_POSTGRES_TEST=1
FOUNDRY_DATABASE_URL or DATABASE_URL
```

It should reuse the worker store contract suite so memory and Postgres cannot diverge.

Cleanup order:

```text
delete platform_simulation_worker_results
delete platform_simulation_worker_jobs
```

No scenario/run rows are required for this first contract because worker store contract is intentionally decoupled from ledger visibility.

## 后续升级

后续再进入：

```text
scheduler explicit job selection
lease expiration sweeper
pending_commit recovery
worker output blob references
Postgres transaction alignment with ledger commit
HTTP callback route adapter
worker auth token validation
readiness.workers
query-plan diagnostics for worker tables
```

这些升级必须在本 gate 的 contract 通过后再接，不要把 scheduler、route 和 storage 一次性混成一个入口。

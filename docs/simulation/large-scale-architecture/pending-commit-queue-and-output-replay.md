# Pending Commit Queue And Output Replay

## 目的

pending commit recovery helper 已经能处理一个已知 result，但系统还缺一个安全的队列视图：scheduler 或人工修复工具后续需要知道哪些 result 等待恢复，同时不能把恢复扫描、output blob、ledger commit 和 HTTP callback 混到同一个入口。

本文件定义第一版 pending commit queue 与 output replay 边界：

- result store 只新增 `listPendingCommit(limit)` 队列视图。
- 队列只返回轻量 `SimulationWorkerResultRecord`。
- 完整 worker output 仍不写入 result record。
- recovery retry 必须由调用方提供 replayed `ready_to_commit` decision。
- output replay/blob reference 只做设计，不在本阶段落 blob store。

## 当前阶段

允许落最小 store 查询：

```text
apps/api/src/platform/simulation/simulation_worker_store.ts
apps/api/src/platform/simulation/memory_simulation_worker_store.ts
apps/api/src/platform/simulation/postgres_simulation_worker_store.ts
apps/api/src/platform/simulation/simulation_worker_store_contract.test.ts
```

允许同步：

```text
docs/simulation/large-scale-architecture/README.md
docs/simulation/large-scale-architecture/implementation-sequencing-and-code-gates.md
```

当前不做：

```text
pending recovery scheduler
claimPendingCommit
skip locked queue leasing
worker output blob storage
outputRef column
HTTP route idempotent response
UI pending recovery page
```

## Queue View

第一版 store 方法：

```text
listPendingCommit(limit)
```

语义：

```text
status == pending_commit
decisionKind == ready_to_commit
order by createdAt asc, resultId asc
limit is bounded by caller input
returns defensive copies
```

它不是 claim/lease：

```text
no lock
no status mutation
no scheduler ownership
no retry attempt increment
no ledger commit
```

这样 scheduler 后续可以先用它做只读恢复发现，再单独设计 claim/lease/lock 顺序。

## PostgreSQL Path

PostgreSQL result table 已经有索引：

```text
platform_simulation_worker_results_pending_idx
organization_id, space_id, status, created_at, result_id
```

第一版查询使用：

```text
organization_id
space_id
status = pending_commit
decision_kind = ready_to_commit
order by created_at, result_id
limit
```

不需要新增 schema。后续如果 `decision_kind` 过滤成为高频成本，再单独评估复合索引，不在本阶段提前扩大索引面。

## Output Replay

`pending_commit` result 只保存 lightweight evidence，不保存完整 output：

```text
outputHash
diagnostics
workerVersion
inputHash
jobId
runId
tickIndex
```

后续 output replay 来源可以是：

```text
worker output blob store
worker callback replay cache
deterministic worker recompute
external object storage by outputHash
```

但恢复 helper 只接受已恢复出来的 `ready_to_commit` decision，不直接知道 blob store。

## Future Output Reference

未来可以给 result record 增加 output reference，但本阶段不落字段：

```text
outputRef.kind
outputRef.uri
outputRef.outputHash
outputRef.sizeBytes
outputRef.expiresAt
outputRef.contentType
```

边界要求：

```text
outputRef never replaces outputHash
outputRef does not grant write access to real objects
outputRef is resolved by replay adapter, not result store
result store remains metadata and evidence store
```

## Recovery Integration

后续 scheduler 大致顺序：

```text
1. listPendingCommit(limit)
2. load run and optional committed tick evidence
3. try mark committed if ledger already has matching outputHash
4. resolve output replay reference when needed
5. call recoverSimulationWorkerPendingCommit
```

本阶段只实现第 1 步。

## Contract Tests

当前 store contract 必须覆盖：

```text
listPendingCommit returns only pending ready results
listPendingCommit excludes committed and failed results
listPendingCommit applies limit
listPendingCommit returns defensive copies
memory and Postgres stores share the same contract
```

## 后续升级

后续再进入：

```text
output replay adapter contract
worker output blob metadata schema
pending recovery scheduler
claimPendingCommit with lock ordering
callback route idempotent response shape
readiness and metrics for pending age
```

在 output replay 来源清楚前，不要让 route 或 scheduler 自动重提 ledger commit。

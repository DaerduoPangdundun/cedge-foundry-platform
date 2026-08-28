# Pending Commit Recovery And Transaction Alignment

## 目的

worker callback service 当前顺序是：

```text
applyDecisionToJob
createResult
commitSimulationWorkerServiceTick
markResultCommitted
```

如果 ledger commit 在 `createResult` 之后失败，result 会停在 `pending_commit`。这是第一阶段刻意保留的恢复点，但它不能被 scheduler 或 HTTP route 随意重放，因为 result record 只保存轻量 evidence，不保存完整 worker output。

本文件定义 pending commit recovery 的第一版边界：

- recovery 只处理一个已知 `pending_commit` result。
- 如果 ledger 已经有相同 outputHash evidence，只标记 result committed。
- 如果 tick 仍是 next tick，必须拿到 replayed ready decision 才能重试 commit。
- 如果没有 replayed output，返回 `needs_output_replay`，不伪造 commit payload。
- 不在本阶段做跨 store transaction，也不接 scheduler/route。

## 当前阶段

允许落最小内部 helper：

```text
apps/api/src/platform/simulation/simulation_worker_pending_commit_recovery.ts
apps/api/src/platform/simulation/simulation_worker_pending_commit_recovery.test.ts
```

允许同步：

```text
docs/simulation/large-scale-architecture/README.md
docs/simulation/large-scale-architecture/implementation-sequencing-and-code-gates.md
```

当前不做：

```text
pending_commit scanner
background scheduler
HTTP callback response recovery
worker output blob storage
transaction wrapper across job/result/ledger
PostgreSQL advisory locks
UI recovery panel
```

## 为什么不能直接重提

`SimulationWorkerResultRecord` 当前保存：

```text
resultId
jobId
runId
tickIndex
status
outputHash
decisionKind
diagnostics
workerVersion
timestamps
```

它不保存：

```text
events
metrics
statePatches
full runnerOutput
```

因此 pending result 本身只能证明：

```text
哪个 worker outputHash 被接受为 ready_to_commit
这个 result 是否已经被 marked committed
```

它不能重建完整 `SimulationTickCommit`。如果要重试 ledger commit，调用方必须提供 replayed `ready_to_commit` decision，或者未来从 worker output blob store 重新加载完整 output。

## Recovery 输入

helper 输入：

```text
pending result record
current run
optional committed tick evidence
optional ready_to_commit decision
ledger store
result store
limits
tickId
simTime
startedAt
completedAt
committedAt
```

它不读取：

```text
HTTP request
worker auth
project service
object service
job scheduler
worker output blob store
```

## Decision Flow

顺序固定：

```text
1. ignore non pending_commit result
2. reject run mismatch
3. if result tick <= current run tick:
   3.1 matching committed outputHash evidence -> markResultCommitted
   3.2 missing evidence -> conflict
   3.3 different evidence -> conflict
4. if result tick > current tick + 1:
   return waiting_for_prior_tick
5. if result tick == current tick + 1:
   5.1 no ready decision -> needs_output_replay
   5.2 ready decision present -> prepare handoff and commitSimulationWorkerServiceTick
```

## Outcomes

第一版 outcome：

```text
committed
marked_committed
needs_output_replay
waiting_for_prior_tick
skipped
conflict
```

`committed` 表示 helper 成功重试 ledger commit，并且 result 已由 commit helper 标记为 committed。

`marked_committed` 表示 ledger 早已提交当前 tick，diagnostics 中存在 matching `worker.output_hash` evidence，因此只需要补 result status。

`needs_output_replay` 表示 result 是 next tick，但没有 replayed runner output，不能安全 commit。

`waiting_for_prior_tick` 表示 result 是未来 tick，需要先推进前序 tick。

`skipped` 表示传入 result 不是 pending ready result，helper 不处理。

`conflict` 表示 current run 或 committed tick evidence 与 pending result 不一致。

## Transaction Alignment

第一版仍保持分段事务：

```text
worker result transaction
ledger commit transaction
result mark committed transaction
```

这会产生可恢复窗口：

```text
ledger committed, mark committed failed -> recovery can mark committed from outputHash evidence
result created, ledger commit failed -> recovery needs replayed output before retry
```

后续如果所有 store 都是 Postgres-backed，可以讨论：

```text
single tenant client
select run for update
select result for update
insert ledger rows
mark result committed
commit one DB transaction
```

但这个升级必须等 route、scheduler、result output replay 和 lock ordering 都清楚以后再做。否则会把 callback route 变成一个难以审计的大事务入口。

## Contract Tests

当前 helper 必须覆盖：

```text
next tick with ready decision commits ledger and marks result committed
next tick without ready decision returns needs_output_replay
past tick with matching outputHash marks result committed without ledger commit
past tick with missing or mismatched evidence returns conflict
future tick returns waiting_for_prior_tick
non pending result returns skipped
```

## 后续升级

后续再进入：

```text
pending recovery scheduler
worker output blob reference on result
transaction alignment design with Postgres client handoff
callback route idempotent response shape
readiness and metrics
```

在这些完成前，HTTP callback route 仍不应该承担 pending recovery 的复杂逻辑。

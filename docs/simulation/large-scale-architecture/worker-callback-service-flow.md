# Worker Callback Service Flow

## 目的

callback request 和 route contract 已经拆开，但真正处理 worker result 仍需要一个 service 内部流程。这个流程不能暴露成 HTTP route，也不能直接进入 `PlatformSimulationService` public surface，否则 auth、job store、result store、coordinator 和 ledger commit 会再次混在一起。

本文件定义 worker callback service flow：

- 输入必须已经通过 callback request contract。
- run/job/current committed tick evidence 由调用方加载。
- coordinator 只产出 decision。
- job store 只保存 job 状态转换。
- result store 只保存轻量 result evidence。
- 只有 `ready_to_commit` 会进入内部 commit helper。

## 当前阶段

允许落最小内部 helper：

```text
apps/api/src/platform/simulation/simulation_worker_callback_service.ts
apps/api/src/platform/simulation/simulation_worker_callback_service.test.ts
```

当前不做：

```text
HTTP route registration
PlatformSimulationService public method
project access lookup
worker auth token validation
PostgreSQL transaction wrapper
background scheduler
retry queue
UI response shape
```

## 输入

helper 输入：

```text
normalized callback request
run
optional committedTick evidence
worker job store
worker result store
ledger store
limits
resultId
tickId
simTime
decisionAt
startedAt
completedAt
committedAt
```

它不读取：

```text
route request
auth session
project service
object service
proposal bridge
```

## 顺序

内部顺序必须固定：

```text
1. assert callback run matches loaded run
2. load job by callback jobId
3. assert job matches callback run/tick
4. decideSimulationWorkerResult
5. applyDecisionToJob
6. createSimulationWorkerResultRecord
7. resultStore.createResult
8. if ready_to_commit:
   prepareSimulationWorkerCommitHandoff
   commitSimulationWorkerServiceTick
9. otherwise return recorded decision
```

## Outcome

第一阶段只需要两种 outcome：

```text
committed
recorded
```

`committed` 表示 ledger commit succeeded 且 result 已标记 committed。

`recorded` 表示 callback evidence 已入 result store，但没有推进 run tick。它覆盖：

```text
already_committed
conflict
not_ready
failed_result
```

## Failure Semantics

必须保证：

```text
missing job -> no result, no commit
job mismatch -> no result, no commit
decision/job transition failure -> no result, no commit
result create failure -> no commit
commitTick failure -> result remains pending_commit
```

第一阶段不做跨 store transaction。PostgreSQL 阶段必须把 job/result/ledger 写入顺序重新放进 transaction gate 讨论。

## Contract Tests

当前 helper 必须覆盖：

```text
ready_to_commit callback commits ledger and marks result committed
failed_result callback records result without commit
already_committed callback records duplicate without commit
missing job fails before result create
job mismatch fails before result create
commit failure leaves result pending_commit
```

## 后续升级

后续再进入：

```text
PlatformSimulationService internal method
HTTP route adapter
worker token validation
PostgreSQL transaction alignment
idempotent callback response shape
observability and readiness
```

这些要在 service flow helper 稳定后再接，不要把第一版 route 写成大一统入口。

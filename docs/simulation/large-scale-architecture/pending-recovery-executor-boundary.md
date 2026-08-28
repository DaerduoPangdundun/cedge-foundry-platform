# Pending Recovery Executor Boundary

日期：2026-06-25

## 目的

pending recovery planner 已经能把 pending result 分成 work item。下一层需要定义如何执行单个 work item，但仍然不能进入后台循环、并发调度、queue claim、lease table 或 route。

本文件定义第一版 pending recovery executor boundary：

- executor 只执行一个 planner work item。
- executor 不从 result store 拉取 pending 队列。
- executor 不加载 run 或 committed tick evidence。
- executor 不注册后台循环、HTTP route、lease 或 claim。
- executor 不决定 retry/backoff/dead-letter。

## 当前阶段

允许落最小 executor helper：

```text
apps/api/src/platform/simulation/simulation_worker_pending_commit_executor.ts
apps/api/src/platform/simulation/simulation_worker_pending_commit_executor.test.ts
```

允许同步：

```text
apps/api/src/platform/simulation/simulation_worker_pending_commit_scheduler.ts
docs/simulation/large-scale-architecture/README.md
docs/simulation/large-scale-architecture/implementation-sequencing-and-code-gates.md
```

当前不做：

```text
background scheduler loop
batch executor
bounded concurrency
queue claim
lease table
retry metadata table
PostgreSQL schema change
HTTP route
```

## Executor Input

executor 输入必须由调用方提前准备：

```text
planner work item
replay sources
recovery timestamps and limits
ledger/result stores needed by recovery helper
```

executor 不负责：

```text
listPendingCommit
load run evidence
load committed tick evidence
construct replay source implementations
choose batch size
```

## Work Item Execution

executor 只处理两个可执行 work item：

```text
replay_then_recover
recover_from_ledger_evidence
```

执行规则：

```text
replay_then_recover -> source chain -> if ready then recovery helper
recover_from_ledger_evidence -> recovery helper
```

source chain 返回非 `ready` 时，executor 必须返回 blocked outcome，不继续调用 recovery helper。这样 `not_found`、`source_unavailable`、`invalid_replay`、`mismatch` 和 `not_ready` 都不会被误当成可提交结果。

## Non-Executable Items

以下 work item 当前只回传，不执行：

```text
wait_for_prior_tick
missing_run_evidence
conflict
skip
```

这些 item 未来可以进入 diagnostics sink、retry policy 或 conflict policy，但本阶段不写任何持久化状态。

## Relationship To Existing Helpers

executor 是组合层，不重写已有语义：

```text
source lookup semantics -> resolveSimulationWorkerOutputReplaySourceChain
commit and mark semantics -> recoverSimulationWorkerPendingCommit
work classification -> planSimulationWorkerPendingCommitRecoveryItem
```

executor 不直接调用：

```text
normalizeSimulationWorkerResultEnvelope
prepareSimulationWorkerCommitHandoff
commitTick
markResultCommitted except through recovery helper
```

## Performance Position

当前 executor 只保证单 item 串行执行：

```text
one work item in
one outcome out
no concurrency
no queue mutation
no retry state
```

未来吞吐扩展应该放到下一层 batch executor：

```text
bounded concurrency
source readiness circuit breaker
per-kind metrics
retry and dead-letter policy
claim/lease schema
```

## Contract Tests

当前测试必须覆盖：

```text
ready replay commits through recovery helper
missing replay source blocks recovery
ledger evidence marks past result committed
non-executable work item does not call sources or stores
```

## 后续升级

后续再进入：

```text
diagnostics sink
retry policy
claim/lease schema design
bounded scheduler loop
```

即使 batch executor 存在，也不要把 executor 直接接到后台循环或 route；后台调度仍需要单独的 scheduler loop 设计。

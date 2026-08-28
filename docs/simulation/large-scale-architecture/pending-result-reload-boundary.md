# Pending Result Reload Boundary

日期：2026-06-25

## 目的

due-work query 已经能从 retry state 中找出到期的 `retry_wait`。下一层需要把这些 retry state 的 `resultId` 重新加载成 planner 可消费的 evidence，但不能在这里 claim、lease、执行 recovery 或注册 scheduler loop。

本文件定义第一版 pending result reload boundary：

- reload 只根据 `resultId` 加载 worker result。
- reload 只根据 result 的 `runId` 加载 run evidence。
- reload 可选加载 committed tick evidence。
- reload 不调用 planner、executor 或 batch executor。
- reload 不读取 pending_commit 队列。
- reload 不 claim、lease、写 retry state 或修改 result/job 状态。

## 当前阶段

允许落最小 reload helper：

```text
apps/api/src/platform/simulation/simulation_worker_pending_commit_reload.ts
apps/api/src/platform/simulation/simulation_worker_pending_commit_reload.test.ts
```

允许同步：

```text
docs/simulation/large-scale-architecture/README.md
docs/simulation/large-scale-architecture/implementation-sequencing-and-code-gates.md
docs/simulation/large-scale-architecture/due-work-query-boundary.md
```

当前不做：

```text
queue claim or lease
pending result polling
PostgreSQL schema change
scheduler loop
HTTP route
recovery execution
retry state mutation
```

## Reload Input

reload 输入：

```text
retryState
resultStore.getResult
runStore.getRun
optional committedTickStore.getCommittedTick
```

`retryState.resultId` 是唯一入口。reload 不通过 run/tick 扫描 worker results。

## Reload Output

单条 reload 结果：

```text
ready
missing_result
missing_run
run_mismatch
```

`ready` 必须包含：

```text
retryState
item: SimulationWorkerPendingCommitSchedulerItem
```

这样下一层可以直接调用 planner。

## Committed Tick Evidence

如果提供 committed tick loader，并且：

```text
result.tickIndex <= run.currentTick
```

reload 可以尝试加载 committed tick evidence，并把它放进 scheduler item。找不到 committed tick 不阻断 reload；后续 recovery helper 会把缺失 ledger evidence 判为 conflict。

## Batch Rule

batch reload 只按输入顺序逐条 reload：

```text
input order preserved
no concurrency
no claim
no mutation
```

并发、claim、retry state 更新和 scheduler pacing 都留给后续边界。

## Contract Tests

当前测试必须覆盖：

```text
loads result and run into scheduler item
loads committed tick evidence for past/current tick when loader exists
returns missing_result when result cannot be loaded
returns missing_run when run cannot be loaded
preserves batch order
```

## 后续升级

后续再进入：

```text
reload-to-planner adapter
retry state persistence design
claim/lease schema design
bounded scheduler loop
```

在 claim/lease schema 完成前，不要让 reload helper 标记 work ownership。

`reload-to-planner adapter` 进入代码阶段后，reload helper 仍然保持只加载 evidence；adapter 负责把 `ready` outcome 交给 planner，并把 missing result/run 等情况保留成结构化 skip。

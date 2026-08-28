# Due Work Query Boundary

日期：2026-06-25

## 目的

retry state provider 已经能保存 pending recovery 的 retry 状态。下一层需要回答哪些 `retry_wait` 已经到期，可以重新进入 planner/batch，但仍然不能直接读取 pending_commit 队列、claim work、注册 scheduler loop 或定义数据库 schema。

本文件定义第一版 due-work query boundary：

- due query 只读取 retry state。
- due query 只返回到期的 retry states。
- due query 不加载 worker result。
- due query 不执行 recovery。
- due query 不 claim、lease 或写 queue 状态。

## 当前阶段

允许扩展最小 memory provider：

```text
apps/api/src/platform/simulation/simulation_worker_pending_commit_retry_state.ts
apps/api/src/platform/simulation/simulation_worker_pending_commit_retry_state.test.ts
```

允许同步：

```text
docs/simulation/large-scale-architecture/README.md
docs/simulation/large-scale-architecture/implementation-sequencing-and-code-gates.md
docs/simulation/large-scale-architecture/retry-state-provider-boundary.md
```

当前不做：

```text
PostgreSQL due-work query
pending result loading
queue claim or lease
scheduler loop
HTTP route
worker job/result mutation
```

## Query Input

due query 输入保持最小：

```text
now
limit
```

`now` 由调用方提供，避免 helper 自己读取 wall clock。`limit <= 0` 返回空列表，避免无界扫描。

## Selection Rule

只有以下 state 可以返回：

```text
status == retry_wait
nextRetryAt <= now
```

以下 state 不返回：

```text
pending
dead_letter
completed
retry_wait without nextRetryAt
retry_wait with nextRetryAt in the future
```

## Ordering

排序规则必须稳定：

```text
nextRetryAt ascending
resultId ascending as tie breaker
```

这样未来 scheduler 即使分批读取，也能得到可预测顺序。

## Relationship To Scheduler

未来 scheduler 可以组合：

```text
listDueRetryStates(now, limit)
load pending result evidence by resultId
plan work item
execute batch
diagnostics
retry policy
put retry state
```

due query 当前不做这些步骤。它只告诉调用方哪些 retry state 到期。

## Contract Tests

当前测试必须覆盖：

```text
filters only retry_wait states due at or before now
orders by nextRetryAt then resultId
limit bounds output
memory provider returns defensive copies
```

## 后续升级

后续再进入：

```text
reload skip diagnostics adapter
retry state persistence design
claim/lease schema design
bounded scheduler loop
```

即使 pending result reload boundary 存在，也不要让 due query 直接加载 worker result。

即使 reload-to-planner adapter 存在，也不要让 due query 直接调用 planner；due query 的唯一职责仍然是返回到期 retry state。

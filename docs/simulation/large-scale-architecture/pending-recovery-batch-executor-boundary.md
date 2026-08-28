# Pending Recovery Batch Executor Boundary

日期：2026-06-25

## 目的

single item executor 已经能执行一个 pending recovery work item。下一层需要定义如何执行一批已经规划好的 work items，但仍然不能变成后台 scheduler、queue claim、lease table 或 retry system。

本文件定义第一版 pending recovery batch executor boundary：

- batch executor 只消费调用方传入的 work items。
- batch executor 不调用 `listPendingCommit`。
- batch executor 不加载 run、tick 或 replay source evidence。
- batch executor 不写 retry/backoff/dead-letter 状态。
- batch executor 不注册后台循环、HTTP route、lease 或 claim。

## 当前阶段

允许落最小 batch executor helper：

```text
apps/api/src/platform/simulation/simulation_worker_pending_commit_batch_executor.ts
apps/api/src/platform/simulation/simulation_worker_pending_commit_batch_executor.test.ts
```

允许同步：

```text
docs/simulation/large-scale-architecture/README.md
docs/simulation/large-scale-architecture/implementation-sequencing-and-code-gates.md
docs/simulation/large-scale-architecture/pending-recovery-executor-boundary.md
```

当前不做：

```text
background scheduler loop
queue claim
lease table
retry metadata table
PostgreSQL schema change
HTTP route
diagnostics sink
```

## Batch Input

batch executor 输入必须已经由上游准备好：

```text
workItems
limit
maxConcurrency
sources
recovery context
```

其中 `workItems` 来自 planner，`sources` 和 `recovery context` 传给 single item executor。batch executor 不负责构造这些依赖。

## Execution Rule

第一版 batch executor 只做机械调度：

```text
1. take workItems up to limit
2. run each item through single item executor
3. bound concurrent executions by maxConcurrency
4. return outcomes in input order
```

`limit <= 0` 返回空 batch。`maxConcurrency <= 0` 按 1 处理，避免调用方传错参数后形成未定义行为。

## Outcome Shape

batch outcome 必须包含：

```text
outcomes
plannedCount
executedCount
skippedByLimit
maxConcurrency
```

这些字段只描述本次内存执行，不代表持久化 checkpoint。

## Error Boundary

第一版不吞掉 executor error：

```text
single item executor throws -> batch rejects
```

retry、dead-letter、partial failure materialization 和 diagnostics sink 需要单独设计，不能隐式塞进 batch helper。

## Performance Position

当前 batch executor 是吞吐地基的一小步：

```text
bounded item count
bounded concurrency
stable output order
no queue mutation
no retry state
```

未来性能扩展应该放在更外层 scheduler：

```text
claim/lease schema
source readiness circuit breaker
retry backoff
diagnostics sink
multi-batch pacing
cluster coordination
```

## Contract Tests

当前测试必须覆盖：

```text
delegates work to single item executor and preserves outcome order
limit bounds executed work
maxConcurrency bounds in-flight executor calls
empty or non-positive limit returns an empty batch
```

## 后续升级

后续再进入：

```text
retry and dead-letter policy
diagnostics persistence table design
claim/lease schema design
bounded scheduler loop
source readiness metrics
```

即使 diagnostics sink 存在，也不要让 batch executor 写入持久化状态；retry 和持久化仍需要单独设计。

# Retry State Provider Boundary

日期：2026-06-25

## 目的

retry policy 已经能把 recovery diagnostic 映射成 `no_retry`、`retry_later` 或 `dead_letter`。下一层需要提供 attempt count、nextRetryAt、dead-letter 状态的来源和更新契约，但仍然不能直接落 PostgreSQL schema、注册 scheduler loop 或修改 worker result/job 状态。

本文件定义第一版 retry state provider boundary：

- provider 只管理 retry state，不执行 recovery。
- provider 不读取 pending_commit 队列。
- provider 不修改 worker job/result 状态。
- provider 不定义 PostgreSQL 表。
- provider 不注册 route 或后台 loop。

## 当前阶段

允许落最小 provider helper：

```text
apps/api/src/platform/simulation/simulation_worker_pending_commit_retry_state.ts
apps/api/src/platform/simulation/simulation_worker_pending_commit_retry_state.test.ts
```

允许同步：

```text
docs/simulation/large-scale-architecture/README.md
docs/simulation/large-scale-architecture/implementation-sequencing-and-code-gates.md
docs/simulation/large-scale-architecture/retry-and-dead-letter-policy-boundary.md
```

当前不做：

```text
PostgreSQL retry state table
dead-letter table
worker job mutation
worker result mutation
queue claim or lease
HTTP route
background scheduler loop
```

## State Key

retry state key 必须能定位单个恢复对象：

```text
resultId
```

第一版用 `resultId` 作为唯一键。未来如果需要 run/tick 级别聚合，可以在持久化设计里扩展索引，但不要提前污染当前 helper。

## State Shape

state 只记录 retry policy 需要的最小信息：

```text
resultId
attemptCount
status
lastDiagnosticCode
lastDecision
lastUpdatedAt
nextRetryAt
deadLetterReason
```

`status`：

```text
pending
retry_wait
dead_letter
completed
```

## Provider Contract

provider 接口：

```text
getRetryState(resultId)
listDueRetryStates(now, limit)
putRetryState(state)
```

第一版允许 memory provider，但所有调用方必须依赖接口，不能直接知道存储实现。

## Decision Application

decision 到 state 的映射：

```text
no_retry completed -> completed
no_retry skipped or not_retryable -> completed
retry_later -> retry_wait with attemptCount + 1 and nextRetryAt
dead_letter -> dead_letter with reason
```

`retry_later` 会增加 attemptCount；`no_retry` 和 `dead_letter` 不增加 attemptCount。

## Relationship To Scheduler

未来 scheduler 可以按这个顺序组合：

```text
diagnostic -> get retry state -> retry policy -> apply decision -> put retry state
```

当前 provider 不负责：

```text
claiming work
loading pending results
executing recovery
marking worker result failed
```

## Contract Tests

当前测试必须覆盖：

```text
memory provider returns undefined for missing state
retry_later increments attempt count and stores nextRetryAt
dead_letter stores deadLetterReason without incrementing attempts
no_retry stores completed state
stored state is defensively copied
```

## 后续升级

后续再进入：

```text
retry state persistence design
dead-letter persistence design
pending result reload boundary
claim/lease schema design
bounded scheduler loop
operator review workflow
```

在 persistence design 完成前，不要把 retry state provider 直接接 PostgreSQL。

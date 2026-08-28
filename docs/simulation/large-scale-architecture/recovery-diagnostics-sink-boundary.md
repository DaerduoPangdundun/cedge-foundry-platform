# Recovery Diagnostics Sink Boundary

日期：2026-06-25

## 目的

pending recovery batch executor 已经能执行一批已规划 work items，但它的 outcome 还只是内存返回值。下一层需要把这些 outcome 转成稳定、可观察的诊断记录，同时不能直接落表、写 retry 状态或注册 scheduler loop。

本文件定义第一版 recovery diagnostics sink boundary：

- diagnostics builder 只把 batch/executor outcome 转成结构化 records。
- diagnostics sink 由调用方注入。
- 当前不定义数据库表。
- 当前不写 retry/backoff/dead-letter。
- 当前不注册后台循环或 HTTP route。

## 当前阶段

允许落最小 diagnostics helper：

```text
apps/api/src/platform/simulation/simulation_worker_pending_commit_diagnostics.ts
apps/api/src/platform/simulation/simulation_worker_pending_commit_diagnostics.test.ts
```

允许同步：

```text
docs/simulation/large-scale-architecture/README.md
docs/simulation/large-scale-architecture/implementation-sequencing-and-code-gates.md
docs/simulation/large-scale-architecture/pending-recovery-batch-executor-boundary.md
```

当前不做：

```text
PostgreSQL diagnostics table
retry metadata table
dead-letter policy
metrics exporter
HTTP route
background scheduler loop
```

## Diagnostic Record

每条 record 必须能定位恢复语义：

```text
createdAt
severity
code
message
executionKind
workKind
resultId
runId
tickIndex
details
```

`details` 可以包含 replay kind、recovery kind、attempt count、reason、batch counts 等结构化信息，但不能塞入完整 worker output 或对象状态。

## Builder Rules

builder 输入：

```text
batch outcome
createdAt
```

输出：

```text
one record per executor outcome
optional batch limit record when skippedByLimit > 0
```

severity 规则：

```text
committed or marked_committed -> info
not_executed skip -> info
waiting or missing evidence -> warning
replay not_found or source_unavailable -> warning
replay invalid_replay or mismatch -> error
recovery conflict -> error
planner conflict -> error
batch skipped by limit -> warning
```

## Sink Boundary

sink 是注入接口：

```text
recordPendingRecoveryDiagnostics(records)
```

helper 可以调用 sink，但不关心 sink 是 memory、log、metrics 还是未来 PostgreSQL 实现。

## Relationship To Retry

diagnostics 只是观察层，不是 retry policy。

当前不根据 diagnostics 自动：

```text
reschedule
claim
mark failed
dead-letter
backoff
```

retry/dead-letter policy 必须单独设计，避免“记录诊断”变成隐式状态机。

## Contract Tests

当前测试必须覆盖：

```text
recovered committed maps to info diagnostic
replay blocked invalid or mismatch maps to error diagnostic
not executed wait maps to warning diagnostic
batch skipped by limit creates a warning record
record helper passes records to injected sink
```

## 后续升级

后续再进入：

```text
diagnostics persistence table design
metrics exporter
bounded scheduler loop
claim/lease schema design
```

即使 retry policy 存在，也不要让 diagnostics sink 修改 worker result 或 job 状态；状态变更仍需要单独的 retry state provider 设计。

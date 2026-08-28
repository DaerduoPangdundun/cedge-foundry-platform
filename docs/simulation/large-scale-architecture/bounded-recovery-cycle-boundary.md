# Bounded Recovery Cycle Boundary

日期：2026-06-25

## 目的

前面已经有 due-work query、pending result reload、reload-to-planner adapter、batch executor、diagnostics sink、reload skip diagnostics 和 retry decision application。下一层需要把这些组件串成一次有限恢复循环，证明恢复链路可以闭合，但仍然不能注册长驻 scheduler、claim、lease 或 PostgreSQL schema。

本文件定义第一版 bounded recovery cycle：

- cycle 只执行一次，调用方决定何时再次执行。
- cycle 只通过 retry state provider 查询 due work 和写 retry application。
- cycle 只通过注入 stores reload worker result、run 和 committed tick evidence。
- cycle 只通过 batch executor 执行已经规划的 work items。
- cycle 只通过 diagnostics sink 写 diagnostics。
- cycle 不读取 pending commit queue。
- cycle 不 claim、lease、注册 route 或修改 schema。

## 当前阶段

允许落最小 cycle helper：

```text
apps/api/src/platform/simulation/simulation_worker_pending_commit_recovery_cycle.ts
apps/api/src/platform/simulation/simulation_worker_pending_commit_recovery_cycle.test.ts
```

允许同步：

```text
docs/simulation/large-scale-architecture/README.md
docs/simulation/large-scale-architecture/implementation-sequencing-and-code-gates.md
docs/simulation/large-scale-architecture/retry-decision-application-boundary.md
```

当前不做：

```text
long-running scheduler
timer registration
queue claim or lease
PostgreSQL schema change
HTTP route
pending result polling
```

## Cycle Steps

第一版顺序：

```text
listDueRetryStates(now, dueLimit)
reloadSimulationWorkerPendingRecoveryBatch
planSimulationWorkerPendingRecoveryReloadOutcomes
executeSimulationWorkerPendingCommitRecoveryBatch
build execution diagnostics
build reload skip diagnostics
record diagnostics through sink
apply diagnostics to retry state provider
return full cycle outcome
```

## Limits

cycle 必须区分三个 limit：

```text
dueLimit
planLimit
executeLimit
```

`dueLimit` 限制 due retry state 查询。`planLimit` 限制 ready reload outcomes 进入 planner。`executeLimit` 限制 batch executor 实际执行的 work items。reload skip 不消耗 plan/execute limit。

## Output

cycle 输出必须保留：

```text
dueRetryStates
reloadOutcomes
planner
execution
diagnostics
retryApplications
```

输出用于观测和测试，不代表 scheduler ownership。

## Contract Tests

当前测试必须覆盖：

```text
runs one bounded recovery cycle from due retry states to retry application
records execution and reload skip diagnostics before retry application
returns empty cycle without touching reload or executor when no due work exists
keeps due, plan, and execute limits separate
uses injected executor and stores without registering scheduler or routes
```

## 后续升级

后续再进入：

```text
retry state persistence design
claim/lease schema design
bounded scheduler loop
```

cycle observability summary 进入代码阶段后，bounded cycle 可以返回 summary，但仍然不要让 cycle 自己保存定时器、后台任务句柄或 work ownership。

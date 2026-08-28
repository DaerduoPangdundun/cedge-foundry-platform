# Cycle Observability Summary Boundary

日期：2026-06-25

## 目的

bounded recovery cycle 已经能把一次 due recovery 从查询、reload、planner、executor、diagnostics 到 retry application 串起来。下一层需要给这个单次 cycle 提供稳定 summary，方便后续 scheduler、UI、日志和运维监控读取，但不能引入新的执行行为。

本文件定义第一版 cycle observability summary：

- summary 只消费 `SimulationWorkerPendingRecoveryCycleOutcome` 的内存结果。
- summary 只做计数和分布统计。
- summary 不读取 store、retry provider、worker result、run 或 tick。
- summary 不写 diagnostics、retry state、result 或 job。
- summary 不注册 route、timer 或 scheduler loop。
- summary 不改变 cycle 执行顺序。

## 当前阶段

允许落最小 summary builder：

```text
apps/api/src/platform/simulation/simulation_worker_pending_commit_recovery_cycle_summary.ts
apps/api/src/platform/simulation/simulation_worker_pending_commit_recovery_cycle_summary.test.ts
```

允许同步：

```text
apps/api/src/platform/simulation/simulation_worker_pending_commit_recovery_cycle.ts
apps/api/src/platform/simulation/simulation_worker_pending_commit_recovery_cycle.test.ts
docs/simulation/large-scale-architecture/README.md
docs/simulation/large-scale-architecture/implementation-sequencing-and-code-gates.md
docs/simulation/large-scale-architecture/bounded-recovery-cycle-boundary.md
```

当前不做：

```text
metrics store persistence
HTTP route
UI panel
logger integration
timer registration
scheduler loop
queue claim or lease
PostgreSQL schema change
```

## Summary Shape

第一版 summary 必须包含：

```text
dueCount
reloadReadyCount
reloadSkippedCount
plannedCount
plannedWorkCount
planSkippedByLimit
executedCount
executionSkippedByLimit
diagnosticCount
diagnosticSeverityCounts
retryApplicationCounts
terminalRetryStateCounts
```

`terminalRetryStateCounts` 第一版只根据 retry application outcome 的 resulting state 统计：

```text
retryWait
deadLetter
completed
skipped
```

## Contract Tests

当前测试必须覆盖：

```text
summarizes empty cycle as zero counts
summarizes reload ready and reload skipped outcomes
summarizes diagnostics by severity
summarizes retry application decisions and resulting states
cycle outcome includes summary built from the same outcome data
```

## 后续升级

后续再进入：

```text
retry state persistence design
claim/lease schema design
bounded scheduler loop
```

cycle observability event shape 进入代码阶段后，summary 仍然只是返回值的一部分；event 可以包装 summary，但不要把它写入数据库、日志或指标系统。

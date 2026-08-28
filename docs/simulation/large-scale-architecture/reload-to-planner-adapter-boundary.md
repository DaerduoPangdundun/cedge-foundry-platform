# Reload To Planner Adapter Boundary

日期：2026-06-25

## 目的

pending result reload 已经能把 due retry state 重新加载为 worker result、run 和可选 committed tick evidence。下一层需要把 reload outcome 转成 planner work，但仍然不能进入 scheduler loop、claim、lease、执行 recovery 或写 retry state。

本文件定义第一版 reload-to-planner adapter：

- adapter 只消费 `SimulationWorkerPendingRecoveryReloadOutcome[]`。
- adapter 只把 `ready` reload outcome 交给 planner。
- adapter 把 `missing_result`、`missing_run`、`run_mismatch` 保留为结构化 reload skip。
- adapter 不重新读取 worker result、run 或 committed tick。
- adapter 不执行 recovery，不调用 replay source，不写 diagnostics sink。
- adapter 不 claim、lease、注册 route 或修改 schema。

## 当前阶段

允许落最小 adapter：

```text
apps/api/src/platform/simulation/simulation_worker_pending_commit_reload_planner.ts
apps/api/src/platform/simulation/simulation_worker_pending_commit_reload_planner.test.ts
```

允许同步：

```text
docs/simulation/large-scale-architecture/README.md
docs/simulation/large-scale-architecture/implementation-sequencing-and-code-gates.md
docs/simulation/large-scale-architecture/pending-result-reload-boundary.md
docs/simulation/large-scale-architecture/due-work-query-boundary.md
```

当前不做：

```text
pending result polling
queue claim or lease
PostgreSQL schema change
scheduler loop
HTTP route
recovery execution
retry state mutation
diagnostics persistence
```

## Adapter Input

adapter 输入：

```text
reloadOutcomes
limit
optional planner function
```

默认 planner 是现有的 `planSimulationWorkerPendingCommitRecoveryBatch`。测试可以注入 planner function 验证边界，但生产路径不需要新的服务对象。

## Adapter Output

adapter 输出：

```text
workItems
reloadSkips
plannedCount
skippedByLimit
```

`workItems` 只来自 `ready` reload outcome。`reloadSkips` 只描述 reload 无法进入 planner 的原因。

## Limit Rule

`limit` 只约束进入 recovery executor 的 ready planner items：

```text
ready reload outcomes -> planner limit -> workItems
non-ready reload outcomes -> reloadSkips
```

非 ready reload outcome 不消耗 planner limit，因为它们不会执行 recovery。它们后续会进入 diagnostics 或 retry policy 的单独边界。

## Skip Reasons

第一版 skip reason：

```text
missing_result
missing_run
run_mismatch
```

这些 reason 必须携带原始 retry state；如果 reload 已经拿到 result 或 run，也必须继续保留 evidence，避免后续 diagnostics 只能看到空字符串。

## Contract Tests

当前测试必须覆盖：

```text
plans ready reload outcomes through the scheduler planner
preserves ready item order and bounds by limit
keeps non-ready reload outcomes as reload skips
does not let reload skips consume planner limit
returns no work for non-positive limit while still reporting reload skips
```

## 后续升级

后续再进入：

```text
retry state persistence design
claim/lease schema design
bounded scheduler loop
```

reload skip diagnostics adapter 进入代码阶段后，也不要把 missing result/run 伪造成 executor 的 `not_executed` work item；这些情况应继续作为 reload-stage diagnostics 处理。

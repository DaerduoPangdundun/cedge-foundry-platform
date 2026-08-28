# Reload Skip Diagnostics Adapter Boundary

日期：2026-06-25

## 目的

reload-to-planner adapter 会把无法进入 planner 的 reload outcome 保留为 `reloadSkips`。下一层需要把这些 skip 转成 pending recovery diagnostics，让 retry policy 可以统一处理 missing result、missing run 和 run mismatch，但仍然不能写 retry state、执行 recovery、claim、lease 或注册 scheduler loop。

本文件定义第一版 reload skip diagnostics adapter：

- adapter 只消费 `SimulationWorkerPendingRecoveryReloadSkip[]`。
- adapter 只生成 `SimulationWorkerPendingRecoveryDiagnosticRecord[]`。
- adapter 可以复用现有 diagnostics sink 接口。
- adapter 不读取 worker result、run、tick 或 retry state provider。
- adapter 不调用 planner、executor、batch executor 或 replay source。
- adapter 不写 retry state，不修改 result/job 状态。
- adapter 不 claim、lease、注册 route 或修改 schema。

## 当前阶段

允许落最小 adapter：

```text
apps/api/src/platform/simulation/simulation_worker_pending_commit_reload_diagnostics.ts
apps/api/src/platform/simulation/simulation_worker_pending_commit_reload_diagnostics.test.ts
```

允许同步：

```text
apps/api/src/platform/simulation/simulation_worker_pending_commit_diagnostics.ts
apps/api/src/platform/simulation/simulation_worker_pending_commit_retry_policy.ts
apps/api/src/platform/simulation/simulation_worker_pending_commit_retry_policy.test.ts
docs/simulation/large-scale-architecture/README.md
docs/simulation/large-scale-architecture/implementation-sequencing-and-code-gates.md
docs/simulation/large-scale-architecture/reload-to-planner-adapter-boundary.md
```

当前不做：

```text
retry state mutation
dead-letter persistence
PostgreSQL schema change
queue claim or lease
scheduler loop
HTTP route
recovery execution
```

## Diagnostic Shape

reload skip diagnostic 使用独立 execution kind：

```text
executionKind: reload
code: simulation.pending_recovery.reload_skipped.<reason>
```

第一版 code：

```text
simulation.pending_recovery.reload_skipped.missing_result
simulation.pending_recovery.reload_skipped.missing_run
simulation.pending_recovery.reload_skipped.run_mismatch
```

`missing_result` 只能携带 `retryState.resultId`。`missing_run` 和 `run_mismatch` 必须携带 result evidence；`run_mismatch` 还要在 details 中记录 loaded run evidence。

## Retry Policy Mapping

retry policy 第一版映射：

```text
missing_result -> retry_later / waiting_for_evidence
missing_run -> retry_later / waiting_for_evidence
run_mismatch -> dead_letter / non_recoverable
```

如果 warning diagnostic 达到 max attempts，仍然进入 `dead_letter / max_attempts_exceeded`。adapter 本身不负责 attempt 计数。

## Contract Tests

当前测试必须覆盖：

```text
maps missing_result skip to warning diagnostic with retryState resultId
maps missing_run skip to warning diagnostic with result evidence
maps run_mismatch skip to error diagnostic with loaded run evidence
records reload skip diagnostics through injected sink
retry policy treats reload missing evidence as waiting_for_evidence
retry policy treats reload run mismatch as non_recoverable
```

## 后续升级

后续再进入：

```text
claim/lease schema design
bounded scheduler loop
```

retry decision application boundary 进入代码阶段后，reload skip diagnostics 仍然只描述下一步决策所需证据；retry/dead-letter 状态只能通过 retry state provider 写入。

# Pending Recovery Scheduler Planning Boundary

日期：2026-06-25

## 目的

pending commit recovery 已经有单条 result 的恢复 helper，output replay source chain 也已经能把多个 replay source 统一成一个语义结果。下一层需要定义 scheduler 如何把一批 pending result 拆成可执行工作，但不能直接进入后台循环、队列锁、lease table 或 route。

本文件定义第一版 pending recovery scheduler planning boundary：

- planner 只根据 result 和 run evidence 产出 work item。
- planner 不调用 result store。
- planner 不读取 replay source。
- planner 不调用 recovery commit helper。
- planner 不注册后台循环、HTTP route、queue claim 或 lease。

## 当前阶段

允许落最小 planning helper：

```text
apps/api/src/platform/simulation/simulation_worker_pending_commit_scheduler.ts
apps/api/src/platform/simulation/simulation_worker_pending_commit_scheduler.test.ts
```

允许同步：

```text
docs/simulation/large-scale-architecture/README.md
docs/simulation/large-scale-architecture/implementation-sequencing-and-code-gates.md
```

当前不做：

```text
background scheduler loop
queue claim
lease table
retry metadata table
PostgreSQL schema change
source chain execution
recovery commit execution
HTTP route
```

## Planner Input

planner 输入是一批已经由调用方准备好的 evidence：

```text
result
run evidence when available
committed tick evidence when available
```

planner 不负责从 store 加载这些数据。未来 scheduler 可以从 `listPendingCommit` 取得 result，再通过 service/store boundary 加载 run 和 committed tick evidence。

## Work Item Kinds

planner 只能产出以下工作类型：

```text
replay_then_recover
recover_from_ledger_evidence
wait_for_prior_tick
missing_run_evidence
conflict
skip
```

语义：

- `replay_then_recover`：result 是下一 tick，需要先走 source chain 得到 ready decision。
- `recover_from_ledger_evidence`：result tick 已经不晚于 run currentTick，可以直接交给 recovery helper 用 ledger evidence 判断 mark committed 或 conflict。
- `wait_for_prior_tick`：result tick 跳过了当前 tick，需要等前序 tick 完成。
- `missing_run_evidence`：scheduler 暂时没有 run evidence，不能继续判断。
- `conflict`：result 和 run evidence 明确冲突。
- `skip`：result 已经不是 pending ready 状态。

## Batch Rule

第一版 batch planner 只做顺序规划：

```text
input order preserved
limit bounds planned item count
no concurrency
no retry decision
no mutation
```

`limit <= 0` 时返回空 batch，避免调用方意外形成无界恢复。

## Relationship To Execution

未来 executor 可以按 work item 组合现有模块：

```text
replay_then_recover -> source chain -> recover pending commit
recover_from_ledger_evidence -> recover pending commit
wait_for_prior_tick -> record retry or leave pending
missing_run_evidence -> record diagnostics or retry later
conflict -> mark or escalate after conflict policy design
skip -> no-op
```

planner 自己不执行这些步骤。这样可以先把调度判断的语义固定下来，再讨论后台循环、claim、并发和指标。

## Performance Position

planning helper 是调度层的纯决策地基，不是吞吐实现。

当前保证：

```text
bounded batch size
stable item order
deterministic item classification
no store writes
no source calls
no locks
```

未来性能扩展应该放在 executor 和 store 层：

```text
bounded concurrency
claim/lease schema
retry backoff
source readiness circuit breaker
batch diagnostics
latency and throughput metrics
```

## Contract Tests

当前测试必须覆盖：

```text
next tick schedules replay_then_recover
past or current tick schedules recover_from_ledger_evidence
future tick schedules wait_for_prior_tick
missing run evidence is explicit
run mismatch is conflict
non pending result is skip
batch limit preserves order and bounds count
```

## 后续升级

后续再进入：

```text
pending recovery batch executor
recovery diagnostics sink
bounded concurrency scheduler
claim/lease schema design
retry and dead-letter policy
```

planner 仍然不应该直接接成后台循环；即使 executor 存在，后台批处理也要经过单独的 batch boundary 设计。

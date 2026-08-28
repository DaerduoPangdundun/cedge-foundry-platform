# Scheduler State Store Boundary

日期：2026-06-25

## 目的

one-shot scheduler runner 已经能在 `run_once` 时调用一次 bounded recovery cycle，并把 `lastStartedAt`、`lastCompletedAt` 作为逻辑 state update 返回。下一层需要给调度外壳提供一个可替换的 state store，让未来 timer loop 或运维入口可以读写节奏状态，但仍然不能注册后台循环、引入数据库 schema、队列所有权或分布式协调。

本文件定义第一版 scheduler state store boundary：
- state store 只保存调度外壳状态。
- state helper 只做本地状态转换。
- memory store 只用于测试和本地编排。
- state store 不调用 planner、runner 或 recovery cycle。
- state store 不读取 pending result、retry state、run、tick 或真实对象。
- state store 不写 metrics、日志、proposal 或外部文件。

## 当前阶段

允许落最小代码：

```text
apps/api/src/platform/simulation/simulation_worker_pending_commit_recovery_scheduler_state.ts
apps/api/src/platform/simulation/simulation_worker_pending_commit_recovery_scheduler_state.test.ts
```

允许同步：

```text
docs/simulation/large-scale-architecture/README.md
docs/simulation/large-scale-architecture/implementation-sequencing-and-code-gates.md
docs/simulation/large-scale-architecture/one-shot-scheduler-runner-boundary.md
docs/simulation/large-scale-architecture/state-backed-scheduler-runner-boundary.md
```

当前不做：

```text
setInterval
setTimeout
background handle
HTTP route
PostgreSQL schema
queue ownership
distributed coordination
retry state persistence
metrics adapter
UI panel
```

## State Record

第一版 record：

```text
inProgress
lastStartedAt
lastCompletedAt
lastError
updatedAt
```

语义：
- `inProgress` 只表示当前调度外壳是否认为自己正在执行一次 pass。
- `lastStartedAt` 用于传给 planner 的 `already_running` 决策。
- `lastCompletedAt` 用于传给 planner 的 interval 计算。
- `lastError` 只保存最近一次失败摘要，不定义告警策略。
- `updatedAt` 是状态本身的更新时间。

## State Helpers

第一版 helper：

```text
startSimulationWorkerPendingRecoverySchedulerState
completeSimulationWorkerPendingRecoverySchedulerState
failSimulationWorkerPendingRecoverySchedulerState
```

要求：
- start 设置 `inProgress=true`，记录 `lastStartedAt`，清除旧错误。
- complete 设置 `inProgress=false`，记录 `lastCompletedAt`，清除旧错误。
- fail 设置 `inProgress=false`，保留 `lastCompletedAt`，记录 `lastError`。

## Memory Store Contract

第一版 store：

```text
getPendingRecoverySchedulerState()
putPendingRecoverySchedulerState(state)
```

要求：
- 空 store 返回 `undefined`。
- get 返回 defensive copy。
- put 存储 defensive copy。
- store 不做自动启动、自动完成或错误吞吐。

## 为什么不做分布式所有权

这个 boundary 的目标是让调度节奏有一个可替换状态来源，不是解决多实例并发。真正多实例协调需要独立设计：
- 状态写入的原子性。
- 过期 pass 的回收。
- 多进程同时启动的冲突。
- 数据库事务边界。
- 运维手动恢复。

这些都不能塞进第一版 memory store。

## Contract Tests

当前测试必须覆盖：

```text
start from empty state
complete from one-shot runner state update
start and complete clear previous error
failed pass clears inProgress without changing lastCompletedAt
memory store returns undefined before write
memory store returns defensive copies
memory store stores defensive copies
```

## 后续升级

后续再进入：

```text
timer registration design
failure observability adapter
PostgreSQL scheduler state design
multi-instance coordination design
operations UI control surface
```

在 state-backed wrapper 设计完成前，不要让 timer loop 直接读写 memory store 或绕过 one-shot runner。

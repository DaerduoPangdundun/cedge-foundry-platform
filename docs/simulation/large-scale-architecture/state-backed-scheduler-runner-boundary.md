# State-Backed Scheduler Runner Boundary

日期：2026-06-25

## 目的

scheduler state store 已经能保存 `inProgress`、`lastStartedAt`、`lastCompletedAt` 和最近失败摘要。下一层需要把 state store、tick planner 和 one-shot scheduler runner 串成一个单次入口，但仍然不能注册后台 timer、引入多实例 claim/lease、定义 PostgreSQL schema 或写外部系统。

本文件定义第一版 state-backed scheduler runner boundary：
- wrapper 每次只执行一次调度尝试。
- wrapper 先读取 scheduler state，再把 state 映射为 planner input。
- planner 跳过时，wrapper 不写 state。
- planner 返回 `run_once` 时，wrapper 在调用 cycle 前写入 started state。
- cycle 成功后，wrapper 写入 completed state。
- cycle 失败后，wrapper 写入 failed state，然后继续抛出原错误。
- wrapper 不 sleep、不注册 timer、不循环。

## 当前阶段

允许落最小代码：

```text
apps/api/src/platform/simulation/simulation_worker_pending_commit_recovery_scheduler_state_runner.ts
apps/api/src/platform/simulation/simulation_worker_pending_commit_recovery_scheduler_state_runner.test.ts
```

允许同步：

```text
docs/simulation/large-scale-architecture/README.md
docs/simulation/large-scale-architecture/implementation-sequencing-and-code-gates.md
docs/simulation/large-scale-architecture/scheduler-state-store-boundary.md
docs/simulation/large-scale-architecture/scheduler-failure-observability-boundary.md
```

当前不做：

```text
setInterval
setTimeout
background handle
HTTP route
PostgreSQL schema
queue claim
lease table
distributed coordination
metrics adapter
UI panel
```

## 执行顺序

第一版顺序：

```text
load state
build scheduler planner input
run one-shot scheduler runner
write started state before cycle
write completed state after success
write failed state after cycle error
```

`wait`、`disabled`、`already_running` 不写 state。这样 skip 不会刷新 `updatedAt`，也不会掩盖外层运维对状态停滞的判断。

## 错误语义

cycle 抛错时，wrapper 必须：
- 尝试写入 failed state。
- 保留原来的 `lastCompletedAt`。
- 记录 `lastError`。
- 继续抛出原错误。

wrapper 不决定告警、退避、暂停或重启策略。

## 为什么仍然不做 timer

这层只是把状态和一次性 runner 串起来。真正 timer loop 还需要独立设计：
- 启停生命周期。
- shutdown drain。
- 周期等待。
- 失败后的下一轮策略。
- 多实例冲突。
- 运维可见性。

这些不应该混入 state-backed one-shot wrapper。

## Contract Tests

当前测试必须覆盖：

```text
disabled skips without state write
inProgress state skips as already_running
recent completion skips as wait
run_once writes started before cycle and completed after success
cycle failure writes failed state and rethrows original error
```

## 后续升级

后续再进入：

```text
timer registration design
PostgreSQL scheduler state design
multi-instance coordination design
operations UI control surface
```

在 timer registration design 完成前，不要让后台循环绕过这个 wrapper 直接调用 one-shot runner 或 recovery cycle。

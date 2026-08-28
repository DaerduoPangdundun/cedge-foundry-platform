# Timer Registration Boundary

日期：2026-06-25

## 目的

pending recovery scheduler 已经具备纯 tick planner、one-shot runner、state store、state-backed wrapper 和 failure observability。下一层才可以讨论真正的后台 timer 注册，但 timer 一旦落代码就会影响进程生命周期、测试稳定性、shutdown 语义和未来多实例协调，所以本阶段只做设计，不注册实际 timer。

本文件定义第一版 timer registration boundary：
- timer 只允许调用 state-backed one-shot scheduler wrapper。
- timer 不直接调用 recovery cycle、one-shot runner 或 planner。
- timer 必须持有可停止 handle。
- timer 必须防止同一进程内重复注册。
- timer shutdown 必须停止下一轮 tick，并允许当前 in-flight pass 自然结束。
- timer 不定义多实例 claim/lease。
- timer 不创建 PostgreSQL schema、HTTP route、UI 或 metrics adapter。

## 当前阶段

当前只允许新增设计文档：

```text
docs/simulation/large-scale-architecture/timer-registration-boundary.md
```

允许同步：

```text
docs/simulation/large-scale-architecture/README.md
docs/simulation/large-scale-architecture/implementation-sequencing-and-code-gates.md
docs/simulation/large-scale-architecture/scheduler-failure-observability-boundary.md
```

## Current Code Gate

The first injectable timer registration gate is now implemented:

```text
apps/api/src/platform/simulation/simulation_worker_pending_commit_recovery_scheduler_timer.ts
apps/api/src/platform/simulation/simulation_worker_pending_commit_recovery_scheduler_timer.test.ts
```

This layer is only a process-local timer facade:
- It registers repeating work through an injected `scheduleRepeatingTask`.
- It calls only the injected state-backed one-shot scheduler wrapper.
- It does not import the recovery cycle, planner, or one-shot runner.
- `stop()` prevents later fires and lets the current in-flight pass finish naturally.
- Wrapper rejection is recorded on timer status without changing scheduler state.

当前不落代码：

```text
setInterval
setTimeout
production timer adapter
runtime wiring
HTTP route
PostgreSQL schema
queue claim
lease table
structured logger adapter
metrics store adapter
operations UI
```

## 未来 Timer Contract

未来代码阶段可以定义：

```text
startPendingRecoverySchedulerTimer(config)
stopPendingRecoverySchedulerTimer(handle)
getPendingRecoverySchedulerTimerStatus(handle)
```

最小 config：

```text
enabled
intervalMs
now()
stateBackedRunner
```

最小 handle：

```text
startedAt
stoppedAt
inFlight
lastTickStartedAt
lastTickCompletedAt
stop()
```

这些字段只是进程内 timer 状态，不代表跨进程所有权。

## Tick 顺序

未来 timer 每轮 tick 只能做：

```text
if stopped, return
if inFlight, skip this timer fire
mark inFlight
await stateBackedRunner({ now: now() })
clear inFlight
```

timer 不应该自己读取 scheduler state，也不应该自己判断 due time。 due time 必须继续由 planner 和 state-backed wrapper 处理。

## Shutdown 语义

第一版 shutdown 应该：
- 立即阻止新的 timer fire。
- 不强制中断已经开始的 recovery pass。
- 让 in-flight pass 通过 state-backed wrapper 写 completed 或 failed state。
- 返回 stopped handle 状态。

如果未来需要强制取消，需要单独 cancellation boundary，不能混进 timer registration。

## 错误语义

timer 自己不吞掉 state-backed wrapper 的错误策略。第一版 timer 可以选择：
- 依赖 wrapper 的 failure observability。
- 捕获错误以避免 Node timer callback 变成未处理 rejection。
- 不改变 scheduler state。
- 不做 retry/backoff 决策。

退避策略应继续留给 planner interval、retry policy 或后续 timer failure policy。

## 多实例边界

本 boundary 不解决多实例。多实例需要独立设计：
- PostgreSQL scheduler state。
- 原子 state transition。
- stale in-progress recovery。
- owner identity。
- lease expiration。
- clock skew。

在这些设计完成前，timer 只能被视为单进程便利入口。

## Contract Tests

未来代码阶段必须先写测试：

```text
start registers one timer handle
start is idempotent inside one process
timer fire calls only state-backed wrapper
timer fire skips while inFlight
stop prevents later fires
stop does not cancel current inFlight pass
wrapper rejection is observed without unhandled rejection
```

## 后续升级

后续再进入：

```text
timer registration code gate
production timer adapter design
runtime timer wiring design
platform core runtime service attachment design
structured logger adapter design
metrics adapter design
PostgreSQL scheduler state design
multi-instance coordination design
operations UI control surface
```

在 platform core runtime service attachment design 完成前，不要在 runtime preset、route、service constructor 或 module top-level 注册后台 timer。

# Scheduler Failure Observability Boundary

日期：2026-06-25

## 目的

state-backed scheduler runner 已经能在 cycle 失败时写入 failed state 并继续抛出原错误。下一层需要把这个失败转换成稳定事件，让未来 logger、metrics、operations UI 或 PostgreSQL adapter 可以接入，但当前仍然不能引入真实外部写入、timer、route、schema、claim 或 lease。

本文件定义第一版 scheduler failure observability boundary：
- failure event 只描述 scheduler one-shot 失败。
- failure sink 只通过注入接口记录事件。
- memory sink 只保存内存副本。
- state-backed wrapper 只在写入 failed state 后可选记录 failure event。
- failure observability 不吞掉原始 cycle 错误。
- failure observability 自身失败时，不掩盖原始 cycle 错误。

## 当前阶段

允许落最小代码：

```text
apps/api/src/platform/simulation/simulation_worker_pending_commit_recovery_scheduler_failure_event.ts
apps/api/src/platform/simulation/simulation_worker_pending_commit_recovery_scheduler_failure_event.test.ts
apps/api/src/platform/simulation/simulation_worker_pending_commit_recovery_scheduler_failure_event_sink.ts
apps/api/src/platform/simulation/simulation_worker_pending_commit_recovery_scheduler_failure_event_sink.test.ts
apps/api/src/platform/simulation/simulation_worker_pending_commit_recovery_scheduler_failure_event_sink_memory.ts
apps/api/src/platform/simulation/simulation_worker_pending_commit_recovery_scheduler_failure_event_sink_memory.test.ts
apps/api/src/platform/simulation/simulation_worker_pending_commit_recovery_scheduler_state_runner.ts
apps/api/src/platform/simulation/simulation_worker_pending_commit_recovery_scheduler_state_runner.test.ts
```

允许同步：

```text
docs/simulation/large-scale-architecture/README.md
docs/simulation/large-scale-architecture/implementation-sequencing-and-code-gates.md
docs/simulation/large-scale-architecture/state-backed-scheduler-runner-boundary.md
docs/simulation/large-scale-architecture/timer-registration-boundary.md
```

当前不做：

```text
setInterval
setTimeout
background handle
HTTP route
PostgreSQL schema
metrics store
structured logger adapter
queue claim
lease table
operations UI
```

## Event Shape

第一版 event：

```text
kind: simulation.pending_recovery.scheduler_failure
schemaVersion: 1
occurredAt
reason: cycle_failed
error
state
```

`state` 是 failed scheduler state 的 defensive copy。event 不包含完整 cycle input、worker output、retry state 列表或真实对象引用。

## Sink Contract

第一版 sink：

```text
recordPendingRecoverySchedulerFailureEvent(event)
```

memory adapter：

```text
recordPendingRecoverySchedulerFailureEvent(event)
listEvents()
clearEvents()
```

## Wrapper Integration

state-backed wrapper 的失败顺序：

```text
cycle throws
write failed state
build failure event
record failure event if sink is injected
rethrow original cycle error
```

如果 failure sink 也失败，wrapper 仍然抛出原始 cycle error。这个选择避免 observability 故障掩盖真正的恢复失败。

## Contract Tests

当前测试必须覆盖：

```text
failure event wraps failed scheduler state
failure event state is defensive copy
injected failure sink records event
memory failure sink preserves order and defensive copies
state-backed wrapper records failure event after failed state
failure sink failure does not mask cycle error
```

## 后续升级

后续再进入：

```text
structured logger adapter design
metrics adapter design
timer registration design
PostgreSQL scheduler state design
operations UI control surface
```

在 logger/metrics adapter 设计完成前，不要让 state-backed wrapper 直接写真实日志、metrics store 或数据库。

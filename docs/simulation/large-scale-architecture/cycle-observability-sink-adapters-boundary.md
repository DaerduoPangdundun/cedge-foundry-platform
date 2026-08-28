# Cycle Observability Sink Adapters Boundary

日期：2026-06-25

## 目的

cycle observability sink 已经定义了注入式事件记录接口。下一层需要提供第一版 adapter，让测试和本地编排可以收集 events，同时保留未来接 metrics/log/database adapter 的替换点。

本文件定义第一版 sink adapters boundary：

- 第一版只允许 memory adapter。
- memory adapter 只保存内存副本。
- memory adapter 必须返回防御性拷贝。
- adapter 不写真实 logger、metrics store、数据库或文件。
- adapter 不读取 simulation store、retry provider、worker result、run 或 tick。
- adapter 不注册 route、timer 或 scheduler loop。
- adapter 不改变 cycle 执行顺序。

## 当前阶段

允许落最小 memory adapter：

```text
apps/api/src/platform/simulation/simulation_worker_pending_commit_recovery_cycle_event_sink_memory.ts
apps/api/src/platform/simulation/simulation_worker_pending_commit_recovery_cycle_event_sink_memory.test.ts
```

允许同步：

```text
docs/simulation/large-scale-architecture/README.md
docs/simulation/large-scale-architecture/implementation-sequencing-and-code-gates.md
docs/simulation/large-scale-architecture/cycle-observability-sink-boundary.md
```

当前不做：

```text
metrics store adapter
logger adapter
PostgreSQL adapter
HTTP route
UI panel
timer registration
scheduler loop
queue claim or lease
```

## Memory Adapter Contract

memory adapter 第一版接口：

```text
recordPendingRecoveryCycleEvent(event)
listEvents()
clearEvents()
```

要求：

```text
record stores defensive copy
list returns defensive copies
clear removes all stored events
input order preserved
```

## 后续 Adapter

后续 adapter 必须继续通过 sink 接口进入：

```text
metrics adapter
structured logger adapter
PostgreSQL event adapter
```

这些 adapter 需要独立设计，不能在 memory adapter 中预埋真实外部写入。

## Contract Tests

当前测试必须覆盖：

```text
memory adapter records events in order
memory adapter returns defensive copies from listEvents
memory adapter stores defensive copies of recorded events
memory adapter clears stored events
memory adapter can be passed to bounded recovery cycle as observability sink
```

## 后续升级

后续再进入：

```text
cycle observability metrics adapter design
retry state persistence design
claim/lease schema design
bounded scheduler loop
```

在真实 adapter 设计完成前，memory adapter 不要写任何外部系统。

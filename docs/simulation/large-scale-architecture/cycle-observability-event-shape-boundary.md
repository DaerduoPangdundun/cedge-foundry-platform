# Cycle Observability Event Shape Boundary

日期：2026-06-25

## 目的

cycle observability summary 已经能把单次 pending recovery cycle 汇总成稳定计数。下一层需要把 summary 包成可记录、可转发、可展示的事件形状，给后续 scheduler、日志、metrics adapter 和 UI 复用，但仍然不能接入真实日志系统、metrics store、HTTP route 或 scheduler loop。

本文件定义第一版 cycle observability event shape：

- event 只消费 cycle summary 和调用方提供的时间。
- event 只生成内存对象。
- event 不读取 store、retry provider、worker result、run 或 tick。
- event 不写 diagnostics、retry state、metrics store 或日志系统。
- event 不注册 route、timer 或 scheduler loop。
- event 不改变 cycle 执行顺序。

## 当前阶段

允许落最小 event builder：

```text
apps/api/src/platform/simulation/simulation_worker_pending_commit_recovery_cycle_event.ts
apps/api/src/platform/simulation/simulation_worker_pending_commit_recovery_cycle_event.test.ts
```

允许同步：

```text
apps/api/src/platform/simulation/simulation_worker_pending_commit_recovery_cycle.ts
apps/api/src/platform/simulation/simulation_worker_pending_commit_recovery_cycle.test.ts
docs/simulation/large-scale-architecture/README.md
docs/simulation/large-scale-architecture/implementation-sequencing-and-code-gates.md
docs/simulation/large-scale-architecture/cycle-observability-summary-boundary.md
```

当前不做：

```text
metrics store persistence
logger integration
HTTP route
UI panel
timer registration
scheduler loop
queue claim or lease
PostgreSQL schema change
```

## Event Shape

第一版 event 必须包含：

```text
kind
schemaVersion
occurredAt
status
reasons
summary
```

可选字段：

```text
cycleId
```

`kind` 固定为：

```text
simulation.pending_recovery.cycle
```

`schemaVersion` 固定为 `1`。

## Status Rule

status 从 summary 派生：

```text
idle       -> dueCount is 0
error      -> diagnostics has error or retry application dead-lettered
warning    -> diagnostics has warning, retry_later, skipped_by_limit, reload skip, or skipped retry application
completed  -> due work existed and no warning/error signal exists
```

reasons 必须是稳定字符串数组，用于后续日志过滤和 UI 分类。

## Contract Tests

当前测试必须覆盖：

```text
builds idle event for empty cycle summary
builds completed event for clean completed summary
builds warning event for warnings, retries, skips, or limits
builds error event for errors or dead letters
cycle outcome includes event built from the same summary
```

## 后续升级

后续再进入：

```text
retry state persistence design
claim/lease schema design
bounded scheduler loop
```

cycle observability sink 进入代码阶段后，event 仍然只是返回值和 sink 输入；不要把真实日志、metrics store 或数据库写入放进 event shape 层。

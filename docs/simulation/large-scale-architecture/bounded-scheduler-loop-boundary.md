# Bounded Scheduler Loop Boundary

日期：2026-06-25

## 目的

bounded recovery cycle 已经能执行一次有限恢复，cycle observability sink adapter 也能记录本地事件。下一层需要先定义 scheduler loop 的最小决策外壳：给定当前时间、启用状态、间隔和运行中状态，判断这一次 tick 是应该运行一次、等待、禁用，还是已有任务在运行。

本文件定义第一版 bounded scheduler loop boundary：
- 第一版只实现纯 planner，不注册后台循环。
- planner 不导入 recovery cycle，也不调用恢复执行。
- planner 不创建 timer、worker、route、schema、claim 或 lease。
- planner 只返回决策，调用方负责真正执行、等待和记录。
- interval 只控制节奏，不代表全局锁或分布式所有权。

## 当前阶段

允许落最小代码：

```text
apps/api/src/platform/simulation/simulation_worker_pending_commit_recovery_scheduler.ts
apps/api/src/platform/simulation/simulation_worker_pending_commit_recovery_scheduler.test.ts
```

允许同步：

```text
docs/simulation/large-scale-architecture/README.md
docs/simulation/large-scale-architecture/implementation-sequencing-and-code-gates.md
```

当前不做：

```text
setInterval
setTimeout
background handle
cycle runner adapter
HTTP route
PostgreSQL schema
claim or lease
retry state persistence
metrics adapter
UI panel
```

## Planner Input

第一版 input：

```text
enabled
inProgress
intervalMs
lastStartedAt
lastCompletedAt
now
```

语义：
- `enabled` 为 false 时，直接返回 disabled。
- `inProgress` 为 true 时，直接返回 already_running。
- `lastCompletedAt` 缺失时，说明还没有完成过 cycle，可以 run_once。
- `intervalMs <= 0` 时，视为 manual interval，允许调用方主动 drain 一次。
- `now` 和 `lastCompletedAt` 只在需要时间计算时解析。

## Planner Output

第一版 output：

```text
disabled
already_running
run_once
wait
```

`run_once` 需要携带 reason：

```text
never_run
interval_due
manual_interval
```

`wait` 需要携带：

```text
nextRunAt
remainingMs
```

## 为什么不直接注册 timer

真实 scheduler loop 会碰到这些问题：
- 进程生命周期和 shutdown。
- 多实例互斥。
- recovery cycle 执行时长和下一轮重入。
- store provider 延迟和 backpressure。
- 观测事件写入失败时是否影响下一轮。
- PostgreSQL claim/lease 和 retry state persistence。

这些问题都需要独立 gate。当前 planner 只把“什么时候应该尝试跑一次”固定下来，避免后续 timer、route、store 和 cycle 混成一个难以测试的入口。

## 性能边界

当前 planner 对性能的影响很小，因为它不扫描队列、不读数据库、不执行恢复。性能控制点留在后续层：

```text
interval pacing
cycle dueLimit
cycle planLimit
cycle executeLimit
batch maxConcurrency
retry policy backoff
future claim batch size
future metrics sampling
```

这样可以先让节奏控制独立存在，再逐步接入更重的 store 和 worker 行为。

## Contract Tests

当前测试必须覆盖：

```text
disabled wins
already_running wins
never run schedules run_once
elapsed interval schedules run_once
recent completion returns wait with nextRunAt
nonpositive interval schedules manual run_once
invalid timestamp is rejected when time arithmetic is required
```

## 后续升级

后续再进入：

```text
one-shot scheduler runner boundary
cycle invocation adapter
timer registration design
multi-instance claim/lease design
retry state PostgreSQL persistence
metrics/log adapter
UI operations view
```

在 one-shot runner 设计完成前，不要让后台 timer 直接调用 recovery cycle。

# One-Shot Scheduler Runner Boundary

日期：2026-06-25

## 目的

bounded scheduler loop planner 已经能判断当前 tick 应该 `run_once`、`wait`、`disabled` 还是 `already_running`。下一层需要把这个决策接到一次有限 recovery cycle，但仍然不能注册后台循环、timer、route、schema、claim 或 lease。

本文件定义第一版 one-shot scheduler runner boundary：
- runner 只执行一次决策。
- 只有 `run_once` 才调用 recovery cycle。
- `wait`、`disabled`、`already_running` 直接返回 skipped。
- runner 不 sleep、不排队、不保存状态。
- runner 不拥有多实例互斥或分布式锁。
- runner 不读取真实世界对象，也不写 proposal。

## 当前阶段

允许落最小代码：

```text
apps/api/src/platform/simulation/simulation_worker_pending_commit_recovery_scheduler_runner.ts
apps/api/src/platform/simulation/simulation_worker_pending_commit_recovery_scheduler_runner.test.ts
```

允许同步：

```text
docs/simulation/large-scale-architecture/README.md
docs/simulation/large-scale-architecture/implementation-sequencing-and-code-gates.md
docs/simulation/large-scale-architecture/bounded-scheduler-loop-boundary.md
docs/simulation/large-scale-architecture/scheduler-state-store-boundary.md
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
retry state persistence
metrics adapter
UI panel
```

## 输入

runner 第一版 input 分成两块：

```text
scheduler
cycle
```

`scheduler` 交给 tick planner 判断节奏；`cycle` 是一次 bounded recovery cycle 的输入。runner 会使用 `scheduler.now` 覆盖 `cycle.now`，保证同一次 one-shot pass 内的决策时间和 cycle 观测时间一致。

测试可以注入 `runner` 函数，用于验证是否调用 cycle。生产默认 runner 是 `runSimulationWorkerPendingRecoveryCycle`。

## 输出

第一版 output：

```text
skipped
ran
```

`skipped` 携带 planner decision：

```text
disabled
already_running
wait
```

`ran` 携带：

```text
decision
cycle outcome
state update
```

`state update` 只是一份返回给调用方的逻辑状态：

```text
lastStartedAt
lastCompletedAt
```

当前 runner 不负责保存它。未来 timer loop 或运维入口可以选择把这份状态写入自己的 scheduler state store。

## 错误语义

如果 recovery cycle 抛错，runner 不吞掉错误，也不返回 completed state update。调用方必须在更外层决定：
- 是否记录失败事件。
- 是否延迟下一轮。
- 是否触发告警。
- 是否停止后台循环。

这样可以避免第一版 one-shot runner 提前定义运维策略。

## 性能边界

one-shot runner 自身不扫描队列，不做并发控制。性能仍由已有 cycle input 控制：

```text
dueLimit
planLimit
executeLimit
maxConcurrency
retry policy backoff
source chain order
```

后续真正 timer loop 只应该调这个 one-shot runner，而不是直接绕过 planner 调 recovery cycle。

## Contract Tests

当前测试必须覆盖：

```text
disabled skips without cycle invocation
wait skips without cycle invocation
run_once invokes exactly one cycle
scheduler.now is passed into cycle input
manual interval invokes one cycle
cycle failure is propagated
```

## 后续升级

后续再进入：

```text
timer registration design
failure observability adapter
multi-instance claim/lease design
retry state PostgreSQL persistence
operations UI control surface
```

在 timer registration design 完成前，不要让任何后台循环直接持有 `setInterval` 或绕过 one-shot runner。

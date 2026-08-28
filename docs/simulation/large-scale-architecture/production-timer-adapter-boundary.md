# Production Timer Adapter Boundary

日期：2026-06-25

## 目的

`simulation_worker_pending_commit_recovery_scheduler_timer.ts` 已经提供了注入式 timer facade。下一步如果要把它接近真实后台运行，必须先定义 production timer adapter，而不是直接在 runtime preset、route 或 module top-level 里写 `setInterval`。

本文件定义 production timer adapter 的第一版边界：
- 允许把 Node.js timer API 包装成 `SimulationWorkerPendingRecoverySchedulerTimerDriver`。
- 允许测试 adapter 的 cancel、interval 参数和重复触发语义。
- 不允许启动 pending recovery scheduler。
- 不允许把 adapter 接入 runtime preset。
- 不允许读取配置、环境变量、数据库、route 或 UI。
- 不允许定义多实例 ownership、claim、lease 或 leader election。

## 为什么单独成层

timer facade 解决的是 scheduler 生命周期语义，production timer adapter 解决的是宿主环境 API 适配。两者不能混在一起：

```text
state-backed scheduler wrapper
  <- timer facade
    <- production timer adapter
      <- future runtime wiring
```

如果 adapter 直接接 runtime，会同时引入配置读取、进程生命周期、shutdown hook、多实例协调和观测出口，边界会变重。当前只需要证明：真实 timer API 可以被替换成同一个 driver contract。

## 当前代码 Gate

第一版代码 gate 已经落地：

```text
apps/api/src/platform/simulation/simulation_worker_pending_commit_recovery_scheduler_timer_node.ts
apps/api/src/platform/simulation/simulation_worker_pending_commit_recovery_scheduler_timer_node.test.ts
```

命名中的 `node` 表示这是宿主 API adapter，不表示 scheduler 已经生产启用。

## Adapter Contract

adapter 只实现：

```text
createNodeSimulationWorkerPendingRecoverySchedulerTimerDriver()
```

返回值必须满足：

```text
SimulationWorkerPendingRecoverySchedulerTimerDriver
```

最小行为：
- `scheduleRepeatingTask(intervalMs, task)` 调用 Node timer API 注册重复任务。
- 返回的 handle 必须有 `cancel()`。
- `cancel()` 必须是幂等的。
- `cancel()` 必须停止后续 fire。
- adapter 不捕获 task 内部错误；错误处理仍属于 timer facade。
- adapter 不改变 intervalMs，不做 backoff，不做 jitter。

## 禁止事项

本 gate 不允许：

```text
startSimulationWorkerPendingRecoverySchedulerTimer(...)
runtime preset wiring
service constructor wiring
module top-level start
process signal handler
HTTP route
PostgreSQL schema
queue claim
lease table
leader election
structured logger adapter
metrics store adapter
operations UI
```

也就是说，production timer adapter 可以存在，但不能自己决定什么时候启动。

## Shutdown 语义

adapter 只能保证：
- 调用 `cancel()` 后不再触发新的 timer fire。
- 多次调用 `cancel()` 不抛错。
- adapter 不知道当前 scheduler pass 是否 in-flight。

in-flight pass 的语义继续由 timer facade 负责：
- facade 的 `stop()` 阻止后续 fire。
- 已经开始的 state-backed runner 自然完成。
- wrapper 失败继续通过 timer status 或 scheduler failure observability 表达。

## 测试要求

第一版 adapter 测试不依赖真实等待时间。测试注入一个可控宿主 timer API facade，而不是在测试里等待真实秒数。

测试必须覆盖：

```text
adapter schedules a repeating task with the requested interval
adapter exposes a cancellable task handle
cancel is idempotent
cancel prevents later host timer fires
adapter does not swallow task errors
adapter does not start the scheduler facade by itself
```

如果测试需要 fake host timer，fake 必须只模拟 `setInterval` 和 `clearInterval`，不能模拟 scheduler state 或 cycle。

## Runtime Wiring Gate

runtime wiring 已拆到独立文档：

```text
docs/simulation/large-scale-architecture/runtime-timer-wiring-boundary.md
```

该文档负责回答：
- 配置从哪里来，默认是否 disabled。
- 本地开发、测试、生产的 enablement 分别是什么。
- shutdown hook 由谁注册。
- timer status 怎么被查看。
- 多实例是否允许同时启动。
- 没有 PostgreSQL lease 时是否只允许单进程模式。
- logger/metrics 是否已经有注入式 adapter。

在 runtime wiring code gate 完成前，adapter 仍然只能是可替换宿主能力，不能是后台 worker。

## 回滚路径

如果 adapter 代码造成测试不稳定，回滚只需要删除：

```text
apps/api/src/platform/simulation/simulation_worker_pending_commit_recovery_scheduler_timer_node.ts
apps/api/src/platform/simulation/simulation_worker_pending_commit_recovery_scheduler_timer_node.test.ts
```

timer facade、state-backed runner、scheduler state store 和 bounded recovery cycle 都不应受影响。

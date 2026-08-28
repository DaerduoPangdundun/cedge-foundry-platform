# Process Signal Lifecycle Adapter Boundary

日期：2026-06-25

## 目的

host lifecycle shutdown hook 已经能通过注入式 host lifecycle 停止 runtime timer。下一步需要把进程信号适配成这个 host lifecycle contract，但仍然不能直接 import Node `process`，也不能放进 runtime preset 自动启动。

本文件定义第一版 process signal lifecycle adapter boundary：
- 只通过注入的 process-like host 注册 signal listener。
- 只把 signal callback 转成 host lifecycle shutdown callback。
- 不启动 runtime timer。
- 不调用 `process.exit`。
- 不读取环境变量。
- 不导入 runtime preset。

## 分层位置

process signal adapter 位于 host lifecycle 外侧：

```text
process-like host
  -> process signal lifecycle adapter
    -> host lifecycle shutdown hook
      -> runtime timer wiring.stop()
```

这一层只负责 signal 到 shutdown callback 的适配，不负责 runtime wiring、timer facade、scheduler state 或 metrics。

## Signal Contract

第一版只允许两个信号：

```text
SIGTERM
SIGINT
```

默认注册两个信号。未来如果需要 `SIGHUP` 或平台差异，需要独立设计。

## 当前代码 Gate

第一版代码 gate 已经落地：

```text
apps/api/src/platform/simulation/simulation_worker_pending_commit_recovery_scheduler_process_lifecycle.ts
apps/api/src/platform/simulation/simulation_worker_pending_commit_recovery_scheduler_process_lifecycle.test.ts
```

允许导入：

```text
type SimulationWorkerPendingRecoveryHostLifecycle
type SimulationWorkerPendingRecoveryShutdownUnregister
```

不允许导入 Node `process`、runtime preset、runtime wiring、timer facade、Node timer adapter、route、schema、claim 或 lease。

## Process-Like Host

adapter 输入必须是调用方传入的 host：

```text
on(signal, listener): void
off(signal, listener): void
```

语义：
- `on` 注册 listener。
- `off` 反注册 listener。
- adapter 必须用同一个 listener 引用反注册。
- adapter 不拥有进程退出策略。

## Adapter API

第一版 API：

```text
createSimulationWorkerPendingRecoveryProcessSignalLifecycle(input)
```

输入：

```text
processLike
signals?
```

输出：

```text
SimulationWorkerPendingRecoveryHostLifecycle
```

## Shutdown 语义

adapter 的 `registerShutdownHook(callback)` 必须：
- 为每个 signal 注册 listener。
- 任一 signal 触发时调用 callback。
- 第一次 signal 后反注册所有 listener。
- 多个 signal 只触发一次 callback。
- 返回幂等 unregister。
- unregister 后不再触发 callback。

callback 结果不用于退出进程。

## 禁止事项

本 gate 不允许：

```text
import process
process.on
process.once
process.exit
process.env read
runtime preset import
runtime wiring import
timer facade import
Node timer adapter import
HTTP route
PostgreSQL schema
claim table
lease table
leader election
metrics persistence
structured logger adapter
operations UI
```

## Contract Tests

当前代码 gate 覆盖：

```text
registers default SIGTERM and SIGINT listeners
triggering one signal calls shutdown callback once
triggering multiple signals calls shutdown callback once
triggering signal unregisters all listeners
manual unregister removes all listeners
manual unregister is idempotent
custom signals are respected
adapter stays independent from Node process, runtime preset, runtime wiring, timer facade, route, schema, claim, and lease modules
```

## Future Gates

process signal lifecycle adapter code gate 之后还需要分开进入：

```text
runtime preset wiring design
structured logger adapter design
metrics adapter design
```

runtime preset wiring 必须单独设计，不能和 route、UI、metrics 或 multi-instance ownership 混在一起。

## 回滚路径

如果 process signal adapter 造成生命周期风险，回滚只需要删除：

```text
apps/api/src/platform/simulation/simulation_worker_pending_commit_recovery_scheduler_process_lifecycle.ts
apps/api/src/platform/simulation/simulation_worker_pending_commit_recovery_scheduler_process_lifecycle.test.ts
```

shutdown hook、runtime env mapper、config parser、runtime wiring、timer facade 和 Node adapter 不应受影响。

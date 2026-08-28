# Host Lifecycle Shutdown Hook Boundary

日期：2026-06-25

## 目的

runtime timer wiring 已经能显式 `start()` 和 `stop()`，但真实宿主关闭时还需要一个可替换的 shutdown hook。这个 hook 不能直接绑定 `process.on`，也不能放进 runtime preset。第一版只定义一个注入式 host lifecycle boundary，把宿主关闭事件映射到 runtime timer wiring 的 `stop()`。

本文件定义第一版 host lifecycle shutdown hook boundary：
- 只通过注入的 host lifecycle 注册 shutdown callback。
- shutdown callback 只调用 runtime timer wiring 的 `stop()`。
- 注册过程不启动 timer。
- 注册过程不读取环境变量。
- 注册过程不导入 runtime preset。
- 注册过程不绑定 Node process signal。

## 分层位置

shutdown hook 位于 runtime wiring 外侧：

```text
host lifecycle
  -> shutdown hook adapter
    -> runtime timer wiring.stop()
      -> timer facade.stop()
```

这一层只负责生命周期回调，不负责配置、scheduler 策略、Node timer API、process signal 或 runtime preset wiring。

## Host Contract

第一版 host lifecycle 只需要一个能力：

```text
registerShutdownHook(callback): unregister
```

语义：
- host 保存 callback。
- host 返回 unregister handle。
- unregister 必须幂等。
- host 可以在未来由 process signal、HTTP server close、test harness 或 app lifecycle 提供。

simulation 层不关心宿主事件名称。

## 当前代码 Gate

第一版代码 gate 已经落地：

```text
apps/api/src/platform/simulation/simulation_worker_pending_commit_recovery_scheduler_shutdown_hook.ts
apps/api/src/platform/simulation/simulation_worker_pending_commit_recovery_scheduler_shutdown_hook.test.ts
```

允许导入：

```text
type SimulationWorkerPendingRecoveryRuntimeTimerWiring
type SimulationWorkerPendingRecoveryRuntimeTimerWiringStatus
```

不允许导入 runtime preset、Node process、timer facade、Node timer adapter、route、schema、claim 或 lease。

## Shutdown Hook API

第一版 API：

```text
registerSimulationWorkerPendingRecoveryRuntimeTimerShutdownHook(input)
```

输入：

```text
hostLifecycle
runtimeTimer
now()
```

输出 handle：

```text
registeredAt
unregister()
status()
```

## Runtime Stop 语义

shutdown callback 必须：
- 调用 `runtimeTimer.stop(now())`。
- 只在仍注册时调用。
- 多次 host shutdown 只执行一次 stop。
- unregister 后不再执行 stop。
- 返回最后一次 runtime timer status。

callback 不应该：
- await in-flight scheduler pass。
- 强制取消 recovery cycle。
- 改写 scheduler state。
- 写 logs 或 metrics。

## 禁止事项

本 gate 不允许：

```text
process.on
process.once
process.env read
runtime preset import
runtime wiring start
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
registers exactly one host shutdown callback
registration does not start runtime timer
host shutdown calls runtime timer stop with injected now
multiple host shutdown events stop only once
unregister prevents later stop
unregister is idempotent
status returns defensive snapshots
shutdown hook stays independent from process, runtime preset, timer facade, route, schema, claim, and lease modules
```

## Future Gates

shutdown hook code gate 之后还需要分开进入：

```text
runtime preset wiring design
structured logger adapter design
metrics adapter design
```

runtime preset wiring 必须单独设计，不能和 route、UI、metrics 或 multi-instance ownership 混在一起。

## 回滚路径

如果 shutdown hook 造成生命周期风险，回滚只需要删除：

```text
apps/api/src/platform/simulation/simulation_worker_pending_commit_recovery_scheduler_shutdown_hook.ts
apps/api/src/platform/simulation/simulation_worker_pending_commit_recovery_scheduler_shutdown_hook.test.ts
```

runtime env mapper、config parser、runtime wiring、timer facade 和 Node adapter 不应受影响。

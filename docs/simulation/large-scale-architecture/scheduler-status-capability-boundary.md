# Scheduler Status Capability Boundary

日期：2026-06-25

## 目的

pending recovery scheduler 已经有 timer facade、Node adapter、runtime wiring、env/config mapping、shutdown hook 和 process signal adapter。进入 runtime preset wiring 前，还需要一个只读 status capability，把这些内存状态整理成稳定 snapshot，供未来 capability descriptor、route 或 operations UI 使用。

本文件定义第一版 scheduler status capability boundary：
- 只汇总注入式 provider 的状态。
- 不读取 PostgreSQL。
- 不读取 scheduler state store。
- 不注册 HTTP route。
- 不写 metrics 或 logs。
- 不启动或停止 timer。
- 不导入 runtime preset。

## 分层位置

status capability 位于生命周期组件旁边，而不是里面：

```text
runtime timer wiring.status()
shutdown hook.status()
process lifecycle metadata
  -> scheduler status capability snapshot
    -> future runtime capability descriptor
```

这一层只做只读投影，不拥有生命周期。

## 当前代码 Gate

第一版代码 gate 已经落地：

```text
apps/api/src/platform/simulation/simulation_worker_pending_commit_recovery_scheduler_status.ts
apps/api/src/platform/simulation/simulation_worker_pending_commit_recovery_scheduler_status.test.ts
```

允许导入 type：

```text
SimulationWorkerPendingRecoveryRuntimeTimerWiringStatus
SimulationWorkerPendingRecoveryRuntimeTimerShutdownHookStatus
```

不允许导入 runtime preset、route、PostgreSQL store、scheduler state store、timer facade 或 Node adapter。

## Snapshot Contract

第一版 snapshot 必须包含：

```text
kind
version
generatedAt
runtimeTimer
shutdownHook
processLifecycle
warnings
```

语义：
- `kind` 固定为 `simulation_worker_pending_recovery_scheduler_status`。
- `version` 固定为 `1`。
- `generatedAt` 来自注入的 `now()`。
- `runtimeTimer` 来自可选 runtime timer status provider。
- `shutdownHook` 来自可选 shutdown hook status provider。
- `processLifecycle` 只包含 adapter 层可提供的静态状态。
- `warnings` 只说明 status provider 缺失或不可用，不做诊断决策。

## Provider Contract

输入 provider：

```text
runtimeTimerStatus?()
shutdownHookStatus?()
processLifecycleStatus?
now()
```

status builder 必须：
- 对返回对象做 defensive copy。
- provider 缺失时返回 `unavailable`。
- provider 抛错时捕获并记录 warning。
- 不把 provider error 重新抛给调用者。

## Process Lifecycle Status

第一版 process lifecycle status 只允许静态字段：

```text
registeredSignals
source
```

不允许读取真实 process listener 数量。

## 禁止事项

本 gate 不允许：

```text
runtime preset import
HTTP route
PostgreSQL schema
PostgreSQL query
scheduler state store read
timer facade import
Node timer adapter import
process.env read
process.on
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
builds stable snapshot with kind and version
uses injected now for generatedAt
includes runtime timer status provider output
includes shutdown hook status provider output
includes process lifecycle static status
returns unavailable sections when providers are missing
captures provider errors as warnings
returns defensive snapshots
status capability stays independent from route, preset, PostgreSQL, scheduler state store, timer facade, process, claim, and lease modules
```

## Future Gates

status capability code gate 之后，runtime capability descriptor integration 和 runtime preset lifecycle entry 已经分开落地。后续还需要分开进入：

```text
platform core runtime service attachment design
structured logger adapter design
metrics adapter design
operations UI control design
```

platform core runtime service attachment 可以在 runtime service factory gate 完成后单独设计，但仍不能和 route、UI、metrics 或 multi-instance ownership 混在一起。

## 回滚路径

如果 status snapshot 语义不合适，回滚只需要删除：

```text
apps/api/src/platform/simulation/simulation_worker_pending_commit_recovery_scheduler_status.ts
apps/api/src/platform/simulation/simulation_worker_pending_commit_recovery_scheduler_status.test.ts
```

runtime wiring、shutdown hook、process lifecycle adapter、timer facade 和 scheduler runner 不应受影响。

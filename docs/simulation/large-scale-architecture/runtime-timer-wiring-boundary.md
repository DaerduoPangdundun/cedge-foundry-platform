# Runtime Timer Wiring Boundary

日期：2026-06-25

## 目的

pending recovery scheduler 已经有 state-backed one-shot runner、timer facade 和 Node timer adapter。下一步如果要把它放进真实 runtime，必须先把 runtime wiring 的责任边界单独写清楚。

本文件定义第一版 runtime timer wiring boundary：
- runtime wiring 只负责根据配置创建和停止 timer handle。
- runtime wiring 不实现 scheduler 策略。
- runtime wiring 不实现 Node timer API。
- runtime wiring 不读取或写入 simulation ledger。
- runtime wiring 不做 PostgreSQL claim、lease 或 leader election。
- runtime wiring 默认必须 disabled。

## 分层位置

当前分层必须保持为：

```text
bounded recovery cycle
  <- one-shot scheduler runner
    <- state-backed scheduler runner
      <- timer facade
        <- Node timer adapter
          <- runtime timer wiring
```

runtime wiring 是最外层生命周期装配，不是业务逻辑层。它只能把已经存在的组件接起来，不能把 due query、reload、planner、executor 或 retry logic 重新写一遍。

## 当前代码 Gate

第一版代码 gate 已经落地：

```text
apps/api/src/platform/simulation/simulation_worker_pending_commit_recovery_scheduler_runtime_wiring.ts
apps/api/src/platform/simulation/simulation_worker_pending_commit_recovery_scheduler_runtime_wiring.test.ts
```

未来允许同步：

```text
apps/api/src/core/runtime/platform_runtime_services.ts
apps/api/src/core/runtime/runtime_capabilities.ts
apps/api/src/core/runtime/runtime_capabilities.test.ts
```

但同步只能暴露可选 lifecycle/status slot，不能启动后台 timer。

## 配置模型

第一版 runtime wiring 的输入必须由调用方显式传入，不直接读环境变量：

```text
enabled
intervalMs
now()
stateBackedRunner
timerDriver
```

默认策略：
- `enabled` 默认 false。
- `intervalMs` 必须由调用方传入或由上层配置解析后传入。
- `now()` 必须可注入，便于测试。
- `stateBackedRunner` 必须是已构造好的 state-backed wrapper。
- `timerDriver` 必须是已构造好的 adapter。

环境变量解析可以作为后续独立 gate，不能混在第一版 runtime wiring 里。

## 启动语义

第一版 wiring 提供显式启动函数：

```text
startSimulationPendingRecoveryRuntimeTimer(input)
```

启动规则：
- 如果 disabled，返回 disabled status，不注册 timer。
- 如果 enabled，调用 timer facade 创建 handle。
- 同一 wiring 实例内重复 start 必须幂等。
- 不允许 module top-level 自动 start。
- 不允许 runtime preset import 后产生 side effect。

## Shutdown 语义

第一版 wiring 提供：

```text
stopSimulationPendingRecoveryRuntimeTimer(handle)
```

停止规则：
- 调用 timer facade 的 stop。
- 不强制取消 in-flight scheduler pass。
- 返回最后 status。
- 多次 stop 必须幂等。

process signal hook 不属于第一版。未来如果需要 `SIGTERM` 或 app shutdown hook，必须单独设计 host lifecycle boundary。

## Status Exposure

runtime wiring 可以暴露只读 status：

```text
disabled
enabled
started
stopped
inFlight
lastTickStartedAt
lastTickCompletedAt
lastError
```

status 只能来自 timer facade 和 wiring 自身，不允许读取 scheduler state store 或 PostgreSQL。

HTTP route、operations UI、metrics store 和 structured logger 都不是本 gate 内容。

## 单进程限制

在没有 PostgreSQL lease 或 leader election 前，runtime wiring 只能被视为单进程 convenience：
- 允许本地开发或单实例运行。
- 不证明多实例安全。
- 不拥有 recovery work。
- 不 claim pending results。
- 不防止多个进程同时触发 state-backed runner。

多实例能力必须等待独立的 scheduler ownership boundary。

## 禁止事项

本 gate 不允许：

```text
route registration
runtime preset automatic start
service constructor automatic start
module top-level timer start
environment variable parsing
PostgreSQL schema
claim table
lease table
leader election
metrics persistence
structured logger adapter
operations UI
real object reads
proposal writes
```

## Contract Tests

当前代码 gate 覆盖：

```text
disabled wiring does not register a timer
enabled wiring starts exactly one timer handle
repeated start is idempotent per wiring instance
stop delegates to timer facade and is idempotent
status is read-only and defensive
wiring creates without starting the scheduler facade
convenience helper starts only explicit enabled wiring
```

## Future Gates

runtime timer wiring code gate 之后还需要分开进入：

```text
runtime preset wiring design
structured logger adapter design
metrics adapter design
scheduler ownership and lease design
operations UI control design
```

这些 gate 不能合并成一个“大后台 worker”改动。

## 回滚路径

如果 runtime wiring 造成生命周期风险，回滚应只删除：

```text
apps/api/src/platform/simulation/simulation_worker_pending_commit_recovery_scheduler_runtime_wiring.ts
apps/api/src/platform/simulation/simulation_worker_pending_commit_recovery_scheduler_runtime_wiring.test.ts
```

timer facade、Node adapter、state-backed runner 和 bounded recovery cycle 不应受影响。

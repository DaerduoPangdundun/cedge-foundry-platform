# Runtime Timer Environment Mapping Boundary

日期：2026-06-25

## 目的

runtime timer configuration parser 已经能把 raw config 标准化，但 raw config 仍需要从宿主配置来源映射出来。下一步先定义环境变量映射边界：它只把调用方传入的 env-like object 转成 parser raw config，不直接读取 `process.env`，也不接 runtime preset。

本文件定义第一版 runtime timer environment mapping boundary：
- 定义稳定 env key。
- 只读取传入的 env-like object。
- 输出 runtime timer raw config。
- 不解析 boolean 或 number 语义。
- 不启动 timer。
- 不导入 runtime wiring、timer facade、Node adapter 或 runtime preset。

## 分层位置

环境映射层位于 parser 前面：

```text
env-like object
  -> runtime timer environment mapper
    -> raw config object
      -> runtime timer configuration parser
        -> runtime timer wiring input
```

mapper 只负责字段命名和拷贝，不负责默认值、clamp、warning 或生命周期。

## Env Keys

第一版只定义两个 key：

```text
FOUNDRY_SIMULATION_PENDING_RECOVERY_TIMER_ENABLED
FOUNDRY_SIMULATION_PENDING_RECOVERY_TIMER_INTERVAL_MS
```

命名保持长而明确，避免和普通 simulation tick 或 worker queue 配置混淆。

## 当前代码 Gate

第一版代码 gate 已经落地：

```text
apps/api/src/platform/simulation/simulation_worker_pending_commit_recovery_scheduler_runtime_env.ts
apps/api/src/platform/simulation/simulation_worker_pending_commit_recovery_scheduler_runtime_env.test.ts
```

允许导入：

```text
type SimulationWorkerPendingRecoveryRuntimeTimerRawConfig
```

不允许导入 parser 函数、runtime wiring、timer facade、Node adapter 或 runtime preset。

## Mapping Contract

输入：

```text
Record<string, string | undefined>
```

输出：

```text
SimulationWorkerPendingRecoveryRuntimeTimerRawConfig
```

规则：
- missing enabled key 不写入 raw `enabled`。
- missing interval key 不写入 raw `intervalMs`。
- present enabled key 原样写入 raw `enabled`。
- present interval key 原样写入 raw `intervalMs`。
- blank string 保留给 parser 判断。
- 返回对象必须是新的 defensive object。

## 禁止事项

本 gate 不允许：

```text
process.env read
runtime_env.ts import
runtime preset import
parser function import
runtime wiring import
timer facade import
Node timer adapter import
route registration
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
missing env maps to empty raw config
enabled env key maps to raw enabled
interval env key maps to raw intervalMs
blank values are preserved for parser warnings
unknown env keys are ignored
returned raw config is defensive
mapper stays independent from parser function, runtime wiring, timer facade, adapter, route, schema, claim, and lease modules
```

## Future Gates

environment mapping code gate 之后还需要分开进入：

```text
runtime preset wiring design
```

runtime preset wiring 必须单独设计，不能和 route、UI、metrics 或 multi-instance ownership 混在一起。

## 回滚路径

如果 env mapping 造成配置命名风险，回滚只需要删除：

```text
apps/api/src/platform/simulation/simulation_worker_pending_commit_recovery_scheduler_runtime_env.ts
apps/api/src/platform/simulation/simulation_worker_pending_commit_recovery_scheduler_runtime_env.test.ts
```

parser、runtime wiring、timer facade 和 Node adapter 不应受影响。

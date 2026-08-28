# Runtime Timer Configuration Parsing Boundary

日期：2026-06-25

## 目的

runtime timer wiring 已经提供显式 lifecycle controller，但它仍然要求调用方传入 `enabled` 和 `intervalMs`。下一步需要一个纯配置解析层，把外部原始配置标准化成 wiring 可用的最小配置，同时继续禁止直接读取环境变量或接入 runtime preset。

本文件定义第一版 runtime timer configuration parsing boundary：
- 只解析调用方传入的 raw config。
- 输出稳定的 normalized config。
- 默认 disabled。
- 默认 interval 使用保守值。
- 对非法值返回 warning，不抛出进程级错误。
- 不启动 timer。
- 不导入 runtime wiring、timer facade、Node timer adapter 或 runtime preset。

## 分层位置

配置解析层位于 runtime wiring 之外，但仍不是宿主 runtime：

```text
raw config object
  -> runtime timer configuration parser
    -> runtime timer wiring input
      -> timer facade
        -> Node timer adapter
```

parser 只负责把不可信输入标准化，不负责生命周期。

## 当前代码 Gate

第一版代码 gate 已经落地：

```text
apps/api/src/platform/simulation/simulation_worker_pending_commit_recovery_scheduler_runtime_config.ts
apps/api/src/platform/simulation/simulation_worker_pending_commit_recovery_scheduler_runtime_config.test.ts
```

本 gate 不允许修改 runtime preset 或服务构造函数。

## Raw Config Contract

输入可以包含：

```text
enabled
intervalMs
```

允许输入类型：
- `enabled`: boolean 或常见字符串。
- `intervalMs`: number 或数字字符串。

不允许 parser 自己读取：

```text
process.env
runtime_env.ts
runtime preset
database config
HTTP request
```

## Normalized Config

输出必须包含：

```text
enabled
intervalMs
warnings
sources
```

语义：
- `enabled` 永远是 boolean。
- `intervalMs` 永远是安全整数毫秒值。
- `warnings` 是稳定字符串数组，便于测试和后续 status 暴露。
- `sources` 记录字段来自 input 还是 default。

## 默认值

第一版默认：

```text
enabled: false
intervalMs: 60000
minIntervalMs: 1000
maxIntervalMs: 3600000
```

这些值只代表 parser 安全边界，不代表生产推荐配置。

## 错误策略

parser 不抛出配置错误，避免配置解析成为进程启动炸点。

规则：
- 缺失 `enabled` 使用 false。
- 无法识别的 `enabled` 使用 false 并记录 warning。
- 缺失 `intervalMs` 使用默认值。
- 非数字、非有限值或非正数 interval 使用默认值并记录 warning。
- 小于最小值的 interval clamp 到最小值并记录 warning。
- 大于最大值的 interval clamp 到最大值并记录 warning。

是否把 warning 上升为 startup failure，留给未来 host runtime policy gate。

## 禁止事项

本 gate 不允许：

```text
process.env read
runtime preset import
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
missing config defaults to disabled safe interval
boolean enabled values are preserved
string enabled values are normalized
invalid enabled values warn and disable
numeric interval values are preserved
numeric string interval values are normalized
missing or invalid interval values default with warning
interval lower and upper bounds are clamped with warning
parser returns defensive warning/source arrays
parser stays independent from runtime wiring, timer facade, adapter, route, schema, claim, and lease modules
```

## Future Gates

配置解析 code gate 之后还需要分开进入：

```text
runtime preset wiring design
```

runtime preset wiring 必须单独设计，不能和 route、UI、metrics 或 multi-instance ownership 混在一起。

## 回滚路径

如果 parser 造成配置语义风险，回滚只需要删除：

```text
apps/api/src/platform/simulation/simulation_worker_pending_commit_recovery_scheduler_runtime_config.ts
apps/api/src/platform/simulation/simulation_worker_pending_commit_recovery_scheduler_runtime_config.test.ts
```

runtime wiring、timer facade、Node adapter 和 scheduler runner 不应受影响。

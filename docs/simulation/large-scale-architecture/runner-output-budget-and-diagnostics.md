# Runner Output Budget and Diagnostics

## 目的

runner 会把 simulation 从手动 tick 推到自动推演、批量 replay 和 worker 计算。这里最容易失控的不是某个规则算错，而是输出太大、诊断太散、失败路径半提交。

本文件定义第一层输出预算和诊断协议：

- runner 输出必须先回到 service。
- service 在 commitTick 前统一校验预算。
- diagnostics 是 tick 执行证据，不是 event ledger。
- 真实对象写入和 proposal 仍由后续桥接层处理。

## 当前落点

第一批代码落在：

```text
apps/api/src/platform/simulation/simulation_runner_diagnostics.ts
apps/api/src/platform/simulation/simulation_tick_runner.ts
apps/api/src/platform/simulation/platform_simulation.ts
packages/shared/src/simulation.ts
```

当前不新增独立 diagnostics 表。PostgreSQL tick 表已经用 `payload jsonb` 保存完整 tick，内存 store 也保存完整 tick，所以第一阶段把归一化后的 diagnostics 放进 `tick.diagnostics`。

后续如果需要按 rulePackVersion、workerVersion、outputHash 查询，再拆：

```text
platform_simulation_runner_diagnostics
```

## Budget 分层

runner 输出预算分三层。

### 业务账本预算

这些预算已经由 service 在 commit 前校验：

```text
maxEventsPerTick
maxMetricsPerTick
maxStatePatchesPerTick
maxEventsPerRun
maxMetricsPerRun
maxObjectStatesPerRun
```

超限语义：

```text
reject tick
do not commit partial ledger rows
do not advance run.currentTick
```

### 诊断预算

第一批新增：

```text
maxRunnerDiagnosticsPerTick
maxRunnerDiagnosticMessageLength
```

语义：

- diagnostic 条数超过 `maxRunnerDiagnosticsPerTick` 时拒绝 tick。
- diagnostic message 超过 `maxRunnerDiagnosticMessageLength` 时截断并记录 `messageTruncated`。
- diagnostics 不计入 eventCount、metricCount、statePatchCount。

条数超限拒绝，是为了防止错误 runner 用大量诊断吞掉 tick payload。message 截断，是为了保留成功 tick 的执行证据，同时控制 payload 尺寸。

### 后续资源预算

后续 worker 接入前再实现：

```text
maxRunDurationMs
maxWorkerDurationMs
maxMemoryMb
maxOutputBytes
```

这些预算不应藏在 worker 内部。worker 可以上报 resourceUsage，但最终是否接受结果仍由 service/runner contract 决定。

## Diagnostics Shape

归一化后的诊断形状：

```text
severity
code
message
source
rulePackId
rulePackVersion
workerVersion
inputHash
outputHash
resourceUsage
details
```

最小字符串诊断：

```ts
["inline rule pack v1"]
```

会归一化为：

```ts
{
  severity: "info",
  code: "runner.message",
  message: "inline rule pack v1",
  source: "runner"
}
```

结构化诊断：

```ts
{
  severity: "warning",
  code: "rule.capacity.near_limit",
  message: "capacity rule is near its limit",
  source: "rule_pack",
  rulePackId: "capacity-rules",
  rulePackVersion: "2026.06.25",
  inputHash: "input-hash",
  outputHash: "output-hash",
  resourceUsage: {
    durationMs: 12,
    memoryMb: 32
  }
}
```

## Traceability

每个提交 tick 应能回答：

- 这个输出来自 manual、inline runner 还是 worker。
- 如果来自 rule pack，rulePackVersion 是什么。
- 输入和输出 hash 是什么。
- runner 输出了多少 event、metric、state patch。
- 是否发生诊断截断。

第一阶段这些证据在 `tick.diagnostics`。后续 worker/replay 场景再把 outputHash 与幂等提交表关联。

## 不进入 Diagnostics 的内容

不要把这些内容塞进 diagnostics：

- 完整对象快照。
- 大批量 event payload。
- 真实对象写入请求。
- proposal draft。
- route/session/auth 上下文。
- rule pack 可执行源码。

diagnostics 是审计线索，不是数据湖，也不是错误日志全集。

## Contract Tests

当前必须覆盖：

```text
string diagnostics normalize to structured diagnostics
structured diagnostics preserve rulePackVersion and outputHash
runner output counts appear in resourceUsage
diagnostic count overflow rejects before commit
diagnostic overflow does not advance run.currentTick
runner still receives no SimulationStore handle
```

后续 worker 接入前增加：

```text
worker result with duplicate outputHash is idempotent or conflicts
workerVersion appears in diagnostics
worker resource budget failure produces no partial tick
```

## 当前不做

```text
diagnostics query API
diagnostics table
worker job table
rule pack DSL
proposal bridge
source object writes
browser-side runner
```

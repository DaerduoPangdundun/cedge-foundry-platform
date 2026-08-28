# Worker Result Envelope And Idempotency

## 目的

worker 是 simulation 从轻量 inline runner 走向城市级、供应链级、工厂级大规模计算的关键扩展点。它不能变成第二套 ledger，也不能绕过 service 直接提交真实对象。

本文件定义 worker result envelope 和 `outputHash` 幂等语义：

- worker 只返回计算结果。
- outputHash 只覆盖可提交业务输出。
- diagnostics 是执行证据，不参与 outputHash。
- service/coordinator 仍负责最终校验和 `commitTick`。

## 当前阶段

当前只允许落最小 helper：

```text
apps/api/src/platform/simulation/simulation_worker_contract.ts
apps/api/src/platform/simulation/simulation_worker_contract.test.ts
```

这一步不做：

```text
worker queue
worker scheduler
worker result table
HTTP worker callback route
store idempotency table
proposal bridge
real object writes
```

## Result Envelope

worker result envelope 必须包含：

```text
jobId
runId
tickIndex
status
workerVersion
events
metrics
statePatches
diagnostics
inputHash
outputHash
durationMs
completedAt
```

第一阶段只接受：

```text
status: completed | failed
```

`completed` 可以包含 events、metrics、statePatches。`failed` 可以包含 diagnostics，但不能携带可提交 ledger output。

## outputHash Scope

`outputHash` 覆盖：

```text
runId
tickIndex
status
workerVersion
inputHash
events
metrics
statePatches
```

`outputHash` 不覆盖：

```text
jobId
diagnostics
durationMs
completedAt
resourceUsage
```

原因：

- jobId 是执行实例，不是计算内容。
- diagnostics 可能因日志、耗时、警告顺序而变化。
- duration/resourceUsage 是运行证据，不应改变业务输出的身份。
- completedAt 是提交上下文，不是仿真结果。

## Canonical JSON

hash 输入必须使用 canonical JSON：

```text
object keys sorted
arrays keep order
undefined fields omitted
null kept
numbers kept as JSON numbers
strings kept as JSON strings
```

同一逻辑输出即使对象 key 顺序不同，也必须得到同一个 `outputHash`。

hash 格式：

```text
sha256:<hex>
```

## 提交语义

worker result 进入 service/coordinator 时：

```text
validate jobId/runId/tickIndex
normalize envelope
compute canonical outputHash
compare supplied outputHash when present
convert completed result into runner output
service validates limits
service commitTick
```

如果同一 tick 已经提交：

```text
same outputHash -> already committed or idempotent success
different outputHash -> conflict
```

当前没有 idempotency table 时，可以先返回 conflict；但 envelope helper 必须先保证 `outputHash` 可稳定计算。

## Diagnostics

worker result 转 runner output 时，diagnostics 应补充：

```text
source: worker
workerVersion
inputHash
outputHash
resourceUsage.durationMs
```

diagnostics 仍由 `simulation_runner_diagnostics.ts` 统一归一化和预算控制。

## Failure Result

failed result 的语义：

```text
status: failed
events: []
metrics: []
statePatches: []
diagnostics: required
```

第一阶段不自动推进 run 到 failed。后续 coordinator 可以基于策略决定：

```text
retry job
mark run failed
leave run running with failed job evidence
```

## Contract Tests

当前 helper 必须覆盖：

```text
same logical output with different object key order has same outputHash
provided mismatched outputHash is rejected
runId or tickIndex mismatch is rejected before output conversion
failed result with ledger output is rejected
completed result converts to SimulationTickRunnerOutput
worker diagnostics carry outputHash and workerVersion
```

## 后续升级点

后续再进入：

```text
worker job table
idempotent result table
worker callback route
job lease and retry
worker readiness status
worker queue observability
```

这些能力需要 PostgreSQL/schema/readiness 一起设计，不能藏在 runner helper 内。

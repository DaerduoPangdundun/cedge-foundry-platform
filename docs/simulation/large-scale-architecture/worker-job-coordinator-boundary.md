# Worker Job Coordinator Boundary

## 目的

worker result envelope 已经定义了计算结果的形状和 `outputHash`。下一步不能直接上队列或回调路由，否则 worker、store、HTTP 和真实对象很容易搅在一起。

本文件定义 worker job coordinator 的第一层边界：

- coordinator 做状态决策。
- service 仍负责最终校验和 `commitTick`。
- worker 不直接写 ledger。
- 当前不需要 worker job table。

## 当前阶段

允许落最小 helper：

```text
apps/api/src/platform/simulation/simulation_worker_coordinator.ts
apps/api/src/platform/simulation/simulation_worker_coordinator.test.ts
```

当前不做：

```text
worker queue
worker lease
worker retry scheduler
HTTP callback route
idempotency table
PostgreSQL schema
run status transition policy
```

## Coordinator 输入

coordinator 决策只需要：

```text
runId
run.currentTick
normalized worker result envelope
optional committed tick evidence
```

它不需要：

```text
SimulationStore
PlatformObjectService
route request
auth session
proposal bridge
worker SDK
```

## Decision 状态

第一阶段定义这些状态：

```text
ready_to_commit
already_committed
conflict
not_ready
failed_result
```

含义：

- `ready_to_commit`: result tick 是 run 的下一 tick，可以交给 service 继续做 limit 校验和 commit。
- `already_committed`: 同一 run/tick 已提交，并且 outputHash 相同。
- `conflict`: 同一 run/tick 已提交，但 outputHash 不同，或 result 属于过去 tick 且缺少可验证已提交证据。
- `not_ready`: result tick 跳过了当前 tick，不能提交。
- `failed_result`: worker 明确失败，不生成 ledger output。

## Idempotency Evidence

当前没有 result table 时，已提交证据可以来自：

```text
tick.diagnostics[].outputHash
```

后续有独立表时，可以来自：

```text
platform_simulation_worker_results.output_hash
```

coordinator 不负责查询证据。调用方把证据传入，coordinator 只做纯决策。

## Commit Ready 语义

`ready_to_commit` 的输出应包含：

```text
runId
tickIndex
outputHash
runnerOutput
```

`runnerOutput` 来自 `simulationWorkerResultToTickRunnerOutput`，仍然只是计算输出。后续 service 必须继续执行：

```text
event/metric/state patch limit checks
state builder
ledger count checks
commitTick
```

coordinator 不可调用 `commitTick`。

## Failure Result 语义

`failed_result` 不推进 run。

第一阶段只返回：

```text
outputHash
diagnostics
```

是否重试、是否把 run 标记 failed、是否暴露 UI job error，后续由 job policy 决定。

## Contract Tests

当前 helper 至少覆盖：

```text
next tick completed result becomes ready_to_commit
same committed outputHash becomes already_committed
different committed outputHash becomes conflict
past tick without committed evidence becomes conflict
future tick becomes not_ready
failed result becomes failed_result and carries no runner output
```

## 后续升级

之后再进入：

```text
worker job record type
worker result table
callback route
lease/retry scheduler
readiness.workers
UI pending job panel
```

这些要和 PostgreSQL schema、readiness、operations 文档一起推进。

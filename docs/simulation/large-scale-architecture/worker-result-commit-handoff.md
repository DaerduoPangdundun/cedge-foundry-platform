# Worker Result Commit Handoff

## 目的

worker result store 已经能保存 `pending_commit` 证据，但它不保存完整 ledger output。下一步需要定义 `pending_commit` result 如何交给 service 的 `commitTick` 路径，同时继续保持 worker、store、service 三层分离。

本文件定义 worker result commit handoff：

- coordinator 产出 `ready_to_commit` decision。
- result store 只保存轻量幂等证据。
- handoff helper 校验 result、decision、run 的一致性。
- handoff helper 给 runner output 补提交证据 diagnostic。
- service 仍负责 limit 校验、state builder 和 `commitTick`。

## 当前阶段

允许落最小纯 helper：

```text
apps/api/src/platform/simulation/simulation_worker_commit_handoff.ts
apps/api/src/platform/simulation/simulation_worker_commit_handoff.test.ts
```

当前不做：

```text
PlatformSimulationService public worker commit method
worker callback route
PostgreSQL result blob table
background committer
scheduler poller
route auth integration
UI pending commit panel
```

## Handoff 输入

第一阶段 handoff 输入只需要：

```text
run.runId
run.currentTick
resultRecord.status
resultRecord.decisionKind
resultRecord.runId
resultRecord.tickIndex
resultRecord.outputHash
ready_to_commit decision.runnerOutput
ready_to_commit decision.outputHash
```

它不需要：

```text
SimulationStore
SimulationWorkerStores
PlatformObjectService
route request
auth session
proposal bridge
worker queue
```

## 准入条件

handoff 只接受：

```text
result.status == pending_commit
result.decisionKind == ready_to_commit
decision.kind == ready_to_commit
result.runId == decision.runId == run.runId
result.tickIndex == decision.tickIndex == run.currentTick + 1
result.outputHash == decision.outputHash
```

拒绝：

```text
committed result
duplicate result
conflict result
failed result
not_ready result
stale tick
future tick
run mismatch
outputHash mismatch
```

## 输出

handoff 输出是 transient commit payload：

```text
resultId
jobId
runId
tickIndex
expectedCurrentTick
outputHash
runnerOutput
```

`runnerOutput` 仍然是计算输出，不是持久 ledger row。

## Commit Evidence Diagnostic

coordinator 的重复提交判断依赖已提交 tick 的 `diagnostics[].outputHash`。

因此 handoff 必须保证 `runnerOutput.diagnostics` 中至少有一个：

```text
source: worker
code: worker.output_hash
outputHash: <worker output hash>
```

如果 worker 自己已经提供同一个 `outputHash` 的 diagnostic，handoff 不重复追加。

如果 worker 没有 diagnostic，handoff 追加轻量 evidence diagnostic。这样后续同一 tick 的重复 worker result 可以走：

```text
same outputHash -> already_committed
different outputHash -> conflict
```

## 与 Service 的关系

handoff 不调用 `commitTick`。

后续 service worker commit method 可以按顺序执行：

```text
load run
load pending result
rebuild or load ready_to_commit decision.runnerOutput
prepareSimulationWorkerCommitHandoff
normalize events
normalize metrics
build states
commitTick(expectedCurrentTick)
markResultCommitted(resultId)
```

注意：`markResultCommitted` 必须在 `commitTick` 成功后执行。第一阶段不实现这个 service method。

service 侧 payload builder 和后续事务顺序见 [Worker Result Service Commit Flow 设计](worker-result-service-commit-flow.md)。handoff 本身不读取 store，也不准备 `SimulationTickCommit`。

## Contract Tests

当前 helper 必须覆盖：

```text
pending_commit ready result creates handoff
handoff appends worker.output_hash diagnostic when missing
handoff does not duplicate existing outputHash diagnostic
non pending result is rejected
run or outputHash mismatch is rejected
stale or future tick is rejected
helper does not mutate original runnerOutput
```

## 后续升级

后续再进入：

```text
worker result blob reference
service commit worker result method
PostgreSQL transaction boundary
callback route
background committer
readiness.workers
observability metrics
```

这些必须和 PostgreSQL migration gate、operations readiness 一起推进，不能藏进 handoff helper。

# Worker Result Service Commit Flow

## 目的

worker result handoff 已经能生成 transient runner output，但真正推进 run tick 的权力仍然只能在 service 层。现在需要把 service 侧的提交顺序写清楚，避免后续 callback route、scheduler 或 worker store 直接调用 `commitTick`。

本文件定义 worker result service commit flow：

- handoff helper 只做 pending result 准入。
- service commit builder 只准备 `SimulationTickCommit` payload。
- `SimulationStore.commitTick` 仍是唯一账本写入点。
- `markResultCommitted` 必须在 `commitTick` 成功之后执行。

## 当前阶段

允许落最小内部 builder 和内部 orchestration helper：

```text
apps/api/src/platform/simulation/simulation_worker_service_commit.ts
apps/api/src/platform/simulation/simulation_worker_service_commit.test.ts
apps/api/src/platform/simulation/simulation_worker_service_commit_orchestration.test.ts
```

当前不做：

```text
PlatformSimulationService public worker commit method
HTTP worker callback route
background committer
PostgreSQL worker result transaction
scheduler poller
readiness.workers
UI pending commit action
```

## 顺序

未来 service 方法应按固定顺序执行：

```text
1. load run in scope
2. load pending result
3. load or rebuild ready_to_commit decision.runnerOutput
4. prepareSimulationWorkerCommitHandoff
5. buildSimulationWorkerServiceTickCommit
6. SimulationStore.commitTick
7. SimulationWorkerResultStore.markResultCommitted
```

当前阶段实现第 5 步，以及一个内部 helper 串联第 6、7 步。这个 helper 不注册到 `PlatformSimulationService` public surface，也不提供 HTTP callback。

## Builder 输入

builder 只需要：

```text
handoff
run
store.ledgerCounts
store.hasState
limits
tickId
simTime
startedAt
completedAt
```

它不需要：

```text
route request
auth session
worker store write handle
result store write handle
proposal bridge
object service
HTTP response
```

## Builder 输出

输出是 service 可以交给 `commitTick` 的 payload：

```text
commit.expectedCurrentTick
commit.run
commit.tick
commit.intents
commit.events
commit.metrics
commit.states
```

同时返回 normalized pieces，方便后续 service response 或测试断言。

## Orchestration Helper

内部 orchestration helper 只做：

```text
buildSimulationWorkerServiceTickCommit
ledgerStore.commitTick(commit)
resultStore.markResultCommitted(resultId)
```

它必须遵守：

```text
build failure -> no commitTick, no markResultCommitted
commitTick failure -> no markResultCommitted
commitTick success -> markResultCommitted exactly once
```

它不做：

```text
load run
load result
rebuild decision
route auth
retry scheduling
transaction adapter
HTTP response mapping
```

## 失败语义

builder 失败时必须发生在 `commitTick` 前。

必须拒绝：

```text
handoff.runId != run.runId
handoff.expectedCurrentTick != run.currentTick
handoff.tickIndex <= run.currentTick
event count over limit
metric count over limit
state patch count over limit
run event budget overflow
run metric budget overflow
state projection limit overflow
```

这些错误不得标记 result committed。

## 与现有 advanceRunTick 的关系

`advanceRunTick` 当前已经包含手动请求、inline runner、limit check、normalization、state builder 和 `commitTick`。worker service commit builder 先不改动这个公开路径。

后续若要收敛重复逻辑，可以把手动 tick 和 worker tick 共同使用的 commit builder 抽到更通用的 service helper。但在第一阶段，不为了一点重复去重构公开路径。

## Contract Tests

当前 builder 必须覆盖：

```text
pending handoff builds a SimulationTickCommit payload
worker output is normalized into events metrics states
tick diagnostics include handoff runner diagnostics
builder does not mutate input run
event and metric limits fail before commit payload
run budget overflow fails before commit payload
mismatched run/currentTick fails before commit payload
```

当前 orchestration helper 必须覆盖：

```text
commitTick happens before markResultCommitted
markResultCommitted is skipped when build fails
markResultCommitted is skipped when commitTick fails
committed result is returned after successful commit
```

## 后续升级

后续再进入：

```text
PlatformSimulationService internal method
PostgreSQL transaction alignment
worker callback route
background committer
observability and readiness
```

这些能力需要和 worker result store、PostgreSQL transaction gate、operations readiness 一起推进。

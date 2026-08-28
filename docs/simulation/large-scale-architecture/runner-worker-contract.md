# Runner 与 Worker Contract 设计

日期：2026-06-25

## 目标

`SimulationTickRunner` 是 tick 从手动输入走向自动推演的扩展点。它可以执行规则、调用 worker、运行批处理或接入外部仿真模型，但不能直接写 store，也不能直接写真实对象。

本文件定义 runner、worker、batch replay 的边界，避免未来把计算、账本提交和真实写入混在一起。

## 基本原则

- runner 只计算输出，不提交 ledger。
- service 负责统一校验和 `commitTick`。
- worker 可以异步计算，但最终输出必须回到 simulation ledger。
- runner 不直接生成真实 proposal；proposal bridge 是单独阶段。
- runner 的输入来自 run snapshot、当前 state、intent、parameters 和 rule pack。
- runner 不直接读取实时真实对象，除非通过显式 snapshot refresh 设计。

## 执行流

```mermaid
flowchart LR
  request["advance tick request"]
  service["PlatformSimulationService"]
  state["current run state"]
  runner["SimulationTickRunner"]
  worker["External Worker\noptional"]
  output["events / metrics / statePatches / diagnostics"]
  store["SimulationStore.commitTick"]

  request --> service
  service --> state
  service --> runner
  runner --> worker
  worker --> runner
  runner --> output
  output --> service
  service --> store
```

关键点：只有 service 调用 `SimulationStore.commitTick`。

worker coordinator 可以判断 result 是 ready、duplicate、conflict 还是 failed，但不能直接提交 ledger。当前第一版见 [Worker Job Coordinator Boundary 设计](worker-job-coordinator-boundary.md)。

worker job/result store 的状态机和 retry 边界见 [Worker Job Result Store Lifecycle 设计](worker-job-result-store-lifecycle.md)。这部分先定义状态转换，不创建表、不接 scheduler。

`pending_commit` result 交给 service 前的 transient payload 边界见 [Worker Result Commit Handoff 设计](worker-result-commit-handoff.md)。handoff 只补提交证据和 next tick 校验，不调用 `commitTick`。

## Runner 输入

建议输入：

```text
run
scenario
currentState
intents
manualEvents
manualMetrics
manualStatePatches
rulePackId
parameters
scope
actor
tickIndex
simTime
```

输入必须是 run 世界内的状态，不是实时真实对象查询结果。

## Runner 输出

建议输出：

```text
events
metrics
statePatches
diagnostics
warnings
resourceUsage
```

输出不包含：

```text
store writes
proposal writes
source system writes
HTTP response object
```

## 执行模式

### Manual

调用方显式传入 event、metric、state patch。runner 可以是 `none`。

适合：

- 最小 API。
- 测试。
- 外部仿真结果导入。

### Inline

runner 在 API 进程内执行轻量规则。

适合：

- 小规模经营模拟。
- pipeline throughput。
- factory cell simulation。

限制：

- 必须有耗时上限。
- 必须有输出数量上限。
- 不允许阻塞长任务。

### Worker

service 或 scheduler 提交 worker job，worker 计算后返回输出。

适合：

- 城市级模拟。
- agent-based simulation。
- 大规模供应链网络。
- Monte Carlo 参数扫描。

限制：

- worker 不能直接提交 ledger，除非通过受控 coordinator。
- worker output 必须可校验。
- worker failure 必须可重试或可标记 run failed。

### Batch Replay

一次 scenario 生成多个 run，比较不同参数。

适合：

- 参数敏感性分析。
- 多策略对比。
- 压测吞吐量。

限制：

- 每个 run 仍保持独立 ledger。
- cross-run comparison 是查询层，不混入单 run ledger。

## Worker Job Contract

worker job 建议字段：

```text
jobId
runId
scenarioId
tickIndex
inputSnapshotRef
currentStateRef
parameters
rulePackId
requestedBy
createdAt
expiresAt
```

worker result 建议字段：

```text
jobId
runId
tickIndex
status
events
metrics
statePatches
diagnostics
durationMs
workerVersion
outputHash
```

`outputHash` 用于审计和幂等提交。

当前第一版 outputHash 细则见 [Worker Result Envelope And Idempotency 设计](worker-result-envelope-and-idempotency.md)。`outputHash` 只覆盖可提交业务输出，不覆盖 diagnostics、duration、completedAt 或 jobId。

## 幂等与并发

Runner/worker 输出可能重复到达。提交时必须依赖 store 的 tick 串行保护：

```text
expectedCurrentTick
tickIndex
runId
outputHash
```

如果同一个 tick 已提交：

- 相同 outputHash 可以返回 already committed。
- 不同 outputHash 必须返回 conflict。

第一阶段可以只返回 conflict，后续再设计 idempotent result table。

## Limit 与 Budget

runner 必须接受平台 limits：

```text
maxEventsPerTick
maxMetricsPerTick
maxStatePatchesPerTick
maxRunnerDiagnosticsPerTick
maxRunnerDiagnosticMessageLength
maxObjectStatesPerRun
maxRunDurationMs
maxWorkerDurationMs
maxMemoryMb
```

输出超限时：

- 不提交部分 tick。
- 返回 failed diagnostics。
- run 可以保持原 currentTick，或显式进入 failed 状态。

具体策略进入代码前再定，但不能半提交。

当前第一批代码已经明确：

- event、metric、statePatch 超限时拒绝 tick。
- diagnostic 条数超限时拒绝 tick。
- diagnostic message 超长时截断，并在 details 标记 `messageTruncated`。
- diagnostics 不计入 event ledger。

## Rule Pack 设计

第一阶段不要引入复杂 DSL。优先支持：

```text
TypeScript rule pack
explicit rule registry
versioned rulePackId
input/output schema
```

rule pack 必须声明：

```text
profile
supportedObjectTypes
supportedMetricKeys
supportedEventTypes
maxTickLookback
requiresSnapshot
```

不要让 rule pack 随意 import 平台内部服务。

## Diagnostics

runner 输出 diagnostics 应包含：

```text
rulePackId
rulePackVersion
workerVersion
inputHash
outputHash
warnings
resourceUsage
durationMs
```

diagnostics 不一定全部进入 event ledger，但 run/tick 应能追踪执行证据。

当前第一批代码详见 [Runner Output Budget And Diagnostics 设计](runner-output-budget-and-diagnostics.md)。归一化后的 diagnostics 先写入 `tick.diagnostics`，不新增 query API，也不新增独立表。

## Contract Test 要求

后续代码测试至少覆盖：

- runner 输出由 service commit，而不是 runner 直接写 store。
- runner 超限时不提交部分 tick。
- worker duplicate result 不产生重复 ledger。
- failed runner 不推进 currentTick。
- diagnostics 可追踪 rulePackVersion 或 workerVersion。
- runner 不读取真实对象，除非输入中有 snapshot reference。

## 当前第一批代码策略

第一批只允许接入 `inline` runner 的最小 helper：

```text
apps/api/src/platform/simulation/simulation_tick_runner.ts
apps/api/src/platform/simulation/simulation_tick_runner.test.ts
```

当前语义：

```text
manual tick request remains valid when runner mode is none
inline runner output is additive with manual events/metrics/statePatches
service validates combined output before commitTick
runner receives no SimulationStore handle
runner failure or output limit violation creates no partial tick
runner diagnostics normalize into tick.diagnostics
diagnostic count overflow creates no partial tick
worker result envelope computes stable outputHash
worker coordinator decision does not write store
worker job lifecycle state transitions are explicit
```

这一步不设计 worker job queue、不设计 rule pack DSL、不增加 proposal bridge。runner/worker helper 只返回计算输出，账本提交仍留在 `PlatformSimulationService`。

## 文件拆分建议

未来代码位置：

```text
apps/api/src/platform/simulation/simulation_tick_runner.ts
apps/api/src/platform/simulation/simulation_worker_contract.ts
apps/api/src/platform/simulation/simulation_runner_diagnostics.ts
apps/api/src/platform/simulation/simulation_rule_pack_registry.ts
```

测试位置：

```text
apps/api/src/platform/simulation/simulation_tick_runner.test.ts
apps/api/src/platform/simulation/simulation_worker_contract.test.ts
```

如果 runner 代码接近 800 行，应按 manual、inline、worker 分文件。

## 不做清单

当前不要做：

- 在 runner 内直接调用 `SimulationStore.commitTick`。
- 在 runner 内写 proposal。
- 在 worker 内写真实对象。
- 让 rule pack import route/session。
- 一开始就设计完整 DSL。
- 把 cross-run comparison 混进单 run tick。

## 结论

Runner/worker 是 simulation 从账本变成推演引擎的关键，但它必须保持“计算输出”和“账本提交”分离。这样未来无论是经营类游戏、城市沙盘还是工业吞吐量压测，都能扩展计算能力，而不破坏审计和权限边界。

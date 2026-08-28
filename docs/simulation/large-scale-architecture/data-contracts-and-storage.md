# 数据契约与存储路径

日期：2026-06-25

## 目标

本文件定义大规模 simulation 的数据账本和存储演进路径。核心目标是让内存 store、PostgreSQL store、时序指标 store 和未来外部存储都遵守同一套语义。

## 概念边界

### Scenario

Scenario 是设计期配置：

```text
scenarioId
name
profile
savedObjectSetId
ontologyVersion
rulePackId
allowedActionTypeIds
parameters
scope
```

Scenario 可以被编辑、复制、归档。它不是一次运行的事实账本。

### Run

Run 是一次执行：

```text
runId
scenarioId
clockMode
snapshot
parameters
currentTick
status
scope
```

Run 一旦创建，应保留它的输入快照、参数和 lineage。历史 run 不应随 scenario 或真实对象变更而漂移。

### Tick

Tick 是 run 的时间推进单位：

```text
tickIndex
simTime
inputCount
eventCount
metricCount
statePatchCount
status
durationMs
```

同一个 run 内，tick 必须串行提交。不同 run 可以并行推进。

### Event

Event 是 append-only 事实：

```text
runId
tickId
tickIndex
eventType
subjectObjectTypeId
subjectObjectId
payload
ruleId
causedByActionIntentId
```

Event 不应该被更新。需要修正时追加补偿事件或开启新 run。

### Metric

Metric 是面向观察和聚合的时序数据：

```text
runId
tickId
tickIndex
simTime
scopeType
scopeId
metricKey
metricValue
unit
dimensions
```

Metric 可以先存在普通 PostgreSQL 表中；只有达到真实压测瓶颈后再迁移到专用时序 store。

### Object State

Object state 是 run 内的当前状态投影：

```text
runId
objectTypeId
objectId
tickIndex
state
derivedMetrics
updatedAt
```

State 是查询优化和 UI 展示用的投影，不替代 event ledger。

### Action Intent

Action intent 是仿真内的“想要做什么”：

```text
intentId
runId
tickIndex
actorType
actorId
actionTypeId
targetObjectSetId
targetObjectIds
parameters
status
```

Intent 可以参与规则和 proposal 生成，但不能直接等同于真实 action execution。

## Store Contract

当前 store contract 必须覆盖：

```text
listScenarios
getScenario
createScenario
countRunsForScenario
listRuns
getRun
createRun
ledgerCounts
hasState
commitTick
listEvents
listMetrics
listState
```

后续扩展前，优先补 contract test，而不是只补某个实现的测试。

## CommitTick 事务语义

`commitTick` 是未来 PostgreSQL store 的最重要事务边界。

必须保证：

```text
1. load run for update
2. compare stored currentTick with expectedCurrentTick
3. reject stale or duplicate tick
4. insert tick
5. insert intents
6. insert events
7. insert metrics
8. upsert object states
9. update run currentTick/status/updatedAt
10. commit
```

任何一步失败都不能留下半个 tick。

## 查询语义

### Event 查询

最小查询维度：

```text
runId
fromTick
toTick
eventType
limit
```

默认按 tick/index 的自然顺序返回最近窗口。未来可以加入 cursor，但不能改变基本过滤语义。

### Metric 查询

最小查询维度：

```text
runId
fromTick
toTick
metricKey
scopeType
scopeId
limit
```

未来聚合接口应另开 endpoint 或 query mode，不要让基础 listMetrics 同时承担 raw 和 aggregate 两种语义。

### State 查询

最小查询维度：

```text
runId
objectTypeId
objectId
limit
```

State 返回当前投影，不返回历史状态流。历史状态需要从 event 或专门 state history 读取。

## 存储阶段

### Stage 0: Memory

用途：

- 验证 contract。
- 支撑 route/service 测试。
- 做 demo 和小规模草稿。

限制：

- 不跨进程持久化。
- 不适合真实并发。
- 不适合大规模指标查询。

### Stage 1: PostgreSQL Control And Ledger

用途：

- 持久化 scenario/run/tick/event/state。
- 保证项目 scope、租户 scope、RLS 和 migration。
- 支撑中等规模推演和审计。

建议表：

```text
platform_simulation_scenarios
platform_simulation_runs
platform_simulation_ticks
platform_simulation_action_intents
platform_simulation_events
platform_simulation_metrics
platform_simulation_object_states
```

### Stage 2: PostgreSQL Rollup

用途：

- 常用 metric 聚合。
- run summary。
- dashboard 查询。

示例 rollup：

```text
metric_key by tick bucket
scope_type/scope_id by tick bucket
run-level min/max/avg/latest
event_type counts by tick bucket
```

### Stage 3: Dedicated Timeseries Store

触发条件：

- 单 run metric 超过千万级。
- dashboard 需要高频窗口聚合。
- PostgreSQL rollup 无法满足延迟。

约束：

- 只能替换 metric storage/query。
- 不能改变 scenario/run/tick/event/state 的核心语义。
- 不能让 service 直接依赖 TimescaleDB 或其他具体产品 API。

### Stage 4: External Compute Store

用途：

- 大规模 worker 输出中间结果。
- 分布式仿真分片。
- 空间网格或 agent-based simulation 的专用状态。

约束：

- 最终审计事实仍要回写 simulation ledger。
- 外部 store 只能作为 adapter implementation。
- run metadata 必须保存外部 store lineage。

## 索引设计初稿

PostgreSQL 阶段的第一批索引：

```text
scenarios:
  (organization_id, space_id, project_id, updated_at desc)

runs:
  (scenario_id, updated_at desc)
  (organization_id, space_id, project_id, updated_at desc)

ticks:
  unique (run_id, tick_index)

events:
  (run_id, tick_index)
  (run_id, event_type, tick_index)
  (run_id, subject_object_type_id, subject_object_id, tick_index)

metrics:
  (run_id, metric_key, tick_index)
  (run_id, scope_type, scope_id, metric_key, tick_index)

states:
  unique (run_id, object_type_id, object_id)
```

## Contract Test 要求

任何 store 实现都必须通过同一套行为测试：

- scope isolation。
- create/list/get scenario。
- create/list/get run。
- commitTick 成功写入 tick、event、metric、state。
- stale expectedCurrentTick 返回 conflict。
- listEvents/listMetrics/listState 查询过滤一致。
- 返回对象必须 clone 或不可被外部 mutation 影响。

第一轮代码不一定马上接 PostgreSQL，但 contract test 应先准备好。

## 文件拆分建议

当前代码拆分：

```text
simulation_store.ts
  interface and shared errors

memory_simulation_store.ts
  memory implementation

postgres_simulation_store.ts
  PostgreSQL implementation, added but not wired into runtime by default

simulation_store_contract.test.ts
  reusable behavior suite

memory_simulation_store.test.ts
  memory-specific edge cases

postgres_simulation_store.test.ts
  PostgreSQL integration checks, still pending
```

这样 store 规模扩大后不会把单个文件推过 1000 行。

## 结论

simulation 数据层的核心不是“先换数据库”，而是先让契约稳定。只要 `commitTick`、scope isolation、query semantics 稳定，后面换 PostgreSQL、TimescaleDB 或外部 worker store 都是工程扩展，而不是重写产品语义。

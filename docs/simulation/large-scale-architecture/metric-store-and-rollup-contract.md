# Metric Store 与 Rollup Contract 设计

日期：2026-06-25

## 目标

`SimulationMetricStore` 是 simulation 从小规模账本走向大规模时序吞吐的扩展点。它不改变 scenario、run、tick、event、state 的核心语义，只负责 metric 的写入、查询、聚合和加速。

本文件定义 raw metrics、rollup metrics、dashboard series 和未来时序库的边界。

## 核心原则

- raw metric 是审计事实的一部分，必须能追溯到 run/tick。
- rollup 是查询加速投影，不替代 raw metric。
- metric store 可以替换为 PostgreSQL、TimescaleDB 或外部时序服务，但 service 不直接依赖具体产品 API。
- event/state 不应被塞进 metric store。
- metric aggregation 不应改变基础 `listMetrics` 语义。
- metric 写入必须和 tick commit 的成功语义一致。

## 分层位置

```mermaid
flowchart TB
  service["PlatformSimulationService"]
  store["SimulationStore\ncontrol + ledger"]
  metric["SimulationMetricStore\nraw / rollup / series"]
  dashboard["Simulation UI\ncharts / comparison"]
  postgres["PostgreSQL\nraw + rollup"]
  timeseries["Dedicated Timeseries\noptional"]

  service --> store
  service --> metric
  metric --> postgres
  metric --> timeseries
  dashboard --> service
```

早期可以由 `SimulationStore` 同时保存 raw metrics。进入大规模阶段后，metric store 可以单独替换，但不能绕开 run/tick 语义。

## Raw Metric Contract

每条 raw metric 至少包含：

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
createdAt
```

稳定语义：

- `runId` 和 `tickIndex` 是必需索引维度。
- `metricKey` 是业务含义，不是展示文案。
- `scopeType/scopeId` 定义 metric 归属。
- `dimensions` 只放低基数字段，避免变成任意 JSON 搜索负担。

## Rollup Contract

Rollup 是派生投影：

```text
runId
metricKey
scopeType
scopeId
bucketStartTick
bucketEndTick
bucketStartTime
bucketEndTime
count
min
max
sum
avg
latest
unit
dimensionsHash
```

Rollup 不允许：

- 覆盖 raw metric。
- 成为唯一审计事实。
- 隐式改变 raw query 返回结果。

## Query 模式

### Raw Query

基础查询保持：

```text
runId
fromTick
toTick
metricKey
scopeType
scopeId
limit
```

返回 raw metrics。

### Series Query

面向图表：

```text
runId
metricKey
scopeType
scopeId
fromTick
toTick
bucketSize
aggregation
```

返回 time series points。

### Compare Query

面向多 run 对比：

```text
runIds
metricKey
scopeType
scopeId
normalization
bucketSize
aggregation
```

Compare 不应混进单 run ledger；它是查询层能力。

## 存储阶段

### Stage 0: In-Store Raw Metrics

当前阶段。metric 写在 `SimulationStore` 的 ledger 中，适合小规模闭环。

### Stage 1: PostgreSQL Raw Metrics

使用普通表和索引：

```text
platform_simulation_metrics
```

重点：

- run/tick 过滤。
- metricKey/scope 过滤。
- limit 稳定。
- JSON dimensions roundtrip。

### Stage 2: PostgreSQL Rollup

新增 rollup 表：

```text
platform_simulation_metric_rollups
```

Rollup 可以由 tick commit 同步维护，也可以由后台 job 异步补齐。异步 rollup 必须报告 freshness。

### Stage 3: Dedicated Timeseries Store

触发条件：

- 单 run raw metric 达到千万级。
- dashboard 查询窗口聚合成为主要瓶颈。
- PostgreSQL rollup 仍无法满足交互延迟。

约束：

- dedicated store 只替换 metric path。
- run/tick/event/state 仍有平台账本。
- 查询结果必须能回溯到 run/tick 范围。

## 写入一致性

tick commit 中 metric 写入必须满足：

```text
tick success -> metrics visible
tick failure -> metrics invisible
partial metric failure -> tick failure or retry as whole unit
```

如果 raw metrics 进入外部时序库，必须保留恢复策略：

```text
outbox
idempotency key
metric batch hash
replay from tick ledger
```

不要让外部 metric store 成为唯一事实来源，除非它也参与同等审计和恢复机制。

## Cardinality 规则

禁止把高基数字段塞入 metricKey：

```text
bad: queue.backlog.node-123.region-456
good: metricKey=queue.backlog, scopeType=node, scopeId=node-123
```

建议：

- `metricKey` 描述指标含义。
- `scopeType/scopeId` 描述归属。
- `dimensions` 描述低基数切片。
- 高基数对象查询走 state 或 event，不走 dimensions 泛查。

## Contract Test 要求

后续代码测试至少覆盖：

- raw metrics 在 tick 成功后可查。
- failed tick 不产生 raw metrics。
- metricKey/scope/tick range/limit 过滤一致。
- rollup 不改变 raw query。
- compare query 不改变单 run ledger。
- metric store replacement 不影响 event/state 查询。
- dimensions roundtrip 不丢失 boolean/number/string。

## 文件拆分建议

未来代码位置：

```text
apps/api/src/platform/simulation/simulation_metric_store.ts
apps/api/src/platform/simulation/simulation_metric_rollup.ts
apps/api/src/platform/simulation/simulation_metric_queries.ts
```

测试位置：

```text
apps/api/src/platform/simulation/simulation_metric_store_contract.test.ts
apps/api/src/platform/simulation/simulation_metric_rollup.test.ts
```

## 不做清单

当前不要做：

- 一开始接 TimescaleDB。
- 把 event/state 混进 metric store。
- 让 chart API 直接查数据库表。
- 用 rollup 替代 raw metric。
- 在 metricKey 中编码对象 ID。
- 让外部时序库绕开 run/tick 审计。

## 结论

Metric store 是大规模吞吐的加速层，不是新的事实账本。只要 raw、rollup、series、compare 四个语义分开，simulation 就能扩展到超大规模数据推演，而不会牺牲审计和回放。

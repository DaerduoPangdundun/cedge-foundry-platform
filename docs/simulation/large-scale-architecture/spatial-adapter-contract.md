# Spatial Adapter Contract 设计

日期：2026-06-25

## 目标

`SimulationSpatialAdapter` 是 simulation 支持城市、园区、工厂、物流网络和地理沙盘的扩展点。它负责空间查询和空间派生结果，但不拥有本体定义，也不直接修改真实对象位置。

本文件定义空间数据、查询、索引和 PostGIS 介入边界。

## 核心原则

- 空间能力是 adapter，不是 ontology service 的内置副作用。
- 真实对象的位置可以进入 snapshot，但 run 内空间状态属于 simulation state。
- spatial adapter 可以使用 semantic location、grid、graph 或 PostGIS，但 service 不直接依赖具体实现。
- 空间查询返回派生结果，不直接提交 tick。
- 空间更新由 runner 输出 statePatches，再由 service 提交。

## 分层位置

```mermaid
flowchart TB
  snapshot["Run Snapshot\nobject locations / links"]
  state["Simulation State\ncurrent positions"]
  adapter["SimulationSpatialAdapter"]
  runner["TickRunner"]
  ui["Map / City / Factory UI"]
  postgis["PostGIS\noptional"]
  graph["Network Graph\nroads / conveyor / supply"]

  snapshot --> adapter
  state --> adapter
  adapter --> postgis
  adapter --> graph
  adapter --> runner
  adapter --> ui
```

Spatial adapter 可以服务 runner，也可以服务 UI 查询，但它不直接写 ledger。

## 空间表示阶段

### Stage 0: Semantic Location

使用业务位置引用：

```text
siteId
buildingId
floorId
zoneId
lineId
stationId
regionId
```

适合：

- 工厂线体。
- 仓库库区。
- 城市区域。
- 供应链节点。

### Stage 1: Grid Or Region

使用简单网格或区域：

```text
gridX
gridY
regionId
cellId
adjacentCellIds
```

适合：

- 城市热力图。
- 人流/车流近似。
- 产线拥堵。

### Stage 2: Network Graph

使用节点和边：

```text
nodeId
edgeId
fromNodeId
toNodeId
cost
capacity
status
```

适合：

- 物流路径。
- 道路网络。
- 输送带。
- 供应链依赖。

### Stage 3: Geometry / PostGIS

使用几何：

```text
point
line
polygon
multiPolygon
srid
```

触发条件：

- 需要真实距离。
- 需要区域相交。
- 需要大规模空间索引。
- semantic/grid/graph 无法满足查询延迟。

## 输入契约

Spatial query 输入：

```text
runId
tickIndex or current
scope
objectTypeId
objectIds
regionFilter
distanceFilter
pathQuery
timeWindow
```

输入不得包含：

```text
HTTP request
raw database handle
UI-only geometry mutation
source plugin credentials
```

## 输出契约

Spatial adapter 输出：

```text
objects
regions
paths
distances
adjacency
congestion
diagnostics
```

输出可以被 runner 转换为 event/metric/statePatch，但 adapter 本身不调用 `commitTick`。

## 查询类型

### Region Membership

回答对象是否位于某个区域：

```text
regionId
objectTypeId
objectIds
```

### Nearby Objects

回答距离或邻近：

```text
originObjectId
radius
maxResults
```

### Path Finding

回答路径：

```text
fromObjectId
toObjectId
costMetric
constraints
```

### Congestion Surface

回答区域负载：

```text
regionId
metricKey
bucketSize
```

## State 与 Geometry 边界

Simulation state 可以保存：

```text
locationRef
regionId
gridCell
networkNodeId
geometryRef
```

不建议在 state 中长期保存巨大 geometry JSON。大 geometry 应进入 snapshot/spatial storage，state 只保存引用和小摘要。

## PostGIS 介入规则

PostGIS 只作为 spatial adapter implementation：

```text
SimulationSpatialAdapter -> PostGIS
```

不允许：

```text
PlatformSimulationService -> PostGIS
OntologyService -> simulation spatial tables
Runner -> direct geometry table writes
```

PostGIS 表应带 run/snapshot scope，避免和真实对象位置表混用。

## Contract Test 要求

后续代码测试至少覆盖：

- semantic location 查询不需要 PostGIS。
- adapter 查询不提交 ledger。
- runner 使用 spatial 输出后仍由 service commitTick。
- same run 不同 tick 的位置查询语义清楚。
- wrong project/run scope 不返回空间结果。
- PostGIS implementation 和 memory/semantic implementation 查询结果语义一致。

## 文件拆分建议

未来代码位置：

```text
apps/api/src/platform/simulation/simulation_spatial_adapter.ts
apps/api/src/platform/simulation/simulation_spatial_semantic.ts
apps/api/src/platform/simulation/simulation_spatial_postgis.ts
apps/api/src/platform/simulation/simulation_spatial_queries.ts
```

测试位置：

```text
apps/api/src/platform/simulation/simulation_spatial_adapter_contract.test.ts
apps/api/src/platform/simulation/simulation_spatial_semantic.test.ts
```

## 不做清单

当前不要做：

- 一开始接完整 PostGIS schema。
- 把真实对象位置表和 run state 混表。
- 在 ontology service 中写 simulation spatial logic。
- 在 adapter 中提交 tick。
- 在 state 中塞大型 geometry。
- 让 UI 直接写空间索引。

## 结论

Spatial adapter 让 simulation 可以扩展到城市层面，但它必须保持为可替换计算边界。先用 semantic location 和 network graph 稳住语义，再用 PostGIS 解决真实空间规模问题。

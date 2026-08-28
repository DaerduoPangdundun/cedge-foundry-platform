# 时序与仿真层介入规划

日期：2026-06-25

## 目标

在现有本体、对象、动作、治理写入和 PostgreSQL 控制面之上，新增一个独立的时序与仿真层。这个层的目标不是替代真实业务系统，也不是把城市、经营、工厂、供应链等玩法逻辑硬塞进本体数据库，而是在平台内形成一个可回放、可审计、可升降级的“沙盘运行时”。

核心结论：

- 真实对象、本体定义、动作治理和外部源系统仍然是事实来源。
- 仿真层读取本体、对象、ObjectSet、动作类型和资产图，生成独立的场景、运行、tick、事件、状态和指标。
- 仿真结果如果要进入真实世界，必须通过 proposal、dry-run、execution 这条治理写入路径，不能直接改真实对象索引或源系统记录。
- 初期先使用 PostgreSQL 和现有持久化内核承载控制面、事件账本、活跃状态投影和轻量时序指标；只有在真实压测证明瓶颈后，再引入 TimescaleDB、PostGIS 或外部仿真计算服务。

## 放置位置

建议新增一个平台能力边界：

```text
core.simulation
```

建议代码位置：

```text
packages/shared/src/simulation.ts
apps/api/src/simulation/
apps/api/src/routes/simulations.ts
apps/api/schema/baseline/45_simulation_runtime.sql
apps/foundry-web/src/features/simulation/
docs/simulation/time-series-simulation-layer-integration-plan/README.md
```

如果后续仿真 UI 先作为分析工作区的一部分出现，也可以短期挂在 `core.analysis` 的页面入口下，但后端契约仍然应独立为 `core.simulation`。这样不会把分析、真实对象查询和仿真运行时混成一个模块。

## 边界原则

### 1. 真实账本和仿真账本分离

真实账本包括：

- 本体定义与本体覆盖发布记录。
- 对象提供者、对象索引、对象链接和已保存 ObjectSet。
- 动作类型、动作验证、写入 proposal、dry-run 和 execution。
- 数据连接、同步快照、资产图、Agent/Workshop 发布记录。

仿真账本包括：

- simulation scenario。
- simulation run。
- run 初始快照。
- tick。
- simulation event。
- simulation object state projection。
- simulation metric。
- simulation action intent。
- simulation proposal bridge。

仿真层不得直接写入：

```text
platform_ontology_*
platform_object_*
platform_asset_graph_*
platform_write_execution_*
source/plugin-owned authoritative rows
```

它可以读取这些真实控制面记录，并把读取到的版本、快照和 lineage 写入自己的 run 记录。

### 2. 本体提供语义，不承载计算循环

本体负责回答：

- 有哪些对象类型。
- 对象之间有哪些链接。
- 哪些字段具有业务含义。
- 哪些动作可以作用于哪些对象。
- 哪些 ObjectSet 可以作为仿真入口。

仿真层负责回答：

- 当前 run 的初始对象快照是什么。
- 每个 tick 发生了什么事件。
- 某个对象在 run 内的仿真状态是什么。
- 指标如何随时间变化。
- 结果是否应生成一个治理写入 proposal。

这能避免把本体数据库变成“什么都装”的巨型表，也避免同事在时序、空间或仿真计算上和本体/对象内核互相踩边界。

### 3. 场景是配置，运行是账本

`SimulationScenario` 是设计期资产，保存规则、参数、目标 ObjectSet 和可用动作。

`SimulationRun` 是运行期资产，保存一次具体执行的快照、事件流、状态投影、指标和输出建议。

同一个 scenario 可以产生多个 run；同一个 run 必须能独立审计和复现。

### 4. 前端只编排和观察，后端拥有事实

前端可以做：

- 场景配置。
- 参数编辑。
- 运行控制。
- 地图、图表、时间轴和对象状态展示。
- proposal 审阅入口。

后端必须拥有：

- ObjectSet 快照。
- tick 推进。
- 规则执行。
- 事件追加。
- 状态投影。
- 指标落库。
- 权限检查。
- proposal 生成。

## 总体数据流

```mermaid
flowchart LR
  ontology["core.ontology\n本体语义"] --> snapshot["snapshot materializer\n对象快照"]
  objects["core.objects\nObjectSet / objects / links"] --> snapshot
  actions["core.actions\n动作类型与目标验证"] --> rules["rule engine\n规则执行"]
  assetGraph["core.asset-graph\n依赖和影响"] --> rules
  snapshot --> run["simulation run\n独立运行账本"]
  rules --> events["simulation events\nappend-only"]
  events --> state["state projection\n当前仿真状态"]
  events --> metrics["time-series metrics\n时序指标"]
  state --> ui["Simulation UI\n沙盘/城市/经营视图"]
  metrics --> ui
  run --> proposal["proposal bridge\n治理写入建议"]
  proposal --> write["write.proposals / dry-runs / executions\n真实写入链路"]
```

## 核心模型

### SimulationScenario

设计期场景定义。

建议字段：

```text
scenario_id
tenant_id
project_id
name
description
profile
ontology_version
saved_object_set_id
rule_pack_id
parameters_json
allowed_action_type_ids
status
created_by
created_at
updated_at
```

`profile` 不应写死为某一个产品方向，可以先支持：

```text
operations
city
factory
supply_chain
quality
custom
```

这里的 profile 只决定默认规则、UI 视图和指标模板，不改变底层账本结构。

### SimulationRun

一次仿真实例。

建议字段：

```text
run_id
scenario_id
tenant_id
project_id
runtime_namespace
ontology_version
saved_object_set_id
snapshot_id
status
clock_mode
tick_interval_ms
current_tick
started_at
completed_at
created_by
created_at
error_json
```

`clock_mode` 可以先支持：

```text
manual
batch
scheduled
```

初期不要做复杂实时分布式调度，先把手动 tick 和批量 tick 做稳。

### SimulationSnapshot

run 启动时冻结的对象视图。

建议字段：

```text
snapshot_id
run_id
source_saved_object_set_id
object_count
link_count
object_provider_versions_json
sync_lineage_json
ontology_version
created_at
```

对象快照可以拆成明细表：

```text
snapshot_id
object_id
object_type_id
source_ref_json
fields_json
links_json
hash
```

快照是复现能力的关键。仿真运行不能依赖“当前最新对象状态”，否则历史 run 会漂移。

### SimulationTick

时间推进记录。

建议字段：

```text
tick_id
run_id
tick_index
sim_time
input_count
event_count
metric_count
status
started_at
completed_at
duration_ms
error_json
```

每个 tick 应该是可审计的。失败 tick 不应吞掉错误，也不应产生半截状态投影。

### SimulationEvent

追加式事件账本。

建议字段：

```text
event_id
run_id
tick_id
event_index
event_type
subject_object_id
subject_object_type_id
payload_json
caused_by_action_intent_id
rule_id
created_at
```

事件是仿真层的真实账本。状态表只是从事件投影出来的活跃视图。

### SimulationObjectState

run 内对象的当前仿真状态投影。

建议字段：

```text
run_id
object_id
object_type_id
tick_index
state_json
derived_metrics_json
updated_at
```

该表只表达“在某个 run 内的当前状态”，不是平台真实对象状态。

### SimulationMetric

时序指标。

建议字段：

```text
metric_id
run_id
tick_index
sim_time
scope_type
scope_id
metric_key
metric_value
unit
dimensions_json
created_at
```

初期以 PostgreSQL 普通表和组合索引支撑：

```text
(run_id, tick_index)
(run_id, metric_key, tick_index)
(run_id, scope_type, scope_id, metric_key, tick_index)
```

量级上来后再考虑按 `run_id` 或时间分区。

### SimulationActionIntent

玩家、系统或 Agent 对 run 发出的输入。

建议字段：

```text
intent_id
run_id
tick_index
actor_type
actor_id
action_type_id
target_object_set_id
target_object_ids_json
parameters_json
validation_json
status
created_at
```

所有 intent 都必须复用动作类型和 ObjectSet 目标验证。这样城市模拟、经营模拟、工厂模拟都走同一套动作语义。

### SimulationProposal

从仿真结果到真实写入治理链路的桥。

建议字段：

```text
simulation_proposal_id
run_id
source_event_ids_json
action_type_id
saved_object_set_id
proposal_payload_json
dry_run_payload_json
write_proposal_id
status
created_at
```

它只负责“建议真实世界这么做”，真实写入仍由 `write.proposals`、`write.dry-runs` 和 `write.executions` 管。

## API 介入点

建议第一批后端 API：

```text
GET    /api/simulations/capabilities
GET    /api/simulations/scenarios
POST   /api/simulations/scenarios
GET    /api/simulations/scenarios/:scenarioId
PATCH  /api/simulations/scenarios/:scenarioId
POST   /api/simulations/scenarios/:scenarioId/runs
GET    /api/simulation-runs/:runId
POST   /api/simulation-runs/:runId/ticks
POST   /api/simulation-runs/:runId/actions
GET    /api/simulation-runs/:runId/events
GET    /api/simulation-runs/:runId/state
GET    /api/simulation-runs/:runId/metrics
POST   /api/simulation-runs/:runId/proposals
```

后续再加：

```text
POST   /api/simulation-runs/:runId/replay
POST   /api/simulation-runs/:runId/fork
GET    /api/simulation-runs/:runId/timeline
GET    /api/simulation-runs/:runId/spatial
```

## 后端组件

### SnapshotMaterializer

职责：

- 读取 saved ObjectSet。
- 通过 `core.objects` 取对象和链接。
- 记录 provider、source instance、sync snapshot 和 ontology version。
- 生成 run 初始快照。

禁止：

- 自己拼对象 id。
- 绕开 ObjectSet 权限。
- 直接访问插件私有存储。

### SimulationRuleEngine

职责：

- 加载 scenario 的规则包和参数。
- 消费当前 tick 的 action intent。
- 读取 run 内状态投影。
- 生成 simulation events 和 metrics。

初期规则形态可以是 TypeScript 注册表或 JSON rule pack。不要在第一阶段引入过重 DSL。

### TickRunner

职责：

- 控制 tick 事务边界。
- 执行规则。
- 追加事件。
- 刷新状态投影。
- 写入指标。
- 记录 tick 成功、失败和耗时。

同一个 run 的 tick 必须串行。不同 run 可以并行。

### StateProjector

职责：

- 从事件账本投影当前状态。
- 支持按 run、object type、object id 查询。
- 支持从某个 tick 重建。

投影失败时可以重建，事件账本不能丢。

### MetricWriter

职责：

- 写入 tick 级指标。
- 维护常用聚合。
- 暴露图表查询。
- 后续支持 rollup 和 retention。

初期不需要单独引入时序数据库。先证明查询模式、数据量和保留周期。

### ProposalBridge

职责：

- 把仿真结论转换成治理写入 proposal。
- 保留 run、event、metric 和 action intent 的证据链。
- 调用现有 proposal/dry-run/execution 能力。

禁止：

- 跳过 proposal 直接写真实对象。
- 把 dry-run 当成仿真层内部 tick。
- 让插件源系统承担仿真账本职责。

## 数据库策略

### 第一阶段：PostgreSQL 原生表

新增 dedicated tables，而不是把所有内容塞进通用 `records` JSON。

推荐表：

```text
platform_simulation_scenarios
platform_simulation_runs
platform_simulation_snapshots
platform_simulation_snapshot_objects
platform_simulation_ticks
platform_simulation_events
platform_simulation_object_states
platform_simulation_metrics
platform_simulation_action_intents
platform_simulation_proposals
```

所有表都应有：

```text
tenant_id
project_id
runtime_namespace
created_at
updated_at where applicable
```

并接入现有 schema baseline、RLS、force RLS、readiness 和 index 检查。

### 第二阶段：分区和归档

触发条件：

- 单 run tick 超过十万级。
- 单 run metric 超过千万级。
- 查询出现明确热点。
- 历史 run 保存周期开始影响主库体积。

可选措施：

- metrics 按 `run_id` hash 分区。
- events 按 `run_id` 或时间分区。
- 历史 run 的 events 压缩归档。
- 高频图表使用 rollup 表。

### 第三阶段：专用能力可插拔

只有在真实指标证明需要时才引入：

- TimescaleDB：高频指标、窗口聚合、retention policy。
- PostGIS：城市/区域/路径/覆盖范围计算。
- Redis：运行中热点状态、低延迟 pub/sub。
- 外部仿真 worker：高成本批量 tick、并行场景搜索。

这些都应该挂在 `core.simulation` 的 adapter 后面，不能改变上层 API 和账本语义。

## 时序策略

时序数据分两类：

### 事件时序

事件时序是事实：

```text
tick 1: machine A capacity changed
tick 2: route B congestion increased
tick 3: order C delayed
```

它必须 append-only，支持 replay 和审计。

### 指标时序

指标时序是派生读模型：

```text
tick 1: total_throughput = 120
tick 2: total_throughput = 112
tick 3: total_delay_minutes = 38
```

它可以 rollup、重算、归档，但必须能追溯到 run 和事件来源。

不要把事件和指标混成一个表。事件用于复现，指标用于分析。

## 空间策略

城市层面可以做，但要分三步。

### 第一阶段：语义空间

先用本体字段和对象链接表达空间关系：

```text
region_id
zone_id
facility_id
route_id
adjacent_to
located_in
supplies
depends_on
```

这个阶段足以支持经营模拟、资源配置、瓶颈传播、供需关系和简单城市片区状态。

### 第二阶段：几何引用

当 UI 需要地图或路径时，增加：

```text
geometry_ref
centroid_json
bounds_json
spatial_layer_id
```

几何资产可以由对象存储、GeoJSON 文件或专门表承载。不要把地图文件塞进本体定义。

### 第三阶段：PostGIS 模块

只有需要真实空间计算时才引入：

- 点线面相交。
- 距离和可达性。
- 覆盖范围。
- 网格聚合。
- 交通或容量路径。

推荐独立表前缀：

```text
platform_simulation_spatial_*
```

空间层是仿真层的能力扩展，不是本体层的强依赖。


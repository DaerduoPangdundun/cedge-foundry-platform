# 仿真地基技术设计

日期：2026-06-25

## 当前目标

`core.simulation` 的第一阶段目标是打地基，而不是马上做完整推演游戏、城市模拟、PostgreSQL 时序库或真实对象快照。

这一阶段只建立四件事：

- 独立的仿真契约。
- 独立的运行时服务。
- 可替换的 store 边界。
- 最小 API 闭环。

它必须保持和真实世界弱耦合：可以描述 `savedObjectSetId`、`actionTypeId`、`ontologyVersion` 等引用，但不直接读取或写入 `core.objects`、`core.actions`、`write.proposals` 或源系统表。

## 当前已落代码

共享契约：

```text
packages/shared/src/simulation.ts
```

运行时服务：

```text
apps/api/src/platform/simulation/platform_simulation.ts
apps/api/src/platform/simulation/simulation_errors.ts
apps/api/src/platform/simulation/simulation_limits.ts
apps/api/src/platform/simulation/simulation_runtime_helpers.ts
apps/api/src/platform/simulation/simulation_validation.ts
apps/api/src/platform/simulation/simulation_tick_builder.ts
```

store 边界：

```text
apps/api/src/platform/simulation/simulation_store.ts
apps/api/src/platform/simulation/simulation_store_errors.ts
apps/api/src/platform/simulation/memory_simulation_store.ts
```

adapter 边界：

```text
apps/api/src/platform/simulation/simulation_adapters.ts
```

HTTP 路由：

```text
apps/api/src/routes/simulation.ts
```

runtime capability：

```text
core.simulation
```

第一版 API：

```text
GET  /api/simulations/capabilities
GET  /api/simulations/scenarios
POST /api/simulations/scenarios
GET  /api/simulations/scenarios/:scenarioId
GET  /api/simulations/scenarios/:scenarioId/runs
POST /api/simulations/scenarios/:scenarioId/runs
GET  /api/simulation-runs/:runId
POST /api/simulation-runs/:runId/ticks
GET  /api/simulation-runs/:runId/events
GET  /api/simulation-runs/:runId/metrics
GET  /api/simulation-runs/:runId/state
```

## 分层设计

当前分层如下：

```text
HTTP route
  -> PlatformSimulationService
    -> SimulationStore
      -> MemorySimulationStore
```

职责划分：

```text
HTTP route
  负责认证、项目访问、请求体读取、查询参数解析。

PlatformSimulationService
  负责仿真语义、输入校验、tick 组装、limit 保护、响应形态。

SimulationStore
  负责 scenario、run、tick、event、metric、state 的读写查询。

MemorySimulationStore
  负责第一阶段的内存实现，证明边界和 API 可用。
```

这样后续可以替换：

```text
MemorySimulationStore
  -> PostgresSimulationStore
  -> TimeseriesSimulationMetricStore
  -> ExternalSimulationWorkerStore
```

上层 API 不需要改变。

## 为什么先抽 Store

性能风险主要不是第一版内存实现，而是未来容易把所有逻辑写死在 service 里：

- service 直接操作 Map，未来难换 PostgreSQL。
- service 直接读真实对象，未来难做 detached replay。
- service 直接生成 proposal，未来难隔离仿真和真实写入。
- event、metric、state 混在一起，未来查询和分区会痛苦。

所以第一刀先抽 `SimulationStore`。它是后续性能工作的承载点。

当前 store interface 覆盖：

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

`commitTick` 是未来 PostgreSQL 事务边界：

```text
check expectedCurrentTick
insert tick
insert intents
insert events
insert metrics
upsert states
update run current_tick/status
```

这些动作必须在同一个 store transaction 内完成。

当前 `SimulationTickCommit` 已经带有：

```text
expectedCurrentTick
```

store 必须在提交时比较持久化 run 的 `currentTick` 和 `expectedCurrentTick`。如果不一致，说明同一个 run 已被另一个 tick 推进，必须返回冲突而不是继续追加事件。内存 store 用这个字段保护顺序；未来 PostgreSQL store 应在锁定 run 行后做同样检查。

## 真实世界边界

第一阶段只允许保存引用，不做真实读取：

```text
savedObjectSetId
ontologyVersion
actionTypeId
projectId
resourceId
resourceType
organizationId
spaceId
```

禁止第一阶段做：

```text
simulation service -> core.objects.query
simulation service -> core.actions.validate
simulation service -> write.proposals.create
simulation service -> platform_object_* writes
simulation service -> source plugin writes
```

未来如果要接真实世界，必须通过 adapter：

```text
SimulationSnapshotMaterializer
SimulationActionValidator
SimulationProposalBridge
```

这些 adapter 可以在 runtime composition 中选择性挂载，不能成为 `core.simulation` 的硬依赖。

当前代码已经落下 adapter contract，但默认实现仍然是 detached：

```text
snapshotMaterializer: none
ruleEngine: none
metricStore: memory
spatial: none
proposalBridge: none
```

这意味着 API 和 service 可以声明将来在哪里接真实世界，但当前运行不会主动读取真实 ObjectSet、不会执行真实动作、不会生成真实 proposal。

## Snapshot Materializer 设计

当前 contract：

```text
SimulationSnapshotMaterializer.materialize(input)
```

输入：

```text
scenarioId
runId
savedObjectSetId
ontologyVersion
scope
actor
```

输出：

```text
snapshotId
sourceSavedObjectSetId
objectCount
linkCount
ontologyVersion
frozenAt
lineage
```

重要约束：

- materializer 可以读 `core.objects`，但 `PlatformSimulationService` 不直接读。
- 快照一旦进入 run，就成为 run 的独立输入。
- 历史 run 不能因为真实对象变更而漂移。
- 快照失败不能产生半创建 run。
- `PlatformSimulationService` 只调用 materializer contract，不知道 materializer 内部是否使用 `core.objects`。

## Tick Runner 设计

当前 tick 是手动输入：

```text
request.events
request.metrics
request.statePatches
request.intents
```

未来 tick runner 可以扩展为：

```text
manual input
  -> rule engine
  -> worker adapter
  -> event/metric/state outputs
  -> store.commitTick
```

当前 contract：

```text
SimulationTickRunner.advance(input)
```

输入：

```text
run
currentState
intents
rulePackId
parameters
scope
```

输出：

```text
events
metrics
statePatches
diagnostics
```

第一阶段不要引入 DSL。先支持 TypeScript rule pack 或显式事件输入，等吞吐量推演场景稳定后再考虑 DSL。

当前默认 `SimulationTickRunner` 是 `none`，不会自动生成事件。现有 tick 仍然使用显式输入，这样可以先稳定账本和提交语义。

## 性能策略

### 当前保护

当前能力接口暴露以下 limits：

```text
defaultListLimit
maxListLimit
maxEventsPerTick
maxMetricsPerTick
maxStatePatchesPerTick
maxEventsPerRun
maxMetricsPerRun
maxObjectStatesPerRun
maxRunsPerScenario
```

这些限制不是最终性能方案，但它们防止早期 API 变成无限写入入口。

### PostgreSQL 阶段

未来 `PostgresSimulationStore` 应该用专表：

```text
platform_simulation_scenarios
platform_simulation_runs
platform_simulation_ticks
platform_simulation_events
platform_simulation_metrics
platform_simulation_object_states
platform_simulation_action_intents
```

第一批索引：

```text
scenarios: (tenant, project, updated_at)
runs:      (scenario_id, updated_at), (tenant, project, updated_at)
ticks:     (run_id, tick_index)
events:    (run_id, tick_index), (run_id, event_type, tick_index)
metrics:   (run_id, metric_key, tick_index), (run_id, scope_type, scope_id, metric_key, tick_index)
states:    (run_id, object_type_id, object_id)
```

`commitTick` 应使用事务和 run 行锁：

```text
select run for update
validate next tick
insert rows
upsert states
update run
commit
```

这样可以保证同一个 run 的 tick 串行，不同 run 并行。

### 时序库阶段

不要一开始就引入 TimescaleDB。

触发条件：

- 单 run metrics 达到千万级。
- 图表查询需要大量时间窗口聚合。
- PostgreSQL 普通索引和 rollup 表无法满足目标延迟。

如果引入，也只替换 metric store，不改变 scenario/run/event/state 契约。

## 建议推进顺序

### Step 1：当前地基

状态：已开始。

目标：

- shared contract。
- runtime service。
- memory store。
- route。
- capability descriptor。
- focused tests。

### Step 2：store contract 稳定

目标：

- 单独测试 `MemorySimulationStore`。
- 明确 `commitTick` 顺序冲突语义。
- 增加 tick 顺序冲突测试。
- 增加 scope 隔离测试。

### Step 3：PostgresSimulationStore 草案

目标：

- 写 schema 草案。
- 写 store adapter skeleton。
- 只接 scenario/run/tick/event/metric/state，不接 snapshot。
- 接 RLS/readiness/index checks。

### Step 4：SnapshotMaterializer adapter

目标：

- 从 saved ObjectSet 创建 snapshot。
- 记录 lineage。
- 不把真实对象状态直接混入 run state。

### Step 5：Rule/Tick Runner

目标：

- 增加最小 throughput rule pack。
- 支持管道吞吐量推演。
- 输出 backlog、latency、cost、failure_rate 等指标。

### Step 6：ProposalBridge

目标：

- 只从稳定 run 结果生成 proposal draft。
- 不允许 tick 内直接真实写入。
- proposal 保留 run/event/metric evidence。

## 第一批验收标准

当前阶段完成标准：

- `core.simulation` 出现在 runtime capabilities。
- 创建 scenario 不要求真实 ObjectSet。
- 创建 run 不读取真实对象。
- 推进 tick 只写 simulation ledger。
- event、metric、state 分开查询。
- service 不直接持有内存 Map，而是依赖 `SimulationStore`。
- focused tests 覆盖 detached ledger、limit、capability descriptor。

下一阶段完成标准：

- `MemorySimulationStore` 有独立测试。
- `commitTick` 被定义为未来事务边界。
- 文档明确 Postgres adapter 只替换 store，不改变 API。
- 仍然不接真实对象和 proposal。

## 结论

这套地基的核心不是“先做多少功能”，而是避免把推演沙盘和真实世界账本混在一起。

当前正确姿势是：

```text
先让 simulation 自己站稳
再接 snapshot
再接 rule runner
再接 Postgres scale
最后接 proposal bridge
```

顺序一乱，仿真层就会变成真实对象服务的复杂副作用。顺序稳住，它才会成为一个可替换、可扩展、可推演的沙盘运行时。

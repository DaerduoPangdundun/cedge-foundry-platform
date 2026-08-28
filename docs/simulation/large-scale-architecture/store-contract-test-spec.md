# Store Contract Test 设计

日期：2026-06-25

## 目标

`SimulationStore` 未来会从内存实现扩展到 PostgreSQL、时序指标存储，甚至外部 worker 状态存储。为了避免每换一个实现就重写语义，本文件先定义 store contract test 的设计。

这不是马上写实现代码的清单，而是下一轮代码化测试前的验收规格。

## 基本原则

- contract test 只依赖 `SimulationStore` interface。
- contract test 不读取 memory store 的内部 Map。
- contract test 不读取 PostgreSQL 私有表结构。
- 所有 store 实现都必须通过同一组语义测试。
- implementation-specific 测试只能补充性能、迁移、RLS、锁行为，不能替代 contract test。

## Test Harness 形状

建议提供一个可复用的 factory：

```text
runSimulationStoreContractSuite({
  name,
  createStore,
  resetStore,
  supportsPersistence,
  supportsConcurrentCommit
})
```

最小输入：

```text
name: string
createStore: () => Promise<SimulationStore> | SimulationStore
resetStore?: () => Promise<void>
```

可选能力标记：

```text
supportsPersistence
supportsConcurrentCommit
supportsLargeLedger
supportsTenantIsolation
```

能力标记只能决定是否运行增强测试，不能跳过基础 contract。

## Fixture 约定

测试数据应覆盖：

```text
organizationId: org-one / org-two
spaceId:        space-one / space-two
projectId:      project-one / project-two
resourceId:     resource-one / resource-two
resourceType:   simulation-sandbox / upload-files
scenarioId:     scenario-one / scenario-two
runId:          run-one / run-two
objectTypeId:   pipeline_node / city_zone
objectId:       node-one / zone-one
metricKey:      queue.backlog_rows / city.population
eventType:      pipeline.queue.backlog_changed / city.zone.updated
```

固定时间使用 ISO 字符串，避免测试依赖系统时钟。

## 必测语义

### 1. Scenario Scope Isolation

证明：

- `createScenario` 保存 scope。
- `listScenarios({ projectId })` 只返回同项目 scenario。
- `getScenario(id, wrongScope)` 返回 null。
- organization、space、project、resource 过滤语义一致。

不得证明：

- 具体排序性能。
- 数据库索引存在。

### 2. Run Scope Isolation

证明：

- `createRun` 保存 run scope。
- `listRuns(scenarioId, scope)` 只返回匹配 scope 的 run。
- `getRun(runId, wrongScope)` 返回 null。
- 同一 scenario 可以有多个 run。

必须覆盖：

```text
same scenario, different project
same project, different resource
same run id lookup with wrong organization
```

### 3. CommitTick Atomic Semantics

证明一次 `commitTick` 同时完成：

```text
tick append
intent append
event append
metric append
state upsert
run currentTick update
ledgerCounts update
```

成功后必须满足：

- `getRun(runId).currentTick` 等于新 tick。
- `ledgerCounts` 反映所有 ledger 行。
- `listEvents` 能查到本 tick event。
- `listMetrics` 能查到本 tick metric。
- `listState` 能查到最新 state。

### 4. Stale Tick Conflict

证明：

- 当 stored run 的 `currentTick` 不等于 `expectedCurrentTick` 时，store 返回 conflict。
- stale commit 不会追加 tick、event、metric、state。
- stale commit 不会回滚已经成功的前一个 tick。

错误对象应满足：

```text
status: 409
message: stable enough for route/service mapping
```

### 5. Duplicate Or Backward Tick Rejection

证明：

- tickIndex 等于 stored currentTick 时拒绝。
- tickIndex 小于 stored currentTick 时拒绝。
- 拒绝后 ledgerCounts 不变。

该测试是 stale conflict 的补充，避免实现只检查 expectedCurrentTick 但允许倒退 tick。

### 6. Event Query Filters

证明 `listEvents` 支持：

```text
fromTick
toTick
eventType
limit
```

必须覆盖：

- 同 run 多 tick。
- 同 tick 多 eventType。
- limit 截断。
- 不匹配 eventType 返回空数组。

### 7. Metric Query Filters

证明 `listMetrics` 支持：

```text
fromTick
toTick
metricKey
scopeType
scopeId
limit
```

必须覆盖：

- 同 metricKey 不同 scope。
- 同 scope 不同 metricKey。
- tick range。
- limit 截断。

### 8. State Projection Upsert

证明：

- 同一 `(runId, objectTypeId, objectId)` 的后续 state 覆盖当前投影。
- `hasState` 在 first patch 前后结果正确。
- `listState({ objectTypeId })` 和 `listState({ objectId })` 过滤一致。
- state projection 不需要保留历史状态。

### 9. Defensive Copy Or Immutability

证明：

- `getScenario` 返回值被外部修改，不影响 store 内部记录。
- `getRun` 返回值被外部修改，不影响 store 内部记录。
- `listEvents/listMetrics/listState` 返回值被外部修改，不影响后续查询。

这对 memory store 尤其重要，也能防止 PostgreSQL store 在缓存层暴露可变对象。

### 10. Not Found Semantics

证明：

- `getScenario` 不存在返回 null。
- `getRun` 不存在返回 null。
- `commitTick` 对不存在 run 返回 404 风格错误。

不要求所有 query 对不存在 run 抛错，因为 service 层会先 `runInScope`；但 store 行为必须在 contract 中明确。

## PostgreSQL 增强测试

PostgreSQL store 还需要额外测试：

- transaction rollback。
- row lock 串行提交。
- RLS / tenant scope。
- migration idempotency。
- index readiness check。
- JSON payload roundtrip。

这些属于 implementation-specific，不进入基础 contract suite。

## Large Ledger 增强测试

当 store 声明支持 large ledger 时，增加：

```text
1000 ticks
10000 events
10000 metrics
5000 current states
```

验收重点不是极限性能，而是：

- 查询不会改变语义。
- limit 行为一致。
- counts 正确。
- memory 不因为测试 fixture 共享而污染下一 case。

## 文件放置建议

后续代码位置建议：

```text
apps/api/src/platform/simulation/simulation_store_contract.test.ts
apps/api/src/platform/simulation/memory_simulation_store.test.ts
apps/api/src/platform/simulation/postgres_simulation_store.test.ts
```

Phase 5 note: `postgres_simulation_store.ts` now exists, but the reusable
contract suite is not yet running against a real PostgreSQL schema. Keep that
as an explicit integration gate rather than silently treating typecheck as
store readiness.

如果 `simulation_store_contract.test.ts` 接近 800 行，应拆为：

```text
simulation_store_contract_scenarios.test.ts
simulation_store_contract_ledger.test.ts
simulation_store_contract_queries.test.ts
```

## 下一步代码门槛

进入代码前，先确认：

- contract suite 不直接 import memory implementation。
- memory test 只是调用 contract suite。
- 新增测试文件不会超过 1000 行。
- 当前 `simulation_store.test.ts` 中已有行为可迁移，而不是重复堆叠。

## 结论

store contract test 是未来性能扩展的保险丝。它让 PostgreSQL、时序库和外部 worker store 的替换变成实现问题，而不是重新定义 simulation 语义。

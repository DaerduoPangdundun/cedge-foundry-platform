# First Code Pass Contract Tests 设计

日期：2026-06-25

## 目标

第一轮代码应该从 contract tests 开始，而不是从 PostgreSQL、worker、UI 或 proposal 开始。原因很简单：如果 contract 不稳，后续每个实现都会重新定义自己的语义。

本文件定义第一轮代码化测试的范围、文件拆分、测试用例和验证命令。

## 第一轮只做什么

只做：

```text
SimulationStore reusable contract suite
MemorySimulationStore uses that suite
route/service existing tests continue passing
line count checks
```

不做：

```text
PostgreSQL store
new endpoints
new UI
snapshot materializer
runner
metric rollup
spatial adapter
proposal bridge
```

## 建议文件

第一轮新增：

```text
apps/api/src/platform/simulation/simulation_store_contract.test.ts
```

如果文件接近 800 行，立即拆为：

```text
simulation_store_contract_scope.test.ts
simulation_store_contract_ledger.test.ts
simulation_store_contract_queries.test.ts
```

第一轮可保留现有：

```text
apps/api/src/platform/simulation/simulation_store.test.ts
```

但它应逐步变成 memory-specific 测试，而不是重复 contract suite。

## Contract Suite API

建议测试 helper：

```text
runSimulationStoreContractSuite({
  name: "memory simulation store",
  createStore: () => createMemorySimulationStore()
})
```

不要让 contract suite import memory store。memory test 负责传入 factory。

## Fixture 工厂

建议建立小型 fixture helpers：

```text
simulationScenarioFixture(patch)
simulationRunFixture(patch)
simulationTickFixture(patch)
simulationEventFixture(patch)
simulationMetricFixture(patch)
simulationStateFixture(patch)
```

helpers 应保持在测试文件内，除非复用后导致文件接近 800 行。

固定时间：

```text
2026-06-25T00:00:00.000Z
2026-06-25T00:00:01.000Z
2026-06-25T00:00:02.000Z
```

## 测试组 1: Scope Isolation

覆盖：

- scenario 按 project 隔离。
- scenario 按 organization/space 隔离。
- run 按 project/resource 隔离。
- wrong scope 下 get 返回 null。

断言：

```text
listScenarios(project-one).length === 1
listScenarios(project-two).length === 0
getScenario(id, wrongScope) === null
listRuns(scenarioId, wrongResource).length === 0
```

## 测试组 2: CommitTick Atomic Ledger

覆盖一次成功 commit：

```text
expectedCurrentTick: 0
tickIndex: 1
one intent
one event
one metric
one state
```

断言：

```text
run.currentTick === 1
ledgerCounts.ticks === 1
ledgerCounts.intents === 1
ledgerCounts.events === 1
ledgerCounts.metrics === 1
ledgerCounts.states === 1
```

还要查询：

```text
listEvents
listMetrics
listState
hasState
```

## 测试组 3: Stale And Backward Tick Conflict

覆盖：

- duplicate expectedCurrentTick。
- tickIndex 等于 currentTick。
- tickIndex 小于 currentTick。

断言：

```text
error.status === 409
ledgerCounts unchanged
run.currentTick unchanged
```

这组是未来 PostgreSQL row lock 行为的语义基线。

## 测试组 4: Query Filters

Events：

```text
fromTick
toTick
eventType
limit
```

Metrics：

```text
fromTick
toTick
metricKey
scopeType
scopeId
limit
```

State：

```text
objectTypeId
objectId
limit
```

断言应该验证匹配与不匹配两边，而不是只看 happy path。

## 测试组 5: Defensive Copy

覆盖：

- 修改 `getScenario` 返回对象，不污染 store。
- 修改 `getRun` 返回对象，不污染 store。
- 修改 `listEvents` 返回对象，不污染下一次 query。
- 修改 `listMetrics/listState` 返回对象，不污染下一次 query。

这会防止 memory store 暴露内部引用，也会约束后续缓存实现。

## 测试组 6: Not Found

覆盖：

- `getScenario` missing 返回 null。
- `getRun` missing 返回 null。
- `commitTick` missing run 返回 404 风格错误。

不要在第一轮扩展 service 错误映射；先把 store 错误定住。

## 验证命令

第一轮完成后运行：

```text
npx tsx --test apps/api/src/platform/simulation/simulation_store_contract.test.ts apps/api/src/platform/simulation/simulation_store.test.ts apps/api/src/platform/simulation/platform_simulation.test.ts apps/api/src/routes/simulation.test.ts apps/api/src/core/runtime/runtime_capabilities.test.ts
npm --prefix apps/api run typecheck
npm run typecheck
git diff --check
```

如果触及前端，额外运行：

```text
npm --prefix apps/foundry-web run typecheck
```

如果只改 docs，不需要跑 TypeScript，但第一轮代码必须跑。

## 行数约束

目标：

```text
simulation_store_contract.test.ts < 600 lines
simulation_store.test.ts < 300 lines
all test files < 1000 lines
```

如果 contract suite 超过 600 行，优先按 scope/ledger/query 拆分。

## 完成标准

第一轮代码完成必须满足：

- contract suite 能复用。
- memory store 通过 contract suite。
- current service/route tests 仍通过。
- no new public API。
- no real object read。
- no real write。
- all touched files below 1000 lines。
- verification commands recorded in final answer。

## 结论

第一轮代码不是“做更多 simulation 功能”，而是把 store 语义变成可替换契约。这个步骤做稳，PostgreSQL、worker、metric、spatial、proposal 才能放心接进来。

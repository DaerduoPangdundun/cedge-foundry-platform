# 执行阶段与扩展点

日期：2026-06-25

## 目标

本文件定义 simulation 从当前地基走向大规模推演沙盘的执行路线。重点是先把阶段和扩展点设计清楚，再按阶段写代码。

## 当前阶段

当前处于 foundation 阶段：

```text
manual input
  -> PlatformSimulationService
  -> SimulationStore
  -> events / metrics / states
```

当前没有自动 rule runner，没有真实对象快照，没有 proposal 写入，没有时序库，也没有空间计算。

这不是缺陷，而是有意保持 detached，让账本语义先稳定。

## 阶段路线

### Phase 1: Contract Foundation

目标：

- shared simulation types。
- route boundary。
- service boundary。
- store boundary。
- adapter contract。
- focused tests。

验收：

- 创建 scenario 不要求真实 ObjectSet。
- 创建 run 不读取真实对象。
- tick 只写 simulation ledger。
- route 层证明项目访问控制。
- service 层证明 detached ledger。
- store 层证明 commitTick 串行语义。

### Phase 2: Store Contract Stabilization

目标：

- 把 store interface 和 memory implementation 拆开。
- 增加 reusable store contract test。
- 明确 query ordering、limit、clone/mutation 语义。
- 为 PostgreSQL store 保留 migration 入口。

验收：

- memory store 通过 contract suite。
- contract suite 不引用 memory-only 细节。
- `platform_simulation.ts` 不继续膨胀成 store 实现。

### Phase 3: PostgreSQL Ledger

目标：

- 持久化 scenario/run/tick/event/metric/state。
- 接项目 scope、租户 scope、RLS。
- `commitTick` 使用事务和 run row lock。

验收：

- PostgreSQL store 通过同一套 contract suite。
- stale tick commit 返回 conflict。
- 半提交失败可回滚。
- readiness 能报告 store mode。

### Phase 4: Snapshot Materializer

目标：

- 从 saved ObjectSet 创建 run snapshot。
- 记录 ontology/object/action lineage。
- 支持 snapshot failure 原子回滚。

验收：

- service 只调用 materializer contract。
- materializer 可以读取真实对象，但 run 后续 tick 不再读真实对象。
- 历史 run 不因真实对象变更而漂移。

### Phase 5: Rule Runner

目标：

- 引入最小 rule runner contract。
- 支持 throughput、supply chain、factory、city profile 的小型规则包。
- runner 输出 events、metrics、statePatches、diagnostics。

验收：

- rule runner 不直接写 store。
- runner 输出先回到 service，由 service 统一 commitTick。
- 规则包可以按 scenario 配置切换。

### Phase 6: Metric Scale

目标：

- 区分 raw metrics、rollup metrics、dashboard metrics。
- 先做 PostgreSQL rollup。
- 压测后再接 dedicated timeseries store。

验收：

- 基础 listMetrics 语义不变。
- 聚合查询走独立接口或 query mode。
- metric store adapter 替换不影响 event/state。

### Phase 7: Spatial Scale

目标：

- 支持城市、园区、工厂、物流网络的空间查询。
- 空间能力放在 spatial adapter。
- 起步可使用 semantic location，后续再接 PostGIS。

验收：

- state 可以保存位置引用或几何摘要。
- spatial adapter 可返回区域、邻接、距离、路径查询结果。
- service 不直接依赖 PostGIS。

### Phase 8: Proposal Bridge

目标：

- 从 run 结果生成治理写入 proposal。
- proposal 包含 run、tick、event、metric evidence。
- 不允许 tick 内直接真实写入。

验收：

- proposal bridge 是显式用户动作或治理策略触发。
- proposal 可 dry-run。
- execution 仍走既有真实写入链路。

## 执行模式

### Manual Tick

适合：

- 测试。
- demo。
- 外部系统已经生成 event/metric/state 的导入。

特征：

```text
client supplies events/metrics/statePatches
service validates and commits
```

### Inline Rule Tick

适合：

- 小型经营模拟。
- 管道吞吐量推演。
- 可解释规则。

特征：

```text
service loads current run state
runner computes outputs in process
service commits outputs
```

### Worker Tick

适合：

- 大规模城市模拟。
- agent-based simulation。
- 分布式供应链推演。

特征：

```text
service schedules worker job
worker computes outputs
service or coordinator commits outputs
```

### Batch Replay

适合：

- 参数扫描。
- 多 run 对比。
- Monte Carlo。

特征：

```text
scenario parameters expand into run set
runs execute independently
comparison reads metrics and state summaries
```

## Adapter 扩展点

### SnapshotMaterializer

输入：

```text
scenario
runId
snapshot request
scope
actor
```

输出：

```text
snapshot reference
object/link counts
lineage
frozenAt
```

### TickRunner

输入：

```text
run
currentState
intents
parameters
rulePackId
scope
```

输出：

```text
events
metrics
statePatches
diagnostics
```

### MetricStore

输入：

```text
raw metrics
query filters
rollup request
```

输出：

```text
raw metrics
aggregates
series
summary
```

### SpatialAdapter

输入：

```text
run state
object location references
geometry or region filters
```

输出：

```text
nearby objects
region membership
paths
distance summaries
congestion surfaces
```

### ProposalBridge

输入：

```text
run
selected events
selected metrics
target action type
review policy
```

输出：

```text
proposal draft
dry-run request
evidence bundle
```

## 代码前置检查

每次进入代码阶段前，先回答：

```text
Which phase?
Which adapter boundary?
Which file will grow?
Will any file exceed 800 lines after this change?
What contract test proves replacement safety?
Does this touch real objects or real writes?
```

如果答案不清楚，先继续设计，不写代码。

## 不做清单

当前不要做：

- 一步接完整城市模拟。
- 一步接 TimescaleDB。
- 在 service 中硬编码规则包。
- 在 tick 内直接写真实对象。
- 把 spatial query 写进 ontology service。
- 把 proposal 写入藏在 runner 里。
- 让 UI 直接调用 store。

## 结论

simulation 可以长成经营类游戏、城市沙盘、供应链推演、工业吞吐量压测的共同底座，但前提是 execution phases 清晰。先让每个阶段都能独立替换和验证，再逐步扩大规模。

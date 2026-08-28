# 实现边界与文件大小约束

日期：2026-06-25

## 目标

大规模推进 simulation 时，最大风险不是某个功能难写，而是边界逐渐失控：service 变成巨文件，store 混入业务语义，runner 偷偷写真实对象，UI 绕过 API。

本文件定义进入代码阶段前的实现边界和文件大小规则。

## 硬约束

所有 simulation 相关源码、测试和设计文档必须遵守：

```text
hard limit: 1000 lines per file
warning:    800 lines
target:     600 lines or less for active implementation files
```

超过 800 行时必须先判断是否拆分。超过 1000 行前必须拆分，除非有单独记录的例外设计。

## 拆分优先级

### Service 拆分

当前：

```text
platform_simulation.ts
simulation_errors.ts
simulation_limits.ts
simulation_runtime_helpers.ts
simulation_validation.ts
simulation_tick_builder.ts
```

未来优先拆为：

```text
platform_simulation.ts
simulation_validation.ts
simulation_tick_builder.ts
simulation_limits.ts
simulation_errors.ts
```

拆分原则：

- service composition 留在 `platform_simulation.ts`。
- 输入标准化放进 `simulation_validation.ts`。
- event/metric/state 组装放进 `simulation_tick_builder.ts`。
- limits 和默认值放进 `simulation_limits.ts`。
- runtime helpers 放进 `simulation_runtime_helpers.ts`。
- 错误类型放进 `simulation_errors.ts`。

### Store 拆分

当前：

```text
simulation_store.ts
simulation_store_errors.ts
memory_simulation_store.ts
simulation_store_contract.test.ts
```

未来优先拆为：

```text
simulation_store.ts
memory_simulation_store.ts
postgres_simulation_store.ts
simulation_store_errors.ts
simulation_store_contract.test.ts
```

拆分原则：

- interface 留在 `simulation_store.ts`。
- 共享错误留在 `simulation_store_errors.ts`。
- memory implementation 留在 `memory_simulation_store.ts`。
- PostgreSQL implementation 不和 memory implementation 同文件。
- contract test 不写实现细节。

### Adapter 拆分

当前：

```text
simulation_adapters.ts
```

未来优先拆为：

```text
simulation_adapters.ts
simulation_snapshot_materializer.ts
simulation_tick_runner.ts
simulation_metric_store.ts
simulation_spatial_adapter.ts
simulation_proposal_bridge.ts
```

拆分原则：

- adapter contract 可以共享。
- adapter implementation 必须按能力分文件。
- 真实世界读取只出现在 materializer。
- 真实写入建议只出现在 proposal bridge。

### Runtime Service Type 拆分

当前已拆：

```text
apps/api/src/core/runtime/platform_runtime_services.ts
apps/api/src/core/runtime/platform_runtime_object_services.ts
```

拆分原则：

- `platform_runtime_services.ts` 保持原有聚合导出和 `PlatformRuntimeServices` 根接口。
- object、analysis、simulation 这组相邻 runtime service 类型放入 `platform_runtime_object_services.ts`。
- 外部 import 路径继续通过 `platform_runtime_services.ts` re-export，避免大范围调用点重写。
- 当聚合接口文件接近 1000 行时，优先按业务 service family 拆 type-only 文件。

### Route 拆分

当前：

```text
routes/simulation.ts
```

未来优先拆为：

```text
routes/simulation.ts
routes/simulation_scenarios.ts
routes/simulation_runs.ts
routes/simulation_ledger.ts
routes/simulation_query_params.ts
```

拆分原则：

- route root 只做 path dispatch。
- scenario/run/tick/query 分开。
- 项目访问 helper 复用现有 route project access。

## 禁止的代码形态

不要出现：

```text
PlatformSimulationService imports platform_object_index directly
PlatformSimulationService imports write_proposals directly
SimulationStore imports HTTP request/session types
TickRunner calls SimulationStore.commitTick directly
ProposalBridge runs inside every tick implicitly
UI imports API store or shared server internals
PostgresSimulationStore changes shared response shape
```

这些形态会让 simulation 从沙盘运行时变成真实系统副作用集合。

## 代码推进清单

每次写代码前先填这个短清单：

```text
Phase:
Layer:
Files touched:
Expected line count after change:
Real-world read path:
Real-world write path:
Contract test:
Rollback plan:
```

如果 `Real-world read path` 不是 `none`，必须说明 adapter。

如果 `Real-world write path` 不是 `none`，必须说明 proposal bridge。

如果没有 contract test，先写设计或测试，不直接写实现。

## 当前文件观察

截至本设计落地时，simulation 相关最大文件仍低于 1000 行。后续需要重点关注：

```text
docs/simulation/time-series-simulation-layer-integration-plan/README.md
apps/api/src/routes/simulation.test.ts
apps/api/src/core/runtime/platform_runtime_services.ts
apps/api/src/platform/simulation/platform_simulation.ts
```

其中 `platform_runtime_services.ts` 已通过 type-only 拆分压回 1000 行；后续再增加 runtime service family 时应继续拆分。`platform_simulation.ts` 是最需要提前拆分的实现文件。下一次往 service 增加 runner、snapshot、proposal 任一能力前，应先拆 validation 和 tick builder。

## 测试文件规则

测试文件也要受 1000 行约束。

建议：

- route tests 按 API family 拆分。
- store contract tests 按 scenarios、ledger、queries 拆分。
- service tests 按 detached、snapshot、limits、runner 拆分。
- integration tests 单独放置，不塞进 unit test 文件。

## 文档文件规则

文档也不应无限增长。超过 800 行时优先拆专题：

```text
architecture overview
store contract
runner contract
spatial contract
proposal bridge
operations and scale
```

长文规划可以保留，但新增内容优先进入专题目录。

## 结论

文件大小约束不是形式主义，它是在保护 simulation 的边界。只要每个文件按职责生长，未来这个系统才能同时容纳经营模拟、城市沙盘、工业吞吐量和供应链推演，而不会变成一个难以审计的巨型模块。

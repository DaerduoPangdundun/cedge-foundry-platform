# API 边界与工作流设计

日期：2026-06-25

## 目标

`core.simulation` 的 API 必须支持场景配置、运行控制、账本查询、指标观察、空间查询和 proposal 生成，但不能把真实对象读取、重型计算和治理写入揉进一个混乱入口。

本文件定义 API 资源边界、调用顺序、权限语义和后续扩展路线。

## API 分组

### Capabilities

用于发现能力：

```text
GET /api/simulations/capabilities
```

返回：

```text
store mode
snapshot materializer mode
runner mode
metric store mode
spatial mode
proposal bridge mode
limits
warnings
```

### Scenarios

用于设计期资产：

```text
GET  /api/simulations/scenarios
POST /api/simulations/scenarios
GET  /api/simulations/scenarios/:scenarioId
PATCH /api/simulations/scenarios/:scenarioId
POST /api/simulations/scenarios/:scenarioId/archive
POST /api/simulations/scenarios/:scenarioId/clone
```

第一阶段可先只实现 list/create/get。更新、归档和复制应先进入设计，不急着落代码。

### Runs

用于运行期资产：

```text
GET  /api/simulations/scenarios/:scenarioId/runs
POST /api/simulations/scenarios/:scenarioId/runs
GET  /api/simulation-runs/:runId
POST /api/simulation-runs/:runId/cancel
POST /api/simulation-runs/:runId/complete
```

run 创建时可以触发 snapshot materializer，但 run 后续 tick 不应实时读取真实对象。

### Ticks

用于推进时间：

```text
POST /api/simulation-runs/:runId/ticks
GET  /api/simulation-runs/:runId/ticks
GET  /api/simulation-runs/:runId/ticks/:tickIndex
```

tick 推进可以是 manual、inline runner 或 worker result。无论来源如何，最终都必须经过 service 的统一 commit。

### Ledger Queries

用于账本观察：

```text
GET /api/simulation-runs/:runId/events
GET /api/simulation-runs/:runId/metrics
GET /api/simulation-runs/:runId/state
```

这些接口读取 simulation ledger，不读真实对象。

### Metric Series

用于图表和对比：

```text
GET  /api/simulation-runs/:runId/metric-series
POST /api/simulation-runs/compare-metrics
```

该组接口可以后置。基础 raw metric query 稳定后再做 series/compare。

### Spatial Queries

用于地图、城市、工厂或物流网络：

```text
GET  /api/simulation-runs/:runId/spatial/regions
GET  /api/simulation-runs/:runId/spatial/nearby
POST /api/simulation-runs/:runId/spatial/path
```

空间查询走 spatial adapter，不直接查 ontology 或真实位置表。

### Proposal Bridge

用于把 run 结果转成治理写入建议：

```text
POST /api/simulation-runs/:runId/proposals
GET  /api/simulation-runs/:runId/proposals
```

proposal bridge 不执行 dry-run 或 execution。它只创建 draft，并把后续交给真实写入治理链路。

## 典型工作流

### 1. 创建 Scenario

```text
GET capabilities
POST scenario
GET scenario
```

要求：

- 必须有 project scope。
- 可以引用 savedObjectSetId、ontologyVersion、actionTypeId。
- 不应在创建 scenario 时读取完整对象。

### 2. 创建 Run

```text
POST scenario/:id/runs
GET run
```

要求：

- 如果 snapshot materializer 是 none，使用 manual/detached snapshot。
- 如果是 object_set，adapter 读取真实 ObjectSet 并返回 snapshot reference。
- materializer 失败不能创建 run。

### 3. 推进 Tick

```text
POST run/:id/ticks
GET run/:id/events
GET run/:id/metrics
GET run/:id/state
```

要求：

- manual tick 直接提交显式 events/metrics/statePatches。
- runner tick 先计算输出，再由 service commit。
- worker tick 可以异步，但最终提交仍要通过同一语义。

### 4. 观察结果

```text
GET events
GET metrics
GET state
GET metric-series
GET spatial
```

要求：

- raw 查询和聚合查询分开。
- spatial 查询和 state 查询分开。
- UI 不直接依赖 store。

### 5. 生成 Proposal

```text
POST run/:id/proposals
GET proposal
handoff to write governance
```

要求：

- 必须显式选择 evidence。
- 必须检查 target action 权限。
- 不允许 tick 内自动真实写入。

## 权限规则

所有非 capabilities API 都必须按 project scope 校验：

```text
projectId
resourceId
resourceType
organizationId
spaceId
actor
actorGroups
```

读权限：

- list/get scenario。
- list/get run。
- query ledger。
- query metrics/spatial。

写权限：

- create/update/archive scenario。
- create/cancel/complete run。
- advance tick。
- create proposal draft。

proposal 还需要额外校验 target action 权限。

## 异步工作流

worker 和 batch replay 应使用 job 模型：

```text
POST run/:id/ticks
  -> returns pending job

GET run/:id
  -> status running

GET run/:id/events/metrics/state
  -> shows committed ticks only

worker result
  -> service validates and commitTick
```

不要让 UI 等待长时间 HTTP 请求完成城市级计算。

## 错误语义

建议统一：

```text
400 invalid request
401 authentication required
403 project or proposal access forbidden
404 scenario/run/evidence not found
409 stale tick or conflicting proposal
413 payload or snapshot too large
422 incompatible action or rule output
503 adapter or store unavailable
```

错误不应泄露 SQL、源系统路径或内部 worker credentials。

## Versioning

API 应在 response 中保留：

```text
kind
generatedAt
capabilityId
adapter modes
contract version
```

contract version 后续可用于 UI 判断是否显示 spatial、metric series、proposal 等功能。

## 代码拆分建议

未来 route 拆分：

```text
routes/simulation.ts
routes/simulation_scenarios.ts
routes/simulation_runs.ts
routes/simulation_ticks.ts
routes/simulation_queries.ts
routes/simulation_spatial.ts
routes/simulation_proposals.ts
```

共享 query parsing：

```text
routes/simulation_query_params.ts
```

当 route 文件超过 800 行时，先拆分再加新 endpoint。

## Contract Test 要求

后续 API 测试至少覆盖：

- capabilities 不要求 project access。
- scenario/run/tick 写入必须要求 project scope。
- read/write 权限区分。
- route 不绕过 service。
- tick conflict 被映射为 409。
- proposal bridge 不执行真实写入。
- spatial/metric 查询不存在时返回稳定错误。

当前第一轮 route guard 测试已经覆盖：

- capabilities open path。
- authenticated read/write 缺少 projectId 时拒绝。
- 项目外用户读/写入口拒绝。
- viewer 写入拒绝。
- 上述失败路径不会调用 simulation service。

## 不做清单

当前不要做：

- 一个 endpoint 同时创建 scenario、run、tick、proposal。
- UI 直接访问 store。
- route 直接访问 objects/actions。
- 长任务阻塞 HTTP。
- proposal endpoint 直接 execution。
- spatial endpoint 直接查真实位置表。

## 结论

Simulation API 应该是沙盘运行时的稳定边界，而不是内部实现泄漏。先把 scenario、run、tick、ledger、metric、spatial、proposal 分组稳定，后续才有空间扩展大规模计算和真实治理写入。

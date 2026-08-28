# 分层边界与所有权

日期：2026-06-25

## 目标

大规模 simulation 不能变成一个“什么都管”的巨型模块。它应该是平台内的沙盘运行时，围绕真实世界快照进行推演，但不直接改真实账本。

本文件定义各层所有权，以及哪些依赖是允许的、哪些依赖必须通过 adapter。

## 总体分层

```mermaid
flowchart TB
  ui["Simulation UI\n场景配置 / 时间轴 / 指标 / 地图"]
  route["Simulation Routes\n认证 / 项目权限 / request parsing"]
  service["PlatformSimulationService\n语义校验 / tick 组装 / limit"]
  store["SimulationStore\nscenario / run / ledger"]
  adapters["Simulation Adapters\nsnapshot / runner / metric / spatial / proposal"]
  real["Real World Kernels\nontology / objects / actions / asset graph"]
  compute["Heavy Compute\nworker / batch / spatial / external model"]
  proposal["Write Governance\nproposal / dry-run / execution"]

  ui --> route
  route --> service
  service --> store
  service --> adapters
  adapters --> real
  adapters --> compute
  adapters --> proposal
```

核心规则：`PlatformSimulationService` 不直接依赖真实世界内核，也不直接依赖重型计算实现。它只依赖稳定 adapter contract。

## 层级职责

### UI 层

UI 层负责：

- 创建和编辑 scenario。
- 启动、暂停、查看 run。
- 展示 tick 时间轴、事件、指标、状态投影。
- 配置观察窗口和对比视图。
- 发起 proposal 审阅。

UI 层不负责：

- 决定 tick 语义。
- 修改真实对象。
- 直接拼接数据库查询。
- 在浏览器内执行大规模仿真计算。

### Route 层

Route 层负责：

- 认证。
- 项目访问控制。
- 请求体读取。
- 查询参数解析。
- HTTP 错误映射。

Route 层不负责：

- 组装 tick ledger。
- 执行规则。
- 访问真实对象。
- 判断仿真指标含义。

### Service 层

Service 层负责：

- scenario/run/tick 的业务语义。
- 输入校验。
- limit 防护。
- tick 提交语义。
- response shape。
- 调用 adapter contract。

Service 层不负责：

- 直接持有内存 Map 作为事实来源。
- 直接读 `core.objects`。
- 直接写 `write.proposals`。
- 直接调用外部 worker SDK。
- 直接做空间索引或时间窗口聚合。

### Store 层

Store 层负责：

- scenario 控制面。
- run 控制面。
- tick ledger。
- event ledger。
- metric ledger。
- object state projection。
- action intent ledger。
- 串行 tick commit。

Store 层不负责：

- 决定规则含义。
- 读取真实对象生成快照。
- 调用 proposal。
- 执行重型仿真。

### Adapter 层

Adapter 层是 simulation 与外部能力的唯一连接点：

```text
SimulationSnapshotMaterializer
SimulationTickRunner
SimulationMetricStore
SimulationSpatialAdapter
SimulationProposalBridge
```

adapter 可以读取或调用其他平台能力，但必须保持可替换。默认 runtime composition 应保持 detached。

## 所有权矩阵

| 能力 | 所有者 | 可以依赖 | 不允许直接依赖 |
| --- | --- | --- | --- |
| scenario contract | shared simulation | shared types | DB schema |
| HTTP simulation API | routes/simulation | auth, project access, service | object store, worker |
| tick semantics | PlatformSimulationService | SimulationStore, adapters | SQL, source plugin |
| run persistence | SimulationStore | shared simulation types | route, UI |
| object snapshot | SnapshotMaterializer | objects, ontology | route, UI |
| rule execution | TickRunner | run snapshot, current state | route, direct DB writes |
| metric query acceleration | MetricStore | metric ledger | scenario editor |
| spatial query | SpatialAdapter | state projection, geometry refs | ontology mutation |
| real write | ProposalBridge | run evidence, action contracts | direct source writes |

## 允许的依赖方向

允许：

```text
route -> service
service -> store
service -> adapter contracts
adapter implementation -> ontology/objects/actions
adapter implementation -> external worker
adapter implementation -> proposal governance
```

不允许：

```text
service -> platform_object_* tables
service -> write_proposal tables
store -> route/session
UI -> store
worker -> real writes
rule runner -> source plugin writes
```

## 项目与租户边界

每个 scenario、run、tick 查询都必须有清晰 scope：

```text
organizationId
spaceId
projectId
resourceId
resourceType
```

早期允许部分 scope 可选，是为了支持 detached unit tests；一旦接入真实 UI 和多租户持久化，项目 scope 必须成为写入入口的硬要求。

## 真实世界耦合等级

### Level 0: Detached

只写 simulation ledger，不读真实对象，不生成 proposal。

### Level 1: Referenced

scenario 保存 `savedObjectSetId`、`ontologyVersion`、`actionTypeId` 等引用，但 run 不自动 materialize。

### Level 2: Snapshot

run 通过 snapshot adapter 读取真实对象，生成冻结快照。之后 tick 只基于快照和 run state 推进。

### Level 3: Proposal

run 结果可以生成 proposal draft，但仍不直接真实写入。

### Level 4: Governed Execution

proposal 经审批和 dry-run 后进入真实 execution 链路。simulation 本身仍不拥有真实写入权。

当前默认目标保持 Level 0 到 Level 1；后续按 adapter 分批进入 Level 2 和 Level 3。

## 文件拆分规则

大规模 simulation 代码按职责拆分，避免单文件膨胀：

```text
platform_simulation.ts       service composition and orchestration
simulation_validation.ts     request normalization and validation
simulation_tick_builder.ts   tick/event/metric/state assembly
simulation_store.ts          store interface and public re-exports
simulation_store_errors.ts   shared store errors
memory_simulation_store.ts   memory store implementation
simulation_adapters.ts       adapter contracts
simulation_limits.ts         default limits and clamp logic
```

当 `platform_simulation.ts` 超过 800 行时，应优先拆出 validation 和 tick builder，而不是继续往 service 文件里塞功能。

## 设计结论

simulation 的独特价值在于：它不是普通建模工具，也不是直接游戏逻辑，而是一个可审计的推演账本。分层边界越清楚，它越能同时支持经营类模拟、城市沙盘、供应链推演和工业吞吐量压测。

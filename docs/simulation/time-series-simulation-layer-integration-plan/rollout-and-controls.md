# 时序与仿真层介入规划：推进与控制

日期：2026-06-25

本文件承接 [架构与契约](architecture-and-contracts.md)，保留协作边界、产品形态、阶段推进、测试验证、非目标和风险控制。
## 和同事工作避免冲突

最容易冲突的区域是“大规模时序、空间、仿真计算层”。建议明确分工：

```text
本体/对象内核
  负责语义、对象、链接、ObjectSet、安全和真实控制面。

core.simulation
  负责 scenario、run、tick、event、state、metric 和 proposal bridge。

heavy compute adapters
  负责批量计算、空间计算、优化器、仿真 worker 和外部引擎。
```

接口约束：

- 同事如果做重型计算，只消费 `SimulationSnapshot`，只产出 `SimulationEvent`、`SimulationMetric` 或 `SimulationProposalDraft`。
- 不允许 heavy compute 直接改 `core.objects`。
- 不允许本体/对象内核知道某个城市模拟或经营玩法的具体规则。
- `core.simulation` 提供稳定 adapter contract，重型计算可以替换实现。

这样每个人都有舒服的位置：

- 本体层稳定。
- 仿真层有自己的账本。
- 重型计算层可以大胆优化。
- UI 层可以用统一 API 展示不同 profile。

## 产品形态

这套架构可以支持经营类、城市模拟和企业运营模拟，但它们应该是 profile，而不是数据库分叉。

### 经营类 profile

对象类型：

```text
business_unit
product
customer_segment
contract
budget
capacity
```

典型指标：

```text
cashflow
margin
demand
capacity_utilization
risk_score
```

### 城市 profile

对象类型：

```text
district
facility
road
population_group
service_capacity
incident
```

典型指标：

```text
traffic_load
service_coverage
wait_time
budget_pressure
population_satisfaction
```

### 工厂 profile

对象类型：

```text
workstation
machine
material
order
route
quality_event
```

典型指标：

```text
throughput
wip
cycle_time
scrap_rate
bottleneck_score
```

### 供应链 profile

对象类型：

```text
supplier
warehouse
shipment
inventory_item
purchase_order
route
```

典型指标：

```text
inventory_days
late_risk
transport_cost
stockout_probability
```

共同点是：它们都可以读取同一套本体、对象、ObjectSet 和动作语义，然后在仿真账本里跑不同规则。

## 分阶段介入计划

### Phase 0：架构契约

目标：先定边界，避免后续混层。

交付：

- 本文档。
- `#shared/simulation` 契约草案。
- `core.simulation` capability descriptor。
- 后端 route shell。
- schema baseline 草案，不急着全量实现。

验收：

- 文档能解释仿真层和本体/对象层的边界。
- 业务能力清单能声明 `core.simulation`。
- 架构检查不会把 simulation 误归到 Windchill 或其他插件。

### Phase 1：最小运行账本

目标：可以创建场景、启动 run、推进 tick、查询事件和指标。

交付：

- scenarios。
- runs。
- ticks。
- events。
- metrics。
- object states。
- 手动 tick API。
- 基础权限和 RLS。

验收：

- `POST /api/simulations/scenarios` 创建场景。
- `POST /api/simulations/scenarios/:id/runs` 启动 run。
- `POST /api/simulation-runs/:id/ticks` 推进 tick。
- `GET /api/simulation-runs/:id/events` 返回追加事件。
- `GET /api/simulation-runs/:id/metrics` 返回图表可用指标。
- 不写真实对象表。

### Phase 2：ObjectSet 快照和规则引擎

目标：仿真从真实平台对象进入，但运行时仍独立。

交付：

- SnapshotMaterializer。
- saved ObjectSet 目标验证。
- 初始对象快照。
- rule pack 注册表。
- deterministic replay 测试。

验收：

- run 保存 ontology version、ObjectSet lineage 和 provider version。
- 删除或修改真实对象后，历史 run 仍可查看。
- replay 能从 snapshot 和 events 重建 state。

### Phase 3：Simulation Workbench UI

目标：让用户能实际操作，不只是 API。

交付：

- 场景列表。
- 场景编辑。
- run 控制台。
- tick 时间轴。
- 当前状态表。
- 指标图表。
- 事件审计面板。

验收：

- UI 只调用 simulation API。
- 不在浏览器里生成事实状态。
- 所有对象选择都来自 saved ObjectSet 或 backend query。

### Phase 4：Proposal Bridge

目标：仿真结果可以转成受治理的真实动作建议。

交付：

- simulation proposal table。
- proposal bridge service。
- action type 目标验证。
- dry-run 预览。
- UI 审阅入口。

验收：

- 用户能从 run 结果生成 proposal。
- proposal 保留 run、event、metric 和 action intent 证据。
- execution 仍走现有真实写入治理链路。

### Phase 5：时序规模化

目标：把轻量时序升级到可承受大 run。

交付：

- metrics 查询索引。
- event 和 metric 分区策略。
- rollup 表。
- retention 配置。
- 大 run 查询压测。

验收：

- 大量 tick 下 run 状态查询仍稳定。
- 指标图表不扫全表。
- 历史 run 可归档且不破坏审计。

### Phase 6：空间与城市 profile

目标：把城市层面作为 profile 引入，而不是提前改底座。

交付：

- region、district、facility、route 的本体模板。
- simulation spatial adapter。
- 地图/区域 UI。
- 可选 PostGIS schema module。
- 城市服务容量、交通负载、预算压力等指标包。

验收：

- 城市 profile 使用同一套 scenario/run/tick/event/metric。
- 空间计算在 adapter 内部完成。
- 不要求所有仿真都依赖 PostGIS。

## 第一批数据库迁移建议

优先做窄表和强索引：

```sql
-- 草案，只表达形态，不直接作为最终迁移。
create table platform_simulation_runs (
  run_id text primary key,
  scenario_id text not null,
  tenant_id text not null,
  project_id text,
  runtime_namespace text not null,
  ontology_version text not null,
  saved_object_set_id text,
  status text not null,
  current_tick bigint not null default 0,
  created_by text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  error_json jsonb
);

create table platform_simulation_events (
  event_id text primary key,
  run_id text not null references platform_simulation_runs(run_id),
  tick_index bigint not null,
  event_index integer not null,
  event_type text not null,
  subject_object_id text,
  subject_object_type_id text,
  payload_json jsonb not null,
  created_at timestamptz not null default now(),
  unique (run_id, tick_index, event_index)
);

create index platform_simulation_events_run_tick_idx
  on platform_simulation_events (run_id, tick_index);
```

正式迁移时还需要：

- RLS policy。
- force RLS。
- tenant/project scope。
- checksum baseline。
- readiness query。
- index status gate。

## 测试与验证

第一批测试：

```text
packages/shared/src/simulation.test.ts
apps/api/src/simulation/simulation_store.test.ts
apps/api/src/simulation/simulation_tick_runner.test.ts
apps/api/src/simulation/simulation_snapshot_materializer.test.ts
apps/api/src/routes/simulations.test.ts
apps/api/src/core/persistence/postgres/tests/platform_simulation_postgres_domains.test.ts
```

验证命令建议：

```text
npm run db:schema:status
npm run db:index:status
npm run db:readiness:status
npm --prefix apps/foundry-web run typecheck
npm --prefix apps/api run typecheck
```

如果只改文档，至少运行：

```text
git diff --check -- docs/simulation/time-series-simulation-layer-integration-plan docs/README.md
```

## 非目标

第一阶段明确不做：

- 不做完整城市地图引擎。
- 不引入 TimescaleDB 作为默认依赖。
- 不引入 PostGIS 作为默认依赖。
- 不做多玩家实时同步。
- 不做外部重型仿真 worker。
- 不把仿真状态写回真实对象表。
- 不把本体层变成规则引擎。
- 不把经营、城市、工厂、供应链做成四套数据库。

## 风险与控制

### 风险：仿真表变成新的万能 JSON 仓库

控制：

- scenario、run、tick、event、state、metric 分表。
- JSONB 只放规则参数、事件 payload 和维度，不放主关系。
- 常用查询字段必须列化。

### 风险：仿真结果污染真实对象

控制：

- 仿真层只能生成 proposal。
- 真实写入必须走 dry-run 和 execution。
- 所有 proposal 保留 run/event/metric 证据链。

### 风险：和同事的重型计算层冲突

控制：

- `core.simulation` 定义稳定输入输出。
- heavy compute 只实现 adapter。
- 同事不需要接触本体表和对象表写入。

### 风险：提前引入重型数据库导致维护成本过高

控制：

- PostgreSQL 先承载第一版。
- 用压测数据决定是否引入 TimescaleDB 或 PostGIS。
- 专用能力必须 adapter 化。

## 近期落点

最舒服的第一刀不是做城市，也不是做完整游戏，而是做一个“运营沙盘最小闭环”：

1. 从一个 saved ObjectSet 创建 scenario。
2. 启动 run 并冻结对象快照。
3. 手动推进 tick。
4. 规则生成事件和指标。
5. UI 展示时间轴、状态和指标。
6. 从结果生成一个治理写入 proposal。

这个闭环跑通后，经营类、城市模拟、工厂瓶颈、供应链风险都只是 profile 和规则包扩展。底座不会乱，产品想象力也不会被卡死。

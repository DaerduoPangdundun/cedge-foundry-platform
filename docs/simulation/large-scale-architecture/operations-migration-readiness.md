# Operations, Migration, And Readiness 设计

日期：2026-06-25

## 目标

`core.simulation` 未来会从 memory foundation 走向 PostgreSQL ledger、worker、metric rollup、spatial adapter 和 proposal bridge。每一步上线都必须能观测、能回滚、能证明 readiness，不能只靠“接口能调通”。

本文件定义上线阶段、迁移策略、readiness 信号、回滚和运维检查。

## 上线阶段

### Stage 0: Detached Memory

用途：

- 验证 contract。
- 支撑 API 草稿。
- 支撑本地 demo。

Readiness：

```text
capability reports persistence=memory
snapshotMaterializer=none
ruleEngine=none
metricStore=memory
spatial=none
proposalBridge=none
focused tests pass
```

### Stage 1: PostgreSQL Ledger

用途：

- 持久化 scenario/run/tick/event/metric/state。
- 支撑项目权限、RLS、迁移和备份。

Readiness：

```text
schema migration applied
platform_schema_baseline includes 45_simulation_runtime.sql
RLS enabled and forced where required
store contract suite passes
route tests pass against postgres store
backup and restore path documented
```

Current Phase 5 foundation:

```text
baseline module: apps/api/schema/baseline/45_simulation_runtime.sql
store skeleton: apps/api/src/platform/simulation/postgres_simulation_store.ts
contract gate: FOUNDRY_SIMULATION_POSTGRES_TEST=1 npm run db:simulation:persistence:test
runtime default: memory
capabilities readiness: runtime/store/schema/migrations descriptor
PostgreSQL evidence helper: apps/api/src/platform/simulation/postgres_simulation_readiness.ts
PostgreSQL configured factory: apps/api/src/platform/simulation/postgres_simulation_runtime.ts
platform core switch: PLATFORM_SIMULATION_PERSISTENCE_MODE=postgres
platform core gate: apps/api/src/presets/core/platform_core_runtime_simulation_postgres.integration.test.ts
PostgreSQL route guard proof: failed project access does not call Postgres-backed simulation service
not ready yet: scheduled schema apply proof, default-on PostgreSQL runtime
```

### Stage 2: Snapshot Adapter

用途：

- 从真实 ObjectSet 生成 run snapshot。

Readiness：

```text
materializer mode visible in capabilities
snapshot failure does not create run
lineage recorded
access options scoped
snapshot size limits enforced
```

### Stage 3: Runner / Worker

用途：

- 支持自动 tick、异步 job 和批量 replay。

Readiness：

```text
runner mode visible in capabilities
job queue health visible
worker output validates before commit
failed job does not advance currentTick
retry and timeout policy documented
```

### Stage 4: Metric Rollup

用途：

- 支撑 charts、compare、dashboard。

Readiness：

```text
raw metric query unchanged
rollup freshness visible
rollup rebuild job available
metric store mode visible
```

### Stage 5: Spatial Adapter

用途：

- 支撑城市、园区、工厂、网络路径。

Readiness：

```text
spatial mode visible
semantic mode works without PostGIS
PostGIS migration optional and gated
wrong project scope returns no spatial data
```

### Stage 6: Proposal Bridge

用途：

- 将仿真结果转成治理写入 draft。

Readiness：

```text
proposal bridge mode visible
target action permission checked
evidence bundle persisted
bridge never performs execution
```

## Capability Readiness

`GET /api/simulations/capabilities` 应成为 UI 和运维的共同入口：

```text
capabilityId
limits
adapters.persistence
adapters.snapshotMaterializer
adapters.ruleEngine
adapters.metricStore
adapters.spatial
adapters.proposalBridge
warnings
readiness
readiness.runtime
readiness.store
readiness.schema
readiness.migrations
```

未来可以增加：

```text
readiness.workers
readiness.rollups
readiness.spatial
readiness.proposals
```

Readiness 不等于 enabled。一个 adapter 可以安装但不 ready。
当前 runtime/store/schema/migrations descriptor 是运行时配置说明，不替代
`FOUNDRY_SIMULATION_POSTGRES_TEST=1 npm run db:simulation:persistence:test`
或真实数据库迁移证明。

## Migration 策略

### Schema Naming

建议使用独立表前缀：

```text
platform_simulation_scenarios
platform_simulation_runs
platform_simulation_ticks
platform_simulation_events
platform_simulation_metrics
platform_simulation_object_states
platform_simulation_action_intents
platform_simulation_metric_rollups
```

不要混入 `platform_object_*` 或真实写入表。

### Migration Order

建议顺序：

```text
control tables
run tables
ledger tables
indexes
RLS
readiness views
rollup tables
optional spatial tables
```

先让 contract store 可用，再接 rollup/spatial。

### Backfill

从 memory 到 PostgreSQL 不要求迁移历史 memory 数据。memory foundation 是开发态。

后续 PostgreSQL schema 升级需要 backfill 时，必须：

- 支持 dry-run。
- 支持 batch size。
- 支持 resume cursor。
- 写入 migration evidence。
- 保留 rollback 或 forward-fix 路线。

## RLS 与租户

PostgreSQL 阶段必须考虑：

```text
organization_id
space_id
project_id
resource_id
resource_type
created_by
```

RLS 目标：

- 项目外用户不能读 scenario/run。
- 项目外用户不能读 ledger。
- proposal evidence 不能绕过 run 权限。
- admin/unrestricted 访问必须可审计。

RLS readiness 不应只检查 policy 存在，还要检查 forced RLS 状态。

## Backup And Restore

Simulation ledger 一旦进入 PostgreSQL，就属于审计数据。

备份要求：

```text
schema migration ledger
simulation tables
RLS policies
indexes
rollup rebuild metadata
worker job metadata
```

恢复后至少验证：

```text
database version
platform_schema_migrations row includes simulation migration
forced RLS table count
simulation table count
sample scenario/run query
api health
simulation capabilities
```

## Rollback 策略

### Adapter Rollback

adapter 应支持降级：

```text
object_set snapshot -> manual/none
worker runner -> manual/none
timeseries metric -> postgres/raw
postgis spatial -> semantic/none
proposal bridge -> none
```

降级不能删除已提交 ledger。

### Schema Rollback

生产环境尽量使用 forward-fix，而不是 destructive rollback。

如果必须 rollback：

- 先备份。
- 禁止丢失 committed run ledger。
- 标记 capabilities warnings。
- 保留 migration evidence。

## Observability

必须观测：

```text
scenario create count
run create count
tick commit count
tick commit latency
tick conflict count
event/metric/state rows per tick
worker job queue latency
worker failure count
rollup freshness lag
spatial query latency
proposal draft count
adapter error count
```

不要只看 process health。simulation 的真实健康是 ledger 能否稳定推进。

## Alerts

建议告警：

```text
tick conflict rate spikes
tick commit latency above threshold
worker backlog grows
rollup freshness stale
metric write failures
spatial query error rate spikes
proposal bridge failures
store readiness degraded
```

告警应关联 project/run/adapter mode，方便定位。

## Runbook 最小项

上线前准备：

```text
backup current DB
apply migration
verify platform_schema_migrations
verify RLS
run store contract suite
run route tests
check capabilities
create smoke scenario
create smoke run
advance smoke tick
query events/metrics/state
```

回滚前准备：

```text
disable new writes
export affected run ids
capture capabilities
backup DB
switch adapter mode
verify read path
record incident notes
```

## 不做清单

当前不要做：

- 没有 backup 就做 destructive migration。
- 只用 process health 判断 simulation ready。
- adapter 失败时静默降级并隐藏 warning。
- worker 直接写真实对象。
- rollup 失败影响 raw ledger 读取。
- proposal bridge 失败影响 run ledger。

## 结论

Simulation 运维设计的核心是：ledger 是事实，adapter 是可替换能力，readiness 必须能证明当前 mode 真的可用。只有这样后续接 PostgreSQL、worker、时序库、PostGIS 和 proposal bridge 时，系统才不会变成难以回滚的黑盒。

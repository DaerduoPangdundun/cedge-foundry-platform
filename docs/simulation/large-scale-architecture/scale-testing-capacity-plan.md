# Scale Testing And Capacity Plan 设计

日期：2026-06-25

## 目标

`core.simulation` 的大规模价值来自吞吐推演、城市沙盘、供应链网络和工业运行仿真。进入代码扩展前，需要先定义压测维度、容量目标、瓶颈判断和升级触发条件。

本文件定义 simulation 的容量模型和压测路线。

## 容量维度

基础维度：

```text
scenarios per project
runs per scenario
ticks per run
events per tick
metrics per tick
state patches per tick
current states per run
concurrent runs
worker jobs
metric query windows
spatial query size
proposal evidence size
```

不同 profile 的容量目标不同，不要用一个数字覆盖所有场景。

## Profile 分级

### Throughput

用于 pipeline、工厂、队列、成本推演。

目标：

```text
objects: 10 - 10,000
ticks: 100 - 100,000
metrics per tick: 10 - 1,000
events per tick: 1 - 500
```

### Factory

用于产线、工站、设备、班次。

目标：

```text
objects: 100 - 100,000
ticks: 1,000 - 1,000,000
state patches per tick: 10 - 10,000
spatial mode: semantic or network
```

### Supply Chain

用于节点、路径、库存、交期。

目标：

```text
objects: 1,000 - 1,000,000
edges: 1,000 - 10,000,000
worker jobs: required at high scale
metric rollup: required
```

### City

用于区域、人流、交通、资源调度。

目标：

```text
objects: 100,000+
spatial mode: grid/network/PostGIS
worker jobs: required
metric rollup: required
raw UI query: forbidden at large windows
```

## 压测阶段

### Stage 0: Contract Load

目标：

- 确认 store contract 在中等数据量下语义不变。

示例：

```text
100 runs
1,000 ticks per run
10 events per tick
20 metrics per tick
10 state patches per tick
```

### Stage 1: PostgreSQL Ledger Load

目标：

- 测 tick commit latency。
- 测 event/metric/state query。
- 测 index plan。
- 测 RLS overhead。

指标：

```text
p50/p95/p99 tick commit latency
rows inserted per second
query latency by filter type
conflict rate
DB CPU and IO
```

### Stage 2: Worker Throughput

目标：

- 测 worker queue。
- 测 result validation。
- 测 duplicate result。
- 测 retry/timeout。

指标：

```text
jobs per minute
queue wait time
compute duration
result commit latency
failure and retry rate
```

### Stage 3: Metric Rollup

目标：

- 测 raw query 与 rollup query 分离。
- 测 rollup freshness。
- 测 dashboard latency。

指标：

```text
raw metric ingest rate
rollup lag
series query latency
compare query latency
rollup rebuild time
```

### Stage 4: Spatial Query

目标：

- 测 semantic/grid/network/PostGIS 查询。

指标：

```text
nearby query latency
region membership latency
path query latency
congestion surface latency
spatial index size
```

## 基准数据生成

需要 deterministic fixture：

```text
seed
profile
object count
edge count
tick count
event density
metric density
state density
spatial mode
```

fixture 生成不能硬编码在测试里。未来应有独立工具：

```text
tools/simulation/generate_fixture.mjs
tools/simulation/run_capacity_smoke.mjs
```

这些工具也要遵守 1000 行限制。

## 容量门槛

建议第一批门槛：

```text
memory store: demo only
postgres store: 1M raw metrics per project before rollup required
rollup: required when dashboard queries exceed 500ms p95
worker: required when tick compute exceeds HTTP budget
timeseries: considered after postgres rollup cannot meet p95
PostGIS: considered after semantic/network cannot answer spatial p95
```

具体数字需要实测后调整，不应写死在产品语义里。

## HTTP Budget

同步 API 建议：

```text
create scenario: < 500ms p95
create run without snapshot: < 500ms p95
create run with snapshot: may become async if > 2s
manual tick: < 1s p95 for small payload
query raw metrics: < 500ms p95 for bounded windows
query state: < 500ms p95 for bounded filters
```

超过预算：

- snapshot 转 async。
- runner 转 worker。
- metric query 转 rollup/series。
- spatial query 转 adapter-specific async job。

## UI Query Limits

UI 不应请求无限窗口：

```text
events: bounded by tick range and limit
raw metrics: bounded by metricKey and window
state: bounded by objectType/objectId
series: uses bucketed query
compare: uses selected run ids
spatial: uses viewport or region
```

后端必须 enforce limits，不能只靠 UI 自律。

## Bottleneck 判断

### Store Bottleneck

信号：

```text
tick commit p95 high
DB write IO high
conflict rate high
ledger query p95 high
```

处理：

- index review。
- batch insert。
- partition by run/project/time。
- worker output batching。

### Metric Bottleneck

信号：

```text
metric query p95 high
dashboard loads many raw rows
rollup lag high
```

处理：

- rollup。
- series endpoint。
- dedicated timeseries store。

### Spatial Bottleneck

信号：

```text
nearby/path queries high
geometry payload too large
UI map stalls
```

处理：

- semantic prefilter。
- network graph cache。
- PostGIS index。
- viewport tiles.

### Worker Bottleneck

信号：

```text
queue wait grows
job timeout grows
result commit backlog grows
```

处理：

- worker pool scale。
- job partitioning。
- result batch commit。
- profile-specific runner optimization。

## 压测验收

每次引入新 backend mode 前，至少记录：

```text
fixture profile
data size
adapter modes
hardware/runtime
test command
p50/p95/p99 latency
error rate
DB CPU/IO
memory usage
known bottleneck
next threshold
```

结果应进入 docs 或 generated reports，不要只留在终端输出。

## 不做清单

当前不要做：

- 没有 fixture 就宣称大规模 ready。
- UI 直接拉全部 raw metrics。
- 因为 metric 慢就重写 scenario/run 语义。
- 一上来接 TimescaleDB 或 PostGIS。
- 用单机 memory store 评估生产容量。
- 只测 happy path，不测 conflict/retry/failure。

## 结论

simulation 的规模化应该由压测证据驱动。先定义容量维度和升级触发条件，再逐步引入 PostgreSQL、rollup、worker、timeseries 和 spatial index，才能避免为了“看起来重型”而提前复杂化。

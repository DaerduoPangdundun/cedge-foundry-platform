# UI 沙盘工作流设计

日期：2026-06-25

## 目标

Simulation UI 的第一目标不是做营销页，也不是一开始做完整游戏，而是提供一个可以创建场景、运行推演、观察指标、查看空间状态、生成治理建议的工作台。

UI 必须服务后端事实边界：前端编排和观察，后端拥有 run、tick、ledger、metric、spatial 和 proposal 的事实。

## 信息架构

建议入口：

```text
Simulation
  Scenarios
  Runs
  Compare
  Proposals
```

项目内入口可以放在：

```text
Project Workspace
  Simulation
```

全局入口可以只作为能力索引，具体资产仍按 project scope 过滤。

## 页面模型

### Scenario List

用途：

- 查看项目内 scenario。
- 按 profile、status、updatedAt 筛选。
- 创建新 scenario。
- 复制已有 scenario。

核心信息：

```text
name
profile
status
savedObjectSetId
rulePackId
lastRunStatus
updatedAt
```

### Scenario Editor

用途：

- 设置 profile。
- 选择 ObjectSet 引用。
- 选择 ontology version。
- 配置 parameters。
- 配置 allowed actions。
- 选择 runner/rule pack。

边界：

- UI 不拉取完整对象全集。
- UI 可以预览 ObjectSet 摘要。
- 保存 scenario 不创建 run，除非用户明确点击 run。

### Run Launch Panel

用途：

- 选择 scenario。
- 设置参数覆盖。
- 选择 clock mode。
- 选择 snapshot strategy。
- 启动 run。

重要反馈：

```text
snapshot mode
expected object count
runner mode
metric/spatial/proposal availability
limits warnings
```

### Run Console

用途：

- 查看 run 当前状态。
- 推进 manual tick。
- 查看 worker job 状态。
- 查看 tick 时间轴。

布局建议：

```text
left: run summary and controls
center: timeline / map / state view
right: event and metric inspectors
bottom: diagnostics
```

### Timeline

用途：

- 按 tick 查看事件。
- 快速定位异常。
- 对比不同 tick 的 state/metric。

显示：

```text
tickIndex
simTime
event count
metric count
state patch count
duration
status
```

### Metric View

用途：

- 展示 raw metric。
- 展示 series。
- 展示 run comparison。
- 展示 rollup freshness。

边界：

- raw query 和 series query 分开。
- compare 是多 run 视图，不改变 run ledger。
- UI 不自己聚合大规模原始数据。

### Spatial View

用途：

- 城市、园区、工厂、物流网络可视化。
- 查看 region membership。
- 查看 nearby/path/congestion。

阶段：

```text
semantic location list
grid or region map
network graph
geometry/PostGIS map
```

UI 应能根据 capabilities 决定显示哪种空间模式。

### Proposal Review

用途：

- 从 run 结果选择 evidence。
- 选择 target action。
- 生成 proposal draft。
- 跳转 dry-run / approval。

边界：

- proposal 生成是显式动作。
- tick 推进不会自动真实写入。
- UI 必须展示 evidence bundle。

## 典型用户路径

### Path 1: Detached Throughput Sandbox

```text
create scenario
set throughput parameters
launch run without ObjectSet snapshot
advance manual tick
view queue metrics
compare parameter variants
```

适合当前第一阶段。

### Path 2: ObjectSet-Based Factory Simulation

```text
create scenario
select saved ObjectSet
launch run with snapshot materializer
run inline rule pack
view line/station states
inspect bottleneck metrics
generate proposal draft
```

需要 snapshot materializer 和 runner。

### Path 3: City-Level Spatial Simulation

```text
create city scenario
select region or object snapshot
launch worker run
watch job progress
view spatial congestion
compare policy runs
generate reviewed proposal
```

需要 worker、metric series、spatial adapter 和 proposal bridge。

## UI 状态模型

Scenario 状态：

```text
draft
active
archived
```

Run 状态：

```text
created
running
completed
failed
cancelled
```

Job 状态：

```text
queued
running
completed
failed
expired
```

Proposal 状态由真实治理写入链路拥有，simulation UI 只展示引用和 evidence。

## Capabilities Driven UI

UI 首屏应读取：

```text
GET /api/simulations/capabilities
```

根据能力显示：

```text
snapshot mode
runner mode
metric store mode
spatial mode
proposal bridge mode
limits
warnings
```

如果 spatial 是 none，不显示地图工具。

如果 proposal bridge 是 none，不显示生成 proposal 操作。

如果 runner 是 none，只显示 manual tick。

## Project Scope

所有 scenario/run/proposal 资产都应带 project scope。

UI 导航必须从 project context 进入：

```text
projectId
resourceId optional
resourceType optional
```

不要做一个脱离项目权限的全局仿真资产池。

## 交互边界

UI 可以：

- 调用 capabilities。
- 调用 scenario/run/tick/query API。
- 展示 metrics/spatial/proposal evidence。
- 提交 explicit proposal request。

UI 不可以：

- 直接访问 store。
- 在浏览器执行大规模 runner。
- 直接读取真实 ObjectSet 全量数据并作为 snapshot。
- 直接写真实对象。
- 绕过 proposal governance。

## 第一版 UI 范围

第一版建议只做：

```text
scenario list
scenario create
run create
run detail
manual tick form
events/metrics/state inspectors
capabilities panel
```

暂不做：

```text
full map editor
worker scheduler UI
proposal review UI
cross-run comparison
advanced rollup charts
```

这些等 adapter 和 API contract 稳定后再进入实现。

## 文件拆分建议

未来前端位置：

```text
apps/foundry-web/src/features/simulation/
  SimulationPage.tsx
  SimulationScenarioList.tsx
  SimulationScenarioEditor.tsx
  SimulationRunConsole.tsx
  SimulationTimeline.tsx
  SimulationMetricView.tsx
  SimulationSpatialView.tsx
  SimulationProposalPanel.tsx
  simulationApi.ts
  simulationTypes.ts
```

文件接近 800 行时按 view/control/data hook 拆分。

## UI 验收标准

后续实现时至少验证：

- capabilities 控制 UI 可见能力。
- 无 project scope 时不允许写入。
- manual tick 后 event/metric/state 可见。
- runner/spatial/proposal 为 none 时 UI 不显示误导性操作。
- 页面不会把真实对象和仿真 state 混成同一个状态源。
- 文件低于 1000 行。

## 结论

Simulation UI 应该像一个操作型沙盘控制台，而不是孤立 demo。它把 scenario、run、tick、metrics、spatial、proposal 串成用户路径，但每一步仍尊重后端的账本和治理边界。

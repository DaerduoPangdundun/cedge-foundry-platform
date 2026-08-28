# LSO Aquaculture Decision OS — Demo 内部设计

日期：2026-08-02  
状态：内部演示设计基线  
项目：`project-singapore-e57a8d12`

## 1. Demo 只讲一件事

在一个养殖批次中，系统发现水质变化，沿已发布对象关系收集投喂、健康观察、设备工单、捕捞计划和客户订单证据，给出带边界的只读处置选项，由人决定是否进入后续工单或审批流程。

演示闭环：

```mermaid
flowchart LR
  A["发现水质异常"] --> B["汇集批次证据"]
  B --> C["解释可能影响"]
  C --> D["展示处置选项"]
  D --> E["人工复核"]
  E --> F["跟踪工单和结果"]
```

Demo 不宣称自动诊断疾病、证明天气因果、预测真实产量、完成真实审批或执行真实写回。

## 2. 现有数据已经足够支持的故事

主轴对象：

`DEMO-FARM-SG-001` → `DEMO-RAS-GROW-01` → `DEMO-BATCH-20260701-01`

### 事件一：水质变化被发现

2026-07-20 09:00–19:00 的 24 条水质读数构成完整演示窗口。

| 时间 | 证据 | 可讲结论 |
| --- | --- | --- |
| 09:00 | 溶氧 `6.2 mg/L`，盐度 `18.4 ppt` | 演示窗口起点 |
| 13:00 | 溶氧 `5.1 mg/L`，标记 `demo_watch` | 出现需要关注的变化 |
| 15:00 | 溶氧 `4.6 mg/L`，标记 `demo_alert`；盐度 `17.4 ppt`，标记 `demo_watch` | 溶氧相对窗口起点下降 `25.8%`，触发演示级异常处置 |
| 17:00 | 溶氧回升至 `5.3 mg/L` | 开始恢复，但仍是 `demo_watch` |
| 19:00 | 溶氧 `5.8 mg/L`，标记 `demo_normal` | 当前窗口末端恢复到演示正常标签 |

`demo_watch`、`demo_alert` 和 `demo_normal` 仅是合成场景标签，不冒充科学阈值或监管标准。

### 事件二：异常与运营证据被串联

同一养殖单元和批次已有以下关联证据：

- 投喂计划合计 `50 kg`，实际投喂合计 `44 kg`，窗口内少投 `6 kg`。
- 16:00 单次投喂计划 `12 kg`、实际 `8 kg`，食欲评分降到 `2`。
- 15:10 已生成合成设备检查工单 `DEMO-WO-20260720-01`，状态 `demo_open`，任务是核验溶氧传感器和曝气响应。
- 16:10 已有低严重度健康观察 `DEMO-HEALTH-20260720-01`，实验室结果明确为 `not_tested`。

系统可以说“水质变化、摄食下降和设备检查在时间上相邻且属于同一单元/批次”，不能说“水质变化已导致疾病”或“已经确定根因”。

### 事件三：把批次风险放到订单语境中

- 客户订单：`DEMO-ORDER-20260815-01`，计划需求 `450 kg`，状态 `demo_uncommitted`。
- 捕捞计划：`DEMO-HARVEST-20260814-01`，计划产量 `480 kg`，状态 `demo_draft`，审批状态 `not_submitted`。
- 计划数字之间仅有 `30 kg`、约 `6.7%` 的静态计划余量。

这个余量只是订单和草稿计划的算术比较，不是实际可交付量预测。现有数据不支持“该订单一定受影响”或“必须提前捕捞”的结论。

## 3. 当前不讲 FCR 恶化

现有数据有投喂量和食欲评分，但没有足以计算同一周期 FCR 的可信增重/生物量起止观测。因此当前演示用“摄食下降和计划投喂缺口”，不使用“FCR 已恶化”。

如果后续必须演示 FCR，只补一个最小的、显式标记为 `synthetic_demo` 的生物量观测对象或批次日快照；不为此扩建复杂数据管道。

## 4. Workshop 页面结构

页面名称：`LSO Aquaculture Decision OS - 异常诊断与经营闭环`

### 区块 A：异常雷达

- 主对象：`WaterQualityReading`
- 运营角色：`risk`
- 组件：时间序列图、异常读数表、当前批次摘要
- 默认筛选：`unitId = DEMO-RAS-GROW-01`，时间窗口为 2026-07-20 09:00–19:00
- 首屏指标：最低溶氧 `4.6 mg/L`、异常标签数、恢复状态

### 区块 B：证据链

- `FeedingEvent`：`evidence`
- `HealthEvent`：`evidence`
- `EquipmentWorkOrder`：`event`
- 展示顺序：水质读数 → 设备检查 → 投喂调整 → 健康观察
- 每条证据显示对象 ID、时间、数据类别和证据边界

### 区块 C：经营影响

- `CustomerOrder`：`focus`
- `HarvestPlan`：`decision`
- 指标：订单需求 `450 kg`、计划产量 `480 kg`、静态计划余量 `30 kg`
- 明示状态：订单 `demo_uncommitted`；捕捞计划 `not_submitted`

### 区块 D：处置建议与人工门控

使用既有 `ShrimpDecisionCase` 与 3 条 `ShrimpDecisionOption`：

1. 加强曝气并暂停下一次投喂。
2. 按原计划投喂并继续观察。
3. 提前转入人工复核。

建议卡必须同时显示：依据对象、数据类别、置信度、缺失证据和禁止自动写回说明。默认高亮“提前转入人工复核”，因为它最符合当前未接真实生产写回的治理状态；这只是界面排序，不冒充已经审批的推荐结果。

## 5. 讲解脚本（约 8 分钟）

1. **30 秒：设定场景。** 这是一个合成 RAS 养殖批次，所有运营记录都有 `DEMO-` 前缀。
2. **90 秒：发现异常。** 从溶氧曲线进入 15:00 的 `demo_alert` 读数，展示窗口起点、最低点和恢复段。
3. **2 分钟：沿关系找证据。** 打开同一单元和批次的传感器、投喂、设备工单与健康观察；强调 `not_tested`。
4. **90 秒：解释经营语境。** 展示未承诺订单和未提交捕捞计划，只计算静态计划余量，不预测实际损失。
5. **90 秒：比较处置选项。** 展示 3 个既有选项及置信度，说明缺失证据如何限制结论。
6. **60 秒：人工门控。** 演示“提交复核/创建提案”的入口，但不宣称真实审批或真实写回完成。
7. **30 秒：收尾。** 每个结论可以回到对象 ID、时间戳和来源类别。

## 6. 数据和治理边界

- 运营对象均为 `synthetic_demo`；公开天气、FAO、MESN、NEA 数据只作为外部背景。
- 未提供明确空间/时间设计前，不把公共天气或海洋环境记录自动关联到养殖场或批次。
- `HealthEvent.labResult = not_tested`，不得生成疾病名称或虚构检测结果。
- `HarvestPlan.approvalStatus = not_submitted`，不得展示“已批准”。
- `realWritesEnabled = false` 时，界面只能创建建议或待复核提案，不能描述为已执行。
- AI 输出必须保留对象 ID、数据类别、时间和缺失证据；证据不足时明确拒绝结论。

## 7. 最小实现清单

### 必做

- 清除当前 Workshop 草稿残留的 `FlightTrainingIncidentReport` 对象变量和动作绑定。
- 把 6 个现有指标模板组件绑定到养虾对象变量，而不是平台示例对象。
- 将区块名称固定为“异常雷达”“证据链”“经营影响”“处置与复核”。
- 在页面醒目位置显示“合成演示数据 / 只读建议 / 无真实写回”。
- 保存草稿并在预览模式验证对象数、字段、时间线和所有边界文案。

### 暂不做

- 新建复杂数据管道。
- 把公共天气或 MESN 数据强行关联到养殖场。
- 生成新的疾病诊断、实验室结果、审批记录、实际产量或 FCR 结论。
- 发布到生产或启用真实写回。

## 8. 验收标准

- 页面上不再出现“飞行训练事件报告”或其动作。
- 水质图能显示 6 个溶氧点并突出 15:00 的 `4.6 mg/L`。
- 投喂卡能显示计划 `50 kg`、实际 `44 kg`、缺口 `6 kg` 和最低食欲评分 `2`。
- 健康观察明确显示 `not_tested`。
- 订单/捕捞卡明确显示 `demo_uncommitted` 与 `not_submitted`。
- 所有 AI 文案都能回溯到对象 ID；无依据结论被拒绝。
- 刷新页面后草稿仍存在；预览与编辑器绑定一致。

## 9. 可导入草稿与当前绑定状态

可导入文件：`docs/demos/singapore-aquaculture/ontology-blueprints/lim-shrimp-workshop-demo-draft.json`。

该文件把演示压缩为一页四区，共 8 个对象变量、8 个合成数据源和 11 个组件。它只引用当前项目已存在的养虾对象类型，不包含平台通用示例对象或动作。

截至 2026-08-02，当前有效 Workshop 草稿已经完成项目级对象集绑定并通过刷新核验：

| 对象类型 | Saved ObjectSet | 精确成员数 |
| --- | --- | ---: |
| `WaterQualityReading` | `saved-object-set:9eovwh` | 24 |
| `FeedingEvent` | `saved-object-set:1234yuz` | 4 |
| `EquipmentWorkOrder` | `saved-object-set:84mrj1` | 1 |
| `HealthEvent` | `saved-object-set:10nafvy` | 1 |
| `CustomerOrder` | `saved-object-set:yf8srt` | 1 |
| `HarvestPlan` | `saved-object-set:1deds32` | 1 |
| `ShrimpDecisionCase` | `saved-object-set:449o40` | 1 |
| `ShrimpDecisionOption` | `saved-object-set:fc2j76` | 3 |

当前有效草稿不再包含 `FlightTrainingIncidentReport`。历史旧草稿和空的旧 ObjectSet 仍是治理清理项，但不被当前有效 Workshop 资源引用。`ExternalIntelligenceFinding` 尚未发布或绑定；SFIC 融合先以兼容数据契约和合成快照为边界，不能宣称已经接入真实 SFIC。

## 10. 新加坡 API 治理进展

本项目范围已冻结为新加坡；马来西亚来源不进入当前对象、Map 或演示脚本。API 与文件证据按“统计上下文、农场身份、坐标增强”分层，避免把年度汇总误当成逐场对象。

### 10.1 data.gov.sg REST Data Connection

- 来源：`Singapore licensed farm statistics - data.gov.sg`
- 来源 ID：`data-connection-project-singapore-e57a8d12-source-2258cf1c-179a-4cca-ada2-c46539ba99a8`
- 端点：`https://data.gov.sg/api/action/datastore_search?resource_id=d_ba0b5bd3c9de5570bcdc470a883a86c7`
- 记录路径：`result.records`；主键声明：`DataSeries`
- 已验证：连接测试通过；同步契约已保存；预检覆盖 6 行；正式同步成功物化 6 条镜像记录，检查点状态为就绪。

该来源是新加坡年度本地食物农场统计，适合进入 `LicensedLocalFoodFarmStatistic` 的统计上下文，不足以证明某个具体农场的名称、许可证或坐标。

### 10.2 农场身份与坐标

SFA 持牌陆基/海基名录作为身份/许可证证据层；OneMap geocoding REST API 作为已核验地址的坐标增强层。没有稳定许可证/地址关联、唯一坐标候选或完整证据链时，记录不得晋级为 `AquacultureFarm` Map 点位。

当前 `AquacultureFarm` 仍没有纬度/经度属性，正式 Map 仍以 NEA 两小时天气区域图的 47 个对象为主入口；Gotham 仅作为 Map 选中对象的事态感知解释层。

### 10.3 已发布的 Map/Gotham 感知 Agent

已在 Agent Studio 为本项目发布受治理 Agent：

- 名称：`新加坡养虾事态感知 Agent`
- 资源：`/Projects/Singapore养虾项目/Agents/project-singapore-e57a8d12-runtime-agent-f95156db`
- 工具：`agent.search_platform_context`（搜索平台上下文）
- 范围：只读取当前项目已发布、可见且有来源的对象和平台上下文；不引入马来西亚数据，不直接写回业务对象。
- 输出门禁：必须携带对象 ID、证据来源和检索时间；证据不足、没有对象关联或来源只是天气预报时，明确“无法下结论”。

Map 选中 `NeaTwoHourWeatherForecastArea` 后，Gotham“态势”面板现在能动态选择该 Agent 并执行研判。实测运行返回 4 次平台上下文工具调用、0 个态势来源和 0 个适用动作，并指出天气对象与农场/水质/批次没有关联；这证明主链路已接通，同时保留 fail-closed 边界。

完整契约见：`养殖场/新加坡养殖场API治理与Map接入说明.md`。

# 90 天航运验证计划

起点：2026-07-10

唯一主线：Singapore Port-Call Readiness Graph
暂停范围：金融 AI、AML、零售理财与贸易融资，不占当前资源

## 90 天目标

90 天结束时，不以“完成很多功能”为成功标准，而要回答：

1. 是否有真实 ship agency 或 ship manager 愿意为 port-call readiness/evidence/action layer 付费；
2. 是否能在脱敏历史数据上稳定归并一次 PortCall 的材料并发现缺件、过期、冲突和不可核验事实；
3. 是否能明确区别于 MPA/digitalPORT/OCEANS-X、Navozyme 和现有 agency/fleet/email 产品；
4. 是否能在不替换原系统、不自动提交的条件下显著减少准备时间、返工和可信度风险；
5. 下一步是 paid maritime pilot、继续航运 discovery，还是停止该方向。

## 资源边界

- 100% 产品与客户推进资源投入航运；
- 金融资料只保留，不做主动更新、访谈、demo 或工程任务；
- 不把 Trade Finance Integrity Graph 作为本轮扩展；
- synthetic data 只能用于解释产品，不能证明市场需求或 ROI。

## Phase 0：准备（2026-07-10 至 2026-07-14）

交付：

- 一页 maritime problem statement；
- 不超过 6 张 storyboard：创建 PortCall、材料归并、发现冲突/缺件、ActionProposal、人工批准、导出；
- 一份 30 分钟 ship agency/ship manager 访谈脚本；
- 一份历史材料清单和脱敏模板；
- 一个 synthetic port-call pack，仅用于解释；
- 一张竞品边界表：MPA/digitalPORT/OCEANS-X、Navozyme、PortCall.com、Veson、Sedna；
- 明确“不自动提交、不控制船舶、不替换 system of record”。

## Phase 1：两周航运客户发现（2026-07-15 至 2026-07-31）

### 访谈目标

至少完成 15 次高质量访谈：

| 对象 | 数量 | 核心问题 |
| --- | ---: | --- |
| Ship agency / agency operations | 6 | 材料来源、返工、错误、截止期、现有软件、预算 owner |
| Ship manager / fleet operations | 4 | 证书主数据、船岸协作、当地代理交接、数据边界 |
| Marine service / terminal ecosystem | 2 | 服务订单与 port-call 事件如何协调 |
| MPA/SSA/PIER71/标准或行业专家 | 2 | 平台/API 边界、试点路径、已有方案和重叠风险 |
| Maritime software / integration expert | 1 | Navozyme/Veson/Sedna 等覆盖范围和集成现实 |

### 2026-07-28 Maritime AI Forum

若参与，将其作为本轮客户发现节点：

- 目标：5 个有效运营访谈、2 个后续流程讨论、1 个脱敏数据可得性讨论；
- 只展示一个 port-call readiness workflow，不展示泛平台菜单；
- 现场直接询问为何现有 MPA/agency/maritime SaaS 没有解决问题；
- 记录公司、角色、现有工具、问题频率、人工时间、数据可分享性、owner 和下一步；
- “觉得有趣”不算验证，只有愿意安排流程、数据或 pilot 讨论才进入下一阶段。

### 访谈问题

#### 当前流程

- 从收到 port-call 指令到完成提交，要经过哪些角色和系统？
- 哪些材料来自船方、船东、代理、terminal、service provider 或政府门户？
- 同一字段被重复录入或复制多少次？
- 最常见的缺件、过期、冲突和例外是什么？
- 错误通常何时被发现，造成多少返工、延误或外部风险？

#### 数据与系统

- 当前使用 agency software、fleet system、Veson、Sedna、email、Excel 还是内部平台？
- 30–50 次历史 port calls 中哪些材料可以脱敏？
- 哪些字段不能进入外部云或通用模型？
- 是否已有 OCEANS-X、digitalPORT@SG 或其他 API/导出？
- 谁是正式 system of record，允许什么形式的导出或受控写回？

#### 竞争、采购与成功

- 为什么 digitalPORT、Navozyme 或现有软件没有解决当前问题？
- 跨港口规则与表单差异是否比单一新加坡港自动填表更有价值？
- 谁拥有预算，谁可以批准 shadow pilot？
- 如果只解决一个问题，缺件、冲突、过期、预填或追资料哪项最值钱？
- 哪些指标会支持 paid pilot？
- 安全、PDPA、跨境传输和部署的硬约束是什么？

### 两周硬门槛

只有以下条件全部满足才进入完整构建：

- 1 家设计伙伴愿意提供脱敏历史包；
- 2 家以上确认相同问题高频且严重；
- 获得 2–3 类真实材料和人工基线；
- 有明确 business owner、预算路径与部署/数据约束；
- 能用一句话说明相对 MPA、Navozyme 和现有 agency software 的未解决边界；
- 价值不依赖尚未取得的政府交易 API；
- 设计伙伴接受 shadow mode 和人工批准。

不满足时，暂停构建并继续航运 discovery；不转向金融。

## Phase 2：本体与证据原型（第 3–4 周）

### 交付

- `Vessel / Voyage / PortCall / Document / Certificate / Requirement / Evidence / Conflict / ActionProposal / Approval` 本体 v0；
- IMO/DCSA/MPA 字段映射的版本化记录；
- 邮件、PDF、Excel/CSV 与 API record 摄取；
- vessel/port-call identity resolution；
- 字段级 provenance；
- 人工标注的 10–15 个历史案例测试集。

### 退出条件

- 同一次 PortCall 的材料能稳定归并；
- 每个抽取字段能回到原文或 API record；
- 身份冲突、时间变化和文档版本不会被静默覆盖；
- 设计伙伴认可对象、关系和状态词汇；
- 不依赖生产政府 API 也能完成历史验证。

## Phase 3：Readiness 与 Action 闭环（第 5–8 周）

### 交付

- requirement applicability、effective time 和 deadline；
- `missing / expired / conflicting / unverifiable` 检测；
- readiness dashboard；
- action queue：请求材料、确认字段、替换过期证书、预填；
- `ActionProposal → PolicyGate → human approval → export`；
- audit timeline 和 evidence package；
- 禁止自动最终提交的硬门槛。

### 质量门槛

- 在人工标注集上分别报告每类错误，不只报总体 accuracy；
- 100% 建议和预填字段有可访问来源；
- 低置信度、冲突和无来源字段默认进入 review；
- 任何导出都带规则、数据和审批快照；
- 客户能从 audit 中解释“当时为什么认为 ready”；
- 不因追求自动化率降低安全边界。

## Phase 4：历史盲测与 Shadow Pilot（第 9–10 周）

### 设计

- 用未参与开发的历史 port calls 做 blind test；
- 再选择少量当前 port calls 做只读 shadow run；
- 系统不写入正式门户，不向外部发送；
- 人工流程照常运行，系统结果事后对比；
- 所有错误按来源、严重性、是否被人发现和修正成本分类。

### 指标

| 指标 | 定义 |
| --- | --- |
| Prep time | 从材料进入到人工判断可提交的有效工作时间 |
| Re-key count | 同一字段的重复录入/复制次数 |
| Missing/expired/conflict recall | 人工确认的关键问题中系统发现比例 |
| Prefill precision | 选定字段经人工核验后的正确比例 |
| Evidence coverage | 建议和字段具有可访问来源的比例 |
| Review burden | 系统新增的无效 review 数量和人工时间 |
| Resolution time | 从发现问题到补齐/确认的时间 |
| Trust failures | 无来源、错误归并、静默覆盖、错误 ready 等严重事件 |

阈值由设计伙伴人工基线校准；团队自造样本只验证功能，不宣称 ROI。

## Phase 5：第 11–12 周商业决定

### Go

进入 paid maritime pilot 的条件：

- 至少一个真实业务 owner 给出书面继续意向和 pilot 范围；
- 准备时间或返工明显改善，并可换算为人员、延误或风险价值；
- 缺件/冲突召回和预填 precision 达到双方约定阈值；
- 100% 对外字段与建议可追溯，100% 外发/提交保留人工批准；
- 没有未缓解的严重 trust failure；
- 部署、数据和审批边界可执行；
- 客户愿意扩大历史样本或进入受控生产集成；
- 与现有系统的边界依然清晰。

### Continue discovery

如果痛点成立，但数据、接口或部署尚未打通：

- 保持一个船型、一个业务线和 2–3 类材料；
- 只补阻塞 paid pilot 的一个集成；
- 不扩展到排放、航线、全港孪生或贸易融资。

### No-Go

以下任一情况出现，应停止或重新定义航运产品化：

- 没有公司愿意提供脱敏材料；
- 问题频率低或现有 MPA/商业系统已充分解决；
- 无法说明相对 Navozyme/agency software 的独特价值；
- 没有预算 owner；
- 只有取得受控政府 API 后才能产生价值；
- 用户要求一开始就做自动提交或安全关键动作；
- 无法达到字段级可追溯与稳定 identity resolution；
- 发生未缓解的错误 ready、审批绕过或证据缺失。

No-Go 后暂停，不自动启动金融产品。

## 金融资料暂停规则

- 保留现有金融研究文档和官方资料；
- 本 90 天内不安排金融访谈、outreach、demo、原型、连接器或工程任务；
- 不跟踪金融竞品或资助作为例行交付；
- 只有未来明确重新立项时，才单独刷新法规、市场和 Go/No-Go。

## 研究与资料更新规则

- 所有航运事实记录来源标题、发布/更新日期、访问日期和 URL；
- 本地 PDF 记录 SHA-256；
- API catalogue 可见不等于生产数据可访问；
- Smart Port Challenge 2026 是创新挑战，不写成政府采购；
- PIER71 2026 已截止，不能写成当前开放申请；
- 关键项目、论坛、资助和 API 状态在对外使用前重新核验。

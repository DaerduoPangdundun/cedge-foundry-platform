# 航运唯一主线：Singapore Port-Call Readiness Graph

研究日期：2026-07-10

当前定位：新加坡市场唯一产品主线；先通过客户、竞争差异和数据门槛，再进入完整 MVP。

## 一句话产品定义

面向新加坡 ship agency 或 ship manager，把一次靠港所需的船舶、航次、证书、申报、截止期、规则、证据和人工行动组织成一个可审计的 readiness graph，在人员提交材料前发现缺件、过期和字段冲突。

第一版的价值不是“AI 会填表”，而是：

- 知道这些材料属于哪一艘船、哪一次靠港和哪个规则版本；
- 知道每个字段来自哪里，是否与其他来源冲突；
- 知道还有什么缺口、谁应处理、何时到期；
- 知道哪些动作可以自动准备，哪些必须由人批准；
- 能重放当时使用的材料、规则、模型、修正和审批记录。

## 为什么选择这一切口

### 需求被官方直接点名

MPA/NUS 的 Smart Port Challenge 2026 在 20 个问题中明确提出：利用 AI 自动生成和提交 port-call documentation，减少船员和船舶代理的重复行政工作。

这证明它是官方认可的产业问题，但不代表已经发布 GeBIZ Tender/RFP、承诺采购，或该市场仍无人解决。2026 挑战赛申请已截止，入选团队和实际试点必须按后续官方结果另行核验。

MPA 与 SSA 的 2026 AI 合作又将 ship agency、ship management、chartering、shipping operations 和 bunkering 列为采用重点，并计划组织用例、方案商和企业试点。

### 语义骨架可复用

- IMO Maritime Single Window 自 2024-01-01 起成为成员国港口电子信息交换的要求；IMO Compendium 提供数据集和 reference model。
- DCSA Port Call 2.0 提供 carrier、port、terminal、service provider 之间的事件、时间和服务协作模型。
- 新加坡已有 digitalPORT@SG 作为 Maritime Single Window/JIT 平台；产品应连接或导出给它，而不是重造政府门户。
- OCEANS-X 提供船舶、到离港、port clearance、天气和统计等可信海事数据目录。
- Maritime Digital Twin 提供实时/历史港口数据、回放、模拟和合作入口。

### 适合在低风险边界内验证

MVP 可以使用公开数据、合成材料和客户脱敏历史包，在 shadow mode 中运行。它不需要控制船舶、不调度泊位，也不需要第一天就获得 government transaction API。

## 目标客户与买方

首个设计伙伴只选一个业务边界：

1. **Ship agency**：优先。日常处理多个船东、船舶和 port calls，重复收集/核对材料的痛点集中；
2. **Ship manager**：次选。掌握船舶证书和船方材料，但靠港提交可能由当地代理执行；
3. Marine service provider：适合作为第二个对象关系伙伴，不作为第一买方；
4. MPA/PSA/terminal：不是首单前置，政府/港口采购周期会拖慢验证。

可能的预算 owner：Operations Director、Agency Manager、Fleet/Marine Operations、Digital Transformation 或 COO Office。

## MVP 范围

### 输入

- 一家公司、一个租户；
- 一种船型或一个稳定业务线；
- 30–50 次脱敏历史 port calls；
- 船舶主数据、证书包、相关邮件和附件；
- 2–3 类高频材料，不追求一次覆盖全部表单；
- OCEANS-X 可获得的公共/授权数据；
- 对应的 MPA/IMO/DCSA 规则和字段定义。

### 输出

- 单次 port call 的 readiness 状态：`draft / collecting / needs-review / blocked / ready / exported`；
- 缺件、过期、字段冲突和时间风险；
- 每项 obligation 的证据覆盖与来源；
- 预填的 submission package 或结构化导出；
- 向船方、代理或服务商索取资料的 action queue；
- 人工修正、批准和审计记录；
- 历史 blind test 报告和 ROI 基线。

### 明确不做

- 不自动向 digitalPORT@SG 最终提交；
- 不代表合规人员作最终法律/监管判断；
- 不控制引航、拖轮、泊位、船舶或安全关键设备；
- 不替换客户现有 agency/fleet/email/ERP 系统；
- 不承诺 OCEANS-X 目录中的所有数据都可以无条件调用；
- 不从航线优化、实时风险预测、排放核证或全港数字孪生开局。

## 本体 v0

### 核心对象

```text
Organisation
  ├─ Authority
  ├─ ShippingCompany
  ├─ ShipAgent
  ├─ Terminal
  └─ MarineServiceProvider

Asset
  ├─ Vessel
  ├─ Berth
  ├─ Anchorage
  └─ ServiceCraft

Operation
  ├─ Voyage
  ├─ PortCall
  ├─ ServiceRequest
  └─ SubmissionPackage

Document
  ├─ Certificate
  ├─ Declaration
  ├─ Notice
  └─ SupportingDocument

Governance
  ├─ RuleSet
  ├─ Requirement
  ├─ Obligation
  ├─ Deadline
  └─ ApprovalPolicy

Evidence
  ├─ SourceDocument
  ├─ APIRecord
  ├─ ExtractedClaim
  └─ HumanAssertion

ValueObject
  ├─ FieldValue
  ├─ TimeInterval
  └─ TimeWindow

Execution
  ├─ Conflict
  ├─ Risk
  ├─ ActionProposal
  ├─ Approval
  └─ AuditEvent
```

### 关键关系

```text
Vessel PERFORMS Voyage
Voyage HAS PortCall
PortCall REPRESENTED_BY ShipAgent
PortCall REQUIRES Obligation
Obligation SATISFIED_BY Document
Certificate ISSUED_BY Organisation
Certificate VALID_DURING TimeInterval
FieldValue DERIVED_FROM Evidence
FieldValue CONFLICTS_WITH FieldValue
Conflict BLOCKS SubmissionPackage
ActionProposal RESOLVES Conflict
ActionProposal REQUIRES ApprovalPolicy
Approval APPROVES ActionProposal
ServiceRequest SCHEDULED_FOR TimeWindow
ServiceRequest PROVIDED_BY MarineServiceProvider
Document SUPERSEDES Document
```

### 一等语义

- IMO number、MMSI、call sign、vessel name 的身份解析和历史变更；
- estimated/requested/planned/actual 时间及其版本；
- 规则与表单版本、生效日期和适用条件；
- 证书有效期、签发方、覆盖船舶和替代版本；
- 字段级 evidence lineage 与置信度；
- `missing / conflicting / expired / unverifiable / manually-confirmed` 等状态；
- 租户、角色、对象和字段级权限；
- 人工批准点及批准时看到的输入快照；
- 可重放的 audit trail。

## 参考运行流程

```text
1. 创建或识别 PortCall
2. 关联 Vessel / Voyage / Agent / Terminal
3. 摄取邮件、PDF、Excel、CSV 和 API 记录
4. 解析并归并 Certificate / Declaration / FieldValue
5. 根据目的港、船型、时点和规则版本产生 Obligations
6. 对每项 Obligation 检查证据、有效期、冲突和 deadline
7. Agent 生成 ActionProposal：补资料、修正、预填、请求确认
8. PolicyGate 决定 auto-prepare / needs-review / blocked
9. 人员修正并批准
10. 导出 submission package；首期不自动提交
11. 保存字段来源、规则、模型、人工修正、审批和输出哈希
```

## 8–12 周实施建议

第 1–2 周先执行文末 Go/No-Go；门槛通过后才进入第 3–12 周构建。

| 周次 | 目标 | 必须交付的证据 |
| --- | --- | --- |
| 1–2 | 设计伙伴、范围、人工基线、本体 v0 | 脱敏历史包、现有流程图、2–3 类材料、owner |
| 3–4 | 摄取与身份解析 | Vessel/PortCall 归并、来源保留、可复现样本 |
| 5–6 | 规则、时效、缺件与冲突 | 人工标注测试集、规则版本、错误分类 |
| 7–8 | readiness UI、action queue、审批与导出 | 一个端到端可审计流程 |
| 9–10 | 历史 blind test / shadow pilot | 与人工结果对比、失败案例、无生产影响证明 |
| 11–12 | ROI 与下一阶段决定 | 时间/返工/漏项指标、部署要求、付费意愿 |

### MVP 目标值

以下是待验证目标，不是当前绩效声明：

- 材料准备中位时间下降至少 50%；
- 关键缺件、过期和冲突召回率至少 90%；
- 选定字段自动预填经人工核验后的 precision 至少 98%；
- 100% 对外建议和预填字段可追溯到文档、API、规则或人工输入；
- 100% 外发与提交动作保留人工批准；
- 发生错误时能重放使用的输入、规则版本、模型/提示版本和人工修正。

指标必须先在设计伙伴的历史人工流程上建立 baseline，不能用团队自造样本证明 ROI。

## 数据与标准策略

```text
IMO Compendium / FAL
        +
DCSA Port Call 2.0 / eBL / Track & Trace
        +
MPA digitalPORT@SG / OCEANS-X / Singapore requirements
        ↓
Canonical Maritime Ontology
        ↓
Customer mappings, extensions and private rules
```

原则：

- 复用 IMO/DCSA/UN/CEFACT 的身份、事件和数据定义，不自创封闭词表；
- OCEANS-X 是可信数据入口，不是客户内部事实的替代；
- digitalPORT@SG 是正式门户/系统边界，MVP 只做结构化导出和人工确认；
- SGTraDex 与 TradeTrust 是后续贸易数据轨道，不是公开训练数据；
- 客户邮件和文档中的事实必须保留原始位置与解析版本；
- 外部标准升级通过 mapping version 迁移，不能直接重写历史记录。

## 竞争与差异化

已有产品/基础设施已经覆盖了相邻层，部分与原切口直接重合：

- MPA：digitalPORT@SG、OCEANS-X、MDT、DocuMind、DocuMatch，以及正在推进的 AI-enabled port clearance；
- Navozyme NMap：连接 vessel、ship agent、port authority 与 Maritime Single Window/Port Community System，并声明提供合规和数据质量检查，是最直接的商业对标；
- PortCall.com PortClear：覆盖 Maritime Single Window 与 FAL 文档上传自动化，是新加坡以外的直接相邻产品；
- Veson：商业航运系统与 contextual AI；
- Sedna：海事邮件与 AI 工作流；
- Portchain/Awake.AI：港口协同与 berth planning；
- DNV Veracity：数据、核证和应用生态；
- ZeroNorth：航次、燃油、排放和性能优化。

因此“需求存在”不能证明“市场空白存在”。本产品不能靠“也能 OCR、摘要、聊天”区分；以下差异仍只是待客户验证的假设：

- 跨邮件、文档、主数据、API 和服务订单识别同一次 port call；
- 把 requirement、deadline、evidence、conflict 和 action 放进同一 graph；
- 任何字段和建议都有 provenance；
- AI 只在最小权限和显式人审点内工作；
- 不替换 system of record，降低上线阻力；
- policy/action/evidence 内核保持行业可扩展，但当前只按航运需求验收，不并行推进金融。

## 风险与防线

| 风险 | 早期信号 | 防线 |
| --- | --- | --- |
| 没有真实数据 | 伙伴只愿看 demo，不提供脱敏历史包 | 两周即设 Go/No-Go，不用假数据继续扩建 |
| 只是 OCR/RAG | 用户只评价摘要好不好 | 以冲突、时效、证据和 action 闭环验收 |
| 与 MPA/现有 SaaS 重叠 | 被问为何不用 digitalPORT/Navozyme/Sedna/Veson | 明确做跨系统 readiness/control layer |
| 高估 API 开放度 | 目录可见但无法订阅交易接口 | 公开/样例/客户导出先行，API 逐个验证 |
| 错误申报责任 | 用户要求自动提交 | 首期禁止自动提交，保留人审与输出快照 |
| 商业敏感/PDPA | 包含船期、租约、crew/passenger 信息 | 最小采集、字段权限、租户隔离、私有部署 |
| 语义和规则漂移 | 表单或规则变化后历史结果不可解释 | mapping/rule 有版本和有效时间 |
| Pilot trap | demo 通过但无预算/部署 owner | 第 1 周就记录预算、部署和成功指标 |
| 买方碎片化 | 代理、船东、港口互相等待 | 第一买方只选 ship agency 或 ship manager |

## 当前最直接的市场动作

MPA 支持、SSA 主办/协作的 Maritime AI Forum 将于 **2026-07-28 08:30–13:00** 举行。论坛聚集技术提供方、海事企业和政策方；若参与，将它作为航运主线客户发现节点：

- 准备一页 problem statement 与 6 张以内 demo storyboard；
- 争取 5 个运营访谈、2 个后续讨论和 1 个脱敏数据可得性讨论；
- 只讲“发现缺件/冲突、可追溯、人工批准”，不讲全行业平台；
- 现场确认港口文档问题是否由代理、船管还是船方承担；
- 问清哪些材料可脱敏用于历史 blind test。

Smart Port Challenge 2026 已于 2026-06-15 截止，不能把本届申请写成当前下一步。后续可联系 PIER71 生态伙伴、关注下一届，或在满足新加坡注册等条件后研究 MINT-STARTUP 路径。

## 两周 Go/No-Go

只有同时满足以下条件才进入完整 MVP：

- 至少 1 家企业愿意提供脱敏历史 port-call 案例；
- 至少 2 家企业确认缺件、过期、字段冲突是高频问题；
- 获得 2–3 类真实材料和人工处理基线；
- 能用一句话说明相对 MPA、Navozyme 和现有 agency software 的未解决边界；
- 找到拥有预算或签 pilot 权限的 owner；
- 确认数据部署、跨境传输和外部模型边界；
- 用户接受 shadow mode 与人工批准。

若不满足，暂停产品构建，保留本体草案并继续客户发现。

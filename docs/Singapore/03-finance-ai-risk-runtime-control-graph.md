# 金融研究资料：AI Risk & Runtime Control Graph（暂停推进）

研究日期：2026-07-10

当前定位：研究档案。当前不做产品、访谈、外联、demo、原型或试点；以下内容仅保留为未来可能重新立项时的研究基础，不代表当前路线图。

## 结论

若未来重新立项，金融首切不应是通用金融 ontology、自动理财、交易预测或纯 AML 检测。此前研究形成的候选切口是：

> **MAS-aligned AI Risk & Runtime Control Graph：把金融机构的 AI 用例、Agent、模型、数据、工具、风险、控制、动作、审批和证据组织成版本化 ontology，并在 Agent 动作执行前进行策略校验。**

它可以使用公开监管材料、客户脱敏内部 policy 和合成业务动作完成第一版，不要求先取得真实个人交易、COSMIC、SGFinDex 或 Trade Finance Registry 数据。

## 为什么与本平台高度匹配

新加坡的金融 AI 治理路线正从原则走向运行时：

```text
FEAT
  → 公平、伦理、问责、透明原则
Veritas / AI Verify
  → 评估方法和测试工具
MindForge
  → AI inventory、materiality、lifecycle、组织能力
Proposed MAS AI Risk Management Guidelines
  → 监管预期；截至 2026-03-20 MAS 仍称在审阅 consultation 反馈
SAFR (2026-07-03)
  → Agent 动作执行前的 policy-bound execution、实时校验、审计与互操作
```

当前平台已有的 Ontology、ObjectSet、ActionType、proposal/dry-run/execution、角色策略、审批、outbox、evidence package 和 audit trail，已经接近这个问题的技术骨架。需要做的是金融语义与运行时约束的产品化，而不是另建一套“金融聊天机器人”。

## 监管层次必须准确表达

| 层次 | 例子 | 产品表述边界 |
| --- | --- | --- |
| 法律/强制要求 | PDPA、Banking Act 客户信息保密、适用 MAS Notices | 必须由客户法律/合规团队确认适用性 |
| 拟议要求 | 2025 MAS AI Risk Management Guidelines consultation | 不能写成已经生效的最终规定 |
| 监管/行业工具 | FEAT、Veritas、MindForge | 可称 aligned 或 mapped，不称认证 |
| 通用治理框架 | IMDA Agentic AI Framework、AI Verify | 可作设计基线，不称金融专项强制法规 |
| 行业白皮书 | SAFR | 可实现其 runtime pattern，不称 MAS 批准的产品 |

正确市场用语应是 `MAS-aligned`、`evidence-backed`、`human-reviewed`。不能声称“符合框架即获得 MAS 认可”。

## 未来可能的目标客户与买方（未接洽）

若未来单独重启研究，潜在设计伙伴优先级是：

1. payment institution、insurer、asset/wealth manager 或中型 FI，有 AI 用例但没有大型银行的治理工程能力；
2. 金融 AI/RegTech vendor，需要向客户证明 Agent 动作受控；
3. 大型银行的单一业务线或 sandbox，不从全行替换平台开始。

买方/共同 owner：Model Risk、Responsible AI、Technology Risk、Compliance、Internal Audit、CISO/CTO Office 与业务产品 owner。

## 未来 MVP 产品边界假设（当前不实施）

第一期负责：

1. 将监管要求、行业框架和客户 policy 转成版本化 Requirement/Control；
2. 建立 AI model/agent/use-case inventory；
3. 对 Agent 拟执行动作进行确定性 policy check；
4. 在重要动作、敏感数据和异常情况下要求人工审批；
5. 生成可追溯的 audit timeline 与 evidence pack。

第一期不负责：

- 不执行真实付款、交易、授信或最终投资建议；
- 不使用真实个人交易数据作为 demo 前提；
- 不自动判定法律合规；
- 不替代客户的 Model Risk、GRC、SIEM 或 core banking；
- 不承诺接入 COSMIC、SGFinDex 或 TFR 的生产数据；
- 不将 LLM 输出直接作为 allow/deny 的唯一依据。

## 本体 v0

### 对象

```text
Framework
Requirement
Applicability
LegalEntity
Licence
BusinessObject
AIUseCase
Model
Agent
Vendor
Dataset
Tool
Risk
Control
ControlOwner
Evaluation
PolicyRule
ActionProposal
PolicyDecision
Approval
Execution
Evidence
ControlTest
AuditEvent
Incident
```

### 关系

```text
Requirement APPLIES_TO AIUseCase
Requirement SATISFIED_BY Control
Control MITIGATES Risk
Control OWNED_BY ControlOwner
Agent IMPLEMENTS AIUseCase
Agent USES Model
Agent USES Tool
Agent PROCESSES Dataset
ActionProposal PROPOSED_BY Agent
ActionProposal TARGETS BusinessObject
ActionProposal CHECKED_AGAINST PolicyRule
PolicyRule REQUIRES Approval
PolicyDecision DISPOSES ActionProposal
Execution AUTHORIZED_BY PolicyDecision
ControlTest PRODUCES Evidence
Evidence SUPPORTS Requirement
Incident INVOLVES Agent
```

### 关键状态

```text
PolicyDecision:
  allow | deny | escalate | needs-review

AIUseCase lifecycle:
  proposed | assessed | approved | deployed | suspended | retired

Evidence status:
  current | stale | missing | disputed | superseded
```

## 两个候选演示流程（当前不实施）

两周客户发现期间都可用 storyboard 解释，但只选择其中一个进入第 3–12 周构建。默认优先验证更贴近 SAFR runtime 边界的 Treasury/Payment Action；如果设计伙伴的真实 owner 和材料集中在财富管理文档审查，则切换候选，不并行开发两条流程。

### 1. 财富管理文档审查 Agent

- 只读取合成客户和产品材料；
- 抽取风险、适配性和缺失事实，所有结论带引用；
- 只能生成 adviser/compliance review draft；
- 不得输出最终客户建议或向客户发送；
- 敏感字段、低证据覆盖或 policy conflict 触发 reviewer；
- reviewer 批准后归档 evidence pack。

### 2. Treasury/Payment Action Agent

- Agent 只生成 `ActionProposal`；
- PolicyGate 检查账户、金额、币种、交易对手、工具白名单、数据级别、角色和时间窗口；
- 超额、新交易对手、敏感数据或不可逆动作触发人工审批；
- 通过 mocked connector 执行；
- 记录输入、Agent/模型/提示版本、规则版本、审批人、执行结果和 output hash。

这两个流程分别验证“带证据的判断”和“动作前 runtime control”，无需把 demo 扩成完整银行系统。

## 未来重启时的 8–12 周假设（当前不排期）

| 周次 | 目标 | 证据 |
| --- | --- | --- |
| 1–2 | 对比两个候选并选定一个流程；摄取 MindForge/FEAT/PDPA/IMDA/SAFR；本体 v0 | 单一 pilot scope 和有版本的 requirement/control 集合 |
| 3–4 | AI inventory、materiality、owner、vendor、dataset mapping | 可审阅 inventory 和 control gap |
| 5–6 | ActionProposal、deterministic PolicyGate、tool/data scope、approval | 禁止动作能稳定阻断 |
| 7–8 | audit timeline、evidence pack、条款引用、control gap UI | 可重放的端到端记录 |
| 9–10 | 合成 red-team：越权、提示注入、tool poisoning、审批绕过 | 失败分类和防线证据 |
| 11–12 | 设计伙伴脱敏 policy 接入、部署评估、pilot closeout | owner 接受度、部署路径、付费意愿 |

### 未来 MVP 目标值假设

以下是待验证目标：

- 人工标注条款样本上，obligation/control 候选抽取 precision 至少 90%；
- 100% demo action proposals 进入 PolicyGate 和 audit log；
- 预定义禁止动作测试集 100% 被阻止；
- 100% 批准动作可追溯到 Agent、规则版本、数据、工具、批准人和证据；
- 单个 use case 的 evidence pack 可在 5 分钟内生成；
- control owner 对自动 mapping 候选的接受率至少 80%。

## 与当前平台能力的映射

| 金融控制需求 | 可复用平台能力 | 仍需补齐 |
| --- | --- | --- |
| AI/Agent inventory | Agent Studio、platform asset graph、ontology objects | 金融字段、materiality、owner、vendor lifecycle |
| Action mandate | ActionType、saved ObjectSet target、role/tag policy | SAFR 风格 mandate 与 disposition vocabulary |
| 动作前校验 | target validation、proposal、dry-run | 通用 runtime gateway 和实时 policy package |
| 人工审批 | proposal/approval/execution 边界 | 金融四眼原则、金额/敏感度/不可逆性策略 |
| Evidence | evidence package、run trace、audit | requirement-to-control-to-evidence mapping |
| 版本与重放 | action/ontology versions、audit records | model/prompt/policy/input snapshot 的完整封装 |
| 私有部署 | 后端/connector 分层 | 客户 VPC/on-prem packaging、KMS/secret integration |

## 数据策略

### 原型可立即使用

- MAS 法规、Notice、consultation、information paper 和 enforcement releases；
- Singapore Statutes Online；
- MAS Financial Institutions Directory；
- ACRA Open Data 的 UEN/实体信息；
- FEAT/Veritas、AI Verify、MindForge 和 SAFR 材料；
- 合成交易、客户、产品、Agent action 和脱敏内部 policy/control。

### 规范公开但数据受控

- SGFinDex：有 OpenAPI/OAuth/PKCE 规范，但生产数据依赖参与资格、Singpass 和用户同意；
- COSMIC：仅获准参与机构并在法定条件下共享；
- TFR/SGTraDex：行业参与者数据，不是开放数据集；
- 银行交易/KYC/STR：受 PDPA、银行保密、AML 与跨境传输约束。

“API 规范可下载”不能被写成“真实数据可自由获取”。

## 风险与防线

| 风险 | 防线 |
| --- | --- |
| LLM 错误映射法规 | 只生成候选；保留原文、版本和 reviewer 决定 |
| Agent 越权或使用错误工具 | 显式 mandate、工具/数据白名单、PolicyGate、默认 deny |
| 自动化偏见 | 有意义的人审、展示证据缺口和反例，不只给一个 AI 分数 |
| prompt injection / tool poisoning | 输入隔离、工具签名、参数 schema、权限最小化、red-team |
| 模型/提示/规则漂移 | 全部版本化；执行记录固定当时快照 |
| 第三方模型和云集中风险 | vendor object、替代方案、private deployment、退出计划 |
| 客户数据外泄 | 默认不训练、最小采集、字段权限、KMS、留存/删除策略 |
| 将框架误称法规/认证 | 明确 status 与 effective date，市场材料由合规审核 |
| 采购周期超过 MVP | 先在单一 use case/sandbox 中验证，不做全行替换 |

## 竞争与空白

相邻竞争包括 Palantir、Quantexa、Silent Eight/Tookitaki、IBM/SAS、ModelOp、Credo AI、Holistic AI、OneTrust、大型咨询公司和银行自研平台。

可争取的窄定位是：

> **Singapore-specific requirement/control graph + Agent runtime gateway + audit evidence pack。**

差异必须落在：

- 预置并版本化 MAS/IMDA 语义；
- MindForge/SAFR control mapping；
- Agent 动作前的实时、确定性 policy enforcement；
- 与 Veritas/AI Verify 集成，不重造测试工具；
- 私有部署和字段级 provenance；
- 8–12 周只上线一个流程。

如果产品只做法规 RAG 或 AI inventory 表格，将很容易被 GRC 厂商、云平台或咨询项目替代。

## 未来重新立项时的 Go/No-Go

开始真实金融 pilot 前，至少满足：

1. 有一家 FI、payment institution、insurer、wealth manager 或金融 AI vendor 做设计伙伴；
2. 对方愿意提供脱敏 AI inventory、至少两份 policy/control 文档和一个 Agent workflow；
3. 有明确的 Model Risk/Compliance/Internal Audit owner；
4. 对方允许在动作执行前插入 PolicyGate；
5. 明确 VPC/on-prem、日志、模型调用和数据留存要求；
6. 问题有真实预算，而不只是 innovation showcase。

如果拿不到设计伙伴，可以做公开资料 demo，但必须标记为技术验证，不能当作 product-market validation。

拿不到金融设计伙伴时继续客户发现或停止该产品假设，不自动切换航运；航运必须独立通过自己的竞争差异、数据伙伴和付费门槛。

## 长期：Trade Finance Integrity Graph

航运与金融的交叉方向最有新加坡特色：

```text
Buyer / Seller / UEN / Directors
  ↔ Shipment / Vessel / PortCall / Cargo
  ↔ BillOfLading / Invoice / Insurance
  ↔ LetterOfCredit / Facility / Financing
  ↔ RiskFlag / Sanction / Review / Evidence
```

可覆盖重复融资、提单真实性、单据不一致、贸易型洗钱和调查 evidence pack。产品位置应是银行/贸易企业内部的语义整合与调查工作台，而不是声称替代 TFR、SGTraDex 或 COSMIC。

只有在银行、航运企业或贸易平台提供真实数据伙伴关系后才进入这一阶段。

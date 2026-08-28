# 行业选择：只推进航运，金融暂停

研究日期：2026-07-10
当前决策：航运是唯一产品主线；金融只保留研究资料，不进入当前路线图

## 决策摘要

新加坡首个产品只推进：

> **Singapore Port-Call Readiness Graph：将一次靠港涉及的船舶、航次、规则、文档、证据、时间、冲突和人工行动组织成可审计的 operational graph。**

金融 AI Risk & Runtime Control Graph、AML、零售理财和 Trade Finance Integrity Graph 均不作为当前产品、副线或资源项。已有金融材料继续保存在目录中，供未来独立决策时复用，但现在不做外联、原型、演示或试点。

## 官方需求的准确属性

MPA 与 NUS Enterprise 在 Smart Port Challenge 2026 中正式提出：利用 AI 自动生成和提交 port-call documentation，减少船员和船舶代理的重复行政工作。PIER71 表示挑战题来自对大量海事企业真实问题的梳理，因此这证明了产业痛点真实。

但必须同时写清：

```text
官方产业问题 ≠ GeBIZ Tender/RFP ≠ 政府承诺采购 ≠ 市场无人解决
```

Smart Port Challenge 是创新挑战、加速、客户发现和潜在试点入口；2026 年申请已经截止。当前产品不能以“等待 MPA 采购”为商业计划。

## 为什么仍选择航运

### 1. 问题具体且工作流可观察

ship agency 和 ship manager 日常面对船舶主数据、证书、邮件、附件、申报要求、截止期和多方交接。缺件、过期、字段冲突、重复录入和补资料都能被观察、计时和回放，适合建立人工基线并做 shadow pilot。

### 2. 本体是运行时结构，不是行业词表

本体直接参与：

```text
Vessel / Voyage / PortCall identity
  → applicable Requirement and Deadline
  → Document / Certificate / FieldValue / Evidence
  → missing / expired / conflicting / unverifiable
  → ActionProposal
  → PolicyGate and human approval
  → structured export
  → audit replay
```

这与 Foundry Platform 已有的 Data Connection、Ontology、ObjectSet、ActionType、Agent、proposal/dry-run/execution、权限、证据和审计边界相符。

### 3. 可以在低风险边界验证

第一版可以从一家企业、一个业务边界、2–3 类高频材料和 30–50 次脱敏历史 port calls 开始。系统只读运行，不控制船舶、泊位或安全关键设备，也不自动向政府门户最终提交。

### 4. 买方相对明确

第一买方只选 ship agency 或 ship manager。可能的 owner 是 Agency Operations、Fleet/Marine Operations、Digital Transformation 或 COO Office。MPA、PSA、terminal 和政府采购不是首单前置。

## 必须正视的竞争事实

该方向不是空白市场：

- MPA 已有 digitalPORT@SG、OCEANS-X、Maritime Digital Twin、DocuMind、DocuMatch，并正在推进 AI-enabled port clearance；
- Navozyme NMap 已覆盖 vessel、ship agent、port authority、Maritime Single Window/Port Community System 连接，并声明提供合规和数据质量检查；
- PortCall.com PortClear 覆盖 Maritime Single Window 与 FAL 文档上传自动化；
- Veson、Sedna 等已经占据航运系统、邮件和 AI 工作流入口。

因此不做：

- 新加坡港口门户替代品；
- 单纯 OCR、邮件摘要或自动填表；
- 依赖尚未获得的政府交易 API 才能成立的产品；
- 一开始就自动提交或作最终监管判断。

待验证的差异化只有一个：

> **在客户侧、提交前，跨港口和跨系统组织规则、证据、缺口、冲突、例外、责任与人工行动；新加坡正式提交边界仍然是 OCEANS-X/digitalPORT@SG。**

这仍是假设。只有真实客户能够说明现有产品没有解决、愿意提供数据并为改进付费，差异化才成立。

## 产品边界

### 第一阶段负责

1. 归并 Vessel、Voyage、PortCall、Document、Certificate 和相关邮件/API 记录；
2. 根据目的港、船型、时点和规则版本生成适用 Requirement/Obligation；
3. 发现 `missing / expired / conflicting / unverifiable`；
4. 为每个字段、判断和建议保留 provenance；
5. 生成补资料、确认字段、替换证书和预填的 ActionProposal；
6. 经 PolicyGate 和人工批准后导出 submission package；
7. 保存输入、规则、模型/提示、人工修正、审批和输出哈希。

### 第一阶段不负责

- 不自动最终提交；
- 不代表合规人员作法律或监管结论；
- 不替换 agency/fleet/email/ERP system of record；
- 不做航线优化、ETA、碰撞预测、排放核证或全港数字孪生；
- 不接金融、AML、贸易融资或零售理财产品范围。

## 共同设计原则

- 本体、映射和规则版本化，并记录 effective time；
- 字段级 evidence lineage，任何抽取都可回到原文/API record；
- LLM 只负责抽取、候选匹配和解释，最终允许/阻断由显式规则和人审决定；
- 客户原系统仍是 system of record，平台只做 semantic/action/control layer；
- 默认 shadow mode，外发和提交必须保留人工批准；
- 支持租户/对象/字段权限和 private deployment；
- 不能用 synthetic data 证明市场需求或 ROI。

## 航运两周决策门

只有以下条件全部满足才进入完整 MVP：

1. 至少一家 ship agency 或 ship manager 愿意提供脱敏历史案例；
2. 至少两家公司确认同一类缺件、过期、字段冲突或补资料问题高频且严重；
3. 获得 2–3 类真实材料和人工处理基线；
4. 找到明确的业务 owner、预算路径和部署/数据约束；
5. 能用一句话说明相对 MPA、Navozyme 和现有 agency software 的未解决边界；
6. 价值不依赖尚未获得的政府交易 API；
7. 设计伙伴接受 shadow mode 和人工批准。

不满足时，暂停构建并继续航运 discovery；当前决策明确不因此转向金融。

## 金融资料的暂停规则

- 保留 [金融研究文档](03-finance-ai-risk-runtime-control-graph.md) 和本地官方资料；
- 不安排金融访谈、outreach、demo、原型或工程任务；
- 不把金融列为 Phase 2、备选 pivot 或共享资源项；
- 只有用户未来明确重新立项，或出现带数据、owner 和预算的主动设计伙伴时，才重新评估；
- 重新评估时必须独立做 Go/No-Go，不能消耗当前航运计划资源。

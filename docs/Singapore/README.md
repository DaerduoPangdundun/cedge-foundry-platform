# Singapore：本体化 AI 系统落地讨论

状态：探索中的产品讨论，不代表已经批准的产品承诺

研究基线：2026-07-10
当前决策：航运是唯一产品主线；金融仅保留为暂停推进的研究资料

## 当前结论

**新加坡落地只推进航运，第一切口为 `Singapore Port-Call Readiness Graph`。金融 AI Risk & Runtime Control、贸易融资等内容保留在资料库中，但当前不做客户推进、原型、排期或资源分配。**

航运主线也必须保持窄边界：

- MPA/NUS 已正式提出 port-call documentation 自动化问题，证明产业需求真实；但它是创新挑战，不是已经发出的政府采购单；
- MPA 已有 digitalPORT@SG、AI-enabled port clearance、DocuMind/DocuMatch 和 OCEANS-X，Navozyme NMap 等产品也与申报自动化直接重合；
- 因此不做“另一个 OCR/自动填表门户”，而验证跨港口、跨邮件/文档/系统的 `requirement + evidence + conflict + action + approval` 上游控制层；
- 第一买方只考虑 ship agency 或 ship manager，不把 MPA/PSA/terminal 采购作为前置；
- 首期只做 shadow mode、结构化导出和人工批准，不自动最终提交，不接管客户 system of record。

## 唯一产品序列

```text
Phase 1: Singapore Port-Call Readiness Graph
  Vessel / Voyage / PortCall / Document / Certificate / Requirement / Evidence / Conflict
                                      ↓
Phase 2: Readiness & Action Control
  missing / expired / conflicting / unverifiable
  → ActionProposal → PolicyGate → human approval → export → audit
                                      ↓
Phase 3: Historical Blind Test & Shadow Pilot
  与真实人工流程对比准备时间、返工、漏项、证据覆盖和错误风险
                                      ↓
Decision: paid maritime pilot / continue discovery / stop
```

不在当前序列中：金融 runtime governance、AML、零售理财、Trade Finance Integrity Graph。它们只作为研究档案，不形成并行路线。

## 资源分配

- 航运产品主线：100% 当前产品与客户发现投入；
- 金融：0% 产品投入，只保留现有资料，不做主动外联或 demo；
- 贸易融资交叉：不推进，除非未来另行作出新决策。

## 文档导航

- [行业选择与推进判断](01-sector-decision.md)：为什么只推进航运、准确的官方需求属性、竞争边界和决策门。
- [航运唯一主线：Port-Call Readiness Graph](02-maritime-port-call-readiness-graph.md)：对象模型、MVP、数据标准、竞争、风险和 Go/No-Go。
- [金融研究资料：AI Risk & Runtime Control Graph](03-finance-ai-risk-runtime-control-graph.md)：保留的研究假设与监管资料，当前暂停推进。
- [90 天航运验证计划](04-90-day-validation-plan.md)：客户发现、原型、shadow pilot、指标和商业决定。
- [资料台账](sources/README.md)：本地保存的官方 PDF、网页来源、访问日期、SHA-256 和使用说明。

## 本轮必须回答的四个问题

1. ship agency 或 ship manager 是否愿意提供脱敏历史 port-call 材料与人工处理基线？
2. 缺件、证书过期、字段冲突、规则差异和反复补资料是否高频、严重且有预算？
3. 相对 digitalPORT@SG、OCEANS-X、Navozyme 和现有 agency/fleet software，能否用一句话说明未解决边界？
4. 在不自动提交、不替换 system of record 的前提下，readiness/evidence/action graph 是否能显著减少准备时间、返工和可信度风险？

如果两周内不能获得真实客户、真实材料、人工基线和明确 owner，应暂停构建并继续航运客户发现；不转向金融，也不使用 synthetic data 制造“看起来完整”的产品验证。

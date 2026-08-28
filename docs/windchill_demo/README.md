# Windchill Demo 演示脚本总览

更新时间：2026-05-13

## 演示定位

这套 demo 用来说明：Foundry Platform 不是让 AI 替代质量、法规、研发人员做最终判断，而是把 Windchill 中分散的对象、历史记录和证据快速组织起来，帮助业务人员更快定位问题、复核证据、识别风险。

演示口径：

```text
Windchill 原来是资料库。
Foundry Platform 让它变成研发、质量、法规人员的智能工作入口：
问得出、找得准、跳得回、能追溯、能预警。
```

## 四个演示场景

| 序号 | 场景 | 演示重点 | 业务价值 |
| --- | --- | --- | --- |
| 01 | 质量及法规智能助手 | 研发法规要求检索、设计输入遗漏检查、证据跳转 | 降低研发法规合规与注册风险 |
| 02 | Complaint/NC/CAPA 分流判断 | 投诉是否升级 NC/CAPA、相似历史问题检索 | 降低漏判和系统性问题扩散风险 |
| 03 | CAPA 证据汇总与根因分析辅助 | 汇总 Complaint、NC、Audit、Change、DHF 证据 | 提高根因分析效率和证据完整性 |
| 04 | CAPA 有效性跟踪与复发预警 | 关闭后 30/60/90 天复发监控、AI 监控报告 | 降低 CAPA 无效关闭和复发风险 |

## 推荐演示节奏

1. 进入 Windchill 顶部 `AI 搜索` 或 Foundry Platform 对话入口。
2. 复制对应场景的第一个问题。
3. 展示 AI 回答中的证据列表、风险判断、建议动作。
4. 点击右侧 Windchill 对象跳转，证明结果可追溯。
5. 强调人工边界：AI 给证据和建议，最终决策由质量负责人或法规负责人确认。

## 统一讲解口径

```text
这不是一个外部聊天机器人。
它连接的是 Windchill 里的真实对象，包括 Complaint、NC、CAPA、Change、DHF、法规文档和风险记录。
AI 的回答必须能跳回原始记录，业务人员可以复核，审计时也能追溯。
```

## 文件说明

| 文件 | 用途 |
| --- | --- |
| `demo_runbook.md` | 正式演示主剧本，包含时间线、口播、页面动作和收口话术 |
| `demo_qa_storyboard.md` | 问答分镜表，逐轮列出提问、AI 回答看点、点击对象和讲解重点 |
| `demo_scripted_qa.md` | 演示模式标准问答，包含每轮固定提问和 AI 预设回答 |
| `01_regulatory_assistant.md` | 质量及法规智能助手演示 |
| `02_complaint_nc_capa_triage.md` | Complaint 到 NC/CAPA 分流判断演示 |
| `03_capa_evidence_root_cause.md` | CAPA 证据汇总与根因分析演示 |
| `04_capa_effectiveness_monitoring.md` | CAPA 有效性跟踪与复发预警演示 |
| `prompt_bank.txt` | 可直接复制到演示系统的问题清单 |

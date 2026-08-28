# 时序与仿真层介入规划

日期：2026-06-25

本目录收束时序与仿真层介入规划，保持规划文档独立成组，并避免单文件超过 1000 行。

## 分卷

- [架构与契约](architecture-and-contracts.md)：目标、放置位置、边界原则、核心模型、API、后端组件、数据库、时序和空间策略。
- [推进与控制](rollout-and-controls.md)：协作边界、产品形态、分阶段计划、迁移建议、测试验证、非目标和风险控制。

## 当前落点

- 保持 core.simulation 与真实对象、动作执行、外部源系统解耦。
- 默认运行时仍是 memory foundation；PostgreSQL ledger 只通过 gate 逐步接入。
- capabilities readiness 先作为运行时配置说明，不替代真实数据库迁移或压测证明。

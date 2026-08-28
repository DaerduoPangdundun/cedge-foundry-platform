# Marketplace 正式资源安装事务日志（2026-08-13）

## 目标与官方依据

本轮将 Marketplace 安装从“逐项生成和写入资源”的兼容流程收口为正式资源安装事务。产品行为以 Palantir 官方 Marketplace 模型为依据：安装先形成 installation job，完成输入映射和输出审查后再安装；升级、降级和批量安装同样通过可恢复的 installation job 推进；Function 等输出安装为目标项目中的原生资源，而不是只保存一份产品 JSON。

- [Install a product](https://www.palantir.com/docs/foundry/marketplace/install-product)
- [Manage product upgrades](https://www.palantir.com/docs/foundry/marketplace/upgrades)
- [Marketplace Functions](https://www.palantir.com/docs/foundry/functions/marketplace-functions)
- [Marketplace overview](https://www.palantir.com/docs/foundry/marketplace/getting-started/index.html)

## 已完成的事务边界

- 安装命令先持久化 `prepared` 记录，随后只规划 Foundry Config 草稿和各类原生资源写操作，不在规划阶段逐项落库。
- 最终安装记录、审计事件、全部治理草稿、项目资源、Function/Code Build 等资源操作和 Dataset Kernel 活跃视图在同一个 `writeBatch` 中提交。
- PostgreSQL 使用单连接事务执行整个批次；任何后续资源失败都会回滚此前已执行的写入。
- 每次尝试持久化 `marketplace-resource-installation-v1` 账本，记录 transaction id、attempt、状态、操作数量和外部 Function artifact 所有权。
- 数据库提交成功但响应丢失时，安装器读取精确的 Dataset Kernel transaction head 证明提交结果，并以 `already_published` 恢复，不重复安装。
- 如果写入结果和证明读取同时不可确定，返回明确的 `503` 未知提交结果，禁止执行可能误删已提交资源的补偿。
- Function 包先写入安装隔离、内容寻址的 Blob；失败补偿删除前会读取 Code Build 精确引用。已被正式 Build 引用的 Blob 永不删除。
- 进程在 Blob 暂存后中断时，同一 installation retry 会复用相同 Blob；持久化安装命令由恢复调度器继续执行。
- 多输出和批量安装失败后不再留下部分 Foundry Config 草稿；重放使用确定性资源身份并只生成一份结果。

## 验证证据

- Marketplace：224 项，223 通过，0 失败，1 项 PostgreSQL smoke 因未开启显式环境开关而跳过。
- Foundry Config：57/57 通过。
- PostgreSQL 事务失败注入：第二项写入失败后执行 `ROLLBACK`，不执行 `COMMIT`。
- 丢失提交确认、安装命令跨重启恢复、多输出恢复、批量恢复、Function Blob 中断重放和安全补偿均有专项测试。
- TypeScript 全仓类型检查通过。
- Marketplace/持久化专项架构门禁 45/45 通过。
- `marketplace.ts` 核心编排文件为 2,824 行，事务规划和提交已拆入独立 installation 模块。
- `git diff --check` 通过。

## 验证边界

本轮没有修改数据库结构、重建数据库或改写现有项目数据。完整 PostgreSQL Marketplace smoke 仍需显式设置 `FOUNDRY_MARKETPLACE_POSTGRES_SMOKE=1` 后在隔离测试数据库执行。

全仓架构扫描当前仍被工作区中并行进行的 Workshop 重构阻断；793 项架构测试中 791 项通过，2 项失败也来自并行的 project-resource type facade 变更。上述失败不涉及 Marketplace 事务文件，Marketplace 专项门禁保持全绿。

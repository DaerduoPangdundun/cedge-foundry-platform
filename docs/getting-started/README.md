# Cedge Foundry Platform 基础教程

[English](en-US/README.md) · **简体中文** · [繁體中文（香港）](zh-HK/README.md) · [Deutsch](de-DE/README.md) · [Français](fr-FR/README.md)

这组教程面向第一次使用 Cedge Foundry Platform 的管理员和建模人员。建议按顺序完成，全程约 15–25 分钟。

1. [新建项目](create-project.md)：建立承载数据、对象类型、应用与权限的工作空间。
2. [创建对象类型](create-object-type.md)：把数据源映射成有主键、有标题、有治理边界的业务对象。
3. [配置大语言模型](configure-model.md)：登记模型供应商、凭据和对话模型，并完成连通性测试。

> 截图取自 2026-08-28 的本地简体中文界面。产品更新后，个别按钮名称或位置可能略有变化，但操作顺序不变。截图中的表单均未执行最终创建或保存，不会向演示环境写入教程数据。

## 开始前

- 已登录 Cedge Foundry Platform。
- 账号拥有对应组织、项目和控制面板权限。
- 本地部署可先按仓库根目录的 [README](../../README.md) 启动完整 Docker 环境或推荐开发环境。
- 不要把密码、模型密钥、连接串或 `.env` 内容放入教程截图、Issue 或 Git 提交。

如果用于正式环境，请先确定租户、项目归属、数据分级和密钥管理策略，再执行最终创建或保存。

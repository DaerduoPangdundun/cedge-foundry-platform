# Foundry 平台逻辑 / AIP 逻辑副本

更新时间：2026-05-13

## 结论

我们应该复制 Palantir AIP Logic 的功能模型，而不是一对一地复制其产品界面。

在 Foundry 平台中，Logic (逻辑) 是一种位于本体 (ontology)、工具 (tools)、操作 (actions)、管控 (governance) 和评估 (evals) 之上的平台功能。它独立于 Pipeline Builder (流水线构建器)：

- Pipeline Builder 在源、数据集、本体映射和下游资产之间移动和转换数据。
- Logic 定义了可发布、可测试的函数，这些函数可以调用大语言模型 (LLM) 块、读取本体上下文、运行工具、分支、循环以及提出或执行受管控的操作。
- Windchill AI 仅仅是一个预设，用于安装特定于 Windchill 的 Logic 函数。平台核心应该保持源中立。

## Palantir 参考点 (Palantir Reference Points)

审查过的官方文档：

- https://www.palantir.com/docs/foundry/logic/overview/
- https://www.palantir.com/docs/foundry/logic/core-concepts/
- https://www.palantir.com/docs/foundry/logic/execution-mode-settings/
- https://www.palantir.com/docs/foundry/automate/effect-logic/

对我们有用的设计理念有：

- Logic 是面向函数的。一个函数有输入、输出、块 (blocks)、执行设置和一个可发布的契约。
- 块组合了诸如 LLM 使用、操作应用 (action application)、函数执行、条件、循环和变量等功能。
- 本地和操作的管控是一等公民。LLM 可以请求使用工具/操作，但是执行过程必须保持需要权限且可审计。
- 评估 (Evals) 和指标 (metrics) 是生命周期的一部分，而不是一个后期仅存在于 UI 上的功能。

## 当前后端形态 (Current Backend Shape)

首个 Foundry 平台实现有意做得小而以平台为先：

- 共享契约: `packages/shared/src/logic.ts`
- 平台服务契约: `PlatformLogicService`
- 平台服务实现: `apps/api/src/platform_logic.ts`
- API 路由:
  - `GET /api/logic/functions`
  - `GET /api/logic/functions/:functionId`
  - `POST /api/logic/previews`
  - `GET /api/logic/runs`
  - `GET /api/logic/runs/:runId`
  - `POST /api/logic/runs`
- 功能描述符: `core.logic`

该实现目前是确定性的且在同一进程内。它会验证安装的函数 ID、执行模式、块策略，并返回可审计的运行记录。草稿预览由后端生成，但不会被持久化。已安装函数的运行在配置了 `PlatformPersistenceService` 时会持久化 `LogicFunctionRunRecord`，追加一个 `logic.run.completed` 审计事件，并且当 PostgreSQL 不可用时会回退到运行时作用域的 `.platform/runtimes/<runtime>/logic/runs` 文件中。它目前尚未通过 Logic 块执行真实的写入。

## 安装的函数 (Installed Functions)

`platform-demo` 安装了一个源中立的函数：

- `platform.runtime.summary`
- 通过 `platform.echo` 读取通用的运行时元数据
- 验证了 Logic 可以在没有 Windchill、PLM、CAPA 或文档内容服务的情况下存在

`windchill-ai` 安装了一个 Windchill 预设函数：

- `windchill.document.metadata_triage`
- 读取 `WTDocument` 上下文
- 收集支持性证据
- 使用一个 LLM 块进行分流推理 (triage reasoning)
- 通过受管控的操作注册表提出 `update_document` 提案
- 将执行保持在提案模式，需要经过审批

## 本体优先规则 (Ontology-First Rules)

不要将 Logic 建模为任意的脚本。每一个生产级的 Logic 函数都应声明：

- 它所读取的对象类型 (Object types) 和链接类型 (link types)
- 工具绑定和权限级别
- 操作绑定和审查策略
- 执行模式
- 评估套件 (Eval suites) 和指标 (metrics)
- 审计级别

这使得 Logic 能够与本体模型保持一致，而不是沦为又一个非结构化的代理提示词层 (agent prompt layer)。

## 后续工作 (Next Work)

推荐的顺序：

1. 构建一个 `foundry-web` Logic 应用程序来读取 `/api/logic/functions` 和 `/api/logic/runs`。
2. 保持 Pipeline Builder 的可视化模型专注于数据移动，而不是 Logic 块。
3. 将 `apply_action` 块连接到操作验证以及创建写入提案。
4. 持久化评估结果并添加 `GET /api/logic/runs/:runId`。
5. 添加具有版本控制的 Logic 注册表文件格式，使得预设内容和市场包可以一致地安装 Logic 函数。
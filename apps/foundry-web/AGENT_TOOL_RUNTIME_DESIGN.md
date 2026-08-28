# Agent 与 Tool 统一架构

本文是 Agent Studio、Agent Runtime 与 Workshop 工具执行的唯一正式设计。不存在另一套旧版或新版运行时。

## 目标

用户在 Agent Studio 中绑定一个工具后，系统必须同时做到：

1. 编辑器准确保存配置。
2. 发布前验证工具、作用域和依赖。
3. 运行时准确感知当前可用能力。
4. 模型调用与后端执行使用同一个工具身份。
5. 每一轮都能解释“哪些工具可见、调用了什么、为何失败”。
6. Agent Studio 与 Workshop 共用注册、授权、执行和追踪，不复制工具实现。

## 核心原则

### Agent Runtime 是薄内核，不是能力集合

Agent Runtime 内核只管理单次运行作用域、插件依赖与生命周期、取消、类型化事件和策略分发。模型驱动、Tool、Memory、Retrieval、Progress、Scheduler 与持久化都是可组合能力，不允许继续通过修改一个中心循环来扩展所有行为。

每次运行固定 tenant/project/resource/actor/agent 作用域并挂载运行 Profile。插件注册是可撤销 Effect：挂载失败必须回滚，运行完成、失败或取消后必须逆序卸载。

Tool 策略采用单调收紧规则：插件只能返回“无意见”或“拒绝”，不能 force-allow。任一守卫拒绝后，后续插件不能恢复权限；守卫异常必须 fail-closed。Foundry 的 Action proposal、不可变发布快照、Ontology 与审计边界保留为平台不变量，不因插件化而下放给模型或外部 Harness。

详细设计与迁移阶段见 `docs/backend/agent/2026-08-24-agent-runtime-kernel-design.md`。

### 能力即事实

工具只有三种事实状态：

- 未绑定：Agent 不感知。
- 已绑定但不可用：发布或运行校验明确失败。
- 已绑定、已注册且已授权：进入运行时能力集合。

系统不设置人工工具优先级。模型根据用户意图、工具描述、输入输出契约和当前上下文选择工具。

### 双写是一项原子契约

Agent 草稿同时保存：

- `toolNames`：稳定、有序、去重的工具身份索引。
- `toolBindings`：同一组工具的模式、描述、范围和详细配置。

两者不是两条运行路径，也不是新旧兼容关系。每次创建、编辑、自动保存、发布和读取都必须满足：

```text
toolNames == unique(toolBindings[*].toolName)
```

后端负责原子归一化并回写两者。运行时以归一化后的 `toolBindings` 构造定义，以 `toolNames` 做身份索引、摘要和审计。任何漂移都必须在保存或发布时暴露，不能静默形成两套事实。

### Staging 只控制可见面

分阶段 staging 保留，用于控制单轮模型输入中的工具数量：

```text
入口工具 -> 目录工具 -> 详情/执行工具
```

Staging 不是优先级，也不改变工具是否属于 Agent。它必须满足可达性规则：

- 发现工具与详情工具都已绑定时，成功发现后展开详情工具。
- 详情工具已绑定、对应发现工具未绑定时，详情工具首轮直接可见。
- 发现工具失败时不解锁依赖它的详情工具。
- 任意已绑定工具都必须在有限步骤内可达；禁止隐藏式死路径。
- 每轮 trace 必须记录 staged 工具名称和数量。

Windchill 基准用例中，`agent.query_objects` 绑定到 `WindchillPart`，但没有绑定 `agent.list_object_providers`。因此 `agent.query_objects` 必须首轮可见。

## 统一数据模型

### Tool Descriptor

由平台工具注册表提供，描述工具本身：

- 全局唯一 `name`
- 权限类型：read、proposal-write 或受治理执行
- 输入 JSON Schema
- 输出摘要与结果引用契约
- 幂等性和超时语义
- 可用运行表面

### Tool Binding

由 Agent 或 Workshop 保存，描述“这个消费者如何使用工具”：

```json
{
  "toolName": "agent.query_objects",
  "mode": "sql",
  "description": "查询航运项目中的 Windchill 零件。",
  "config": {
    "objectTypeIds": ["WindchillPart"],
    "maxRows": 100
  }
}
```

Binding 只能缩小 descriptor 的能力和范围，不能扩大权限。

### Agent Draft

草稿是可变工作副本，包含模型、语音模型、instructions、variables、`toolNames`、`toolBindings`、governance 与 publish settings。草稿保存版本只表示持久化修订，不等于一次发布。

### Published Agent

发布结果是经过校验的不可变快照。一次运行固定使用一个发布快照；运行过程中不得因编辑器自动保存而切换模型、工具绑定或 instructions。

### Agent Run

一次运行固定记录：

- agent id 与发布修订
- project/resource scope
- model 与 speech model
- 完整绑定摘要
- 每轮 staged 工具集合
- 模型请求的 tool call
- 后端执行结果、结果引用和错误
- 最终答案与 token/cost 信息

## 生命周期

```text
编辑字段
  -> 生成统一 persistedEditorState
  -> 原子保存草稿
  -> 后端归一化 toolNames + toolBindings
  -> 返回服务端草稿作为新基线
  -> 发布校验
  -> 生成不可变发布快照
  -> 创建固定快照的运行
  -> staging 展开能力
  -> 执行并记录 trace
```

### 草稿与发布必须分离

- 自动保存只更新草稿修订。
- 发布只在内容相对上次发布有变化时生成新发布修订。
- 点击运行不能制造新的草稿或发布版本。
- 保存成功后，编辑器必须以服务端返回值重建基线。
- 模型或语音模型若被服务端替换，响应必须带明确校验信息，不能在 UI 中静默跳变。

## 发布校验

发布必须同时通过以下检查：

1. `toolNames` 与 `toolBindings` 身份集合一致。
2. 每个 binding 的 descriptor 已注册。
3. binding 配置符合工具 schema。
4. project/resource scope 有效。
5. 对象查询的 object type 在当前项目可见。
6. Logic function 与 Action type 已发布且在当前作用域。
7. 写工具只能进入受治理 proposal/approval 路径。
8. staging 图中每个绑定工具都可达。
9. 模型资源存在且可用于 Agent tool calling。
10. 发布快照内容与校验内容完全一致。

校验失败必须返回结构化 issue，包含字段、工具名、严重级别和可执行修复提示。

## 运行时

### 上下文构建

运行时只注入当前项目、当前发布快照和当前会话允许的上下文。项目资源、对象 schema、变量和知识源都使用结构化载荷，不依赖自然语言猜测。

Agent Studio 中连续显示的问答必须也是连续的模型会话。客户端把同一编辑器会话中最近 12 个已完成回合按 `user -> assistant` 顺序写入统一 `conversationHistory` 请求契约；服务端再次校验回合完整性并限制输入与答案长度，再把历史放在最新用户消息之前。失败、未完成或其他 Agent 的回合不得进入历史。UI 不得只显示历史卡片却每轮只发送当前一句。

### Tool calling

```text
用户问题
  -> 读取固定发布快照
  -> 从 toolBindings 生成 provider-neutral definitions
  -> staging 计算本轮可见 definitions
  -> 模型返回 tool calls
  -> 校验 binding、权限和作用域
  -> PlatformToolService.runAndStore
  -> 将紧凑结果和 resultRef 返回模型
  -> 下一轮 staging
  -> 最终答案
```

工具执行不存在第二条 deterministic 数据路径。模型或 provider 不可用时，运行明确失败并保留诊断；不得伪造业务答案。

### Query objects with SQL

SQL 是 ontology object query 的输入形式，不是绕过 ontology 的数据库直连：

- object type 和字段来自对象 schema。
- 权限、项目范围、行数限制由 object service 强制执行。
- provider 返回的是当前权威记录，不能被过期索引覆盖。
- 用户要求列出、全部展示、枚举或比较时，不得退化为单行示例。
- `agent.query_objects` 的模型结果预算必须覆盖 binding 允许的有界行集；已返回的行不得被通用 8 项数组预算截断后交给模型补写。
- 不支持的 SQL 语法必须明确失败，不能静默忽略。
- `WindchillPart` 查询必须返回连接器同步后的真实对象。

### 写能力

- `agent.apply_action` 生成受治理 Action proposal。
- `agent.update_application_variable` 生成宿主应用 patch。
- 其他写工具没有批准执行路径时一律阻止。

## Trace 与可观测性

运行时同时维护版本化的 `platform.agent-runtime-session/v1` 事实流：

- 每个事件具有连续 `seq`，只允许追加；
- 模型请求、模型响应、实际进入后续模型请求的 assistant/tool 消息、工具调用与结果分别记录；
- 每次模型请求前，从事件投影校验完整消息历史，历史删除或篡改会 fail-closed；
- 完整事件按 tenant + runId 独立持久化，轻量 Run History 不复制大体积会话；
- 官方 Session Log 优先由该事实流投影，旧 Run 才回退到 Trace 兼容投影；
- Trace 与 Job Progress 携带同一 runtime session/profile 标识，便于 UI 和运维关联；
- `GET /api/agents/:agentId/runs/:runId/runtime-session` 在 tenant 与 project/resource 权限内重放事件并返回 transcript；
- Agent Studio 在运行详情展开时按需读取并缓存 durable session，显示 Profile/恢复 lineage、transcript 和 append-only 事件；
- 新增模型可见行为必须先进入 runtime session 事实流。

生产运行入口统一通过 Agent Handle 调用默认 Driver。Handle 拥有 send/cancel/whenIdle/dispose 生命周期和取消信号，默认 Driver 才能进入受内核治理的 Tool Loop；Job Worker 使用 `headless_job` profile，Agent Lite 使用 `assist` profile。

每一轮 `model_turn` 至少记录：

- turn
- configured tool count
- staged tool count
- staged tool names
- requested tool calls
- provider finish reason
- usage/cost

每个 `tool_execution` 至少记录：

- tool name
- binding mode 与受信作用域
- 经校验的参数摘要
- permission decision
- status、latency、resultRef
- 安全截断后的错误

Agent Studio 的运行面板应直接展示这些事实。用户看到“没有调用 Windchill 查询”时，能够区分未绑定、未 staged、模型未选择、执行失败和结果为空。

## Agent Studio 状态规范

编辑器状态分为四层，禁止混用：

- `serverDraft`：最近一次服务端确认的草稿。
- `editorDraft`：当前可编辑状态。
- `publishedSnapshot`：最近一次发布快照。
- `activeRunSnapshot`：本次运行固定使用的快照。

脏状态只由 `editorDraft != serverDraft` 决定。保存与发布按钮不能根据异步请求的临时对象自行推断。自动保存必须有 sequence/revision 防止旧响应覆盖新编辑。

## Agent Studio 配置规范

工具面板必须显示：

- 工具名称和描述
- binding mode
- 当前项目/资源范围
- 对象类型、函数或 Action 绑定
- 读/写权限
- 发布校验状态
- staging 角色：入口、目录或详情
- 若首轮不可见，显示由哪个发现工具展开

不提供人工工具优先级控件。

## 基准验收：当前航运项目

项目：`project-singapore-maritime-operations-english-86949451`

对象类型：`WindchillPart`

问题：`零件 SGMAR-TEST-NAV-ASM-001 当前是什么版本和状态？`

验收条件：

1. 草稿的 `toolNames` 与 `toolBindings` 都包含 `agent.query_objects`。
2. binding 固定 `WindchillPart`，mode 为 `sql`。
3. 未配置 `agent.list_object_providers` 时，首轮 staged 集合包含 `agent.query_objects`。
4. Agent 实际调用 `agent.query_objects`。
5. 返回 `A.4`、`In Work`，且 trace 能定位真实结果来源。
6. 保存、发布、运行后模型与工具配置不发生静默跳变。

## 回归测试矩阵

| 场景 | 必须证明 |
| --- | --- |
| 只有详情工具 | 首轮可见且可调用 |
| 发现 + 详情工具 | 成功发现后展开 |
| 发现工具失败 | 不错误解锁详情工具 |
| 双写保存 | 两个字段身份集合一致 |
| 并发自动保存 | 旧响应不覆盖新状态 |
| 发布后继续编辑 | 运行仍固定使用发布快照 |
| 模型资源失效 | 发布或运行明确失败 |
| 对象索引陈旧 | SQL 返回 provider 权威记录 |
| 写工具 | 只能生成 proposal/patch |
| Windchill 自然语言 | Agent 调用 SQL 对象工具并返回真实零件 |
| 批量对象自然语言 | 工具返回的有界行全部对模型可见，回答不补写缺失行 |
| 连续追问 | 最近已完成回合进入统一会话契约，代词和序号可解析 |
| 失败回合 | 不进入后续会话历史 |

## 完成标准

系统达到本设计，不以“接口 200”或“工具单测通过”为完成。必须同时有：

- 契约测试
- staging/可达性测试
- 发布校验测试
- Agent Studio 状态测试
- 当前航运项目端到端运行证据
- 文档与实际 UI、API、trace 一致

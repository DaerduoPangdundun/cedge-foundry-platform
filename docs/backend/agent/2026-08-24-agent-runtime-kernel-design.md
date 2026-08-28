# Foundry Agent Runtime Kernel Design

状态：Accepted，Phase 1-4 已落地，Phase 5 能力契约已落地
日期：2026-08-24

## 决策

Foundry Agent 采用“薄运行时内核 + 受治理能力插件”架构。

内核只负责：

- 单次 Agent Run 的显式作用域；
- 插件依赖、挂载、失败回滚和逆序卸载；
- 类型化实时事件分发；
- 能力策略链与 fail-closed 决策；
- 取消信号和运行检查点的统一入口。

内核不负责：

- Prompt 内容和业务指令；
- Ontology 查询、Logic、Action 或 Connector 的实现；
- 模型供应商协议；
- Agent Studio 页面状态；
- Job DAG 的业务调度策略；
- PostgreSQL、Redis 或对象存储的具体实现。

这些能力通过插件、Provider 或现有受治理平台服务接入。默认模型循环只是内核上的一个驱动，不再被视为不可替换的“核心本体”。

## 为什么采用这条路线

DeepSeek Harness 的关键价值不在于复制一套新的 Agent 产品，而在于证明了几个可复用的内核边界：

- 运行能力可组合，内核只管理生命周期和依赖；
- Session 事件是可重放事实，模型历史和 UI 从事实投影；
- Agent 公共契约与默认 Agent Loop 分离；
- Tool 在统一执行管线中经过前置策略、执行和后置结果处理；
- 插件注册是可撤销 Effect，卸载时恢复原状态。

Foundry 已经拥有 DeepSeek Harness 不替代的企业边界：租户和项目资源作用域、不可变发布快照、Ontology、Action proposal/approval、预算、审计、持久化 Job DAG 和恢复包。因此本设计借鉴组合原则，不移植 Cordis，也不重写现有治理能力。

参考：

- <https://github.com/deepseek-ai/deepseek-harness/blob/master/docs/architecture.md>
- <https://github.com/deepseek-ai/deepseek-harness/blob/master/docs/subsystems/core.md>
- <https://github.com/deepseek-ai/deepseek-harness/blob/master/docs/subsystems/session.md>
- <https://github.com/deepseek-ai/deepseek-harness/blob/master/docs/subsystems/tools.md>

DeepSeek Harness 当前仍处于 developer preview。本设计不依赖其内部 API 或兼容性承诺。

## 目标架构

```text
Published Agent Snapshot
          |
          v
Agent Run Scope -----------------------------------------+
 tenant / project / resource / actor / agent             |
          |                                               |
          v                                               |
Runtime Kernel                                            |
 lifecycle | dependency | cancellation | live events     |
          |                                               |
          +--> Model Driver Provider                      |
          +--> Prompt / Context Providers                 |
          +--> Tool Registry + Policy Plugins             |
          +--> Memory / Retrieval Providers               |
          +--> Progress / Telemetry Plugins               |
          +--> Durable Session Event Sink ----------------+--> projections
                                                              | run history
                                                              | job progress
                                                              | Agent Studio
                                                              | replay/resume
```

依赖方向必须保持：

```text
业务插件 -> 公共内核契约 <- 默认运行驱动
```

业务插件不能反向依赖默认模型循环的内部实现。

## 核心不变量

### 1. 作用域显式，不使用环境猜测

每次运行创建固定的 `PlatformAgentRuntimeKernelScope`，至少包含：

- `agentId`；
- `projectId`；
- `resourceId`；
- `resourceType`；
- 可用时包含 actor、organization 和 space。

插件收到的是该只读作用域。进程内上下文只能用于因果跟踪，不能代替授权身份、租户范围或持久化主键。

### 2. 插件挂载是一项事务

插件具有稳定 ID 和显式依赖：

```ts
interface PlatformAgentRuntimeKernelPlugin {
  id: string;
  requires?: readonly string[];
  setup(context: PlatformAgentRuntimeKernelPluginContext):
    | void
    | Disposer
    | Promise<void | Disposer>;
}
```

规则：

- 重复 ID、缺失依赖和依赖环在运行开始前失败；
- 挂载按依赖拓扑和声明顺序确定性执行；
- 任意插件挂载失败时，已注册 Effect 逆序回滚；
- 正常运行结束、失败或取消后，Effect 逆序卸载；
- `dispose()` 幂等；卸载后的内核拒绝继续工作。

### 3. 策略只能收紧能力

Tool Guard 的返回值只有“无意见”或“拒绝原因”，不存在 force-allow：

```ts
type ToolGuard = (execution) => string | undefined | Promise<string | undefined>;
```

因此：

- 任一匹配守卫拒绝后，后续插件不能重新放行；
- 守卫异常转化为带插件 ID 的 fail-closed 拒绝；
- 未配置审批通道时，不能把 `ask` 静默解释为允许；
- Tool 身份、绑定、参数和运行作用域在策略链与实际执行中保持一致；
- 拒绝事实进入 Trace 和 Progress，不伪装为工具执行错误或空结果。

Foundry 默认加载 `foundry.governed-write-policy`：

- 读工具不受该策略阻断；
- `agent.apply_action` 与 `agent.update_application_variable` 保持 proposal 路径；
- 其他模型请求的写工具在没有正式批准执行链时拒绝。

### 4. 实时事件与持久事实分离

事件分为三类：

| 类型 | 用途 | 是否必须持久化 |
| --- | --- | --- |
| Durable session facts | turn、step、用户输入、模型消息、tool call/result、取消与结束原因 | 是 |
| Live runtime events | 进度、策略拦截、模型请求前检查、运行中观测 | 否 |
| Capability events | Tool、模型、存储、沙箱等 Provider 的拦截或适配 | 视结果是否影响模型可见事实而定 |

任何进入模型请求的内容必须能从 Durable Session Event 重建。实时 Hook 不能偷偷修改模型可见历史；若扩展需要添加上下文，必须先形成可追踪事件，再由统一投影器生成消息。

### 5. 一个事实源，多个投影

目标状态中，追加式 Session Event Log 是一次交互的权威事实源：

```text
SessionEvent[]
  -> model history projection
  -> Agent Studio transcript
  -> run trace projection
  -> job progress projection
  -> replay / fork / resume
  -> telemetry / audit export
```

`PlatformAgentRunRecord.trace`、Job Progress Event 和 Session Log Export 仍是不同读模型，但不再各自生成事实：新增模型可见行为先写入 Durable Session Event，再投影到这些记录面。

### 6. 发布快照与运行组合分离

Published Agent Snapshot 决定产品配置；Runtime Profile 决定基础设施组合：

- Snapshot：instructions、model、tool bindings、governance、output contract；
- Profile：model driver、tool pipeline、memory provider、progress sink、scheduler adapter；
- Run Scope：本次 tenant/project/resource/actor 和取消信号。

运行中不得因草稿保存、插件热更新或全局配置漂移而切换已固定的发布快照。

## 当前落地状态

### Phase 1：薄内核与单一工具治理链

代码入口：

- `platform_agent_runtime_kernel.ts`：作用域、依赖排序、生命周期、进度事件和 Tool Guard；
- `platform_agent_runtime_kernel_plugins.ts`：Foundry 默认写能力治理插件；
- `platform_agent_runtime.ts`：每次 Run 创建并销毁独立内核；
- `platform_agent_runtime_tool_calls.ts`：模型工具调用进入策略链；
- `platform_agent_runtime_tools.ts`：进度与检查点通过内核分发；
- `platform_agent_runtime_kernel.test.ts`：内核与完整模型工具调用集成测试。

本阶段刻意不改变：

- Published Agent 数据模型；
- API 请求与响应；
- PostgreSQL schema；
- Agent Studio UI；
- 现有 Job DAG 和恢复协议；
- Tool 业务实现和 `PlatformToolService.runAndStore`。

### Phase 2：类型化实时扩展面

- 内核提供有类型的 `on/emit` 和 `provide/service/requireService`；
- 已提供 model pre-request、model post-response、tool post-result、runtime stopping 和 progress 事件；
- 服务和事件订阅都属于插件 Effect，失败挂载会回滚，结束时逆序卸载；
- Job Worker 的恢复输入暂留在 `PlatformAgentRuntimeHooks`，后续按能力逐项迁移，不再向 Hook Bag 增加新的通用扩展语义。

### Phase 3：Durable Session Event v1

- 已定义 `platform.agent-runtime-session/v1` 的 append-only、连续序号事件联合类型；
- 已覆盖 session/turn/step、模型请求与响应、模型可见消息、tool call/result 和结束原因；
- 每次模型请求前校验消息投影：删除或篡改已接纳消息立即失败；
- 完整事件在 Run 保存事务中独立写入 `agents.runtime.session.v1`，轻量 Run History 不内嵌会话体；
- `loadRuntimeSession` 按 tenant + runId 分页读取、排序并执行严格回放校验；
- 官方 Session Log 已优先从严格回放后的 Runtime Session 投影，旧 Run 才使用 Trace 兼容投影；
- 返回 Trace 与 Job Progress 已携带同一 runtime session/profile lineage，能够关联实时执行和耐久事实；
- 已提供 `GET /api/agents/:agentId/runs/:runId/runtime-session`，在 authenticated tenant 与 project/resource read scope 内严格回放 Session Event，并返回 durable session 与 transcript；
- Agent Studio 运行详情已按需读取 durable session，展示 Session/Profile lineage、语义 transcript 与分批展开的 append-only 事件；现有 Trace 面继续作为旧 Run 的兼容读面。

### Phase 4：公共 Agent Handle 与 Driver 分离

- 已定义 create/resume/send/cancel/whenIdle/dispose 公共契约和 Driver 生命周期；
- Handle 强制单一活动 send、不可变 scope/input、AbortSignal 取消和幂等 dispose；
- 发布函数、Published Run 和 Test Run 三条生产入口已统一经过一次性 Handle 和默认 Tool Loop Driver；
- Job Worker、Agent Lite Session 和 Harness 均复用上述执行入口，不再直接拥有另一条 Tool Loop 路径；
- Driver 的取消信号由 Handle 持有，上游 Job/Session 取消通过桥接信号传入内核、模型与工具；
- Queued Job 消费有效 context compaction 时，生产 Driver 改走 `resumePlatformAgentHandle`；恢复 Profile 不匹配或声明 `resume=unsupported` 时，在模型调用前 fail closed；
- 恢复 checkpoint lineage 写入 `session/start.resume`，并投影到 Session Log 与 Studio；
- 工具批次从 checkpoint 恢复时写入 `model/response.resumed=true` 并重新建立 step 边界，不伪造 `model/request`，随后发生的 tool call/result 仍可由 Session Event 严格回放；
- 当前不开放替换默认 Driver 的外部注入，避免出现绕过内核治理的执行路径；
- 子 Agent/委派仍通过独立 Capability 连接，不进入基础 Handle 接口。

### Phase 5：Profiles 与 Bundles

- `standard`：完整 Tool、Memory、Planning 与治理插件；
- `evidence_first`：封闭证据阶段与推理阶段；
- `assist`：交互式低风险能力；
- `headless_job`：队列、恢复和持久化优先；
- 测试 Profile：确定性模型与最小 Tool Fixture。

Profile 只组合能力，不复制 Agent Runtime。

当前 `runtime.profile` 已成为内核能力服务，公开 execution、interaction、durableSession、resume 和 writeGovernance 契约。所有内置与自定义 Profile 必须进入闭合注册表；未注册 Profile、重复定义、替换能力服务或弱化 proposal-only 治理都会 fail closed。Queued Job 显式选择 `headless_job`，Agent Lite 显式选择 `assist`，standard/evidence-first 由发布快照选择；profile ID 同时进入 Session、Trace、Job Progress 和官方 Session Log。

## 验收门禁

每个阶段至少证明：

1. 插件依赖和卸载行为确定且可测试；
2. 任何策略异常都不会扩大权限；
3. 现有 proposal 写路径仍可执行，任意写工具仍被阻断；
4. tenant/project/resource/actor 显式进入运行作用域；
5. 取消信号贯穿内核、策略和实际 Tool 执行；
6. Trace 能指出拒绝它的插件和策略结果；
7. 默认无插件时没有第二套 Runtime；
8. 类型检查、Agent 定向回归和架构边界检查通过。

## 被否决的方案

### 整体移植 Cordis

否决原因：会重复建设 Foundry 已有的治理、持久化和调度体系，并把平台绑定到仍在快速变化的外部内核 API。

### 继续扩展 `PlatformAgentRuntimeHooks`

否决原因：Hook Bag 无法表达插件所有权、依赖、回滚和能力边界，长期会让默认模型循环成为所有扩展的隐式核心。

### 一次性重写 Agent Runtime

否决原因：无法同时证明发布快照、Ontology、Action 治理、预算、Job DAG、恢复和现有 Harness 的语义保持。采用纵向迁移，每一步都必须有运行级回归证据。

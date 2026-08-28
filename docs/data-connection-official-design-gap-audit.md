# Data Connection 官方设计对照与差距审计

> 审计日期：2026-07-28
> 审计对象：当前 `foundry_platform` 仓库及本地开发运行态
> 官方基线：Palantir Foundry Data Connection 文档
> 状态：Phase 0 已完成可信入口收口；Phase 1 已完成类型化目标、原子物化和 PostgreSQL CDC 连续执行契约的第一轮实现

## 1. 结论摘要

当前系统已经具备一套较完整的 Data Connection 治理骨架：

- Source、Source Type、Credential、Worker、Egress Policy、Agent 等核心对象已经分层；
- 已实现 Foundry Worker、Agent Worker、Direct Egress、Agent Proxy 等执行与网络概念；
- 已具备租户范围、Source 访问权限、Marking 传播、审计、运行记录、调度和受治理写回；
- PostgreSQL、REST/OCEANS-X 以及部分工程连接器已经有真实运行路径；
- PostgreSQL 已有 CDC、快照、镜像投影等实现，不只是连接器展示页。

但如果目标是对齐 Palantir 官方 Data Connection，当前仍存在四个关键差距：

1. **P0：目录声明与运行时真实能力没有形成单一事实源。**
   部分 Source Type 可以显示为 GA/Beta、展示能力并进入配置流程，但没有对应的可执行 Runtime Adapter。用户看到的是“产品支持”，实际可能只能保存配置或执行连接测试。

2. **P1：官方能力矩阵尚未被建模为一等运行契约。**
   Batch、Iceberg、Streaming、CDC、Media、Export、Webhook、Virtual Table、Virtual Media、Source Exploration、Use in Code、HyperAuto 等能力目前主要是字符串标签、零散实现或完全缺失，不能仅凭目录字段证明可用。

3. **P1：Sync 的主要产物仍偏向平台内部 Snapshot/Mirror。**
   官方设计把 Dataset、Stream、Media Set、Iceberg Table 等作为明确目标资源，并由构建系统提供事务语义；当前通用连接器尚未形成等价的目标资源和统一事务提交协议。

4. **当前运行态存在独立的验收阻塞。**
   Data Connection 页面停留在“正在加载配置注册表”。PostgreSQL 容器、Schema 和关键索引检查均正常，连接数也未耗尽，但 API 日志持续出现应用侧数据库连接获取超时。它不是官方设计差距，却会阻止 UI/API 验收。

因此，现阶段不应把 Data Connection 定义为“没有”，更准确的表述是：

> 已有可扩展、受治理的连接执行框架和若干真实连接器，但产品目录、能力契约、目标资源语义和端到端可用性尚未完全收敛。

## 2. 官方设计基线

本次对照不只使用单个 Core concepts 页面，还纳入了架构、安全、Sync 和 HyperAuto 文档：

- [Data Connection core concepts](https://www.palantir.com/docs/foundry/data-connection/core-concepts/)
- [Data Connection architecture](https://www.palantir.com/docs/foundry/data-connection/architecture/)
- [Connection security](https://www.palantir.com/docs/foundry/data-connection/connection-security/)
- [Set up a batch sync](https://www.palantir.com/docs/foundry/data-connection/set-up-sync/)
- [HyperAuto overview](https://www.palantir.com/docs/foundry/hyperauto/overview/)
- [HyperAuto architecture](https://www.palantir.com/docs/foundry/hyperauto/architecture/)

官方模型的核心不是“连接器卡片”，而是以下受治理链路：

```text
Source Type / Connector
        |
      Source
   /     |      \
Credential Worker Egress Policy
              |
       Direct / Agent Proxy
              |
    Capability execution
              |
Dataset / Stream / Media / Iceberg /
Export / Virtualization / Code / HyperAuto
```

其中：

- Source 保存外部系统位置、配置和凭据，并绑定 Connector、Worker 和网络策略；
- Foundry Worker 是推荐执行方式；
- 私网场景推荐 Foundry Worker + Agent Proxy，Agent 仅作为 WebSocket 网络隧道；
- Agent Worker 属于 Legacy；
- 一个 Source 可以使用 Direct 和 Agent Proxy 等网络策略；
- Batch Sync 写入 Foundry Dataset，支持手工或计划运行，并具有事务语义；
- 官方能力矩阵覆盖结构化、非结构化、流式、虚拟化、导出和代码使用；
- HyperAuto 是面向 SAP 的上层能力，依赖 SAP 元数据提取、原始数据摄取、语义模型和 Ontology 生成，不是通用连接器的别名。

## 3. 当前实现盘点

### 3.1 已有核心对象与治理边界

主要证据：

- `packages/shared/src/data_connection_core.ts`
- `apps/api/src/data_connection/README.md`
- `apps/api/src/routes/data_connection.ts`
- `apps/api/src/data_connection/catalog/source_type_definitions.ts`
- `apps/api/src/data_connection/registry/registry.ts`
- `apps/api/src/data_connection/scope/`
- `apps/api/src/data_connection/credentials/`
- `apps/api/src/data_connection/agents/`
- `apps/api/src/data_connection/egress/`
- `apps/api/src/data_connection/sync/`
- `apps/api/src/data_connection/writeback/`

当前共享模型已明确区分：

- `sourceKind`
- `authMode`
- `workerType`：`foundry_worker`、`agent_worker`、`local_runtime`
- `egressMode`：`direct_egress`、`agent_proxy`
- Source 级 `read`、`operate`、`manage` 权限
- Marking、Credential 引用、Sync Run、Artifact、Schedule、Audit

这些不是纯 UI 概念，后端已有路由、存储、权限检查和测试覆盖。

### 3.2 Source Type 目录

当前目录定义了 28 个 Source Type：

- 9 个 GA
- 11 个 Beta
- 8 个 Experimental

覆盖 PostgreSQL、S3、Redis、Snowflake、Salesforce、Kafka、REST API、Codebeamer、Windchill、Creo、MATLAB、OCEANS-X 等来源。

目录层包含 `batch`、`streaming`、`media`、`virtualTables`、`export`、`useInCode` 等能力描述，但这些描述目前不一定来自已加载 Runtime Adapter 的真实能力。

### 3.3 当前真实执行能力

经代码路径核对：

- PostgreSQL：具备真实配置、连接、发现、Schema、预览、运行和 CDC 路径；
- REST API / OCEANS-X：具备项目配置驱动的真实运行适配器；
- Codebeamer、Creo、MATLAB：通过 Connector Service / Agent Worker 路径提供较完整操作；
- Windchill：具备同步、Ontology 投影和独立的受治理 Action 路径；
- S3、Redis 等内置适配器的部分操作仍以测试、发现、预览或计划为主，不能从目录标签推断完整 Sync 可用；
- 安装插件可以扩展 Runtime Adapter，平台运行时会加载内置适配器、制造业 Seed 和已安装插件。

### 3.4 当前运行态

2026-07-28 的本地只读检查结果：

- API 与 Web 托管运行时均为 ready；
- `/api/ready` 返回 200；
- `/api/health` 返回 200，持久化状态为 PostgreSQL ready；
- PostgreSQL、Redis、Milvus、MinIO、etcd、Map PostGIS、Martin、Nominatim 容器均在运行；
- Schema baseline：77/77 匹配；
- Critical indexes：113/113 存在，无漂移、无无效索引；
- PostgreSQL 当前连接：26/100，不是 `max_connections` 耗尽；
- 匿名访问 Data Connection API 返回 401，符合权限边界；
- 调查期间 API 构建产物 `apps/api/dist/server.js` 一度缺失，导致 API 和 Web 运行态不可用；
- 缺失产物的直接原因是一次完整 API compile 清理了 `dist`，随后被工作区中与本次 Data Connection 无关的测试类型错误中断；
- 在不修改无关测试的前提下重新生成可运行产物，并通过受管开发运行脚本完成重启；
- 重启后 API、Web、PostgreSQL 和基础设施均恢复 ready；
- 已登录浏览器中的 Data Connection 首页和来源类型目录均可正常加载；
- 浏览器控制台未发现 Data Connection 页面错误。

此前日志中的数据库连接获取超时没有在本次恢复后的 Data Connection 验收中复现。数据库本体始终可达且连接容量未耗尽，因此不再把它列为当前 Phase 0 阻塞。

## 4. 官方能力对照

| 官方设计项 | 当前系统证据 | 判断 | 优先级 |
| --- | --- | --- | --- |
| Source / Connector / Credential 分离 | 已有共享模型、注册表、凭据引用和 Source 存储 | 基本对齐 | - |
| Foundry Worker | 已建模并用于连接执行 | 基本对齐 | - |
| Direct Egress | 已有 Egress Policy 和受控网络请求 | 基本对齐 | - |
| Foundry Worker + Agent Proxy | 已有 Agent 注册、心跳、租约、WebSocket 反向隧道和允许列表 | 较强对齐 | - |
| Agent Worker 标记为 Legacy | 当前仍作为若干工程连接器的重要执行方式，产品层未统一体现迁移方向 | 部分对齐 | P2 |
| 一个 Source 可组合多个网络策略 | 当前 Source 项目模型偏向单个 `egressPolicyId` | 有差距 | P2 |
| 凭据加密、浏览器不可见明文 | 浏览器只接收元数据/引用，后端解析 Secret | 基本对齐 | - |
| OIDC / Outbound Application / Cloud Identity | S3、OCEANS-X 等有局部实现，尚无通用身份契约 | 部分对齐 | P2 |
| Source Exploration | 有 Discover、Inspect Schema、Preview Records | 基本对齐 | - |
| Batch Sync 到 Dataset | 有 Snapshot/Mirror/Run，但通用目标不是一等 Foundry Dataset | 部分对齐 | P1 |
| 失败 Sync 不改变输出的事务语义 | 镜像投影有版本化/切换思路，尚未证明所有连接器和目标具有统一原子提交 | 部分对齐 | P1 |
| Incremental Sync | 有 `incremental` 模式，PostgreSQL 有 CDC；非通用 | 部分对齐 | P1 |
| Iceberg Sync | 未发现一等运行实现 | 缺失 | P1 |
| Streaming Sync | 目录有 Kafka/Redis 标签，未形成通用 Stream 运行和目标契约 | 缺失/声明先行 | P1 |
| Media Sync | 目录可声明，未发现原生 Media Set 同步运行时 | 缺失 | P1 |
| File/Table/Stream Export | 主要是目录和文案，未发现统一导出执行 API | 缺失 | P1 |
| Webhook | 已有受治理的出站 Webhook；与官方连接器 Webhook 全能力不完全等价 | 部分对齐 | P2 |
| Virtual Tables | UI 对未证明能力使用“Mirrored data”措辞；未发现外部表虚拟化/下推契约 | 缺失 | P1 |
| Virtual Media | 未发现运行实现 | 缺失 | P1 |
| Use in Code | 有目录标签，未形成 Code Repository、External Transform、Function、Compute Module 的统一 Source 导入契约 | 缺失 | P1 |
| HyperAuto | 无 SAP 连接器、SDDI、SAP 语义模型生成和 Ontology 自动生成链路 | 缺失 | P2，需后置 |
| Source 权限和 Marking | 已有 read/operate/manage、Marking 传播和冲突处理 | 较强对齐 | - |
| 运行、日志、阻塞项、计划 | 已有 Run、Operation、Audit、Blocker、Schedule | 基本骨架已有 | P2 完善 |
| Catalog 展示等于 Runtime 可用 | 当前不成立 | 核心缺口 | P0 |

## 5. 已确认的关键差距

### P0：Catalog 与 Runtime Adapter 不是同一事实源

`source_type_definitions.ts` 可以为 JDBC、REST、文件类来源生成通用配置契约；前端只要看到非 Planned 且存在配置定义，就可能允许进入创建流程。

但 `configured_source_runtime.ts` 当前只为少数 Source Type 建立项目配置驱动的真实运行适配器，其他来源必须依赖实际插件适配器。由此可能出现：

```text
目录显示 GA + 支持 Batch
          ↓
用户可以填写并保存 Source
          ↓
运行时没有对应 Adapter / 没有 run 能力
```

这会直接破坏产品可信度，也是最先需要修复的差距。

建议：

1. Registry 响应同时返回 `declaredCapabilities` 与 `effectiveCapabilities`；
2. `effectiveCapabilities` 只能由当前租户实际加载的 Adapter/Plugin 推导；
3. 没有真实 Adapter 时强制标记为 `planned` 或 `configuration_only`；
4. Create、Test、Discover、Preview、Plan、Run、Export、Writeback 分别按真实操作能力启用；
5. UI 不得仅根据 Source Type 字符串或营销目录启用功能。

### P1：能力模型过于“字符串化”

当前 `manual | batch | incremental | derived | webhook` 主要描述同步模式，不能完整表达官方能力。

建议建立类型化能力协议：

```ts
type DataConnectionCapability =
  | BatchSyncCapability
  | IcebergSyncCapability
  | StreamingSyncCapability
  | CdcCapability
  | MediaSyncCapability
  | ExportCapability
  | WebhookCapability
  | VirtualTableCapability
  | VirtualMediaCapability
  | SourceExplorationCapability
  | CodeImportCapability
  | HyperAutoCapability;
```

每种能力至少声明：

- 执行位置与支持的 Worker；
- 输入选择与 Schema 契约；
- 输出资源类型；
- Snapshot / Append / Incremental / CDC 语义；
- Checkpoint、重试、取消和最大运行时间；
- 原子提交或补偿语义；
- 权限、Marking、Lineage 和 Audit；
- 可用的 Test / Discover / Preview / Plan / Run 操作。

### P1：缺少统一的一等目标资源协议

目前 Snapshot、Artifact 和 Mirror 很有价值，但不应替代 Dataset、Stream、Media Set、Iceberg Table 等产品对象。

建议增加 `MaterializationTarget`：

```text
dataset
stream
media_set
iceberg_table
virtual_table
virtual_media
external_export
```

Sync Run 必须对目标资源执行：

1. 创建 staging version；
2. 写入和校验；
3. 提交 lineage、schema、marking；
4. 原子切换 active version；
5. 失败时保留旧输出并清理 staging。

### P1：导出、虚拟化和 Use in Code 尚未闭环

这些能力不能只作为 Connector 的展示标签，需要真正接入平台资源：

- Export：文件、表、流的统一计划、审批、审计和执行；
- Virtual Table：查询下推、凭据代理、查询限制、审计和资源注册；
- Virtual Media：元数据索引、按需读取和权限传播；
- Use in Code：Code Repository、External Transform、Function、Compute Module 的显式 Source Binding；
- 所有路径继续执行租户范围和 Source 权限检查，禁止绕过 Data Connection Registry。

### P2：身份与网络策略仍需产品化收敛

当前已有安全边界，但与官方模型相比仍应补齐：

- 通用 OIDC、Outbound Application、Cloud Identity；
- 一个 Source 绑定多个 Egress Policy；
- Direct 与 Agent Proxy 的可测试路由选择和故障转移；
- Agent Worker 的 Legacy 标识、限制说明和迁移路径；
- TLS 协议/套件的明确策略与诊断输出。

### P2：HyperAuto 应作为 SAP 垂直能力后置建设

HyperAuto 不是“再加一个 Source Type”。官方 HyperAuto 至少包含：

- SAP 元数据和数据摄取；
- SDDI 等语义模型；
- Ontology 自动生成；
- SAP 更新后的增量更新；
- 可追踪的数据和语义资产；
- 面向 ERP 工作流的上层应用。

在以下条件完成前，不建议增加 HyperAuto UI 或营销入口：

1. SAP Connector 具备真实 Batch/CDC；
2. Dataset/目标资源事务协议已稳定；
3. 元数据图和语义资产具有版本、Lineage 和权限；
4. Catalog 与 Runtime 能力已经统一；
5. 端到端 SAP 测试环境可重复验证。

## 6. 当前实现中应保留的优势

后续演进不应推倒重来，以下部分值得作为基础继续扩展：

- 租户范围要求 `organizationId + spaceId`，缺失时 fail closed；
- Source 级 read/operate/manage 权限；
- Marking 向 Snapshot、Artifact、Mirror 和对象投影传播；
- Secret 只以引用和元数据暴露给浏览器；
- Worker 与 Egress 分离；
- Agent 注册、心跳、租约、允许列表和 WebSocket Proxy；
- Adapter 的 Test、Discover、Schema、Preview、Plan、Run 分层；
- Writeback 与读取分离，并受审批/治理约束；
- PostgreSQL CDC、镜像版本和 Ontology 投影；
- UI 对未证明的能力使用“Mirrored data”等谨慎表述。

## 7. 推荐实施顺序

### Phase 0：恢复可信的产品入口

- 修复当前 Registry 页面加载阻塞；
- 让 Catalog 状态和能力由实际 Runtime Adapter 推导；
- 禁止无 Runtime Adapter 的 Source Type 进入“可用”状态；
- 提供每个 Source Type 的操作矩阵诊断端点；
- 浏览器验收 Source 创建、连接测试、发现、预览和运行。

### Phase 1：统一能力与目标契约

- 引入类型化 Capability；
- 引入 `MaterializationTarget`；
- 建立通用 staging/commit/abort 协议；
- 统一 Checkpoint、重试、取消、超时、Lineage、Marking 和 Audit；
- 将 PostgreSQL 的成熟能力抽象为可复用协议，而不是直接复制实现。

### Phase 2：补齐官方横向能力

建议顺序：

1. 通用 Batch Dataset Sync；
2. Streaming + CDC；
3. File/Table/Stream Export；
4. Media Sync；
5. Virtual Table / Virtual Media；
6. Use in Code；
7. Iceberg Sync。

### Phase 3：建设 SAP / HyperAuto

- SAP Source 与真实测试环境；
- SAP 元数据抽取；
- SDDI/语义模型；
- Ontology 生成与增量更新；
- 上层 ERP 应用和治理工作流。

## 8. 验收标准

每个 Source Type 在宣称可用前，至少应通过：

1. **目录真实性**：UI 状态、能力和实际加载 Adapter 一致；
2. **身份与租户**：无组织/空间范围时所有读取、调度、Webhook 和缓存路径 fail closed；
3. **连接**：Test Connection 使用真实凭据和真实网络路径；
4. **发现与预览**：结果来自真实来源，不使用 fixture 冒充；
5. **执行**：Plan 与 Run 都存在，或 UI 明确标记只读/仅预览；
6. **事务性**：失败运行不改变 active output；
7. **治理**：权限、Marking、Lineage、Audit 贯穿源和目标资源；
8. **网络**：Direct、Agent Proxy、Agent Worker 行为与声明一致；
9. **故障处理**：日志包含可定位阶段、连接器错误和重试信息；
10. **运行态**：API、页面、数据库和真实连接器端到端验证全部通过。

对于 HyperAuto，还必须额外验证 SAP 元数据、原始数据、语义模型、Ontology 和增量更新链路，不能只验证页面入口。

## 9. 本轮未完成或需进一步验证的事项

- 尚未逐个使用真实外部系统验证 28 个 Source Type；
- 尚未证明所有 Snapshot/Mirror 运行都具有官方 Batch Dataset 等价的原子事务语义；
- Agent Worker 连接器是否具备迁移到 Foundry Worker + Agent Proxy 的条件，需要逐连接器评估；
- TLS 套件、证书和外部系统握手策略需要单独做安全测试；
- 此前已发现并修复多租户 fail-closed 与缓存范围问题，但持久化查询过滤仍应继续做全路径审计。

这些项目在验证完成前应标记为“待验证”或“设计债务”，不应写成已确认支持。

## 10. Phase 0 实施进度（2026-07-28）

已完成：

- Source Type 增加 `declaredStatus`、`declaredCapabilities`；
- Registry 根据已成功加载的 Adapter 和项目配置运行时工厂生成：
  - `runtimeAvailability`
  - `creationAvailability`
  - `effectiveOperations`
  - `effectiveCapabilities`
  - `runtimeAdapterIds`
  - `runtimeDiagnostics`
  - `runtimeSummary`
- Adapter 目录加载失败时，不把该 Adapter 当作有效运行证据；
- 只有真实 Adapter 方法或明确的配置来源运行时工厂操作才能形成有效能力；
- 没有运行证据但有配置 Schema 的 Source Type 自动降为：
  - `status = planned`
  - `runtimeAvailability = configuration_only`
  - `creationAvailability = unavailable`
- Source 创建 API 要求 `runtimeAvailability = executable` 且 `creationAvailability = wizard`；
- Web 创建向导使用相同条件 fail closed；
- 来源卡片只展示有效能力，不再展示未被运行时证明的导出、虚拟表、流等目录声明；
- 卡片说明改为本地化的运行时摘要；
- 平台预配置来源与向导可创建来源已明确区分。

浏览器验收示例：

- PostgreSQL：显示连接测试、来源探索、Schema、预览、计划和批量同步；
- Amazon S3：只显示连接测试、来源探索、Schema 和预览，不再宣称虚拟表或导出；
- Snowflake、Salesforce、Kafka、ABFS、FTP/SFTP：显示“已规划”，不可创建；
- 制造业样例：显示真实读取能力，同时明确为平台预配置、不可通过向导创建；
- Codebeamer：当前未加载 Connector Service，因此显示“已规划”；
- Windchill：当前已加载运行时，保留有效同步操作。

验证结果：

- Data Connection Registry、配置来源运行时和路由测试：34/34 通过；
- 前端 Source Creation 与 i18n 聚焦测试：43/43 通过；
- Connector Adapter 与 Registry Materialization 测试：14/14 通过；
- Shared package build 通过；
- Data Connection 相关 `git diff --check` 通过；
- API、Web、数据库和基础设施运行态 ready；
- 已登录浏览器页面加载和目录状态验证通过。

全仓 API/Web typecheck 仍有本次范围外的 Action、Ontology、Logic Function、Code Repositories 测试类型错误；未将这些无关错误计入 Data Connection Phase 0 的完成证据。

## 11. Phase 1 契约进度（2026-07-28）

已建立第一版类型化协议：

- `DataConnectionCapabilityKind`：
  - `batch_sync`
  - `iceberg_sync`
  - `streaming_sync`
  - `cdc_sync`
  - `media_sync`
  - `file_export`
  - `table_export`
  - `stream_export`
  - `webhook`
  - `virtual_table`
  - `virtual_media`
  - `source_exploration`
  - `use_in_code`
  - `hyper_auto`
  - `governed_writeback`
- `DataConnectionCapabilityAvailability`：
  - `available`
  - `conditional`
  - `planned`
- `DataConnectionMaterializationTargetKind`：
  - 官方目标：`dataset`、`stream`、`media_set`、`iceberg_table`、`virtual_table`、`virtual_media`、`external_export`
  - 当前内部目标：`connector_snapshot`、`mirror_dataset`
  - 写回目标：`external_system`
- `DataConnectionCapabilityContract` 明确声明：
  - Capability 类型和可用状态
  - 所需操作
  - Worker 类型
  - 目标资源类型
  - Transaction 类型
  - 前置条件
  - 当前限制
- `DataConnectionSync` 增加可选的类型化 `materializationTarget`。
- Registry 构建时为每个 Sync 实体化目标：
  - 真实 Capability Contract 支持镜像输出时使用 `mirror_dataset`；
  - 没有镜像输出契约时保守回退到 `connector_snapshot`；
  - 配置中已有显式类型化目标时保持原值。
- `DataConnectionSyncRunRecord` 和 `DataConnectionSyncSnapshot` 现在同时保留：
  - 向后兼容的字符串 `target`；
  - 类型化 `materializationTarget`；
  - 多 Artifact 运行的 `materializationTargets`；
  - `materialization` 事务记录。
- 新增事务阶段：
  - `not_started`
  - `staged`
  - `validated`
  - `committed`
  - `aborted`
  - `dry_run`
- 非 dry-run 的成功执行在原子提交前写入 `staged` 审计事件。
- 每次执行使用稳定的 `versionId` 在现有 Data Connection 审计流中建立租户隔离、事件溯源的 staging version 状态；事件包含目标 Dataset、24 小时到期时间和诊断。
- `validated`、`committed`、Run、Snapshot、Mirror 行与 DatasetKernel active view 在同一个持久化批次中提交。
- 主提交失败时单独写入 `aborted` 审计事件并继续抛出原始错误；失败批次不会切换 active output。
- 新运行开始前回收当前租户内已过期的 staging version，将其原子转为 `aborted` 并记录 `staging_expired`。
- 同一 `versionId` 的 committed 重放不会重新打开 staging；已经 aborted 的版本 fail closed，不允许复活。
- 被阻塞的运行记录为 `aborted`，dry-run 记录为 `dry_run`，两者都不会冒充已提交输出。
- Snapshot 的 schema/content digest 已纳入类型化目标和物化事务信息。
- 项目范围运行会把内部 Mirror 输出提升为真正的 Project Dataset Resource：
  - `resourceType = dataset`
  - 稳定 `projectId/resourceId`
  - `project-dataset://` 路径
  - DatasetKernel committed transaction
  - DatasetKernel active view
  - Project Resource、Mirror、Ontology projection 和 active view 同批原子发布
- 多 Artifact / 多 Object Type 运行会公开多个相互隔离的 Dataset targets，Run 中声明的 resource IDs 与实际 Mirror Project Resources 完全一致。

当前运行时映射：

- PostgreSQL：
  - `source_exploration = available`
  - `batch_sync = available`
  - `cdc_sync = conditional`
  - CDC 明确要求专用 logical decoding slot、`wal_level=logical` 和单表绑定；
  - Batch/CDC 目标声明为 `connector_snapshot + mirror_dataset + dataset`；
  - `dataset` 明确要求 project-scoped run；无项目范围时仍保守使用 Snapshot/Mirror。
- REST/OCEANS-X：
  - `source_exploration = available`
  - `batch_sync = available`
  - 同样支持 project-scoped Dataset target；无项目范围时使用 Snapshot/Mirror。
- 其他已加载 Adapter：
  - 根据真实操作推导 `source_exploration`、`batch_sync`、`governed_writeback`；
  - 没有运行操作时不生成有效 Capability Contract。

仍待实施：

- 创建一等 Stream、Media Set、Iceberg、Virtual 和 Export 目标；
- staging version 当前通过 Data Connection 专用审计事件流恢复，遵守 PostgreSQL 禁止通用 record 存储的治理边界；尚未提供面向用户的 staging Dataset 读取界面；
- 将 staging 超时回收从“每次运行前触发”扩展为独立后台 worker 和运维可观测指标；
- 为每个能力建立独立执行器、Checkpoint、重试、取消、Lineage、Marking 和 Audit 契约；
- 只有完成上述执行面后，才能把对应能力从 `planned` 提升为 `available`。

验证结果：

- PostgreSQL Batch/CDC 只在 project-scoped 前置条件下声明 `dataset` 目标；
- 类型化多目标、Dataset Resource 身份一致性、持久化 staging version、租户隔离超时回收、幂等终态保护、Snapshot 传播、失败 abort 与原子 Mirror 发布聚焦测试通过；
- Shared build 通过；API 全仓检查未报告 Data Connection 错误，但仍被本次范围外的 Action、Ontology 与 Code 既有错误阻塞；
- 既有原子失败测试继续证明提交失败不会持久化完成 Run，也不会切换 active output。

## 12. PostgreSQL CDC 与 Source Mirror 连续执行进度（2026-07-28）

本轮先核对了真实实现顺序，没有把 CDC 重新包装成未经证明的“exactly once”：

- PostgreSQL logical decoding 使用 `pg_logical_slot_peek_changes` 读取，不在读取阶段消费 slot；
- Mirror/Dataset 原子物化成功后才持久化新的 LSN checkpoint；
- 下一次运行先使用 `pg_replication_slot_advance` 推进到上次已提交 checkpoint，再读取后续变化；
- 因此当前正式声明为 `at_least_once`，不声明端到端 exactly-once；稳定主键和幂等投影仍是重放正确性的前提。

已新增 `DataConnectionContinuousExecutionContract`，PostgreSQL `cdc_sync` 现在显式声明：

- `checkpointKind = postgres_lsn`；
- `acknowledgment = after_atomic_materialization_commit`；
- 单 active consumer 租约；
- 保留 checkpoint 的指数退避；
- cooperative cancellation：暂停阻止新任务派发，已完成原子提交的运行仍安全推进 checkpoint。

Source Mirror checkpoint worker 已补齐：

- dispatch 前读取最新状态并持久化 `running + leaseOwner + leaseExpiresAt`；
- 生产服务通过 tenant/project/checkpoint advisory lock 串行化同一 checkpoint 的 claim、执行与终态写入；
- 已过期租约可恢复，并记录原 lease owner 诊断；
- 成功后清理租约和连续失败状态，更新 committed checkpoint；
- 失败后保留原 checkpoint，写入 `replay_required`、失败原因、失败次数和指数退避时间；
- 达到 operational policy 的最大连续失败次数后转为 `blocked`，要求人工恢复；
- `dryRun` 不 claim、不推进 checkpoint，也不写失败重放状态；
- 并发期间发生的 `paused` 状态不会被完成/失败回写恢复为 ready。

验证结果：

- Source Mirror worker 与 PostgreSQL capability contract 聚焦测试：17/17 通过；
- 包含 Connector Service 的组合聚焦测试：45/45 通过；
- 加入 checkpoint control、Data Connection route 和 Connector Service 回归后的聚焦集合：75/75 通过；
- Shared package build 通过；
- API 全量 typecheck 与 API canonical build 均通过；
- managed runtime 重新发布后，`/api/ready`、`/api/health` 与 Data Connection 页面均返回成功；未登录 Registry 请求返回 401，鉴权边界保持有效。
- checkpoint control 未授权 HTTP 请求返回 403，不能绕过项目访问边界。

本轮继续完成：

- Source Mirror worker 为每次执行创建独立 `AbortController`，并把 signal 传递到真实 connector runtime；
- 即使 connector 忽略 signal，Sync 仍会在 staging 和 atomic commit 前再次检查取消状态，禁止取消后切换 active output；
- heartbeat 最长每 5 秒检查持久化 checkpoint 状态并续租；发现 `paused`、记录消失或 lease owner 变化时 fail closed 并触发 abort；
- 新增 `pause | cancel | resume` checkpoint control API；路由使用项目 write/operate 权限并以认证 actor 覆盖请求体 actor；
- pause/cancel 保留 committed checkpoint 且不增加连续失败次数；resume 在活跃租约存在时返回 409，租约释放后转入 `replay_required`；
- 缺失 checkpoint 返回 404，缺失项目范围拒绝请求，取消指定原因不会被 worker 的通用错误覆盖。
- checkpoint health 聚合已增加 retry due、retry waiting、circuit open、active lease、expired lease 和最大连续失败次数；
- PostgreSQL checkpoint 表已增加规范化 `consecutive_failures` 字段及租户/项目/状态/调度/租约/失败次数联合索引，聚合查询不扫描 payload JSON；
- 新增的 `89_data_connection_checkpoint_operational_metrics` 基线模块已应用到开发数据库；schema status 显示本地与数据库 78/78 模块匹配、无 checksum drift；
- 运维指标已通过 Source Mirror health API 契约和 Mirror Kernel 向上暴露；critical/attention 分级区分到期重试、等待重试、熔断和过期租约。
- Data Connection 的来源“编辑同步”页已接入 source/project scoped health endpoint，展示到期重试、等待重试、熔断、活跃/过期租约、最大连续失败次数和本地化健康原因；
- 页面、客户端与多语言聚焦测试通过，Web 全量 typecheck 通过；真实浏览器在项目来源详情中验证健康卡片、六项指标和中文健康原因均已渲染。

最新发布状态：

- 当前受管开发运行时和存储容器保持 healthy；
- API 全量 typecheck 与 canonical build 已通过；受管开发运行时已重新发布；
- 新 API/Web 进程 ready，`/api/ready`、`/api/health` 与 Data Connection 页面均返回 200。

仍待实施：

- 把相同连续执行协议扩展到未来 Streaming、Iceberg 和其他 CDC connector，不能仅复制 PostgreSQL 实现。

## 13. Source Mirror 健康告警进度（2026-07-28）

已完成 Foundry 收件箱范围内的持久化告警闭环：

- 新增租户隔离的 Alert、Event、Subscription 和 Notification 四类持久化记录及 PostgreSQL RLS；
- 支持 `attention | critical` 最低严重程度、启用/停用订阅以及触发/恢复通知；
- 严重度跨阈值时只通知匹配订阅，原因文本变化不会重复投递；
- 后台 Source Mirror projection worker 会周期性扫描已启用订阅，不依赖新的 checkpoint 到期才发现健康状态变化；
- 新启用或降低阈值后，如果当前已有持续中的告警，会补发当前状态，避免订阅者错过既有故障；
- 告警健康计算按 `projectId + sourceId` 聚合，不再错误地用 Source Resource ID 过滤 Mirror Resource；告警记录仍保留 Source Resource 身份用于审计；
- Source “编辑同步”页已经提供阈值选择、启用/停用和最近三条 Foundry 收件箱通知，并本地化健康原因。

验证结果：

- 告警、Connector Service 和路由聚焦回归：64/64 通过；
- PostgreSQL 持久化测试覆盖四张表、租户/项目/Source/User 过滤和写入；
- 数据库基线 79/79 匹配；新增告警表均启用并强制执行租户 RLS；
- 告警审计读取已改为顺序取数，避免单请求并发申请 3–5 个 PostgreSQL 连接并放大后台物化期间的连接池争用；
- 真实浏览器已验证健康状态、中文原因、阈值控件、订阅状态切换，以及“告警已触发”Foundry 收件箱通知；
- 真实数据库已验证同一 Source 的启用 Subscription、Active Alert、Event 和 Notification 均落库，Notification 为 `opened + attention`；
- API 全量编译和受管开发运行时重新发布通过，API/Web 均返回 200。

仍待实施：

- Email、Slack、Webhook 等外部通知目的地尚未实现；当前仅支持 Foundry 收件箱；
- 把相同健康与告警协议扩展到未来 Streaming、Iceberg 和其他 CDC connector。

## 14. Streaming 能力事实源第一轮收口（2026-07-28）

根据官方 Streaming Sync 与 Stream 设计，Streaming 不能等同于“支持 `runSync`”或目录中的 Kafka/Redis 标签。可用 Streaming 至少必须同时证明：

- 持续运行，而不是周期 Batch；
- 项目范围内的一等 `stream` 目标；
- 结构化 Schema，支持来源推断与显式覆盖，并拒绝不兼容记录；
- 吞吐与分区配置；单分区约 5 MB/s，压缩能力显式声明；
- 低延迟 Hot Buffer、可归档的 Cold Storage 和 Hybrid Read；
- 按行事务边界；
- 来源位置与算子状态 Checkpoint、租约、重试、暂停和取消；
- Extract 仅声明 `at_least_once`，不得把平台内部处理能力误写为端到端 exactly-once。

本轮已完成：

- `DataConnectionContinuousCheckpointKind` 增加 Kafka offset、Kinesis sequence、Pub/Sub ack id 和 Redis Stream id；
- 新增类型化 `DataConnectionStreamingExecutionContract`，覆盖目标、Schema、吞吐/分区、压缩和 Hot/Cold/Hybrid Storage；
- Registry 不再把任意 `runSync` 自动推断为 Batch；
- Streaming-only runtime 不会再同时产生伪造的 `batch_sync`；
- Streaming 契约缺少 `planSync + runSync`、一等 Stream 目标、Continuous Checkpoint 或核心 Streaming Contract 时强制降级为 `planned`；
- `effectiveCapabilities` 只接受非 Planned 的类型化运行契约，目录标签不能提升实际能力。

验证结果：

- Registry、Connector Service 和 Materialization 聚焦测试 41/41 通过；
- Shared build 与 API 全量编译通过；
- 新增测试证明不完整 Streaming 证据 fail closed，完整契约只发布 `streaming_sync`、不会发布 `batch_sync`。

仍待实施：

- Stream Project Resource 与独立 Stream Kernel；
- Hot Buffer、Cold Storage 归档和 Hybrid Read；
- Kafka 或其他消息队列的真实持续消费者与分区 Checkpoint；
- Start/Pause/Resume/Stop、运行指标和告警；
- 在以上执行面完成前，Kafka/Redis Streaming 必须保持 `planned`，不能仅凭目录声明为可用。

## 15. 项目级 Stream Kernel 与首个真实消费者（2026-07-28）

本轮继续按官方 Streaming Sync 的执行语义推进，没有把“有 Streaming 类型”误写为“已经可用”。

已完成的 Stream Kernel 基础：

- 新增独立 `DataConnectionStreamPersistence`，没有把高吞吐 Stream 记录塞入审计存储；
- 建立项目级 Stream Definition、Stream Record 和分区 Checkpoint 三类持久化事实；
- Stream Definition 与 `resourceType = stream` 的 Project Resource 在同一持久化批次中创建；
- Stream Definition 显式保存来源绑定，目前支持 `redis_stream + streamKey + consumerGroup`，凭据仍只从运行时 Secret/Connector 配置解析；
- Redis Stream 每个来源 key 当前严格对应一个平台分区；尚未实现的 Kafka 多分区能力不会借 Redis 实现冒充；
- 记录 ID 由 `streamId + partitionId + checkpointKind + sourceCheckpoint` 稳定派生；
- Stream Record 与其分区 Checkpoint 在同一 PostgreSQL 事务中提交；
- Schema digest、字段集合、字段类型、项目/资源/来源/Sync 身份和分区范围全部 fail closed；
- 不完整批次、缺少 Checkpoint、Schema 不兼容、身份冲突和非 Running 状态均拒绝写入；
- Hot/Cold tier 和 Hybrid Read 已建立持久化字段、索引与读取契约；当前 Cold 仍只是数据库分层标记，尚未完成对象存储归档，因此不能声称官方 Cold Storage 已完成；
- 三张 Stream 表都启用并强制执行租户 RLS。

首个真实消息队列消费者：

- 使用仓库已有的官方 Redis 客户端实现 Redis Streams Consumer Group；
- 使用 `XAUTOCLAIM` 恢复 pending 消息，再读取新消息；
- Consumer Group 首次创建时从 PostgreSQL 中已提交的分区 Checkpoint 恢复，不把 Redis group 自身当作唯一事实源；
- 同一租户、项目、Stream、分区通过 PostgreSQL advisory lock 保证单活动消费者；
- 只有 Stream Record 与 Checkpoint 原子提交成功后才执行 `XACK`；
- 提交后取消或 `XACK` 失败时保留 pending 消息，下一次通过稳定 Record ID 幂等重放；
- 每个批次重新读取持久化 Stream Definition；远程 Pause、Stop 或 Block 后，其他进程的旧 worker 会在下一批停止消费；
- 已实现持续循环、Start/Pause/Resume/Stop、指数退避、连续失败熔断和运行指标；
- 新增项目权限与租户边界内的 Stream 创建、记录读取、控制和指标 API。

验证证据：

- Stream Kernel、PostgreSQL persistence、Redis consumer、worker、worker registry 与 HTTP route 聚焦测试 31/31 通过；
- Redis consumer 与 checkpoint 恢复补充测试通过；
- 真实开发 Redis 已完成 XADD → Consumer Group → Kernel commit stub → XACK 冒烟，pending 数为 0；临时 Stream 已删除；
- 开发 PostgreSQL schema 基线 80/80 匹配、无 checksum drift；
- 三张 Stream 表真实验证 `row_security = true` 且 `force_row_security = true`；
- 使用应用角色在事务内写入烟测 Definition：本租户可见 1 条，切换到另一租户后可见 0 条，事务随后回滚；
- Web 已增加来源级 Stream Runtime 卡片、状态与指标、最近记录数和 Start/Pause/Resume/Stop 控件；客户端与来源页聚焦测试 54/54 通过；
- 真实浏览器首次验收暴露 Runtime Services 漏挂 Stream Kernel/Worker Registry，已补齐装配并重启恢复；同一 Redis 来源再次加载后 `/streams` 成功返回空集合，不再显示 Kernel unavailable，浏览器控制台无 warning/error；
- API 与 Web 的 Streaming 聚焦测试均通过；当前全量 typecheck 仍被并行 Code、Map、i18n/operation 类型修改阻塞，这些报错不属于 Streaming 文件。

仍待完成：

- 真正的 Cold Storage 对象归档、归档清单、校验和与 Hybrid Read 合并；
- 在真实项目中创建持久化 Stream 后，对 Web 指标刷新、最近记录和 Start/Pause/Resume/Stop 做可见状态验收；
- Stream worker 的持久化告警/通知面；
- 真实项目 Stream 使用生产 Connector Secret 完成端到端 PostgreSQL + Redis 提交，而不只是 Redis transport 冒烟；
- Kafka topic、多分区 ownership、offset checkpoint 和 rebalance；
- 完成以上运行验收前，目录中的 Kafka/Redis Streaming 仍应保持 `planned` 或条件不可用。

## 16. Streaming Sync 创建入口与 Registry 一等投影（2026-07-28）

官方依据：

- [Set up a streaming sync](https://www.palantir.com/docs/foundry/data-connection/set-up-streaming-sync)：创建过程要求选择来源数据、项目输出位置，配置吞吐、Schema 与目标，然后 Create Sync，最后显式 Start；
- [Streams core concepts](https://www.palantir.com/docs/foundry/data-integration/streams)：Stream 是结构化项目资源，读取模型包含低延迟 Hot Buffer、文件系统支持的 Cold Storage 与 Hybrid Read；
- [Streaming guide](https://www.palantir.com/docs/foundry/data-integration/streaming-guide)：持续摄取、分区、Schema 与压缩属于 Streaming 主链，不应被普通 Batch Sync 入口替代。

本轮完成：

- Redis Streaming Sync 创建入口从 Batch keyspace Sync 行内移到来源级页面，避免把持续流错误建模成批量扫描的附属能力；
- 创建表单显式收集 Stream 名称、Redis stream key、consumer group、Hot retention、压缩和 Schema；当前没有来源 Schema 推断证据，因此只开放 `explicit`，不伪造推断结果；
- `syncId` 不再复用或依赖 Batch Sync；服务端独立分配 Streaming Sync 身份，并在同一批次创建 Stream Definition 与 Project Stream Resource；
- 创建 API 先读取租户/项目范围内的权威 Registry，拒绝不存在、跨项目或非 Redis 来源，也拒绝客户端复用现有 Sync ID；
- `DataConnectionSyncMode` 增加 `streaming`；
- Scoped Registry 每次从 Stream persistence 读取同一租户、空间和项目的 Definitions，并投影为一等 `DataConnectionSync`：
  - `mode = streaming`
  - `transactionType = append`
  - `materializationTarget.kind = stream`
  - `schedule = Continuous`
  - 来源的 `syncIds` 回链到该 Streaming Sync；
- Registry 投影遇到不可见来源或 Sync ID 冲突时 fail closed：不覆盖已有 Sync，只记录明确治理缺口；
- 同一 Redis 来源可显示多个持久化 Stream；创建第一个 Stream 后创建入口仍然保留，不再只展示或允许一个 Stream。
- `streaming` Sync 明确从 Batch 执行面分流：不进入“立即运行同步”或批量 Planner 的 runnable 集合，只能使用 Stream Runtime 的 Start/Pause/Resume/Stop；来源同步列表仍保留一等 Sync 身份与目标信息。
- 运行中 Stream 每 5 秒同时刷新 worker 指标与最近记录，不再只刷新计数器而让提交后的记录视图停留在首次加载状态。

验证证据：

- Stream Kernel、Redis consumer、worker、worker registry、PostgreSQL persistence 与 HTTP route：33/33 通过；
- Registry projection 与 registry materializer：11/11 通过，包含租户/项目过滤、不可见来源和 Sync ID 冲突；
- Web 客户端、运行策略与来源页：76/76 通过，包含同一来源同时显示两个 Stream、继续提供创建入口、Streaming Sync 不显示 Batch Run 操作，以及运行中指标与最近记录同步刷新；
- Shared package build 通过；
- API 全量类型检查没有报告本次 Data Connection/Streaming 文件错误，当前仅被并行 Code test runner 的既有联合类型错误阻塞；
- Web 全量类型检查仍被并行 Code、Ontology、Map、i18n 和旧 Data Connection operation 映射错误阻塞；聚焦测试已独立通过。
- API 产物已显式验证包含 Stream Registry projection 与新 route，受管运行时重新发布后 `/api/ready`、`/api/health` 均 healthy，Web 返回 200；
- 真实登录浏览器已在 Redis 来源“编辑同步”页验证来源级创建表单，Stream 名称、来源 key、消费者组、Hot retention、压缩、单分区吞吐、显式 Schema 和 Create 按钮均正确渲染，未出现 `Kernel unavailable` 或页面错误提示。

下一步验收：

- 使用真实项目 Connector Secret 创建有意义的项目 Stream，完成 Start → Redis XADD → PostgreSQL commit/checkpoint → XACK → 页面指标/最近记录的可见闭环；
- 用上述持久化 Stream 在真实 Registry 响应和来源同步列表中验证 `mode = streaming`、`materializationTarget.kind = stream` 与来源 `syncIds` 回链；
- 增加 Stream worker 持久化告警与 Foundry 收件箱通知；
- 实现真正的对象存储 Cold Storage、归档清单、校验和及 Hybrid Read；
- 再扩展 Kafka topic、多分区 ownership、offset checkpoint 与 rebalance。

## 17. Stream 独立运行健康事实源（2026-07-28）

本轮先审计了 Source Mirror 告警复用边界。现有 Alert、Event、Subscription、Notification 表和后台 sweep 都绑定 Mirror 健康聚合；如果把 Stream 订阅直接写入这些表，Mirror sweep 会使用错误的健康计算处理 Stream，因此没有复用或伪装。

已完成：

- 新增独立 `DataConnectionStreamHealthResponse`，按租户、空间、项目和 Stream 身份读取持久化 Definition 与分区 Checkpoint；
- 健康状态分为 `healthy | attention | critical`；
- 运行健康原因覆盖 worker/检查点 blocked、过期租约、连续失败阈值、需要 replay、重试中、进程重启后需要恢复，以及 Definition/Checkpoint 状态不一致；
- `running` Definition 在没有本地 worker 且没有活跃租约时报告 `stream_worker_recovery_required`，不再把进程重启后的零计数指标误当作正常运行；
- 主动 `paused` 或 `stopped` 不会被当作故障；
- 新增项目读权限内的 `GET /api/data-connection/streams/:streamId/health`；
- Stream 页面在首次加载和每 5 秒轮询时同时刷新 metrics、records 与 health，展示本地化健康标签、活跃/过期租约和原因。

验证证据：

- Shared package build 通过；
- Stream worker registry 与 HTTP route 聚焦测试 10/10 通过；
- Web 客户端、运行策略与来源页聚焦测试 76/76 通过；
- 测试覆盖过期租约、连续失败阈值、重启后恢复缺口、主动暂停健康状态以及 health route 的项目范围传播。

仍待完成：

- 建立 Stream 专属持久化 Alert、Event、Subscription、Notification 表与强制租户 RLS；
- 后台周期 sweep、Foundry 收件箱订阅/触发/恢复通知；
- 数据库基线、真实 RLS、受管运行时和浏览器健康卡验收。

## 18. Stream 持久化告警与路由领域收口（2026-07-28）

本轮已关闭第 17 节所列的 Stream 告警、通知、数据库与受管运行时缺口，并把原先堆积在 Data Connection 总路由中的 Stream 端点按领域拆出。实现继续以 Stream worker/checkpoint 为事实源，没有复用或伪装 Source Mirror 健康状态。

已完成：

- 新增 Stream 专属 Alert、Event、Subscription、Notification 四张持久化表，组织、空间、项目、Stream 和用户范围均显式写入，不提供租户默认值；
- 四张表启用并强制 PostgreSQL RLS，写入发生身份冲突时失败关闭；
- 实现 `open → update → resolve` 告警状态机、严重度阈值通知、新订阅者回填，以及 Foundry 收件箱通知记录；
- 新增受管后台 sweep，按 Stream worker/checkpoint 健康事实周期协调告警；
- 提供项目范围内的告警查询、订阅更新和手动协调 API，并继续执行认证与项目写权限检查；
- Stream 页面在轮询健康事实时同步加载告警，展示活跃告警和通知数，并允许当前用户开启或关闭收件箱通知；
- 将全部 Stream HTTP 端点及其请求校验抽至独立 `data_connection_stream_routes.ts` 领域模块；总路由不再承载 Stream 实现细节；
- 架构检查新增 Stream 路由领域边界和后台告警 worker 接线约束。

验证证据：

- API Stream 健康告警、后台 projection、worker registry、HTTP route 和 PostgreSQL persistence 聚焦测试共 22/22 通过；
- Web Data Connection 客户端和来源实时页聚焦测试 57/57 通过，Shared build 与 API TypeScript 编译通过；
- 数据库基线状态为 81/81，无缺失模块和漂移；
- 使用应用角色进行真实 RLS 事务检查：组织 A/空间 A 可见订阅记录为 1，切换到组织 B/空间 B 后为 0，事务最终回滚；
- API 与 Web 受管运行时 healthy；真实登录浏览器可正常打开 Redis 来源的 Stream Runtime 创建表单，未发现控制台错误。

本节结束时的剩余边界（Cold Storage 已由第 19 节关闭）：

- 当前数据库没有已持久化的项目 Stream，因此未制造虚假 Stream 来演示通知按钮；仍需使用真实项目 Connector Secret 完成 Start → Redis XADD → PostgreSQL commit/checkpoint → XACK → 页面指标、记录和告警通知的验收；
- 当时 Cold Storage 仍只是保留策略语义，不等同于真实对象存储归档；对象归档、清单、校验和及 Hybrid Read 已在第 19 节补齐；
- Kafka topic、多分区 ownership、offset checkpoint 与 rebalance 属于后续连接器扩展，不计入本轮单分区 Redis Stream 告警闭环。

## 19. Stream Cold Storage 收口（2026-07-28）

本轮按 [Streams core concepts](https://www.palantir.com/docs/foundry/data-integration/streams) 所描述的 Hot Buffer、文件系统支持的 Cold Storage 和 Hybrid Read 语义完成冷归档。当前交付边界仅包含现有 Redis Stream 的冷归档闭环；Kafka 和更多连接器已由产品决策明确排除，不再作为本轮待办。

已完成：

- 新增租户、空间、项目和 Stream 精确范围内的归档清单，保存 Blob 引用、后端类型、JSONL 格式、SHA-256、字节数、记录数和时间范围；
- 到期 Hot 记录先写入平台 Blob Store，再在同一数据库事务中提交归档清单并把精确记录转为 Cold 索引；Cold 数据库行不再保留原始 payload；
- 平台 Blob Store 默认支持本地文件系统，并可沿用既有 S3/OSS 配置；这与官方“filesystem-backed Cold Storage”边界一致；
- Hybrid Read 先读取 Hot/Cold 索引，再按租户范围加载精确清单和 Blob，校验 SHA-256、大小、记录数及 Stream/来源/Sync 身份后恢复 Cold payload；
- 缺失清单、缺失 Blob、摘要或身份不匹配均失败关闭，不返回未经验证的冷数据；
- 新增受管后台冷归档 projection，按显式租户枚举活跃项目和 Stream，周期归档超过 `hotRetentionSeconds` 的记录；
- 新增项目读取权限内的归档清单 API；Stream Runtime 页面展示冷归档数量与已归档记录数；
- 移除 Stream Definition、Record 和 Checkpoint 租户列的数据库默认值；归档表启用并强制执行 RLS。

验证证据：

- API 冷归档、Stream Kernel、PostgreSQL persistence、后台 projection、Redis Secret 解析、worker registry 和 HTTP route 聚焦测试 36/36 通过；
- Web Data Connection 客户端和来源实时页聚焦测试 57/57 通过；
- API 完整构建通过；编译产物包含冷归档 worker 与项目级 Redis Secret runtime；
- 数据库基线状态为 82/82，无缺失模块或 checksum 漂移；
- 使用应用角色执行真实 RLS 事务检查：组织 A/空间 A 可见归档清单 1 条，切换到组织 B/空间 B 后为 0，事务最终回滚；
- 架构检查未报告 Data Connection、Stream 路由、冷归档 worker 或 Secret runtime 范围内的问题；仓库其他并行领域仍有独立架构告警；
- Web 全量类型检查当前被既有 `function_source_request` operation 映射缺口阻塞，未报告本轮冷归档客户端、页面或归档卡片错误。
- 受管运行时重建并重启后，`/api/ready` 与 `/api/health` 均返回 200，Web 返回 200；未认证访问归档清单路由返回 401，证明新路由已加载且认证边界生效。

收口边界：

- 当前数据库没有真实持久化 Stream 记录，因此没有伪造生产记录来制造归档文件；Blob 写入、清单提交、Hybrid Read 和篡改拒绝由确定性测试完成验证；
- 实际部署使用本地文件、S3 或 OSS 由平台现有 Blob Store 配置决定，归档实现没有硬编码外部存储身份；
- Kafka、多分区 ownership、offset checkpoint、rebalance 和更多连接器不再进入当前交付范围。

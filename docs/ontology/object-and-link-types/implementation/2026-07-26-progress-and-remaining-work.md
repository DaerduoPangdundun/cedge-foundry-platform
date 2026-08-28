# Object and link types：核心能力进展与剩余工作

日期：2026-07-26

## 当前结论

Object Type / Link Type 的日常建模核心能力已经基本完成。

当前实现已覆盖 Foreign Key、已有 Dataset Join Table、Backing Object、
自动生成 Join Table 和已成功部署的 Pipeline 输出 Join Table。共享契约、
创建与编辑界面、发布校验以及项目 Dataset/Object Index 运行时解析采用同一组
关系语义。

现阶段的主要工作不再是补核心表单，而是完成真实发布链路验收，并决定是否继续
投入派生关系、复杂对象化关系和高级物化等扩展能力。

## 2026-07-28 高级功能增量

### 自动 Join Table 候选事务、审批与激活闭环

- 关系行编辑不再直接覆盖 active view。提交动作先写入独立
  `candidate/<id>` 分支和不可变 Dataset Kernel `SNAPSHOT` 事务；当前资源时间戳、
  master 文件视图和运行时关系结果保持不变。
- Control Panel 审批载荷固定记录基线时间戳、候选事务、候选分支、文件 ID、
  SHA-256 和行数。审批前不能激活；拒绝、基线变化、摘要变化、对象引用漂移或
  Link Type 契约漂移均失败关闭。
- 审批通过后必须显式激活。激活在同一持久化批次中提交新的 active snapshot、
  资源激活证据和 Dataset Kernel active view；随后以 active transaction ID
  消费审批。若在激活后、消费审批前中断，可依据资源上的激活证据幂等恢复消费，
  不会创建第二个 active transaction。
- API 已移除直接保存关系快照的 PUT 路径；内部直接激活函数也已删除。前端改为
  “提交审批 → 查看候选状态 → 激活已批准候选”，不提供旧模式或自动降级。
- PostgreSQL candidate 写入已从通用项目文件域拆到独立模块；候选写入测试明确验证
  不执行 active 文件删除、写入或汇总刷新。当前相关可执行代码文件均不超过
  1,200 行。
- 发布证据视图已补齐：它交叉核对 Control Panel 审批与消费记录、候选分支、
  候选/激活事务、候选/激活文件 SHA-256、资源激活 metadata 和 Dataset Kernel
  active view。任何锚点漂移都会显示 `invalid`，不会降级为“已验证”。
- 历史激活不再因新版本发布而误显示为 conflict；审批消费账本会保留其不可变
  激活身份，并明确显示 `superseded`，当前版本则显示 `verified`。
- 聚焦验证：相关后端测试 18 / 18、前端测试 7 / 7；API 与 Foundry Web
  TypeScript 检查均通过。托管开发运行时的 API、Web 和基础设施已恢复 ready。
- 登录态真实页面确认 Ontology Manager 可用，当前“新加坡航运”项目有 30 个
  Link Types，但数据库中没有任何带 `generatedJoinTable` 契约的真实资源，因此本轮
  没有制造业务对象、关系行或审批来伪装证据页验收；可丢弃真实项目闭环仍待完成。

### 自动 Join Table 数据维护与 Object Index 引用治理

- Link Type 的 Datasources 页已提供自动生成 Join Table 的专用维护面板，支持
  CSV 导入、逐行编辑、删除、受治理快照保存和 Dataset Kernel 版本比较。
- 保存使用 `expectedUpdatedAt` 乐观并发控制；过期编辑返回 409，不覆盖其他建模者
  已提交的快照。
- 快照严格保持两列 schema，拒绝空键、重复关系对、额外字段、多活动数据文件和
  10,000 行以上维护请求。
- 维护端点从当前项目范围的已发布 Ontology 动态解析 Link Type、两端 Object Type、
  主键属性和生成资源契约，不硬编码业务身份。
- 每次读取和保存都会批量核对关系键；只有来源明确为
  `object_index_projection` 的查询结果可作为引用证据。对象缺失、Link Type 契约
  漂移、端点主键不一致、Object Index 不可用或查询退回源记录时均失败关闭。
- UI 明确显示已发布端点和本次 Object Index 核对键数量；服务端测试覆盖缺失对象、
  索引不可用、重复关系、并发冲突、历史快照和路由闭环。
- 当前聚焦验证：后端 8 / 8、前端 6 / 6；API TypeScript 检查通过。

### 专用 Link Type 编辑体验：第一阶段完成

- 新建与编辑 Link Type 统一使用四步专用向导：
  1. Relationship type
  2. Link resources
  3. Link type names
  4. Save location
- 编辑模式从当前 Link Type 回填关系方法、端点、属性映射、双侧名称和可见性，
  不再退回通用 Ontology 辅助资源表单。
- 已发布 Link Type 的稳定标识在编辑模式锁定，避免把“编辑”误变成新建另一个
  Link Type。
- 最终操作明确为保存未发布的 Foundry Config 草稿，不直接改写发布态定义。
- 每一步继续复用共享关系契约执行失败关闭校验；不完整或不兼容配置不能进入下一步。
- 组件与模型聚焦测试：16 / 16 通过。
- 登录态真实页面已使用当前项目中的 `decision-portcall` 验证：
  - 外键方法、`many_to_one` 基数、两端对象和主键映射正确回填；
  - 四步均可完成；
  - 项目和 `decision-portcall` 标识在最终页锁定；
  - 页面只提供“保存草稿”，验收过程中未提交草稿、未修改发布态。

### 专用 Link Type 编辑体验：字段差异与发布影响

- 编辑向导最终页现在调用项目范围内的服务端权威比较端点，不由浏览器自行推断
  发布影响。服务端以当前 active Link Type 为唯一基线，逐字段返回 before/after、
  影响类别、严重度、breaking 标志以及是否需要 Object Index 关系投影重物化。
- 元数据、双侧应用名称、API/runtime 契约、端点和 Join 数据契约分级处理；端点、
  Join 方法、基数和映射变化被识别为 critical，不伪造“受影响对象数量”。
- 基线缺失或重复、项目范围不一致、端点不可解析、关系映射不完整以及比较服务
  不可用时均失败关闭；检查完成前或存在 blocker 时不能保存草稿。
- 已发布 Link Type 的保存改走专用后端草稿端点。该端点在创建 Foundry Config
  草稿的同一请求中重新计算影响，并把 baseline/candidate SHA-256 摘要及逐字段
  影响快照持久化到草稿，不信任先前的浏览器结果。
- Promotion validation 会在每次校验和发布前以当前 active registry 重新计算影响。
  绕过专用端点、缺少快照、active baseline 漂移或草稿候选在快照后变化都会产生
  governance error，不能降级发布。
- 编辑器同时清理了已被四步专用向导取代的旧通用 Link Type 表单；相关代码按
  Link 选项解析、Value Type 表单、Value Type 版本语义、影响面板和服务端影响模型
  拆分，当前涉及的可执行代码文件均不超过 1,200 行。
- 当前聚焦回归：服务端影响分类与漂移门禁、前端模型和编辑向导共 31 / 31 通过；
  `git diff --check` 通过。全量 TypeScript 与 i18n 门禁仍有本分支其他并行功能的
  已知错误，未将其误报为本增量通过。
- 编辑态回填不再用端点 Object Type 的复数名伪造 Link Type 双侧复数显示名；
  共享契约允许为空的复数名在名称步骤也保持可选，避免无修改编辑产生
  `pluralDisplayName` 伪差异。
- 已在登录态真实项目“新加坡航运”的 `decision-portcall` 上完成只读专项验收：
  四步编辑器最终页显示“已发布 Link Type 的字段没有变化”，没有
  `pluralDisplayName` 或 `article` 差异，服务端影响检查完成后“保存草稿”可用。
  验收没有点击保存，没有创建草稿或修改发布态；全新浏览器标签无页面
  warning/error。
- 验收时托管开发运行时已重新构建并恢复：API `/api/health`、`/api/ready` 与
  Foundry Web 均返回 200，运行时状态检查确认 PostgreSQL、Redis、Milvus、
  Martin、Nominatim 及其文件密钥契约健康。

草稿差异摘要、逐字段发布影响提示和真实项目无修改编辑验收已经补齐。2026-07-28
又在可丢弃项目完成了一次会产生状态变化的 Foreign Key
“创建 → 草稿 → 校验 → 逐资源审批 → 发布 → 证据页 → 受治理回收”专项验收。

### Link Type 审批状态与发布证据联动

- Link Type 详情页新增独立“治理”页签，读取项目范围内的 Foundry Config
  Working State、保护策略、资源审批、合并检查和不可变 Ontology Version；
  不从当前 Link Type 展示字段反推审批或发布状态。
- 待处理草稿显示真实 phase、修订号、资源级审批进度与 merge-ready 状态，并
  复用统一“Review changes”工作流处理审批和发布；详情页本身不新增绕过治理的
  approve/publish 快捷操作。
- 发布证据只有在以下身份全部一致时显示 `verified`：
  1. Working State 已发布且明确影响当前 `link_type`；
  2. 不可变 Ontology Version 的 `workingStateId`、revision 和资源引用一致；
  3. Foundry Config 审计中存在同一 Ontology Version 与 published version 的
     `draft.published` 事件；
  4. 不可变版本具备 content hash。
- 任一证据缺失或漂移时显示 `incomplete` 和具体内部证据代码；没有发布记录时
  显示 `unavailable`，治理 API 失败时整块显示不可用，不回退到前端推断。
- 模型和详情集成回归 7 / 7 通过；连同字段影响链路的聚焦回归共 38 / 38
  通过，Foundry Web 全量 TypeScript 检查通过。四种语言的新词条一致，i18n
  门禁对 `linkGovernance` 无新增发现；全量 i18n 仍有其他并行 Map、Function、
  Data Connection 和 Code 文案的既存门禁。
- 本轮涉及的可执行代码、组件、模型和测试均不超过 1,200 行。原有 EN/ZH/JA
  Ontology 语言文件各 1,878 行，已机械拆为 7 行稳定聚合入口与两个 940 行词条
  模块；导出名称和 MessageKey 契约保持不变。
- 登录态真实项目“新加坡航运”的 `decision-portcall` 验收结果：
  当前无待审批草稿；Working State、不可变 Ontology Version 和发布审计三方
  身份一致，页面显示“已验证”，浏览器控制台无 warning/error。本轮只读验收
  未创建草稿、未审批、未发布。
- 可丢弃项目的状态变化验收已经固化为 Playwright E2E：
  - 在动态创建的临时项目中原子发布两个测试 Object Type 和一个
    `many_to_one` Foreign Key Link Type；
  - 每个保护资源都通过真实 Working State 审批，单管理员环境使用有明确原因的
    administrative override，不绕过资源策略；
  - 不可变 Ontology Version 的 content hash、Working State 身份以及
    `draft.published` 审计中的 `ontologyVersionId` / `publishedVersion`
    跨账本关联全部核对通过；
  - 浏览器打开同一临时项目的 Link Type“治理”页签并看到“已验证”；
  - 发布触发 Object Index 重建后，删除预检在 `indexing` 阶段按契约失败关闭；
    验收等待权威状态变为 `ready` 后才继续；
  - 删除两个临时 Object Type 时，按服务端返回的 recommended strategy 提交两条
    Schema Migration Plan 指令，再次完成逐资源审批和发布；Link Type 随端点受治理
    删除，活动 Registry 与临时项目均已回收；
  - 没有创建对象行或关系行，也没有直接修改数据库来伪装发布、索引或回收结果。
- 上述浏览器闭环 1 / 1 通过，用时 58.6 秒；Link Type 聚焦回归仍为
  38 / 38 通过。E2E 主文件 1,079 行，治理 helper 190 行，均低于 1,200 行。
- 最新 Foundry Web 全量 TypeScript 检查被并行 Map 标签编辑增量的三处错误阻塞：
  两处缺少 `relatedLinks`，一处缺少 `map.activeLinkedEventCount` MessageKey；
  本次 Link Type 文件没有新增 TypeScript 诊断。

## 已完成能力

### Object Type

- 属性区按属性类型、来源、显示、交互和依赖关系组织。
- 数据源、编辑策略和冲突解决使用可独立操作的宽布局。
- 对象类型修改进入 Foundry Config 草稿，不直接改写已发布定义。
- 发布边界继续校验对象端点、主键、属性类型和数据源绑定。

### Link Type 核心建模

- 双侧显示名、复数名、API 名和可见性进入统一模型。
- 新建 Link Type 使用四步向导：
  1. Relationship type
  2. Link resources
  3. Link type names
  4. Save location
- Foreign Key 仅允许 `one_to_one` 或 `many_to_one`。
- Foreign Key 目标属性必须是目标对象主键，且两侧物理类型兼容。
- Dataset 和 Backing Object 关系使用 `many_to_many`。
- 创建操作只生成 Foundry Config 草稿；发布端重新执行完整校验。
- 关系方法以共享契约中的 `joinMethod` 为准，不由前端或运行时自行推断业务身份。

### 已有 Join Table

- 显式记录支撑数据源、左右连接列和两端主键。
- 创建与编辑界面均可配置列映射。
- 发布端拒绝缺失数据源、重复连接列、错误端点主键和不兼容映射。
- 项目 Dataset 运行时按连接行解析目标 Object ID。
- 支撑数据不可访问、映射不唯一或目标无法解析时失败关闭。

### Backing Object

- 显式记录中间 Object Type 及分别指向两端的属性。
- 编辑器只提供与端点主键物理类型兼容的属性。
- 发布端拒绝缺失中间对象、重复属性、端点对象复用及类型不匹配。
- Object Index 物化时通过中间对象记录解析目标 Object ID。

### 自动生成 Join Table

2026-07-25 日志中早期记录的“自动生成 Join Table 延期”已经被后续增量覆盖，
当前不再属于缺失功能。

- 创建向导可以在已有 Dataset 和自动生成之间选择。
- 自动生成模式使用稳定的项目 Dataset 标识和固定双列 schema。
- Ontology 发布事务原子创建空的 `upload-files` Dataset 资源。
- 已存在资源只有在生成契约完全一致时才允许复用。
- 空表不会生成虚构关系；上传真实数据后才参与关系解析。

### Pipeline 输出 Join Table

- 只读取成功部署的 Pipeline artifact。
- 不读取草稿 preview 作为已发布关系数据。
- 按左右连接列唯一匹配输出。
- 零个或多个匹配均失败关闭。
- 继续受项目访问范围和 10,000 行上限约束。

## 2026-07-26 当前验证

- Link Type 前端模型测试：25 / 25 通过。
- 自动 Join Table 规划测试：3 / 3 通过。
- Ontology 发布校验与相关 API 聚焦测试：28 / 28 通过。
- 项目 Dataset Object Provider 运行时测试：13 / 13 通过。
- 上述后端聚焦测试合计：44 / 44 通过。
- Shared package build：通过。
- Foundry Web 全量 TypeScript 检查：通过。
- API 全量 TypeScript 检查：通过。
- Foundry Web production build：通过，4,410 modules transformed。
- `git diff --check`：通过。
- 托管开发运行时 API、Web、PostgreSQL、Redis 和相关基础服务处于 ready/healthy。
- 登录态 Ontology Manager 当前显示 56 个 Object Types、39 个 Link Types、
  0 个健康问题。

2026-07-25 日志中记录的 Foundry Web 与 API TypeScript 阻塞已经解除，不再是
当前 Object and link types 收尾门禁。

## PostgreSQL 存储根因修复与清理

本轮继续检查 Object Index 和 Data Connection 的真实 PostgreSQL 写入链。结论是，
此前约 17–19 GB 的主库并不是正常业务规模，主要由“全量快照反复写入、REST 行身份
不稳定、当前态与删除态混放、删除后未回收物理页”共同造成。

### 根因

1. Object Index 每次重建都会向 Dataset Kernel 再写一整份对象快照。
   - `foundry-platform` 命名空间曾累计 42 个事务和 1,361,772 条行事件。
   - 压缩能力虽然存在，但重建成功后没有自动排队，因此历史持续增长。
2. REST 镜像记录身份包含同步时间。
   - 同一条源记录每次同步都会获得新身份。
   - Snapshot 同步因此被误判为“旧行全部删除、新行全部插入”。
3. Data Connection 当前态表同时保存 active 行和 inactive 历史。
   - 行 payload 在当前表、事件表及 Dataset Kernel 中重复存储。
   - 无变化同步虽然最终没有业务变化，旧实现仍会把整份当前视图再次复制到
     Dataset Kernel。
4. PostgreSQL 的普通 `DELETE` 只产生可复用空洞，不会立即把文件空间还给系统。
   - 逻辑历史删除后，表文件仍保持数 GB，必须在停写窗口执行物理重写。

### 程序与存储模型修复

- REST 行身份改为稳定主键：
  - 配置存在 `primaryKeyPaths` 时，使用规范化复合主键。
  - 没有可配置业务键时使用规范化内容摘要，不再嵌入同步时间。
  - 缺失或重复的已配置主键失败关闭，不生成伪身份。
- Snapshot 镜像在写入前与当前态比较：
  - 未变化行不再写 upsert 事件。
  - 插入、更新、删除计数只反映真实变化。
  - 删除事件不再重复保存已删除 payload。
- Data Connection 存储拆分为：
  - active 当前行表；
  - 无 payload 的 tombstone 表；
  - changed-row 事件历史表。
- PostgreSQL 写入按 mirror 取得事务级 advisory lock，并拒绝晚到事件覆盖较新状态；
  删除与恢复会在当前表和 tombstone 表之间原子迁移。
- 已有 Dataset Kernel active view 且数据未变化时，只保存同步运行状态，不再复制
  Kernel 当前视图；首次空数据集和真实 Schema 治理变化仍保留受治理版本。
- Object Index 全局重建成功后自动排队 `object_index_compaction`。
- 指向旧 Ontology 版本的全局 Object Index 重建会直接取消，不再读取并写入一份
  已过期快照。
- 新增 `99_zz_data_connection_mirror_storage_v2.sql`，以追加式 baseline 模块完成
  主库迁移，未篡改已应用模块的 checksum。

### 实际清理

- Object Index 受管压缩累计删除 1,232,243 条冗余 Dataset Kernel 原语。
  - 当前保留 4 个受控事务和 129,567 条当前/保留快照行事件。
  - 最新 snapshot 与 active transaction 始终存在且一致。
- Data Connection 删除 305,675 条旧事件引用、305,675 条旧事件、
  152,791 条旧 tombstone，以及 93 条孤儿当前行。
- Data Connection Dataset Kernel 另删除 909 个旧事务和 289,260 条旧行事件。
- 最终 Data Connection 当前面：
  - 16,432 条 active 行；
  - 16,432 条 changed-row 事件；
  - 16,432 条事件引用；
  - 0 条 tombstone；
  - 0 条旧时间戳 REST 主键；
  - 0 个 active/tombstone 重叠。
- 33 个镜像数据集各自唯一的当前 Dataset Kernel 版本继续保留。
  - 这些是当前 active view、Schema/Lineage 证明和事务锚点，不是旧版本垃圾。
  - 删除它们不会立即删除同步行，却会使受治理读取变成 `missing_active_view`。
- 删除 16 个零连接的旧 clean/upgrade/临时验证数据库。
- 删除 1,414 个过期或已撤销登录会话，保留 75 个有效会话。

### 物理空间回收

停写后对高膨胀表执行 `VACUUM (FULL, ANALYZE)`：

| 对象 | 回收前 | 回收后 |
| --- | ---: | ---: |
| 主数据库 | 约 18 GB | 3,316 MB |
| `platform_dataset_kernel_primitives` | 12 GB | 1,215 MB |
| 2026-07 镜像事件分区 | 2,868 MB | 81 MB |
| 镜像当前行表 | 1,637 MB | 80 MB |
| 镜像 tombstone 表 | 332 MB | 48 KB |
| 镜像事件引用表 | 161 MB | 6,864 KB |

PostgreSQL Docker 数据卷最终实际占用约 4.3 GB。

剩余约 3.3 GB 已不存在“少量逻辑行占数 GB”的异常，主要构成为：

- Dataset Kernel：1,215 MB / 164,571 条原语；
- Object Index：1,096 MB / 129,653 条索引对象；
- 事务审计账本：294 MB / 3,450 条事务；
- Object Set 成员：232 MB / 278,671 条成员；
- 其余为资源版本、执行历史、Data Connection 当前数据和必要索引。

### 修复后验证

- API TypeScript：通过。
- API production build：通过。
- REST、镜像差量、Object Index materialization 与 worker：58 / 58 通过。
- Data Connection PostgreSQL/schema 聚焦测试：25 / 25 通过。
- Persistence architecture 聚焦门禁：161 / 161 通过。
- 数据库 baseline：73 / 73 matched，0 missing，0 mismatch。
- API `/api/health`：200，PostgreSQL runtime role 为 `foundry_platform_app`。
- 登录态 Data Connection 当前行读取：200，16,432 / 16,432 active。
- 登录态 Object Index 查询：200，最新 active view 可读。
- Object Index compaction 队列：无 queued/running/failed，抽查任务均 succeeded。
- Foundry Web：200。

## 尚未实现的扩展功能

以下项目不属于当前日常建模核心能力，尚未实现：

1. **外部连接器关系数据直读**
   - 当前外部关系数据必须先进入受治理项目 Dataset，或成为成功部署的
     Pipeline 输出。
   - 不允许 Link Type 运行时绕过项目权限和发布边界直接读取任意外部连接器。

2. **复杂对象化关系**
   - 当前 Backing Object 采用一个中间对象和两条兼容属性。
   - 多阶段中间对象、复合键、条件边以及更复杂的关系实体建模仍未实现。

3. **派生关系**
   - 尚未支持由函数、规则、聚合或计算表达式动态派生 Link。
   - 后续实现必须先定义确定性、版本、权限、可解释性和重算边界。

4. **高级关系物化**
   - 尚未建设复杂增量刷新、依赖调度、局部重算和关系物化治理。
   - 不能只增加可点击 UI；必须先补齐持久化、发布校验和恢复契约。

5. **专用 Link Type 编辑体验的后续治理**
   - 四步专用编辑向导与稳定身份锁定已于 2026-07-28 完成。
   - 草稿差异摘要、逐字段发布影响和发布前漂移门禁已完成。
   - 真实项目无修改编辑、权威影响检查和保存可用性验收已完成。
   - 审批状态联动和发布后跨账本证据页已完成，并在真实已发布 Link Type 上验证。
   - 可丢弃项目中的 Foreign Key 完整状态变化发布、浏览器证据和受治理回收验收已完成。
   - 可丢弃项目中的 Backing Object 完整状态变化发布、不可变版本与审计证据、
     浏览器证据和受治理回收验收已完成。
   - 可丢弃项目中的已有 Dataset Join Table 已使用真实 CSV 关系行完成发布、
     Object Index 关系遍历、浏览器证据和受治理回收验收。
   - 自动生成 Join Table 已使用真实端点 CSV 和真实关系候选完成双人审批、显式激活、
     项目级 Object Index 关系遍历、浏览器证据与受治理回收。
   - Pipeline 输出 Join Table 已使用真实 Data Pipeline workspace 保存和部署产物完成
     草稿审批发布、Object Index `PS-1 -> PT-1` 关系遍历、浏览器治理证据与受治理回收；
     最终 Playwright E2E 1 / 1 通过，用时 8.5 分钟。
   - 上述 E2E 在每次发布和回收前等待全局 Object Index 空闲，索引状态轮询直连
     API `8790`，不依赖 Web `5174` 代理；测试保持单 worker，不叠加全局重建任务。
   - Pipeline 部署不再通过 `setTimeout` 启动不可观测的全局 Object Index 重建；
     发布后的持久化作业成为唯一重建路径。就绪判断同时要求目标对象类型真实对象数
     大于零，索引失败不能再伪装为 `ready`。

6. **自动 Join Table 数据维护体验**
   - 自动创建空 Dataset 已完成。
   - 关系数据上传、行级编辑、版本比较、schema 质量检查、乐观并发和 Object Index
     引用完整性检查已于 2026-07-28 完成。
   - 非活动候选事务、Control Panel 审批、显式激活、原子 active-view 更新和中断后
     幂等恢复已于 2026-07-28 完成；API 与 UI 均无直接保存或旧模式回退。
   - 发布证据页、跨账本核验和真实可丢弃项目浏览器闭环均已完成。验收动态创建项目、
     两个端点 Object Type、真实端点 CSV、非活动关系候选和独立 Control Panel 审批；
     激活后只排队项目级 Object Index replacement，并验证 `GS-1` 到 `GT-1` 的真实 link。
   - 真实验收暴露并修复了 PostgreSQL materialization target 治理字段丢失、项目源记录
     未隔离、worker 未携带当前认证账号稳定 `userId` 三个问题；没有回退到全局重建、
     unrestricted 读取或旧保存模式。最终 Playwright E2E 1 / 1 通过，用时 3.3 分钟。
   - Object Index 主类已按派生 Saved ObjectSet 读取和 rebuild preflight reader 拆分；
     主文件 1,197 行，新模块 128 / 233 / 19 行，均低于 1,200 行。

## 已闭环验收与剩余证据缺口

以下是交付证据缺口，不应误写为功能已经在真实业务链路完全验收：

1. 可丢弃项目中的 Foreign Key、Backing Object 和已有 Dataset Join Table 的草稿创建、
   审批、发布、证据与受治理回收已经完成。
2. 自动生成 Join Table 和 Pipeline 输出 Join Table 均已完成真实发布路径。
3. 已有 Dataset Join Table 已用真实 CSV 关系行验证 Object Index 关系结果；
   Foreign Key 和 Backing Object 尚未用真实业务对象行核对关系结果。
4. 自动生成 Join Table 已完成重启恢复和启动对账；Pipeline 输出路径已完成真实
   Pipeline 部署、发布索引、关系查询、浏览器证据和回收。
5. 尚未用真实业务数据验证权限拒绝、缺失数据、歧义映射和不可访问数据源等
   失败关闭路径。
6. 本轮关键实现与文档仍处于未提交工作区，尚未进入 Git 提交。

## 下一步建议

下一步继续做小型、可回收的真实发布闭环，不先扩展派生关系等更远能力：

1. 从当前项目、Ontology、数据源和已部署 Pipeline 动态选择可用资源。
2. 在可丢弃项目或受治理分支中分别创建其余两种 Link Type 草稿。
3. 完成校验、复核、批准和发布，不直接修改数据库。
4. 为每种方法写入最小真实关系数据，不生成占位关系。
5. 验证 Object Index、对象遍历、权限和失败关闭行为。
6. 重启托管开发运行时，验证发布关系能够恢复并保持一致。
7. 保存发布版本、审计、数据来源和运行态证据。
8. 验收通过后提交当前实现，并将 Object and link types 核心能力标记为正式关闭。

所有验收继续遵守以下边界：

- 所有对象、属性、项目、数据源和 Pipeline 标识从当前系统动态解析。
- 不硬编码业务身份。
- 不制造关系行、对象、审批或发布成功状态。
- 缺少权限、数据、唯一映射或运行能力时失败关闭。

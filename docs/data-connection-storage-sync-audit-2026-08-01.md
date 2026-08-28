# Data Connection 同步与存储设计审计（2026-08-01）

## 结论

当前实现已经具备受治理同步所需的事务化镜像、当前视图、行事件、幂等引用、短期墓碑、租户范围和保留策略，但本轮实时调查确认了四个会直接影响生产可信度的问题：

1. 网络故障曾被折叠成低信息量的 `fetch failed`，Runs 无法区分 DNS、超时、拒绝连接、TLS、直连或 Agent Proxy 阶段。
2. 计划调度器的熔断状态没有进入来源镜像健康汇总，页面可能同时显示陈旧镜像和不完整的健康解释。
3. REST 可变快照没有主键时使用内容摘要作为行身份；它可以用于原始快照，但不能被当成稳定 Ontology 对象身份。
4. `operational_policy` 熔断计划原先可由更新状态直接清零失败计数并恢复，没有强制真实来源连接预检。

上述四项均已在本轮修复。25 个被熔断计划没有批量恢复；本轮只对 `sg-data-gov-bunker-sales-monthly` 做了单一 canary，成功后计划分布从 `blocked=25` 变为 `active=1 / blocked=24`。

## Palantir 官方基线

- Data Connection 的稳健性应包括自动重试、小批量、集成健康监控和告警；原始数据先按原样摄取，转换放在下游。
- Batch Sync 是事务性的：运行失败应中止事务，当前 Dataset 视图不变；Runs 应暴露具体错误与完整调用栈。
- Dataset 事务具有 OPEN、COMMITTED、ABORTED 生命周期；SNAPSHOT 替换当前视图，APPEND 增加数据，UPDATE 替换文件，DELETE 删除文件。
- 稳定主键用于唯一性、去重和读取最新行；CDC 还需要排序字段与删除语义。

官方参考：

- <https://www.palantir.com/docs/foundry/data-connection/overview>
- <https://www.palantir.com/docs/foundry/data-connection/core-concepts>
- <https://www.palantir.com/docs/foundry/data-connection/set-up-sync>
- <https://www.palantir.com/docs/foundry/data-integration/datasets>
- <https://www.palantir.com/docs/foundry/data-integration/views>
- <https://www.palantir.com/docs/foundry/data-integration/change-data-capture>
- <https://www.palantir.com/docs/foundry/data-connection/troubleshooting>

## 本轮修复

### 1. 网络诊断保真

`source_network_fetch.ts` 现在生成结构化、可重试判断且不泄露 URL 查询参数的网络错误，保留：

- 执行阶段：`direct_egress_request`、`agent_proxy_connect`、`agent_proxy_request`
- 安全目标：仅 `protocol://host:port`
- 原因码：DNS、超时、拒绝连接、TLS 等
- 稳定诊断码：`data_connection.network.<category>`
- 原始 cause 链

REST 运行适配器将该诊断写入运行结果，不再只留下通用异常文本。

### 2. 计划熔断进入镜像健康事实

来源镜像健康现在读取同一租户、项目、资源和来源范围内的同步计划，并汇总 total、active、paused、blocked、due、最大连续失败及最近运行/失败时间。存在 blocked 计划时立即产生 `sync_schedule_circuit_open` 并标记 critical。

### 3. REST 身份治理

- 配置主键：`identityMode=configured_primary_key`，`semanticIdentity=stable`
- 无配置主键：`identityMode=content_addressed`，`semanticIdentity=raw_snapshot_only`
- Ontology 投影不再虚构 `sourcePrimaryKey` 或 `displayName` 字段。
- 内容寻址来源明确产生 `primary_key_deterministic=false`，阻止不稳定身份晋升为 Ontology 对象。

新加坡 MPA 船位快照的旧镜像中 `vesselParticulars.mmsiNumber` 在 1,125 条记录里 0 缺失、0 重复，但实时 canary 证明新快照已出现同一 MMSI 的多条位置事件。单字段配置被唯一性校验阻止，当前视图与墓碑均未变化。随后按来源事件语义改为 `vesselParticulars.mmsiNumber,timeStamp` 组合键，两次真实快照均成功提交 1,128 条记录；第二次复用 690 个事件键，新增并移除各 438 个事件键。当前活动行全部为稳定 `rest-record:key:*` 身份。

这里的“稳定”指同一个来源位置事件可重复识别，不表示不断更新的位置必须复用同一行。若下游需要“每条船一个当前对象”，应在转换层按 MMSI 与事件时间选择最新记录，不能在原始 Data Connection 摄取层静默丢弃重复事件。

### 4. 熔断恢复 fail-closed

当 `operational_policy` 熔断计划请求恢复时，服务端先执行受治理 `test_source`：

- 只有操作状态为 completed 才清零连续失败并恢复 active。
- 预检失败继续保持 blocked，并把结构化诊断写回计划。
- 没有可用预检器时拒绝恢复，而不是 fail-open。

### 5. 增量游标改为服务端权威

PostgreSQL logical-decoding 路径会在读取前依据 checkpoint 推进 replication slot，因此游标不能由浏览器提供。当前服务在调用连接器前统一移除请求中的 `checkpointBefore` 和 `sourceCursor`，并只从同一 tenant/project/resource/source/target 的持久化 checkpoint 恢复游标：

- SNAPSHOT 永远不携带增量游标。
- APPEND/UPDATE/CDC 只接受状态为 ready、running 或 replay_required 的持久化 checkpoint。
- replay_required 优先使用 `replayFromCheckpoint`。
- 没有唯一、无歧义的持久化游标时 fail closed 为“无游标”，不信任调用者输入。

浏览器客户端和控制器也不再暴露或发送这些字段；即使旧客户端继续发送，服务端仍会覆盖。

### 6. PostgreSQL 真实事务矩阵

新增 opt-in PostgreSQL 集成门禁，在当前数据库角色、RLS、外键和真实镜像表上验证：

- SNAPSHOT A/B 后再次 SNAPSHOT A2：A 更新，缺失 B 转为 tombstone。
- APPEND C：保留 A/C，不因缺失推断删除。
- UPDATE A3：只更新 A，保留 C。
- CDC delete A：活动行只剩 C，A/B 均为 payload-free tombstone。
- delete row events 的 payload 为空，避免长期保留已删除业务内容。

门禁通过 1/1，after-hook 还验证测试命名空间下八张 Data Connection 镜像表已清理为 0。`platform_events`、`platform_resource_versions` 等治理记录保持 append-only；测试使用唯一命名空间隔离，而不是要求应用角色获得删除权限。

### 7. 单一计划 canary

实时数据库盘点确认 25 个计划全部因连续三次 `fetch failed` 进入 `operational_policy` 熔断。canary 选择带明确公共来源标识的 `sg-data-gov-bunker-sales-monthly`：

- 页面“测试连接”通过精确目的地出口访问 `data.gov.sg`，读取 1 条真实样本并记录 completed `test_source`。
- 页面“重新检查计划”触发服务端治理重检，只恢复该计划。
- PostgreSQL 验证该计划为 active，`blockerKind`、`consecutiveFailures` 已移除，diagnostics 为 `[]`，服务端生成下一次运行时间。
- 项目计划分布为 `active=1 / blocked=24`，其余计划未被批量修改。

### 8. 全量受治理复核与注册表并发修复

对剩余 24 个计划逐来源执行当前受治理连接测试，结果为 NEA 4/4、data.gov.sg 5/5、OCEANS-X 15/15 completed；每次测试都通过精确目的地出口读取 1 条真实样本。随后只通过页面“重新检查计划”逐个恢复已验证来源，没有直接改写计划，也没有触发立即同步。

连续页面复核暴露出项目范围注册表的并发放大：完整连接器目录已有单飞，但同一 tenant/project/actor/access-mode 的项目存在检查、来源资源分页与 Stream 定义查询仍会并发重复。当前物化器增加仅覆盖并发窗口的 scoped single-flight；相同授权范围的并发读取合并为一次，promise 完成后立即移除，因此后续顺序读取仍重新解析持久化资源，不引入陈旧缓存，也不跨用户或租户共享结果。

PostgreSQL 证据：项目测试审计查询为 104 行、执行约 0.38 ms，排除审计表扫描瓶颈；修复后 41 个注册表/连接服务聚焦测试与 API typecheck 通过。运行时重启后 `/api/ready` 与 `/api/health` 均为 HTTP 200，PostgreSQL persistence 为 ready。

最终计划分布为 `active=25 / blocked=0`，25 个 `next_run_at` 全部不同、均在未来，计划 payload 无 `blockedReason` 残留。25 个有计划来源的最新 `test_source` 全部 completed。另有两个已不在当前计划集合中的历史来源保留旧 blocked 审计记录；它们没有被伪装为成功，也不影响当前调度集合。

运行时重新启动后，首批三条到期 OCEANS-X 气象计划已由调度器连续完成 4 轮、共 12 次真实运行，全部 completed：Rainfall 当前物化 77 条，Wind Direction 与 Wind Speed 各物化 17 条；三条计划继续保持 active，并获得新的未来 `next_run_at`。这证明恢复链条已从“连接测试与计划写入”推进到重复真实同步和镜像事务成功，但其余 22 条仍需按各自到期时间继续观察。

同步详情的 Dataset 可读名称也统一到所有单目标来源：页面优先显示同步/来源的受治理名称，完整 Dataset RID 保留在 `title` 技术详情中。对于没有资源名称映射的多目标同步，仍分别显示原始标识，避免把多个真实数据集合并成一个虚构名称。实页复验 `sg-data-gov-vessel-calls-monthly` 已从长 RID 改为同名可读标签。

## 存储不变量审计

| 不变量 | 当前证据 | 判断 |
| --- | --- | --- |
| 失败运行不改变当前视图 | 运行、镜像事件与 Dataset Kernel active-view publish 在同一个 `writeBatch` 中提交；投影失败会整体抛错 | 对齐 |
| SNAPSHOT 替换当前视图 | 对最新快照缺失的现有行生成 delete 事件，再原子更新 active rows 与 active view | 对齐 |
| APPEND 不做缺失推断 | 仅 snapshot 运行进入 absent-row delete 推断；CDC delete 使用显式事件 | 对齐 |
| 幂等与乱序保护 | 独立 event refs；按时间与 event id 比较；按 tenant/namespace/mirror advisory lock | 对齐 |
| 删除不长期保留 payload | delete event 写入空 payload，当前行转为 payload-free tombstone | 对齐 |
| 有界历史 | 行事件与 refs 365 天；墓碑 30 天；删除前要求归档清单；当前视图/墓碑引用的 latest event 不进入清理候选，ref 只在对应 event 消失后进入候选 | 本轮修复后对齐 |
| 租户隔离 | organizationId、spaceId、namespace 和项目/资源范围贯穿写入与读取 | 对齐 |
| 原始快照与语义身份分离 | 无主键 REST 仍可保留 raw snapshot，但被阻止晋升为 Ontology 身份 | 本轮修复后对齐 |

实时存储检查显示 65/65 受监控表存在，Data Connection 行、墓碑、事件与引用表均为 ok；整体 storage 状态为 attention 的原因是另一个 project-resource file compaction candidate，不是 Data Connection 表故障。保留策略检查中上述三类 Data Connection 历史均无过期行。

## 后续工作

1. 继续监控其余 22 个来源恢复后的首轮真实调度结果；当前已有 3 个 OCEANS-X 气象来源完成真实同步。
2. 为结构化 DNS/timeout/TLS/Agent Proxy 诊断补充更多真实故障 canary，目前生产历史中的旧记录仍只包含 `fetch failed`。
3. 把 PostgreSQL 事务矩阵接入可控的 CI 数据库门禁；默认单元测试仍保持无数据库依赖。

## 验收矩阵

| 层次 | 已验证 | 待验证 |
| --- | --- | --- |
| 单元/聚焦测试 | 后端 Data Connection 134/134；Web Data Connection 99/99；PostgreSQL 真实矩阵 1/1；注册表/连接服务 41/41；retention/storage 聚焦 38/38；组合 maintenance 26/26 | 剩余来源的真实网络故障分类 canary |
| 类型/构建 | API 与 Foundry Web 全量 TypeScript typecheck 均通过；scoped single-flight 修复后 API 生产编译通过；Dataset 标签修复后 Foundry Web 生产构建通过（6097 modules） | 无 |
| 页面 | MPA 组合主键经页面保存；Runs blocked 显示为已阻塞；只读 REST 写回面板已隐藏；25 个计划来源均经受治理复核并显示未来运行时间；单目标 Dataset 显示可读名称 | 其余 22 个来源首轮真实调度状态 |
| 数据库 | 两次 MPA 组合键快照成功；PostgreSQL SNAPSHOT/APPEND/UPDATE/CDC delete 矩阵通过；25 个计划全部 active、0 blocked，最新 test_source 25/25 completed；首批 3 个来源连续 4 轮共 12 次真实调度全部 completed | 其余 22 个来源真实同步运行与镜像事务结果 |

## Runs 状态与历史补充修复

- 通用连接器执行器不再信任连接器自报的 `completed`：只要顶层 `ok=false`、存在 error diagnostic 或 run blocker，就统一强制为 `blocked`。
- 被强制阻止的运行会清空 connector artifacts，防止失败结果进入后续物化；snapshot 与汇总状态同步保持 `blocked`。
- Runs/操作日志会展示去重后的 blocker 诊断，不再只显示一条概括性 detail。
- 页面启动期间若用户先执行了实时操作，随后返回的持久化历史会合并到日志中并按 run id 去重；不再因为当前日志非空而整批丢弃历史。

## 写回治理 UI 边界

Palantir 官方将 Data Connection 出站能力建模为来源类型支持的 Webhook 或 Export，将业务对象修改建模为 Ontology Action，而不是在每个来源的日志页无条件展示通用写回队列。当前实现已据此改为能力驱动：只有来源类型同时暴露非 planned 的 governed writeback contract 和可调用的 `writeBackRecords`，才展示写回治理面板。普通只读 REST 快照来源仅显示运行日志；支持写回但尚无提案的来源显示紧凑空状态，真实提案出现后才展开筛选、指标、审计与执行控件。

## 调度相位与惊群修复

真实运行暴露出成功路径使用 `now + interval` 重算下一次运行的问题：原有计划相位会被执行耗时覆盖，而且同一轮恢复的相同周期计划会坍缩为完全相同的 `next_run_at`，形成周期性惊群。

- 新的 cadence 算法从上一个计划时间推进，跳过已经错过的时隙，但不让执行完成时间重置原始相位。
- 只对 `interval + next_run_at` 完全相同的碰撞组施加稳定、有界的确定性偏移；已经错开的独立计划保持不变。
- 当前三条 10 分钟气象计划已稳定为 `08:28:03.158`、`08:28:33.158`、`08:29:03.158`，相邻间隔均为 30 秒。
- PostgreSQL 当前为 `active=25 / blocked=0 / due=0`，25 条 active 计划具有 25 个不同的未来 `next_run_at`。

聚焦 cadence、schedule 与 mirror worker 测试 36/36 通过；API 完整生产构建通过。修复后的托管运行时 API/Web 与基础设施均健康，`/api/ready` 为 HTTP 200。

## 保留策略引用完整性修复

深入审计确认旧的 365 天事件清理仅按 `committed_at` 选取候选，可能删除仍由 active row 或短期 tombstone 的 `latest_event_id` 指向的事件；静置超过一年但仍是当前事实的数据会因此失去重建和溯源锚点。event refs 虽然也保留 365 天，但旧逻辑与事件独立选取，未强制“对应事件先消失”。

当前保留策略改为 fail-closed：

- row event 只有在超过 365 天且不再被 active row/tombstone 引用时，才可被诊断、归档和删除。
- event ref 只有在超过 365 天且对应 row event 已不存在时，才可进入归档和删除候选。
- 同一 predicate 同时用于只读状态检查、归档选择、归档 preflight、普通批量删除和基于归档精确行镜像的删除，避免检查与执行语义漂移。

27 个 retention 聚焦测试全部通过，真实 PostgreSQL `db:retention:status -- --exact` 为 ok，15/15 watched families 存在且无过期候选。使用“未来 366 天”只读模拟时，77,724 条事件中 24,143 条 current/tombstone replay anchors 被明确保护，53,581 条才是可安全归档候选；77,724 条 refs 因事件仍存在而全部被保护。

截至 08:38 UTC 的实时存储为 active rows 17,569、row events 77,952、event refs 77,952、tombstones 6,688。六项交叉不变量均为 0 违规：ref/event 双向断链、active latest 非 upsert、tombstone latest 非 delete、active/tombstone 重叠、delete material payload 均未发现；所有事件 run id 也都能映射到 completed `platform.data-connection.sync-run` attempt。

## 调度驱动的存储增长预警

物理表目前只有约 7.8 万行事件，单看当前尺寸会得到“ok”，但这会遗漏高频 raw snapshot 的必然增长。三条 OCEANS-X 气象源使用 `identityMode=content_addressed / semanticIdentity=raw_snapshot_only`；时间戳或测量值变化会产生新的原始观测身份，不能为了省空间擅自改成“每站点一行”并覆盖历史语义。

`db:storage:status` 现在把最近 7 天每个来源最多 8 个真实 run 的行事件数、delete 数和逻辑事件字节，与 active schedule 的 `interval_ms` 结合；只有至少 3 个真实 run 才做 365 天事件/30 天墓碑投影。它不会把一次手工大同步直接外推，也不会修改 schedule、主键或保留策略。

当前真实结果：

- 25 条 active schedule 中 16 条样本充分，9 条标记为 `insufficient_sample`，不会虚构预测。
- 4 条来源达到预警：Rainfall、Wind Direction、Wind Speed，以及一个每 12 小时约 7,890 个事件的高量来源。
- 合计投影为 18,093,066 retained row events、423,186 tombstones、约 53.6 GB 逻辑事件体量；已超过当前 10,000,000 event critical 规划阈值，因此 `db:storage:status` 会提前返回 attention，而不是等物理表真的膨胀后才报警。
- 这是一项容量预警，不代表当前表损坏。当前 65/65 watched tables 仍全部存在、0 attention tables、0 critical tables；分区裁剪和 refs 保留索引的真实 `EXPLAIN ANALYZE` 均正常。

下一步容量治理应选择“受治理快照/归档完成后压缩 superseded raw row events”，而不是篡改原始观测主键或简单抬高阈值。本轮先把风险从不可见变成可量化、可进入 scheduled maintenance gate 的事实。

全仓架构测试当前为 571/574；3 个失败来自并行工作树中的 Logic 执行测试提示文本、source mirror checkpoint 分页测试夹具、Data Connection Stream 路由拆分，不涉及本轮 cadence、retention 或 storage 文件。相关聚焦测试与组合维护测试均为全绿，`git diff --check` 通过。

## Dataset Kernel 重复历史与归档级联修复

进一步盘点确认，Data Connection mirror journal 与 Dataset Kernel primitives 会为同一批同步分别保存行级事件。08:49 UTC 左右，Dataset Kernel 中 `data_connection_mirror` provider 有约 9.48 万条 row-event primitives、约 151 MB payload；其中约 6.96 万条（约 111 MB）属于已被后续 active-view transaction 取代的历史 proof，约 2.52 万条（约 40 MB）仍属于当前 transaction，必须保留用于 governed read proof。

两个真实缺口已经修复：

- 归档项目资源的 purge 原来只清理 mirror rows/events 等直接依赖表，没有清理该来源生成的 Dataset Kernel dataset primitives。真实交叉核对发现约 1.65 万条 Dataset Kernel row events 在 mirror journal 中已不存在，其中约 6,642 条仍被旧 active view 指向。现在 purge 会先通过 tenant、project、sourceId 和 `data_connection_mirror` provider 解析受影响 dataset，再级联删除该 dataset 的全部 primitives，防止以后继续制造 orphan active view。
- 新增 30 天 `data-connection-dataset-kernel-superseded-primitives` 保留族，只允许归档并删除“同一 tenant/dataset 已存在 active view、但 transactionId 不再是 active transaction”的 row-event 与 dataset-transaction primitives。缺失 active view 时不删除；当前 active transaction 始终排除。状态检查、归档选择、归档 preflight 和执行删除复用同一个 fail-closed predicate。

新增独立 schema 迁移 `89_data_connection_dataset_kernel_retention.sql` 和受监控索引 `platform_dataset_kernel_dc_retention_idx`。真实 schema status 为 28/28 matched，index status 为 0 missing / 0 drift / 0 invalid。`EXPLAIN ANALYZE` 使用新的 retention index 与现有 active-view proof index，约 9.5 万候选规模下完整未来窗口计数约 172 ms。

在明确 `ROLLBACK` 的真实 PostgreSQL 事务中模拟删除全部 superseded primitives：命中 69,686 行（69,584 row events、102 transactions、约 111 MB）；删除后 37 个 Data Connection active views 均保有 transaction primitive，row-event proof 为 expected 25,248 / actual 25,248，0 mismatch。事务随后回滚，数据库仍保留原始 94,971 条 Data Connection transaction/row-event primitives。本轮没有执行任何生产归档或永久删除。

相关 retention、archive、enforce、project-resource purge 与 index 聚焦测试共 51/51 通过；真实 `db:retention:status -- --exact` 为 16/16 watched families、0 stale。按当前数据时间尚未达到 30 天窗口，因此新策略现在只建立受治理边界，不提前删除历史。

## Runs 与 Snapshot 重复载荷及全量计数修复

Execution Kernel 使用 `platform_executions` 保存当前 execution head，同时用 `platform_execution_attempts` 保存不可变 attempt，这是有意的执行状态与尝试历史分层，不应直接删除其中一层。但 Data Connection 又把同一批 `artifacts` 同时写进 `sync-run` 和 `sync-snapshot`；由于 head 与 attempt 各保存一次，实际形成四份 artifacts。实库盘点有 1,208 组 `sync-run`：run heads 约 14 MB、run attempts 约 14 MB，其中两层各约 12 MB 都是可避免的 artifacts；完整快照本身仍必须保留。

当前写入边界改为：

- `sync-run` 只保存状态、时间、事务类型、行数、诊断、来源与治理范围等运行审计摘要，不再复制 artifacts。
- `sync-snapshot` 继续保存完整 artifacts，作为预览、镜像投影和可追溯物化输出的唯一持久化载体。
- 单次同步的即时响应仍保留 artifacts；变化只作用于持久化 run history，不改变同步执行结果。
- 架构检查明确禁止把 artifacts 再写回 run history，避免后续回归成四份载荷。

第二个缺口是 snapshots 列表为了返回 `total`，曾先分页读取当前页，同时再遍历并反序列化所有完整 snapshot body；数据量增加后，查看 Runs 会把计数操作放大为全量 JSON/artifacts 读取。现在 persistence page 直接携带数据库 `count(*)` 得出的 `total`，计数 predicate 与页面筛选一致，但不包含 cursor；页面查询仍使用 keyset cursor，只读取 `limit + 1` 条 body。

真实验证：

- 09:29 UTC 重启后的三次真实调度均 completed；最新 `sync-run` head 与 attempt 的 `body ? 'artifacts'` 均为 false，body 约 1,000 bytes。
- 同一 `runId` 的 `sync-snapshot` 仍有 1 个完整 artifact，body 约 4,162 bytes，证明没有为了去重丢失物化证据。
- 当前项目 1,208 条 snapshot 的数据库总数查询走 `platform_executions_project_kind_started_idx` 的 Index Only Scan；冷读执行约 15.9 ms，未读取 snapshot JSON body。
- 4 个相关测试文件共 37/37 通过；全量 persistence 架构测试 161/162，通过项覆盖本次边界，唯一失败仍是无关的 source mirror checkpoint 测试夹具漂移。
- 托管运行时恢复为 API PID 17928 / Web PID 41568；`/api/ready`、`/api/health` 与 Foundry 页面均为 HTTP 200。匿名 snapshots API 按设计返回 401；浏览器控制层阻止直接导航 JSON API，因此本轮没有把“已登录页面直接读取 total”算作已验证证据，total 契约由聚焦服务测试、PostgreSQL persistence 测试和真实查询计划分别覆盖。

## Snapshot 分页 MVCC 一致性与执行保留保护

进一步并发审计发现，上一阶段虽然消除了全量 body 反序列化，但 `total` 与 page body 仍通过两条独立 SQL 获取。在 PostgreSQL 默认 READ COMMITTED 下，两条语句可以看到不同快照；若同步恰好在二者之间提交，响应可能出现 total 与当前页不一致。当前实现改为单条 SQL：`scoped_total` CTE 计算不带 cursor 的全量筛选计数，`page` CTE 使用同一筛选加 keyset cursor 读取 `limit + 1` 条，两者通过 `left join` 返回。这样即使 cursor 已越过最后一页，仍返回真实 total 与空 snapshots，而不是把 total 错报为 0。

真实计划同时暴露 execution kernel 缺少 `project + kind + finished_at` 索引：项目级 snapshot API 原先只能使用 kind 索引后再过滤 project，或退化为扫描。新增独立迁移 `89_platform_execution_project_finished_index.sql` 与受监控索引 `platform_executions_project_kind_finished_idx`。当前 1,217 条项目 snapshots 的同一查询从约 13.5 ms 降至约 1.0 ms；total 使用 Index Only Scan，page 使用同一索引的 Index Scan。Schema 为 29/29 matched，index 为 0 missing / 0 drift / 0 invalid。

Execution Kernel 保留策略另有一个 fail-open 缺口：`execution-attempts` 的 180 天候选原先只按 `started_at` 判断，会把持续 queued/running 的长期 attempt 一并归档和删除。现在统一 predicate 为 `{target}.finished_at is not null`；数据库约束已保证只有 terminal attempts 才能设置 `finished_at`。同一 predicate 自动贯穿 retention status、归档导出、archive preflight、普通批量删除与按归档行镜像精确删除。

按当前数据库做未来窗口只读模拟：4,734 个 attempts 都会超过 180 天，其中 4,720 个 terminal 可进入归档候选，14 个仍为 running 的 attempts 被明确保护。Retention/archive/enforce/policy 测试 38/38，通过空 cursor page、单语句查询和 artifact 边界后的 Data Connection 聚焦测试也为 38/38。API 全量 TypeScript compile 通过；托管运行时为 API PID 41208 / Web PID 28128，ready、health 与 Foundry 页面均为 HTTP 200。

官方边界依据：Data Connection 通过离散 Dataset transactions 管理跨时间的数据版本与 lineage；schedule run history 保存何时运行及执行信息；Retention/Data Lifetime 则按 transaction、view 与 lineage 处理数据生命周期。因此当前决策是保留紧凑 execution head 作为运行历史，不在缺少跨域归档策略时直接删除 heads；大载荷只留在受治理 snapshot/transaction 层，并对 terminal attempts 执行 archive-before-delete。

## 同步预览历史分页完整性

同步预览此前虽然已把 `syncId` 与 branch 下推到 persistence，但仍只读取同一同步最近 50 个 snapshots。若较新的 50 条记录均为 `APPEND`，而用户明确请求 `SNAPSHOT` 预览，或最新记录缺少所请求字段，系统会错误返回空结果，即使更早的受治理 snapshot 实际存在。这不是显示分页问题，而是历史选择语义被固定窗口截断。

当前实现改为按 `finishedAt + snapshotId` keyset cursor 逐页读取，每页只在当前 branch 与 syncId 范围内查找；找到第一个满足事务类型、字段与可用行条件的快照后立即停止。每页大小为 100，不做全历史一次性反序列化；若 persistence 返回重复 cursor，则 fail closed 抛出“cursor did not advance”，避免异常实现形成无限循环。当前 branch 读完仍未命中时，才按既有顺序进入 fallback branch，保留原有分支隔离与诊断语义。

回归矩阵新增“同一同步 120 条较新 APPEND + 1 条较旧 SNAPSHOT”场景，明确证明请求 `transactionType=SNAPSHOT` 时可跨到第二页选中旧快照。Connector service 聚焦测试 33/33、persistence 架构测试 163/163 与 API 全量 TypeScript compile 均通过；架构守卫同时禁止恢复“只读第一页 50 条”的实现。架构测试中原先残留的 SQL Studio checkpoint 失败属于测试仍指向模块拆分前文件名，已改为当前 `platform_sql_studio_mirror_tables.ts` 后全绿。

托管运行时恢复为 API PID 39532 / Web PID 28616；`http://127.0.0.1:8790/api/ready`、`/api/health` 与 Foundry 页面均为 HTTP 200。浏览器重载当前 Data Connection 来源后，来源身份、镜像健康、同步编辑与检查点状态均正常渲染，控制台无 error。页面显示该来源的镜像健康为“需关注”，原因是镜像已过期；这是当前业务健康信号，不是本轮分页修复造成的 UI 退化。

## 截断同步的事务安全边界

继续沿着 REST connector 的快照链路核对后，发现 `snapshot_table` 或 `change_events` 上的 `truncated=true` 原先只是作为 artifact 诊断保留下来，但并不会阻止 live run 进入 `completed`，也不会阻止镜像层按“快照中不存在”推导 delete。对于分页未读完、连接器返回部分结果或上游响应被限制的权威数据，这会把“部分成功”误当成全量视图，可能误删上一版镜像中仍然有效的行。`sample_table` 仍明确表示预览样本，不会因为样本截断而阻塞普通连接器服务测试路径。

当前边界已收紧：

- 非 dry-run connector 只要存在截断的 `snapshot_table` 或 `change_events`，就被统一标记为 `blocked`，并清空持久化 run/snapshot artifacts；上一版 governed mirror 保持不变。dry-run 仍可保留诊断，供连接测试和预览使用。
- 镜像投影层增加第二道防线，同时检查 run 与 snapshot artifacts；即使调用方错误地传入了 `completed`，只要任一权威 artifact 截断，也不会执行快照缺失推导或写入 mirror rows/events。
- 新增同步执行器、镜像投影与架构守卫回归测试；当前两组聚焦测试 40/40，connector architecture tests 12/12 通过。

这与 Palantir Data Connection 的事务边界一致：未完成或不完整的连接器结果不能发布为新的 governed Dataset 版本，失败时应继续提供上一版可读视图，而不是把部分读取结果提交成新事实。当前修复没有执行真实写回或真实破坏性同步，只验证了 fail-closed 代码路径和现有完整快照路径。

## 镜像行分页的单一 MVCC 快照

第二轮 PostgreSQL 审计发现，镜像行 `listRowsPage` 原先先用一条 SQL 读取 `total/active/deleted`，再用另一条 SQL 读取当前页。在默认 `READ COMMITTED` 下，如果提交恰好发生在两条语句之间，响应会把旧计数与新页面拼在一起，UI 可能显示与当前页不一致的统计。

当前实现将计数与页面收敛到同一条 SQL：`scoped_total` CTE 使用不带 cursor 的完整过滤条件计算三个计数，`page` CTE 使用相同租户/镜像过滤条件和 keyset cursor 读取 `limit + 1` 行，再通过 `left join ... on true` 返回。空页仍保留真实总数，重复 cursor 和租户范围继续由现有边界保护。聚焦 PostgreSQL Data Connection persistence 测试 34/34、全量 persistence 架构测试 164/164 通过。

## 权威 artifact 完整性检查

仅检查 `truncated=true` 仍可能被不严谨的连接器绕过：如果权威 `snapshot_table` 或 `change_events` 声明的 `rowCount` 与实际携带的 `rows.length` 不一致，而 `truncated` 错误地为 `false`，镜像层仍可能把不完整结果当成完整 SNAPSHOT。现已把这两项检查合并为同一 fail-closed 完整性判定；`sample_table` 仍只代表预览样本，不参与全量镜像发布判定。

- 非 dry-run 执行器在截断或 row-count 不一致时统一返回 `blocked`，清空 artifact，保留上一版 governed mirror。
- 镜像投影再次检查 run 与 snapshot 两份 artifact，拒绝推导缺失行、写入 active rows 或发布 Dataset Kernel 视图。
- 新增显式 row-count 矛盾回归：同步执行器与镜像投影均验证为不发布；同步/镜像聚焦测试 42/42、Connector service 33/33、connector architecture tests 11/11 通过。

## 重复事件的不可变历史与写回投影幂等

继续沿着真实 PostgreSQL 写回链路回放同一个 `event_id` 时，发现底层 row-event history 虽然已经使用 `ON CONFLICT DO NOTHING`，但镜像 Dataset Store 仍会把重复输入重新计算为一次新的 Dataset Kernel projection。这样数据库里的原始事件和当前行保持不变，活动视图却会被重复请求推进，形成两套事实。

当前已收敛为同一条幂等边界：

- row-event history 对 `(tenant, namespace, event_id, committed_at)` 冲突只读不写，重复事件不能改写原始 payload、digest 或 provenance；active row/tombstone 也只在事件是新事件时更新。
- 写回入口先按精确 `event_id` 查询既有事件，重复事件使用数据库中的 canonical record；混合批次只把新事件送入 schema governance、镜像行重建和 Dataset Kernel projection。
- 全部为重复事件时不执行任何 persistence/projection write，读取既有 governed active view 并返回 `already_published` receipt；因此重复请求不会新增 ledger transaction，也不会改变 active-view `transactionId` 或 `contentDigest`。
- 若发现既有事件却找不到 governed active view，则 fail closed，不伪造成功回执，要求先修复缺失的投影证据。

内存幂等回归 11/11、真实 PostgreSQL SNAPSHOT/APPEND/UPDATE/CDC 与重复 payload 回放矩阵 2/2、persistence/connector architecture guards 176/176、API compile 均通过。这个边界对应 Palantir 的离散 Dataset transaction 语义：一次同步结果要么作为完整的新事务发布，要么继续读取上一版 governed view；重放同一事件不应制造新的事实版本。

## 2026-08-01 现场复核

- `db:schema:status`：29/29 matched，0 mismatch，0 missing，0 extra。
- `db:index:status`：115/115 expected indexes present，0 missing，0 drift，0 invalid。
- `db:retention:status -- --exact`：16/16 watched families，0 stale rows；Data Connection row events、refs、tombstones 与 Dataset Kernel superseded primitives 均为 `ok`。
- `/api/ready`、`/api/health` 与 Foundry Data Connection 页面均 HTTP 200；托管 PostgreSQL/Redis/Milvus/Map 基础设施健康。
- `db:storage:status` 当前整体为 `critical`，但 Data Connection 受监控表本身均为 `ok`。修复分区子表统计后，受监控总量为约 8.69 GB（之前父表统计会漏算分区）；触发整体状态的是非 Data Connection 的 `platform_auth_sessions` / `platform_indexed_objects` 等 dead-tuple 与索引问题，以及 Data Connection 高频快照的容量预测已达到 `critical` 事件阈值：19,110,978 retained events、504,690 tombstones、约 56.4 GB logical event bytes。后者是容量/生命周期红线，不是当前数据损坏；不应通过篡改 raw snapshot identity 或简单提高阈值来规避。
- 当前页面复核：该 OCEANS-X REST snapshot 来源的“编辑同步”只显示可读目标数据集 `MPA SG-MDH Vessel Positions Snapshot`、1,128 个镜像行和 SQL 查询入口；“日志”只显示操作记录，不再为没有 governed writeback contract 的只读来源渲染空写回队列。
- 现场数据库抽样：`platform_data_connection_mirrored_dataset_row_events` 当前 81,315 行、`row_event_refs` 81,315 行、当前镜像行 17,569 行、tombstones 8,352 行；最早事件为 2026-07-23，当前尚未进入 365 天归档窗口。针对 row-event family 的 `db:retention:archive` dry-run 返回 `noop / staleRows=0`，说明现阶段不能以“已归档”替代容量治理结论。
- 能力边界复核：Windchill 来源有真实 governed writeback contract，因此仍显示受管写回复核；OCEANS-X snapshot 只有同步操作，日志页改为单列操作记录。这个区分与 Palantir 将 Data Connection 出站 webhook/export 和 Ontology Action 分开的模型一致。

## 分区诊断的维护连接与统计修复

现场首次执行 `db:partition:plan` 时，脚本使用应用运行时数据库角色读取 `platform_admin_contact_requests`，因权限不足失败；这不是数据表故障，而是只读维护诊断选错连接权限。现已统一使用 `FOUNDRY_MIGRATION_DATABASE_URL`，并在 JSON 输出中记录 `databaseSource`，应用连接和迁移/维护连接不再混用。

同时修复了分区父表统计误读：PostgreSQL 分区父表自身的 `n_live_tup` 可以为 0，实际行数位于子分区。Retention 与 partition plan 现在汇总全部子分区，并用 `reltuples` 补足尚未 ANALYZE 的分区，避免把已增长的镜像事件误判为低于阈值。

现场复跑结果：`db:retention:status -- --json` 为 `ok`，镜像 row-events 统计约 80,978 行；`db:partition:plan -- --all --family data-connection-mirrored-dataset-row-events` 使用 `FOUNDRY_MIGRATION_DATABASE_URL` 返回 `ready`，父表为 `RANGE (committed_at)`，15 个子分区为 `platform_dcmre_p_202606` 至 `platform_dcmre_p_202707`（范围截止 2027-08-01），缺失子分区 0、父表重建 0。分区/连接聚焦测试 17/17、Retention 聚焦回归合计 37/37 通过。

这满足“先保持上一版 governed view，再做受治理 Dataset transaction/retention”的边界：当前不需要为了容量预测而改成 APPEND，也不需要执行未经批准的分区重建或删除；下一步仍是按增长预测设计 archive/compaction 运行策略，并在达到明确窗口后再执行。

## 批内重复 eventId 的 fail-closed 边界

继续检查镜像写入入口时发现，单个批次内重复 `eventId` 原先会由内存 `Map` 静默覆盖，最后一条记录可能改变 payload、digest 或 provenance；这与已落库事件的幂等重放不同，属于同一事务输入内部的身份冲突。现已改为保留完全相同的重复项，但只要同一批次的同一 `eventId` 具备不同事件内容，就以 HTTP 409 拒绝整批写入，不执行 schema governance、mirror row 或 Dataset Kernel projection。

聚焦回归结果：内存 mirror store 12/12、PostgreSQL Data Connection persistence 25/25 通过；PostgreSQL 事务矩阵因当前环境未提供 `FOUNDRY_DATA_CONNECTION_POSTGRES_TEST=1` 与 `FOUNDRY_DATABASE_URL` 而按设计跳过，API typecheck 通过。现场只读抽样中，既有 `event_id` 重复计数为 0，event ref 无悬空引用；本次修复未执行真实写回或破坏性同步。

同一校验也下沉到 PostgreSQL data-plane 批量函数：即使内部调用绕过 mirror store，也不能把冲突批次交给 `ON CONFLICT DO NOTHING` 后再由 SQL 顺序决定结果；冲突在首条 SQL 前即以 409 失败，完全相同的重复项才会折叠。

这一边界把“同一事件重放”与“同一批次身份冲突”分开：前者返回既有 governed active view 的 `already_published`，后者拒绝发布任何新事实，避免静默选择输入顺序来决定数据版本。它与 Palantir Dataset transaction 的完整事务发布/上一版视图语义一致。

全量 architecture check test 本轮为 576/578；剩余 2 个失败仍是既有、与本次 Data Connection 存储改动无关的断言漂移：Logic tenant 文案期望，以及 Data Connection aggregate route 的 Stream delegation 断言。

## 受治理写回 UI 的空状态边界

现场 Windchill 页面中的写回面板此前在没有提案时仍展示审批密钥、手动重试原因、外部复核勾选和一组全为 0 的摘要卡。这把“能力已配置”和“当前存在待处理动作”混成了同一层，也让普通操作员误以为需要先填写密钥才能查看连接状态。

当前改为两层语义：

- Windchill 或其他明确暴露 governed writeback contract 的来源仍保留受管写回入口；当存在提案或其 outbox 证据时，才显示审批、dry-run、执行、重试、回滚和审计证据。
- 没有提案、outbox 或错误/结果活动时，面板只保留标题、当前数量、刷新和“暂无提案活动”说明；普通 REST/OCEANS-X 只读来源则完全不渲染写回面板，只显示单列操作记录。

这样 UI 与实际能力及 Palantir 的 Data Connection 出站能力/动作执行分层保持一致：连接同步负责受治理数据进入 Dataset，业务对象写回由明确的 Action/受管出站契约触发，不用空队列充当通用状态页。回归结果：GovernedWriteProposalReview、Data Connection writeback queue、SourceLivePage 聚焦 76/76 通过，Foundry Web typecheck 通过。

## Retention archive probe 的 Data Connection 覆盖修复

原归档探针仍引用已经移除的 Data Connection `payload` 列，并且只插入 row-event history；它没有覆盖 event refs、payload-free tombstones 或 Dataset Kernel superseded primitives，因此不能作为完整的 Data Connection archive evidence。这个缺口会让探针看似通过，但实际没有验证生产保留谓词最重要的四条边界。

探针现已改为使用当前 schema 的 `row_payload`、`provenance` 和 `diagnostics` 字段；delete row event 使用空 payload 和空 search text，避免测试数据把已删除业务内容重新写入历史。新增三类 fixture：无匹配事件的 stale event refs、payload-free tombstones，以及在 active view 仍存在时受保护、在不同 transaction 下可归档的 Dataset Kernel superseded primitives。每条 fixture 的 SQL 参数会按该语句实际引用的最高 `$N` 截断，避免探针参数数量与 prepared statement 不一致；marker 导出也同时识别四类当前 schema 的身份字段。

现场 PostgreSQL 回归结果：

- Data Connection-only probe：4 个 family、12 条 fixture，12/12 完成 preflight、manifest 导出、SHA-256 校验和精确删除匹配，rollback 后 residual rows 为 0。
- Full non-core probe：14 个 family、28 条 fixture，插入/导出/删除均为 28，manifest 完整，`status=ok`，rollback 后 residual rows 为 0。
- 两次探针均使用事务内 fixture 并在结束时回滚；没有删除任何生产 Data Connection 数据。探针后的 `VACUUM (ANALYZE)` 只更新统计信息，用于保持后续容量诊断准确。

这证明当前通用 archive path 能够在删除前导出完整行镜像、按同一 predicate 精确删除，并在 active view、latest row/tombstone event 与 superseded primitive 之间 fail closed；它不是对生产数据执行归档的授权。生产归档仍须绑定明确的 retention policy、审批和可回放 artifact，不能用 synthetic probe 结果代替容量治理决策。

## 2026-08-01 稳定身份与快照去重复核

- 对 `OCEANS-X Port Codes - governed` 的 7,890 条当前镜像行做了实时唯一性校验：`portCode` 非空 7,890 条、唯一 7,890 条、重复 0 条；因此把该 REST source 的 `primaryKeyPaths` 配置为 `portCode`。
- 对天气观测源配置了 `stationId,observedAt,readingType`；对 2 小时预报配置 `timestamp`；对 24 小时和 4 日预报配置 `date`。每个配置都通过 `POST /api/data-connection/syncs/plan` dry-run，HTTP 200、`blocked=false`、`warnings=[]`。这使 REST connector 明确处于 `configured_primary_key / semanticIdentity=stable`，而不是 content-addressed raw snapshot-only。
- Port Codes 首次正式同步（`dryRun=false`）完成 7,890 行；这是从旧内容寻址身份迁移到稳定身份的一次性 upsert/delete 过渡。随后在旧编译产物上复现了每次快照重复写 7,890 个 upsert 的问题。
- 根因是快照去重比较安全策略时使用未排序的 `JSON.stringify`：PostgreSQL JSONB 读回会改变对象键顺序，语义相同的 `policyId/markings` 被误判为版本变化。`mirror_projection.ts` 现改用键序稳定的 `stableDigest`；新增 PostgreSQL 回归覆盖“安全策略键顺序被规范化但快照未变化”的场景。
- 重新编译并重启 API 后，Port Codes 再次真实同步完成；source-mirror run 报告 `changesInserted=0 / changesUpdated=0 / changesDeleted=0`，诊断为 `7890 unchanged mirrored rows were omitted from the row-event journal`，按 run 查询 row-event summary 为 0/0/0。这是当前实时链路证据，而不是只通过内存单测。

本次修复没有删除历史重复事件或 tombstone；它们继续由既有 retention policy 管理。稳定主键配置和快照去重分别解决“身份漂移”和“无变化快照事件膨胀”，不能把历史容量告警误报为已清理。

## 2026-08-01 保留策略按来源/数据集复核（最新）

本次新增的 `tools/database/check_foundry_platform_db_storage.mjs` 只读审计会从活动 schedule 与最新 source mirror 绑定解析 `target_dataset_id`，并读取 `transactionType`、`snapshot_polling`、运行频率和每次快照事件量；它不会把建议窗口写回数据库，也不会执行 archive/prune。当前 `retentionPolicyMode=audit_only`，任何归档资格统一为 `blocked`，因为诊断本身不能证明 latest view 与 tombstone 保护已经满足破坏性操作条件。

现场 PostgreSQL（`2026-08-01T14:20Z` 左右）结果：

- 67/67 个存储监控表存在且物理表状态为 `ok`；Data Connection 新增纳入 `source_mirrors` 与 `source_mirror_checkpoints`，不再只看 schedule 和 row-event 表。
- 34 个 source mirror、34 个 checkpoint 全部有 `target_dataset_id`；row events/ref 各 140,022 行，悬空 ref 为 0；active rows 与 tombstone 指向的 latest event 缺失均为 0；delete row events 17,980 条均为 payload-free。
- Dataset Kernel active view 99 行全部有 dataset/transaction proof。当前 mirror row-event primitives 为 156,563 行，journal 为 140,022 行；两边按 `eventId` 交叉引用 140,005 行。剩余 16,558 条 kernel proof 是可由 30 天 superseded-primitives 窗口治理的历史冗余，17 条 journal 缺 kernel proof 属于 2026-07-25 的 NEA 历史运行，不是当前活动天气数据的 active-view 缺口。
- 全局 365 天事件 / 30 天 tombstone 预测为 19,831,693 / 563,926，约 58.47 GB logical event bytes，因此整体仍为 `critical`；这是容量生命周期红线，不表示当前表损坏。
- 审计已识别 9 个来源/数据集级缺口：6 个高频天气快照（10 分钟或 1 小时）以及 3 个大快照（单次平均事件量至少 1,000，包含 Port Codes 的约 8,876 条/次）。按审计建议 30 天事件、7 天 tombstone 重新估算约 3,132,826 / 149,666、9.14 GB，约减少 84%，但这只是治理方案模拟值，尚未执行删除。

这与 Palantir 的原始模型对齐方式是“策略作用域对齐”，不是把所有 Dataset 共用一个全局删除天数：Retention policy 应在 space 内按 dataset selector 与 transaction selector 选中范围，latest-view transaction 默认受保护；Data Connection 负责把外部系统同步进受治理 Dataset，出站写回另由 webhook/export 或 Ontology Action 负责。参照：

- <https://www.palantir.com/docs/foundry/retention/manage-retention-policies>
- <https://www.palantir.com/docs/foundry/data-lifetime/core-concepts-data-lifetime>
- <https://www.palantir.com/docs/foundry/data-connection/overview>

因此本轮修复先落在“可审计的来源/数据集绑定 + fail-closed 归档门禁 + 方案模拟”上；真正缩短某个 Dataset 的保留期前，仍需写入受治理的显式 policy、验证 active-view/latest-event 保护并生成可回放 archive manifest，不能由容量诊断器静默删数。

## 2026-08-01 Dataset scoped retention gate（实现）

上一节的 `audit_only` 诊断已经能找出 9 个来源/数据集级缺口，但它仍不能成为归档授权。本轮新增 `tools/storage/data_connection_retention_policy.mjs`，把作用域和授权拆开：

- policy 必须精确带 `organizationId + spaceId + namespace + targetDatasetId`，可继续带 `sourceId`、`projectId` 和 `transactionId`；同等 specificity 的重复 policy 直接 `blocked`，不猜选。
- 事件、event refs、tombstone 和 Dataset Kernel superseded primitives 各自生成参数化 predicate；event refs 会回连 row-event 取 Dataset/source/project，kernel 使用 `payload_dataset_id/payload_project_id/payload_transaction_id`，不会把业务 ID 拼进 SQL。
- `latestViewProtection=true`、`archiveRequired=true`、正整数 event/tombstone retention days、显式 `approvalId/approvedBy/approvedAt` 以及当前 active-view/tombstone proof 全部满足后才是 `ready`；否则归档计划是 `blocked`，不会产生 eligible family。
- `db:retention:archive` 与 `db:retention:enforce` 接受 `--data-connection-policy-file`。archive manifest 会记录 scoped authority；enforce 必须再次提供同一 Dataset policy，校验 manifest scope、SHA-256、cutoff 和 exact row image 后才可走已有删除门禁。没有 policy file、审批证据或 proof 时，`--yes` 也不能绕过。
- 调度的 `operationalPolicy.retention` 现在只允许保存 `mode=declared` 的 30/7 类保留意图，并明确标注“不是删除授权”；真正 approved policy 仍由受治理的外部审批 artifact 传入 archive/enforce。

回归结果：scoped policy/SQL、archive/enforce 29/29；sync schedule 20/20；当前 PostgreSQL 对四类 Data Connection scoped predicate 均做了只读解析，未执行生产 archive 或 delete。当前环境没有可用的 approved policy file，因此真实生产数据仍保持 `blocked`，这是预期的 fail-closed 状态。

最小 policy 文件必须包含 `policyId`、tenant 三元组、`targetDatasetId`、两个 retention days、`latestViewProtection/archiveRequired`、approved approval evidence 和 proof；例如：

```json
{
  "policyId": "policy-dataset-one",
  "organizationId": "platform",
  "spaceId": "platform-default",
  "namespace": "foundry-platform",
  "targetDatasetId": "dataset:...",
  "eventRetentionDays": 30,
  "tombstoneRetentionDays": 7,
  "latestViewProtection": true,
  "archiveRequired": true,
  "approval": { "status": "approved", "approvalId": "...", "approvedBy": "...", "approvedAt": "..." },
  "proof": { "activeViewVerified": true, "tombstoneProtectionVerified": true }
}
```

该分层对应 Palantir 的 Dataset/transaction selector、latest-view 默认保护和 archive-before-sweep 原则；它把“看见容量问题”与“获得某 Dataset 的可删除授权”分成两个不同状态，避免用全局 365/30 天数或 UI 上的一个按钮替代作用域和审批。

## 2026-08-01 按需镜像新鲜度语义修复（实现）

现场复核发现 Windchill 来源的同步全部是“按需”，但镜像健康仍把通用 24 小时年龄阈值当成告警。这不是数据失败，而是把没有 freshness contract 的按需镜像误当成定时同步。`deriveDataConnectionSourceMirrorHealth` 现在保留 `staleMirrors` 计数供审计查看，只有存在 active sync schedule 时才把它提升为 `stale_mirrors` attention；真正的 failed mirror、schedule circuit、checkpoint retry/lease 和 schema review 信号不受影响。暂停或没有计划的来源不会因为没被主动运行而被误报。

回归与现场证据：

- source mirror focused tests 15/15；新增“按需旧镜像不告警”和“active cadence 仍告警”两条回归。
- PostgreSQL transaction matrix 真实库 3/3 通过：SNAPSHOT、APPEND、UPDATE、CDC delete、稳定 security JSON digest 和重复 event-id 不变式均通过；测试租户清理后残留 synthetic mirror events 为 0，重复 event-id 为 0。
- 真实库 active rows 17,569、tombstones 18,741、event refs 141,544；active/tombstone 指向的 latest event 缺失均为 0，event refs 孤儿为 0。
- `npm run api:compile`、全量 `npm run typecheck -- --pretty false` 与 `npm run foundry:build` 均通过；API 重启后 `/api/ready` 和 `/api/health` 仍为 HTTP 200，PostgreSQL persistence 为 ready。浏览器现场的 Windchill“镜像运行健康度”由“需关注/镜像过期”变为“健康/该来源按需运行，当前不评价镜像新鲜度”，同步卡仍明确显示“按需”。
- 调度状态另行保留历史语义：当前 PostgreSQL 为 `active=25 / due=0`，其中 19 条的 `lastStatus=blocked` 是历史最近一次运行结果，且当前 `blockerKind`/diagnostics 已清空；没有把它们静默改写成 completed，以免抹掉审计证据，计划器将其显示为“已安排重试”，而不是“计划已熔断”。

这项修复不等于容量治理完成：当前只读 storage audit 仍为 `critical`，原因是 9 个来源/数据集没有 approved scoped retention policy，投影的长期 logical event bytes 约 58.46 GB、建议窗口约 9.14 GB；没有受审批的 policy file 和 active-view/tombstone proof 时，生产 archive/enforce 继续保持 `blocked`。此前真实 archive probe 在大表 `VACUUM (ANALYZE)` 阶段超时，未留下 probe marker，也没有改动生产数据；该探针仍不能被算作生产归档通过。

## 2026-08-01 归档审批绑定修复（实现）

继续按官方 Retention 生命周期核对后，发现仅要求 policy 文件携带 `approvalId/approvedBy/approvedAt` 仍然不够：文件本身不能证明审批真实存在，也不能证明审批内容针对同一个 Dataset。现在生产 CLI 的 scoped archive/enforce 路径在解析 policy 后，会用同一 tenant、space、namespace 和 approvalId 查询 `platform_control_panel_approvals`，并要求：

- 审批记录的 `module_id` 和 payload `moduleId` 都是 `data-connection-retention`，状态同时为 `approved`；
- 审批记录中的 Dataset scope、租户 scope、两个 retention window、latest-view/archive flags 与 policy 的规范化 digest 完全一致；
- reviewer 和 review time 与 policy 的 approval evidence 一致。

未找到真实审批记录、记录状态不是 approved、scope/digest 不一致或 durable reviewer 列与 payload 不一致时，解析结果加入明确 blocker，不能因为 `--yes` 或 policy 文件自带 approved 字段而获得删除资格。纯函数与 archive/enforce 回归共 34/34 通过；当前真实 PostgreSQL 查询显示 `data-connection-retention` 审批记录为 0，使用仅用于验证的虚拟 policy 得到 `approval_record_missing`，未执行任何 archive/delete。

这把“审批声明”与“持久化审批事实”分开，和 Palantir Retention Policies 的独立策略、transaction-level mark/sweep 与不可逆删除前审查边界一致。参照：

- <https://www.palantir.com/docs/foundry/retention/manage-retention-policies>
- <https://www.palantir.com/docs/foundry/retention/policy-execution>

## 2026-08-01 Retention request bundle（实现与现场验证）

为避免把“发现缺口”误包装成“已经批准”，新增 `tools/storage/prepare_data_connection_retention_requests.mjs` 和 `db:retention:requests`：它在只读 PostgreSQL transaction 中复用 storage/churn 审计，生成确定性的 Dataset/Space 级申请包。申请包包含：

- 精确的 organization/space/namespace/project/source/target Dataset 绑定和 schedule 证据；
- 30 天事件、7 天 tombstone 的建议窗口（仍是提案，不是实时删除配置）；
- `Select` Dataset selector、snapshot transaction selector、latest-view protected 语义；
- `data-connection-retention` 审批 module、规范化 policy authority 和 SHA-256 digest；
- 同一 scope 重复、scope 不完整、或超过官方每个 Space 50 条自定义 policy 上限时的 fail-closed blocker。

现场执行 `npm run db:retention:requests -- --limit 25` 得到 `status=pending_approval`：当前诊断样本包含 7 个缺少显式 retention policy 的镜像，均落在 `platform/platform-default`，生成 7 个 request、0 个自动写库动作；storage diagnostic 仍为 `attention`，而不是把申请包误记为已治理。Control Panel modules 现注册 `data-connection-retention`，因此审批请求可以在通用 Approvals inbox 中按正确 module 建立和审阅；审批后仍必须用持久化 approvalId/reviewer/time 生成 policy file，archive/enforce 会再次核对 durable approval、digest 和 active-view/tombstone proof。

回归结果：request bundle 4/4、Control Panel API compile/typecheck 通过。该工具没有创建审批、改变 schedule、归档或删除任何生产行；在真实审批记录仍为 0 的情况下，生产 archive/enforce 继续保持 `blocked`。

## 2026-08-02 Control Panel retention request flow（实时服务验证）

- API/Web 托管运行时已重启；`/api/ready` 与 `/api/health` 返回 HTTP 200，PostgreSQL 为 ready，`realWritesEnabled=false` 且 approval gate 已配置。
- Control Panel 的 “Data Connection retention approvals” 表单不再接受手工 policy JSON；页面从当前租户的只读诊断加载 Dataset 候选，并显示精确目标 Dataset、30d events / 7d tombstones、latest view `protected` 与当前 digest。
- 当前项目现场返回 7 个候选，全部绑定 `organization=platform`、`space=platform-default` 与项目 scope；页面候选与数据库诊断一致，未创建任何审批记录。
- `platform_control_panel_approvals` 中 `module_id=data-connection-retention` 的 durable 记录仍为 0；本轮没有点击“申请”、批准、归档或删除，故生产数据未发生写入或破坏性变更。
- 创建入口要求客户端带回当前 digest，服务端重新读取候选并用 PostgreSQL advisory lock 做幂等；候选变化、租户不匹配或 digest 过期都会 fail closed。

这与官方 Retention 模型保持同一边界：policy 按 Space 管理、Dataset selector 使用明确的 Select 范围、latest view 默认受保护、每个 Space 最多 50 个自定义 policy；申请本身不是执行授权，执行仍需 durable approval、精确 scope/digest 与 active-view/tombstone proof。

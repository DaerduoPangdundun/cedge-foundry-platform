# 平台存储优化详细描述 - 2026-06-27

日期：2026-06-27

本文件是 2026-06-27 存储优化工作的中文详细描述。它补充
`2026-06-27-daily-plan.md`、`2026-06-27-storage-closure-manifest.md` 和
`2026-06-27-post-commit-audit.md`，并与
`2026-06-27-runtime-evidence.md` 一起记录本日 runtime-shaped verification
边界。本文重点回答三个问题：

- 今天把存储优化推进到了哪里；
- 哪些能力已经可以算作本轮局部闭合；
- 哪些仍然不是“整体存储系统完成”的证据。

## 总体结论

6 月 27 日这轮工作把平台存储从“多个产品模块各自写各自的状态”继续往
DatasetKernel/StorageKernel 统一证明链推进了一大步。当天最重要的结果不是
新增某个单点功能，而是把几个关键产品面放到了同一套受治理的写入、读取、
审计和修复语义下面。

本轮已经完成的局部闭合包括：

- Code Repository 已经成为 DatasetKernel 的一等 provider；
- Code Repository create/update/delete 写入已经进入 DatasetKernel projection
  commit gateway；
- Data Connection 镜像行、source resource 和 connector fallback sync 更接近
  DatasetKernel 统一投影模型；
- StorageKernel planned database read 继续保持数据库式读取契约；
- Persistence/repair-control 从 API 事实推进到 Control Panel 可见操作面；
- DatasetKernel repair dispatch、source mirror replay、project resource file
  blob/compaction 已经补到脚本化 runtime harness 级别；
- ontology promotion 兼容了 Data Connection 和 ontology-as-code 所需的投影
  payload 形态；
- i18n、typecheck、架构守卫和 focused tests 已经为本轮存储提交提供了证据。

但是，这还不能说整个平台存储优化已经完成。当前完成的是“代码库 provider、
数据连接镜像、计划读取、修复队列控制面、本地脚本化运行证据”这一组局部闭合。
更大的生产级运行时证据仍然缺口明显：真实常驻 materialization worker、真实
source sync 长跑、真实外部系统多周期 replay、大文件/对象存储后端长跑、
CDC/增量同步和生产级操作检查都还没有成为本轮提交的证据。

## 起点

本日工作的起点是：

```text
c8aab2e5b feat: register code repositories with dataset kernel
```

这个起点已经让 `code_repository` 进入 DatasetKernel provider 注册视野，但还
没有完整闭合 Code Repository 写入、读取模型、发布回执、active-view 证据、
以及 provider coverage 测试。

6 月 24 日之后的平台状态已经不是简单检查“当前视图是否存在”，而是开始检查
数据库式证明链是否闭合：transaction identity、commit status、temporal
cursor、active-view cursor closure、schema governance、lineage、row event、
payload shape、content digest 和 ledger snapshot alignment 都成为读取可靠性
的一部分。

6 月 27 日的任务，就是把更多真实产品路径迁移到这条证明链上，并把工作树里
混杂的存储相关改动收口成可提交、可审计、可继续推进的边界。

## 当天提交

本日已经形成三个关键提交：

```text
8230bd7b9 feat: close storage dataset kernel slice
e8fb70fc3 feat: surface governed data connection resources
8c95f430d docs: audit storage closure commits
```

### 8230bd7b9: 存储核心切片闭合

这是 6 月 27 日的核心存储提交。它包含 48 个文件，重点是：

- Code Repository DatasetKernel provider；
- Data Connection storage convergence；
- Persistence/repair-control；
- ontology promotion compatibility；
- Control Panel repair queue；
- i18n gate cleanup；
- 6 月 27 日的日计划和 staging manifest。

这个提交的价值在于，它把存储核心变更从更大的脏工作树里切出来，避免把
Simulation/Sandbox、临时 Windchill 探针、plugin tooling、PowerPoint lock file
等无关内容混进存储提交。

### e8fb70fc3: Data Connection 产品面跟进

这个提交把 Data Connection 的治理资源从后端存储证明链继续暴露到产品可见
路径：

- source exploration 能看到 sync scope 和 resource status；
- source wizard 能保存 Windchill discovered source；
- sync run 支持 dry-run 选项；
- Object Preview 能路由到 Data Connection source-resource 表面；
- Windchill connector config 保持兼容。

它被拆成单独提交是合理的，因为这部分不是纯存储内核，而是存储治理能力在
产品 UI 上的显性化。

### 8c95f430d: 提交后审计

这个提交新增了 `2026-06-27-post-commit-audit.md`，逐条审计 6 月 27 日 daily
plan 里的完成标准。审计结论是：

- 本轮 storage slice 的本地完成标准已经达成；
- Data Connection 产品面已经单独提交；
- 但 broader storage optimization 仍然没有完成，因为运行时和生产级证据还不够。

## 核心能力进展

### 1. Code Repository 进入 DatasetKernel 证明链

Code Repository 是本日最干净的 provider-hardening 切片。

本轮之后：

- `code_repository` 已经注册为 DatasetKernel provider；
- shared code read model 能产生 DatasetKernel transaction 和 row-event facts；
- Postgres code provider 使用
  `commitPlatformDatasetKernelProjectionWriteBatch(...)`；
- create、update、delete 都能返回 DatasetKernel write projection、publish
  receipt 和 active view 证据；
- contract/coverage/architecture tests 覆盖了 provider 注册和 runtime read 边界。

这件事很关键，因为 repository-backed auxiliary resources 和 ontology-as-code 不
应该继续绕开统一存储证明链。如果代码库状态仍然只存在于产品本地记录里，它
就无法和 Data Connection、Object Index、Workflow Lineage、Asset Graph 等
投影事实进入同一套审计、修复和计划读取模型。

### 2. Data Connection 镜像与 source resource 收敛

Data Connection 是本日风险更高、产品面更宽的部分。它同时涉及：

- connector fallback sync；
- mirrored dataset rows；
- project-scoped source resources；
- route/service 行为；
- frontend source exploration 和 source wizard。

本轮存储核心提交已经把 Data Connection mirror projection 往 DatasetKernel 写入
边界继续推进：

- Codebeamer fallback sync 可以在没有 live connector service 的情况下产生 sync
  artifacts；
- multi-tracker Codebeamer fallback sync artifact 可以投影成 mirrored dataset
  rows；
- mirror projection commits 按 run 拆分；
- schema governance field identity 从 artifact id 调整为更稳定的 entity ref；
- transaction id 和 active-view cursor 与 DatasetKernel projection contract 对齐；
- project source resource 写入保持项目作用域，避免不同项目 source id 互相污染。

随后单独的产品面提交把这套能力呈现到 Data Connection UI，使用户能够从
source exploration、source wizard 和 Object Preview 看到这些受治理资源。

### 3. StorageKernel planned database read 仍然保持闭合

StorageKernel planned read 是数据库式存储接口的关键证据。本轮没有把它当成新
功能扩张，而是持续确认其契约不被破坏。

当前 planned read/result 能表达：

- requested/available/missing/duplicate/readable columns；
- record access mode；
- equality filters；
- filter-index evidence；
- cursor paging；
- primary-key ordering；
- row/cell/page integrity；
- governance blockers；
- recommended actions；
- stable audit digests。

对应测试继续覆盖 malformed filters、duplicate filter columns、unsupported
operators、JSON filter targets、invalid enum values、point-read conflicts、
missing records、duplicate primary keys、missing required cells、invalid cell
types 和 invalid enum cells。

这说明 StorageKernel 仍在朝“数据库式读取计划和结果”演进，而不是退回“直接拿
projection record helper”的松散模式。

### 4. Repair-control 从事实模型进入操作面

6 月 27 日之前，repair review、external ownership、dispatch receipts 等已经
有不少 API 和事实模型基础，但操作员可见的闭环不够。

本轮做了两件事：

- 后端增加 platform-admin repair review external-reference route；
- 前端 Control Panel Persistence 页面增加 repair queue 操作面。

现在 Control Panel 可以：

- 加载 DatasetKernel repair receipt inventory；
- 按 namespace 查看 repair queue；
- 看到 storage-owned review、external-reference、proof-step counts、dispatch
  counts；
- claim、close、reopen repair review；
- 发起 external-owner handoff；
- 触发 repair dispatch；
- 从 route 返回结果刷新库存状态。

这把修复事实从“只有测试和内部 API 能看懂”推进到“控制面可以操作”的状态。

### 5. Persistence diagnostics 和 ontology promotion 兼容性

本轮还修正了两个会影响存储闭环可信度的问题。

Persistence diagnostics 方面：

- ready backend 写入失败不再被错误描述成“persistence not ready”；
- public failure message 会隐藏 PostgreSQL credential；
- operator 仍能看到足够诊断信息，但不会泄漏连接秘密。

Ontology promotion 方面：

- 接受 vector properties；
- 接受 creation `groupIds` / `interfaceIds`；
- 接受 implemented object type 中的 short interface property ids。

这让 Data Connection mirror ontology projection 和 ontology-as-code promotion
可以使用更接近真实投影 payload 的形态，而不是为了通过 validation 被迫做有损
改写。

## 验证证据

本轮存储核心提交前后已经跑过 focused tests 和 gate。核心证据包括：

```powershell
npx tsx --test apps/api/src/code/providers/postgres_code.test.ts apps/api/src/routes/code.test.ts
npx tsx --test packages/shared/src/platform_dataset_kernel_contract/transaction_projection_providers.test.ts packages/shared/src/platform_dataset_kernel_contract/catalog_coverage.test.ts
npx tsx --test packages/shared/src/platform_dataset_kernel_architecture/provider_runtime_product_reads.test.ts packages/shared/src/platform_dataset_kernel_architecture/storage_facade.test.ts packages/shared/src/platform_dataset_kernel_architecture/budgets.test.ts
npx tsx --test apps/api/src/data_connection/sync/mirror_projection.test.ts
npx tsx --test apps/api/src/data_connection/connectors/codebeamer/codebeamer_connector.test.ts apps/api/src/data_connection/connectors/service.test.ts apps/api/src/data_connection/resources/project_source_resources.test.ts apps/api/src/routes/data_connection.test.ts
npx tsx --test packages/shared/src/platform_dataset_kernel_contract/data_connection.test.ts packages/shared/src/platform_dataset_kernel_contract/transaction_projection_providers.test.ts packages/shared/src/platform_dataset_kernel_architecture/provider_runtime_product_reads.test.ts
npx tsx --test packages/shared/src/platform_storage_kernel/database_read_plans.test.ts packages/shared/src/platform_storage_kernel/database_read_results.test.ts
npx tsx --test packages/shared/src/platform_dataset_kernel_architecture/storage_catalog_contract_governance.test.ts
npx tsx --test packages/shared/src/platform_storage_kernel/database_integrity.test.ts packages/shared/src/platform_storage_kernel/database_graph.test.ts packages/shared/src/platform_storage_kernel/trust_gates.test.ts
npx tsx --test apps/api/src/routes/persistence_dataset_kernel_repair_review.test.ts apps/api/src/routes/persistence_dataset_kernel_repair_review_transitions.test.ts
npx tsx --test apps/api/src/core/persistence/platform_dataset_kernel_repair_review_external_reference.test.ts apps/api/src/core/persistence/platform_dataset_kernel_repair_review_lifecycle.test.ts
npx tsx --test apps/api/src/core/persistence/platform_persistence_helpers.test.ts apps/api/src/ontology/promotion/platform_ontology_promotion_validation.test.ts
npx vitest run --config vitest.config.ts apps/foundry-web/src/features/control-panel/panels/PersistencePanel.test.tsx apps/foundry-web/src/features/control-panel/panels/PersistencePanelModel.test.ts
npm --prefix packages/shared run build
npm --prefix packages/shared run typecheck
npm --prefix apps/api run typecheck
npm run foundry:typecheck
npm run i18n:check
git diff --cached --check
git diff --check
```

Data Connection 产品面跟进提交还单独验证了：

```powershell
npx vitest run --config vitest.config.ts apps/foundry-web/src/features/data-connection/shared/useSourceLivePageController.test.tsx apps/foundry-web/src/features/data-connection/source-creation/sourceWizardPersistentSource.test.ts apps/foundry-web/src/features/data-connection/panels/SourceLiveExploreSource.test.tsx apps/foundry-web/src/components/layout/ObjectPreviewDock.test.tsx apps/foundry-web/src/app/AppModel.test.ts
npx vitest run --config vitest.config.ts apps/foundry-web/src/features/data-connection/shared/dataConnectionClient.test.ts apps/foundry-web/src/features/data-connection/source-creation/sourceCreationModel.test.ts apps/foundry-web/src/features/data-connection/source-creation/sourceWizardDraftPersistence.test.ts
npx tsx --test apps/api/src/data_connection/connectors/windchill/windchill_connector.test.ts
npm run foundry:typecheck
npm run i18n:check
git diff --cached --check
```

提交后又补跑了一组 runtime-focused 验证，覆盖 materialization worker、repair
dispatch、projection worker service、source mirror store、Data Connection connector
service 和 route 层 source mirror checkpoint/drain 入口。详细边界见
`2026-06-27-runtime-evidence.md`。

在此基础上，本日还新增了七条可重复执行的脚本化 harness：

```powershell
npm run storage:runtime-harness
npm run storage:source-mirror-replay-harness
npm run storage:source-mirror-replay-server-harness
npm run storage:project-resource-file-harness
npm run storage:object-store-harness
npm run storage:project-resource-object-store-harness
npm run storage:object-store-series-harness
npm run storage:object-store-series:status
npm run storage:object-store-real-bucket-gate
npm run storage:object-store-real-bucket-preflight
npm run storage:object-store-minio-gate
npm run storage:object-store-harness:test
npm run storage:maintenance-cleanup-harness
npm run storage:materialization-scheduler-lifecycle-harness
npm run storage:materialization-scheduler-server-harness
npm run storage:operator-repair-ui:test
npm run storage:source-mirror-external-preflight
npm run storage:readiness:quick
```

它们分别证明：

- DatasetKernel missing active view repair intent 可以通过 runtime route dispatch
  入队，再由 materialization worker 发布 repaired projection，并在第二次 worker
  run 时收敛为 `empty`；
- Control Panel operator repair UI 现在也有固定 storage gate：
  `storage:operator-repair-ui:test` 运行 PersistencePanel model 和 UI smoke，覆盖
  namespace refresh、repair dispatch POST、dispatch/queued/materialization queued receipt
  汇总回显、external-owner handoff POST，以及后续 inventory refresh 收敛到
  no-repair-review 视图；这仍是 happy-dom/model 级证据，不等于真实浏览器、真实常驻
  worker 完成后端到端长链路；
- 新增 `storage:readiness:quick` 作为非破坏性的当前状态聚合 gate：它串起
  source mirror external preflight repeat gate、object-store real bucket preflight 和
  operator repair UI test，输出统一 JSON summary。当前本机结果为 `total: 3`、
  `ready: 1`、`notReady: 2`、`failed: 0`：operator repair UI ready，external
  Windchill source 因缺 base URL/credentials/project scope 为 not_ready，object-store
  因 backend 仍是 local-fs 为 not_ready。默认这是观察型 readiness 汇总；如要在
  CI/部署环境强制全部 ready，可加 `--require-ready --strict`；
- failed source mirror checkpoint 可以通过 scheduler route 重放为 non-dry-run
  connector sync，恢复为 ready checkpoint，并通过 `nextRunAt` 防止下一次调度立刻
  重复调用 connector；`storage:source-mirror-replay-server-harness` 又把这条推进到
  真实 Fastify app、真实 route registry、platform-admin scheduler status route 和
  projection scheduler lifecycle：live timer 第一次 tick 完成 replay，随后三个 idle
  ticks 保持 connector calls 为 1，证明同一 server 生命周期内 `nextRunAt` 防重复生效；
  随后又补 `--output-dir` artifact 输出，写出 timestamped report、`server-latest.json`
  和 `server-index.jsonl`，index row 回显 connectorCalls、replay ready/required、first replay tick、
  scheduler ticks 和 failures；本轮继续补 `storage:source-mirror-replay-server:status`
  和 `storage:source-mirror-replay-server:status:test`，status checker 会 strict 复验
  server route、projection-only lifecycle、clean scheduler start、first replay ready/readback、
  idle tick 不重复 connector、connector non-dry-run objectRef、scheduler final state、
  timestamped report/latest/index 自描述路径和 index tail 摘要；真实 harness 产物加
  status gate 已通过，`findings: []`、artifact index verified 为 true；继续新增
  `storage:source-mirror-replay-server-gate` 和 gate 单测，单命令会重复运行 server
  harness、复用 status checker 验收最终 latest/index，并由 gate 自己确认每一轮
  route/lifecycle/first replay/idle dedup/connector/scheduler 证据都达标。2 轮 gate
  已通过，`repeatArtifacts.statusIndexRows: 2`、`statusDistinctIndexReportPaths: 2`、
  `repeatReplay.totalConnectorCalls: 2`、`findings: []`，给后续长跑或真实外部 source
  sync gate 留出可复验入口；随后又把 live-window contract 下沉到同一条链路：
  server harness 支持 `--min-live-duration-ms` 和 `--required-ticks`，report/index/status
  都记录并验证 `liveWindow.durationMs`、started/finished timestamp delta 和 required ticks，
  gate 也会逐轮聚合 `totalDurationMs`、min/max duration。2 轮、每轮至少 5 tick/4500ms
  live window 的 gate 已通过，`totalDurationMs: 10301`、`minDurationMs: 5144`、
  `maxDurationMs: 5157`、`totalSchedulerTicks: 10`、`totalConnectorCalls: 2`、
  status findings 为空；外部 source 侧新增 `storage:source-mirror-external-preflight`
  和测试入口，它只检查显式 Windchill WRS 配置，不使用旧 smoke 脚本里的默认内网地址/
  默认账号，也不请求外部系统；输出会 redacted base URL credential，并报告
  baseUrl/credential/project scope readiness。本机当前结果为 `ok:false`，
  findings 是 `base_url_missing`、`credentials_missing`，warning 是
  `project_scope_missing`；随后又补上 `--output-dir` artifact 输出和
  `storage:source-mirror-external-preflight:status`，写出 timestamped report、
  `external-preflight-latest.json` 与 `external-preflight-index.jsonl`，status 会验证
  report/latest/index 自描述路径、index tail 摘要、ready/project scope 门槛和不泄密摘要。
  本机 not-ready preflight artifact status 已通过，`artifacts.verified: true`、
  `indexRows: 1`、status findings 为空；因此真实外部 source sync 仍未跑通，但缺口已经有
  可审计、可落盘、可复验的 readiness preflight；随后新增
  `storage:source-mirror-external-preflight-gate` 单命令入口，支持 `--repeat-count`，
  会重复运行 preflight、复用 status checker 验收最终 latest/index，并由 gate 自己聚合
  每轮 ready/not-ready/warning 状态。当前本机 2 轮 gate 通过，含义是
  `statusIndexRows: 2`、`statusDistinctIndexReportPaths: 2`、latest reportPath 绑定正确、
  `readyRuns: 0`、`notReadyRuns: 2`、`warningRuns: 2` 且 status findings 为空；如环境要求
  真实 source ready，可加 `--require-ready --min-project-count 1 --fail-on-warnings`
  把缺配置/缺 project scope 转成 gate failure；
- project resource file 上传内容不进入 metadata response，内部落为 local
  `blob-ref`，可以通过 Buffer read 和多 chunk streaming read 读回 1 MiB payload，
  并通过 `project_resource_compaction` materialization 写入 DatasetKernel ledger 和
  active view；随后归档同一 resource 会写入 delete projection，阻断 list/read/stream，
  并让 DatasetKernel active view 收敛到 file count 0；最后 harness enqueue
  `project_resource_blob_cleanup` materialization job，由 worker 调用可复用的 project
  helper 执行 orphan scan，对不再被 active manifest 引用的 blobRef 做物理删除；blob
  collection 现在按 tenant/project/resource scoped，harness 还验证 cleanup tenant A 的
  archived resource 不会删除 tenant B/project B 的 active blob，tenant B 仍可 read；
  focused storage test 同时覆盖 active manifest 存在时 cleanup 不误删，以及跨租户/跨项目
  active blob 不被误删；
- `storage:object-store-harness` 现在提供真实 S3/OSS endpoint smoke 入口：默认本地
  `PLATFORM_BLOB_BACKEND=local-fs` 时输出 skipped；如果设置
  `PLATFORM_BLOB_BACKEND=s3|oss` 和对应 bucket/endpoint/prefix/凭据，它会通过统一
  blob store 执行 write -> read -> stream -> list -> delete -> second delete/list cleanup，
  从而把 fake-client adapter 证据推进到真实 bucket 可重复验证；payload 默认 1 MiB，
  可通过 `PLATFORM_STORAGE_OBJECT_STORE_HARNESS_BYTES` 调整，默认上限 64 MiB；
- `storage:project-resource-object-store-harness` 又把对象存储验证推进到上传型 Project
  Resource 产品路径：配置真实 bucket 后，它会通过 `createProjectService` 创建 file
  resource，确认 metadata 不携带 content、内部落为对象存储 blob-ref，随后执行
  readResourceFile、streamResourceFile、archiveResource 和
  `project_resource_blob_cleanup` worker cleanup，证明真实对象存储 backend 能承载
  project resource file 生命周期；payload 同样默认 1 MiB，并复用
  `PLATFORM_STORAGE_OBJECT_STORE_HARNESS_BYTES`；
- `db:maintenance:run --enqueue-project-resource-blob-cleanups` 可以把 storage diagnostics
  中的 project-resource file candidates 规划/排队为
  `project_resource_blob_cleanup` jobs，并通过 dry-run summary finding 暴露未开启或未
  `--yes` 的待排队工作；`storage:maintenance-cleanup-harness` 还验证了 tenant-scoped
  enqueue payload 和 queued/running 去重后的 skipped summary；
- materialization worker scheduler 现在有独立 lifecycle contract：
  `storage:materialization-scheduler-lifecycle-harness` 使用真实 scheduler 和统一 runtime
  scheduler lifecycle 验证默认 disabled、显式 enabled 后 start；它现在通过真实
  core runtime services、memory persistence 和 shared materialization worker factory
  消费一个 `project_resource_blob_cleanup` queued job，第一 tick 写入 succeeded/diagnostics，
  第二 tick 收敛为 `empty`，shutdown stop 后 scheduler 停止；system summary 现在也能通过
  `schedulerStatus.materializationWorker` 暴露 started/ticks/completed/empty/failed 状态。
- `storage:materialization-scheduler-server-harness` 把上一条推进到真实 HTTP app 路径：
  它启动 Fastify `createApp`、真实 `createPlatformApiRouter`、认证后的 `/api/summary`
  route、真实 core runtime services 和 scheduler lifecycle，用 1000ms live timer 自动消费
  `project_resource_blob_cleanup` queued job；HTTP summary 先暴露 started/ticks=0，
  随后暴露 completed tick/job succeeded 和 empty tick；harness 在同一 server 生命周期内
  再次入队第二个 cleanup job，下一轮 live tick 再次 completed，最后一轮回到 empty，
  stop 后确认 scheduler 停止；本轮又补上 `liveWindow` 证据，从启动 runtime scheduler
  到最终 idle tick 的窗口为 4069ms，超过 3000ms 最小 live duration，且覆盖至少 4 个
  1000ms scheduler interval。随后把这条 gate 改成可配置入口：可通过
  `--min-live-duration-ms` 和 `--required-ticks` 拉长 live window；复跑
  `--min-live-duration-ms 4000 --required-ticks 5` 通过，输出 `durationMs: 5039`、
  `ticks: 5`、`completedTicks: 2`、`emptyTicks: 3`、`failedTicks: 0`；再复跑
  `--min-live-duration-ms 6000 --required-ticks 6 --runtime-requeue-count 3` 通过，输出
  `durationMs: 6121`、`ticks: 6`、`completedTicks: 4`、`emptyTicks: 2`、`failedTicks: 0`；
  随后补上 `--output-dir`，复跑 4000ms / 5 tick / 2 次运行中再入队时写出
  timestamped report、`server-latest.json` 和 `server-index.jsonl`；再补
  `storage:materialization-scheduler-server:status`，可对落盘 artifacts 做 strict 复验，
  覆盖 local Fastify `/api/summary` server 证据、artifact 自描述路径一致性（outputDir、latestPath/indexPath 精确匹配、reportPath 位于 outputDir 且符合 timestamped report 命名，timestamped report 与 latest report 的 artifacts 自描述一致，并在 status summary 回显 verified/path 摘要，其中 verified 表示 artifact 检查已通过）、materialization-only scheduler lifecycle、clean `summaryAfterStart`、live duration、startedAt/finishedAt 与 durationMs 一致性、completed/empty/runtime requeue/final idle 过程 snapshot、cleanup diagnostics（initial 与 runtime-requeued-N 顺序、jobId/projectId/resourceId 身份链与 scanned/active/orphan/deleted/remaining blobs）、ticks、runtime requeue、skippedTicks/failedTicks、artifact index 的 started/finished 时间窗口、最后一条 row 与 latest reportPath 绑定、skipped/failed/计数摘要、可选
  `--require-finished-within-ms` 新鲜度门槛，以及 completed/requeue/tick/empty tick exact 门槛；最后补
  `storage:materialization-scheduler-server-gate` 单命令入口，自动运行 server harness
  落盘并调用 status checker，默认会要求刚生成的报告在 5 分钟内完成，并要求
  runtime requeue count 与 completedTicks 精确匹配；3000ms / 4 tick / 1 次运行中再入队 gate 通过且
  `findings: []`；随后补 `--repeat-count`，同一 outputDir 连跑两轮 server harness，再由
  gate 要求 status summary 证明 `indexRows >= repeatCount` 且 latest index row 绑定最终
  reportPath，并要求多轮 harness 产生不同 timestamped report 且最后一轮 reportPath 与
  status reportPath 一致；2 轮 gate 通过，`indexRows: 2`、`distinctReportPaths: 2`、
  `latestHarnessReportMatched: true`、`findings: []`；并补坏 index 防回归，index 不引用
  latest reportPath 时也稳定返回 `verified: false`、`indexRows` 与 `latestIndexReportPath`；
  最后将 `--min-index-rows` 下沉到 status checker，repeat gate 会把 `repeatCount`
  作为最小 index row 门槛传入；随后再下沉 `--min-distinct-index-report-paths`，
  要求多轮追加不只是行数足够，还必须有足够多的不同 reportPath；并让这些 artifact
  门槛自动触发 artifact verification，调用者不必额外记住 `--require-artifact-index`；
  repeat gate 的 `repeatArtifacts` 也回显 status 侧 row/distinct/latest 摘要，并将
  ok 条件显式绑定这些 status 字段；最后把 repeat artifact 判定抽成可测函数，
  补 gate 单测覆盖成功、status distinct 不足、最终 status reportPath 不等于最后一轮
  harness reportPath 三条路径。继续补 `repeatRuntime` 摘要后，server gate 会对每一轮
  harness run 计算 liveWindow duration、timestamp delta、ticks、completed ticks、runtime
  requeue evidence、failed/skipped ticks 和聚合 total/min/max；弱证据会以
  `phase: "repeat-runtime"` 失败，而不是只依赖最后一轮 status latest。
  继续补 `repeatPerformance` 摘要后，real-bucket gate
  会对每一轮 series run 计算 duration、totalBytes、target min throughput 和聚合 total，
  并把 `--require-min-duration-ms` / 吞吐阈值 / payload+iterations exact contract
  应用到每一轮，而不是只依赖最后一轮 status latest。

这七条 harness 把“运行时证据”从测试文件推进到开发/运维可以重复执行的命令级别。
但它们仍使用临时进程、memory persistence 或 local-fs blob backend，不等价于真实
常驻 worker、真实 S3/OSS、真实外部 source system、cron/systemd 级定时编排或
长时间生产负载。

对象存储 backend seam 增补后，又补跑了一轮 focused gate：

```powershell
npx tsx --test apps/api/src/core/persistence/platform_blob_store.test.ts apps/api/src/presets/core/platform_core_runtime_services.test.ts apps/api/src/platform/projects/platform_projects_storage.test.ts apps/api/src/platform/projects/platform_project_resource_file_materialization.test.ts apps/api/src/platform/projects/platform_projects.test.ts
npm run storage:project-resource-file-harness
npm run storage:object-store-harness
npm run storage:project-resource-object-store-harness
npm --prefix apps/api run typecheck
npm run typecheck
git diff --check
```

结果是 55 个 focused tests 通过，project resource file harness 通过，API/root
typecheck 通过，`git diff --check` 通过。随后对象存储 backend 又从占位错误推进到
S3-compatible adapter contract，blob/core focused tests 更新为 62 pass，API typecheck
继续通过。这轮确认了 `local-fs` 仍是当前已验证 backend，`PLATFORM_BLOB_BACKEND`
已能传播 `local-fs`/`s3`/`oss` 选择；其中 `s3`/`oss` 缺 bucket 时明确报
`platform blob backend <backend> requires a configured bucket`。在配置 bucket 后，
S3-compatible adapter 已通过 fake S3 client 覆盖 content-addressed write、digest ref、
read、stream、list 和 delete；并补上了 OSS `oss://` ref scheme、错用 `s3://` ref
拒绝、paginated list、malformed key / other-tenant key filtering，以及 local-fs 和
S3-compatible backend read/stream 的 sha256 digest mismatch 检测；local-fs 同长度腐化
blob 也能在重写相同 digest 时自愈。同时，tenant/project/resource scoped blob collection
继续证明 cleanup tenant A 不会误删 tenant B/project B 的 active blob。S3/OSS 写入时
`PutObject.Metadata` 现在也带平台计算出的 `sha256` 和 `sizeBytes`，并保留
`collection`、`digestAlgorithm`、`storageArea`、`fileName`、`mediaType`、`sha256`、
`sizeBytes` 等系统键，避免业务 metadata 覆盖对象自身的审计字段。新增
`storage:object-store-harness` 在本地未配置真实 bucket 时返回 skipped；它已经成为真实
S3/OSS endpoint 接入后的 blob-level smoke gate。新增
`storage:project-resource-object-store-harness` 也在本地未配置真实 bucket 时返回 skipped；
配置真实 bucket 后，它会验证 Project Resource 上传、读回、流式读、归档和 cleanup worker
删除对象的完整产品路径。两个真实 endpoint harness 的 payload 默认都是 1 MiB，可通过
`PLATFORM_STORAGE_OBJECT_STORE_HARNESS_BYTES` 拉大，用于补充更接近大文件的 smoke。
真实执行路径会输出 timings 和 bytesPerSecond 字段：blob-level harness 记录
write/headObject/read/stream/list/delete，Project Resource harness 记录 createResource/
headObject/readResourceFile/streamResourceFile/archiveResource/cleanupWorker。两个 harness
都会在真实对象写入后执行 `HeadObject`，校验对象 metadata 中的 `sha256`、`sizeBytes`、
`storageArea`；Project Resource 路径还校验 `projectId`、`resourceId`、`fileId`。
`storage:object-store-harness:test` 现在把 skipped 输出、`--require-config` 失败语义和
payload 上限 JSON error 固化成 13 个 node:test 测试，blob-level harness、Project
Resource 产品路径 harness、series harness 和 series status gate 都覆盖。

新增 `storage:object-store-series-harness` 作为多轮对象存储 evidence 入口：默认 3 轮，
可通过 `--iterations` / `PLATFORM_STORAGE_OBJECT_STORE_SERIES_ITERATIONS` 调整，可通过
`--target blob|project-resource|both` 选择 blob-level、Project Resource 产品路径或两者
一起跑。series harness 复用单轮 harness，因此每轮都继承 write/read/stream/list/delete、
HeadObject metadata 校验和 cleanup 断言；最终输出 completedIterations、totalBytes 以及平均
write/read/stream bytesPerSecond。它默认把 timestamped report、`series-latest.json` 和
`series-index.jsonl` 写到 `artifacts/storage-object-store-series`；现在还会在运行开始时写出
`series-start.json`，并在 `series-progress.jsonl` 中逐行记录 `series_started`、
`target_started`、`iteration_started`、`iteration_completed`、`iteration_skipped`、
`iteration_failed` 和 `target_finished`。这让真实 bucket 长跑即使中断或失败，也能从
output dir 中看到已开始的 target、已完成/跳过/失败的 iteration 和失败输出，而不是只依赖最终
latest artifact。现在可控失败路径也会写 `ok:false` 的 timestamped report、`series-latest.json`
和 `series-index.jsonl`，其中 report/index 会保留 startedAt、finishedAt、requestedIterations、
completedIterations、requestedTargets、error 和 artifact paths；因此 `--require-config` 或真实 endpoint
失败不会只留下 stderr。start/progress artifact 还会携带非敏感 `runPlan`：backend、
bucketConfigured、endpointConfigured、outputDir、payloadBytes 和 requireConfig，不包含 access key
或 secret，方便后续审计这次 evidence 按什么配置启动。输出目录也可通过 `--output-dir` /
`PLATFORM_STORAGE_OBJECT_STORE_SERIES_OUTPUT_DIR` 指到 CI 或临时目录。当前本机 local-fs 下它会
clean skipped，不会把未配置真实 bucket 写成已通过。
新增 `storage:object-store-series:status` 读取 `series-latest.json`，可用 `--profile real-bucket`
作为真实 bucket gate 的推荐入口；它会默认要求 both target、至少 1 个 completed iteration、
totalBytes > 0、S3/OSS backend evidence、cleanup、iteration integrity、HeadObject metadata
和 unique object evidence，并且现在会要求 `series-start.json` 与 `series-progress.jsonl`
存在且与 latest report 对齐：start artifact 的 startedAt/requestedIterations/targets 必须匹配，
progress artifact 必须包含 series/target/iteration 的开始、完成/跳过和 target finished 事件，且不能包含
`iteration_failed`；start/progress 中的非敏感 runPlan 必须一致，并且 runPlan.outputDir
必须等于本次 status 检查的 outputDir。real-bucket profile 还会要求 runPlan.backend 属于
`s3|oss`、bucketConfigured 为 true、requireConfig 为 true，避免把 local-fs 或未强制配置的 series
误收成真实对象存储 evidence。对于已完成的非 skipped target，progress 中的
`iteration_completed` 行数必须等于 latest 的 completedIterations，且每个 completed iteration 的
iteration/blobRef/sha256/payloadBytes 必须与 latest report 中对应 iteration 对齐，避免 progress
和最终 report 各自讲一套。target_finished 事件也必须与 latest target summary 对齐：
completedIterations、skipped 状态、skipped reason 或 totalBytes 不能漂移。同时它会要求 latest 中的 timestamped report artifact 可读，且
`series-index.jsonl` 中存在指向该 report 的索引行，并校验 startedAt、completedIterations 和
totalBytes 与 latest 对齐。也可手工用 `--strict`、
`--require-target blob|project-resource|both`、`--min-completed-iterations`、
`--min-completed-iterations-per-target`、`--min-total-bytes`、`--require-finished-within-ms`、
`--min-write-bytes-per-second`、`--min-read-bytes-per-second`、`--min-stream-bytes-per-second`、
`--require-backend s3|oss|s3,oss`、`--require-cleanup`、`--require-iteration-integrity`、
`--require-object-metadata`、`--require-unique-objects`、`--require-progress-artifacts`、
`--require-object-store-run-plan`、
`--require-artifact-index` 做 artifact 验收；本地 skipped
证据可显式加 `--allow-skipped`，真实 bucket gate 则不应加这个开关，并应开启
`--require-backend` 验证每轮确实来自 S3/OSS backend 且 blobRef scheme、bucket evidence 对齐，开启
`--require-cleanup` 验证 blob delete/second-delete/list cleanup 与 Project Resource cleanup worker
成功收敛，同时开启 `--require-iteration-integrity` 验证每轮 payloadBytes、blobRef、sha256 和
HeadObject evidence 没有从 artifact 中丢失，并开启 `--require-object-metadata` 验证 HeadObject
metadata 中的 sha256/sizeBytes/storageArea 与 payload 对齐；Project Resource target 还会验证
projectId/resourceId/fileId 与资源证据一致。多轮真实 bucket gate 还应开启
`--require-unique-objects`，要求同一 target 的每轮 blobRef 和 sha256 都不重复，避免把复用对象
误写成多轮写入证据。
新增 `storage:object-store-real-bucket-gate` 作为单命令真实 bucket gate：它先做
preflight 校验 `PLATFORM_BLOB_BACKEND=s3|oss` 和对应 bucket，再以
`--target both --require-config` 运行 series harness，随后用 `--profile real-bucket --strict`
验收 latest artifact。本机没有真实 bucket 时它会在 preflight 阶段结构化失败并输出
backend/bucket/endpoint/prefix/region/forcePathStyle/credentialsMode 的非敏感摘要，以及
access key 和 secret 是否已配置的布尔值，不会输出密钥值，也不会把 local-fs skipped
误收为真实 endpoint evidence。真正执行写/读/流式读/删除对象的 gate 还必须显式传
`--yes`；未传时会停在 confirmation 阶段，避免误触发真实 bucket 写删。
也可加 `--preflight-only` 只做配置预检，不启动 series harness 或写删对象，适合部署前先确认
backend/bucket/endpoint/prefix 解析是否符合真实 bucket gate 入口要求。
新增 `storage:object-store-real-bucket-preflight` 作为只预检 npm 入口，等价于
`node tools/storage/run_storage_object_store_real_bucket_gate.mjs --preflight-only --fail-on-warnings`；
它不会触发真实对象写删，并且会把 `endpoint_without_path_style` 这类 warning 当作失败，适合 CI 或部署前
先把 S3-compatible endpoint 配置坑拦下来。

对象 metadata 审计字段补齐后又补跑了一轮本地 gate：

```powershell
npx tsx --test apps/api/src/core/persistence/platform_blob_store.test.ts
npx tsx --test apps/api/src/core/persistence/platform_blob_store.test.ts apps/api/src/presets/core/platform_core_runtime_services.test.ts apps/api/src/platform/projects/platform_projects_storage.test.ts apps/api/src/platform/projects/platform_project_resource_file_materialization.test.ts apps/api/src/platform/projects/platform_projects.test.ts
npm run storage:object-store-harness:test
npm --prefix apps/api run typecheck
npm run typecheck
git diff --check
```

结果：blob store tests 9 pass，focused storage/backend tests 62 pass，
object-store harness/status tests 26 pass，API/root typecheck 通过，`git diff --check` 通过
（仅有两个既有 foundry-web locale 文件 CRLF 提醒）。

随后把真实 endpoint harness 又推进了一格：blob-level 和 Project Resource 产品路径 harness
在真实 S3/OSS 配置路径都会执行 `HeadObject` 并校验对象 metadata 审计字段。本机当前仍未配置
真实 bucket，所以本轮运行结果仍是 skipped：

```powershell
npm run storage:object-store-harness
npm run storage:project-resource-object-store-harness
npm run storage:object-store-series-harness -- --iterations 2 --target both
npm run storage:object-store-series:status -- --output-dir <tmp> --allow-skipped --require-target both --require-progress-artifacts --require-artifact-index --strict
npm run storage:object-store-harness:test
npx tsx --test apps/api/src/core/persistence/platform_blob_store.test.ts apps/api/src/presets/core/platform_core_runtime_services.test.ts apps/api/src/platform/projects/platform_projects_storage.test.ts apps/api/src/platform/projects/platform_project_resource_file_materialization.test.ts apps/api/src/platform/projects/platform_projects.test.ts
npm --prefix apps/api run typecheck
```

结果：两个单轮 harness 都 clean skipped（`PLATFORM_BLOB_BACKEND is local-fs`），
series harness 以 `--iterations 2 --target both` 报告两个 target 都 clean skipped 且
completedIterations 为 0；测试里使用临时 `--output-dir` 验证 report/latest/index artifacts
均会写出；随后又补上 start/progress artifacts，`series-start.json` 会记录 startedAt、requestedIterations、
intervalMs 和 targets，`series-progress.jsonl` 会记录每个 target/iteration 的开始、跳过、完成或失败；
require-config 失败场景也会留下 `iteration_failed` 进度行和 child harness JSON 输出。status gate 仍能在
`--allow-skipped --strict` 下验收本地 skipped artifact，并在
缺 target / iteration 阈值不足、latest 过旧、write/read/stream 吞吐低于门槛、真实 target
backend 证据不匹配、cleanup 未证明、每轮对象完整性字段缺失、HeadObject metadata
未与 payload/resource evidence 对齐、多轮复用同一对象证据、缺失 start/progress artifacts、
progress 中出现 `iteration_failed`、progress 与 latest 不一致、缺失 timestamped report/index，
progress completed iteration 与 latest iteration 证据不一致、target_finished 与 latest target summary
不一致，或 index 未引用 latest report 时严格失败。新增
`--profile real-bucket` 后，真实 bucket gate 的默认阈值和 required flags 可一键展开，并修正了
status checker 中未显式传阈值时 fallback 被当成 0 的解析问题。新增
`storage:object-store-real-bucket-gate` 后，真实 bucket 接入可用单命令串起
preflight、series harness 和 profile status；本机 local-fs 和缺 bucket 场景验证其会在
preflight 阶段失败并输出结构化 finding；`--preflight-only` 可在配置完整时只返回 preflight
success，不触发真实对象写删；preflight 摘要已扩展到 region、forcePathStyle 和 explicit/incomplete/ambient
credentials mode，但不泄漏密钥；显式凭据必须同时配置 access key 和 secret，只配其中一个会以
`credentials_incomplete` 在 preflight 阶段失败；配置自定义 endpoint 但未开启
force path-style 时会输出 `endpoint_without_path_style` warning，提醒 S3-compatible endpoint
常见配置坑，但不阻断 preflight；如果 CI 希望 warning 也阻断，可以加 `--fail-on-warnings`。
现在也提供 `storage:object-store-real-bucket-preflight` 作为固定的 CI/部署前入口：它默认使用
`--preflight-only --fail-on-warnings`，因此只检查配置，不写删真实对象，同时把 endpoint/path-style
风险提升为失败。
真实对象写删 gate 需要 `--yes` 明确确认，preflight-only 不需要。object-store harness/status tests 30 pass，focused storage/backend tests
62 pass。随后按当前工作树
复跑 API/root typecheck 均通过；identity 密码策略单测 5 pass，确认前一轮看到的 identity
导出 mismatch 不再存在于当前工作树。
随后 series harness 失败路径也被补成可审计 artifact：`--require-config` 在 local-fs 下仍会 code 1，
但会写出 `ok:false` 的 `series-latest.json`、timestamped report 和 `series-index.jsonl`，
同时保留 `series-start.json` 与 `series-progress.jsonl` 中的 `iteration_failed` 行。
object-store harness/status tests 更新为 32 pass；本地 skipped series 加
`--require-progress-artifacts --require-artifact-index --strict` 也能验收 start/progress/report/index
互相对齐。

随后本机用临时 MinIO 跑通了一次真实 S3-compatible protocol endpoint gate。这里的“真实”
指的是通过 AWS S3 SDK 访问一个真实 HTTP object-store endpoint，并完成对象写入、HeadObject、
读回、流式读、list、delete 和 cleanup 验收；它不是云上 S3/OSS，也不是生产长跑。

本次临时 endpoint 为 `http://127.0.0.1:19000`，bucket 为 `foundry-storage-harness`，
backend 配置为 `PLATFORM_BLOB_BACKEND=s3`，force path-style 为 true，region 为
`us-east-1`。先运行 `storage:object-store-real-bucket-preflight`，结果为 preflight
通过：backend 为 `s3`，bucketConfigured 为 true，endpointConfigured 为 true，
credentialsMode 为 `explicit`，findings 和 warnings 均为空，且输出不包含密钥值。

随后运行：

```powershell
npm run storage:object-store-real-bucket-gate -- --yes --iterations 2 --output-dir C:\WINDOWS\TEMP\foundry-real-bucket-gate-ebd4893bc48946d6bb94434719dccbde --require-finished-within-ms 60000
```

结果为 `ok: true`。series harness 产出 4 个 completed iterations、总计 4 MiB：
blob target 完成 2 轮，Project Resource target 完成 2 轮；两条路径都记录了 backend
`s3`、bucket `foundry-storage-harness`、HeadObject metadata、sha256、payloadBytes
和 cleanup 证据。status gate 以 `--profile real-bucket --strict` 验收通过，findings
为空，progressArtifacts verified 为 true，artifactIndex verified 为 true，runPlan
显示 backend 为 `s3`、bucketConfigured 为 true、requireConfig 为 true。gate 完成后又用
`ListObjectsV2` 直接检查 bucket，返回 `keyCount: 0`、`contents: []`，说明对象清理没有残留。

这一步把“真实 S3-compatible endpoint 是否能通过”从待验证推进成了本机 MinIO 已通过；
但它仍然不等同于云上 S3/OSS、cron/systemd 常驻 scheduler、超大文件、长时间吞吐或生产
外部系统证据。

最后又把上述手动 MinIO 验证固化成了可重复脚本入口：

```powershell
npm run storage:object-store-minio-gate -- --yes --iterations 2
```

这个脚本会自动启动临时 Docker MinIO、创建/验证 bucket、注入非生产 S3-compatible runtime
配置、调用 `storage:object-store-real-bucket-gate`、用 `ListObjectsV2` 验证 bucket 清空，
并在默认情况下停止容器。最新运行输出为 `ok: true`，outputDir 为
`C:\WINDOWS\TEMP\foundry-minio-object-store-gate-c16JDm`，Docker version 为
`29.4.0`，series completedIterations 仍为 4、totalBytes 仍为 4194304，
status findings 为空，bucketCleanup 为 `keyCount: 0`、`contents: []`。新增的
confirmation 测试确保不带 `--yes` 时不会启动 Docker；object-store harness/status tests
更新为 36 pass。

随后又把 payload 调节从环境变量提升到 gate 参数：`storage:object-store-real-bucket-gate`
和 `storage:object-store-minio-gate` 都支持 `--payload-bytes`，由上层脚本注入
`PLATFORM_STORAGE_OBJECT_STORE_HARNESS_BYTES`，series artifact 的 runPlan 会记录该值；
real-bucket gate 还会把同一个值转成 status 层的 `--require-payload-bytes`，强制验证
target summary、每轮 iteration 和 runPlan.payloadBytes 都与命令要求一致。随后又补了
`--require-total-bytes-exact`，当 real-bucket gate 同时收到 `--payload-bytes` 和
`--iterations` 时，会按 both target 自动计算 expected total bytes，避免漏跑 target、
少跑 iteration 或总量回退时仍被宽松通过。再往下一层，status 也新增了
`--require-target-total-bytes-exact`，real-bucket gate 会按每个 target 的
`payloadBytes * iterations` 自动转发，要求 blob target 和 Project Resource target 各自
总量都正确。最后又补上 exact iteration gate：当 `--iterations` 显式传入时，
real-bucket gate 会自动转发 `--require-completed-iterations-exact` 和
`--require-target-completed-iterations-exact`，要求全局 completedIterations 等于
`iterations * 2`，每个 target 的 completedIterations 等于 `iterations`。

随后又把“长跑证据”从人工描述推进成可校验字段：series harness 现在在 latest report、
timestamped report 和 series-index 中写入 `durationMs`，status checker 新增
`--require-min-duration-ms`，real-bucket gate 和 MinIO gate 都会把这个阈值转发到 strict
status。这样后续真实 S3/OSS 或本机 MinIO 长跑不只看 completedIterations / totalBytes，
还能强制证明本轮运行至少持续了配置的毫秒数。紧接着又补上 progress 收尾证据：
成功路径会追加 `series_finished`，失败路径会追加 `series_failed`；status gate 要求成功
报告中的 `series_finished` 存在并与 latest report 的 finishedAt、durationMs、completedIterations
和 totalBytes 对齐，且 progress 中不能混入 failed rows。进一步收紧后，`series_finished`
还必须只出现一次，并且必须是 progress 文件最后一行，避免成功收尾后又追加事件仍被误判为
干净完成。最后又给每条 progress row 写入连续 `sequence`，status gate 会验证 sequence 必须
从 1 开始逐行递增到最终 `series_finished`，避免靠 JSONL 行顺序隐含事件顺序。本轮进一步
要求 progress lifecycle 首尾顺序：第一行必须是 `series_started`，每个 required target 的
第一条 target row 必须是 `target_started`，最后一条 target row 必须是 `target_finished`。
本轮还要求每条 progress row 的 `recordedAt` 可解析，并且按 progress 行顺序不能倒退。
最后又收紧 progress event vocabulary：只接受 series/target/iteration 生命周期里的已知事件，
并要求 `series_started` 只出现一次。
本轮继续补 iteration lifecycle：每个 `iteration_completed` 或 `iteration_skipped` 都必须有同编号
`iteration_started`，且 started 的 sequence 必须早于完成/跳过事件。
本轮又补 target 启动顺序校验：`target_started` 的顺序必须与 required target 顺序一致，
且每条 `target_started.requestedIterations` 必须与 latest report 对齐。
本轮继续把 start artifact 纳入同一条证明链：`series-start.json` 的 targets 必须与 latest
report targets 完全同序一致，status summary 也会暴露 `startTargets` 和 `targetStartOrder`，
避免 start、progress、latest 三方各讲一套 target 顺序。
本轮又把 real-bucket target set 收紧为 exact contract：latest report targets 必须完全等于
required targets，progress 中的 `target_started` 顺序也必须完全等于 start targets；因此 report
或 progress 混入额外 target 也会严格失败。
本轮继续把这条 target contract 推到所有 progress target-bearing rows：只要 progress JSONL
任意一行携带的 `target` 不在 `series-start.json` targets 中，即使它不是 `target_started`，
status 也会以 `progress_target_set_not_verified` 严格失败。
本轮还补上 progress row 格式与开场计划校验：每条 progress row 的 `kind` 必须是
`storage_object_store_series_progress`，且 `series_started.targets` 必须与 `series-start.json`
targets 完全一致。
本轮又把 artifact index 纳入 target summary 校验：timestamped report 的 targets 和
`series-index.jsonl` 中指向该 report 的 index row targets 都必须与 latest report 的 target
摘要一致，避免 index 摘要漂移后仍被当成可审计证据。
用显式 128 KiB 负载补跑：

```powershell
npm run storage:object-store-minio-gate -- --yes --iterations 2 --payload-bytes 131072
```

结果为 `ok: true`，outputDir 为
`C:\WINDOWS\TEMP\foundry-minio-object-store-gate-hdCQR8`，completedIterations 为 4，
totalBytes 为 524288；blob target 和 Project Resource target 都是 2 轮、每轮
payloadBytes 131072，且各自 totalBytes 都是 262144；HeadObject metadata 中的 sizeBytes 也为 `131072`。status findings
为空，progressArtifacts verified 为 true，runPlan.payloadBytes 为 `"131072"`，
bucketCleanup 仍为 `keyCount: 0`、`contents: []`。这说明后续可以直接用同一个 gate
拉大 payload 或增加 iterations/interval，而不是手工改环境变量。
对象存储 harness/status tests 也随之更新为 85 pass，新增覆盖正确 payload/轮次/总量通过、
global completedIterations mismatch 严格失败、per-target completedIterations mismatch 严格失败、
payload mismatch 严格失败、per-target totalBytes mismatch 严格失败和 exact totalBytes mismatch
严格失败，并覆盖 `--require-min-duration-ms` 的通过、运行时长不足严格失败、缺失
`series_finished` 严格失败、progress 中出现 `series_failed` 严格失败、重复 `series_finished`
严格失败、`series_finished` 不是最终行严格失败、progress sequence 断裂严格失败、
`series_started` 不是首行严格失败、target progress 不以 `target_finished` 收尾严格失败、
无效 `recordedAt` 严格失败、`recordedAt` 倒退严格失败、重复 `series_started` 严格失败和
未知 progress event 严格失败、progress kind 不匹配严格失败、缺失 `iteration_started` 严格失败和 `iteration_started` 出现在
`iteration_completed` 之后严格失败、target_started 顺序不匹配严格失败和
report 混入额外 target 严格失败、progress 混入额外 target 严格失败、只在 progress
非 target_started 行混入额外 target 严格失败、series-start targets 顺序不匹配严格失败、
series_started targets 不匹配严格失败、target_started requestedIterations 不匹配严格失败，
timestamped report target summary 不匹配严格失败和 artifact index target summary
不匹配严格失败。本轮又补上 progress summary mismatch 的 verified 语义：当
`series_finished` 与 latest report 的 summary 漂移、`target_finished` 与 latest target
summary 漂移，或 `iteration_completed` 与 latest iteration evidence 漂移时，status 不只
严格失败，也会把 `summary.progressArtifacts.verified` 置为 false，避免 findings 与 summary
语义互相矛盾。
本轮还继续收紧 artifact 自描述路径：real-bucket status 现在会校验 latest report 的
`artifacts.outputDir`、`artifacts.reportPath`、`artifacts.latestPath` 和 `artifacts.indexPath`
分别等于本次 status 检查的 outputDir、latestPath/indexPath 以及 latest 声明的 reportPath；
timestamped report 内嵌的同一组 artifact paths 也必须与 latest/report/index 三方一致。
因此 latest artifact 或 timestamped report 把路径漂到其他目录/文件时，status 会以
`artifact_index_not_verified` 严格失败，并把 `summary.artifactIndex.verified` 置为 false。
本轮又把 `series-index.jsonl` 的 append-log 语义收紧：status 不再只要求某一行引用
latest reportPath，还要求 index 的最后一行也必须引用 latest reportPath，并在 summary 中暴露
`artifactIndex.latestIndexReportPath`。这避免旧行匹配 latest report、但 index 最新 tail
已经漂到 stale report 的情况被误收为可审计证据。
本轮继续补上 latest row 摘要一致性：即使 index 最后一行仍指向 latest reportPath，它的
startedAt、completedIterations、totalBytes、durationMs 和 targets 摘要也必须与 latest report
一致；否则 status 会以 `artifact_index_not_verified` 严格失败。这样可以防止“路径正确但 tail
摘要污染”的 index 被误判为真实对象存储 evidence。
本轮又给对象存储 status 增加 `--min-index-rows` 和
`--min-distinct-index-report-paths`，用于把“同一 outputDir 至少追加过 N 条 report / N 个不同
reportPath”变成机器门槛；这两个参数即使没有显式传 `--require-artifact-index`，也会自动触发
artifact index verification。status summary 会返回 `artifactIndex.indexRows`、
`artifactIndex.distinctIndexReportPaths` 和 `artifactIndex.latestIndexReportPath`，便于后续 repeat
gate 或长跑脚本证明多次运行确实追加了新的 timestamped report，而不是反复覆盖同一条证据。
本轮把这个 repeat evidence 门槛接入 `storage:object-store-real-bucket-gate`：新增
`--repeat-count`，默认 1；当传入大于 1 时，gate 会在同一个 outputDir 中连续运行多次
`storage:object-store-series-harness`，最后一次 report 仍按 payload/iteration/bytes exact 阈值验收，
同时 status 自动带上 `--min-index-rows <repeatCount>` 和
`--min-distinct-index-report-paths <repeatCount>`。因此真实 bucket 或 MinIO gate 可以证明多次运行
确实写出了多个 timestamped report，而不是只覆盖 latest artifact；这仍然是受控 repeat gate，
不是云上 S3/OSS 长跑或生产常驻进程证据。
本轮继续把同一个 `--repeat-count` 透传到 `storage:object-store-minio-gate`：MinIO gate 会在启动
临时 S3-compatible endpoint 后把 repeatCount 传给 real-bucket gate，因此本机临时 MinIO 也能用
一条命令验证多次 series report append / distinct reportPath，而不用手工多次运行 gate。随后
MinIO gate 又补上顶层 `gateEvidence` 摘要，将 nested real-bucket `repeatArtifacts`、
`repeatPerformance`、status progress/artifact-index 摘要和成功路径的 bucket cleanup 摘要
直接提升到 MinIO 输出，便于 CI 或人工审计本机 S3-compatible gate 时不必钻入完整 child JSON。

第一次真实本机 MinIO repeat run 暴露了一个有价值的 artifact 问题：同一 outputDir 连续跑多次
series harness 时，`series-index.jsonl` 已经正确追加了 2 行和 2 个 distinct reportPath，但
`series-progress.jsonl` 也把旧 run 的 progress 追加进来，导致 sequence 从 1 重来、`series_started`
和 `series_finished` 重复，status 正确以 progress lifecycle finding 拒绝。修复后，series harness
在每次新 run 开始时重置 `series-progress.jsonl`，让 progress artifact 表示 latest run，而 index
继续承担跨 run append log。回归测试覆盖了同一 outputDir 连跑两次时 progress 仍为 `1..6`、
index rows 为 2、latest index row 指向 latest report。

随后真实重跑：
```powershell
node tools/storage/run_storage_object_store_minio_gate.mjs --yes --repeat-count 2 --iterations 1 --payload-bytes 65536 --require-finished-within-ms 120000
```

结果为 `ok: true`，outputDir 为
`C:\WINDOWS\TEMP\foundry-minio-object-store-gate-WEAItI`，repeatCount 为 2；最后一次 series
completedIterations 为 2，totalBytes 为 131072，blob target 和 Project Resource target 各 1 轮，
每轮 payloadBytes 65536。status findings 为空，progressArtifacts verified 为 true，progressEvents
为 10，progressSequences 为 `1..10`；artifactIndex verified 为 true，indexRows 为 2，
distinctIndexReportPaths 为 2，latestIndexReportPath 指向最新 timestamped report；bucketCleanup
仍为 `keyCount: 0`、`contents: []`。这条证据证明本机 MinIO repeat-count gate 已经能同时验证
latest-run progress 和跨 run index append，但仍不是云上 S3/OSS 或生产长跑证据。

继续把 payload 拉到 8 MiB 时，gate 先暴露了一个真实产品边界：blob-level target 已经能完成
2 轮 8 MiB 对象写读删，但 Project Resource 产品路径在第 1 轮被固定 5 MiB 上传限制挡住，
错误为 `uploaded file is too large`。这说明对象存储 backend 能承载更大对象，但产品路径的
上传模型仍有独立限制。随后将 Project Resource 上传 byte limit 改为受控运行时配置：
默认仍是 5 MiB，新增 `PLATFORM_PROJECT_RESOURCE_MAX_UPLOADED_FILE_BYTES` 可显式提高；
real-bucket gate 在收到 `--payload-bytes` 时会把该配置提高到 payload 大小，用于证明
产品路径大 payload 是在显式配置下通过，而不是绕过产品路径。

补跑：

```powershell
npm run storage:object-store-minio-gate -- --yes --iterations 2 --payload-bytes 8388608 --require-finished-within-ms 120000
```

结果为 `ok: true`，outputDir 为
`C:\WINDOWS\TEMP\foundry-minio-object-store-gate-uV6vXK`，completedIterations 为 4，
totalBytes 为 33554432；blob target 和 Project Resource target 各完成 2 轮，每轮
payloadBytes 8388608、每个 target totalBytes 16777216。两个 target 的 HeadObject
metadata sizeBytes 均为 `8388608`，status findings 为空，bucketCleanup 仍为
`keyCount: 0`、`contents: []`。这一步把对象存储产品路径证据从 1 MiB/128 KiB smoke
推进到本机 MinIO 8 MiB 中等大 payload；但它仍不是云上 S3/OSS、超大文件或长时间长跑证据。

继续把 payload 拉到 16 MiB：

```powershell
npm run storage:object-store-minio-gate -- --yes --iterations 2 --payload-bytes 16777216 --require-finished-within-ms 120000
```

结果同样为 `ok: true`，outputDir 为
`C:\WINDOWS\TEMP\foundry-minio-object-store-gate-DeMWhF`，completedIterations 为 4，
report totalBytes 为 67108864；blob target 和 Project Resource target 各完成 2 轮，每轮
payloadBytes 16777216、每个 target totalBytes 33554432。两个 target 的 HeadObject
metadata sizeBytes 均为 `16777216`，status findings 为空，progressArtifacts 和
artifactIndex 都被 strict status checker 验证为 true，bucketCleanup 仍为
`keyCount: 0`、`contents: []`。因此当前最大的本机 MinIO both-target 产品路径证据是
16 MiB payload / 64 MiB total；它仍然不是云上 S3/OSS、超大文件、长时间长跑或生产常驻
worker 证据。

最后补了一条带最小时长阈值的本机 MinIO evidence：

```powershell
npm run storage:object-store-minio-gate -- --yes --iterations 2 --interval-ms 500 --payload-bytes 131072 --require-min-duration-ms 1000 --require-finished-within-ms 60000
```

结果为 `ok: true`，outputDir 为
`C:\WINDOWS\TEMP\foundry-minio-object-store-gate-YzdRTx`。series report 写入
`durationMs: 4491`，status summary 也读回 `durationMs: 4491` 并在
`--require-min-duration-ms 1000` 下 strict 通过；completedIterations 为 4，totalBytes 为
524288，blob target 和 Project Resource target 各 2 轮，status findings 为空，progressArtifacts
和 artifactIndex verified 均为 true，progressEvents 为 14，progressSequences 为 `1..14`，
progress 第一行为 `sequence: 1 / series_started`，最后一行为 `sequence: 14 / series_finished`，
progressRecordedAt 为 `2026-06-27T06:05:22.497Z` 到 `2026-06-27T06:05:26.998Z`，
bucketCleanup 仍为 `keyCount: 0`、`contents: []`。这条证据不是生产长跑，
但它把“至少跑够一段时间”和“series 成功收尾”的门槛变成了机器可校验的 gate 条件。
随后用更严格的 status checker 复验同一 outputDir，要求 exact payload、exact iterations、
exact bytes、minimum duration、fresh evidence、连续 progress sequence、lifecycle 首尾顺序和
recordedAt 单调递增，并验证 event vocabulary 与 `series_started` 唯一性，
同时验证每个 iteration outcome 都有更早的 `iteration_started`，并验证 target_started 顺序和
requestedIterations，
仍然 `ok: true`、findings 为空。

## 工作树边界

6 月 27 日收口的一个重要成果，是把存储变更从混合工作树中拆出来。当前存储
相关提交已经干净落地，但整个工作树仍然有非存储脏改，包括：

- Simulation runtime、routes、shared simulation types；
- 大量 Simulation Resource Network frontend files；
- `apps/sim-sandbox-web/`；
- plugin tooling；
- Windchill 临时探针文件；
- `DEV-SPEC-V2.md`；
- PowerPoint 临时 lock file。

这些不应该被解释为 6 月 27 日存储优化的一部分。后续如果要提交，应该按
Simulation/Sandbox 或 plugin tooling 单独拆分。

## 仍未完成的部分

本日完成的是“局部存储闭合”，不是“整个平台存储优化完成”。

仍然缺少的关键证据：

- 真实 materialization workers 的长期运行证据；当前已有 materialization worker
  scheduler/lifecycle module、shared worker factory、core runtime services 接入、
  system summary 可观测状态、脚本化 lifecycle harness 和真实 HTTP app/server-style
  `/api/summary` 多周期 live timer harness，并补上 4069ms / 4 tick 的短 live window
  证据；server harness 的 live window gate 也已支持 `--min-live-duration-ms` 与
  `--required-ticks`，并通过 5039ms / 5 tick 复跑；随后又支持
  `--runtime-requeue-count` 和 `--output-dir`，并通过 6121ms / 6 tick / 3 次运行中再入队
  与 artifact 落盘复跑；`storage:materialization-scheduler-server:status` 也能对落盘证据
  做 strict 复验并可要求 materialization-only lifecycle、clean `summaryAfterStart`、`finishedAt` 新鲜度、timestamp/duration 一致性、过程 snapshot、cleanup diagnostics 身份链与 completed/requeue exact 摘要，`storage:materialization-scheduler-server-gate` 也已提供 run+status
  单命令入口，但还没有真实 server process 长跑；
- 真实 source sync 的长跑和失败恢复证据；当前已有不泄密的
  `storage:source-mirror-external-preflight` 配置 readiness gate，但本机未配置显式
  Windchill base URL/credentials/project scope，尚未跑真实外部 source sync；
- replay 机制已经有 test-level、scheduler route、脚本化 harness 和真实 HTTP app/server-style
  live timer 多周期 idle 防重复证据，但还缺真实外部系统长跑；
- repair dispatch 已经有 runtime route、脚本化 dispatch -> worker -> ledger/readback
  证据，以及 Control Panel model/UI smoke gate；但还缺真实浏览器、真实后端常驻
  worker 与真实数据的端到端长链路；
- 大文件和对象存储边界已经有 local blob-ref、1 MiB 多 chunk streaming read、
  project resource file compaction、archive/delete active-view 收敛与 scoped local
  orphan cleanup materialization job 证据，并补上了 maintenance CLI 排队入口；scoped
  blob collection 和 focused isolation test 已覆盖跨租户/跨项目 active blob 不被目标
  resource cleanup 误删；blob store 访问也从 project helper 中抽到统一
  `createPlatformBlobStore(...)` backend 工厂，当前默认 backend 仍是 `local-fs`，
  runtime 可通过 `PLATFORM_BLOB_BACKEND` 传播 `local-fs`/`s3`/`oss` 选择；S3-compatible
  adapter contract 已覆盖 write/read/stream/list/delete，并新增带 timings/bytesPerSecond
  输出的真实 endpoint smoke harness，以及真实 bucket 上的 Project Resource 产品路径
  harness；series harness 也能多轮聚合 blob-level / Project Resource target 的吞吐与
  cleanup 结果；本机临时 MinIO S3-compatible endpoint 已通过 2 轮 both-target gate，
  并在显式提高 Project Resource 上传 byte limit 后通过 16 MiB payload gate；series/status
  gate 也已新增 `durationMs`、`--require-min-duration-ms`、`series_finished` progress
  收尾校验、连续 progress sequence 校验、progress lifecycle 首尾顺序校验和 recordedAt
  单调校验，并补上 event vocabulary、`series_started` 唯一性、iteration lifecycle 和
  target_started 顺序/字段校验；这些都已用本机
  MinIO 验证了最小时长 strict gate；但还缺云上 S3/OSS、
  cron/systemd/常驻进程级 scheduler、超大文件和生产级长跑吞吐；
- CDC/增量同步；
- 更接近生产负载的长时间、多 provider 一致性检查；
- operator workflow 在真实数据上的人工审阅、外部 owner handoff、关闭和重开证据。

因此，6 月 27 日的正确状态应该描述为：

```text
存储核心的一组关键 provider 和控制面切片已经完成本地闭合；
并且补上了七条脚本化 runtime harness；
但 broader storage optimization 还需要真实 worker、真实外部 source sync、长跑、
CDC、云上对象存储/生产对象存储长跑和真实定时编排证据。
```

## 下一步建议

下一步最值得做的是把当前脚本化 runtime evidence 继续推进到“更像生产运行”的
证据，而不是继续扩大架构描述。

建议顺序：

1. 把 DatasetKernel repair dispatch harness 从临时进程推进到常驻 worker 或浏览器级
   smoke：repair intent -> dispatch -> materialization job -> worker -> ledger ->
   active view -> receipt inventory -> Control Panel refresh。
2. 把 source mirror replay harness 从本地脚本化 scheduler 推进到真实外部 source
   system 或真实进程存活期间的多周期检查。
3. 用 `storage:object-store-series-harness -- --target both` 接真实 S3/OSS bucket，先跑多轮
   smoke，再拉大 `PLATFORM_STORAGE_OBJECT_STORE_HARNESS_BYTES` 做大文件长跑：blob-ref
   upload -> read/stream -> compaction -> DatasetKernel readback
   -> archive/delete active-view 收敛 -> materialization cleanup job -> scheduler/retention cleanup evidence。
4. 补 CDC/增量同步和长时间、跨 provider 的一致性检查。
5. 保持 Simulation/Sandbox 工作树与 storage runtime evidence 分离。

这个方向可以把 6 月 27 日已经完成的 proof-chain 设计和脚本化运行证据，继续往
“真实常驻、真实外部系统、真实对象后端、真实长跑”的存储系统推进。
## 2026-06-28 quick readiness artifact/status 补充

本轮把 `storage:readiness:quick` 从一次性 stdout 汇总推进为可审计 artifact：

- `tools/storage/run_storage_readiness_quick_gate.mjs` 现在支持 `--output-dir`，默认写入 `artifacts/storage-readiness-quick`；
- 每次运行都会写 `storage-readiness-quick-<timestamp>.json`、`quick-latest.json` 和 append-only `quick-index.jsonl`；
- 新增 `tools/storage/check_storage_readiness_quick_status.mjs`，可复验 latest、timestamped report、index tail 与 summary/check status 是否一致；
- 默认 status checker 允许 `not_ready` 作为观察态，因为本机可能尚未配置真实 Windchill 或 S3/OSS bucket；传 `--require-ready` 时才要求所有检查 ready；
- `package.json` 新增 `storage:readiness:quick:status` 和 `storage:readiness:quick:status:test`。

这一步的意义是把“当前缺什么”变成可落盘、可复验、可定时化的 readiness snapshot。它没有改变当前边界：本机仍未证明真实外部 source sync、云上 S3/OSS、生产常驻 worker、CDC 或长跑吞吐。

## 2026-06-28 quick readiness repeat gate 补充

在单次 quick readiness artifact/status 之后，本轮继续补了 repeat gate：

- 新增 `tools/storage/run_storage_readiness_quick_repeat_gate.mjs`；
- 新增 npm 入口 `storage:readiness:quick:repeat` 和 `storage:readiness:quick:repeat:test`；
- repeat gate 会在同一个 `outputDir` 连续运行 quick readiness，然后调用 status checker，要求 `quick-index.jsonl` 至少有 `repeatCount` 行，并且至少有 `repeatCount` 个 distinct timestamped report path；
- 默认仍是 observation mode，允许本机真实外部系统未配置造成的 `not_ready`，但不允许 failed check 或 artifact/index 不一致被误收；
- 支持 `--require-ready`、`--skip-operator-ui`、`--external-repeat-count`、`--strict` 和 `--strict-children`。

这一步把 quick readiness 从“单次快照可复验”推进到“连续快照 append-log 可复验”。它更接近后续定时任务或 CI monitor 的证据形态：不是只看 latest，而是证明同一个目录里真的追加了多次 readiness snapshot。

随后 repeat gate 又补充了时间窗口语义：

- 新增 `--interval-ms`，在连续 quick readiness run 之间等待指定时间；
- 新增 `--require-min-duration-ms`，把最小观察窗口变成 strict gate 条件；
- repeat gate 输出 `startedAt`、`finishedAt`、`durationMs`、`intervalMs`、`requireMinDurationMs` 和 `findings`；
- 当 run 次数不足、child quick run 失败、status 复验失败或 duration 不足时，都会通过明确 finding 拒绝。

这让 quick readiness repeat gate 更接近 monitor/定时探针：既证明 append-log 没有被覆盖，也证明检查跨过了一个可配置的最小时间窗口。

最后，repeat gate 自己也补上了 artifact contract：

- 每次 repeat gate 会写 `storage-readiness-quick-repeat-<timestamp>.json`；
- 同步覆盖 `quick-repeat-latest.json`；
- 追加 `quick-repeat-index.jsonl`；
- repeat index row 会记录 repeatCount、durationMs、intervalMs、requireMinDurationMs、child quick index rows/distinct report paths 和 findings。

因此现在有两层 append-log：内层 `quick-index.jsonl` 证明每次 quick readiness snapshot 都落盘，外层 `quick-repeat-index.jsonl` 证明 repeat/monitor run 自己也被记录。后续如果要接定时任务或 CI monitor，就可以从外层 latest/index 开始审计，再钻到内层 quick snapshots。

本轮继续补上外层 repeat artifact 的 status checker：

- 新增 `tools/storage/check_storage_readiness_quick_repeat_status.mjs`；
- 新增 npm 入口 `storage:readiness:quick:repeat:status` 和 `storage:readiness:quick:repeat:status:test`；
- checker 读取 `quick-repeat-latest.json`，可复验 timestamped repeat report、`quick-repeat-index.jsonl` tail、duration 门槛、repeatCount/completedRuns、findings 是否为空，以及内层 child quick artifact rows/distinct report paths；
- 支持 `--require-artifact-index`、`--min-index-rows`、`--min-distinct-index-report-paths`、`--require-child-quick-artifacts`、`--min-child-quick-index-rows`、`--min-child-quick-distinct-index-report-paths`、`--require-min-duration-ms` 和 `--require-no-findings`。

这一步使 quick readiness monitor-shaped evidence 形成完整的 run + status 双入口：先运行 repeat gate 产生两层 artifact，再用 repeat status checker 从外层 latest/index 复验，并确认内层 quick snapshots 也满足 append-log 门槛。

最后补了单命令 monitor gate：

- 新增 `tools/storage/run_storage_readiness_monitor_gate.mjs`；
- 新增 npm 入口 `storage:readiness:monitor` 和 `storage:readiness:monitor:test`；
- monitor gate 会先运行 quick repeat gate，再运行 quick repeat status checker；
- status checker 的 child quick rows/distinct report paths 默认按 `repeatCount` 设置；
- monitor 输出会汇总 repeat artifacts、repeat status artifacts、child quick artifact verification 和 findings。

这一步把“先 run、再 status”的人工两步收敛成一个可调度入口。后续如果要接 cron、CI 或运维巡检，可以直接调用 `storage:readiness:monitor`，再从输出的 `outputDir` 审计外层 repeat artifacts 和内层 quick snapshots。

随后 monitor gate 自己也补上最外层 artifact contract：

- 每次 monitor gate 会写 `storage-readiness-monitor-<timestamp>.json`；
- 同步覆盖 `monitor-latest.json`；
- 追加 `monitor-index.jsonl`；
- monitor index row 会记录 repeatCount、intervalMs、requireMinDurationMs、repeat duration、repeat child quick rows/distinct report paths、repeat status artifact rows/distinct report paths 和 findings。

这样 readiness monitor 现在有三层可审计证据：最外层 monitor run、外层 repeat run、内层 quick snapshots。调度器只需要固定读取 `monitor-latest.json` 或 `monitor-index.jsonl`，必要时再沿着 `outputDir` 钻到 repeat/quick 证据。

最后补上最外层 monitor status checker：

- 新增 `tools/storage/check_storage_readiness_monitor_status.mjs`；
- 新增 npm 入口 `storage:readiness:monitor:status` 和 `storage:readiness:monitor:status:test`；
- checker 读取 `monitor-latest.json`，复验 timestamped monitor report、`monitor-index.jsonl` tail、repeat duration、repeat child quick rows/distinct report paths、repeat status artifact rows/distinct report paths；
- 支持 `--require-artifact-index`、`--min-index-rows`、`--min-distinct-index-report-paths`、`--min-repeat-index-rows`、`--min-repeat-distinct-index-report-paths`、`--min-child-quick-index-rows`、`--min-child-quick-distinct-index-report-paths` 和 `--require-min-duration-ms`。

到这里，本机 quick readiness monitor 形成完整的最外层 run/status 闭环：`storage:readiness:monitor` 生成三层 artifact，`storage:readiness:monitor:status` 从最外层 latest/index 复验整条 evidence chain。

最后再补一层一键 gate：

- 新增 `tools/storage/run_storage_readiness_monitor_status_gate.mjs`；
- 新增 npm 入口 `storage:readiness:monitor:gate` 和 `storage:readiness:monitor:gate:test`；
- gate 会先运行 `storage:readiness:monitor`，再运行 `storage:readiness:monitor:status`；
- 默认把 monitor、status 子命令都作为 strict 子步骤运行；
- status 门槛会按 `repeatCount` 自动要求 child quick rows/distinct report paths；
- 输出汇总 monitor artifact 路径、repeat duration、三层 index rows/distinct report paths 和 findings。

这一步把当前 readiness monitor 收束为单个最终调度入口。后续 cron、CI 或人工巡检可以直接跑 `storage:readiness:monitor:gate`；如果失败，再沿输出的 `outputDir` 逐层排查 monitor、repeat 和 quick snapshot artifacts。

## 2026-06-28 object-store real-bucket preflight artifact/status 补充

readiness monitor 已经能聚合对象存储 preflight，但 real-bucket preflight 自身此前只有 stdout JSON。本轮把这条真实对象存储边界也补成可审计 artifact：

- `tools/storage/run_storage_object_store_real_bucket_gate.mjs` 的 preflight/confirmation 早退分支会写 `storage-object-store-real-bucket-preflight-<timestamp>.json`；
- 同步覆盖 `real-bucket-preflight-latest.json`；
- 追加 `real-bucket-preflight-index.jsonl`；
- 新增 `tools/storage/check_storage_object_store_real_bucket_preflight_status.mjs`；
- 新增 npm 入口 `storage:object-store-real-bucket-preflight:status` 和 `storage:object-store-real-bucket-preflight:status:test`；
- status checker 可复验 latest/timestamped/index tail，也可用 `--require-ready`、`--require-explicit-credentials` 和 `--fail-on-warnings` 收紧为真实 bucket ready 门槛。

本机当前仍是 `PLATFORM_BLOB_BACKEND=local-fs`，因此 preflight 正确报告 `backend_not_object_store`。这一步的价值不是证明对象存储 ready，而是把“为什么不 ready”也落成机器可复验的 evidence。

随后把 real-bucket preflight artifact/status 接回 quick readiness：

- `tools/storage/run_storage_readiness_quick_gate.mjs` 的 object-store check 现在会把 real-bucket preflight 写入 quick readiness outputDir 下的 `object-store-real-bucket-preflight/` 子目录；
- quick readiness 会调用 `tools/storage/check_storage_object_store_real_bucket_preflight_status.mjs` 复验该子目录；
- object-store check summary 现在暴露 `artifactStatusOk`、`artifactStatusIndexRows`、`artifactStatusDistinctIndexReportPaths` 和 `artifactStatusFindings`；
- 如果 object-store preflight 本身 not-ready 但 artifact/status 复验通过，quick readiness 仍保持 observation-mode `not_ready`；如果 artifact/status 复验失败，则该 check 进入 `failed`。

这一步把 real-bucket preflight 的审计证据纳入最外层 readiness monitor 链路。后续从 `storage:readiness:monitor:gate` 出发，已经可以一路钻到 object-store preflight 的独立 latest/index/report。

## 2026-06-28 readiness promotion-mode 合同补充

本轮继续把 quick readiness/monitor 从“观察当前缺口”推进到“可作为部署 promotion gate 的证据合同”：

- `tools/storage/check_storage_readiness_quick_status.mjs` 现在在传入 `--require-ready` 时，不只检查所有 check 都是 ready，也会要求 latest report 本身由 `requireReady: true` 的 quick run 生成；
- 这避免了拿 observation-mode artifact 冒充 promotion-mode artifact 的情况；
- `tools/storage/run_storage_readiness_monitor_gate.mjs` 的 monitor report/index row 现在记录 `requireReady`；
- `tools/storage/check_storage_readiness_monitor_status.mjs` 支持 `--require-ready`，并把 `requireReady` 纳入 monitor latest/timestamped/index tail/core contract 复验；
- `tools/storage/run_storage_readiness_monitor_status_gate.mjs` 会把 `--require-ready` 同时传给 monitor run 和 monitor status checker。

因此现在有两种明确模式：

```text
observation mode:
  npm run storage:readiness:monitor:gate -- --repeat-count 2 --skip-operator-ui --interval-ms 250 --require-min-duration-ms 250 --strict

promotion mode:
  npm run storage:readiness:monitor:gate -- --repeat-count 2 --skip-operator-ui --interval-ms 250 --require-min-duration-ms 250 --require-ready --strict
```

observation mode 允许真实外部 source 或真实对象存储尚未配置时报告 `not_ready`，但仍要求 artifact/status 链路完整。promotion mode 则要求所有外部 readiness check 真实 ready，并要求 artifact 自身证明它是在 require-ready 模式下生成的。当前本机因为外部 source 和真实 S3/OSS backend 尚未配置，promotion mode 应该失败；这不是回退，而是门槛终于能明确地区分“可观察缺口”和“可发布 ready”。

随后继续把同一合同补齐到中间 repeat 层：

- `tools/storage/run_storage_readiness_quick_repeat_gate.mjs` 的 repeat index row 现在记录 `requireReady`；
- `tools/storage/check_storage_readiness_quick_repeat_status.mjs` 的 summary/core/index-tail 复验现在也包含 `requireReady`；
- repeat status checker 在 `--require-ready` 下会拒绝 observation-mode repeat artifact；
- 这样 quick、quick-repeat、monitor 三层 artifact 都能证明自己到底是 observation run 还是 promotion run。

这一步的意义是消除中间层合同缝隙：即使最外层 monitor 已经要求 `requireReady`，repeat artifact 自身也不再只是“看起来 ready”，而是能被独立 status checker 证明它确实来自 promotion-mode 运行。

最后回补最内层 quick snapshot 的 index contract：

- `tools/storage/run_storage_readiness_quick_gate.mjs` 的 `quick-index.jsonl` row 现在记录 `requireReady`；
- `tools/storage/check_storage_readiness_quick_status.mjs` 在复验 latest index tail 时会比较 index row 与 latest report 的 `requireReady`；
- quick status 测试新增了 index tail readiness mode drift 场景，确保 report 是 promotion-mode 但 index tail 写成 observation-mode 时会被拒绝。

至此 quick、quick-repeat、monitor 三层 latest/timestamped/index 证据都能携带并复验 readiness mode。后续部署环境可以把 `--require-ready --strict` 作为 promotion gate，而本机巡检仍可用默认 observation mode 保留 not-ready 缺口证据。

本轮又补了一条 promotion status 的默认门槛：所有 storage readiness/status checker 在收到 `--require-ready` 时，都会自动启用 artifact/index 复验，不再需要调用方额外记住 `--require-artifact-index`。覆盖范围包括：

- source mirror external preflight status；
- object-store real-bucket preflight status；
- quick readiness status；
- quick-repeat readiness status；
- monitor readiness status。

这样 promotion-mode 不只要求 latest JSON 内容 ready，也要求 timestamped report 和 append-only index tail 能共同证明该 ready 结论。

本轮继续把 source mirror external preflight 的 promotion 语义收紧为生产可用门槛：

- `tools/storage/check_storage_source_mirror_external_preflight_status.mjs --require-ready` 现在默认要求 `projectCount >= 1`；
- 同一模式下 warnings 必须为空；
- 因此真实外部 source promotion 不再只是“base URL 和显式凭据存在”，还必须证明同步范围已经绑定到至少一个项目，并且没有 `project_scope_missing`、`domains_missing` 这类 warning。

这与 quick readiness promotion gate 里的调用语义保持一致：source preflight 是外部同步链路的入口，不能让“可连接但未限定项目范围”的状态被误判为可发布 ready。

本轮也把 object-store real-bucket preflight 的 promotion 语义补齐：

- `tools/storage/check_storage_object_store_real_bucket_preflight_status.mjs --require-ready` 现在要求外层 report `ok: true`；
- ready status 必须来自 `phase: "preflight"`，不能用 `confirmation_required` 这类确认阶段 artifact 冒充；
- warnings 必须为空；
- backend 仍必须是 `s3` 或 `oss`，bucket 必须配置；
- 显式 access key 仍保留为可选的 `--require-explicit-credentials`，因为云上使用 instance role / workload identity 的 ambient credential 是合理生产模式。

这样 object-store promotion 的含义更清楚：它证明对象存储配置本身 ready，artifact/index 链路可复验，并且没有 warning；是否要求显式密钥由部署环境策略额外决定。

随后把 object-store promotion 语义接回 quick readiness 聚合层：

- `tools/storage/run_storage_readiness_quick_gate.mjs` 在 `--require-ready` 下调用 object-store preflight status 时会继续传入 `--require-ready`；
- quick summary 现在区分 `artifactStatusOk` 和 `artifactStatusVerified`；
- 如果 object-store 本身 not-ready 但 artifact/index 已复验，quick check 仍归类为 `not_ready`，不会被误标为脚本 `failed`；
- 如果 artifact/index 复验失败，才归类为 `failed`。

这让 quick readiness promotion 的语义更精确：真实对象存储未配置是可解释的 readiness blocker；artifact 链路坏掉才是检查基础设施失败。

同一轮也把 source mirror external preflight 的 artifact 状态暴露到 quick summary：

- source check summary 现在包含 `artifactStatusOk`、`artifactStatusVerified` 和 `latestPreflightReportMatched`；
- 如果 source 外部依赖 not-ready 但 repeated preflight artifacts 完整，quick check 保持 `not_ready`；
- 如果 source artifact append/index 复验失败，quick check 才归类为 `failed`。

这样 quick readiness 聚合对 source 和 object-store 两条外部依赖使用同样的语义：依赖未 ready 是 readiness blocker，证据链坏掉才是检查失败。

最后把 promotion-mode 收敛成固定 npm 入口：

```powershell
npm run storage:readiness:promotion:gate -- --repeat-count 2 --skip-operator-ui --interval-ms 250 --require-min-duration-ms 250
```

该脚本等价于在 `storage:readiness:monitor:gate` 上默认加 `--require-ready --strict`。这样日常巡检仍使用 `storage:readiness:monitor:gate` 的 observation-mode，部署/CI 发布门槛则使用 `storage:readiness:promotion:gate`，两者不会靠人工记忆参数来区分。

## 2026-06-28 quick readiness materialization server 补充

此前 materialization scheduler server gate 已经能证明本地 Fastify server、core runtime services、
materialization-only scheduler lifecycle、runtime requeue、terminal cleanup job 和 artifact/status
链路，但它还没有进入最外层 `storage:readiness:quick` 聚合。因此 readiness monitor 只能看到
外部 source、object-store 和 operator UI，不能在同一份 quick snapshot 里证明 worker/server 证据。

本轮把该 gate 接入 quick readiness：

- `tools/storage/run_storage_readiness_quick_gate.mjs` 默认运行
  `tools/storage/run_storage_materialization_scheduler_server_gate.mjs`；
- 子 gate 输出写入 quick outputDir 下的 `materialization-scheduler-server/` 子目录；
- quick summary 新增 `materialization-scheduler-server` check，暴露 artifact verified、latest
  harness report matched、repeat/run count、min duration、total ticks、completed ticks 和 runtime
  requeue count；
- 新增 `--skip-materialization-server`，保留调试或极快本地检查时的跳过入口；
- 新增 `--materialization-repeat-count`、`--materialization-min-live-duration-ms` 和
  `--materialization-require-finished-within-ms`，让 quick readiness 能调整 worker/server 观察窗口。

这一步把“真实 worker/server 证据”从旁路 harness 推进到统一 readiness snapshot。当前
observation-mode quick readiness 会显示：source/object-store 因本机未配置真实外部依赖而
`not_ready`，但 materialization scheduler server 为 `ready`，并且其 artifact/status 链路可复验。
因此后续 monitor/promotion gate 不只是在看外部 preflight，也能持续证明本地常驻 worker 语义没有漂移。

## 2026-06-28 quick readiness source replay server 补充

在 materialization server 接入 quick readiness 后，source mirror 仍然只有外部配置 preflight
进入统一 snapshot；本地 replay worker/server 证据仍停留在独立 harness/gate。这样会导致
readiness monitor 能看到“真实外部 source 尚未配置”，但看不到“本地 source mirror replay
路径是否仍能把 replay checkpoint 恢复为 ready 并完成 governed readback”。

本轮继续把 `storage:source-mirror-replay-server-gate` 接入 quick readiness：

- `tools/storage/run_storage_readiness_quick_gate.mjs` 默认运行
  `tools/storage/run_storage_source_mirror_replay_server_gate.mjs`；
- 子 gate 输出写入 quick outputDir 下的 `source-mirror-replay-server/` 子目录；
- quick summary 新增 `source-mirror-replay-server` check，暴露 artifact verified、latest
  harness report matched、repeat/run count、min duration、scheduler ticks 和 connector calls；
- 新增 `--skip-source-mirror-replay-server`，保留快速跳过入口；
- 新增 `--source-mirror-replay-repeat-count`、`--source-mirror-replay-required-ticks`、
  `--source-mirror-replay-min-live-duration-ms` 和
  `--source-mirror-replay-require-finished-within-ms`，让 quick readiness 能调整 replay
  worker/server 的观察窗口。

至此 quick readiness 的 observation snapshot 同时包含四条证据：source external preflight、
source replay server、object-store real-bucket preflight、materialization scheduler server。
本机当前 source external/object-store 仍是 `not_ready`，但 source replay server 和
materialization scheduler server 都是 `ready`。这把“外部依赖未就绪”和“本地 worker/server
语义可运行”拆开，后续 promotion gate 可以更清楚地定位到底是依赖配置问题，还是运行时语义漂移。

## 2026-06-28 quick readiness incremental semantics 补充

文档里的剩余缺口一直把 CDC/增量同步列为未完成项。当前还没有真实外部 CDC source 长跑，
但底层 persistence 已经有 incremental stream 语义测试，覆盖 append-only transaction stream、
checkpoint 单调推进、projection lease、按 checkpoint claim 下一页 transaction、active lease
token 才能 complete batch、projection health lag 统计和 materialization job claim。

本轮先把这条底层增量语义固化进 readiness 链：

- 新增 npm 入口 `storage:incremental-readiness:test`，运行
  `apps/api/src/core/persistence/platform_persistence_incremental.test.ts`；
- `tools/storage/run_storage_readiness_quick_gate.mjs` 默认运行该入口，并新增
  `incremental-persistence-semantics` check；
- 新增 `--skip-incremental-semantics`，保留调试或极快本地检查时的跳过入口；
- quick gate 单测锁住 package script、skip 参数和 quick index 中的 incremental check。

这还不是“真实外部 CDC 长跑已完成”，但它把 CDC 所依赖的核心增量存储语义纳入统一
readiness snapshot。现在 quick observation snapshot 有五条证据：source external preflight、
source replay server、incremental persistence semantics、object-store real-bucket preflight、
materialization scheduler server。其中本机 source external/object-store 仍是 `not_ready`，
source replay、incremental semantics 和 materialization server 为 `ready`。

## 2026-06-28 quick readiness required-check 合同补充

在 quick readiness 增长到五条证据后，仅校验 summary 与 artifact/index 一致还不够：
如果某个 check 被误删，summary 仍然可以自洽，status checker 也可能通过。本轮补上
`--require-check` 合同：

- `tools/storage/check_storage_readiness_quick_status.mjs` 支持重复传入 `--require-check <id>`；
- 如果 latest quick report 缺少任一 required check，status 输出
  `required_check_missing`；
- `tools/storage/run_storage_readiness_quick_repeat_gate.mjs` 在调用 quick status 时默认要求当前
  五个 quick checks：source external preflight、source replay server、incremental persistence
  semantics、object-store real-bucket preflight、materialization scheduler server；
- 因此 monitor gate 经过 repeat/status 链路时，也会拒绝“少了某条 readiness 证据但
  summary 仍自洽”的退化。

这一步把 readiness snapshot 的形状也纳入机器合同。后续新增或移除 quick check 时，需要同步
更新 required-check 列表和测试，而不是让证据面悄悄变窄。

## 2026-06-28 quick repeat required-check artifact 补充

上一层已经让 quick status 使用 `--require-check` 拒绝缺项，但 repeat artifact 本身还没有记录
它到底要求了哪些 quick checks。本轮把 required-check 合同继续落到 repeat/monitor 证据里：

- `tools/storage/run_storage_readiness_quick_repeat_gate.mjs` 的 repeat report 和 repeat index row
  现在写入 `requiredQuickCheckIds`；
- `tools/storage/check_storage_readiness_quick_repeat_status.mjs` 新增
  `--require-child-quick-check <id>`，可复验 repeat report 中记录的 required quick check 列表；
- `tools/storage/run_storage_readiness_monitor_gate.mjs` 调用 quick repeat status 时默认传入当前五个
  required child quick checks；
- 因此最外层 monitor gate 不仅证明 quick latest/index 存在五条 check，也证明 repeat artifact
  自己记录了这五条 required check 合同。

这一步让 evidence chain 从“运行时使用了 required-check 参数”推进到“artifact 自身可审计地记录
并复验 required-check 列表”。

## 2026-06-28 monitor required-check summary 补充

上一轮 required-check 列表已经进入 repeat artifact，但最外层 monitor/status 输出还不能直接看到
这份列表。本轮把 required quick check list 汇总到 monitor report 和 monitor status：

- `tools/storage/run_storage_readiness_monitor_gate.mjs` 的 `repeat` summary 现在暴露
  `requiredQuickCheckIds`；
- monitor index row 记录 repeat/status 两边的 required quick check list；
- `tools/storage/check_storage_readiness_monitor_status.mjs` 会比较 monitor repeat summary 与 repeat
  status summary 中的 required check list，并支持 `--require-child-quick-check <id>`；
- `tools/storage/run_storage_readiness_monitor_status_gate.mjs` 调用 monitor status 时默认传入当前五个
  required child quick checks，并在最终输出中暴露 monitor/status 两边的 required list。

这样运维或 CI 只看最外层 `storage:readiness:monitor:gate` 输出，也能确认 readiness evidence
面仍然是五条，而不是必须钻到 repeat artifact 才能发现缺项。

## 2026-06-28 monitor child-check status summary 补充

在 required-check list 可见之后，最外层 monitor 仍然只告诉调用方“有哪些 evidence 必须存在”，
但不直接展示这些 evidence 当前是 `ready` 还是 `not_ready`。本轮继续把 child quick check
状态冒泡到最外层：

- `tools/storage/check_storage_readiness_quick_repeat_status.mjs` 从嵌套 quick status 里导出
  `summary.childQuickChecks`；
- `tools/storage/run_storage_readiness_monitor_gate.mjs` 同时在 repeat summary 和 repeat status summary
  中携带 child quick check 的 id/status/findings；
- `tools/storage/check_storage_readiness_monitor_status.mjs` 在 monitor status summary 中暴露 repeat/status
  两边的 `childQuickChecks`；
- `tools/storage/run_storage_readiness_monitor_status_gate.mjs` 的最终 JSON 输出现在直接显示五条 quick
  checks 的状态。

这样最外层巡检可以一眼看到：真实外部 source 和对象存储仍是 readiness blocker，而本地 source
replay、incremental persistence semantics 和 materialization scheduler server 是 ready。

## 2026-06-28 monitor readiness summary 补充

在 child quick check 状态已经冒泡到最外层以后，调用方仍然需要自己数 ready/not_ready，并从五条
evidence 里挑出 blocker。本轮继续在 `tools/storage/run_storage_readiness_monitor_status_gate.mjs`
顶层增加 `readinessSummary`：

- `total` 记录本轮纳入 monitor/status gate 的 child quick check 数量；
- `ready`、`notReady`、`warning`、`failed` 给出状态计数；
- `blockers` 只列出 `not_ready` 或 `failed` 的 check id/status/findings。

当前 observation-mode 的摘要固定显示五条证据：三条 `ready`，两条 `not_ready`。两条 blocker
仍然是真实外部 source preflight 与真实对象桶 preflight；对象桶侧明确带有
`backend_not_object_store` finding。本地 source replay、incremental persistence semantics 和
materialization scheduler server 继续保持 ready。

## 2026-06-28 required-check 单一来源补充

在 required-check list 进入 quick-repeat、monitor 和 monitor-status-gate 后，五条 evidence
列表曾经同时出现在三层脚本里。功能上已经可用，但后续新增/删除 readiness check 时容易出现
某一层忘记同步，导致外层 gate 与内层 artifact 合同漂移。

本轮新增 `tools/storage/storage_readiness_required_checks.mjs`，把五条 required quick checks 收敛成
`REQUIRED_STORAGE_READINESS_QUICK_CHECK_IDS` 单一来源，并提供 `requiredQuickCheckArgs(...)`
生成 status checker 参数：

- quick-repeat 仍向 quick status 传 `--require-check <id>`；
- monitor 与 monitor-status-gate 仍向各自 status checker 传
  `--require-child-quick-check <id>`；
- 对外 artifact 字段、JSON summary 与 testInternals 兼容名保持不变。

这样 readiness evidence 面的形状不再依赖三处手工复制。后续扩展第六条 evidence 时，默认改一处
共享列表，再由三层 gate 的既有测试和真实 observation gate 复验合同是否完整传递。

## 2026-06-28 quick snapshot required-check contract 补充

上一轮已经把 required-check list 收敛成共享来源，但最内层 quick snapshot 本身还没有记录这份
required list。这样 repeat/monitor artifact 能证明“外层要求了五条 evidence”，但单独查看
`quick-latest.json` 时，仍然只能从 `checks` 反推默认 evidence 面。

本轮把合同继续前推到 quick snapshot：

- `tools/storage/run_storage_readiness_quick_gate.mjs` 顶层写出 `requiredQuickCheckIds`；
- `quick-index.jsonl` row 同步记录 `requiredQuickCheckIds`；
- `tools/storage/check_storage_readiness_quick_status.mjs` 在复验 latest/timestamped/index tail 时比较
  required list，并拒绝“report 记录了 required check 但 checks 里缺项”的漂移；
- status summary 的 `quick.requiredQuickCheckIds` 直接暴露这份列表。

这样五条 evidence 合同从最内层 quick artifact 开始就可审计，而不是等到 quick-repeat 或
monitor 层才出现。

## 2026-06-28 quick-repeat child required-check drift 补充

在 quick snapshot 写出 `requiredQuickCheckIds` 后，quick-repeat 仍需要证明三份列表没有漂移：
repeat report 自己记录的 required list、嵌套 quick status 从 child quick artifact 读出的
required list、以及 monitor/status 层继续向外暴露的 required list。

本轮补齐这条复验链：

- `tools/storage/check_storage_readiness_quick_repeat_status.mjs` 暴露
  `summary.childQuickRequiredCheckIds`；
- quick-repeat status checker 会拒绝 repeat report 与 child quick status required list 不一致；
- `tools/storage/run_storage_readiness_monitor_gate.mjs` 在 repeat summary、monitor index row 中记录
  `childQuickRequiredCheckIds`；
- `tools/storage/check_storage_readiness_monitor_status.mjs` 同时比较 repeat/status 以及两边 child quick
  required list；
- `tools/storage/run_storage_readiness_monitor_status_gate.mjs` 最外层输出也展示
  `childQuickRequiredCheckIds`。

这样 required-check 合同从 quick snapshot、quick-repeat、monitor 到 monitor-status-gate 都能被
同一条证据链复验，不再只是某一层“看起来有五条”。

## 2026-06-28 promotion-mode blocker summary 补充

在 observation-mode 下最外层 monitor gate 会通过，并用 `readinessSummary` 显示 3 ready / 2
not_ready；但 promotion-mode 会因为真实外部 source 与真实对象桶尚未 ready 而失败。此前失败
输出已经包含 child quick check 明细，不过 repeat source preflight 的 finding 会按 repeat run
重复出现，顶层 blocker 摘要读起来偏噪。

本轮保持底层 child check 明细不变，只在 `readinessSummary.blockers[*].findings` 做去重：

- source blocker 摘要保留 `repeat_source_not_ready`、`repeat_credentials_not_verified`、
  `repeat_project_scope_not_verified`、`repeat_warnings_not_verified`；
- object-store blocker 摘要保留 `backend_not_object_store`；
- 原始 `monitor.repeat.childQuickChecks` 和 `status.*.childQuickChecks` 仍保留 repeat 级明细。

这样 promotion gate 失败时，发布/运维入口可以直接读顶层 blocker 摘要定位剩余外部依赖，而需要
追查 repeat 细节时仍可下钻到 child quick checks。

## 2026-06-28 observation-mode source blocker findings 补充

promotion-mode 已经会把 source preflight 的 repeat 失败原因带到顶层 blocker 摘要；但
observation-mode 下，source preflight 的配置缺口原先主要出现在 quick check 的
`sourceFindings/sourceWarnings` 旁路字段里，`findings` 可能为空。这样最外层
`readinessSummary.blockers` 能看到 source 是 `not_ready`，却不一定能直接看到为什么。

本轮把 source preflight 的配置诊断也汇入 quick check `findings`：

- `sourceFindings` 继续保留 `base_url_missing`、`credentials_missing` 等原始 source 诊断；
- `sourceWarnings` 继续保留 `project_scope_missing` 等 warning；
- quick check `findings` 现在包含 source findings 与 source warnings 的去重集合；
- 如果 source preflight artifact 复验失败，也会追加
  `source_preflight_artifacts_not_verified`。

这样 observation-mode 的 quick status、monitor status 和最外层 readiness summary 都能直接展示
source blocker 原因，不再需要下钻到 quick report 旁路字段。

## 2026-06-28 quick required-check coverage 补充

在 quick snapshot 写出 `requiredQuickCheckIds` 后，还存在一个调试入口边界：如果手动传入
`--skip-incremental-semantics` 这类 skip 参数，quick artifact 仍会声明五条 required checks，
但实际 `checks` 只有四条。此前这种 artifact 在 observation-mode 下仍可能 `ok: true`，容易让
调试产物和正式 readiness evidence 混在一起。

本轮让 quick gate 自己复验 required coverage：

- quick report 新增 `requiredCheckCoverage.required/present/missing`；
- 如果任一 required check 缺失，quick gate 顶层 `ok` 变为 `false`；
- quick gate 顶层 `findings` 记录 `required_check_missing`；
- `tools/storage/check_storage_readiness_quick_status.mjs` 复验 coverage 与实际 `checks` 是否一致，并拒绝
  coverage 漂移；
- `quick-index.jsonl` row 同步记录 coverage 与顶层 findings。

这样 skip 参数仍可用于本地调试，但其产物不再能被误当成完整 readiness snapshot。

## 2026-06-28 required coverage 外层冒泡补充

quick gate 已经写出 `requiredCheckCoverage` 后，外层 repeat/monitor 也需要能看到这份 coverage，
否则最外层只能知道 required list 存在，却不能直接确认 required/present/missing 是否完整。

本轮继续把 required coverage 从 quick status 冒泡到外层：

- `tools/storage/check_storage_readiness_quick_repeat_status.mjs` 暴露
  `summary.childQuickRequiredCheckCoverage`；
- quick-repeat status 会拒绝 child quick coverage 与 child required list 不一致，或
  `missing` 非空；
- `tools/storage/run_storage_readiness_monitor_gate.mjs` 在 repeat/status summary 和 monitor index row 中
  记录 child quick required coverage；
- `tools/storage/check_storage_readiness_monitor_status.mjs` 比较 repeat/status 两边 coverage，并拒绝
  coverage drift 或 missing；
- `tools/storage/run_storage_readiness_monitor_status_gate.mjs` 最外层输出展示
  `childQuickRequiredCheckCoverage`。

这样最外层 readiness monitor 不仅能看到“要求五条 evidence”，也能看到“五条都 present，missing
为空”。

## 2026-06-28 top-level coverage summary 补充

required coverage 已经冒泡到最外层 monitor/status gate 的详细 JSON 中，但调用方仍需要在
`monitor.repeat`、`status.repeat`、`status.status` 三个位置里自行读取 coverage。为了让发布脚本
和人工巡检更直接，本轮新增顶层 `coverageSummary`：

- `required`：当前 required quick check 数；
- `present`：已实际出现在 child quick snapshot 中的 required check 数；
- `missing`：缺失 required check 数；
- `missingCheckIds`：缺失的 required check id 列表。

该摘要取自最外层 status checker 复验后的 `status.status.childQuickRequiredCheckCoverage`。因此它不是
重复推断，而是基于已经经过 monitor status checker 校验的 coverage 合同。

## 2026-06-28 promotion readiness summary 补充

最外层 `ok` 在 observation-mode 下代表“巡检链路和 artifact/status 复验通过”，并不代表“可以发布”。
为了避免调用方把 `ok: true` 误读成生产 ready，本轮在最外层输出增加发布判断字段：

- `readinessSummary.readyForPromotion`：只有所有 child quick checks 都是 `ready` 时才为 true；
- `coverageSummary.complete`：只有 required coverage 完整且 missing 为空时为 true；
- `promotionReady`：同时满足 coverage 完整与 readiness 全 ready 时才为 true。

当前本机 observation gate 仍然是 `ok: true`，但 `promotionReady: false`，因为五条 evidence 都出现了，
其中两条真实外部依赖仍是 `not_ready`。

## 2026-06-28 external dependency summary 补充

最外层 `readinessSummary.blockers` 已经能列出所有 `not_ready`/`failed` child quick checks，
但发布判断最关心的是两类真实外部依赖：source mirror external preflight 与 object-store real-bucket
preflight。为了让发布/运维入口不用从全部 readiness blockers 中再人工筛选，本轮在
`tools/storage/run_storage_readiness_monitor_status_gate.mjs` 顶层增加 `externalDependencySummary`：

- `total/ready/blocked` 只统计真实外部依赖检查；
- `readyForPromotion` 只有外部 source 与真实对象存储都为 `ready` 时才为 true；
- `dependencies[]` 固定列出 `source-mirror-external-preflight` 和
  `object-store-real-bucket-preflight` 的 `status/ready/blocker/findings`；
- findings 会去重，便于 promotion gate 失败时直接读出剩余配置缺口。

当前本机 observation-mode 下，这份摘要应显示 `total: 2`、`ready: 0`、`blocked: 2`、
`readyForPromotion: false`。也就是说，readiness evidence 覆盖已经完整，本地 worker/server
语义也可运行，但 promotion 仍明确卡在真实外部 source 配置与真实对象存储后端。

## 2026-06-28 external dependency remediation actions 补充

`externalDependencySummary` 能说明外部依赖卡在哪里，但发布/运维脚本还需要知道下一步该补什么。
本轮继续把 blocker finding 映射为稳定的 action code：

- `base_url_missing/base_url_invalid` -> `configure_windchill_source_base_url`；
- `credentials_missing/credentials_incomplete` -> `configure_windchill_source_credentials`；
- `project_scope_missing` -> `configure_windchill_project_scope`；
- `domains_missing` -> `configure_windchill_wrs_domains`；
- `backend_not_object_store` -> `configure_object_store_backend`；
- `bucket_missing` -> `configure_object_store_bucket`；
- object-store `credentials_incomplete` -> `configure_object_store_credentials`。

最外层输出现在同时提供：

- `externalDependencySummary.blockedActions`：所有外部依赖 blocker 的去重 action 集合；
- `externalDependencySummary.dependencies[*].remediationActions`：单个外部依赖自己的 action 集合。

当前本机 observation-mode 的 `blockedActions` 固定指向四件事：配置 Windchill source base URL、
配置 Windchill source credentials、配置 Windchill project scope，以及把 `PLATFORM_BLOB_BACKEND`
切到真实对象存储后端。这让 promotion gate 的剩余工作从“看懂 finding”推进为“直接读取下一步配置动作”。

## 2026-06-28 remediation action env hints 补充

`blockedActions` 已经把剩余工作压成 action code，但发布面板或 CI 注释仍需要知道每个 action
对应哪些配置入口。本轮继续在 `externalDependencySummary` 顶层增加 `actionDetails`：

- 每个 detail 包含 `code/description/envVars`；
- Windchill source URL action 指向 `PLATFORM_WINDCHILL_SOURCE_BASE_URL`、
  `PLATFORM_WINDCHILL_BASE_URL`、`WINDCHILL_BASE_URL`、`WINDCHILL_URL`；
- Windchill credentials action 指向 `PLATFORM_WINDCHILL_SOURCE_USERNAME/PASSWORD`、
  `PLATFORM_WINDCHILL_USERNAME/PASSWORD` 与 `WINDCHILL_USERNAME/PASSWORD`；
- Windchill project scope action 指向 `PLATFORM_WINDCHILL_PROJECT_IDS` 或
  `WINDCHILL_PROJECT_IDS`；
- object-store backend action 指向 `PLATFORM_BLOB_BACKEND`；
- bucket/credentials 类 object-store action 也预置了 `PLATFORM_BLOB_S3_*` 与
  `PLATFORM_BLOB_OSS_*` 的 env var 列表。

这样最外层 readiness gate 的 promotion blocker 输出已经从状态、finding、action code 进一步推进到
“该补哪个环境变量”。当前本机仍然是 evidence 完整但外部依赖未 ready；差别是下一步配置工作现在可被
机器直接读取。

## 2026-06-28 remediation env requirements 补充

env var 清单仍然需要人工理解哪些变量是任选其一、哪些变量必须成对出现、哪些变量只能取固定值。
本轮继续把这层约束写进 `actionDetails[*].requirements`：

- `kind: "anyOf"` 表示同一组 env vars 至少配置一个，例如 Windchill source URL 或 project ids；
- `kind: "allOf"` 表示同一组 env vars 必须同时配置，例如 username/password 或 access/secret key；
- `kind: "allowedValues"` 表示单个 env var 只能取指定值，例如 `PLATFORM_BLOB_BACKEND` 必须是
  `s3` 或 `oss`；
- `valueHint` 给出格式提示，例如 `http(s) URL` 或 comma-separated ids/domains。

这样 promotion blocker 输出已经从“需要补哪些环境变量”推进为“环境变量之间的最小满足关系是什么”。
后续如果要做 UI 面板、CI 注释或一键 preflight 修复建议，可以直接读取这份 requirements，而不需要
再硬编码 Windchill 和 object-store 的配置规则。

## 2026-06-28 consolidated promotion readiness 补充

随着 `coverageSummary`、`readinessSummary`、`externalDependencySummary` 逐步变完整，调用方仍然需要
自己组合多个字段才能回答一个最常见的问题：现在为什么不能 promotion。本轮在最外层输出增加
`promotionReadiness`：

- `ready` 与现有 `promotionReady` 保持一致；
- `coverageComplete` 直接来自 `coverageSummary.complete`；
- `allChecksReady` 直接来自 `readinessSummary.readyForPromotion`；
- `externalDependenciesReady` 直接来自 `externalDependencySummary.readyForPromotion`；
- `blockers.missingCheckIds` 汇总 coverage 缺项；
- `blockers.readiness` 汇总所有 not_ready/failed child checks；
- `blockers.externalDependencies` 汇总真实外部依赖 blocker 及其 remediation actions；
- `blockers.blockedActions` 汇总所有外部依赖 action code。

当前本机 observation gate 的结果是 `coverageComplete: true`，但 `allChecksReady: false`、
`externalDependenciesReady: false`、`ready: false`。这把“证据链完整但外部依赖未 ready”的判断收束到
一个顶层对象，发布脚本不用再手动拼接多个 summary。

## 2026-06-28 promotion readiness reason codes 补充

`promotionReadiness` 已经能汇总发布判断，但自动化调用方如果只想做分支处理，仍然需要从多个布尔值
推断原因。本轮继续增加稳定的 `reasonCodes`：

- `coverage_incomplete`：required quick check coverage 不完整；
- `checks_not_ready`：至少一个 child quick check 不是 `ready`；
- `external_dependencies_not_ready`：真实外部 source 或真实对象存储尚未 ready。

reason code 只在对应条件未满足时出现。当前本机 observation gate 的 reason codes 是
`checks_not_ready` 和 `external_dependencies_not_ready`；没有 `coverage_incomplete`，说明五条
required evidence 已经完整出现，剩余问题集中在真实外部依赖未配置/未 ready。

## 2026-06-28 promotion readiness action details 补充

`promotionReadiness` 已经收束了发布判断、reason codes 和 blocked actions，但调用方若要展示
env var 或 requirements 仍然需要回到 `externalDependencySummary.actionDetails`。本轮把同一份
action detail 也冒泡到 `promotionReadiness.blockers.actionDetails`：

- `promotionReadiness` 单对象现在包含 reason codes、readiness blockers、external dependency
  blockers、blocked action codes，以及 action details；
- action details 保持 `code/description/envVars/requirements` 结构；
- requirements 只保留有意义字段，不写空 `envVar/envVars/values/valueHint`。

这让发布脚本或 UI 面板只消费 `promotionReadiness` 就能完成发布阻塞判断、失败原因分支和配置提示展示。

## 2026-06-28 promotion readiness compact summary 补充

`promotionReadiness` 现在已经自带完整 blocker 明细，但监控指标、CI 注释和发布面板常常只需要一个
小摘要。本轮在 `promotionReadiness` 顶层增加 `summary`：

- `status`：`ready` 或 `blocked`；
- `reasonCount`：当前 reason code 数量；
- `missingCheckCount`：coverage 缺失的 required check 数量；
- `readinessBlockerCount`：not_ready/failed child quick check 数量；
- `externalDependencyBlockerCount`：真实外部依赖 blocker 数量；
- `blockedActionCount`：需要执行的外部依赖 action 数量。

当前本机 observation gate 的 `summary.status` 是 `blocked`，`reasonCount: 2`，
`missingCheckCount: 0`，说明证据面完整；`readinessBlockerCount: 2`、
`externalDependencyBlockerCount: 2`、`blockedActionCount: 4`，说明剩余工作仍集中在真实外部 source
与对象存储依赖。

## 2026-06-28 promotionReady 派生收口补充

最外层输出仍保留 legacy `promotionReady` 字段，方便既有调用方继续读取。但发布判断的主对象已经演进为
`promotionReadiness`，如果两者各自独立计算，后续维护时容易出现语义漂移。本轮把 legacy
`promotionReady` 改为从 `promotionReadiness.ready` 派生：

- `promotionReadiness` 是发布判断的唯一语义来源；
- `promotionReady` 仅作为兼容字段保留；
- 当前 observation gate 仍输出 `promotionReadiness.ready: false` 与 `promotionReady: false`。

这样后续新增 reason code、summary 计数或外部依赖规则时，只需要维护 `promotionReadiness` 这一处，
legacy 布尔值不会悄悄分叉。

## 2026-06-28 promotion-mode readiness summary 补充

前面的实际复验主要使用 observation-mode，也就是 `ok: true` 但 `promotionReadiness.ready: false`。
本轮额外跑 `--require-ready` promotion-mode，确认失败路径同样会保留完整发布判断对象。

当前本机 promotion-mode 输出：

- `ok: false`，因为 monitor gate 与 status checker 都正确拒绝未 ready 状态；
- `coverageSummary.complete: true`，五条 required evidence 仍完整；
- `promotionReadiness.summary.status: blocked`；
- `readinessBlockerCount: 3`：source external、source replay server、object-store；
- `externalDependencyBlockerCount: 2`：source external 与 object-store；
- `blockedActionCount: 4`：仍是补 Windchill URL/credentials/project scope 与 object-store backend。

这条证据说明最外层 `promotionReadiness` 不只适合 observation-mode 展示，也适合真正 promotion gate
失败时作为发布阻塞摘要。注意 promotion-mode 下还会暴露本地 replay server 的严格 ready 失败，例如
`source_mirror_replay_server_gate_failed` 和 `first_replay_tick_not_verified`，这属于非外部依赖的
readiness blocker，会进入 `blockers.readiness`，但不会进入外部依赖 action 清单。

## 2026-06-28 promotion readiness mode 补充

前面已经把 `promotionReady` 收口为从 `promotionReadiness.ready` 派生，但调用方仍然需要区分这份摘要
来自日常观察门禁还是来自真正发布门禁。本轮在 `promotionReadiness` 顶层和 `promotionReadiness.summary`
内都补充 `mode`：

- 默认严格观察路径输出 `mode: observation`，允许 `ok: true` 同时展示发布阻塞；
- `--require-ready` 发布路径输出 `mode: promotion`，用于 CI/release gate 明确标记这是发布阻断；
- 非法或空 mode 会归一化为 `observation`，避免旧调用方传入异常值导致输出发散。

这样发布面板只消费 `promotionReadiness` 一个对象，就能同时拿到 ready 布尔值、reason code、blocker
明细、remediation action、紧凑计数和当前判定模式。

## 2026-06-28 promotion readiness next-action queue 补充

`promotionReadiness.blockers.blockedActions` 已经能告诉运维还要补哪些配置，但发布面板如果要显示“先做
哪一步”，仍然需要自己排序。本轮把这一步收进 gate 合同：

- `promotionReadiness.summary.nextActionCode` 给出当前最高优先级 action；
- `promotionReadiness.blockers.actionQueue` 给出排序后的 action detail 队列；
- 队列项保留 `code/description/envVars/requirements`，并新增 `priority`；
- 缺失外部依赖检查优先级最高，其次是 Windchill source URL、credentials、project scope、WRS
  domains，再到 object-store backend、bucket、credentials。

当前本机 observation gate 的下一步是 `configure_windchill_source_base_url`，队列随后是
`configure_windchill_source_credentials`、`configure_windchill_project_scope` 和
`configure_object_store_backend`。这让 release panel 可以直接渲染“下一步配置动作”，不用再把
finding code 和 env var 提示重新拼一遍。

## 2026-06-28 promotion readiness next-action detail 补充

`summary.nextActionCode` 适合监控指标和简短 CI 注释，但发布面板通常还要展示 action 描述、env var
和 requirement。为了避免调用方再钻到 `blockers.actionQueue[0]`，本轮把队列首项同步冒泡为
`promotionReadiness.nextAction`：

- blocked 时，`nextAction` 是最高优先级 action detail；
- ready 时，`nextAction` 为 `null`；
- `summary.nextActionCode` 仍保留，作为轻量字段和 legacy-friendly 摘要；
- `blockers.actionQueue` 仍保留完整排序队列，供面板展示后续动作。

当前本机 observation gate 的 `nextAction` 是 `configure_windchill_source_base_url`，自带
`PLATFORM_WINDCHILL_SOURCE_BASE_URL`、`PLATFORM_WINDCHILL_BASE_URL`、`WINDCHILL_BASE_URL`、
`WINDCHILL_URL`，requirement 为 `anyOf` 且 value hint 是 `http(s) URL`。也就是说发布面板从
`promotionReadiness` 顶层就能渲染“下一步需要配置哪个 URL”。

## 2026-06-28 promotion readiness action source 补充

`nextAction/actionQueue` 已经能告诉调用方下一步该配什么，但面板还需要把动作点回原始 blocker：
这一步是哪个 readiness check 触发的、当前状态是什么、有哪些 finding。本轮在 action detail 上补充
`sources`：

- `promotionReadiness.nextAction.sources` 指向最高优先级 action 的来源 blocker；
- `promotionReadiness.blockers.actionQueue[*].sources` 指向每个 action 的来源 blocker；
- source item 包含 `dependencyId/status/findings`；
- source 由 `externalDependencySummary.dependencies[*].remediationActions` 反向生成，不改变原来的
  readiness 判定。

当前本机 observation gate 中，`configure_windchill_source_base_url` 来源是
`source-mirror-external-preflight`，状态 `not_ready`，findings 为 `base_url_missing`、
`credentials_missing`、`project_scope_missing`。object-store backend action 则来源于
`object-store-real-bucket-preflight` 的 `backend_not_object_store`。

## 2026-06-28 promotion readiness action acceptance 补充

`nextAction` 现在已经能说明下一步动作、env var、requirement 和来源 blocker。为了让 UI/CI 更容易
做验收摘要，本轮在 `promotionReadiness.nextAction` 与 `blockers.actionQueue[*]` 上增加
`acceptance`：

- `requirementCount`：该 action 有多少条 requirement；
- `requirementKinds`：去重后的 requirement kind，例如 `anyOf`、`allOf`、`allowedValues`；
- `envVars`：该 action 涉及的所有 env var；
- `allowedValues`：如果 requirement 限定枚举值，则直接冒泡枚举值。

这不是新的 readiness 判定，只是把已有 requirements 压成机器友好的验收摘要。当前本机下一步
`configure_windchill_source_base_url` 的 acceptance 是 `requirementKinds: ["anyOf"]`，env var
候选为 `PLATFORM_WINDCHILL_SOURCE_BASE_URL`、`PLATFORM_WINDCHILL_BASE_URL`、`WINDCHILL_BASE_URL`、
`WINDCHILL_URL`。后续面板可以直接显示“配置任意一个 URL 环境变量即可进入下一项检查”。

## 2026-06-28 promotion readiness action configuration 补充

`acceptance` 描述“怎样算满足”，但发布面板还需要知道当前环境是否已经满足。为避免泄露 secret，
本轮在 `promotionReadiness.nextAction` 与 `blockers.actionQueue[*]` 上增加 `configuration`：

- 只输出 env var 名称和是否满足，不输出任何 env var 值；
- `configuredEnvVars` / `missingEnvVars` 汇总当前 action 相关变量的配置状态；
- `requirementStatuses[*]` 逐条说明 `anyOf/allOf/allowedValues` 是否满足；
- `satisfiedRequirementCount` 和 `satisfied` 给面板或 CI 一个直接可读的当前状态。

CLI 主流程显式用 `process.env` 计算这份状态；测试 helper 默认用空 env，避免本机环境污染纯函数。
当前本机 observation gate 的下一步仍是 Windchill source URL，四个候选 URL env var 均未配置，
所以 `configuration.satisfied: false`，`requirementStatuses[0].kind: anyOf` 且未满足。

## 2026-06-28 promotion readiness summary config signal 补充

`nextAction.configuration` 已经能展示完整配置状态，但监控指标、CI 注释和 release panel 标题通常只需要
一个轻量状态。本轮把下一步 action 的配置结果也冒泡到 `promotionReadiness.summary`：

- `nextActionConfigured`：下一步 action 的 requirement 是否已满足；
- `nextActionMissingEnvVarCount`：下一步 action 当前缺失的 env var 数量；
- `nextActionCode` 继续保留，用于和这两个状态组成一行摘要。

当前本机 observation gate 中，`nextActionCode` 是 `configure_windchill_source_base_url`，
`nextActionConfigured: false`，`nextActionMissingEnvVarCount: 4`。这让 CI 可以直接输出
“下一步：配置 Windchill source URL；当前未满足；缺 4 个候选 env var”，不必解析完整
`configuration.requirementStatuses`。

## 2026-06-28 promotion readiness action queue config summary 补充

下一步 action 的配置状态适合显示标题，但 release panel 还需要知道整条 action queue 的配置进度。
本轮在 `promotionReadiness.summary` 中增加 `actionQueueConfiguration`：

- `total`：action queue 总数；
- `configured`：当前 requirement 已满足的 action 数；
- `blocked`：当前 requirement 未满足的 action 数；
- `satisfied`：队列是否整体满足；
- `missingEnvVarCount`：整条队列缺失 env var 名称去重后的数量。

当前本机 observation gate 中，队列共有 4 个 action，`configured: 0`、`blocked: 4`、
`satisfied: false`，缺失候选 env var 去重数为 13。这让发布面板可以同时显示“下一步”与
“整体配置进度”：当前还没有任何外部依赖 action 的配置 requirement 满足。

## 2026-06-28 promotion readiness action queue code lists 补充

`actionQueueConfiguration` 有计数后，CI/面板如果要列出“哪些 action 已配置、哪些仍阻塞”，仍需要扫描
完整 `blockers.actionQueue`。本轮继续在同一个 summary 对象里补充 action code 列表：

- `configuredActionCodes`：当前 requirement 已满足的 action code；
- `blockedActionCodes`：当前 requirement 未满足的 action code。

当前本机 observation gate 中，`configuredActionCodes` 为空，`blockedActionCodes` 为
`configure_windchill_source_base_url`、`configure_windchill_source_credentials`、
`configure_windchill_project_scope`、`configure_object_store_backend`。这让 CI 可以直接渲染剩余
配置动作清单，而不用消费完整 action detail。

## 2026-06-28 promotion readiness contract metadata 补充

`promotionReadiness` 现在已经承载发布判断、summary、next action、action queue、配置状态和来源证据。
为了让 CI/发布面板能稳定识别这份 JSON 合同，本轮在顶层和 summary 内增加 `contract`：

- `version`：当前为 `1`；
- `scope`：固定为 `storage_readiness_promotion`；
- `mode`：归一化后的 `observation` 或 `promotion`；
- `requiredCheckCount`：当前 required quick checks 数量；
- `externalDependencyCount`：当前真实外部依赖检查数量。

这让调用方可以先读 `promotionReadiness.contract` 判断字段语义，再决定是否消费
`summary.actionQueueConfiguration`、`nextAction.configuration` 等较新的字段。`summary.contract`
保留同一份信息，方便只消费 summary 的 CI 注释路径。

## 2026-06-28 promotion readiness CI summary 补充

`promotionReadiness` 的详细结构已经足够完整，但 CI 注释和 release panel 顶部通常只需要一组紧凑字段。
本轮新增 `promotionReadiness.ciSummary`，它完全从已有发布判断和 summary 派生：

- `contractVersion/scope/mode/status/ready`；
- `reasonCodes`；
- `nextActionCode` 与 `nextActionConfigured`；
- `blockedActionCodes` 与 `configuredActionCodes`；
- `missingEnvVarCount`。

这不是新的判定来源，而是一个低成本消费入口。当前本机 observation gate 的 `ciSummary` 显示
`status: blocked`、`ready: false`、下一步为 `configure_windchill_source_base_url`，blocked actions
仍是 Windchill URL、credentials、project scope 和 object-store backend，缺失 env var 去重数为 13。

## 2026-06-28 promotion readiness CI text summary 补充

`ciSummary` 已经有结构化字段，但 CI 注释和 release panel 顶部还需要稳定的一行标题和一行详情。
本轮在 `promotionReadiness.ciSummary` 中增加：

- `headline`：稳定短句，包含 mode、status 和 next action；
- `detail`：稳定短句，包含 reason code、blocked action 数、configured action 数和缺失 env var 数。

当前本机 observation gate 的 headline 是
`storage readiness observation blocked; next=configure_windchill_source_base_url`，detail 是
`reasons=checks_not_ready|external_dependencies_not_ready; blockedActions=4; configuredActions=0; missingEnvVars=13`。
这让 CI 可以不拼 JSON 字段，直接渲染两行摘要；结构化字段仍保留给机器处理。

## 2026-06-28 top-level CI summary 补充

`promotionReadiness.ciSummary` 已经是紧凑消费入口，但调用方仍需要下钻一层。为了让最外层
`storage:readiness:monitor:gate` 输出更适合 CI 和发布面板，本轮把同一对象冒泡到顶层
`ciSummary`：

- `ciSummary` 与 `promotionReadiness.ciSummary` 来源相同；
- 顶层字段方便 shell/CI 直接读取 headline、detail、blockedActionCodes；
- 嵌套字段继续保留，保证发布判断对象自身完整。

当前本机 observation gate 中，顶层 `ciSummary.headline/detail` 与
`promotionReadiness.ciSummary.headline/detail` 完全一致。

## 2026-06-28 top-level promotion summary helper 补充

顶层 `ciSummary` 冒泡后，main 里原先直接连续赋值 `readinessSummary`、`coverageSummary`、
`externalDependencySummary`、`promotionReadiness`、`promotionReady` 和 `ciSummary`。为了避免这些字段
未来发生语义漂移，本轮把这段组装收口为 `attachPromotionSummaries(result, options, env)`：

- `promotionReadiness` 仍是发布判断主对象；
- legacy `promotionReady` 从 `promotionReadiness.ready` 派生；
- 顶层 `ciSummary` 从 `promotionReadiness.ciSummary` 派生；
- 测试直接覆盖顶层与嵌套摘要一致性。

这一步不是新增判定，而是把“顶层快速消费字段”和“完整发布判断对象”的一致性固化为可测试合同。

## 2026-06-28 CI summary-only output 补充

顶层 `ciSummary` 已经可以让 CI 少钻一层 JSON，但默认 CLI 输出仍然是完整 gate 结果，包含 monitor/status
大对象。为了让 CI 注释、发布面板探针或轻量 shell 检查只消费稳定摘要，本轮新增 `--ci-summary-only` 输出模式：

- 默认输出不变，仍打印完整 `storage_readiness_monitor_status_gate` JSON；
- 带 `--ci-summary-only` 时，主流程仍先组装完整 result，再只打印 `result.ciSummary`；
- 严格模式退出码仍以完整 gate 的 `result.ok` 为准，不因为输出缩短而改变判定；
- 输出选择收口为 `outputPayload(result, options)`，测试覆盖完整输出与 summary-only 两条路径。

当前 summary-only 输出保留 `contractVersion/scope/mode/status/ready/reasonCodes/headline/detail/nextActionCode`
以及 action code 列表和 `missingEnvVarCount`。也就是说，CI 可以直接贴两行人读摘要，同时仍然有足够的机器字段
判断下一步要配 Windchill URL、credentials、project scope 还是 object-store backend。

## 2026-06-28 CI markdown summary 补充

`ciSummary.headline/detail` 解决了两行文本摘要，但 GitHub Step Summary、PR 注释或发布面板通常还要把状态、
下一步动作和 action 列表排成可读块。如果每个调用方都自己拼 Markdown，字段顺序和 wording 会很快漂移。
本轮在 `ciSummary` 内新增 `markdown`：

- `markdown` 只从已有 `ciSummary` 字段派生，不新增 readiness 判定来源；
- blocked 状态包含 status、ready、detail、next action、reason codes、blocked/configured action codes、
  missing env var 数；
- ready 状态同样输出固定结构，只是 next action、reason 和 action lists 为 `none`；
- `ciMarkdownSummary(...)` 作为纯 helper 暴露给测试，确保 Markdown 文本和结构化字段同源。

这样 CI 可以直接把 `ciSummary.markdown` 写入 `$GITHUB_STEP_SUMMARY` 或 PR comment；需要机器处理时继续读
`reasonCodes`、`blockedActionCodes`、`missingEnvVarCount` 等结构化字段。

## 2026-06-28 CI markdown-only output 补充

`ciSummary.markdown` 已经存在于 JSON 输出中，但 GitHub Step Summary 这类调用点通常只需要一段 Markdown
文本。如果 workflow 还要先解析 JSON 再取字段，接入成本仍然偏高。本轮新增 `--ci-markdown-only`：

- 默认输出仍是完整 gate JSON；
- `--ci-summary-only` 仍输出 compact `ciSummary` JSON；
- `--ci-markdown-only` 输出 `ciSummary.markdown` 纯文本；
- 如果同时传 `--ci-markdown-only` 和 `--ci-summary-only`，Markdown-only 优先；
- 严格模式退出码仍以完整 gate 的 `result.ok` 为准。

这让 CI 可以直接使用：
```powershell
node tools/storage/run_storage_readiness_monitor_status_gate.mjs ... --ci-markdown-only >> $env:GITHUB_STEP_SUMMARY
```

发布脚本需要机器字段时继续用 `--ci-summary-only`；需要完整证据时继续用默认 JSON 输出。

## 2026-06-28 CI output package scripts 补充

CLI 已经支持完整 JSON、compact JSON 和 Markdown 三种输出，但 CI/发布流程如果仍然手写完整 `node tools/...`
命令，参数容易漂移。本轮在 `package.json` 中补充四个脚本封装：

- `storage:readiness:monitor:gate:ci-summary`：observation gate 的 compact `ciSummary` JSON；
- `storage:readiness:monitor:gate:ci-markdown`：observation gate 的 Markdown 文本；
- `storage:readiness:promotion:gate:ci-summary`：带 `--require-ready --strict` 的发布 gate compact JSON；
- `storage:readiness:promotion:gate:ci-markdown`：带 `--require-ready --strict` 的发布 gate Markdown 文本。

现有 `storage:readiness:monitor:gate` 和 `storage:readiness:promotion:gate` 保持不变。单测同时锁住 promotion
脚本必须带 `--require-ready --strict`，monitor 脚本不能误带 `--require-ready`，避免日常观察门禁和真正发布门禁混淆。

## 2026-06-28 monitor status gate help 输出补充

monitor status gate 现在承载 observation/promotion 模式、compact JSON、Markdown-only 和多组 npm scripts。
如果调用方只能靠源码或长文档查参数，CI 接入成本会继续上升。本轮给
`tools/storage/run_storage_readiness_monitor_status_gate.mjs` 增加 `--help/-h`：

- help 在解析运行参数和启动子进程前处理，不触发 monitor/status gate；
- usage 明确区分 `--require-ready`、`--strict`、`--ci-summary-only`、`--ci-markdown-only`；
- help 中列出六个 npm shortcut，包括 observation 和 promotion 的 JSON/Markdown 输出；
- `helpText()` 和 `shouldShowHelp()` 暴露给单测，确保后续新增输出模式时 help 文本不会漏更新。

这让 CI/发布维护者可以先运行 `node tools/storage/run_storage_readiness_monitor_status_gate.mjs --help` 看调用方式，
而不用担心一次 help 查询误跑真实 readiness 检查。

## 2026-06-28 monitor status gate help script 补充

`--help/-h` 已经能无副作用查看 CLI 参数，但调用方仍然需要知道底层脚本路径。为了让 npm scripts 自身也成为
发现入口，本轮新增：

- `storage:readiness:monitor:gate:help`；
- 脚本内容为 `node tools/storage/run_storage_readiness_monitor_status_gate.mjs --help`；
- help 文本的 npm shortcut 列表同步加入该脚本；
- 单测锁住该脚本不能带 `--require-ready`，避免 help 入口和 promotion gate 语义混在一起。

这样维护者可以从 `package.json` 或 `npm run storage:readiness:monitor:gate:help` 直接发现所有 gate 输出模式。

## 2026-06-28 CI summary artifact files 补充

stdout 三种模式已经覆盖完整 JSON、compact JSON 和 Markdown-only，但 CI 常见需求是同时保留完整 JSON stdout，
再把摘要写到文件，例如 `$GITHUB_STEP_SUMMARY` 或构建产物目录。本轮新增旁路文件输出：

- `--ci-summary-file <file>`：把顶层 `ciSummary` 写成 JSON 文件；
- `--ci-markdown-file <file>`：把 `ciSummary.markdown` 写成 Markdown 文件；
- 两个参数可以和默认 stdout、`--ci-summary-only`、`--ci-markdown-only` 组合使用；
- 写文件不会改变 gate 判定和 stdout 选择；
- 父目录会自动创建，方便 CI 直接指定嵌套 artifact 路径。

这让发布流水线可以同时保存完整 gate 证据、机器可读 compact summary，以及人读 Step Summary 文本。

## 2026-06-28 CI artifact directory 补充

`--ci-summary-file` 和 `--ci-markdown-file` 适合精确指定文件路径，但多数 CI 只想给一个 artifact 目录。
本轮新增 `--ci-artifact-dir <dir>`：

- 自动写出 `<dir>/ci-summary.json`；
- 自动写出 `<dir>/ci-summary.md`；
- 如果同时传入 `--ci-summary-file` 或 `--ci-markdown-file`，显式文件路径优先覆盖对应默认路径；
- help 文本同步列出 `--ci-artifact-dir <dir>`；
- 该参数只控制旁路 artifact 文件，不改变 stdout 和 gate 判定。

这样 CI 调用可以简化为一个目录参数，同时仍保留高级场景下分别指定 JSON/Markdown 路径的能力。

## 2026-06-28 CI manifest explicit file 补充

`--ci-artifact-dir` 会默认写出 `<dir>/ci-artifacts.json`，但部分 CI 会把 manifest 放到固定索引目录，
summary/Markdown 放到另一个 artifact 目录。为了支持这种布局，本轮新增：

- `--ci-manifest-file <file>`；
- 显式 manifest 路径优先于 `--ci-artifact-dir` 默认的 `<dir>/ci-artifacts.json`；
- 仍会自动创建父目录；
- help 和 parseArgs 测试同步覆盖该参数。

这样调用方可以独立控制 manifest 索引文件位置，而不影响 summary JSON 和 Markdown artifact 的写入位置。

## 2026-06-28 CI artifact result metadata 补充

artifact 文件写出后，默认完整 JSON 输出也需要告诉调用方本次到底写了哪些文件。否则日志面板或后续步骤仍要
从命令行参数反推路径。本轮让 `writeCiArtifacts(...)` 返回写入摘要，并在完整 gate result 上挂载
`ciArtifacts`：

- `ciArtifacts.summaryFile`：最终使用的 summary JSON 路径；
- `ciArtifacts.markdownFile`：最终使用的 Markdown 路径；
- `ciArtifacts.writtenFiles`：本轮实际写出的文件列表；
- 没有请求写文件时，三个字段保持空路径/空列表；
- `--ci-summary-only` 和 `--ci-markdown-only` 的 stdout 仍保持原样，不额外塞入 metadata。

这让默认完整 JSON 同时承担“证据载体”和“artifact 索引”的角色；CI 如果只需要 compact summary，仍可用
summary-only 输出。

## 2026-06-28 CI artifact package scripts 补充

`--ci-artifact-dir` 可以减少 CI 调用参数，但发布流水线仍然需要记底层 node 命令。本轮把 artifact 目录输出也接入
`package.json`：

- `storage:readiness:monitor:gate:ci-artifacts`：observation gate，写入 `tmp/storage-readiness-ci`；
- `storage:readiness:promotion:gate:ci-artifacts`：promotion gate，带 `--require-ready --strict`，写入同一默认目录；
- help 文本同步列出这两个 npm shortcut；
- 单测锁住 monitor artifact 脚本不能带 `--require-ready`，promotion artifact 脚本必须带 `--require-ready --strict`。

这样 CI 可以直接运行 npm script 获取完整 gate JSON，同时在默认 artifact 目录下得到 `ci-summary.json` 和
`ci-summary.md`。

## 2026-06-28 CI artifact typed files 补充

`ciArtifacts.writtenFiles` 可以告诉调用方写出了哪些路径，但后续面板或 CI 步骤还需要知道每个文件的语义类型。
如果只靠扩展名判断，后续更换文件名或增加新 artifact 时容易漂移。本轮在 `ciArtifacts` 中新增 `files`：

- `files[*].kind`：例如 `summary_json`、`summary_markdown`；
- `files[*].path`：实际写出的文件路径；
- `files[*].mediaType`：例如 `application/json`、`text/markdown`；
- legacy `writtenFiles` 继续保留，供只需要路径数组的调用方使用；
- 没有写 artifact 时，`files` 和 `writtenFiles` 都为空数组。

这让发布面板可以直接按 kind 渲染或上传 artifact，而不需要从文件名推断用途。

## 2026-06-28 CI artifact byte metadata 补充

typed files 已经能说明 artifact 的语义和 media type，但面板展示、上传日志和大小异常排查还需要文件体量。
本轮在 `ciArtifacts.files[*]` 上新增 `bytes`：

- `bytes` 使用实际写入文本的 UTF-8 字节数计算；
- summary JSON 和 Markdown artifact 都会记录；
- 单测对比 metadata bytes 与实际写出的文件内容字节数，避免只测字段存在；
- `writtenFiles` 继续保持纯路径数组，不改变旧调用方。

这让 CI 或发布面板可以直接显示 artifact 大小，也能在上传前做简单阈值判断。

## 2026-06-28 CI artifact sha256 metadata 补充

artifact metadata 已经包含 kind、mediaType 和 bytes，但如果后续步骤要确认上传内容没有被改写，还需要内容指纹。
本轮在 `ciArtifacts.files[*]` 上新增 `sha256`：

- `sha256` 基于实际写入文本按 UTF-8 计算；
- summary JSON 和 Markdown artifact 都会记录；
- 单测从写出的文件文本重新计算 sha256，验证 metadata 与文件内容一致；
- 该字段只增加完整 JSON 的 artifact metadata，不改变 stdout summary/markdown 输出。

这让 CI 上传、发布面板缓存或后续审计可以用同一份 gate result 校验 artifact 内容。

## 2026-06-28 CI artifact portable path 补充

`ciArtifacts.files[*].path` 保留实际写入路径，在 Windows 上会自然使用反斜杠。但发布面板、Web UI 和跨平台
CI 日志通常希望拿到稳定的 slash 路径。本轮在 typed file metadata 中新增 `portablePath`：

- `path` 继续保留真实写入路径；
- `portablePath` 将反斜杠归一为 `/`；
- Linux/macOS 上路径基本保持原样；
- 单测覆盖显式 Windows 风格路径，确保归一逻辑不依赖当前 OS。

这样后续面板可以用 `portablePath` 展示和链接 artifact，用 `path` 做本机文件读写。

## 2026-06-28 CI artifact aggregate metadata 补充

`ciArtifacts.files[*]` 已经足够详细，但面板顶部和 CI 日志通常只需要汇总信息。本轮在 `ciArtifacts`
顶层新增聚合字段：

- `fileCount`：本轮写出的 artifact 数量；
- `totalBytes`：所有 artifact 文件的字节数合计；
- `kinds`：本轮写出的 artifact kind 列表；
- 没有写 artifact 时，`fileCount: 0`、`totalBytes: 0`、`kinds: []`。

这让发布面板可以先渲染“一共 2 个 artifact / 1979 bytes”，需要细节时再展开 `files`。

## 2026-06-28 CI artifact contract metadata 补充

artifact 索引字段已经逐步包含 path、portablePath、kind、mediaType、bytes、sha256 和汇总信息。为了让
CI/发布面板能稳定识别这份索引语义，本轮在 `ciArtifacts` 顶层增加 contract metadata：

- `contractVersion: 1`；
- `scope: storage_readiness_ci_artifacts`；
- 与 `promotionReadiness.contract` 分开，避免把发布判定合同和 artifact 索引合同混在一起；
- 没有写 artifact 时仍然输出同一 contract metadata，保证调用方可稳定识别对象形态。

这为后续扩展 artifact 类型或索引字段留下版本演进空间。

## 2026-06-28 CI artifact manifest file 补充

`ciArtifacts` 已经出现在完整 gate JSON 中，但当 stdout 使用 `--ci-summary-only` 或被 CI 系统截断时，后续步骤
仍需要一个稳定的 artifact 索引文件。本轮在 `--ci-artifact-dir <dir>` 模式下自动写出：

- `<dir>/ci-artifacts.json`；
- manifest 内容就是 `ciArtifacts` 索引对象；
- `manifestFile`、`manifestPortablePath`、`manifestWritten` 记录 manifest 自身路径和写入状态；
- `files/fileCount/totalBytes` 仍只统计 summary JSON 和 Markdown 两个消费 artifact，不把 manifest 自己算进去；
- `writtenFiles` 包含 summary、Markdown 和 manifest 三个实际写出的路径。

这样即使 stdout 只输出 compact summary，CI 后续步骤也能从 artifact 目录读取完整索引。

## 2026-06-28 CI artifact manifest source metadata 补充

`ci-artifacts.json` 可以独立索引 artifact 文件，但如果它脱离完整 gate stdout，仍需要说明这份 manifest 来自哪次
gate。本轮在 `ciArtifacts` 中新增 gate 来源字段：

- `generatedAt`：沿用完整 gate result 的生成时间；
- `gateKind`：例如 `storage_readiness_monitor_status_gate`；
- `gateOk`：完整 gate 的 `ok` 布尔值。

这些字段会写入默认完整 JSON 和 `ci-artifacts.json` manifest。这样后续步骤只拿到 manifest 文件时，也能判断
它来自哪个 gate、何时生成、gate 本身是否通过。

## 2026-06-28 CI artifact manifest readiness summary 补充

`gateOk` 只能说明 monitor/status gate 自身是否运行成功；在 observation 模式下，gate 可以 `ok: true`，
但 readiness 仍然 blocked。为了让 `ci-artifacts.json` 脱离 stdout 后也能表达发布状态，本轮新增：

- `promotionMode`：来自 `ciSummary.mode`；
- `promotionReady`：来自 `ciSummary.ready`；
- `promotionStatus`：来自 `ciSummary.status`；
- `promotionReasonCodes`：来自 `ciSummary.reasonCodes`。

这些字段和 compact `ciSummary` 同源，不新增判定逻辑。后续 CI 只读 manifest 时，也能区分“gate 正常运行”
和“发布仍被 readiness blocker 阻塞”。

## 2026-06-28 CI artifact manifest next action 补充

manifest 已经能表达 readiness 是否 blocked，但 CI 后续步骤通常还要知道下一步该配什么。为了让
`ci-artifacts.json` 只读也能生成行动提示，本轮继续从 `ciSummary` 派生：

- `promotionNextActionCode`；
- `promotionNextActionConfigured`；
- `remediationBlockedActionCodes`；
- `remediationConfiguredActionCodes`；
- `remediationMissingEnvVarCount`。

这些字段不改变发布判定，只是把 compact summary 的下一步动作和 remediation queue 摘要同步到 manifest。
这样后续面板可以只读 manifest 就渲染“下一步配置 Windchill URL，当前缺 13 个 env var”。

## 2026-06-28 CI artifact manifest text summary 补充

manifest 已经有 readiness 状态、reason codes 和 next action，但面板标题仍然需要人读摘要。本轮把
`ciSummary` 的两行文本也同步到 `ciArtifacts`：

- `promotionHeadline`：来自 `ciSummary.headline`；
- `promotionDetail`：来自 `ciSummary.detail`。

这两个字段和 stdout compact summary 同源，不重新拼文本。后续 CI 或发布面板只读 `ci-artifacts.json`，
也能直接渲染一行标题和一行详情。

## 2026-06-28 CI artifact directory metadata 补充

manifest 已经列出每个文件路径，但发布面板如果要显示或上传整个 artifact 目录，仍要从文件路径反推根目录。
本轮在 `ciArtifacts` 中新增：

- `artifactDir`：调用方传入的 artifact 根目录；
- `artifactPortableDir`：slash 归一后的展示路径；
- 没有使用 `--ci-artifact-dir`、只传显式文件路径时，两者为空。

这样后续步骤可以直接按目录处理 artifact bundle，不必扫描 `files[*].path` 推断父目录。

## 2026-06-28 CI artifact top-level portable files 补充

typed `files[*]` 已经有 `portablePath`，但面板如果只想拿 summary/markdown 的展示路径，还需要先按 kind 查找。
本轮在 `ciArtifacts` 顶层补充：

- `summaryPortableFile`；
- `markdownPortableFile`；
- 既有 `manifestPortablePath` 保持不变。

这三个顶层字段让调用方可以直接渲染 summary JSON、Markdown 和 manifest 的跨平台路径；实际本机读写仍使用
`summaryFile`、`markdownFile`、`manifestFile`。

# 平台存储 Runtime Evidence - 2026-06-27

日期：2026-06-27

本文件补充 6 月 27 日存储收口后的运行时证据。它不把当前状态描述成
“整体存储优化完成”，而是明确区分：

- 已经由现有 worker、dispatcher、store、service、route 测试证明的运行时闭环；
- 仍然只属于架构/单元证据、还没有真实长跑或外部系统证据覆盖的部分。

## 本次验证结论

当前仓库已经具备一组比单纯 contract test 更接近运行时的证据：

- materialization worker 可以 claim queued job、执行 handler、写 terminal status；
- projection materialization 必须返回 DatasetKernel write projection，否则会失败；
- worker handler 返回的 write projection 可以发布到 DatasetKernel projection ledger；
- active view、publish receipt、kernel read diagnostic 会随 materialization 结果返回；
- worker lease 被其他 worker 抢占后，不会写 terminal success，也不会发布 stale projection；
- DatasetKernel repair dispatch 可以把 repair intent 转成 deterministic
  materialization job；
- repair dispatch execution receipt 会写入 repair receipt inventory；
- governance 和 ledger 类 repair intent 会留在 manual review lane；
- Data Connection source mirror worker 可以通过 projection worker service drain due
  checkpoints；
- source mirror store 会记录 worker-owned run、current mirror state、durable history、
  schema governance review 和 operator summary；
- connector service 可以把 non-dry-run sync artifacts 投影到 source mirrors 和
  mirrored dataset rows；
- failed source mirror checkpoint 可以进入 `replay_required`，随后由 checkpoint drain
  source mirror projection worker batch，或 `/api/runtime/projections/drain` runtime route
  以 non-dry-run connector sync 重放，并恢复为 ready checkpoint；
- `/api/runtime/projections/scheduler/run` 可以通过 projection scheduler 唤醒同一
  source mirror replay worker，并恢复 ready checkpoint；
- projection scheduler `start()` 后的 timer tick 可以自动调用同一 worker service
  drain，并恢复 ready checkpoint；
- Data Connection route 层覆盖 source mirror checkpoint 查询和 drain 入口。
- persistence runtime route 层现在覆盖 DatasetKernel repair dispatch 成功入队，以及
  materialization worker run 成功发布 DatasetKernel projection evidence。
- `npm run storage:runtime-harness` 现在可以用脚本化命令启动内存 persistence route，
  执行 dispatch -> worker run -> ledger/active-view/readback inventory，并输出 JSON
  证据摘要。
- Control Panel Persistence repair queue 的 happy-dom 测试现在验证 dispatch 响应会
  刷新到页面，显示 queued dispatch、dispatch action count、repair receipt 和
  materialization queued receipt count。

这说明 6 月 27 日收口后的系统已经不只是“类型和契约上看起来正确”。至少在
内存 persistence、Postgres materialization persistence 单元层、connector service
和 route test 层，关键运行时动作可以串起来。

## 已验证的运行时路径

### 1. Materialization Worker

覆盖文件：

```text
apps/api/src/core/persistence/platform_materialization_worker.test.ts
apps/api/src/core/persistence/postgres/tests/platform_persistence_postgres_materializations.test.ts
```

验证内容：

- queued materialization job 可以被 worker claim；
- non-projection job 可以运行 handler 并写入 succeeded terminal status；
- projection job 如果没有返回 DatasetKernel write projection，会失败而不是假装成功；
- projection job 返回 write projection 时，会写入 DatasetKernel projection ledger；
- publish receipt 会记录 provider、transaction、ledger transaction、row event count；
- active view 会与 projection transaction 对齐；
- kernel read diagnostic 会返回 `ready` 和 `serve_current_view`；
- worker tenant 隔离有效；
- handler 已经由 service layer 预发布 projection 时，worker 返回
  `already_published` receipt；
- unsupported job kind 会失败；
- lease lost 后不会写成功状态；
- lease lost 后不会发布 stale DatasetKernel projection；
- Postgres materialization persistence 覆盖 bulk upsert、skip-locked lease claim、
  running lease 匹配后 complete。

这条路径证明：materialization worker 已经具备最小运行时语义，不再只是一个
队列表结构。

### 2. DatasetKernel Repair Dispatch

覆盖文件：

```text
apps/api/src/core/persistence/platform_dataset_kernel_repair_dispatcher.test.ts
apps/api/src/core/persistence/platform_dataset_kernel_repair_dispatcher_projection.test.ts
apps/api/src/core/persistence/platform_dataset_kernel_repair_dispatcher_ledger.test.ts
```

验证内容：

- `refresh_materialization` repair intent 会排成 deterministic materialization job；
- `repair_projection` repair intent 会排成 provider rebuild job；
- dispatch plan 会记录 queued count、manual review count、status/action counts；
- dispatch execution receipt 会记录 materialization queued 和 manual review 结果；
- repair receipt inventory 可以读回 dispatch execution 的事实；
- governance repair intent 不会自动入队，而是进入 schema/lineage review lane；
- ledger repair intent 会进入 projection-ledger review lane。

这条路径证明：DatasetKernel read-plan repair intent 已经能变成可审计的运行时
调度事实，并且区分可自动排队和需要人工 review 的 repair。

### 3. Projection Worker Service

覆盖文件：

```text
apps/api/src/core/persistence/platform_projection_workers.test.ts
apps/api/src/data_connection/sync/source_mirror_worker.test.ts
apps/api/src/data_connection/writeback/writeback_proposal_projection_worker.test.ts
```

验证内容：

- projection worker service 会持续 drain completed batches，直到 worker idle；
- 单个 worker failure 不会终止整个 drain；
- duplicate worker id 会被拒绝；
- Data Connection source mirror worker 会调用 Data Connection service drain due
  checkpoints；
- checkpoint drain 只有 blocked 结果时，projection drain loop 会停下；
- worker batch limit 会被 bounded；
- writeback proposal projection worker 同样覆盖 drain、blocked stop 和 bounded limit。

这条路径证明：worker service 层已经有调度循环、失败隔离和 batch bound，而不是
单次函数调用。

### 4. Data Connection Source Mirror And Sync

覆盖文件：

```text
apps/api/src/data_connection/storage/source_mirror_store.test.ts
apps/api/src/data_connection/connectors/service.test.ts
apps/api/src/routes/data_connection.test.ts
```

验证内容：

- worker-owned source mirror runs 会写成 current state 和 durable history；
- failed/canceled mirror state 不会隐藏 terminal history；
- schema governance change 会写成 durable snapshot 和 review；
- current mirrors 与 run history 可以按 operational dimensions 过滤；
- mirror lag 和 run counters 可以形成 operator summary；
- connector service 会把 non-dry-run sync artifacts 投影到 source mirrors 和
  mirrored dataset rows；
- failed Windchill source mirror run 会派生 `replay_required` checkpoint，并保留
  `replayFromCheckpoint` / replay reason；
- `drainSourceMirrorCheckpoints` 会用 replay checkpoint scope 重新执行 non-dry-run
  connector sync；
- source mirror projection worker batch 会调用真实 connector-backed Data Connection
  service，对同一类 replay checkpoint 执行 drain，并把 checkpoint 恢复为 ready；
- `/api/runtime/projections/drain` route 可以注册同一 source mirror projection worker，
  通过 HTTP drain 触发 replay recovery，并在 route response 中返回 completed worker
  batch 和 transaction count；
- `/api/runtime/projections/scheduler/run` route 可以通过 projection scheduler 的
  `runOnce()` 调用同一 worker service drain，并返回 completed scheduler run、drain
  summary 和 ready governed dataset read；
- `npm run storage:source-mirror-replay-harness` 可以用脚本化命令启动临时
  projection scheduler route，执行 failed checkpoint replay，并再次运行 scheduler
  验证 `nextRunAt` 防止立即重复 connector 调用；
- scheduler `start()` + fake timer tick 已覆盖常驻调度器的自动 wakeup 形态：timer
  callback 会触发 drain、重新安排下一次 tick，并把 replay checkpoint 恢复为 ready；
- repeated timer tick 已覆盖稳定性：当 replay checkpoint 匹配 active sync schedule
  时，drain 成功后会把 checkpoint `nextRunAt` 推进到下一次 schedule 时间，第二次
  timer tick 不会立刻重复调用 connector；没有 sync schedule 的 ready checkpoint
  仍保留手工/即时 due 语义；
- replay drain 完成后，checkpoint 会恢复为 ready，`replayFromCheckpoint` 被清空，
  last successful run 指向重放后的 sync run；
- replay 后 mirrored rows 和 governed dataset kernel read 仍然可读，并返回 ready；
- multi-tracker Codebeamer fallback sync artifacts 会进入 mirrored dataset rows；
- project-scoped sync schedules 可以持久化和 drain；
- service 可以记录 worker-owned source mirror runs 并按 scope 隔离 current state；
- route 层覆盖 source mirror checkpoints 查询和 checkpoint drain endpoint。

这条路径证明：Data Connection 的 source sync 不是只有 UI 或 artifact 记录，已经
能形成 source mirror checkpoint、run、history、governance review 和 mirrored row
投影，并且已有 route、scheduler 和脚本化 replay recovery 证据。

### 5. Persistence Runtime Routes

覆盖文件：

```text
apps/api/src/routes/persistence_runtime_evidence.test.ts
apps/api/src/routes/persistence_dataset_kernel_repair_review_test_support.ts
```

验证内容：

- `/api/runtime/persistence/dataset-kernel/repairs/dispatch` 可以从 governed inventory
  读出 missing active view repair intent；
- repair dispatch route 会把该 intent 入队为 `global_search_rebuild`
  materialization job；
- route 返回的 dispatch plan 和 repair receipt inventory 都能看到
  materialization queued 结果；
- `/api/runtime/persistence/materializations/worker/run` 可以通过 HTTP 触发
  materialization worker；
- worker run route 会执行 `global_search_rebuild` handler；
- handler 返回的 DatasetKernel write projection 会发布 ledger entry、active view 和
  publish receipt；
- route response 会返回 `ready` / `serve_current_view` kernel read diagnostic。
- 组合测试会在同一 HTTP 测试会话中执行 dispatch -> queued job -> worker run ->
  DatasetKernel ledger/active view/read diagnostic/readback inventory，确认 worker 消费的
  jobId 和 `inputSnapshotId` 来自刚刚 dispatch 的 repair intent。

这条路径把前面 core 层 worker/dispatcher 证据推进到了 API 层成功路径，说明
Control Panel 或运维脚本调用的 HTTP 入口不是只有权限/错误路径测试。当前它已经
覆盖单进程测试内的端到端 repair materialization 闭环，但仍不是常驻 worker 或
长跑进程证据。

### 6. Scripted Storage Runtime Harness

覆盖文件：

```text
tools/storage/run_storage_runtime_harness.ts
package.json
```

验证内容：

- `npm run storage:runtime-harness` 会启动一个临时 HTTP persistence runtime；
- harness 先写入缺失 active view 的 Global Search DatasetKernel ledger projection；
- 然后通过 `/api/runtime/persistence/dataset-kernel/repairs/dispatch` 触发 repair
  dispatch；
- dispatch response 必须返回 202、`queuedCount=1`、`receiptCount=1` 和
  `materializationQueuedCount=1`；
- harness 再通过 `/api/runtime/persistence/materializations/worker/run` 触发
  materialization worker；
- worker 必须发布 repaired DatasetKernel projection，并返回
  `ready` / `serve_current_view`；
- harness 会第二次调用同一 materialization worker route，确认没有 queued job 时
  返回 `empty`，且不会新增 ledger/active-view 变化；
- readback 必须看到两条 projection ledger transaction：缺 active view 的原始
  transaction 和修复后的 transaction；
- active view 必须指向修复后的 transaction。

这条路径把 route-level runtime evidence 从 test runner 推进成了可由运维或开发者
重复执行的脚本化命令。它仍使用 memory persistence 和临时进程，不等价于真实常驻
worker 长跑，但比纯单元测试更接近“运行一遍真实 runtime route 链路”的证据。

### 7. Project Resource File Blob/Compaction Harness

覆盖文件：

```text
tools/storage/run_storage_project_resource_file_harness.ts
package.json
apps/api/src/platform/projects/platform_projects_helpers.ts
apps/api/src/platform/projects/platform_projects_storage.test.ts
apps/api/src/platform/projects/platform_project_resource_file_materialization.ts
apps/api/src/platform/projects/platform_project_resource_file_materialization.test.ts
apps/api/src/core/persistence/platform_blob_store.ts
tools/storage/run_storage_object_store_harness.ts
tools/storage/run_storage_project_resource_object_store_harness.ts
tools/storage/run_storage_object_store_harness.test.mjs
apps/api/src/core/persistence/platform_materialization_worker.ts
apps/api/src/core/persistence/platform_materialization_persistence.ts
tools/database/run_foundry_platform_db_maintenance.mjs
tools/database/run_foundry_platform_db_maintenance.test.mjs
```

验证内容：

- `npm run storage:project-resource-file-harness` 会创建临时 app root 和 memory
  persistence；
- harness 通过真实 project service 创建上传型 project resource；
- 上传后的用户响应 metadata 不包含 file content；
- persistence 内部 file row 使用 `storage.kind=blob-ref`，`blobRef` 指向
  `local://platform-blobs/foundry-platform/project-resource-files-<scopeDigest>/...`，metadata
  backend 为 `local-fs`；
- service `readResourceFile` 可以通过 blob-ref 读回 1 MiB deterministic payload；
- service `streamResourceFile` 可以通过同一 blob-ref 走 local blob store stream
  多 chunk 流式读回同一 1 MiB payload，且返回的 file metadata 仍不携带 content；
- harness 把 `project_resource_compaction` job 放入 materialization queue，并通过
  project resource file compaction handler 跑 materialization worker；
- worker 返回 completed/succeeded，DatasetKernel read diagnostic 为
  `ready` / `serve_current_view`；
- readback 中能看到上传 snapshot 和 compact transaction 两条
  `project_resource_files` ledger entries；
- active view 指向 compact transaction；
- 第二次 materialization worker run 返回 `empty`。
- harness 随后归档同一 project resource，触发 `project-resource-files.delete`
  projection，archive response 的 active view file count 为 0；
- 归档后 `listResourceFiles`、`readResourceFile` 和 `streamResourceFile` 都被
  `resource archived` 阻断；
- DatasetKernel active view 在归档后指向 delete transaction，file count 为 0。
- `cleanupProjectResourceFileOrphanBlobs(...)` 现在提供可复用的 project helper 接缝：
  扫描 tenant/project/resource scoped collection 下的 local blobs，分页读取当前
  active file manifests，收集仍被引用的 blobRefs，再识别 orphan candidates 并执行
  physical delete；
- 新增 `project_resource_blob_cleanup` materialization kind 和 worker handler。它是非
  DatasetKernel maintenance job：通过 materialization lease/terminal job 机制执行
  orphan cleanup，把 scanned/active/orphan/deleted/remaining 写入 job diagnostics，
  不发布 DatasetKernel projection；
- harness 在确认 delete active view 收敛后 enqueue `project_resource_blob_cleanup` job，
  由 materialization worker 执行 cleanup，识别 1 个 orphan candidate，删除 1 个 blob，
  删除后 `blobStore.read` 返回 `ENOENT`，再次扫描 remaining blobs 为 0；
- focused storage test 覆盖 active manifest 存在时 cleanup 不删除 blob，归档删除 manifest
  后 cleanup 才删除 orphan blob。
- blob cleanup isolation 现在有 focused test 和脚本化 harness 证据：tenant A/project A
  的 archived resource cleanup 只扫描 scoped collection 并删除 A 的 orphan blob；
  tenant B/project B 的 active blob 保持可读，B 的 resource file read 仍返回内容，B 的
  scoped collection 仍保留 1 个 blob。
- blob store 访问现在经过统一 `createPlatformBlobStore(...)` backend 工厂。当前验证的
  backend 仍是 `local-fs`；runtime 现在可通过 `PLATFORM_BLOB_BACKEND` 传播
  `local-fs`/`s3`/`oss` 选择；S3-compatible adapter contract 已覆盖
  write/read/stream/list/delete，缺 bucket 时会明确失败，避免把未配置的真实对象存储
  endpoint 误写成已完成。
- `npm run storage:object-store-harness` 现在提供真实 S3/OSS endpoint smoke 入口。当前
  本地默认 `PLATFORM_BLOB_BACKEND=local-fs` 时输出 skipped；如果设置
  `PLATFORM_BLOB_BACKEND=s3|oss` 和对应 `PLATFORM_BLOB_S3_*` / `PLATFORM_BLOB_OSS_*`
  bucket、endpoint、prefix、region、凭据，它会执行
  write/read/stream/list/delete/cleanup。payload 默认 1 MiB，可通过
  `PLATFORM_STORAGE_OBJECT_STORE_HARNESS_BYTES` 调整，默认上限 64 MiB。真实执行路径会输出
  write/headObject/read/stream/list/delete timings 和 bytesPerSecond，并校验真实对象
  metadata 中的 `sha256`、`sizeBytes`、`storageArea` 和 harness 标记。
- `npm run storage:project-resource-object-store-harness` 则把同一对象存储 backend 接到
  Project Resource file 生命周期：配置真实 bucket 后，它会走真实 project service 的
  file resource create/read/stream/archive，再由 `project_resource_blob_cleanup` worker
  删除对象；本地未配置真实 bucket 时同样输出 skipped。payload 同样默认 1 MiB，并复用
  `PLATFORM_STORAGE_OBJECT_STORE_HARNESS_BYTES`。真实执行路径会输出 create/headObject/
  read/stream/archive/cleanup timings 和 bytesPerSecond，并校验真实对象 metadata 中的
  `sha256`、`sizeBytes`、`storageArea`、`projectId`、`resourceId`、`fileId`。
- `npm run storage:object-store-harness:test` 固化对象存储 harness 行为：无 bucket 时
  blob-level 和 Project Resource 产品路径 harness 都 clean skipped；`--require-config`
  会 code 1；payload 超过默认 64 MiB 上限时输出 JSON error；series harness 的 skipped、
  `--require-config` 和 iteration 上限错误也已覆盖。
- `npm run storage:object-store-series-harness` 复用单轮 harness 执行多轮对象存储 evidence：
  默认 3 轮，`--iterations` / `PLATFORM_STORAGE_OBJECT_STORE_SERIES_ITERATIONS` 可调，
  `--target blob|project-resource|both` 可选择 blob-level、Project Resource 产品路径或两者
  一起跑；真实 endpoint 下每轮都会继承 HeadObject metadata 校验和 cleanup 断言，并输出
  completedIterations、totalBytes 和平均 write/read/stream bytesPerSecond。默认 artifacts
  写入 `artifacts/storage-object-store-series`，包括 timestamped report、`series-latest.json`
  和 `series-index.jsonl`；现在还会写 `series-start.json` 和 `series-progress.jsonl`。
  start artifact 固定记录 startedAt、requestedIterations、intervalMs 和 targets；progress JSONL
  逐行记录 `series_started`、`target_started`、`iteration_started`、`iteration_completed`、
  `iteration_skipped`、`iteration_failed` 和 `target_finished`，因此真实 bucket 长跑失败或中断后
  仍能保留已执行到哪一轮、哪一 target 失败、child harness 返回了什么 JSON 的证据。
  可控失败路径现在也会写 `ok:false` 的 timestamped report、`series-latest.json` 和
  `series-index.jsonl`，保留 startedAt、finishedAt、requestedIterations、completedIterations、
  requestedTargets、error 和 artifact paths；因此 `--require-config` 或真实 endpoint 失败后，
  status/运维侧仍有可读取的失败 report，而不是只依赖终端输出。
  start/progress artifact 现在还携带非敏感 `runPlan`，记录 backend、bucketConfigured、
  endpointConfigured、outputDir、payloadBytes 和 requireConfig，不记录 access key 或 secret；
  这让后续真实 bucket evidence 可以说明运行是按哪组非敏感配置启动的。
  `--output-dir` / `PLATFORM_STORAGE_OBJECT_STORE_SERIES_OUTPUT_DIR` 可把 evidence 指到 CI 或临时目录。
- `npm run storage:object-store-series:status` 读取 `series-latest.json`，默认只汇总 latest；
  加 `--profile real-bucket` 可展开真实 bucket gate 的默认要求：both target、至少 1 个
  completed iteration、totalBytes > 0、S3/OSS backend evidence、cleanup、iteration integrity、
  HeadObject metadata、unique object evidence，以及 start/progress artifact evidence。
  real-bucket profile 现在会要求 `series-start.json` 和 `series-progress.jsonl` 存在，并验证
  start artifact 的 startedAt/requestedIterations/targets 与 latest 对齐，progress artifact
  覆盖 series/target/iteration start、iteration completed/skipped、target finished，且不含
  `iteration_failed`；start/progress 中的 runPlan 必须一致，且 runPlan.outputDir 必须等于
  本次 status 检查的 outputDir；real-bucket profile 还要求 runPlan.backend 属于 `s3|oss`、
  bucketConfigured 为 true、requireConfig 为 true，避免把 local-fs 或未强制配置的 series
  误收成真实对象存储 evidence；对于已完成的非 skipped target，progress 中的
  `iteration_completed` 行数必须等于 latest 的 completedIterations，并且每个 completed
  iteration 的 iteration/blobRef/sha256/payloadBytes 必须与 latest report 中对应 iteration 对齐；
  target_finished 事件也必须与 latest target summary 对齐，包括 completedIterations、
  skipped 状态、skipped reason 或 totalBytes；
  同时要求 latest 指向的 timestamped report artifact 可读，并要求
  `series-index.jsonl` 中存在指向该 report 的索引行，且 startedAt、completedIterations、
  totalBytes 与 latest 对齐。手工加 `--strict` 后也可按
  `--require-target blob|project-resource|both`、
  `--min-completed-iterations`、`--min-completed-iterations-per-target`、`--min-total-bytes`
  和 `--require-finished-within-ms`，以及 `--min-write-bytes-per-second`、
  `--min-read-bytes-per-second`、`--min-stream-bytes-per-second`、`--require-backend s3|oss|s3,oss`、
  `--require-cleanup`、`--require-iteration-integrity`、`--require-object-metadata`、
  `--require-unique-objects`、`--require-progress-artifacts`、`--require-object-store-run-plan`、
  `--require-artifact-index`
  把 artifact 变成 CI/运维验收 gate。本地 skipped evidence 必须显式加 `--allow-skipped` 才能
  在 strict 下通过，避免把未配置真实 bucket 的 skipped report 误判为真实通过；真实 bucket gate
  应开启 `--require-backend`，要求每轮 backend、bucket 和 blobRef scheme 证明实际来自 S3/OSS；
  应开启 `--require-cleanup`，要求 blob target 证明 delete/second-delete/list cleanup，Project
  Resource target 证明 cleanup worker succeeded 且 remaining blobs 为 0；也应开启
  `--require-iteration-integrity`，要求每轮保留 payloadBytes、blobRef、sha256 和 HeadObject
  evidence；并开启 `--require-object-metadata`，要求 HeadObject metadata 的 sha256/sizeBytes/
  storageArea 与 payload 对齐，Project Resource target 还要 projectId/resourceId/fileId 与资源证据一致；
  多轮真实 bucket gate 还应开启 `--require-unique-objects`，要求每轮 blobRef 和 sha256 都唯一。
- `npm run storage:object-store-real-bucket-gate` 是单命令真实 bucket gate：先用
  preflight 校验 `PLATFORM_BLOB_BACKEND=s3|oss` 和对应 bucket，再用
  `--target both --require-config` 跑 series harness，最后用 `--profile real-bucket --strict`
  验收 latest artifact；本机没有真实 bucket 时会在 preflight 阶段结构化失败，
  并输出 backend/bucket/endpoint/prefix/region/forcePathStyle/credentialsMode 的非敏感摘要，
  以及 access key 和 secret 是否已配置的布尔值，不输出密钥值，不会把 local-fs skipped 证据收成真实 endpoint pass；
  真正执行写/读/流式读/删除对象的 gate 必须显式传 `--yes`；未传时会停在 confirmation
  阶段，避免误触发真实 bucket 写删。加 `--preflight-only` 时只做配置预检，不启动 series harness 或写删对象；显式凭据必须同时配置
  access key 和 secret，只配其中一个会以 `credentials_incomplete` 在 preflight 阶段失败；
  自定义 endpoint 未开启 force path-style 时会输出 `endpoint_without_path_style` warning，
  提醒 S3-compatible endpoint 常见配置坑，但不阻断 preflight；加 `--fail-on-warnings` 时
  warning 也会让 preflight 以 code 1 失败，适合 CI 严格模式。
- `npm run storage:object-store-real-bucket-preflight` 固化了只预检入口，等价于
  `node tools/storage/run_storage_object_store_real_bucket_gate.mjs --preflight-only --fail-on-warnings`；
  它只检查真实 S3/OSS bucket 配置，不启动 series harness，也不写删对象，适合部署前和 CI 先拦截
  bucket、凭据完整性、endpoint/path-style 等配置风险。
- `db:maintenance:run` 现在新增
  `--enqueue-project-resource-blob-cleanups` 入口，可以把 storage diagnostics 中的
  project-resource file candidates 规划为 `project_resource_blob_cleanup` jobs；
- maintenance enqueue 使用 tenant-scoped `set_config(...)`、queued/running 去重和
  dry-run summary finding：未显式开启时报告
  `project_resource_blob_cleanup_enqueue_available`，开启但未 `--yes` 时报告
  `project_resource_blob_cleanup_enqueue_dry_run`。

这条路径把“大文件/对象存储 backed artifact”缺口推进到了本地 blob-ref、1 MiB
多 chunk streaming read、project-resource-file compaction materialization 和归档删除
active-view 收敛加 materialization-worker-backed scoped local blob orphan cleanup job 级别。
它仍不是真实 S3/OSS 或超大文件长跑；后台维护排队入口已经存在，但还不是
cron/systemd/常驻进程级定时 scheduler 证据；
但已经证明文件内容不进入 metadata response，blob-ref 可读可流式读取，compaction
可以落到 DatasetKernel projection/active view，归档后 read/stream surface 会被阻断且
DatasetKernel active view 会收敛到 file count 0，scoped local blob 可以被物理清理，
并且目标 resource cleanup 不会误删其他租户/项目的 active blob。

### 8. Control Panel Repair Queue Refresh

覆盖文件：

```text
apps/foundry-web/src/features/control-panel/panels/PersistencePanel.test.tsx
apps/foundry-web/src/features/control-panel/panels/PersistencePanelModel.test.ts
```

验证内容：

- Persistence panel 会加载默认 DatasetKernel repair namespace；
- operator 输入新 namespace 后，refresh 请求会带上 URL-encoded namespace；
- 点击 `Dispatch repairs` 会向
  `/api/runtime/persistence/dataset-kernel/repairs/dispatch` 发送 namespace、limits 和
  repair receipt limit；
- dispatch route response 返回 queued dispatch 后，页面会刷新显示
  `Repair dispatches1`、`Queued dispatches1` 和 `refresh_materialization: 1`；
- 同一 dispatch response 中的 receipt inventory 会被 Control Panel 显示为
  `Repair receipts1` 和 `Materialization queued receipts1`；
- external-owner handoff 仍然会发送 review id、external owner、pending status 和
  control-panel evidence。
- 后续 inventory refresh 返回无待办状态时，页面会收敛到 `Repair dispatches0`、
  `Queued dispatches0`、`Repair receipts1`、`Materialization queued receipts1` 和
  `No repair reviews`，证明 operator 视图不会卡在旧的 dispatch plan 状态，并能
  吸收 worker 完成后仍保留的 receipt/readback 级汇总。

这条路径证明：Control Panel 不只是能调用 repair dispatch；它也能把 dispatch 后
返回的 repair queue、receipt 和 materialization queued receipt 状态重新投影到 operator
可见界面，并能通过后续刷新收敛到无待办状态。

继续把这条 operator workflow 固定成可重复执行的 storage gate：
`storage:operator-repair-ui:test` 只运行 PersistencePanel model 与 UI smoke，不需要跑完整
foundry frontend suite。它覆盖 namespace path encoding、repair summary model、operator
dispatch POST、receipt/materialization queued receipt 回显、external-owner handoff POST 和
后续 refresh 收敛。它仍是 happy-dom/model 级证据，不等于真实浏览器、真实后端常驻 worker
与真实数据的端到端长链路。

验证命令：
```powershell
npm run storage:operator-repair-ui:test
```

结果：
```text
Test Files 2 passed
Tests 4 passed
duration_ms 3960
```

## 本次运行命令

### Worker/Dispatcher/Store Runtime Focus

```powershell
npx tsx --test apps/api/src/core/persistence/platform_materialization_worker.test.ts apps/api/src/core/persistence/platform_dataset_kernel_repair_dispatcher.test.ts apps/api/src/core/persistence/platform_dataset_kernel_repair_dispatcher_projection.test.ts apps/api/src/core/persistence/platform_dataset_kernel_repair_dispatcher_ledger.test.ts apps/api/src/core/persistence/platform_projection_workers.test.ts apps/api/src/core/persistence/postgres/tests/platform_persistence_postgres_materializations.test.ts apps/api/src/data_connection/sync/source_mirror_worker.test.ts apps/api/src/data_connection/storage/source_mirror_store.test.ts apps/api/src/data_connection/writeback/writeback_proposal_projection_worker.test.ts
```

结果：

```text
tests 30
suites 9
pass 30
fail 0
duration_ms 1215.7366
```

### Data Connection Service/Route Runtime Focus

```powershell
npx tsx --test apps/api/src/data_connection/connectors/service.test.ts apps/api/src/routes/data_connection.test.ts
```

结果：

```text
tests 26
suites 2
pass 26
fail 0
duration_ms 2463.394
```

Replay-focused rerun after adding source mirror checkpoint recovery, worker
batch recovery, runtime projection drain route recovery, and scheduler run
recovery plus scheduler timer tick recovery:

```powershell
npx tsx --test apps/api/src/routes/projections_runtime_evidence.test.ts apps/api/src/core/persistence/platform_projection_scheduler.test.ts apps/api/src/data_connection/connectors/service.test.ts apps/api/src/data_connection/sync/source_mirror_worker.test.ts apps/api/src/data_connection/storage/source_mirror_store.test.ts apps/api/src/routes/data_connection.test.ts
npm --prefix apps/api run typecheck
git diff --check
```

结果：

```text
tests 42
suites 6
pass 42
fail 0
api typecheck: pass
git diff --check: pass
```

### Scripted Source Mirror Replay Harness

```powershell
npm run storage:source-mirror-replay-harness
```

结果：

```json
{
  "ok": true,
  "kind": "storage_source_mirror_replay_harness",
  "scheduler": {
    "firstRun": {
      "status": 200,
      "completed": 1,
      "transactions": 1
    },
    "secondRun": {
      "status": 200,
      "completed": 0,
      "empty": 1,
      "transactions": 0
    }
  },
  "connector": {
    "calls": 1,
    "dryRun": false,
    "objectRefs": [
      "entityset:ProdMgmt/Parts"
    ]
  },
  "checkpoint": {
    "ready": 1,
    "replayRequired": 0,
    "lastSuccessfulRunId": "windchill-run-live-shape",
    "nextRunAt": "2026-06-22T00:07:00.000Z"
  },
  "readback": {
    "governedDatasetKernelReadStatus": "ready",
    "governedDatasetRecommendedAction": "serve_current_view",
    "mirroredRowsActive": 1
  }
}
```

### Source Mirror Replay Server Harness

```powershell
npm run storage:source-mirror-replay-server-harness
```

结果：

```json
{
  "ok": true,
  "kind": "storage_source_mirror_replay_server_harness",
  "server": {
    "route": "/api/runtime/projections/scheduler",
    "fastifyApp": true,
    "routeRegistry": true,
    "authenticatedAdminSchedulerStatus": true
  },
  "lifecycle": {
    "projectionStarted": true,
    "materializationWorkerStarted": false,
    "agentJobStarted": false,
    "simulationPendingRecoveryStarted": false
  },
  "schedulerAfterStart": {
    "scheduler": {
      "started": true,
      "intervalMs": 1000,
      "maxBatchesPerWorker": 1,
      "ticks": 0,
      "failures": 0
    }
  },
  "firstReplayTick": {
    "scheduler": {
      "ticks": 1,
      "failures": 0
    },
    "calls": 1,
    "checkpointReady": 1,
    "replayRequired": 0,
    "nextRunAt": "2026-06-22T00:07:00.000Z",
    "governedDatasetKernelReadStatus": "ready",
    "mirroredRowsActive": 1
  },
  "firstIdleTick": {
    "scheduler": {
      "ticks": 2,
      "failures": 0
    },
    "calls": 1
  },
  "secondIdleTick": {
    "scheduler": {
      "ticks": 3,
      "failures": 0
    },
    "calls": 1,
    "nextRunAt": "2026-06-22T00:07:00.000Z"
  },
  "finalIdleTick": {
    "scheduler": {
      "ticks": 4,
      "failures": 0
    },
    "calls": 1,
    "nextRunAt": "2026-06-22T00:07:00.000Z"
  },
  "connector": {
    "calls": 1,
    "dryRun": false,
    "objectRefs": [
      "entityset:ProdMgmt/Parts"
    ]
  },
  "scheduler": {
    "ticks": 4,
    "failures": 0,
    "startedAfterStop": false
  }
}
```

这条 harness 使用真实 Fastify `createApp`、真实 `createPlatformApiRouter`、platform-admin
权限下的 `/api/runtime/projections/scheduler` status route、projection scheduler lifecycle
和 1000ms live timer。它不调用 `/api/runtime/projections/scheduler/run` 手动触发重放，而是让
server 生命周期里的 scheduler 自己醒来：第一个 tick 把 failed source mirror checkpoint
重放为 non-dry-run connector sync，checkpoint 回到 ready，governed dataset read 为 ready，
mirrored rows active 为 1；随后的三个 idle ticks 保持 connector calls 为 1，并保留
`nextRunAt=2026-06-22T00:07:00.000Z`，证明同一进程生命周期内 scheduled `nextRunAt`
防重复调用 connector 生效。它仍然使用测试 adapter 和 memory persistence，不等价于真实外部
Windchill 长跑。

继续把 source mirror replay server harness 补成可复验 artifact 输出：
`run_storage_source_mirror_replay_server_harness.ts` 现在支持 `--output-dir`，并写出
timestamped report、`server-latest.json` 和 `server-index.jsonl`。index row 会记录
connectorCalls、firstReplayCheckpointReady、firstReplayReplayRequired、firstReplaySchedulerTicks、
schedulerTicks 和 schedulerFailures，方便后续做 repeat/status gate。

复跑命令：
```powershell
npx tsx tools/storage/run_storage_source_mirror_replay_server_harness.ts --output-dir C:\WINDOWS\TEMP\foundry-source-mirror-replay-server-1867445995
```

结果：
```text
storage:source-mirror-replay-server-harness artifacts: pass
outputDir: C:\WINDOWS\TEMP\foundry-source-mirror-replay-server-1867445995
reportPath: C:\WINDOWS\TEMP\foundry-source-mirror-replay-server-1867445995\storage-source-mirror-replay-server-2026-06-27T20-30-22-232Z.json
latestPath: C:\WINDOWS\TEMP\foundry-source-mirror-replay-server-1867445995\server-latest.json
indexPath: C:\WINDOWS\TEMP\foundry-source-mirror-replay-server-1867445995\server-index.jsonl
connector.calls: 1
connector.dryRun: false
firstReplayTick.checkpointReady: 1
firstReplayTick.replayRequired: 0
firstReplayTick.mirroredRowsActive: 1
firstReplayTick.governedDatasetKernelReadStatus: ready
finalIdleTick.calls: 1
scheduler.ticks: 4
scheduler.failures: 0
```

落盘 index row：
```json
{"kind":"storage_source_mirror_replay_server_index","generatedAt":"2026-06-27T20:29:13.661Z","reportPath":"C:\\WINDOWS\\TEMP\\foundry-source-mirror-replay-server-1698919048\\storage-source-mirror-replay-server-2026-06-27T20-29-13-661Z.json","ok":true,"connectorCalls":1,"firstReplayCheckpointReady":1,"firstReplayReplayRequired":0,"firstReplaySchedulerTicks":1,"schedulerTicks":4,"schedulerFailures":0}
```

同时把 connector request union 的 `dryRun/objectRefs` 访问改成 shape-checked helper，避免直接假设
connector request 一定是 sync 分支。一次裸 `tsc` 尝试未作为有效验证采用，因为该命令没有加载项目
path alias，失败主要是大量 `#shared/*` alias resolution error；本轮有效验证以 `npx tsx`
harness 真实运行和 artifact 落盘为准。

继续补 source mirror replay server artifact status checker：
`storage:source-mirror-replay-server:status` 读取 `server-latest.json`，可用
`--require-artifact-index` strict 复验 timestamped report、latest report 和 `server-index.jsonl`
是否彼此对齐，同时检查真实 Fastify scheduler route、projection-only lifecycle、clean
`schedulerAfterStart`、first replay ready/readback、三个 idle tick 不重复 connector、
connector non-dry-run objectRef、final scheduler ticks/failures/stop state，以及可选
`--require-finished-within-ms` 新鲜度。`--min-index-rows` 和
`--min-distinct-index-report-paths` 会自动启用 artifact index verification。

验证命令：
```powershell
node --check tools/storage/check_storage_source_mirror_replay_server_status.mjs
node --check tools/storage/check_storage_source_mirror_replay_server_status.test.mjs
node --test tools/storage/check_storage_source_mirror_replay_server_status.test.mjs
npx tsx tools/storage/run_storage_source_mirror_replay_server_harness.ts --output-dir C:\WINDOWS\TEMP\foundry-source-mirror-replay-server-status-a9caa73eab4e446b937aafdd9646e1bc
node tools/storage/check_storage_source_mirror_replay_server_status.mjs --output-dir C:\WINDOWS\TEMP\foundry-source-mirror-replay-server-status-a9caa73eab4e446b937aafdd9646e1bc --strict --require-artifact-index --min-index-rows 1 --min-distinct-index-report-paths 1 --require-finished-within-ms 300000
```

结果：
```text
source mirror replay server status tests: 5 pass
real harness + status gate: pass
status.ok: true
status.findings: []
status.summary.server.route: /api/runtime/projections/scheduler
status.summary.lifecycle.projectionStarted: true
status.summary.lifecycle.materializationWorkerStarted: false
status.summary.firstReplayTick.calls: 1
status.summary.firstReplayTick.checkpointReady: 1
status.summary.firstReplayTick.replayRequired: 0
status.summary.firstReplayTick.mirroredRowsActive: 1
status.summary.firstReplayTick.governedDatasetKernelReadStatus: ready
status.summary.connector.calls: 1
status.summary.connector.dryRun: false
status.summary.connector.objectRefs: ["entityset:ProdMgmt/Parts"]
status.summary.scheduler.ticks: 4
status.summary.scheduler.failures: 0
status.summary.scheduler.startedAfterStop: false
status.summary.artifacts.verified: true
status.summary.artifacts.indexRows: 1
status.summary.artifacts.distinctIndexReportPaths: 1
```

继续补 source mirror replay server repeat gate：
`storage:source-mirror-replay-server-gate` 会在同一个 outputDir 重复运行 server harness，
最后调用 status checker 并把 `--min-index-rows <repeatCount>`、
`--min-distinct-index-report-paths <repeatCount>` 下沉给 status。gate 自己还会逐轮复验
server route、projection-only lifecycle、first replay ready/readback、final idle connector
dedup、connector non-dry-run objectRef 和 scheduler final state，避免只看最后一轮 latest report。

验证命令：
```powershell
node --check tools/storage/run_storage_source_mirror_replay_server_gate.mjs
node --check tools/storage/run_storage_source_mirror_replay_server_gate.test.mjs
npm run storage:source-mirror-replay-server-gate:test
npm run storage:source-mirror-replay-server-gate -- --repeat-count 2 --require-finished-within-ms 300000
```

结果：
```text
source mirror replay server gate tests: 5 pass
source mirror replay server gate repeat: pass
repeatCount: 2
repeatArtifacts.statusIndexRows: 2
repeatArtifacts.statusDistinctIndexReportPaths: 2
repeatArtifacts.latestHarnessReportMatched: true
repeatReplay.runCount: 2
repeatReplay.totalSchedulerTicks: 8
repeatReplay.totalConnectorCalls: 2
repeatReplay.findings: []
status.findings: []
```

继续把 source mirror replay server live-window 参数接入 harness/status/gate：server
harness 新增 `--min-live-duration-ms` 和 `--required-ticks`，会把 `liveWindow.startedAt`、
`finishedAt`、`durationMs`、`requiredTicks`、`minLiveDurationMs` 写入 latest/timestamped report，
并把 `durationMs` 写入 `server-index.jsonl`；status checker 新增 `--min-live-duration-ms`
并校验 durationMs 与 started/finished timestamp delta 一致，gate 会把 live-window 阈值同时传给
harness 和 status，并在 `repeatReplay` 中逐轮聚合 duration。

验证命令：
```powershell
npm run storage:source-mirror-replay-server:status:test
npm run storage:source-mirror-replay-server-gate:test
npm run storage:source-mirror-replay-server-gate -- --repeat-count 2 --required-ticks 5 --min-live-duration-ms 4500 --require-finished-within-ms 300000
```

结果：
```text
source mirror replay server status tests: 6 pass
source mirror replay server gate tests: 5 pass
source mirror replay server gate live-window repeat: pass
repeatCount: 2
repeatArtifacts.statusIndexRows: 2
repeatArtifacts.statusDistinctIndexReportPaths: 2
repeatReplay.totalDurationMs: 10301
repeatReplay.minDurationMs: 5144
repeatReplay.maxDurationMs: 5157
repeatReplay.totalSchedulerTicks: 10
repeatReplay.totalConnectorCalls: 2
repeatReplay.runs[0].durationMs: 5144
repeatReplay.runs[1].durationMs: 5157
repeatReplay.runs[0].scheduler.ticks: 5
repeatReplay.runs[1].scheduler.ticks: 5
status.summary.liveWindow.durationMs: 5157
status.summary.liveWindow.timestampDeltaMs: 5157
status.summary.liveWindow.requiredTicks: 5
status.summary.liveWindow.minLiveDurationMs: 4500
status.summary.scheduler.ticks: 5
status.findings: []
```

继续补真实外部 source sync 的 readiness gate：
`storage:source-mirror-external-preflight` 只读取显式 Windchill WRS 环境变量，不使用旧
Windchill smoke 脚本中的默认内网地址或默认账号，也不向外部系统发请求。它输出 redacted
target/publicEndpoint/healthEndpoint、apiRoot、domains、project scope、timeout 和
credential configured booleans；如果 username/password 只配了一个，会以
`credentials_incomplete` 失败；`--strict --fail-on-warnings` 可把缺 project scope 这类
warning 提升为失败。这个 gate 的目的不是证明外部 source 已经跑通，而是把“还缺真实外部
source 配置”变成可审计、不会泄露 secret 的前置证据。

验证命令：
```powershell
npm run storage:source-mirror-external-preflight:test
npm run storage:source-mirror-external-preflight
```

结果：
```text
source mirror external preflight tests: 5 pass
local preflight ok: false
baseUrlConfigured: false
credentialsMode: missing
projectCount: 0
findings: [base_url_missing, credentials_missing]
warnings: [project_scope_missing]
```

继续把 external preflight 补成可落盘、可复验 artifact：preflight 支持 `--output-dir`，
写出 timestamped report、`external-preflight-latest.json` 和
`external-preflight-index.jsonl`；`storage:source-mirror-external-preflight:status`
读取 latest report，可 strict 验证 artifact 自描述路径、timestamped report 与 latest
summary 一致、index tail 摘要、最小 index 行数/不同 reportPath 数、ready/project scope
门槛，并检查 report 中没有明显 secret material。

验证命令：
```powershell
npm run storage:source-mirror-external-preflight:test
npm run storage:source-mirror-external-preflight:status:test
npm run storage:source-mirror-external-preflight -- --output-dir C:\WINDOWS\TEMP\foundry-source-mirror-external-preflight-891bf1808fcd4db5a141971171a3afdc
npm run storage:source-mirror-external-preflight:status -- --output-dir C:\WINDOWS\TEMP\foundry-source-mirror-external-preflight-891bf1808fcd4db5a141971171a3afdc --strict --require-artifact-index --min-index-rows 1 --min-distinct-index-report-paths 1
```

结果：
```text
source mirror external preflight tests: 5 pass
source mirror external preflight status tests: 4 pass
local preflight ok: false
local preflight findings: [base_url_missing, credentials_missing]
local preflight warnings: [project_scope_missing]
status ok: true
status findings: []
status.summary.source.credentialsMode: missing
status.summary.source.projectCount: 0
status.summary.artifacts.verified: true
status.summary.artifacts.indexRows: 1
status.summary.artifacts.distinctIndexReportPaths: 1
```

继续补单命令 repeat gate：`storage:source-mirror-external-preflight-gate` 会在同一
outputDir 中重复运行 preflight，再用 status checker 验最终 latest/index append-log 语义；
gate 自己会聚合每轮 ready/not-ready/warning 状态。默认不要求 external source ready，因此
本机缺配置时仍可作为 readiness artifact gate 通过；如果 CI/部署环境要强制真实 source ready，
可以加 `--require-ready --min-project-count 1 --fail-on-warnings`。

验证命令：
```powershell
npm run storage:source-mirror-external-preflight-gate:test
npm run storage:source-mirror-external-preflight-gate -- --repeat-count 2
```

结果：
```text
source mirror external preflight gate tests: 5 pass
source mirror external preflight gate repeat: pass
repeatCount: 2
repeatArtifacts.statusIndexRows: 2
repeatArtifacts.statusDistinctIndexReportPaths: 2
repeatArtifacts.latestPreflightReportMatched: true
repeatReadiness.readyRuns: 0
repeatReadiness.notReadyRuns: 2
repeatReadiness.warningRuns: 2
repeatReadiness.findings: []
status.findings: []
status.summary.findings: [base_url_missing, credentials_missing]
status.summary.warnings: [project_scope_missing]
```

继续补当前环境 quick readiness 聚合：`storage:readiness:quick` 串起
source mirror external preflight repeat gate、object-store real bucket preflight 和
operator repair UI smoke，输出统一 JSON summary。默认它是观察型：只要子命令没有不可解析的
失败，not_ready 会进入 summary，不会让 quick gate 失败；如果部署环境要求所有外部依赖都 ready，
可加 `--require-ready --strict`。

验证命令：
```powershell
npm run storage:readiness:quick:test
npm run storage:readiness:quick
```

结果：
```text
storage readiness quick gate tests: 2 pass
storage readiness quick: pass
summary.total: 3
summary.ready: 1
summary.notReady: 2
summary.failed: 0
source-mirror-external-preflight.status: not_ready
source-mirror-external-preflight.sourceFindings: [base_url_missing, credentials_missing]
source-mirror-external-preflight.sourceWarnings: [project_scope_missing]
object-store-real-bucket-preflight.status: not_ready
object-store-real-bucket-preflight.findings: [backend_not_object_store]
operator-repair-ui.status: ready
```

### Persistence Runtime Route Success Paths

```powershell
npx tsx --test apps/api/src/routes/persistence_runtime_evidence.test.ts apps/api/src/routes/persistence_dataset_kernel_repair_review.test.ts apps/api/src/routes/persistence_dataset_kernel_repair_review_transitions.test.ts
```

结果：

```text
tests 7
suites 3
pass 7
fail 0
duration_ms 2007.1146
```

Additional gate after adding the route success-path test:

```powershell
npm --prefix apps/api run typecheck
npx tsx --test apps/api/src/data_connection/connectors/windchill/windchill_connector.test.ts apps/api/src/routes/persistence_runtime_evidence.test.ts apps/api/src/routes/persistence_dataset_kernel_repair_review.test.ts apps/api/src/routes/persistence_dataset_kernel_repair_review_transitions.test.ts
git diff --check
```

Result:

```text
api typecheck: pass
focused runtime route/core repair tests: 20 pass
fail 0
git diff --check: pass
```

### Scripted Storage Runtime Harness

```powershell
npm run storage:runtime-harness
```

结果：

```json
{
  "ok": true,
  "kind": "storage_runtime_harness",
  "namespace": "foundry-platform",
  "dispatch": {
    "status": 202,
    "queuedCount": 1,
    "receiptCount": 1,
    "materializationQueuedCount": 1
  },
  "worker": {
    "status": 200,
    "jobStatus": "succeeded",
    "publishStatus": "published",
    "kernelReadStatus": "ready",
    "recommendedAction": "serve_current_view"
  },
  "secondWorker": {
    "status": 200,
    "workerStatus": "empty"
  },
  "readback": {
    "receiptCount": 1,
    "materializationQueuedCount": 1,
    "projectionTransactions": [
      "dataset-kernel:global_search:harness-missing-active-view",
      "dataset-kernel:global_search:harness-repaired-active-view"
    ],
    "activeViewTransactions": [
      "harness-repaired-active-view"
    ]
  }
}
```

### Project Resource File Blob/Compaction Harness

```powershell
npm run storage:project-resource-file-harness
```

结果：

```json
{
  "ok": true,
  "kind": "storage_project_resource_file_harness",
  "namespace": "foundry-platform",
  "blob": {
    "storageKind": "blob-ref",
    "backend": "local-fs",
    "metadataHasContent": false
  },
  "readback": {
    "downloadedBytes": 1048576,
    "streamedBytes": 1048576,
    "streamedChunks": 16,
    "sha256": "..."
  },
  "worker": {
    "status": "completed",
    "jobStatus": "succeeded",
    "publishStatus": "already_published",
    "kernelReadStatus": "ready",
    "recommendedAction": "serve_current_view"
  },
  "secondWorker": {
    "status": "empty"
  },
  "archive": {
    "status": "archived",
    "operation": "delete",
    "publishStatus": "published",
    "activeViewFileCount": 0,
    "readBlocked": true,
    "streamBlocked": true
  },
  "cleanup": {
    "workerStatus": "completed",
    "jobStatus": "succeeded",
    "scannedBlobs": 1,
    "activeManifestBlobRefs": 0,
    "orphanCandidates": 1,
    "blobDeleted": true,
    "deletedBlobs": 1,
    "secondDeleteDeleted": false,
    "blobReadAfterDelete": "ENOENT",
    "remainingBlobs": 0
  },
  "datasetKernel": {
    "projectionTransactions": [
      "dataset-kernel:project_resource_files:project-file-compact-...",
      "dataset-kernel:project_resource_files:project-file-snapshot-..."
    ],
    "activeViewTransactions": [
      "project-file-compact-..."
    ],
    "afterArchiveActiveViewTransactions": [
      "project-file-delete-..."
    ]
  }
}
```

### Storage Maintenance Cleanup Enqueue Harness

```powershell
npm run storage:maintenance-cleanup-harness
```

结果：

```json
{
  "ok": true,
  "kind": "storage_maintenance_cleanup_harness",
  "dryRun": {
    "disabledFinding": "project_resource_blob_cleanup_enqueue_available",
    "enabledFinding": "project_resource_blob_cleanup_enqueue_dry_run",
    "plannedJobs": 1
  },
  "enqueue": {
    "status": "queued",
    "mode": "apply",
    "plannedJobs": 1,
    "queuedJobs": 1,
    "skippedJobs": 0,
    "materializationId": "project-resource-files:project:project-maintenance-cleanup-harness:resource:resource-maintenance-cleanup-harness:blob-cleanup",
    "tenantContext": {
      "organizationId": "org-harness",
      "spaceId": "space-harness",
      "namespace": "foundry-platform"
    }
  },
  "deduplicated": {
    "status": "deduplicated",
    "plannedJobs": 1,
    "queuedJobs": 0,
    "skippedJobs": 1
  }
}
```

这条 harness 不连接真实 PostgreSQL，也不代表真实 cron/systemd 调度；它证明的是
`db:maintenance:run` 复用的 cleanup enqueue contract 已经可以脚本化验证：
storage diagnostic candidate -> disabled/dry-run finding -> tenant-scoped
`project_resource_blob_cleanup` materialization payload -> queued summary ->
queued/running 去重后的 skipped summary。

### Materialization Worker Scheduler Lifecycle Harness

```powershell
npm run storage:materialization-scheduler-lifecycle-harness
```

结果：

```json
{
  "ok": true,
  "kind": "storage_materialization_scheduler_lifecycle_harness",
  "runtime": {
    "namespace": "foundry-platform",
    "persistenceBackend": "memory",
    "schedulerFromCoreServices": true
  },
  "disabled": {
    "projectionStarted": false,
    "materializationWorkerStarted": false,
    "agentJobStarted": false,
    "simulationPendingRecoveryStarted": false
  },
  "enabled": {
    "projectionStarted": false,
    "materializationWorkerStarted": true,
    "agentJobStarted": false,
    "simulationPendingRecoveryStarted": false
  },
  "summaryAfterStart": {
    "materializationWorker": {
      "running": false,
      "started": true,
      "intervalMs": 5000,
      "ticks": 0,
      "skippedTicks": 0,
      "completedTicks": 0,
      "emptyTicks": 0,
      "failedTicks": 0
    }
  },
  "firstTick": {
    "status": "completed",
    "workerStatus": "completed",
    "jobKind": "project_resource_blob_cleanup",
    "jobStatus": "succeeded",
    "diagnostics": [
      "projectId=project-materialization-scheduler-harness",
      "resourceId=resource-materialization-scheduler-harness",
      "scannedBlobs=0",
      "activeManifestBlobRefs=0",
      "orphanCandidates=0",
      "deletedBlobs=0",
      "remainingBlobs=0"
    ]
  },
  "secondTick": {
    "status": "empty"
  },
  "summaryAfterTicks": {
    "materializationWorker": {
      "running": false,
      "started": true,
      "intervalMs": 5000,
      "ticks": 2,
      "skippedTicks": 0,
      "completedTicks": 1,
      "emptyTicks": 1,
      "failedTicks": 0,
      "lastWorkerStatus": "empty"
    }
  },
  "scheduler": {
    "ticks": 2,
    "completedTicks": 1,
    "emptyTicks": 1,
    "lastWorkerStatus": "empty",
    "startedAfterStop": false
  }
}
```

这条 harness 使用真实 core runtime services、memory persistence、shared
materialization worker factory、`materializationWorkerScheduler` 和统一 runtime scheduler
lifecycle。它验证默认 disabled、显式 enabled 后 start，并把一个真实
`project_resource_blob_cleanup` queued job 交给 scheduler tick 消费：第一 tick 完成 job
并写入 succeeded/diagnostics，第二 tick 收敛为 `empty`，shutdown 后 scheduler 停止。
`/api/summary` 背后的 system summary 现在也能通过 `schedulerStatus.materializationWorker`
暴露 started/ticks/completed/empty/failed/lastWorkerStatus。它仍不是真实 server process
长跑证据，还缺真实进程存活期间的长时间观察。

### Materialization Worker Scheduler Server Harness

```powershell
npm run storage:materialization-scheduler-server-harness
```

结果：

```json
{
  "ok": true,
  "kind": "storage_materialization_scheduler_server_harness",
  "server": {
    "route": "/api/summary",
    "fastifyApp": true,
    "routeRegistry": true,
    "authenticatedSummary": true
  },
  "lifecycle": {
    "projectionStarted": false,
    "materializationWorkerStarted": true,
    "agentJobStarted": false,
    "simulationPendingRecoveryStarted": false
  },
  "runtime": {
    "namespace": "foundry-platform",
    "persistenceBackend": "memory",
    "schedulerFromCoreServices": true
  },
  "liveWindow": {
    "startedAt": "2026-06-27T10:00:09.925Z",
    "finishedAt": "2026-06-27T10:00:13.994Z",
    "durationMs": 4069,
    "minDurationMs": 3000,
    "intervalMs": 1000,
    "requiredTicks": 4
  },
  "summaryAfterStart": {
    "materializationWorker": {
      "started": true,
      "intervalMs": 1000,
      "ticks": 0,
      "completedTicks": 0,
      "emptyTicks": 0,
      "failedTicks": 0
    }
  },
  "completedTick": {
    "materializationWorker": {
      "ticks": 1,
      "completedTicks": 1,
      "emptyTicks": 0,
      "failedTicks": 0,
      "lastWorkerStatus": "completed"
    },
    "jobStatus": "succeeded",
    "diagnostics": [
      "scannedBlobs=0",
      "activeManifestBlobRefs=0",
      "orphanCandidates=0",
      "deletedBlobs=0",
      "remainingBlobs=0"
    ]
  },
  "emptyTick": {
    "materializationWorker": {
      "ticks": 2,
      "completedTicks": 1,
      "emptyTicks": 1,
      "failedTicks": 0,
      "lastWorkerStatus": "empty"
    }
  },
  "runtimeRequeuedCompletedTick": {
    "materializationWorker": {
      "ticks": 3,
      "completedTicks": 2,
      "emptyTicks": 1,
      "failedTicks": 0,
      "lastWorkerStatus": "completed"
    },
    "jobStatus": "succeeded"
  },
  "finalIdleTick": {
    "materializationWorker": {
      "ticks": 4,
      "completedTicks": 2,
      "emptyTicks": 2,
      "failedTicks": 0,
      "lastWorkerStatus": "empty"
    }
  },
  "scheduler": {
    "ticks": 4,
    "completedTicks": 2,
    "emptyTicks": 2,
    "failedTicks": 0,
    "lastWorkerStatus": "empty",
    "startedAfterStop": false
  }
}
```

这条 harness 使用真实 Fastify `createApp`、真实 `createPlatformApiRouter`、认证后的
`/api/summary` route、真实 core runtime services 和统一 scheduler lifecycle。它不再手动
调用 `scheduler.runOnce()`，而是把 `PLATFORM_MATERIALIZATION_WORKER_SCHEDULER_INTERVAL_MS`
设为 1000ms 后启动 scheduler，让 live timer 自动消费一个
`project_resource_blob_cleanup` queued job。HTTP summary 先观测到 started/ticks=0，
再观测到 completed tick/job succeeded/diagnostics，随后观测到 empty tick；harness 在同一
server 生命周期内再次入队第二个 cleanup job，下一轮 live tick 再次 completed，最后一轮
回到 empty，stop 后确认 scheduler 已停止。本轮又补上 `liveWindow` 证据：从启动 runtime
scheduler 到最终 idle tick 的窗口为 4069ms，超过 3000ms 最小 live duration，且覆盖至少
4 个 1000ms scheduler interval。随后把这条 gate 改成可配置入口：可通过
`--min-live-duration-ms`、`--required-ticks` 和 `--runtime-requeue-count` 拉长 live window
并增加运行中再入队批次；复跑
`--min-live-duration-ms 4000 --required-ticks 5` 通过，输出 `durationMs: 5039`、
`ticks: 5`、`completedTicks: 2`、`emptyTicks: 3`、`failedTicks: 0`；再复跑
`--min-live-duration-ms 6000 --required-ticks 6 --runtime-requeue-count 3` 通过，输出
`durationMs: 6121`、`ticks: 6`、`completedTicks: 4`、`emptyTicks: 2`、`failedTicks: 0`，
并保留 3 条 `runtimeRequeuedCompletedTicks`。随后又补 `--output-dir`，让 server harness
写出 timestamped report、`server-latest.json` 和 `server-index.jsonl`；复跑
`--min-live-duration-ms 4000 --required-ticks 5 --runtime-requeue-count 2 --output-dir ...`
通过，输出 `durationMs: 5051`、`ticks: 5`、`completedTicks: 3`、`emptyTicks: 2`、
`failedTicks: 0`，并在 `C:\WINDOWS\TEMP\foundry-materialization-server-gate-cf040fb0`
写出 5918 byte latest/report 和 441 byte index。随后补上
`storage:materialization-scheduler-server:status`，可验收 `server-latest.json`、timestamped
report 和 `server-index.jsonl` 的 local Fastify `/api/summary` server 证据、artifact 自描述路径一致性（outputDir、latestPath/indexPath 精确匹配、reportPath 位于 outputDir 且符合 timestamped report 命名，timestamped report 与 latest report 的 artifacts 自描述一致，并在 status summary 回显 verified/path 摘要，其中 verified 表示 artifact 检查已通过）、materialization-only scheduler lifecycle、clean `summaryAfterStart`、live duration、startedAt/finishedAt 与 durationMs 一致性、completed/empty/runtime requeue/final idle 过程 snapshot、cleanup diagnostics（initial 与 runtime-requeued-N 顺序、jobId/projectId/resourceId 身份链与 scanned/active/orphan/deleted/remaining blobs）、ticks、runtime requeue、skippedTicks/failedTicks、
artifact index 的 started/finished 时间窗口、最后一条 row 与 latest reportPath 绑定、skipped/failed/计数摘要、可选 `--require-finished-within-ms` 新鲜度门槛，以及 completed/requeue/tick/empty tick exact 门槛；对上述 outputDir 以 `--strict --require-artifact-index --min-live-duration-ms 4000
--required-ticks 5 --min-runtime-requeue-count 2` 复验通过，`findings: []`。最后新增
`storage:materialization-scheduler-server-gate` 单命令入口，自动执行 server harness 落盘并立即
调用 status checker；默认同时要求刚生成的报告在 5 分钟内完成，并要求 runtime requeue count 与 completedTicks 精确匹配，3000ms / 4 tick / 1 次运行中再入队 gate 通过，输出
`durationMs: 4106`、`timestampDeltaMs: 4106`、`ticks: 4`、`skippedTicks: 0`、`completedTicks: 2`、`emptyTicks: 2`、`failedTicks: 0`。
随后补 `--repeat-count`，同一 outputDir 连续跑两轮 server harness，再由 status checker 验证最终 latest 与 index append 语义；
`--repeat-count 2 --min-live-duration-ms 3000 --required-ticks 4 --runtime-requeue-count 1` 通过，输出
`repeatCount: 2`、`durationMs: 4080`、`timestampDeltaMs: 4080`、`indexRows: 2`、`distinctReportPaths: 2`、
`latestIndexReportPath == reportPath`、`latestHarnessReportMatched: true`、
`findings: []`；同时修复 index 不引用 latest reportPath 时 artifact summary 丢失的失败路径，确保坏 index 也稳定返回
`verified: false`、`indexRows` 与 `latestIndexReportPath` 摘要。随后把 `--min-index-rows` 下沉到
status checker，并让 repeat gate 将 `repeatCount` 作为最小 index row 门槛；复跑 2 轮 gate 通过，
`durationMs: 4130`、`timestampDeltaMs: 4130`、`indexRows: 2`、`findings: []`。随后继续下沉
`--min-distinct-index-report-paths` 到 status checker，repeat gate 也会传入 `repeatCount`；复跑 2 轮 gate 通过，
`durationMs: 4062`、`timestampDeltaMs: 4062`、`indexRows: 2`、`distinctIndexReportPaths: 2`、
`findings: []`。最后补 artifact 门槛自动触发：即使未显式传 `--require-artifact-index`，只要传
`--min-index-rows` 或 `--min-distinct-index-report-paths`，status checker 也会读取并验证 artifacts；复跑 2 轮 gate 通过，
`durationMs: 4057`、`timestampDeltaMs: 4057`、`indexRows: 2`、`distinctIndexReportPaths: 2`、
`findings: []`。随后让 repeat gate 的 `repeatArtifacts` 同时回显 status 侧的
`statusIndexRows/statusDistinctIndexReportPaths/statusLatestIndexReportPath`，并把 gate ok 条件显式绑定这些字段；复跑 2 轮 gate 通过，
`durationMs: 4054`、`timestampDeltaMs: 4054`、`statusIndexRows: 2`、`statusDistinctIndexReportPaths: 2`、
`findings: []`。最后把 repeat artifact 判定抽成可测函数，补 gate 单测覆盖成功、status distinct 不足、
最终 status reportPath 不等于最后一轮 harness reportPath 三条路径；复跑 2 轮 gate 通过，`durationMs: 4132`、
`timestampDeltaMs: 4132`、`statusIndexRows: 2`、`statusDistinctIndexReportPaths: 2`、`findings: []`。它比 lifecycle harness 更接近真实 server 运行路径，也证明了进程存活期间的多周期调度和运行中多批次再入队消费；
但仍是临时 memory persistence 进程，不等价于生产长跑。

继续把 materialization scheduler server gate 的 repeat 语义从“最后一轮 status + artifact append”
收紧为“每一轮 runtime window 都可验”：`run_storage_materialization_scheduler_server_gate.mjs`
新增 `repeatRuntime` 摘要，逐轮检查 liveWindow duration、scheduler ticks、runtime requeue count、
runtimeRequeuedCompletedTicks、completed/failed/skipped ticks，并聚合 totalDurationMs、min/max duration、
totalTicks、totalCompletedTicks 和 totalRuntimeRequeueCount。弱证据会以 `phase: "repeat-runtime"`
失败，而不是被最后一轮 status 覆盖。单测结果：
```text
node --test tools/storage/run_storage_materialization_scheduler_server_gate.test.mjs
tests: 5
pass: 5
fail: 0
```

真实短窗口 server gate 复跑：
```powershell
node tools/storage/run_storage_materialization_scheduler_server_gate.mjs --repeat-count 2 --min-live-duration-ms 1000 --required-ticks 3 --runtime-requeue-count 1 --require-finished-within-ms 300000
```

结果：
```text
storage:materialization-scheduler-server-gate repeatRuntime: pass
outputDir: C:\WINDOWS\TEMP\foundry-materialization-server-gate-rqUkq3
repeatCount: 2
repeatArtifacts.distinctReportPaths: 2
repeatArtifacts.latestHarnessReportMatched: true
repeatArtifacts.statusIndexRows: 2
repeatArtifacts.statusDistinctIndexReportPaths: 2
repeatRuntime.ok: true
repeatRuntime.runCount: 2
repeatRuntime.totalDurationMs: 8157
repeatRuntime.minDurationMs: 4033
repeatRuntime.maxDurationMs: 4124
repeatRuntime.totalTicks: 8
repeatRuntime.totalCompletedTicks: 4
repeatRuntime.totalRuntimeRequeueCount: 2
repeatRuntime.findings: []
status.summary.liveWindow.durationMs: 4124
status.summary.scheduler.ticks: 4
status.summary.scheduler.completedTicks: 2
status.summary.scheduler.failedTicks: 0
status.summary.artifacts.verified: true
status.summary.artifacts.indexRows: 2
status.summary.artifacts.distinctIndexReportPaths: 2
```

### Control Panel Repair Queue Refresh

```powershell
npx vitest run --config vitest.config.ts apps/foundry-web/src/features/control-panel/panels/PersistencePanel.test.tsx apps/foundry-web/src/features/control-panel/panels/PersistencePanelModel.test.ts
npm run foundry:typecheck
npm run i18n:check
```

结果：

```text
PersistencePanel focused tests: 4 pass
foundry:typecheck: pass
i18n:check: pass
```

### S3-Compatible Blob Backend Boundary And Latest Local Gate

对象存储 backend seam 增补后，又继续推进到 S3-compatible adapter contract：`s3` 和
`oss` backend 现在不再只是占位错误，而是可以通过 `createPlatformBlobStore(...)`
创建具备 write/read/stream/list/delete 能力的对象存储 blob store。runtime config 通过
`PLATFORM_BLOB_S3_*` 或 `PLATFORM_BLOB_OSS_*` 提供 bucket、endpoint、region、prefix、
access key、secret 和 path-style 选项。补跑了 project resource file、blob store、core
runtime services 和 project storage 相关的 focused gate：

```powershell
npx tsx --test apps/api/src/core/persistence/platform_blob_store.test.ts apps/api/src/presets/core/platform_core_runtime_services.test.ts apps/api/src/platform/projects/platform_projects_storage.test.ts apps/api/src/platform/projects/platform_project_resource_file_materialization.test.ts apps/api/src/platform/projects/platform_projects.test.ts
npm run storage:project-resource-file-harness
npm run storage:object-store-harness
npm run storage:project-resource-object-store-harness
npm run storage:object-store-series-harness
npm run storage:object-store-series:status
npm run storage:object-store-harness:test
npm --prefix apps/api run typecheck
npm run typecheck
git diff --check
```

结果：

```text
focused storage/backend tests: 55 pass
storage:project-resource-file-harness: pass
api typecheck: pass
root typecheck: pass
git diff --check: pass
```

2026-06-27 继续推进 adapter 后，本段 focused test 数更新为：

```text
focused storage/backend tests: 62 pass
api typecheck: pass
```

这轮额外证明了这些边界：

- `createPlatformBlobStore(...)` 默认仍走已验证的 `local-fs` backend；
- `PLATFORM_BLOB_BACKEND=s3` / `oss` 缺 bucket 时会明确失败为
  `platform blob backend <backend> requires a configured bucket`；
- S3-compatible adapter 在 fake S3 client 上覆盖了 content-addressed write、digest ref、
  read、stream、list 和 delete；对象 key 形如
  `<prefix>/<namespace>/<collection>/<sha[0:2]>/<sha[2:4]>/<sha256>`；
- S3/OSS 写入时的 `PutObject.Metadata` 现在包含平台计算出的 `sha256` 和
  `sizeBytes`；`collection`、`digestAlgorithm`、`storageArea`、`fileName`、
  `mediaType`、`sha256`、`sizeBytes` 等系统 metadata key 不允许被用户 metadata 覆盖，
  因而真实 bucket 上的对象自身也具备 digest/size 审计线索；
- OSS-compatible backend 使用独立 `oss://platform-blobs/...` digest ref，并拒绝错用
  `s3://` ref；S3-compatible list 现在覆盖 paginated `ListObjectsV2` 和 malformed key /
  other-tenant key filtering；
- local-fs 和 S3-compatible backend 的 `read()` / `stream()` 现在都会按 blobRef 内的
  sha256 校验 content-addressed digest；底层文件或对象被污染时会报
  `platform blob digest mismatch`；
- local-fs backend 写入同一 digest 时不再只按 size 跳过；如果目标文件被同长度内容污染，
  下一次写入相同 content 会重写修复本地副本；
- runtime env 可以解析 `PLATFORM_BLOB_S3_BUCKET`、`PLATFORM_BLOB_S3_ENDPOINT`、
  `PLATFORM_BLOB_S3_PREFIX` 等配置，并传播到 core runtime storage options；
- `storage:object-store-harness` 在本机未设置真实 bucket 时返回 skipped；加
  `--require-config` 时会以 code 1 输出同一个缺配置原因，适合 CI/部署环境把真实 endpoint
  验证设为强制门；
- `storage:project-resource-object-store-harness` 在本机未设置真实 bucket 时也返回 skipped；
  加 `--require-config` 时同样以 code 1 失败，适合部署环境强制验证 Project Resource
  file 产品路径是否真的走通对象存储；
- project resource file cleanup 的 scoped collection 仍保持隔离：harness 中 cleanup
  tenant A/project A 的 archived resource 后，tenant B/project B 的 active blob 仍可读，
  protected resource read 返回 18 bytes，protected scoped collection remaining blobs 为 1。

本机当前对象存储 harness 输出：

```powershell
npm run storage:object-store-harness
```

```json
{
  "ok": true,
  "kind": "storage_object_store_harness",
  "skipped": true,
  "backend": "local-fs",
  "reason": "PLATFORM_BLOB_BACKEND is local-fs",
  "payloadBytes": 1048576
}
```

Project Resource 对象存储 harness 当前输出：

```powershell
npm run storage:project-resource-object-store-harness
```

```json
{
  "ok": true,
  "kind": "storage_project_resource_object_store_harness",
  "skipped": true,
  "backend": "local-fs",
  "reason": "PLATFORM_BLOB_BACKEND is local-fs",
  "payloadBytes": 1048576
}
```

对象存储 harness 行为测试：

```powershell
npm run storage:object-store-harness:test
```

```text
tests 30
pass 30
fail 0
```

对象 metadata 审计字段补齐后，又补跑了一轮本地 gate：

```text
platform blob store tests: 9 pass
focused storage/backend tests: 62 pass
storage:object-store-harness:test: 30 pass
api typecheck: pass
root typecheck: pass
git diff --check: pass, with existing foundry-web locale CRLF warnings only
```

HeadObject metadata 校验加入两个真实 endpoint harness 后，本机最新运行结果：

```text
storage:object-store-harness: skipped local-fs, payloadBytes 1048576
storage:project-resource-object-store-harness: skipped local-fs, payloadBytes 1048576
storage:object-store-series-harness -- --iterations 2 --target both: skipped local-fs for blob and project-resource targets, artifacts written with --output-dir
storage:object-store-series:status -- --allow-skipped --require-target both --require-progress-artifacts --require-artifact-index --strict: pass against skipped local-fs artifact
storage:object-store-series-harness -- --require-config --output-dir <tmp>: expected code 1, writes ok:false latest/report/index plus iteration_failed progress
storage:object-store-harness:test: 36 pass
focused storage/backend tests: 62 pass
api typecheck: pass
root typecheck: pass
identity password policy tests: 5 pass
git diff --check: pass, with existing foundry-web locale CRLF warnings only
```

按当前工作树复跑时，前一轮看到的 identity export mismatch 不再存在；API/root typecheck
恢复通过。

随后又补了一次真实 S3-compatible endpoint gate。测试环境使用临时 Docker MinIO：

```text
endpoint: http://127.0.0.1:19000
bucket: foundry-storage-harness
backend: s3
region: us-east-1
forcePathStyle: true
```

先创建 bucket 并用 `HeadBucket` 验证可访问；随后运行只预检入口：

```powershell
npm run storage:object-store-real-bucket-preflight
```

结果为 preflight pass：backend 为 `s3`，bucketConfigured 为 true，endpointConfigured
为 true，forcePathStyle 为 true，credentialsMode 为 `explicit`，findings 和 warnings
均为空，且输出只包含凭据是否配置的布尔/模式信息，不包含 access key 或 secret 值。

真实写删 gate 使用：

```powershell
npm run storage:object-store-real-bucket-gate -- --yes --iterations 2 --output-dir C:\WINDOWS\TEMP\foundry-real-bucket-gate-ebd4893bc48946d6bb94434719dccbde --require-finished-within-ms 60000
```

结果：

```text
storage:object-store-real-bucket-gate: pass
series startedAt: 2026-06-27T05:11:34.209Z
series finishedAt: 2026-06-27T05:11:38.318Z
completedIterations: 4
totalBytes: 4194304
blob target: 2 completed iterations, 2097152 bytes
project-resource target: 2 completed iterations, 2097152 bytes
status profile: real-bucket strict pass
status findings: []
progressArtifacts.verified: true
artifactIndex.verified: true
runPlan.backend: s3
runPlan.bucketConfigured: true
runPlan.requireConfig: true
```

每个 target 都完成了 write、HeadObject、read、stream、list/delete cleanup 路径。blob target
校验了 sha256、sizeBytes、storageArea 和 harness marker metadata；Project Resource target
额外校验了 projectId、resourceId 和 fileId metadata，并通过 cleanup worker 返回
workerStatus `completed`、jobStatus `succeeded`、deletedBlobs >= 1、remainingBlobs 0。
gate 结束后又直接对 MinIO bucket 执行 `ListObjectsV2`，结果为：

```json
{"ok":true,"keyCount":0,"contents":[]}
```

这证明本机临时 MinIO 上的 S3-compatible protocol gate 已通过，并且写入对象已清空。
该证据仍只代表本机临时 MinIO endpoint，不代表云上 S3/OSS、生产常驻进程、超大文件长跑或
外部系统长时间同步。

随后把这条 MinIO 验证路径固化成单命令入口：

```powershell
npm run storage:object-store-minio-gate -- --yes --iterations 2
```

该脚本自动执行 Docker MinIO lifecycle、bucket 创建/HeadBucket、真实 bucket gate、bucket
清空验证和容器停止。最新运行结果：

```text
storage:object-store-minio-gate: pass
outputDir: C:\WINDOWS\TEMP\foundry-minio-object-store-gate-c16JDm
docker: Docker version 29.4.0, build 9d7ad9f
containerName: foundry-storage-harness-minio
endpoint: http://127.0.0.1:19000
completedIterations: 4
totalBytes: 4194304
blob target: 2 completed iterations, 2097152 bytes
project-resource target: 2 completed iterations, 2097152 bytes
status findings: []
progressArtifacts.verified: true
artifactIndex.verified: true
bucketCleanup: keyCount 0, contents []
```

补上 repeat artifact 摘要 helper 后的当前回归结果：
```text
node --test tools/storage/run_storage_object_store_harness.test.mjs
tests: 81
pass: 81
fail: 0
duration_ms: 21104.3505

node --check tools/storage/run_storage_object_store_real_bucket_gate.mjs
pass

node --check tools/storage/run_storage_object_store_minio_gate.mjs
pass

node --check tools/storage/run_storage_object_store_harness.test.mjs
pass
```

随后用真实本机 MinIO 跑了一条带顶层 `gateEvidence` 的 repeat gate：
```powershell
node tools/storage/run_storage_object_store_minio_gate.mjs --yes --repeat-count 2 --iterations 1 --interval-ms 250 --payload-bytes 65536 --require-min-duration-ms 200 --require-finished-within-ms 120000
```

结果：
```text
storage:object-store-minio-gate repeat gateEvidence: pass
outputDir: C:\WINDOWS\TEMP\foundry-minio-object-store-gate-F6SidO
repeatCount: 2
repeatArtifacts.distinctReportPaths: 2
repeatArtifacts.latestSeriesReportMatched: true
repeatArtifacts.statusIndexRows: 2
repeatArtifacts.statusDistinctIndexReportPaths: 2
repeatPerformance.ok: true
repeatPerformance.runCount: 2
repeatPerformance.totalBytes: 262144
repeatPerformance.totalDurationMs: 4200
repeatPerformance.minDurationMs: 1850
repeatPerformance.maxDurationMs: 2350
repeatPerformance.findings: []
repeatPerformance.blob.totalBytes: 131072
repeatPerformance.blob.minWriteBytesPerSecond: 1409316
repeatPerformance.project-resource.totalBytes: 131072
repeatPerformance.project-resource.minWriteBytesPerSecond: 1239569
status.completedIterations: 2
status.totalBytes: 131072
status.durationMs: 2350
status.progressArtifactsVerified: true
status.artifactIndexVerified: true
status.artifactIndexRows: 2
status.artifactIndexDistinctReportPaths: 2
bucketCleanup.keyCount: 0
bucketCleanup.contents: []
```

这次真实输出暴露出顶层 `gateEvidence` 还应该携带 bucket cleanup 摘要；随后补成可选
`gateEvidence.bucketCleanup`，成功路径会回显 `verified/keyCount/contents`。回归结果：
```text
node --test tools/storage/run_storage_object_store_harness.test.mjs
tests: 85
pass: 85
fail: 0
duration_ms: 19564.845

node --check tools/storage/run_storage_object_store_minio_gate.mjs
pass

node --check tools/storage/run_storage_object_store_harness.test.mjs
pass
```

继续把这个摘要提升到 MinIO gate 顶层：`run_storage_object_store_minio_gate.mjs` 的成功输出和
real-bucket 子 gate 失败输出都会带 `gateEvidence`，直接包含 nested real-bucket
`repeatArtifacts`、`repeatPerformance`，以及 status 侧 completedIterations、totalBytes、
durationMs、progressArtifacts/artifactIndex verified、indexRows 和 distinct reportPath 计数。
这样本机临时 MinIO S3-compatible gate 的 CI 日志可以直接读取关键证据，不必展开完整 `gate`
child JSON。当前回归结果：
```text
node --test tools/storage/run_storage_object_store_harness.test.mjs
tests: 85
pass: 85
fail: 0
duration_ms: 21796.5431

node --check tools/storage/run_storage_object_store_minio_gate.mjs
pass

node --check tools/storage/run_storage_object_store_harness.test.mjs
pass
```

新增覆盖点是 `repeatArtifacts` 摘要本身：成功路径要求最后一轮 series reportPath 与 status artifact index
的 reportPath/latestIndexReportPath 对齐，并回显 row/distinct 计数；mismatch 路径会把
`latestSeriesReportMatched` 置为 false，方便 real bucket / MinIO repeat gate 输出直接暴露
status tail 与最后一轮 report 不一致的问题。

继续补 `repeatPerformance` 后，real-bucket gate 不再只让 status checker 验最后一轮 latest report：
每一轮 series run 都会进入 compact summary，包含 runCount、totalDurationMs、totalBytes、
每个 target 的 min write/read/stream throughput，以及每轮 duration/bytes/target 明细。
当 gate 收到 `--require-min-duration-ms`、吞吐阈值，或同时收到 `--payload-bytes` 与
`--iterations` 可推导 exact bytes/iterations contract 时，这些条件也会逐轮检查；
早期 run 即使被最后一轮 latest 覆盖，也会以 `phase: "repeat-evidence"` 失败。当前回归结果：
```text
node --test tools/storage/run_storage_object_store_harness.test.mjs
tests: 83
pass: 83
fail: 0
duration_ms: 18839.6695

node --check tools/storage/run_storage_object_store_real_bucket_gate.mjs
pass

node --check tools/storage/run_storage_object_store_harness.test.mjs
pass
```

新增 `storage_object_store_minio_gate` confirmation 测试，确保未传 `--yes` 时停在
confirmation 阶段，不启动 Docker，也不写删对象。复跑结果：

```text
storage:object-store-harness:test: 36 pass
docker ps --filter name=foundry-storage-harness-minio: no running container
```

随后新增 `--payload-bytes` gate 参数，并验证它能从 `storage:object-store-minio-gate`
传到 `storage:object-store-real-bucket-gate`，再由 real-bucket gate 注入
`PLATFORM_STORAGE_OBJECT_STORE_HARNESS_BYTES` 给 series harness。real-bucket gate 还会把
同一个值转发给 status checker 的 `--require-payload-bytes`，因此 status 会同时检查 target
summary、iteration payloadBytes 和 runPlan.payloadBytes，没有对齐就严格失败。随后又新增
`--require-total-bytes-exact`：real-bucket gate 在同时收到 `--payload-bytes` 和
`--iterations` 时，会按 both target 自动计算 expected total bytes，并让 status checker
严格验证 `report.totalBytes`。随后又新增 `--require-target-total-bytes-exact`，按每个 target
验证 `summary.totalBytes == payloadBytes * iterations`。最后补上 exact iteration gate：
当 `--iterations` 显式传入时，real-bucket gate 会自动转发
`--require-completed-iterations-exact` 和 `--require-target-completed-iterations-exact`，
要求全局 completedIterations 等于 `iterations * 2`，每个 target 的 completedIterations
等于 `iterations`。

同时新增了 duration evidence：series harness 在 latest report、timestamped report 和
series-index 里写入 `durationMs`；status checker 新增 `--require-min-duration-ms`，会在 strict
模式下拒绝运行时长不足的 evidence；real-bucket gate 和 MinIO gate 都会转发这个阈值。这让
后续对象存储长跑可以同时用 completed iterations、total bytes、throughput 和 minimum duration
四类条件验收。随后又补上 progress 收尾证据：成功路径追加 `series_finished`，失败路径追加
`series_failed`；status gate 要求成功报告里的 `series_finished` 存在并与 latest report 的
finishedAt、durationMs、completedIterations 和 totalBytes 对齐，且 progress 中不能出现 failed rows。
进一步收紧后，`series_finished` 还必须唯一，并且必须是 progress 文件最后一行。
最后又给 progress row 写入显式 `sequence`，status gate 验证每一行 sequence 必须从 1 连续
递增到最终 `series_finished`。
本轮进一步要求 progress lifecycle 首尾顺序：第一行必须是 `series_started`，每个 required
target 的第一条 target row 必须是 `target_started`，最后一条 target row 必须是 `target_finished`。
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

显式 128 KiB payload 运行：

```powershell
npm run storage:object-store-minio-gate -- --yes --iterations 2 --payload-bytes 131072
```

结果：

```text
storage:object-store-minio-gate: pass
outputDir: C:\WINDOWS\TEMP\foundry-minio-object-store-gate-hdCQR8
completedIterations: 4
totalBytes: 524288
blob target: 2 completed iterations, each payloadBytes 131072, totalBytes 262144
project-resource target: 2 completed iterations, each payloadBytes 131072, totalBytes 262144
HeadObject metadata sizeBytes: 131072 on both target families
status findings: []
progressArtifacts.verified: true
artifactIndex.verified: true
runPlan.payloadBytes: "131072"
bucketCleanup: keyCount 0, contents []
```

这条证据把对象存储 gate 从固定 smoke 推进为可调负载入口。后续可以在同一命令上增加
`--payload-bytes`、`--iterations`、`--interval-ms` 和吞吐阈值来形成大文件或长跑 evidence。
对应 focused tests 更新为：

```text
storage:object-store-harness:test: 67 pass
payload match with --require-payload-bytes: pass
payload mismatch with --require-payload-bytes: strict failure
completedIterations mismatch with --require-completed-iterations-exact: strict failure
target completedIterations mismatch with --require-target-completed-iterations-exact: strict failure
target totalBytes mismatch with --require-target-total-bytes-exact: strict failure
exact totalBytes mismatch with --require-total-bytes-exact: strict failure
minimum duration match with --require-min-duration-ms: pass
minimum duration too short with --require-min-duration-ms: strict failure
missing series_finished progress: strict failure
series_failed progress row: strict failure
duplicate series_finished progress: strict failure
non-final series_finished progress: strict failure
progress sequence mismatch: strict failure
non-initial series_started progress: strict failure
non-final target_finished progress: strict failure
invalid progress recordedAt: strict failure
non-monotonic progress recordedAt: strict failure
duplicate series_started progress: strict failure
unsupported progress event: strict failure
unsupported progress kind: strict failure
missing iteration_started progress: strict failure
iteration_started after iteration_completed: strict failure
target_started order mismatch: strict failure
extra report target: strict failure
extra progress target: strict failure
stray progress target row: strict failure
series-start targets order mismatch: strict failure
series_started targets mismatch: strict failure
target_started requestedIterations mismatch: strict failure
timestamped report target summary mismatch: strict failure
artifact index target summary mismatch: strict failure
```

随后把 payload 拉到 8 MiB，第一次运行暴露 Project Resource 产品路径限制：

```powershell
npm run storage:object-store-minio-gate -- --yes --iterations 2 --payload-bytes 8388608 --require-finished-within-ms 120000
```

第一次结果：

```text
storage:object-store-minio-gate: fail
phase: real-bucket-gate
series phase: project-resource harness failed on iteration 1
error: uploaded file is too large
outputDir: C:\WINDOWS\TEMP\foundry-minio-object-store-gate-SNlbc9
blob target before failure: 2 completed iterations, each payloadBytes 8388608, totalBytes 16777216
```

定位到 Project Resource 上传模型默认 `MAX_UPLOADED_FILE_BYTES = 5 * 1024 * 1024`。现在该限制保持
默认 5 MiB，但新增受控运行时配置 `PLATFORM_PROJECT_RESOURCE_MAX_UPLOADED_FILE_BYTES`；
real-bucket gate 在显式 `--payload-bytes` 时会把该配置传给子 harness，使 Project Resource
产品路径在显式大 payload gate 下可验证。模型单测覆盖了默认 5 MiB+1 拒绝，以及配置提高到
6 MiB 后同一 payload 可通过。

配置化后复跑同一 8 MiB gate：

```text
storage:object-store-minio-gate: pass
outputDir: C:\WINDOWS\TEMP\foundry-minio-object-store-gate-uV6vXK
completedIterations: 4
totalBytes: 33554432
blob target: 2 completed iterations, each payloadBytes 8388608, totalBytes 16777216
project-resource target: 2 completed iterations, each payloadBytes 8388608, totalBytes 16777216
HeadObject metadata sizeBytes: 8388608 on both target families
status findings: []
progressArtifacts.verified: true
artifactIndex.verified: true
bucketCleanup: keyCount 0, contents []
```

这条证据把本机 MinIO 对象存储产品路径从固定 smoke 推进到 8 MiB 中等大 payload，并证明
Project Resource 产品路径的大 payload 需要显式上传 byte-limit 配置；它仍不是云上 S3/OSS、
超大文件或长时间长跑证据。

继续把同一 gate 拉到 16 MiB payload：

```powershell
npm run storage:object-store-minio-gate -- --yes --iterations 2 --payload-bytes 16777216 --require-finished-within-ms 120000
```

结果：

```text
storage:object-store-minio-gate: pass
outputDir: C:\WINDOWS\TEMP\foundry-minio-object-store-gate-DeMWhF
completedIterations: 4
totalBytes: 67108864
blob target: 2 completed iterations, each payloadBytes 16777216, totalBytes 33554432
project-resource target: 2 completed iterations, each payloadBytes 16777216, totalBytes 33554432
HeadObject metadata sizeBytes: 16777216 on both target families
status findings: []
progressArtifacts.verified: true
artifactIndex.verified: true
bucketCleanup: keyCount 0, contents []
```

这把当前本机 MinIO both-target 产品路径证据推进到 16 MiB payload / 64 MiB total。
它仍是受控本地 S3-compatible endpoint 证据，不等同于云上 S3/OSS、超大文件、长时间吞吐
或生产常驻 worker 证据。

随后又跑了一条带最小时长阈值的 MinIO gate：

```powershell
npm run storage:object-store-minio-gate -- --yes --iterations 2 --interval-ms 500 --payload-bytes 131072 --require-min-duration-ms 1000 --require-finished-within-ms 60000
```

结果：

```text
storage:object-store-minio-gate: pass
outputDir: C:\WINDOWS\TEMP\foundry-minio-object-store-gate-YzdRTx
durationMs: 4491
completedIterations: 4
totalBytes: 524288
blob target: 2 completed iterations, payloadBytes 131072, totalBytes 262144
project-resource target: 2 completed iterations, payloadBytes 131072, totalBytes 262144
status findings: []
progressEvents: 14
progressRecordedAt: 2026-06-27T06:05:22.497Z .. 2026-06-27T06:05:26.998Z
progressSequences: 1..14
progressArtifacts.verified: true
artifactIndex.verified: true
first progress event: sequence 1 / series_started
last progress event: sequence 14 / series_finished
bucketCleanup: keyCount 0, contents []
```

这证明 `durationMs` 已经进入 report/index/status 摘要，并且 `--require-min-duration-ms`
会作为 strict gate 条件生效；同时 `series_finished` 已经成为成功收尾的可审计进度事件。
连续 `sequence` 也已经进入真实 progress artifact 和 status summary。它仍只是本机临时
MinIO 的短时证据，不等价于云上或生产常驻长跑。

在 `series_finished` 唯一且必须是最终行的规则补上后，又对同一 outputDir 复跑 strict
status checker：

```text
status recheck: ok true
require payloadBytes: 131072
require target completedIterations exact: 2
require completedIterations exact: 4
require target totalBytes exact: 262144
require totalBytes exact: 524288
require min duration: 1000
progressEvents: 14
progressRecordedAt: monotonic
progressSequences: 1..14
lifecycle order: series_started first, target_finished last per target
event vocabulary: known series/target/iteration lifecycle events only
iteration lifecycle: iteration_started before each completed/skipped row
target start contract: required order and requestedIterations verified
findings: []
```

## 仍然不能据此宣称完成的部分

以上证据很有价值，但仍然不是 production-style runtime evidence。

当前仍未证明：

- 真实常驻 materialization worker 进程的长时间运行；当前已有
  materialization worker scheduler/lifecycle module、shared worker factory、core runtime
  services 接入、system summary 可观测状态、脚本化 lifecycle harness 和真实 HTTP app/server-style
  `/api/summary` 多周期 live timer harness，证明显式启用后的 start/tick/stop 和运行中再入队
  消费语义；但还没有真实
  server process 长跑；
- 多 worker 并发、crash recovery、lease expiry、retry storm 下的稳定性；
- 真实外部 source system 长时间 sync；
- source mirror checkpoint replay 的 test-level 和脚本化恢复流程已经覆盖 failed checkpoint
  -> service replay drain/projection worker batch/runtime projection drain route/scheduler
  run route/scheduler timer tick/repeated timer tick/scripted scheduler harness ->
  scheduled `nextRunAt` reschedule -> ready checkpoint -> governed dataset read；现在也新增了
  真实 HTTP app/server-style projection scheduler live timer harness，覆盖 replay 后连续 idle
  ticks 不重复调用 connector；但仍缺真实外部系统长跑；
- repair dispatch 从 plan、入队、worker 执行、projection ledger、active view、
  receipt inventory 到 Control Panel 刷新的完整长链路；当前新增测试已经分别覆盖
  单进程 HTTP route 级 dispatch -> worker -> ledger/readback 链路，以及 Control
  Panel dispatch response refresh 和 receipt/materialization queued receipt 收敛，
  并新增脚本化 runtime harness；但还没有把这些合成同一个浏览器/常驻 worker
  长链路；
- 大文件/对象存储 backed artifact 的 materialization 已有本地 blob-ref、1 MiB
  多 chunk streaming read、project-resource-file compaction、archive/delete active-view
  收敛、materialization-worker-backed scoped local blob orphan cleanup job，以及
  `db:maintenance:run --enqueue-project-resource-blob-cleanups` 排队入口证据；scoped
  collection 和 isolation harness/test 也覆盖了跨租户/跨项目 active blob 不被误删；blob store
  backend 工厂与 `PLATFORM_BLOB_BACKEND` runtime 配置入口已经存在，S3-compatible
  adapter contract 也已覆盖 write/read/stream/list/delete，并新增带 timings/bytesPerSecond
  输出且会 HeadObject 校验对象 metadata 的真实 endpoint smoke harness 和 Project Resource
  产品路径对象存储 harness；series harness 已能多轮聚合 blob-level / Project Resource
  target 的吞吐与 cleanup 结果；本机临时 MinIO S3-compatible endpoint 已通过 2 轮 both-target
  gate，并在显式提高 Project Resource 上传 byte limit 后通过 16 MiB payload gate；series/status
  gate 也已新增 `durationMs`、`--require-min-duration-ms`、`series_finished` progress
  收尾校验、连续 progress sequence 校验、progress lifecycle 首尾顺序校验和 recordedAt
  单调校验，并补上 event vocabulary、`series_started` 唯一性、iteration lifecycle 和
  target_started 顺序/字段校验；
  这些都已通过本机
  MinIO strict gate 验证；但仍缺云上 S3/OSS、
  cron/systemd/常驻进程级 scheduler、超大文件和生产级长跑
  吞吐证据；
- CDC/增量同步；
- 长时间、跨 provider 的一致性；
- operator 在真实 review backlog 上执行 claim、external-owner handoff、close、
  reopen 后的运行时审计链。

因此，本文件的准确结论是：

```text
6 月 27 日已经补强了 runtime-shaped test evidence；
并新增了真实 HTTP app/server-style `/api/summary` 多周期 live timer harness；
以及 source mirror replay 的真实 HTTP app/server-style projection scheduler 多周期 idle harness；
但 broader storage optimization 仍需要真实 worker、真实 source sync、replay、
CDC、云上对象存储/生产对象存储长跑和长跑操作证据。
```

## 下一步建议

下一步应该把当前 test-level runtime evidence 推进为更接近真实运行的 harness：

1. 把 DatasetKernel repair dispatch 的端到端 harness 从当前脚本化临时进程推进到
   常驻 worker 或浏览器级 smoke：read-plan repair intent -> dispatch ->
   materialization job -> worker run -> DatasetKernel projection ledger -> active view
   -> repair receipt inventory -> Control Panel refresh。
2. 把 Data Connection source mirror replay 从当前脚本化 scheduler harness 推进到真实
   外部系统长跑或真实进程存活检查：failed checkpoint with replay cursor ->
   repeated scheduled worker drain -> rerun sync -> scheduled `nextRunAt` ->
   ready checkpoint -> mirrored rows -> governance summary，并补充无 sync schedule 的
   手工 ready checkpoint 策略说明。
3. 给 Control Panel Persistence repair queue 增加浏览器级 smoke 或真实 runtime
   harness，把 route 级 dispatch -> worker 完成后的 inventory response 与真实页面
   刷新合并到同一条链路；当前 happy-dom 已覆盖 dispatch 后 queued、receipt count、
   materialization queued receipt 和 no-review 收敛，但 worker 完成仍由 mock
   inventory 代表。
4. 用 `storage:object-store-series-harness -- --target both` 接真实 S3/OSS bucket，先跑多轮
   smoke，再拉大 `PLATFORM_STORAGE_OBJECT_STORE_HARNESS_BYTES` 做大文件长跑；后续再补后台
   scheduled orphan GC 证据：blob-ref upload -> read/stream -> compaction job -> worker -> DatasetKernel
   readback -> archive/delete active-view 收敛 -> materialization cleanup job -> scheduler/retention cleanup。
5. 后续再考虑真实外部 connector 或本地长跑脚本，不要把 mock service 证据误写成
   生产运行证据。

本轮继续收紧对象存储 series status 的 summary 语义：此前 checker 已经会用 finding
拒绝 `series_finished`、`target_finished` 或 `iteration_completed` 与 latest report 不一致的
progress artifact，但 `summary.progressArtifacts.verified` 未把这三类 mismatch 统一映射为
false。现在 `progress_series_mismatch`、`progress_target_mismatch` 和
`progress_iteration_mismatch` 都会同步让 verified 变为 false，避免真实 bucket gate 输出中出现
“findings 非空但 progressArtifacts.verified 仍为 true”的审计歧义。

补跑结果：
```text
node --test tools/storage/run_storage_object_store_harness.test.mjs
tests: 68
pass: 68
fail: 0
```

继续补 artifact self-description 绑定后，real-bucket profile status 会要求 latest report 与
timestamped report 的 artifacts.outputDir/reportPath/latestPath/indexPath 均与本次检查路径一致；
latest 或 timestamped report 任意一侧路径漂移都会以 `artifact_index_not_verified` 严格失败，并让
`summary.artifactIndex.verified` 为 false。

补跑结果：
```text
node --test tools/storage/run_storage_object_store_harness.test.mjs
tests: 70
pass: 70
fail: 0
```

继续补 `series-index.jsonl` 的 append-log tail 绑定后，status 不只要求 index 中存在指向
latest reportPath 的行，还要求最后一行也指向 latest reportPath；summary 会暴露
`artifactIndex.latestIndexReportPath`。这避免旧 index row 匹配 latest report，但最新 tail
已经漂到 stale report 时仍被误收。

补跑结果：
```text
node --test tools/storage/run_storage_object_store_harness.test.mjs
tests: 71
pass: 71
fail: 0
```

继续补 latest index row summary 绑定后，即使 `series-index.jsonl` 最后一行仍指向 latest
reportPath，它的 startedAt、completedIterations、totalBytes、durationMs 和 targets 摘要也必须与
latest report 一致；否则 strict status 会以 `artifact_index_not_verified` 失败，并让
`artifactIndex.verified` 为 false。

补跑结果：
```text
node --test tools/storage/run_storage_object_store_harness.test.mjs
tests: 72
pass: 72
fail: 0
```

继续补对象存储 artifact index 的 repeat evidence 门槛：`check_storage_object_store_series_status.mjs`
新增 `--min-index-rows` 和 `--min-distinct-index-report-paths`，并且这两个参数会自动触发 artifact
index verification。summary 现在可读回 `artifactIndex.indexRows`、
`artifactIndex.distinctIndexReportPaths` 和 `artifactIndex.latestIndexReportPath`，用于后续 repeat
gate 或长跑脚本证明同一 outputDir 里确实追加了多条 timestamped report。

补跑结果：
```text
node --test tools/storage/run_storage_object_store_harness.test.mjs
tests: 75
pass: 75
fail: 0
```

继续把 repeat evidence 门槛接入 real-bucket gate：`run_storage_object_store_real_bucket_gate.mjs`
新增 `--repeat-count`，默认 1；当 repeatCount 大于 1 时，同一个 outputDir 会连续运行多次
series harness，最后再用 status 的 `--min-index-rows <repeatCount>` 和
`--min-distinct-index-report-paths <repeatCount>` 验证 index 中确实追加了多个 distinct
timestamped report。测试覆盖了默认 repeatCount=1 和 repeatCount=3 时的 status 参数转发。

补跑结果：
```text
node --test tools/storage/run_storage_object_store_harness.test.mjs
tests: 77
pass: 77
fail: 0
```

继续把 repeat evidence 接到 MinIO gate：`run_storage_object_store_minio_gate.mjs` 新增
`--repeat-count` 解析，并转发给 real-bucket gate；测试用纯参数构造验证 `--repeat-count 4`
会进入 real-bucket gate args，同时不启动 Docker。

补跑结果：
```text
node --test tools/storage/run_storage_object_store_harness.test.mjs
tests: 78
pass: 78
fail: 0
```

真实跑 `--repeat-count 2` 的 MinIO gate 时先暴露了 progress artifact 的重复运行问题：
同一 outputDir 连续跑两次 series harness 后，`series-index.jsonl` 已经有 2 行、2 个 distinct
reportPath，但 `series-progress.jsonl` 混入了两次 run 的 progress，sequence 出现 `1..10,1..10`，
并导致重复 `series_started` / `series_finished`，status 正确失败。修复后，series harness 在新
run 开始时重置 `series-progress.jsonl`，让 progress 表示 latest run，index 继续作为跨 run append
log。新增回归测试覆盖同一 outputDir 连跑两次时 progress sequence 仍为 `1..6`、index rows 为 2。

修复后补跑结果：
```text
node --test tools/storage/run_storage_object_store_harness.test.mjs
tests: 79
pass: 79
fail: 0
```

随后真实重跑本机 MinIO repeat gate：
```powershell
node tools/storage/run_storage_object_store_minio_gate.mjs --yes --repeat-count 2 --iterations 1 --payload-bytes 65536 --require-finished-within-ms 120000
```

结果：
```text
storage:object-store-minio-gate repeat: pass
outputDir: C:\WINDOWS\TEMP\foundry-minio-object-store-gate-WEAItI
repeatCount: 2
latest series completedIterations: 2
latest series totalBytes: 131072
payloadBytes per iteration: 65536
status findings: []
progressArtifacts.verified: true
progressEvents: 10
progressSequences: 1..10
artifactIndex.verified: true
artifactIndex.indexRows: 2
artifactIndex.distinctIndexReportPaths: 2
bucketCleanup: keyCount 0, contents []
```
## 2026-06-28 quick readiness artifact/status evidence

补充命令：

```powershell
$dir = Join-Path $env:TEMP ("foundry-storage-readiness-quick-" + [guid]::NewGuid().ToString("N"))
npm run storage:readiness:quick -- --output-dir $dir
npm run storage:readiness:quick:status -- --output-dir $dir --strict --require-artifact-index --min-index-rows 1 --min-distinct-index-report-paths 1
```

运行时间对应输出中的 UTC `generatedAt: 2026-06-27T21:13:09.807Z`，即北京时间 2026-06-28 05:13:09。结果：

```text
quick ok: true
summary.total: 3
summary.ready: 1
summary.notReady: 2
summary.warning: 0
summary.failed: 0
source-mirror-external-preflight: not_ready
  sourceFindings: base_url_missing, credentials_missing
  sourceWarnings: project_scope_missing
object-store-real-bucket-preflight: not_ready
  findings: backend_not_object_store
  backend: local-fs
operator-repair-ui: ready
status findings: []
artifacts.verified: true
artifact indexRows: 1
artifact distinctIndexReportPaths: 1
```

本次证据说明 quick readiness 的 latest/index/timestamped report 可以被 strict status checker 复验；但它仍然是 observation-mode readiness，不代表真实 Windchill、真实 S3/OSS bucket 或生产长跑已经 ready。

## 2026-06-28 quick readiness repeat gate evidence

补充命令：

```powershell
npm run storage:readiness:quick:repeat -- --repeat-count 2 --skip-operator-ui
```

运行时间对应输出中的 UTC `generatedAt: 2026-06-27T21:16:05.493Z`，即北京时间 2026-06-28 05:16:05。结果：

```text
repeat ok: true
repeatCount: 2
outputDir: C:\WINDOWS\TEMP\foundry-storage-readiness-quick-repeat-AF1BWS
run 1 generatedAt: 2026-06-27T21:16:04.500Z
run 1 summary: total 2, ready 0, notReady 2, warning 0, failed 0
run 2 generatedAt: 2026-06-27T21:16:05.365Z
run 2 summary: total 2, ready 0, notReady 2, warning 0, failed 0
repeatArtifacts.verified: true
repeatArtifacts.statusIndexRows: 2
repeatArtifacts.statusDistinctIndexReportPaths: 2
status findings: []
```

本次 repeat evidence 没有重复跑 operator UI，因此每轮 quick readiness 只包含 external source preflight 和 object-store real bucket preflight 两项，二者在当前本机配置下均为 observation-mode `not_ready`。它证明的是 readiness snapshot append-log 语义：同一个 outputDir 中连续两次 quick run 产生了两条 index row 和两个 distinct timestamped report path，并且 latest index tail 指向第二次 report。

继续补时间窗口 gate：

```powershell
npm run storage:readiness:quick:repeat -- --repeat-count 2 --skip-operator-ui --interval-ms 500 --require-min-duration-ms 500 --strict
```

运行时间对应输出中的 UTC `generatedAt: 2026-06-27T21:19:14.160Z`，即北京时间 2026-06-28 05:19:14。结果：

```text
repeat ok: true
startedAt: 2026-06-27T21:19:11.449Z
finishedAt: 2026-06-27T21:19:14.159Z
durationMs: 2710
intervalMs: 500
requireMinDurationMs: 500
repeatCount: 2
repeatArtifacts.verified: true
repeatArtifacts.statusIndexRows: 2
repeatArtifacts.statusDistinctIndexReportPaths: 2
findings: []
```

这条 evidence 说明 quick readiness repeat gate 现在不只校验 append-log，也能把最小观察时长纳入机器门槛。它仍然不是生产长跑；当前只是 2.7 秒的本机短窗口，用于证明 monitor-shaped gate 的语义已经成立。

继续补 repeat gate 自身 artifact evidence：

```powershell
npm run storage:readiness:quick:repeat -- --repeat-count 2 --skip-operator-ui --interval-ms 250 --require-min-duration-ms 250 --strict
```

运行时间对应输出中的 UTC `generatedAt: 2026-06-27T21:21:28.271Z`，即北京时间 2026-06-28 05:21:28。结果：

```text
repeat ok: true
durationMs: 1733
repeatArtifacts.verified: true
repeatArtifacts.statusIndexRows: 2
repeatArtifacts.statusDistinctIndexReportPaths: 2
findings: []
artifacts.reportPath: C:\WINDOWS\TEMP\foundry-storage-readiness-quick-repeat-Ms0V4l\storage-readiness-quick-repeat-2026-06-27T21-21-28-271Z.json
artifacts.latestPath: C:\WINDOWS\TEMP\foundry-storage-readiness-quick-repeat-Ms0V4l\quick-repeat-latest.json
artifacts.indexPath: C:\WINDOWS\TEMP\foundry-storage-readiness-quick-repeat-Ms0V4l\quick-repeat-index.jsonl
```

随后核对同一 outputDir 的磁盘状态：

```text
quickIndexExists: true
quickIndexRows: 2
repeatIndexExists: true
repeatIndexRows: 1
repeatLatestExists: true
```

这说明当前 quick readiness monitor-shaped evidence 已经有两层 artifact：内层 quick snapshots 的 append-log，以及外层 repeat gate 自己的 latest/index/report。它仍然只代表本机短窗口 readiness monitor 证据，不代表真实外部 source、云对象存储或生产长跑已经完成。

继续补外层 repeat status checker：

```powershell
$dir = Join-Path $env:TEMP ("foundry-storage-readiness-quick-repeat-status-" + [guid]::NewGuid().ToString("N"))
npm run storage:readiness:quick:repeat -- --output-dir $dir --repeat-count 2 --skip-operator-ui --interval-ms 250 --require-min-duration-ms 250 --strict
npm run storage:readiness:quick:repeat:status -- --output-dir $dir --strict --require-artifact-index --min-index-rows 1 --min-distinct-index-report-paths 1 --require-child-quick-artifacts --min-child-quick-index-rows 2 --min-child-quick-distinct-index-report-paths 2 --require-min-duration-ms 250 --require-no-findings
```

运行时间对应输出中的 UTC `generatedAt: 2026-06-27T21:25:16.892Z`，即北京时间 2026-06-28 05:25:16。结果：

```text
repeat gate ok: true
repeat durationMs: 2098
repeatCount: 2
repeat findings: []
child quick artifact statusIndexRows: 2
child quick artifact statusDistinctIndexReportPaths: 2
repeat status ok: true
repeat status findings: []
repeat status artifacts.verified: true
repeat status artifacts.indexRows: 1
repeat status artifacts.distinctIndexReportPaths: 1
repeat status childQuickArtifacts.verified: true
repeat status childQuickArtifacts.statusIndexRows: 2
repeat status childQuickArtifacts.statusDistinctIndexReportPaths: 2
```

这条 evidence 证明外层 repeat gate artifact 也能被 strict status checker 复验，并且 checker 同时确认内层 quick snapshots 已满足 `2 rows / 2 distinct report paths`。它仍然是本机 observation-mode monitor 证据；当前 Windchill 和真实对象存储仍未配置为 ready。

继续补单命令 monitor gate：

```powershell
npm run storage:readiness:monitor -- --repeat-count 2 --skip-operator-ui --interval-ms 250 --require-min-duration-ms 250 --strict
```

运行时间对应输出中的 UTC `generatedAt: 2026-06-27T21:28:49.218Z`，即北京时间 2026-06-28 05:28:49。结果：

```text
monitor ok: true
outputDir: C:\WINDOWS\TEMP\foundry-storage-readiness-monitor-9DME95
repeat ok: true
repeat durationMs: 4014
repeat findings: []
repeat childQuickArtifacts.verified: true
repeat childQuickArtifacts.statusIndexRows: 2
repeat childQuickArtifacts.statusDistinctIndexReportPaths: 2
status ok: true
status findings: []
status artifacts.verified: true
status artifacts.indexRows: 1
status artifacts.distinctIndexReportPaths: 1
status childQuickArtifacts.verified: true
status childQuickArtifacts.statusIndexRows: 2
status childQuickArtifacts.statusDistinctIndexReportPaths: 2
monitor findings: []
```

这条 evidence 将 quick readiness monitor 收敛为一个可调度命令：它内部先产生 repeat artifacts，再用 repeat status checker 复验外层和内层 artifact 门槛。它依然是本机短窗口 observation-mode 证据，不改变真实外部 source、真实对象存储和生产长跑仍未 ready 的边界。

继续补 monitor gate 自身 artifact evidence：

```powershell
$dir = Join-Path $env:TEMP ("foundry-storage-readiness-monitor-artifacts-" + [guid]::NewGuid().ToString("N"))
npm run storage:readiness:monitor -- --output-dir $dir --repeat-count 2 --skip-operator-ui --interval-ms 250 --require-min-duration-ms 250 --strict
```

运行时间对应输出中的 UTC `generatedAt: 2026-06-27T21:32:42.751Z`，即北京时间 2026-06-28 05:32:42。结果：

```text
monitor ok: true
repeat durationMs: 10228
repeat childQuickArtifacts.verified: true
repeat childQuickArtifacts.statusIndexRows: 2
repeat childQuickArtifacts.statusDistinctIndexReportPaths: 2
status artifacts.verified: true
status artifacts.indexRows: 1
status artifacts.distinctIndexReportPaths: 1
monitor artifacts.reportPath: C:\WINDOWS\TEMP\foundry-storage-readiness-monitor-artifacts-e3c679ed61c7470988279a1b38b74055\storage-readiness-monitor-2026-06-27T21-32-42-751Z.json
monitor artifacts.latestPath: C:\WINDOWS\TEMP\foundry-storage-readiness-monitor-artifacts-e3c679ed61c7470988279a1b38b74055\monitor-latest.json
monitor artifacts.indexPath: C:\WINDOWS\TEMP\foundry-storage-readiness-monitor-artifacts-e3c679ed61c7470988279a1b38b74055\monitor-index.jsonl
```

同一 outputDir 的磁盘核对：

```text
monitorLatestExists: true
monitorIndexExists: true
monitorIndexRows: 1
quickRepeatIndexRows: 1
quickIndexRows: 2
```

这条 evidence 说明 readiness monitor 现在有三层 artifact：最外层 monitor index、repeat index 和 quick snapshot index。它让后续 cron/CI/运维巡检可以从 `monitor-latest.json` 或 `monitor-index.jsonl` 开始审计；但它仍然只是在本机未配置真实外部系统和真实对象存储的 observation-mode 短窗口中成立。

继续补最外层 monitor status checker：

```powershell
$dir = Join-Path $env:TEMP ("foundry-storage-readiness-monitor-status-" + [guid]::NewGuid().ToString("N"))
npm run storage:readiness:monitor -- --output-dir $dir --repeat-count 2 --skip-operator-ui --interval-ms 250 --require-min-duration-ms 250 --strict
npm run storage:readiness:monitor:status -- --output-dir $dir --strict --require-artifact-index --min-index-rows 1 --min-distinct-index-report-paths 1 --min-repeat-index-rows 1 --min-repeat-distinct-index-report-paths 1 --min-child-quick-index-rows 2 --min-child-quick-distinct-index-report-paths 2 --require-min-duration-ms 250
```

运行时间对应输出中的 UTC `generatedAt: 2026-06-27T21:36:59.409Z`，即北京时间 2026-06-28 05:36:59。结果：

```text
monitor gate ok: true
monitor repeat durationMs: 1688
monitor repeat childQuickArtifacts.statusIndexRows: 2
monitor repeat childQuickArtifacts.statusDistinctIndexReportPaths: 2
monitor status ok: true
monitor status findings: []
monitor status artifacts.verified: true
monitor status artifacts.indexRows: 1
monitor status artifacts.distinctIndexReportPaths: 1
monitor status repeat.childQuickIndexRows: 2
monitor status repeat.childQuickDistinctIndexReportPaths: 2
monitor status status.artifactIndexRows: 1
monitor status status.artifactDistinctIndexReportPaths: 1
```

这条 evidence 证明最外层 monitor artifacts 也能被 strict status checker 复验，并且 checker 会同时检查 repeat 层和 quick snapshot 层的计数门槛。它仍然是本机 observation-mode readiness monitor，不代表真实 Windchill、真实 S3/OSS 或生产长跑已经 ready。

继续补最终一键 monitor status gate：

```powershell
npm run storage:readiness:monitor:gate -- --repeat-count 2 --skip-operator-ui --interval-ms 250 --require-min-duration-ms 250 --strict
```

运行时间对应输出中的 UTC `generatedAt: 2026-06-27T21:40:43.938Z`，即北京时间 2026-06-28 05:40:43。结果：

```text
gate ok: true
outputDir: C:\WINDOWS\TEMP\foundry-storage-readiness-monitor-status-gate-wf9SBp
monitor ok: true
monitor repeatDurationMs: 1729
monitor findings: []
monitor artifacts.reportPath: C:\WINDOWS\TEMP\foundry-storage-readiness-monitor-status-gate-wf9SBp\storage-readiness-monitor-2026-06-27T21-40-43-821Z.json
monitor artifacts.latestPath: C:\WINDOWS\TEMP\foundry-storage-readiness-monitor-status-gate-wf9SBp\monitor-latest.json
monitor artifacts.indexPath: C:\WINDOWS\TEMP\foundry-storage-readiness-monitor-status-gate-wf9SBp\monitor-index.jsonl
monitor repeat.childQuickIndexRows: 2
monitor repeat.childQuickDistinctIndexReportPaths: 2
monitor status.artifactIndexRows: 1
monitor status.artifactDistinctIndexReportPaths: 1
status ok: true
status findings: []
status artifacts.verified: true
status artifacts.indexRows: 1
status artifacts.distinctIndexReportPaths: 1
status repeat.childQuickIndexRows: 2
status repeat.childQuickDistinctIndexReportPaths: 2
```

这条 evidence 把此前两条命令的 monitor run + monitor status 复验收束为一个可调度 gate。它证明的是本机短窗口、observation-mode、三层 artifact 可审计链路；真实外部 source、真实对象存储、生产常驻调度和长跑仍然未被这条 evidence 证明。

继续补 object-store real-bucket preflight artifact/status：

```powershell
$dir = Join-Path $env:TEMP ("foundry-object-store-real-bucket-preflight-" + [guid]::NewGuid().ToString("N"))
node tools/storage/run_storage_object_store_real_bucket_gate.mjs --output-dir $dir --preflight-only
npm run storage:object-store-real-bucket-preflight:status -- --output-dir $dir --strict --require-artifact-index --min-index-rows 1 --min-distinct-index-report-paths 1
```

运行时间对应输出中的 UTC `generatedAt: 2026-06-27T21:46:38.237Z`，即北京时间 2026-06-28 05:46:38。结果：

```text
preflight exit: 1
preflight ok: false
preflight backend: local-fs
preflight findings: backend_not_object_store
preflight artifacts.reportPath: C:\WINDOWS\TEMP\foundry-object-store-real-bucket-preflight-2e7e5c2c280a4824b9395fec7cafed61\storage-object-store-real-bucket-preflight-2026-06-27T21-46-38-237Z.json
preflight artifacts.latestPath: C:\WINDOWS\TEMP\foundry-object-store-real-bucket-preflight-2e7e5c2c280a4824b9395fec7cafed61\real-bucket-preflight-latest.json
preflight artifacts.indexPath: C:\WINDOWS\TEMP\foundry-object-store-real-bucket-preflight-2e7e5c2c280a4824b9395fec7cafed61\real-bucket-preflight-index.jsonl
status ok: true
status artifacts.verified: true
status artifacts.indexRows: 1
status artifacts.distinctIndexReportPaths: 1
status findings: []
```

这条 evidence 说明 real-bucket preflight 的 not-ready 状态现在也能落盘并由 status checker 复验。它不代表真实 S3/OSS bucket ready；恰恰相反，它确认当前本机 backend 仍是 `local-fs`，真实对象存储配置尚未完成。

继续把 object-store real-bucket preflight artifact/status 接回 quick readiness：

```powershell
$dir = Join-Path $env:TEMP ("foundry-storage-readiness-quick-object-preflight-" + [guid]::NewGuid().ToString("N"))
npm run storage:readiness:quick -- --output-dir $dir --skip-operator-ui
```

运行时间对应输出中的 UTC `generatedAt: 2026-06-27T21:50:01.728Z`，即北京时间 2026-06-28 05:50:01。object-store check 摘要：

```text
object-store check status: not_ready
object-store check exitCode: 1
object-store finding: backend_not_object_store
object-store summary.backend: local-fs
object-store summary.artifactStatusOk: true
object-store summary.artifactStatusIndexRows: 1
object-store summary.artifactStatusDistinctIndexReportPaths: 1
object-store summary.outputDir: C:\WINDOWS\TEMP\foundry-storage-readiness-quick-object-preflight-9e16929b7f8147f198564264ff724061\object-store-real-bucket-preflight
```

随后复跑最终 monitor gate：

```powershell
npm run storage:readiness:monitor:gate -- --repeat-count 2 --skip-operator-ui --interval-ms 250 --require-min-duration-ms 250 --strict
```

运行时间对应输出中的 UTC `generatedAt: 2026-06-27T21:50:15.066Z`，即北京时间 2026-06-28 05:50:15。结果：

```text
gate ok: true
monitor repeatDurationMs: 2190
monitor repeat.childQuickIndexRows: 2
monitor repeat.childQuickDistinctIndexReportPaths: 2
status ok: true
status artifacts.verified: true
status artifacts.indexRows: 1
status artifacts.distinctIndexReportPaths: 1
status repeat.childQuickIndexRows: 2
status repeat.childQuickDistinctIndexReportPaths: 2
findings: []
```

这条 evidence 说明最外层 readiness monitor 现在不仅能聚合 object-store preflight 的 not-ready 状态，还能确认该 preflight 自身的 latest/index/report 已被 status checker 复验。边界仍然不变：真实对象存储 backend 尚未配置为 `s3` 或 `oss`。

## 2026-06-28 readiness promotion-mode contract evidence

本轮继续收紧 readiness monitor 的 promotion-mode 合同。新增验证点：`--require-ready` 不能只作为 status checker 的临时阈值，还必须在 artifact 本身留下 `requireReady: true` 证明。这样 CI/部署环境不会误把 observation-mode latest/index/report 当成 promotion-mode 证据。

变更后先跑 focused tests：

```powershell
npm run storage:readiness:quick:status:test
npm run storage:readiness:monitor:status:test
npm run storage:readiness:monitor:gate:test
```

结果：

```text
storage:readiness:quick:status:test: 6 pass
storage:readiness:monitor:status:test: 6 pass
storage:readiness:monitor:gate:test: 4 pass
```

随后复跑 observation-mode monitor status gate：

```powershell
npm run storage:readiness:monitor:gate -- --repeat-count 2 --skip-operator-ui --interval-ms 250 --require-min-duration-ms 250 --strict
```

运行时间对应输出中的 UTC `generatedAt: 2026-06-27T21:54:57.294Z`，即北京时间 2026-06-28 05:54:57。结果：

```text
gate ok: true
requireReady: false
outputDir: C:\WINDOWS\TEMP\foundry-storage-readiness-monitor-status-gate-xqAUoQ
monitor ok: true
monitor repeatDurationMs: 2080
monitor repeat.childQuickIndexRows: 2
monitor repeat.childQuickDistinctIndexReportPaths: 2
monitor status.artifactIndexRows: 1
monitor status.artifactDistinctIndexReportPaths: 1
status ok: true
status artifacts.verified: true
status artifacts.indexRows: 1
status artifacts.distinctIndexReportPaths: 1
status repeat.childQuickIndexRows: 2
status repeat.childQuickDistinctIndexReportPaths: 2
findings: []
```

这证明 observation-mode 没有被收紧破坏：本机外部 source/object-store 仍可报告 `not_ready`，但三层 artifact 链路仍然可复验。

再跑 promotion-mode monitor status gate：

```powershell
npm run storage:readiness:monitor:gate -- --repeat-count 2 --skip-operator-ui --interval-ms 250 --require-min-duration-ms 250 --require-ready --strict
```

运行时间对应输出中的 UTC `generatedAt: 2026-06-27T21:54:56.325Z`，即北京时间 2026-06-28 05:54:56。结果按预期失败：

```text
gate ok: false
requireReady: true
monitor ok: false
monitor exitCode: 1
monitor findings: [repeat_gate_failed, repeat_status_failed]
status ok: false
status exitCode: 1
status findings:
  monitor_not_ok
  monitor_findings_not_empty
  repeat_not_verified
  status_not_verified
  child_quick_artifacts_not_verified
  child_quick_artifacts_not_verified
top-level findings:
  monitor_gate_failed
  monitor_status_failed
```

这条失败是正确边界：当前本机仍未配置真实 external source 和真实 `s3`/`oss` object-store backend，所以 promotion mode 不能通过。重要的是失败产物仍然落盘并被 monitor status checker 复验，且最外层输出明确带有 `requireReady: true`，后续 CI/cron 可以用同一条命令区分 observation 巡检和 promotion 发布门槛。

随后补齐中间 quick-repeat 层的同一合同：repeat index row、repeat status summary、core contract 和 index-tail 复验都纳入 `requireReady`，并在 `--require-ready` 下拒绝 observation-mode repeat artifact。

Focused tests：

```powershell
npm run storage:readiness:quick:repeat:test
npm run storage:readiness:quick:repeat:status:test
npm run storage:readiness:monitor:status:test
npm run storage:readiness:monitor:gate:test
```

结果：

```text
storage:readiness:quick:repeat:test: 7 pass
storage:readiness:quick:repeat:status:test: 6 pass
storage:readiness:monitor:status:test: 6 pass
storage:readiness:monitor:gate:test: 4 pass
```

实跑 repeat observation mode：

```powershell
npm run storage:readiness:quick:repeat -- --repeat-count 2 --skip-operator-ui --interval-ms 250 --require-min-duration-ms 250 --strict
```

运行时间对应输出中的 UTC `generatedAt: 2026-06-27T21:58:27.586Z`，即北京时间 2026-06-28 05:58:27。结果：

```text
repeat ok: true
requireReady: false
durationMs: 2085
completed runs: 2
run 1 summary: total 2, ready 0, notReady 2, failed 0
run 2 summary: total 2, ready 0, notReady 2, failed 0
repeatArtifacts.verified: true
repeatArtifacts.statusIndexRows: 2
repeatArtifacts.statusDistinctIndexReportPaths: 2
status ok: true
status quick.requireReady: false
status artifacts.verified: true
findings: []
```

再实跑 repeat promotion mode：

```powershell
npm run storage:readiness:quick:repeat -- --repeat-count 2 --skip-operator-ui --interval-ms 250 --require-min-duration-ms 250 --require-ready --strict
```

运行时间对应输出中的 UTC `generatedAt: 2026-06-27T21:58:26.440Z`，即北京时间 2026-06-28 05:58:26。结果按预期失败：

```text
repeat ok: false
requireReady: true
completed runs: 1
run 1 ok: false
run 1 summary: total 2, ready 0, notReady 2, failed 0
status quick.requireReady: true
status findings:
  readiness_not_ready
  artifact_index_not_verified
  artifact_index_not_verified
repeat findings:
  repeat_count_not_met
  quick_run_failed
  quick_status_failed
```

这条 evidence 说明 quick-repeat 层现在也能独立区分 observation artifact 和 promotion artifact。当前失败仍然是正确边界：本机缺真实 external source readiness 和真实 object-store backend，所以 promotion repeat 不能完成两轮 ready 快照。

最后回补最内层 quick snapshot 的 index-tail readiness mode contract：`quick-index.jsonl` row 现在记录 `requireReady`，quick status checker 会比较 index tail 与 latest report 的 readiness mode，并新增 drift fixture 证明 report/index mode 不一致会被拒绝。

Focused tests：

```powershell
npm run storage:readiness:quick:test
npm run storage:readiness:quick:status:test
npm run storage:readiness:quick:repeat:status:test
npm run storage:readiness:monitor:gate:test
```

结果：

```text
storage:readiness:quick:test: 5 pass
storage:readiness:quick:status:test: 7 pass
storage:readiness:quick:repeat:status:test: 6 pass
storage:readiness:monitor:gate:test: 4 pass
```

实跑 quick observation mode 并复验 artifact：

```powershell
$dir = Join-Path $env:TEMP ("foundry-storage-readiness-quick-mode-" + [guid]::NewGuid().ToString("N"))
npm run storage:readiness:quick -- --output-dir $dir --skip-operator-ui
npm run storage:readiness:quick:status -- --output-dir $dir --strict --require-artifact-index --min-index-rows 1 --min-distinct-index-report-paths 1
```

运行时间对应 quick 输出中的 UTC `generatedAt: 2026-06-27T22:01:54.626Z`，即北京时间 2026-06-28 06:01:54。结果：

```text
quick ok: true
quick requireReady: false
summary: total 2, ready 0, notReady 2, failed 0
source-mirror-external-preflight: not_ready
object-store-real-bucket-preflight: not_ready
object-store finding: backend_not_object_store
status ok: true
status quick.requireReady: false
status artifacts.verified: true
status artifacts.indexRows: 1
status artifacts.distinctIndexReportPaths: 1
status findings: []
```

这条 evidence 说明最内层 quick snapshot 的 observation artifact 仍然可落盘、可复验，并且 latest/report/index 链路中携带了 observation mode。

继续收紧 promotion status 默认门槛：`--require-ready` 现在会自动启用 artifact/index 复验，调用方不再需要额外传 `--require-artifact-index` 才能证明 timestamped report 和 append-only index tail。覆盖的 status checker 包括 source mirror external preflight、object-store real-bucket preflight、quick readiness、quick-repeat readiness 和 monitor readiness。

Focused tests：

```powershell
npm run storage:readiness:quick:status:test
npm run storage:readiness:quick:repeat:status:test
npm run storage:readiness:monitor:status:test
npm run storage:object-store-real-bucket-preflight:status:test
npm run storage:source-mirror-external-preflight:status:test
```

结果：

```text
storage:readiness:quick:status:test: 7 pass
storage:readiness:quick:repeat:status:test: 6 pass
storage:readiness:monitor:status:test: 6 pass
storage:object-store-real-bucket-preflight:status:test: 5 pass
storage:source-mirror-external-preflight:status:test: 5 pass
```

随后实跑 quick promotion status，不额外传 `--require-artifact-index`：

```powershell
$dir = Join-Path $env:TEMP ("foundry-storage-readiness-quick-promotion-artifact-" + [guid]::NewGuid().ToString("N"))
npm run storage:readiness:quick -- --output-dir $dir --skip-operator-ui --require-ready --strict
npm run storage:readiness:quick:status -- --output-dir $dir --require-ready --strict
```

运行时间对应 quick 输出中的 UTC `generatedAt: 2026-06-27T22:04:55.441Z`，即北京时间 2026-06-28 06:04:55。结果按预期失败，但 artifact 已自动复验：

```text
quick status ok: false
quick status quick.requireReady: true
quick status quick.notReady: 2
quick status artifacts.verified: true
quick status artifacts.indexRows: 1
quick status artifacts.distinctIndexReportPaths: 1
finding: readiness_not_ready
```

这条 evidence 证明 promotion status 现在默认会复验 artifact/index；失败原因只剩真实外部 source 和真实 object-store backend 尚未 ready。

继续收紧 source mirror external preflight 的 promotion 语义：`--require-ready` 现在会默认要求 `projectCount >= 1`，并且 warnings 必须为空。这样真实外部 source 不会因为只有 URL/credentials 而被误判为 production-ready；必须同时证明项目 scope 已配置。

Focused test：

```powershell
npm run storage:source-mirror-external-preflight:status:test
```

结果：

```text
storage:source-mirror-external-preflight:status:test: 6 pass
```

新增覆盖：

```text
source mirror external preflight status requires project scope in ready mode
```

这条测试构造了显式 URL/username/password 但没有 `PLATFORM_WINDCHILL_PROJECT_IDS` 的环境。preflight 自身可以只有 warning，但 status checker 在 `--require-ready` 下会失败，并报告：

```text
project_scope_not_verified
warnings_not_verified
```

因此 source promotion 的边界现在更明确：真实同步源必须有显式凭据、至少一个项目 scope、无 warning，并且 artifact/index 链路可复验。

随后在本机缺 Windchill 配置的环境下实跑 source preflight + promotion status：

```powershell
$dir = Join-Path $env:TEMP ("foundry-source-preflight-promotion-" + [guid]::NewGuid().ToString("N"))
npm run storage:source-mirror-external-preflight -- --output-dir $dir
npm run storage:source-mirror-external-preflight:status -- --output-dir $dir --require-ready --strict
```

运行时间对应 preflight 输出中的 UTC `generatedAt: 2026-06-27T22:08:17.296Z`，即北京时间 2026-06-28 06:08:17。结果按预期失败：

```text
preflight ok: false
source.baseUrlConfigured: false
source.credentialsMode: missing
source.projectCount: 0
preflight findings:
  base_url_missing
  credentials_missing
preflight warnings:
  project_scope_missing
status ok: false
status artifacts.verified: true
status artifacts.indexRows: 1
status findings:
  source_not_ready
  credentials_not_verified
  project_scope_not_verified
  warnings_not_verified
```

这条 evidence 说明 source promotion status 现在同时证明两件事：artifact/index 链路是完整的；当前环境确实因为缺 base URL、显式凭据和项目 scope 而不能 promotion-ready。

继续收紧 object-store real-bucket preflight promotion 语义：`--require-ready` 现在要求外层 report `ok: true`、`phase: preflight`，并且 warnings 必须为空；确认阶段 artifact 或带 warning 的 preflight 不能冒充 ready。显式 access key 仍保留为独立的 `--require-explicit-credentials`，因为云上 ambient credential 可能是正确的生产部署方式。

Focused test：

```powershell
npm run storage:object-store-real-bucket-preflight:status:test
```

结果：

```text
storage:object-store-real-bucket-preflight:status:test: 7 pass
```

新增覆盖：

```text
object-store real-bucket preflight status rejects warnings in ready mode
object-store real-bucket preflight status rejects confirmation phase in ready mode
```

随后在本机 `local-fs` 后端下实跑 object-store preflight + promotion status：

```powershell
$dir = Join-Path $env:TEMP ("foundry-object-preflight-promotion-" + [guid]::NewGuid().ToString("N"))
node tools/storage/run_storage_object_store_real_bucket_gate.mjs --output-dir $dir --preflight-only
npm run storage:object-store-real-bucket-preflight:status -- --output-dir $dir --require-ready --strict
```

运行时间对应 preflight 输出中的 UTC `generatedAt: 2026-06-27T22:10:24.282Z`，即北京时间 2026-06-28 06:10:24。结果按预期失败：

```text
preflight ok: false
preflight phase: preflight
preflight backend: local-fs
preflight bucketConfigured: false
preflight credentialsMode: ambient
preflight findings:
  backend_not_object_store
status ok: false
status artifacts.verified: true
status artifacts.indexRows: 1
status findings:
  report_not_ready
  preflight_not_ready
  backend_not_verified
  bucket_not_verified
```

这条 evidence 说明 object-store promotion status 现在也同时证明两件事：artifact/index 链路完整；当前环境确实因为后端仍是 `local-fs` 且未配置真实 bucket 而不能 promotion-ready。

随后把 object-store promotion status 语义接回 quick readiness 聚合层。`storage:readiness:quick -- --require-ready` 现在调用 object-store preflight status 时也传入 `--require-ready`，并在 summary 中区分 `artifactStatusOk` 和 `artifactStatusVerified`。

Focused test：

```powershell
npm run storage:readiness:quick:test
```

结果：

```text
storage:readiness:quick:test: 5 pass
```

随后实跑 quick promotion：

```powershell
$dir = Join-Path $env:TEMP ("foundry-storage-readiness-quick-object-promotion-" + [guid]::NewGuid().ToString("N"))
npm run storage:readiness:quick -- --output-dir $dir --skip-operator-ui --require-ready --strict
```

运行时间对应 quick 输出中的 UTC `generatedAt: 2026-06-27T22:12:57.021Z`，即北京时间 2026-06-28 06:12:57。结果按预期失败，但没有把真实依赖 not-ready 误归类成检查失败：

```text
quick ok: false
summary.total: 2
summary.notReady: 2
summary.failed: 0
source-mirror-external-preflight.status: not_ready
object-store-real-bucket-preflight.status: not_ready
object-store artifactStatusOk: false
object-store artifactStatusVerified: true
object-store artifactStatusIndexRows: 1
object-store artifactStatusDistinctIndexReportPaths: 1
object-store artifactStatusFindings:
  report_not_ready
  preflight_not_ready
  backend_not_verified
  bucket_not_verified
```

这条 evidence 说明 quick promotion 现在能区分两种失败：真实外部依赖未 ready 是 `not_ready`；只有 artifact/index 无法复验才是 `failed`。

随后把同一语义补齐到 source mirror external preflight 的 quick summary：source check summary 现在暴露 `artifactStatusOk`、`artifactStatusVerified` 和 `latestPreflightReportMatched`。

Focused test：

```powershell
npm run storage:readiness:quick:test
```

结果：

```text
storage:readiness:quick:test: 6 pass
```

随后实跑 quick promotion：

```powershell
$dir = Join-Path $env:TEMP ("foundry-storage-readiness-quick-source-artifact-" + [guid]::NewGuid().ToString("N"))
npm run storage:readiness:quick -- --output-dir $dir --skip-operator-ui --require-ready --strict
```

运行时间对应 quick 输出中的 UTC `generatedAt: 2026-06-27T22:16:08.823Z`，即北京时间 2026-06-28 06:16:08。结果按预期失败，但 source 和 object-store 都保持 `not_ready` 而不是 `failed`：

```text
quick ok: false
summary.total: 2
summary.notReady: 2
summary.failed: 0
source artifactStatusOk: false
source artifactStatusVerified: true
source latestPreflightReportMatched: true
source statusFindings:
  source_not_ready
  credentials_not_verified
  project_scope_not_verified
  warnings_not_verified
object-store artifactStatusOk: false
object-store artifactStatusVerified: true
```

这条 evidence 说明 quick readiness 聚合现在对两条外部依赖都能区分：外部依赖未 ready 是 readiness blocker；artifact/index 无法复验才是检查基础设施失败。

最后把 promotion-mode 固化为 npm 入口：

```powershell
npm run storage:readiness:promotion:gate -- --repeat-count 2 --skip-operator-ui --interval-ms 250 --require-min-duration-ms 250
```

该脚本等价于 `storage:readiness:monitor:gate` 默认追加 `--require-ready --strict`。它用于 CI/部署 promotion；日常本机巡检继续使用 observation-mode 的 `storage:readiness:monitor:gate`。

验证 package script 存在：

```powershell
node -e "const pkg=require('./package.json'); if(!pkg.scripts['storage:readiness:promotion:gate']) process.exit(1); console.log(pkg.scripts['storage:readiness:promotion:gate'])"
```

输出：

```text
node tools/storage/run_storage_readiness_monitor_status_gate.mjs --require-ready --strict
```

随后对比 observation 与 promotion：

```powershell
npm run storage:readiness:monitor:gate -- --repeat-count 2 --skip-operator-ui --interval-ms 250 --require-min-duration-ms 250 --strict
npm run storage:readiness:promotion:gate -- --repeat-count 2 --skip-operator-ui --interval-ms 250 --require-min-duration-ms 250
```

运行时间分别对应 UTC `generatedAt: 2026-06-28T05:19:32.704Z` 和 `2026-06-28T05:19:31.377Z`，即北京时间 2026-06-28 13:19:32 和 13:19:31。结果：

```text
observation gate ok: true
observation requireReady: false
observation status.artifacts.verified: true

promotion gate ok: false
promotion requireReady: true
promotion status.artifacts.verified: true
promotion findings:
  monitor_gate_failed
  monitor_status_failed
```

这证明固定 promotion 入口已经可用于 CI/部署：当前本机因为真实 source/object-store 未 ready 会失败，但失败证据仍然落盘并被最外层 status checker 复验。

随后把 promotion npm 入口纳入 `storage:readiness:monitor:gate:test` 的回归保护，避免后续误删 `--require-ready` 或 `--strict`：

```powershell
npm run storage:readiness:monitor:gate:test
```

结果：

```text
storage readiness promotion gate package script stays strict and ready-required: pass
storage:readiness:monitor:gate:test: 5 pass
```

## 2026-06-28 quick readiness 接入 materialization server gate

本轮把已有的 materialization scheduler server gate 接入 `storage:readiness:quick`，让 quick/monitor
readiness snapshot 同时覆盖外部 preflight 和本地 worker/server 运行语义。

新增单元覆盖：
```powershell
npm run storage:readiness:quick:test
```

结果：
```text
storage readiness quick gate builds materialization scheduler server output path: pass
storage readiness quick gate summarizes materialization scheduler findings: pass
storage:readiness:quick:test: 8 pass
```

实际 quick readiness：
```powershell
npm run storage:readiness:quick -- --skip-operator-ui --strict
```

运行时间对应 quick 输出中的 UTC `generatedAt: 2026-06-28T05:26:56.950Z`，即北京时间
2026-06-28 13:26:56。结果：
```text
quick ok: true
summary.total: 3
summary.ready: 1
summary.notReady: 2
summary.failed: 0
materialization-scheduler-server status: ready
materialization artifactVerified: true
materialization latestHarnessReportMatched: true
materialization minDurationMs: 4159
materialization totalTicks: 4
materialization totalCompletedTicks: 2
materialization totalRuntimeRequeueCount: 1
source-mirror-external-preflight status: not_ready
object-store-real-bucket-preflight status: not_ready
```

quick status 复验：
```powershell
npm run storage:readiness:quick:status -- --strict --require-artifact-index --min-index-rows 1 --min-distinct-index-report-paths 1
```

结果：
```text
storage_readiness_quick_status ok: true
summary.quick.total: 3
summary.quick.ready: 1
summary.quick.notReady: 2
summary.artifacts.verified: true
checks include materialization-scheduler-server: ready
```

最外层 monitor gate 复验：
```powershell
npm run storage:readiness:monitor:gate -- --repeat-count 1 --skip-operator-ui --interval-ms 250 --require-min-duration-ms 250 --strict
```

运行时间对应 UTC `generatedAt: 2026-06-28T05:27:18.102Z`，即北京时间
2026-06-28 13:27:18。结果：
```text
storage_readiness_monitor_status_gate ok: true
repeatCount: 1
repeatDurationMs: 9283
monitor.repeat.childQuickIndexRows: 1
monitor.repeat.childQuickDistinctIndexReportPaths: 1
status.artifacts.verified: true
```

这条证据说明 materialization scheduler server 已经进入 quick/readiness/monitor 的统一 artifact
链：外部 source 和 object-store 仍按 observation-mode 暴露 `not_ready`，而本地 worker/server
语义在同一份 quick snapshot 中保持 `ready`。

## 2026-06-28 quick readiness 接入 source mirror replay server gate

本轮继续把已有的 `storage:source-mirror-replay-server-gate` 接入 `storage:readiness:quick`，
让 quick/monitor readiness snapshot 同时覆盖 source 外部配置 preflight 和本地 source replay
worker/server 运行语义。

先确认独立 gate 在当前工作区可用：
```powershell
npm run storage:source-mirror-replay-server-gate -- --repeat-count 1 --required-ticks 4 --min-live-duration-ms 0 --require-finished-within-ms 120000
```

运行时间对应 UTC `generatedAt` 附近的 `2026-06-28T05:29:36Z`，即北京时间
2026-06-28 13:29:36。结果：
```text
storage_source_mirror_replay_server_gate ok: true
repeatCount: 1
repeatArtifacts.latestHarnessReportMatched: true
repeatArtifacts.statusIndexRows: 1
repeatReplay.runCount: 1
repeatReplay.minDurationMs: 4152
repeatReplay.totalSchedulerTicks: 4
repeatReplay.totalConnectorCalls: 1
firstReplay checkpointReady: 1
firstReplay replayRequired: 0
firstReplay governedDatasetKernelReadStatus: ready
firstReplay mirroredRowsActive: 1
```

新增 quick gate 单元覆盖：
```powershell
npm run storage:readiness:quick:test
```

结果：
```text
storage readiness quick gate builds source mirror replay server output path: pass
storage readiness quick gate summarizes source mirror replay findings: pass
storage:readiness:quick:test: 10 pass
```

实际 quick readiness：
```powershell
npm run storage:readiness:quick -- --skip-operator-ui --strict
```

运行时间对应 quick 输出中的 UTC `generatedAt: 2026-06-28T05:31:05.531Z`，即北京时间
2026-06-28 13:31:05。结果：
```text
quick ok: true
summary.total: 4
summary.ready: 2
summary.notReady: 2
summary.failed: 0
source-mirror-external-preflight status: not_ready
source-mirror-replay-server status: ready
source replay artifactVerified: true
source replay latestHarnessReportMatched: true
source replay minDurationMs: 4049
source replay totalSchedulerTicks: 4
source replay totalConnectorCalls: 1
object-store-real-bucket-preflight status: not_ready
materialization-scheduler-server status: ready
```

quick status 复验：
```powershell
npm run storage:readiness:quick:status -- --strict --require-artifact-index --min-index-rows 1 --min-distinct-index-report-paths 1
```

结果：
```text
storage_readiness_quick_status ok: true
summary.quick.total: 4
summary.quick.ready: 2
summary.quick.notReady: 2
summary.artifacts.verified: true
checks include source-mirror-replay-server: ready
```

最外层 monitor gate 复验：
```powershell
npm run storage:readiness:monitor:gate -- --repeat-count 1 --skip-operator-ui --interval-ms 250 --require-min-duration-ms 250 --strict
```

运行时间对应 UTC `generatedAt: 2026-06-28T05:31:33.518Z`，即北京时间
2026-06-28 13:31:33。结果：
```text
storage_readiness_monitor_status_gate ok: true
repeatCount: 1
repeatDurationMs: 16494
monitor.repeat.childQuickIndexRows: 1
monitor.repeat.childQuickDistinctIndexReportPaths: 1
status.artifacts.verified: true
```

这条证据说明 source mirror replay server 也已进入 quick/readiness/monitor 的统一 artifact
链。现在同一份 quick snapshot 可以区分：真实外部 source preflight 未配置是 `not_ready`，
本地 source replay worker/server 语义仍是 `ready`。

## 2026-06-28 quick readiness 接入 incremental persistence semantics

本轮把底层 incremental stream 语义测试固化为 readiness check。该测试覆盖 transaction id
immutability、checkpoint monotonicity、projection lease token、checkpoint-based batch claim、
active-token-only batch completion、projection health lag 和 materialization job claim。

新增 npm 入口：
```powershell
npm run storage:incremental-readiness:test
```

结果：
```text
platform persistence incremental stream semantics: pass
keeps transaction ids immutable and checkpoint progress monotonic: pass
coordinates projection workers with token-guarded leases: pass
claims a projection lease and reads the next transaction page from the checkpoint: pass
completes a projection batch only with the active lease token: pass
reports projection health from checkpoints, leases, and transaction stream heads: pass
queues and claims materialization jobs through the persistence extension: pass
storage:incremental-readiness:test: 6 pass
```

quick gate 单元覆盖：
```powershell
npm run storage:readiness:quick:test
```

结果：
```text
storage incremental readiness package script runs persistence incremental test: pass
storage readiness quick gate index row captures summary and check statuses: pass
storage:readiness:quick:test: 11 pass
```

实际 quick readiness：
```powershell
npm run storage:readiness:quick -- --skip-operator-ui --strict
```

运行时间对应 quick 输出中的 UTC `generatedAt: 2026-06-28T05:35:15.185Z`，即北京时间
2026-06-28 13:35:15。结果：
```text
quick ok: true
summary.total: 5
summary.ready: 3
summary.notReady: 2
summary.failed: 0
source-mirror-external-preflight status: not_ready
source-mirror-replay-server status: ready
incremental-persistence-semantics status: ready
object-store-real-bucket-preflight status: not_ready
materialization-scheduler-server status: ready
```

顺序 quick status 复验：
```powershell
npm run storage:readiness:quick:status -- --strict --require-artifact-index --min-index-rows 1 --min-distinct-index-report-paths 1
```

结果：
```text
storage_readiness_quick_status ok: true
summary.quick.total: 5
summary.quick.ready: 3
summary.quick.notReady: 2
summary.artifacts.verified: true
checks include incremental-persistence-semantics: ready
```

最外层 monitor gate 复验：
```powershell
npm run storage:readiness:monitor:gate -- --repeat-count 1 --skip-operator-ui --interval-ms 250 --require-min-duration-ms 250 --strict
```

运行时间对应 UTC `generatedAt: 2026-06-28T05:35:46.813Z`，即北京时间
2026-06-28 13:35:46。结果：
```text
storage_readiness_monitor_status_gate ok: true
repeatCount: 1
repeatDurationMs: 17394
monitor.repeat.childQuickIndexRows: 1
monitor.repeat.childQuickDistinctIndexReportPaths: 1
status.artifacts.verified: true
```

这条证据没有声称真实外部 CDC 长跑已经完成；它证明 CDC/增量同步所依赖的底层 persistence
incremental semantics 已进入 quick/readiness/monitor 的统一 artifact 链。

## 2026-06-28 quick readiness required-check 合同

本轮继续收紧 quick status：新增 `--require-check <id>`，并让 quick repeat gate 默认要求当前
五个 quick checks 都存在。这样即使 summary 与 index 自洽，也不能用缺少某条 readiness 证据的
artifact 通过 repeat/monitor 链。

新增/更新单元覆盖：
```powershell
npm run storage:readiness:quick:status:test
npm run storage:readiness:quick:repeat:test
npm run storage:readiness:quick:test
```

结果：
```text
storage readiness quick status rejects missing required checks: pass
storage readiness quick repeat gate builds status args with repeat thresholds: pass
storage:readiness:quick:status:test: 8 pass
storage:readiness:quick:repeat:test: 7 pass
storage:readiness:quick:test: 11 pass
```

实际 repeat gate 复验：
```powershell
npm run storage:readiness:quick:repeat -- --repeat-count 1 --skip-operator-ui --strict-children --strict
```

运行时间对应 UTC `generatedAt: 2026-06-28T05:41:13.179Z`，即北京时间
2026-06-28 13:41:13。结果：
```text
storage_readiness_quick_repeat_gate ok: true
status.summary.quick.total: 5
status.summary.quick.ready: 3
status.summary.quick.notReady: 2
status.findings: []
status checks:
  source-mirror-external-preflight
  source-mirror-replay-server
  incremental-persistence-semantics
  object-store-real-bucket-preflight
  materialization-scheduler-server
```

最外层 monitor gate 复验：
```powershell
npm run storage:readiness:monitor:gate -- --repeat-count 1 --skip-operator-ui --interval-ms 250 --require-min-duration-ms 250 --strict
```

运行时间对应 UTC `generatedAt: 2026-06-28T05:41:33.722Z`，即北京时间
2026-06-28 13:41:33。结果：
```text
storage_readiness_monitor_status_gate ok: true
repeatCount: 1
repeatDurationMs: 19579
status.artifacts.verified: true
status.findings: []
```

这条证据证明 quick/readiness/monitor 链现在不仅校验 artifact append-log，也校验 quick snapshot
必须包含当前五条 readiness evidence。

## 2026-06-28 quick repeat required-check artifact 复验

本轮继续把 required-check 合同落到 repeat artifact 自身：repeat report/index 会记录
`requiredQuickCheckIds`，quick repeat status 支持 `--require-child-quick-check <id>`，monitor gate
会默认要求当前五条 child quick checks。

新增/更新单元覆盖：
```powershell
npm run storage:readiness:quick:repeat:test
npm run storage:readiness:quick:repeat:status:test
npm run storage:readiness:monitor:test
```

结果：
```text
storage readiness quick repeat gate index row captures outer repeat artifact summary: pass
storage readiness quick repeat status rejects missing required child quick checks: pass
storage readiness monitor gate builds repeat and status commands: pass
storage:readiness:quick:repeat:test: 7 pass
storage:readiness:quick:repeat:status:test: 7 pass
storage:readiness:monitor:test: 5 pass
```

实际 repeat gate 复验：
```powershell
npm run storage:readiness:quick:repeat -- --repeat-count 1 --skip-operator-ui --strict-children --strict
```

运行时间对应 UTC `generatedAt: 2026-06-28T05:45:45.794Z`，即北京时间
2026-06-28 13:45:45。结果：
```text
storage_readiness_quick_repeat_gate ok: true
requiredQuickCheckIds:
  source-mirror-external-preflight
  source-mirror-replay-server
  incremental-persistence-semantics
  object-store-real-bucket-preflight
  materialization-scheduler-server
status.summary.quick.total: 5
status.summary.quick.ready: 3
status.summary.quick.notReady: 2
status.findings: []
repeatArtifacts.verified: true
```

最外层 monitor gate 复验：
```powershell
npm run storage:readiness:monitor:gate -- --repeat-count 1 --skip-operator-ui --interval-ms 250 --require-min-duration-ms 250 --strict
```

运行时间对应 UTC `generatedAt: 2026-06-28T05:46:06.775Z`，即北京时间
2026-06-28 13:46:06。结果：
```text
storage_readiness_monitor_status_gate ok: true
repeatCount: 1
repeatDurationMs: 20078
status.artifacts.verified: true
status.findings: []
```

这条证据说明 required-check 合同现在不只存在于命令参数里，也进入 repeat artifact 和 repeat
status/monitor 复验链。

## 2026-06-28 monitor required-check summary 复验

本轮把 required-check list 继续汇总到最外层 monitor/status 输出，使 `storage:readiness:monitor:gate`
的 JSON 结果可以直接展示五条 readiness evidence。

新增/更新单元覆盖：
```powershell
npm run storage:readiness:monitor:test
npm run storage:readiness:monitor:status:test
npm run storage:readiness:monitor:gate:test
```

结果：
```text
storage readiness monitor status rejects required child quick check drift: pass
storage readiness monitor status gate summarizes monitor and status evidence: pass
storage:readiness:monitor:test: 5 pass
storage:readiness:monitor:status:test: 7 pass
storage:readiness:monitor:gate:test: 5 pass
```

实际最外层 monitor gate：
```powershell
npm run storage:readiness:monitor:gate -- --repeat-count 1 --skip-operator-ui --interval-ms 250 --require-min-duration-ms 250 --strict
```

运行时间对应 UTC `generatedAt: 2026-06-28T05:51:05.678Z`，即北京时间
2026-06-28 13:51:05。结果：
```text
storage_readiness_monitor_status_gate ok: true
monitor.repeat.requiredQuickCheckIds:
  source-mirror-external-preflight
  source-mirror-replay-server
  incremental-persistence-semantics
  object-store-real-bucket-preflight
  materialization-scheduler-server
status.repeat.requiredQuickCheckIds:
  source-mirror-external-preflight
  source-mirror-replay-server
  incremental-persistence-semantics
  object-store-real-bucket-preflight
  materialization-scheduler-server
status.status.requiredQuickCheckIds:
  source-mirror-external-preflight
  source-mirror-replay-server
  incremental-persistence-semantics
  object-store-real-bucket-preflight
  materialization-scheduler-server
status.findings: []
```

这条证据说明最外层 readiness monitor 现在可以直接证明 required-check contract，避免只看
monitor 输出时漏掉 evidence 面退化。

## 2026-06-28 monitor child-check status summary 复验

本轮继续把 child quick check 的 id/status/findings 冒泡到最外层 monitor/status gate 输出。

新增/更新单元覆盖：
```powershell
npm run storage:readiness:quick:repeat:status:test
npm run storage:readiness:monitor:test
npm run storage:readiness:monitor:status:test
npm run storage:readiness:monitor:gate:test
```

结果：
```text
storage readiness quick repeat status accepts verified outer and child artifacts: pass
storage readiness monitor gate summarizes repeat and status evidence: pass
storage readiness monitor status accepts verified monitor artifacts: pass
storage readiness monitor status gate summarizes monitor and status evidence: pass
storage:readiness:quick:repeat:status:test: 7 pass
storage:readiness:monitor:test: 5 pass
storage:readiness:monitor:status:test: 7 pass
storage:readiness:monitor:gate:test: 5 pass
```

实际最外层 monitor gate：
```powershell
npm run storage:readiness:monitor:gate -- --repeat-count 1 --skip-operator-ui --interval-ms 250 --require-min-duration-ms 250 --strict
```

运行时间对应 UTC `generatedAt: 2026-06-28T05:55:33.428Z`，即北京时间
2026-06-28 13:55:33。结果：
```text
storage_readiness_monitor_status_gate ok: true
monitor.repeat.childQuickChecks:
  source-mirror-external-preflight: not_ready
  source-mirror-replay-server: ready
  incremental-persistence-semantics: ready
  object-store-real-bucket-preflight: not_ready backend_not_object_store
  materialization-scheduler-server: ready
status.repeat.childQuickChecks: same five statuses
status.status.childQuickChecks: same five statuses
status.findings: []
```

这条证据说明最外层 readiness monitor 现在不仅能证明 required-check list，也能直接展示每条
readiness evidence 的当前状态。

## 2026-06-28 monitor readiness summary 复验

本轮继续在最外层 monitor/status gate 输出顶层 `readinessSummary`，把 child quick check
状态压缩成计数和 blocker 列表。

新增/更新单元覆盖：
```powershell
npm run storage:readiness:monitor:gate:test
```

结果：
```text
storage readiness monitor status gate summarizes child quick readiness: pass
storage:readiness:monitor:gate:test: 6 pass
```

实际最外层 monitor gate：
```powershell
npm run storage:readiness:monitor:gate -- --repeat-count 1 --skip-operator-ui --interval-ms 250 --require-min-duration-ms 250 --strict
```

运行时间对应 UTC `generatedAt: 2026-06-28T05:59:30.052Z`，即北京时间
2026-06-28 13:59:30。结果：
```text
storage_readiness_monitor_status_gate ok: true
readinessSummary.total: 5
readinessSummary.ready: 3
readinessSummary.notReady: 2
readinessSummary.warning: 0
readinessSummary.failed: 0
readinessSummary.blockers:
  source-mirror-external-preflight: not_ready
  object-store-real-bucket-preflight: not_ready backend_not_object_store
status.findings: []
```

这条证据说明最外层 readiness monitor 现在既能展开五条 evidence，也能直接给出
promotion 前剩余 blocker 的短摘要。

## 2026-06-28 required-check 单一来源复验

本轮把五条 required quick checks 从 quick-repeat、monitor、monitor-status-gate 三处脚本复制
收敛到 `tools/storage/storage_readiness_required_checks.mjs`。生产脚本仍保持原来的对外字段名，只把
required check 参数生成改为共享 helper。

针对性单元覆盖：
```powershell
npm run storage:readiness:quick:repeat:test
npm run storage:readiness:monitor:test
npm run storage:readiness:monitor:gate:test
```

结果：
```text
storage:readiness:quick:repeat:test: 7 pass
storage:readiness:monitor:test: 5 pass
storage:readiness:monitor:gate:test: 6 pass
```

实际最外层 monitor gate：
```powershell
npm run storage:readiness:monitor:gate -- --repeat-count 1 --skip-operator-ui --interval-ms 250 --require-min-duration-ms 250 --strict
```

运行时间对应 UTC `generatedAt: 2026-06-28T06:02:32.796Z`，即北京时间
2026-06-28 14:02:32。结果：
```text
storage_readiness_monitor_status_gate ok: true
requiredQuickCheckIds:
  source-mirror-external-preflight
  source-mirror-replay-server
  incremental-persistence-semantics
  object-store-real-bucket-preflight
  materialization-scheduler-server
readinessSummary.total: 5
readinessSummary.ready: 3
readinessSummary.notReady: 2
readinessSummary.blockers:
  source-mirror-external-preflight: not_ready
  object-store-real-bucket-preflight: not_ready backend_not_object_store
status.findings: []
```

这条证据说明 required-check 单一来源没有改变 readiness 结果，三层 gate 仍能完整传递同一份五项
evidence 合同。

## 2026-06-28 quick snapshot required-check contract 复验

本轮把 `requiredQuickCheckIds` 继续写入最内层 quick snapshot，并由 quick status checker 复验
latest/timestamped/index tail 的 required list 一致性。

针对性单元覆盖：
```powershell
npm run storage:readiness:quick:test
npm run storage:readiness:quick:status:test
npm run storage:readiness:quick:repeat:test
npm run storage:readiness:monitor:test
```

结果：
```text
storage:readiness:quick:test: 11 pass
storage:readiness:quick:status:test: 9 pass
storage:readiness:quick:repeat:test: 7 pass
storage:readiness:monitor:test: 5 pass
```

实际 quick observation：
```powershell
npm run storage:readiness:quick -- --skip-operator-ui --strict
```

运行时间对应 UTC `generatedAt: 2026-06-28T06:05:26.545Z`，即北京时间
2026-06-28 14:05:26。结果：
```text
storage_readiness_quick_gate ok: true
requiredQuickCheckIds:
  source-mirror-external-preflight
  source-mirror-replay-server
  incremental-persistence-semantics
  object-store-real-bucket-preflight
  materialization-scheduler-server
summary.total: 5
summary.ready: 3
summary.notReady: 2
object-store-real-bucket-preflight finding: backend_not_object_store
```

随后直接复验 quick artifact/index：
```powershell
npm run storage:readiness:quick:status -- --strict --require-artifact-index --min-index-rows 1 --min-distinct-index-report-paths 1 --require-check source-mirror-external-preflight --require-check source-mirror-replay-server --require-check incremental-persistence-semantics --require-check object-store-real-bucket-preflight --require-check materialization-scheduler-server
```

结果：
```text
storage_readiness_quick_status ok: true
summary.quick.requiredQuickCheckIds: same five ids
summary.quick.total: 5
summary.quick.ready: 3
summary.quick.notReady: 2
summary.artifacts.verified: true
summary.artifacts.indexRows: 5
summary.artifacts.distinctIndexReportPaths: 5
findings: []
```

这条证据说明最内层 quick snapshot 已经能独立证明 required-check 合同，并且 index tail 与
latest/timestamped report 没有漂移。

外层 monitor/status gate 也在同一改动后复验通过：
```powershell
npm run storage:readiness:monitor:status:test
npm run storage:readiness:monitor:gate:test
npm run storage:readiness:monitor:gate -- --repeat-count 1 --skip-operator-ui --interval-ms 250 --require-min-duration-ms 250 --strict
```

结果：
```text
storage:readiness:monitor:status:test: 7 pass
storage:readiness:monitor:gate:test: 6 pass
storage_readiness_monitor_status_gate generatedAt: 2026-06-28T06:06:48.363Z
storage_readiness_monitor_status_gate ok: true
readinessSummary.ready: 3
readinessSummary.notReady: 2
readinessSummary.blockers:
  source-mirror-external-preflight: not_ready
  object-store-real-bucket-preflight: not_ready backend_not_object_store
findings: []
```

## 2026-06-28 quick-repeat child required-check drift 复验

本轮继续把 quick snapshot 的 `requiredQuickCheckIds` 与 quick-repeat/monitor 层的 required list
做一致性复验，并把 child quick required list 冒泡到最外层 monitor status gate 输出。

新增/更新单元覆盖：
```powershell
npm run storage:readiness:quick:repeat:status:test
npm run storage:readiness:monitor:test
npm run storage:readiness:monitor:status:test
npm run storage:readiness:monitor:gate:test
```

结果：
```text
storage readiness quick repeat status rejects child quick required-check drift: pass
storage readiness monitor status rejects child quick required-check drift: pass
storage:readiness:quick:repeat:status:test: 8 pass
storage:readiness:monitor:test: 5 pass
storage:readiness:monitor:status:test: 8 pass
storage:readiness:monitor:gate:test: 6 pass
```

实际最外层 monitor gate：
```powershell
npm run storage:readiness:monitor:gate -- --repeat-count 1 --skip-operator-ui --interval-ms 250 --require-min-duration-ms 250 --strict
```

运行时间对应 UTC `generatedAt: 2026-06-28T06:14:34.173Z`，即北京时间
2026-06-28 14:14:34。结果：
```text
storage_readiness_monitor_status_gate ok: true
monitor.repeat.requiredQuickCheckIds: same five ids
monitor.repeat.childQuickRequiredCheckIds: same five ids
status.repeat.requiredQuickCheckIds: same five ids
status.repeat.childQuickRequiredCheckIds: same five ids
status.status.requiredQuickCheckIds: same five ids
status.status.childQuickRequiredCheckIds: same five ids
readinessSummary.ready: 3
readinessSummary.notReady: 2
readinessSummary.blockers:
  source-mirror-external-preflight: not_ready
  object-store-real-bucket-preflight: not_ready backend_not_object_store
findings: []
```

这条证据说明 quick snapshot 记录的 required-check 合同已经贯穿 quick-repeat、monitor status 和
最外层 status gate，且三处 exposed required list 没有漂移。

## 2026-06-28 promotion-mode blocker summary 复验

本轮针对 promotion-mode 的失败输出做了 blocker 摘要去重：底层 child quick check 仍保留 repeat
明细，顶层 `readinessSummary.blockers[*].findings` 只保留唯一 finding code。

单元覆盖：
```powershell
npm run storage:readiness:monitor:gate:test
```

结果：
```text
storage readiness monitor status gate summarizes child quick readiness: pass
storage:readiness:monitor:gate:test: 6 pass
```

实际 promotion-mode 复验：
```powershell
npm run storage:readiness:monitor:gate -- --repeat-count 1 --skip-operator-ui --interval-ms 250 --require-min-duration-ms 250 --require-ready
```

运行时间对应 UTC `generatedAt: 2026-06-28T06:17:30.626Z`，即北京时间
2026-06-28 14:17:30。结果：
```text
storage_readiness_monitor_status_gate ok: false
requireReady: true
findings:
  monitor_gate_failed
  monitor_status_failed
readinessSummary.ready: 3
readinessSummary.notReady: 2
readinessSummary.blockers:
  source-mirror-external-preflight:
    repeat_source_not_ready
    repeat_credentials_not_verified
    repeat_project_scope_not_verified
    repeat_warnings_not_verified
  object-store-real-bucket-preflight:
    backend_not_object_store
```

这条失败是预期的发布门槛边界：当前本机仍未配置真实外部 source 与真实对象桶；但顶层摘要现在
可以直接告诉发布流程还差哪两类外部依赖，而不会被 repeat finding 重复项淹没。

## 2026-06-28 observation-mode source blocker findings 复验

本轮把 source preflight 的 `sourceFindings/sourceWarnings` 汇入 quick check `findings`，使
observation-mode 的 blocker 摘要也能直接展示 source 缺口。

单元覆盖：
```powershell
npm run storage:readiness:quick:test
npm run storage:readiness:quick:status:test
```

结果：
```text
storage readiness quick gate surfaces source preflight blocker findings: pass
storage:readiness:quick:test: 12 pass
storage:readiness:quick:status:test: 9 pass
```

实际 quick observation：
```powershell
npm run storage:readiness:quick -- --skip-operator-ui --strict
```

运行时间对应 UTC `generatedAt: 2026-06-28T06:20:40.288Z`，即北京时间
2026-06-28 14:20:40。结果：
```text
source-mirror-external-preflight.status: not_ready
source-mirror-external-preflight.findings:
  base_url_missing
  credentials_missing
  project_scope_missing
sourceFindings:
  base_url_missing
  credentials_missing
sourceWarnings:
  project_scope_missing
```

随后 quick status 复验：
```powershell
npm run storage:readiness:quick:status -- --strict --require-artifact-index --min-index-rows 1 --min-distinct-index-report-paths 1 --require-check source-mirror-external-preflight --require-check source-mirror-replay-server --require-check incremental-persistence-semantics --require-check object-store-real-bucket-preflight --require-check materialization-scheduler-server
```

结果：
```text
storage_readiness_quick_status ok: true
source-mirror-external-preflight.status: not_ready
source-mirror-external-preflight.findings:
  base_url_missing
  credentials_missing
  project_scope_missing
object-store-real-bucket-preflight.findings:
  backend_not_object_store
findings: []
```

最外层 observation monitor gate：
```powershell
npm run storage:readiness:monitor:gate -- --repeat-count 1 --skip-operator-ui --interval-ms 250 --require-min-duration-ms 250 --strict
```

运行时间对应 UTC `generatedAt: 2026-06-28T06:21:11.435Z`，即北京时间
2026-06-28 14:21:11。结果：
```text
storage_readiness_monitor_status_gate ok: true
readinessSummary.ready: 3
readinessSummary.notReady: 2
readinessSummary.blockers:
  source-mirror-external-preflight:
    base_url_missing
    credentials_missing
    project_scope_missing
  object-store-real-bucket-preflight:
    backend_not_object_store
```

这条证据说明 observation-mode 现在不用下钻 `sourceFindings/sourceWarnings` 也能看到 source
not_ready 的直接原因。

## 2026-06-28 quick required-check coverage 复验

本轮让 quick gate 自己复验 required-check coverage，避免 skip-required 调试产物被误判成完整
readiness snapshot。

单元覆盖：
```powershell
npm run storage:readiness:quick:test
npm run storage:readiness:quick:status:test
```

结果：
```text
storage readiness quick gate summarizes required check coverage: pass
storage readiness quick status rejects required-check coverage drift: pass
storage:readiness:quick:test: 13 pass
storage:readiness:quick:status:test: 10 pass
```

skip-required 真实复验：
```powershell
npm run storage:readiness:quick -- --skip-operator-ui --skip-incremental-semantics --strict
```

运行时间对应 UTC `generatedAt: 2026-06-28T06:25:06.171Z`，即北京时间
2026-06-28 14:25:06。结果：
```text
storage_readiness_quick_gate ok: false
requiredCheckCoverage.required: five ids
requiredCheckCoverage.present:
  source-mirror-external-preflight
  source-mirror-replay-server
  object-store-real-bucket-preflight
  materialization-scheduler-server
requiredCheckCoverage.missing:
  incremental-persistence-semantics
findings:
  required_check_missing
```

随后 quick status 复验同一 latest artifact：
```powershell
npm run storage:readiness:quick:status -- --strict --require-artifact-index --min-index-rows 1 --require-check source-mirror-external-preflight --require-check source-mirror-replay-server --require-check incremental-persistence-semantics --require-check object-store-real-bucket-preflight --require-check materialization-scheduler-server
```

结果：
```text
storage_readiness_quick_status ok: false
summary.quick.requiredCheckCoverage.missing:
  incremental-persistence-semantics
findings:
  required_check_missing
```

最后恢复完整 quick snapshot 与最外层 observation monitor：
```powershell
npm run storage:readiness:quick -- --skip-operator-ui --strict
npm run storage:readiness:monitor:gate -- --repeat-count 1 --skip-operator-ui --interval-ms 250 --require-min-duration-ms 250 --strict
```

结果：
```text
storage_readiness_quick_gate generatedAt: 2026-06-28T06:25:47.891Z
storage_readiness_quick_gate ok: true
requiredCheckCoverage.missing: []

storage_readiness_monitor_status_gate generatedAt: 2026-06-28T06:25:48.589Z
storage_readiness_monitor_status_gate ok: true
readinessSummary.ready: 3
readinessSummary.notReady: 2
readinessSummary.blockers:
  source-mirror-external-preflight:
    base_url_missing
    credentials_missing
    project_scope_missing
  object-store-real-bucket-preflight:
    backend_not_object_store
```

这条证据说明 quick gate 自身已经能区分“完整 readiness evidence”和“跳过 required check 的调试
产物”。

## 2026-06-28 required coverage 外层冒泡复验

本轮把 quick status 的 `requiredCheckCoverage` 继续冒泡到 quick-repeat、monitor status 和最外层
monitor status gate，并增加 coverage drift/missing 复验。

单元覆盖：
```powershell
npm run storage:readiness:quick:repeat:status:test
npm run storage:readiness:monitor:test
npm run storage:readiness:monitor:status:test
npm run storage:readiness:monitor:gate:test
```

结果：
```text
storage readiness quick repeat status rejects child quick required coverage drift: pass
storage readiness monitor status rejects child quick required coverage drift: pass
storage:readiness:quick:repeat:status:test: 9 pass
storage:readiness:monitor:test: 5 pass
storage:readiness:monitor:status:test: 9 pass
storage:readiness:monitor:gate:test: 6 pass
```

实际最外层 monitor gate：
```powershell
npm run storage:readiness:monitor:gate -- --repeat-count 1 --skip-operator-ui --interval-ms 250 --require-min-duration-ms 250 --strict
```

运行时间对应 UTC `generatedAt: 2026-06-28T06:32:29.126Z`，即北京时间
2026-06-28 14:32:29。结果：
```text
storage_readiness_monitor_status_gate ok: true
monitor.repeat.childQuickRequiredCheckCoverage.required: five ids
monitor.repeat.childQuickRequiredCheckCoverage.present: five ids
monitor.repeat.childQuickRequiredCheckCoverage.missing: []
status.repeat.childQuickRequiredCheckCoverage.missing: []
status.status.childQuickRequiredCheckCoverage.missing: []
readinessSummary.ready: 3
readinessSummary.notReady: 2
```

这条证据说明 required coverage 不只存在于 quick artifact，也能在最外层 readiness monitor 输出中
直接审计。

## 2026-06-28 top-level coverage summary 复验

本轮在最外层 monitor status gate 增加 `coverageSummary`，把 child quick required coverage 压成
调用方可直接读取的计数。

单元覆盖：
```powershell
npm run storage:readiness:monitor:gate:test
```

结果：
```text
storage readiness monitor status gate summarizes child quick coverage: pass
storage:readiness:monitor:gate:test: 7 pass
```

实际最外层 monitor gate：
```powershell
npm run storage:readiness:monitor:gate -- --repeat-count 1 --skip-operator-ui --interval-ms 250 --require-min-duration-ms 250 --strict
```

运行时间对应 UTC `generatedAt: 2026-06-28T06:35:04.695Z`，即北京时间
2026-06-28 14:35:04。结果：
```text
storage_readiness_monitor_status_gate ok: true
coverageSummary.required: 5
coverageSummary.present: 5
coverageSummary.missing: 0
coverageSummary.missingCheckIds: []
readinessSummary.ready: 3
readinessSummary.notReady: 2
```

这条证据说明最外层 readiness 输出现在同时提供状态摘要和 coverage 摘要：状态说明哪些依赖还未
ready，coverage 说明五条 required evidence 是否完整出现。

## 2026-06-28 promotion readiness summary 复验

本轮在最外层 monitor status gate 增加发布判断字段，避免 observation-mode 的 `ok: true` 被误读成
可以发布。

单元覆盖：
```powershell
npm run storage:readiness:monitor:gate:test
```

结果：
```text
storage readiness monitor status gate summarizes child quick readiness: pass
storage readiness monitor status gate summarizes child quick coverage: pass
storage:readiness:monitor:gate:test: 7 pass
```

实际最外层 monitor gate：
```powershell
npm run storage:readiness:monitor:gate -- --repeat-count 1 --skip-operator-ui --interval-ms 250 --require-min-duration-ms 250 --strict
```

运行时间对应 UTC `generatedAt: 2026-06-28T06:38:00.504Z`，即北京时间
2026-06-28 14:38:00。结果：
```text
storage_readiness_monitor_status_gate ok: true
coverageSummary.complete: true
coverageSummary.required: 5
coverageSummary.present: 5
coverageSummary.missing: 0
readinessSummary.ready: 3
readinessSummary.notReady: 2
readinessSummary.readyForPromotion: false
promotionReady: false
readinessSummary.blockers:
  source-mirror-external-preflight:
    base_url_missing
    credentials_missing
    project_scope_missing
  object-store-real-bucket-preflight:
    backend_not_object_store
```

这条证据说明当前状态是“巡检和证据覆盖完整，但尚不可 promotion”，而不是“发布 ready”。

## 2026-06-28 external dependency summary 复验

本轮在最外层 monitor status gate 增加 `externalDependencySummary`，专门汇总真实外部 source 与
真实对象存储两类依赖。

单元覆盖：

```powershell
npm run storage:readiness:monitor:gate:test
```

结果：

```text
storage readiness monitor status gate summarizes external dependency blockers: pass
storage:readiness:monitor:gate:test: 8 pass
```

实际最外层 observation gate：

```powershell
npm run storage:readiness:monitor:gate -- --repeat-count 1 --skip-operator-ui --interval-ms 250 --require-min-duration-ms 250 --strict
```

运行时间对应 UTC `generatedAt: 2026-06-28T06:41:39.630Z`，即北京时间
2026-06-28 14:41:39。结果：

```text
storage_readiness_monitor_status_gate ok: true
coverageSummary.complete: true
readinessSummary.ready: 3
readinessSummary.notReady: 2
externalDependencySummary.total: 2
externalDependencySummary.ready: 0
externalDependencySummary.blocked: 2
externalDependencySummary.readyForPromotion: false
externalDependencySummary.dependencies:
  source-mirror-external-preflight:
    status: not_ready
    findings:
      base_url_missing
      credentials_missing
      project_scope_missing
  object-store-real-bucket-preflight:
    status: not_ready
    findings:
      backend_not_object_store
promotionReady: false
```

这条证据把“当前还差真实外部 source 配置与真实对象存储后端”从普通 readiness blocker 中单独拎出来，
便于发布脚本或人工巡检直接判断剩余外部依赖。

## 2026-06-28 external dependency remediation actions 复验

本轮在 `externalDependencySummary` 里继续补充 blocker 到 action code 的映射。

单元覆盖：

```powershell
npm run storage:readiness:monitor:gate:test
```

结果：

```text
storage readiness monitor status gate summarizes external dependency blockers: pass
storage readiness monitor status gate maps external blocker remediation actions: pass
storage:readiness:monitor:gate:test: 9 pass
```

实际最外层 observation gate：

```powershell
npm run storage:readiness:monitor:gate -- --repeat-count 1 --skip-operator-ui --interval-ms 250 --require-min-duration-ms 250 --strict
```

运行时间对应 UTC `generatedAt: 2026-06-28T06:44:40.374Z`，即北京时间
2026-06-28 14:44:40。结果：

```text
storage_readiness_monitor_status_gate ok: true
coverageSummary.complete: true
readinessSummary.ready: 3
readinessSummary.notReady: 2
externalDependencySummary.ready: 0
externalDependencySummary.blocked: 2
externalDependencySummary.blockedActions:
  configure_windchill_source_base_url
  configure_windchill_source_credentials
  configure_windchill_project_scope
  configure_object_store_backend
source-mirror-external-preflight remediationActions:
  configure_windchill_source_base_url
  configure_windchill_source_credentials
  configure_windchill_project_scope
object-store-real-bucket-preflight remediationActions:
  configure_object_store_backend
promotionReady: false
```

这条证据说明最外层 gate 现在不仅能报告“外部依赖未 ready”，也能给出当前本机 promotion 前
必须补齐的配置动作。

## 2026-06-28 remediation action env hints 复验

本轮在 `externalDependencySummary` 顶层补充 `actionDetails`，把 action code 映射到可展示的
说明和 env var 列表。

单元覆盖：

```powershell
npm run storage:readiness:monitor:gate:test
```

结果：

```text
storage readiness monitor status gate summarizes external dependency blockers: pass
storage readiness monitor status gate describes remediation action env vars: pass
storage:readiness:monitor:gate:test: 10 pass
```

实际最外层 observation gate：

```powershell
npm run storage:readiness:monitor:gate -- --repeat-count 1 --skip-operator-ui --interval-ms 250 --require-min-duration-ms 250 --strict
```

运行时间对应 UTC `generatedAt: 2026-06-28T06:47:51.939Z`，即北京时间
2026-06-28 14:47:51。结果：

```text
storage_readiness_monitor_status_gate ok: true
externalDependencySummary.blockedActions:
  configure_windchill_source_base_url
  configure_windchill_source_credentials
  configure_windchill_project_scope
  configure_object_store_backend
externalDependencySummary.actionDetails:
  configure_windchill_source_base_url:
    PLATFORM_WINDCHILL_SOURCE_BASE_URL
    PLATFORM_WINDCHILL_BASE_URL
    WINDCHILL_BASE_URL
    WINDCHILL_URL
  configure_windchill_source_credentials:
    PLATFORM_WINDCHILL_SOURCE_USERNAME
    PLATFORM_WINDCHILL_SOURCE_PASSWORD
    PLATFORM_WINDCHILL_USERNAME
    PLATFORM_WINDCHILL_PASSWORD
    WINDCHILL_USERNAME
    WINDCHILL_PASSWORD
  configure_windchill_project_scope:
    PLATFORM_WINDCHILL_PROJECT_IDS
    WINDCHILL_PROJECT_IDS
  configure_object_store_backend:
    PLATFORM_BLOB_BACKEND
promotionReady: false
```

这条证据说明当前 promotion blocker 已经可以直接转成配置清单，而不需要人工再从 finding code
反查环境变量。

## 2026-06-28 remediation env requirements 复验

本轮在 `externalDependencySummary.actionDetails[*]` 中继续增加 `requirements`，把 env var
配置关系机器化。

单元覆盖：

```powershell
npm run storage:readiness:monitor:gate:test
```

结果：

```text
storage readiness monitor status gate summarizes external dependency blockers: pass
storage readiness monitor status gate describes remediation action env vars: pass
storage:readiness:monitor:gate:test: 10 pass
```

实际最外层 observation gate：

```powershell
npm run storage:readiness:monitor:gate -- --repeat-count 1 --skip-operator-ui --interval-ms 250 --require-min-duration-ms 250 --strict
```

运行时间对应 UTC `generatedAt: 2026-06-28T06:50:52.235Z`，即北京时间
2026-06-28 14:50:52。结果：

```text
storage_readiness_monitor_status_gate ok: true
externalDependencySummary.actionDetails:
  configure_windchill_source_base_url:
    requirements:
      anyOf:
        PLATFORM_WINDCHILL_SOURCE_BASE_URL
        PLATFORM_WINDCHILL_BASE_URL
        WINDCHILL_BASE_URL
        WINDCHILL_URL
      valueHint: http(s) URL
  configure_windchill_source_credentials:
    requirements:
      allOf:
        PLATFORM_WINDCHILL_SOURCE_USERNAME
        PLATFORM_WINDCHILL_SOURCE_PASSWORD
      allOf:
        PLATFORM_WINDCHILL_USERNAME
        PLATFORM_WINDCHILL_PASSWORD
      allOf:
        WINDCHILL_USERNAME
        WINDCHILL_PASSWORD
  configure_windchill_project_scope:
    requirements:
      anyOf:
        PLATFORM_WINDCHILL_PROJECT_IDS
        WINDCHILL_PROJECT_IDS
      valueHint: comma-separated project ids
  configure_object_store_backend:
    requirements:
      allowedValues:
        PLATFORM_BLOB_BACKEND: s3 | oss
promotionReady: false
```

这条证据说明当前最外层 gate 不仅能列出 blocker 和 env vars，也能表达配置满足关系：URL/project scope
是任选变量，凭据必须成对，object-store backend 必须切到 `s3` 或 `oss`。

## 2026-06-28 consolidated promotion readiness 复验

本轮在最外层 monitor status gate 增加 `promotionReadiness`，把 coverage/readiness/external dependency
三个摘要压成一个发布判断对象。

单元覆盖：

```powershell
npm run storage:readiness:monitor:gate:test
```

结果：

```text
storage readiness monitor status gate summarizes promotion readiness blockers: pass
storage:readiness:monitor:gate:test: 11 pass
```

实际最外层 observation gate：

```powershell
npm run storage:readiness:monitor:gate -- --repeat-count 1 --skip-operator-ui --interval-ms 250 --require-min-duration-ms 250 --strict
```

运行时间对应 UTC `generatedAt: 2026-06-28T06:53:36.588Z`，即北京时间
2026-06-28 14:53:36。结果：

```text
storage_readiness_monitor_status_gate ok: true
promotionReady: false
promotionReadiness.ready: false
promotionReadiness.coverageComplete: true
promotionReadiness.allChecksReady: false
promotionReadiness.externalDependenciesReady: false
promotionReadiness.blockers.missingCheckIds: []
promotionReadiness.blockers.readiness:
  source-mirror-external-preflight:
    base_url_missing
    credentials_missing
    project_scope_missing
  object-store-real-bucket-preflight:
    backend_not_object_store
promotionReadiness.blockers.blockedActions:
  configure_windchill_source_base_url
  configure_windchill_source_credentials
  configure_windchill_project_scope
  configure_object_store_backend
```

这条证据说明当前 gate 的发布结论已经可以从单个 `promotionReadiness` 对象读取：证据 coverage 完整，
但 readiness 和外部依赖尚未 ready。

## 2026-06-28 promotion readiness reason codes 复验

本轮在 `promotionReadiness` 顶层增加 `reasonCodes`，供发布脚本稳定分支。

单元覆盖：

```powershell
npm run storage:readiness:monitor:gate:test
```

结果：

```text
storage readiness monitor status gate summarizes promotion readiness blockers: pass
storage:readiness:monitor:gate:test: 11 pass
```

实际最外层 observation gate：

```powershell
npm run storage:readiness:monitor:gate -- --repeat-count 1 --skip-operator-ui --interval-ms 250 --require-min-duration-ms 250 --strict
```

运行时间对应 UTC `generatedAt: 2026-06-28T06:56:51.790Z`，即北京时间
2026-06-28 14:56:51。结果：

```text
storage_readiness_monitor_status_gate ok: true
promotionReadiness.ready: false
promotionReadiness.reasonCodes:
  checks_not_ready
  external_dependencies_not_ready
promotionReadiness.coverageComplete: true
promotionReadiness.allChecksReady: false
promotionReadiness.externalDependenciesReady: false
promotionReadiness.blockers.blockedActions:
  configure_windchill_source_base_url
  configure_windchill_source_credentials
  configure_windchill_project_scope
  configure_object_store_backend
```

这条证据说明当前失败原因可被机器稳定读取：coverage 已完整，所以没有 `coverage_incomplete`；
剩余原因是 child checks 和真实外部依赖尚未全部 ready。

## 2026-06-28 promotion readiness action details 复验

本轮把 `externalDependencySummary.actionDetails` 同步冒泡到
`promotionReadiness.blockers.actionDetails`，让发布判断对象自带配置提示。

单元覆盖：

```powershell
npm run storage:readiness:monitor:gate:test
```

结果：

```text
storage readiness monitor status gate summarizes promotion readiness blockers: pass
storage:readiness:monitor:gate:test: 11 pass
```

实际最外层 observation gate：

```powershell
npm run storage:readiness:monitor:gate -- --repeat-count 1 --skip-operator-ui --interval-ms 250 --require-min-duration-ms 250 --strict
```

运行时间对应 UTC `generatedAt: 2026-06-28T07:00:58.708Z`，即北京时间
2026-06-28 15:00:58。结果：

```text
storage_readiness_monitor_status_gate ok: true
promotionReadiness.reasonCodes:
  checks_not_ready
  external_dependencies_not_ready
promotionReadiness.blockers.blockedActions:
  configure_windchill_source_base_url
  configure_windchill_source_credentials
  configure_windchill_project_scope
  configure_object_store_backend
promotionReadiness.blockers.actionDetails:
  configure_windchill_source_base_url:
    envVars:
      PLATFORM_WINDCHILL_SOURCE_BASE_URL
      PLATFORM_WINDCHILL_BASE_URL
      WINDCHILL_BASE_URL
      WINDCHILL_URL
    requirements:
      anyOf: PLATFORM_WINDCHILL_SOURCE_BASE_URL | PLATFORM_WINDCHILL_BASE_URL | WINDCHILL_BASE_URL | WINDCHILL_URL
      valueHint: http(s) URL
  configure_object_store_backend:
    envVars:
      PLATFORM_BLOB_BACKEND
    requirements:
      allowedValues: PLATFORM_BLOB_BACKEND = s3 | oss
```

这条证据说明调用方现在只读 `promotionReadiness` 就能拿到失败 reason、action code、env var 和
requirements，不必再跨多个 summary 字段拼装发布阻塞视图。

## 2026-06-28 promotion readiness compact summary 复验

本轮在 `promotionReadiness` 顶层补充 `summary`，供监控指标、CI 注释和发布面板直接读取计数。

单元覆盖：

```powershell
npm run storage:readiness:monitor:gate:test
```

结果：

```text
storage readiness monitor status gate summarizes promotion readiness blockers: pass
storage:readiness:monitor:gate:test: 11 pass
```

实际最外层 observation gate：

```powershell
npm run storage:readiness:monitor:gate -- --repeat-count 1 --skip-operator-ui --interval-ms 250 --require-min-duration-ms 250 --strict
```

运行时间对应 UTC `generatedAt: 2026-06-28T07:04:37.923Z`，即北京时间
2026-06-28 15:04:37。结果：

```text
storage_readiness_monitor_status_gate ok: true
promotionReadiness.ready: false
promotionReadiness.summary.status: blocked
promotionReadiness.summary.reasonCount: 2
promotionReadiness.summary.missingCheckCount: 0
promotionReadiness.summary.readinessBlockerCount: 2
promotionReadiness.summary.externalDependencyBlockerCount: 2
promotionReadiness.summary.blockedActionCount: 4
promotionReadiness.reasonCodes:
  checks_not_ready
  external_dependencies_not_ready
```

这条证据说明当前发布判断可以用一个小摘要表达：required evidence coverage 完整，但仍有两个
readiness blocker、两个外部依赖 blocker 和四个配置动作。

## 2026-06-28 promotionReady 派生收口复验

本轮把 legacy `promotionReady` 改为从 `promotionReadiness.ready` 派生，避免两个发布布尔值各自
独立计算后漂移。

单元覆盖：

```powershell
npm run storage:readiness:monitor:gate:test
```

结果：

```text
storage readiness monitor status gate keeps legacy promotionReady derived from promotionReadiness: pass
storage:readiness:monitor:gate:test: 12 pass
```

实际最外层 observation gate：

```powershell
npm run storage:readiness:monitor:gate -- --repeat-count 1 --skip-operator-ui --interval-ms 250 --require-min-duration-ms 250 --strict
```

运行时间对应 UTC `generatedAt: 2026-06-28T07:07:21.627Z`，即北京时间
2026-06-28 15:07:21。结果：

```text
storage_readiness_monitor_status_gate ok: true
promotionReadiness.ready: false
promotionReadiness.summary.status: blocked
promotionReady: false
```

这条证据说明 legacy `promotionReady` 与主发布判断对象保持一致；后续发布语义以
`promotionReadiness.ready` 为来源。

## 2026-06-28 promotion-mode readiness summary 复验

本轮额外运行 promotion-mode，验证 `--require-ready` 失败路径也保留完整
`promotionReadiness` 摘要。

实际最外层 promotion gate：

```powershell
npm run storage:readiness:monitor:gate -- --repeat-count 1 --skip-operator-ui --interval-ms 250 --require-min-duration-ms 250 --require-ready
```

运行时间对应 UTC `generatedAt: 2026-06-28T07:09:13.839Z`，即北京时间
2026-06-28 15:09:13。结果：

```text
storage_readiness_monitor_status_gate ok: false
findings:
  monitor_gate_failed
  monitor_status_failed
coverageSummary.complete: true
promotionReadiness.ready: false
promotionReadiness.summary.status: blocked
promotionReadiness.summary.reasonCount: 2
promotionReadiness.summary.missingCheckCount: 0
promotionReadiness.summary.readinessBlockerCount: 3
promotionReadiness.summary.externalDependencyBlockerCount: 2
promotionReadiness.summary.blockedActionCount: 4
promotionReadiness.reasonCodes:
  checks_not_ready
  external_dependencies_not_ready
promotionReadiness.blockers.readiness:
  source-mirror-external-preflight:
    repeat_source_not_ready
    repeat_credentials_not_verified
    repeat_project_scope_not_verified
    repeat_warnings_not_verified
    base_url_missing
    credentials_missing
    project_scope_missing
  source-mirror-replay-server:
    source_mirror_replay_server_gate_failed
    first_replay_tick_not_verified
  object-store-real-bucket-preflight:
    backend_not_object_store
promotionReadiness.blockers.blockedActions:
  configure_windchill_source_base_url
  configure_windchill_source_credentials
  configure_windchill_project_scope
  configure_object_store_backend
```

这条证据说明 promotion-mode 失败时也能读到完整阻塞面：coverage 完整，外部依赖仍未 ready；
同时严格 ready 路径额外暴露了 source replay server 的本地 readiness blocker。

## 2026-06-28 promotion readiness mode 复验

本轮补充 `promotionReadiness.mode` 与 `promotionReadiness.summary.mode`，区分 observation gate 与
promotion gate 的同一份发布摘要。

observation-mode 实际复验：

```powershell
node tools/storage/run_storage_readiness_monitor_status_gate.mjs --repeat-count 1 --skip-operator-ui --interval-ms 250 --require-min-duration-ms 250 --strict
```

结果：

```text
ok: true
requireReady: false
promotionReady: false
promotionReadiness.mode: observation
promotionReadiness.summary.mode: observation
promotionReadiness.summary.status: blocked
promotionReadiness.reasonCodes:
  checks_not_ready
  external_dependencies_not_ready
blockedActions:
  configure_windchill_source_base_url
  configure_windchill_source_credentials
  configure_windchill_project_scope
  configure_object_store_backend
```

promotion-mode 实际复验：

```powershell
node tools/storage/run_storage_readiness_monitor_status_gate.mjs --repeat-count 1 --skip-operator-ui --interval-ms 250 --require-ready
```

结果按预期失败：

```text
ok: false
requireReady: true
promotionReady: false
promotionReadiness.mode: promotion
promotionReadiness.summary.mode: promotion
promotionReadiness.summary.status: blocked
promotionReadiness.reasonCodes:
  checks_not_ready
  external_dependencies_not_ready
readinessBlockers:
  source-mirror-external-preflight
  object-store-real-bucket-preflight
blockedActions:
  configure_windchill_source_base_url
  configure_windchill_source_credentials
  configure_windchill_project_scope
  configure_object_store_backend
```

这说明同一份 `promotionReadiness` 合同既能服务日常观察，也能服务真正发布门禁；调用方不用再靠
`requireReady` 外部上下文推断当前摘要语义。

## 2026-06-28 promotion readiness next-action queue 复验

本轮补充 `promotionReadiness.summary.nextActionCode` 和
`promotionReadiness.blockers.actionQueue`，把发布阻塞的下一步动作排序收进同一份摘要。

聚焦单测：

```powershell
npm run storage:readiness:monitor:gate:test
```

结果：

```text
storage readiness monitor status gate prioritizes remediation action queue: pass
storage readiness monitor status gate summarizes promotion readiness blockers: pass
tests 13, pass 13
```

实际 observation gate：

```powershell
node tools/storage/run_storage_readiness_monitor_status_gate.mjs --repeat-count 1 --skip-operator-ui --interval-ms 250 --require-min-duration-ms 250 --strict
```

结果：

```text
ok: true
promotionReadiness.mode: observation
promotionReadiness.summary.status: blocked
promotionReadiness.summary.nextActionCode: configure_windchill_source_base_url
promotionReadiness.blockers.actionQueue:
  configure_windchill_source_base_url priority 10
  configure_windchill_source_credentials priority 20
  configure_windchill_project_scope priority 30
  configure_object_store_backend priority 50
```

这条证据说明当前 promotion readiness 不只是列出全部 blocker，还能给出可直接展示的下一步配置顺序。

## 2026-06-28 promotion readiness next-action detail 复验

本轮把 `blockers.actionQueue[0]` 同步冒泡为 `promotionReadiness.nextAction`，让发布面板不用钻深层
结构也能展示下一步 action 的 env var 和 requirement。

聚焦单测：

```powershell
npm run storage:readiness:monitor:gate:test
```

结果：

```text
storage readiness monitor status gate summarizes promotion readiness blockers: pass
tests 13, pass 13
```

实际 observation gate：

```powershell
node tools/storage/run_storage_readiness_monitor_status_gate.mjs --repeat-count 1 --skip-operator-ui --interval-ms 250 --require-min-duration-ms 250 --strict
```

结果：

```text
ok: true
promotionReadiness.mode: observation
promotionReadiness.nextAction.code: configure_windchill_source_base_url
promotionReadiness.nextAction.priority: 10
promotionReadiness.nextAction.envVars:
  PLATFORM_WINDCHILL_SOURCE_BASE_URL
  PLATFORM_WINDCHILL_BASE_URL
  WINDCHILL_BASE_URL
  WINDCHILL_URL
promotionReadiness.nextAction.requirements[0].kind: anyOf
promotionReadiness.nextAction.requirements[0].valueHint: http(s) URL
promotionReadiness.summary.nextActionCode: configure_windchill_source_base_url
```

这说明 release panel 或 CI 注释可以直接读取 `promotionReadiness.nextAction` 渲染下一步配置提示，
同时继续用 `summary.nextActionCode` 做简短状态摘要。

## 2026-06-28 promotion readiness action source 复验

本轮在 `promotionReadiness.nextAction` 与 `promotionReadiness.blockers.actionQueue[*]` 上补充
`sources`，把 remediation action 关联回触发它的外部依赖 blocker。

聚焦单测：

```powershell
npm run storage:readiness:monitor:gate:test
```

结果：

```text
storage readiness monitor status gate links remediation actions to blocker sources: pass
storage readiness monitor status gate summarizes promotion readiness blockers: pass
tests 14, pass 14
```

实际 observation gate：

```powershell
node tools/storage/run_storage_readiness_monitor_status_gate.mjs --repeat-count 1 --skip-operator-ui --interval-ms 250 --require-min-duration-ms 250 --strict
```

结果：

```text
ok: true
promotionReadiness.mode: observation
promotionReadiness.nextAction.code: configure_windchill_source_base_url
promotionReadiness.nextAction.sources:
  dependencyId: source-mirror-external-preflight
  status: not_ready
  findings:
    base_url_missing
    credentials_missing
    project_scope_missing
promotionReadiness.blockers.actionQueue sources:
  configure_windchill_source_base_url <= source-mirror-external-preflight
  configure_windchill_source_credentials <= source-mirror-external-preflight
  configure_windchill_project_scope <= source-mirror-external-preflight
  configure_object_store_backend <= object-store-real-bucket-preflight
```

这说明发布面板可以从同一个 action detail 同时展示“下一步怎么修”和“这一步来自哪条 readiness
证据”。

## 2026-06-28 promotion readiness action acceptance 复验

本轮在 `promotionReadiness.nextAction` 与 `promotionReadiness.blockers.actionQueue[*]` 上补充
`acceptance`，把已有 requirements 汇总成可直接展示/验收的轻量摘要。

聚焦单测：

```powershell
npm run storage:readiness:monitor:gate:test
```

结果：

```text
storage readiness monitor status gate summarizes action acceptance requirements: pass
storage readiness monitor status gate summarizes promotion readiness blockers: pass
tests 15, pass 15
```

实际 observation gate：

```powershell
node tools/storage/run_storage_readiness_monitor_status_gate.mjs --repeat-count 1 --skip-operator-ui --interval-ms 250 --require-min-duration-ms 250 --strict
```

结果：

```text
ok: true
promotionReadiness.mode: observation
promotionReadiness.nextAction.code: configure_windchill_source_base_url
promotionReadiness.nextAction.acceptance.requirementCount: 1
promotionReadiness.nextAction.acceptance.requirementKinds:
  anyOf
promotionReadiness.nextAction.acceptance.envVars:
  PLATFORM_WINDCHILL_SOURCE_BASE_URL
  PLATFORM_WINDCHILL_BASE_URL
  WINDCHILL_BASE_URL
  WINDCHILL_URL
promotionReadiness.nextAction.acceptance.allowedValues: []
promotionReadiness.nextAction.sources[0].dependencyId: source-mirror-external-preflight
```

这条证据说明发布面板现在可以直接从 `nextAction.acceptance` 渲染验收关系，不需要重新解析
`requirements`。

## 2026-06-28 promotion readiness action configuration 复验

本轮在 `promotionReadiness.nextAction` 与 `promotionReadiness.blockers.actionQueue[*]` 上补充
`configuration`，把当前环境配置状态以非敏感布尔/变量名形式输出。

聚焦单测：

```powershell
npm run storage:readiness:monitor:gate:test
```

结果：

```text
storage readiness monitor status gate summarizes action configuration without values: pass
storage readiness monitor status gate summarizes promotion readiness blockers: pass
tests 16, pass 16
```

实际 observation gate：

```powershell
node tools/storage/run_storage_readiness_monitor_status_gate.mjs --repeat-count 1 --skip-operator-ui --interval-ms 250 --require-min-duration-ms 250 --strict
```

结果：

```text
ok: true
promotionReadiness.mode: observation
promotionReadiness.nextAction.code: configure_windchill_source_base_url
promotionReadiness.nextAction.configuration.configuredEnvVars: []
promotionReadiness.nextAction.configuration.missingEnvVars:
  PLATFORM_WINDCHILL_SOURCE_BASE_URL
  PLATFORM_WINDCHILL_BASE_URL
  WINDCHILL_BASE_URL
  WINDCHILL_URL
promotionReadiness.nextAction.configuration.satisfiedRequirementCount: 0
promotionReadiness.nextAction.configuration.satisfied: false
promotionReadiness.nextAction.configuration.requirementStatuses[0]:
  kind: anyOf
  satisfied: false
```

这条证据说明最外层 promotion readiness 现在能安全告诉发布面板：下一步 action 需要哪些变量、
当前哪些变量缺失、对应 requirement 是否满足，同时不输出任何变量值或 secret material。

## 2026-06-28 promotion readiness summary config signal 复验

本轮把下一步 action 的配置状态冒泡到 `promotionReadiness.summary`，供 CI 注释和监控指标直接读取。

聚焦单测：

```powershell
npm run storage:readiness:monitor:gate:test
```

结果：

```text
storage readiness monitor status gate summarizes promotion readiness blockers: pass
tests 16, pass 16
```

实际 observation gate：

```powershell
node tools/storage/run_storage_readiness_monitor_status_gate.mjs --repeat-count 1 --skip-operator-ui --interval-ms 250 --require-min-duration-ms 250 --strict
```

结果：

```text
ok: true
promotionReadiness.mode: observation
promotionReadiness.summary.nextActionCode: configure_windchill_source_base_url
promotionReadiness.summary.nextActionConfigured: false
promotionReadiness.summary.nextActionMissingEnvVarCount: 4
promotionReadiness.nextAction.configuration.satisfied: false
promotionReadiness.nextAction.configuration.missingEnvVars.length: 4
```

这说明 summary 层的轻量状态与详细 `nextAction.configuration` 保持一致。

## 2026-06-28 promotion readiness action queue config summary 复验

本轮把整条 remediation action queue 的配置进度汇总到 `promotionReadiness.summary.actionQueueConfiguration`。

聚焦单测：

```powershell
npm run storage:readiness:monitor:gate:test
```

结果：

```text
storage readiness monitor status gate summarizes action queue configuration: pass
storage readiness monitor status gate summarizes promotion readiness blockers: pass
tests 17, pass 17
```

实际 observation gate：

```powershell
node tools/storage/run_storage_readiness_monitor_status_gate.mjs --repeat-count 1 --skip-operator-ui --interval-ms 250 --require-min-duration-ms 250 --strict
```

结果：

```text
ok: true
promotionReadiness.mode: observation
promotionReadiness.summary.blockedActionCount: 4
promotionReadiness.summary.nextActionCode: configure_windchill_source_base_url
promotionReadiness.summary.actionQueueConfiguration:
  total: 4
  configured: 0
  blocked: 4
  satisfied: false
  missingEnvVarCount: 13
```

这条证据说明 summary 层现在不仅能说“下一步是什么”，也能说“整条 remediation queue 当前配置到
哪里了”。

## 2026-06-28 promotion readiness action queue code lists 复验

本轮在 `promotionReadiness.summary.actionQueueConfiguration` 中补充
`configuredActionCodes` 和 `blockedActionCodes`。

聚焦单测：

```powershell
npm run storage:readiness:monitor:gate:test
```

结果：

```text
storage readiness monitor status gate summarizes action queue configuration: pass
tests 17, pass 17
```

实际 observation gate：

```powershell
node tools/storage/run_storage_readiness_monitor_status_gate.mjs --repeat-count 1 --skip-operator-ui --interval-ms 250 --require-min-duration-ms 250 --strict
```

结果：

```text
ok: true
promotionReadiness.summary.actionQueueConfiguration:
  total: 4
  configured: 0
  blocked: 4
  configuredActionCodes: []
  blockedActionCodes:
    configure_windchill_source_base_url
    configure_windchill_source_credentials
    configure_windchill_project_scope
    configure_object_store_backend
  missingEnvVarCount: 13
```

这条证据说明 CI/发布面板可以直接读取 summary 里的 action code 列表展示剩余配置动作。

## 2026-06-28 promotion readiness contract metadata 复验

本轮在 `promotionReadiness` 顶层和 `promotionReadiness.summary` 内补充 `contract` metadata，
用于标记这份发布摘要 JSON 的版本、范围和模式。

聚焦单测：

```powershell
npm run storage:readiness:monitor:gate:test
```

结果：

```text
storage readiness monitor status gate exposes promotion readiness contract metadata: pass
tests 18, pass 18
```

实际 observation gate：

```powershell
node tools/storage/run_storage_readiness_monitor_status_gate.mjs --repeat-count 1 --skip-operator-ui --interval-ms 250 --require-min-duration-ms 250 --strict
```

结果：

```text
ok: true
findings: []
promotionReadiness.contract.version: 1
promotionReadiness.contract.scope: storage_readiness_promotion
promotionReadiness.contract.mode: observation
promotionReadiness.contract.requiredCheckCount: 5
promotionReadiness.contract.externalDependencyCount: 2
promotionReadiness.summary.contract.version: 1
promotionReadiness.summary.contract.mode: observation
```

这条证据说明调用方可以从顶层或 summary 层读取同一份合同 metadata，稳定识别当前
promotion readiness 输出语义。

## 2026-06-28 promotion readiness CI summary 复验

本轮新增 `promotionReadiness.ciSummary`，作为 CI 注释和发布面板顶部可直接消费的紧凑摘要。

聚焦单测：

```powershell
npm run storage:readiness:monitor:gate:test
```

结果：

```text
storage readiness monitor status gate builds compact CI summary: pass
tests 19, pass 19
```

实际 observation gate：

```powershell
node tools/storage/run_storage_readiness_monitor_status_gate.mjs --repeat-count 1 --skip-operator-ui --interval-ms 250 --require-min-duration-ms 250 --strict
```

结果：

```text
ok: true
promotionReadiness.ciSummary.contractVersion: 1
promotionReadiness.ciSummary.scope: storage_readiness_promotion
promotionReadiness.ciSummary.mode: observation
promotionReadiness.ciSummary.status: blocked
promotionReadiness.ciSummary.ready: false
promotionReadiness.ciSummary.reasonCodes:
  checks_not_ready
  external_dependencies_not_ready
promotionReadiness.ciSummary.nextActionCode: configure_windchill_source_base_url
promotionReadiness.ciSummary.nextActionConfigured: false
promotionReadiness.ciSummary.blockedActionCodes:
  configure_windchill_source_base_url
  configure_windchill_source_credentials
  configure_windchill_project_scope
  configure_object_store_backend
promotionReadiness.ciSummary.configuredActionCodes: []
promotionReadiness.ciSummary.missingEnvVarCount: 13
```

这条证据说明 CI/发布面板可以只读 `ciSummary` 生成状态注释，同时仍可下钻完整
`summary`、`nextAction` 和 `blockers.actionQueue`。

## 2026-06-28 promotion readiness CI text summary 复验

本轮在 `promotionReadiness.ciSummary` 上补充 `headline` 和 `detail`，用于 CI 注释和发布面板顶部直接展示。

聚焦单测：

```powershell
npm run storage:readiness:monitor:gate:test
```

结果：

```text
storage readiness monitor status gate builds compact CI summary: pass
tests 19, pass 19
```

实际 observation gate：

```powershell
node tools/storage/run_storage_readiness_monitor_status_gate.mjs --repeat-count 1 --skip-operator-ui --interval-ms 250 --require-min-duration-ms 250 --strict
```

结果：

```text
ok: true
promotionReadiness.ciSummary.headline:
  storage readiness observation blocked; next=configure_windchill_source_base_url
promotionReadiness.ciSummary.detail:
  reasons=checks_not_ready|external_dependencies_not_ready; blockedActions=4; configuredActions=0; missingEnvVars=13
promotionReadiness.ciSummary.status: blocked
promotionReadiness.ciSummary.ready: false
promotionReadiness.ciSummary.nextActionCode: configure_windchill_source_base_url
promotionReadiness.ciSummary.blockedActionCodes:
  configure_windchill_source_base_url
  configure_windchill_source_credentials
  configure_windchill_project_scope
  configure_object_store_backend
```

这条证据说明 CI/发布面板可以直接使用两行文本摘要，同时保留结构化字段做机器分支。

## 2026-06-28 top-level CI summary 复验

本轮把 `promotionReadiness.ciSummary` 同步冒泡到最外层 `ciSummary`，方便 CI/shell 直接读取。

聚焦单测：

```powershell
npm run storage:readiness:monitor:gate:test
```

结果：

```text
storage readiness monitor status gate builds compact CI summary: pass
tests 19, pass 19
```

实际 observation gate：

```powershell
node tools/storage/run_storage_readiness_monitor_status_gate.mjs --repeat-count 1 --skip-operator-ui --interval-ms 250 --require-min-duration-ms 250 --strict
```

结果：

```text
ok: true
ciSummary.headline:
  storage readiness observation blocked; next=configure_windchill_source_base_url
promotionReadiness.ciSummary.headline:
  storage readiness observation blocked; next=configure_windchill_source_base_url
ciSummary.detail:
  reasons=checks_not_ready|external_dependencies_not_ready; blockedActions=4; configuredActions=0; missingEnvVars=13
promotionReadiness.ciSummary.detail:
  reasons=checks_not_ready|external_dependencies_not_ready; blockedActions=4; configuredActions=0; missingEnvVars=13
sameHeadline: true
sameDetail: true
ciSummary.blockedActionCodes:
  configure_windchill_source_base_url
  configure_windchill_source_credentials
  configure_windchill_project_scope
  configure_object_store_backend
```

这条证据说明 CI 可以只读顶层 `ciSummary`，需要完整发布判断时再下钻 `promotionReadiness`。

## 2026-06-28 top-level promotion summary helper 复验

本轮把顶层发布摘要组装收口为 `attachPromotionSummaries(result, options, env)`，固定
`promotionReadiness`、legacy `promotionReady` 和顶层 `ciSummary` 的派生关系。

聚焦单测：

```powershell
npm run storage:readiness:monitor:gate:test
```

结果：

```text
storage readiness monitor status gate attaches top-level promotion and CI summaries: pass
tests 20, pass 20
```

实际 observation gate：

```powershell
node tools/storage/run_storage_readiness_monitor_status_gate.mjs --repeat-count 1 --skip-operator-ui --interval-ms 250 --require-min-duration-ms 250 --strict
```

结果：

```text
ok: true
topCiSummaryExists: true
sameHeadline: true
sameDetail: true
promotionReadyMatches: true
ciSummary.headline:
  storage readiness observation blocked; next=configure_windchill_source_base_url
```

这条证据说明顶层快速消费字段与完整 `promotionReadiness` 对象保持同源一致。

## 2026-06-28 CI summary-only output 复验

本轮新增 `--ci-summary-only`，用于让 CI/发布探针只读取顶层 `ciSummary`。

聚焦单测：
```powershell
npm run storage:readiness:monitor:gate:test
```

结果：
```text
storage readiness monitor status gate can emit CI summary only: pass
storage readiness monitor status gate parses defaults and thresholds: pass
tests 21, pass 21
```

实际 observation gate：
```powershell
node tools/storage/run_storage_readiness_monitor_status_gate.mjs --repeat-count 1 --skip-operator-ui --interval-ms 250 --require-min-duration-ms 250 --strict --ci-summary-only
```

结果：
```text
contractVersion: 1
scope: storage_readiness_promotion
mode: observation
status: blocked
ready: false
reasonCodes:
  checks_not_ready
  external_dependencies_not_ready
headline:
  storage readiness observation blocked; next=configure_windchill_source_base_url
detail:
  reasons=checks_not_ready|external_dependencies_not_ready; blockedActions=4; configuredActions=0; missingEnvVars=13
nextActionCode: configure_windchill_source_base_url
nextActionConfigured: false
blockedActionCodes:
  configure_windchill_source_base_url
  configure_windchill_source_credentials
  configure_windchill_project_scope
  configure_object_store_backend
configuredActionCodes: []
missingEnvVarCount: 13
```

这条证据说明 summary-only 路径已经能给 CI 提供足够的发布阻塞摘要；完整 gate 结果仍可通过默认输出取得。

## 2026-06-28 CI markdown summary 复验

本轮在 `ciSummary` 中新增 `markdown`，用于 GitHub Step Summary、PR 注释或发布面板直接展示。

聚焦单测：
```powershell
npm run storage:readiness:monitor:gate:test
```

结果：
```text
storage readiness monitor status gate builds compact CI summary: pass
storage readiness monitor status gate summarizes promotion readiness blockers: pass
tests 21, pass 21
```

结构化摘要中的 Markdown 形态：
```text
### storage readiness observation blocked; next=configure_windchill_source_base_url

- Status: blocked
- Ready: no
- Detail: reasons=checks_not_ready|external_dependencies_not_ready; blockedActions=4; configuredActions=0; missingEnvVars=13
- Next action: `configure_windchill_source_base_url`
- Reasons: `checks_not_ready`, `external_dependencies_not_ready`
- Blocked actions: `configure_windchill_source_base_url`, `configure_windchill_source_credentials`, `configure_windchill_project_scope`, `configure_object_store_backend`
- Configured actions: none
- Missing env vars: 13
```

这条证据说明 CI 现在不只可以读 compact JSON，也可以直接复用稳定 Markdown 块生成发布阻塞摘要。

## 2026-06-28 CI markdown-only output 复验

本轮新增 `--ci-markdown-only`，用于让 CI 直接拿到 `ciSummary.markdown` 纯文本。

聚焦单测：
```powershell
npm run storage:readiness:monitor:gate:test
```

结果：
```text
storage readiness monitor status gate can emit CI summary or Markdown only: pass
storage readiness monitor status gate parses defaults and thresholds: pass
tests 21, pass 21
```

实际 observation gate：
```powershell
node tools/storage/run_storage_readiness_monitor_status_gate.mjs --repeat-count 1 --skip-operator-ui --interval-ms 250 --require-min-duration-ms 250 --strict --ci-markdown-only
```

结果：
```text
### storage readiness observation blocked; next=configure_windchill_source_base_url

- Status: blocked
- Ready: no
- Detail: reasons=checks_not_ready|external_dependencies_not_ready; blockedActions=4; configuredActions=0; missingEnvVars=13
- Next action: `configure_windchill_source_base_url`
- Reasons: `checks_not_ready`, `external_dependencies_not_ready`
- Blocked actions: `configure_windchill_source_base_url`, `configure_windchill_source_credentials`, `configure_windchill_project_scope`, `configure_object_store_backend`
- Configured actions: none
- Missing env vars: 13
```

这条证据说明 CI Step Summary/PR 注释可以不解析 JSON，直接消费 gate 输出的 Markdown 文本；退出码仍由完整 gate 判定控制。

## 2026-06-28 CI output package scripts 复验

本轮在 `package.json` 中补充 CI/发布可直接调用的脚本封装。

聚焦单测：
```powershell
npm run storage:readiness:monitor:gate:test
```

结果：
```text
storage readiness promotion gate package script stays strict and ready-required: pass
tests 21, pass 21
```

脚本合同：
```text
storage:readiness:monitor:gate:ci-summary
  node tools/storage/run_storage_readiness_monitor_status_gate.mjs --ci-summary-only
storage:readiness:monitor:gate:ci-markdown
  node tools/storage/run_storage_readiness_monitor_status_gate.mjs --ci-markdown-only
storage:readiness:promotion:gate:ci-summary
  node tools/storage/run_storage_readiness_monitor_status_gate.mjs --require-ready --strict --ci-summary-only
storage:readiness:promotion:gate:ci-markdown
  node tools/storage/run_storage_readiness_monitor_status_gate.mjs --require-ready --strict --ci-markdown-only
```

这条证据说明 CI 可以优先使用 npm scripts，而不是复制完整 node 命令；promotion 脚本仍保持 strict ready-required。

## 2026-06-28 monitor status gate help 输出复验

本轮给 monitor status gate 增加 `--help/-h`，用于查询 CLI 参数和 npm shortcut。

聚焦单测：
```powershell
npm run storage:readiness:monitor:gate:test
```

结果：
```text
storage readiness monitor status gate documents CLI help: pass
tests 22, pass 22
```

实际 help 命令：
```powershell
node tools/storage/run_storage_readiness_monitor_status_gate.mjs --help
```

关键输出：
```text
Storage readiness monitor status gate
--require-ready
--strict
--ci-summary-only
--ci-markdown-only
npm run storage:readiness:monitor:gate:ci-summary
npm run storage:readiness:monitor:gate:ci-markdown
npm run storage:readiness:promotion:gate:ci-summary
npm run storage:readiness:promotion:gate:ci-markdown
```

这条证据说明调用方可以无副作用地查看 gate 参数；help 路径不会启动外部依赖预检。

## 2026-06-28 monitor status gate help script 复验

本轮新增 `storage:readiness:monitor:gate:help`，让 npm scripts 层也能直接发现 gate 参数。

聚焦单测：
```powershell
npm run storage:readiness:monitor:gate:test
```

结果：
```text
storage readiness promotion gate package script stays strict and ready-required: pass
storage readiness monitor status gate documents CLI help: pass
tests 22, pass 22
```

实际 npm help：
```powershell
npm run storage:readiness:monitor:gate:help
```

关键输出：
```text
Storage readiness monitor status gate
npm run storage:readiness:monitor:gate
npm run storage:readiness:monitor:gate:ci-summary
npm run storage:readiness:monitor:gate:ci-markdown
npm run storage:readiness:monitor:gate:help
npm run storage:readiness:promotion:gate
npm run storage:readiness:promotion:gate:ci-summary
npm run storage:readiness:promotion:gate:ci-markdown
```

这条证据说明 help 已经可以从 npm scripts 层调用，并且仍然只是输出 usage，不运行 readiness gate。

## 2026-06-28 CI summary artifact files 复验

本轮新增 `--ci-summary-file` 和 `--ci-markdown-file`，用于在保留 stdout 行为的同时写出 CI 摘要文件。

聚焦单测：
```powershell
npm run storage:readiness:monitor:gate:test
```

结果：
```text
storage readiness monitor status gate can write CI summary artifacts: pass
storage readiness monitor status gate parses defaults and thresholds: pass
tests 23, pass 23
```

实际 observation gate：
```powershell
npm run storage:readiness:monitor:gate -- --repeat-count 1 --skip-operator-ui --interval-ms 250 --require-min-duration-ms 250 --strict --ci-summary-file tmp/storage-readiness-ci/ci-summary.json --ci-markdown-file tmp/storage-readiness-ci/ci-summary.md --ci-summary-only
```

关键结果：
```text
stdout.headline:
  storage readiness observation blocked; next=configure_windchill_source_base_url
ci-summary.json.headline:
  storage readiness observation blocked; next=configure_windchill_source_base_url
ci-summary.md:
  ### storage readiness observation blocked; next=configure_windchill_source_base_url
```

这条证据说明 summary 文件和 Markdown 文件与 stdout compact summary 同源，CI 可以同时保留机器摘要和人读摘要。

## 2026-06-28 CI manifest explicit file 复验

本轮新增 `--ci-manifest-file`，用于显式指定 artifact manifest 的写入路径。

聚焦单测：
```powershell
npm run storage:readiness:monitor:gate:test
```

结果：
```text
storage readiness monitor status gate documents CLI help: pass
storage readiness monitor status gate parses defaults and thresholds: pass
tests 23, pass 23
```

实际 observation gate：
```powershell
npm run storage:readiness:monitor:gate -- --repeat-count 1 --skip-operator-ui --interval-ms 250 --require-min-duration-ms 250 --strict --ci-artifact-dir tmp/storage-readiness-ci-custom --ci-manifest-file tmp/storage-readiness-manifests/ci-artifacts.json --ci-summary-only
```

关键结果：
```text
manifestFile:
  tmp/storage-readiness-manifests/ci-artifacts.json
summaryFile:
  tmp/storage-readiness-ci-custom/ci-summary.json
markdownFile:
  tmp/storage-readiness-ci-custom/ci-summary.md
```

这条证据说明 manifest 可以独立放置，同时继续索引同一个 artifact bundle。

## 2026-06-28 CI artifact directory 复验

本轮新增 `--ci-artifact-dir`，用于一次指定目录并生成固定文件名。

聚焦单测：
```powershell
npm run storage:readiness:monitor:gate:test
```

结果：
```text
storage readiness monitor status gate can write CI summary artifacts: pass
storage readiness monitor status gate documents CLI help: pass
tests 23, pass 23
```

实际 observation gate：
```powershell
npm run storage:readiness:monitor:gate -- --repeat-count 1 --skip-operator-ui --interval-ms 250 --require-min-duration-ms 250 --strict --ci-artifact-dir tmp/storage-readiness-ci-dir --ci-summary-only
```

关键结果：
```text
tmp/storage-readiness-ci-dir/ci-summary.json
  headline: storage readiness observation blocked; next=configure_windchill_source_base_url
tmp/storage-readiness-ci-dir/ci-summary.md
  first line: ### storage readiness observation blocked; next=configure_windchill_source_base_url
```

这条证据说明 CI 可以只传 artifact 目录，同时得到机器可读 JSON 和人读 Markdown 两份摘要。

## 2026-06-28 CI artifact result metadata 复验

本轮让完整 gate JSON 返回 `ciArtifacts`，记录实际写出的 artifact 路径。

聚焦单测：
```powershell
npm run storage:readiness:monitor:gate:test
```

结果：
```text
storage readiness monitor status gate can write CI summary artifacts: pass
tests 23, pass 23
```

实际 observation gate：
```powershell
npm run storage:readiness:monitor:gate -- --repeat-count 1 --skip-operator-ui --interval-ms 250 --require-min-duration-ms 250 --strict --ci-artifact-dir tmp/storage-readiness-ci-meta
```

关键结果：
```text
ciArtifacts.summaryFile:
  tmp/storage-readiness-ci-meta/ci-summary.json
ciArtifacts.markdownFile:
  tmp/storage-readiness-ci-meta/ci-summary.md
ciArtifacts.writtenFiles:
  tmp/storage-readiness-ci-meta/ci-summary.json
  tmp/storage-readiness-ci-meta/ci-summary.md
```

这条证据说明默认完整 JSON 现在可以作为 artifact 索引；compact/Markdown-only stdout 仍保持轻量输出。

## 2026-06-28 CI artifact package scripts 复验

本轮新增 observation/promotion 两个 artifact npm scripts，并同步 help 文本。

聚焦单测：
```powershell
npm run storage:readiness:monitor:gate:test
```

结果：
```text
storage readiness promotion gate package script stays strict and ready-required: pass
storage readiness monitor status gate documents CLI help: pass
tests 23, pass 23
```

脚本合同：
```text
storage:readiness:monitor:gate:ci-artifacts
  node tools/storage/run_storage_readiness_monitor_status_gate.mjs --ci-artifact-dir tmp/storage-readiness-ci
storage:readiness:promotion:gate:ci-artifacts
  node tools/storage/run_storage_readiness_monitor_status_gate.mjs --require-ready --strict --ci-artifact-dir tmp/storage-readiness-ci
```

实际 npm observation artifact gate：
```powershell
npm run storage:readiness:monitor:gate:ci-artifacts -- --repeat-count 1 --skip-operator-ui --interval-ms 250 --require-min-duration-ms 250 --strict --ci-summary-only
```

关键结果：
```text
tmp/storage-readiness-ci/ci-summary.json
tmp/storage-readiness-ci/ci-summary.md
headline:
  storage readiness observation blocked; next=configure_windchill_source_base_url
```

这条证据说明 CI 可以直接使用 npm script 写出固定 artifact 摘要；promotion 版本仍保持 strict ready-required。

## 2026-06-28 CI artifact typed files 复验

本轮在 `ciArtifacts` 中新增结构化 `files` 列表，补充每个 artifact 的 kind 和 mediaType。

聚焦单测：
```powershell
npm run storage:readiness:monitor:gate:test
```

结果：
```text
storage readiness monitor status gate can write CI summary artifacts: pass
tests 23, pass 23
```

实际完整 JSON gate：
```powershell
npm run storage:readiness:monitor:gate -- --repeat-count 1 --skip-operator-ui --interval-ms 250 --require-min-duration-ms 250 --strict --ci-artifact-dir tmp/storage-readiness-ci-typed
```

关键结果：
```text
ciArtifacts.files:
  summary_json | application/json | tmp/storage-readiness-ci-typed/ci-summary.json
  summary_markdown | text/markdown | tmp/storage-readiness-ci-typed/ci-summary.md
ciArtifacts.writtenFiles:
  tmp/storage-readiness-ci-typed/ci-summary.json
  tmp/storage-readiness-ci-typed/ci-summary.md
```

这条证据说明 artifact 索引现在既保留简单路径数组，也提供机器可分支的 typed file 列表。

## 2026-06-28 CI artifact byte metadata 复验

本轮在 `ciArtifacts.files[*]` 中新增 `bytes`，记录实际写入内容的 UTF-8 字节数。

聚焦单测：
```powershell
npm run storage:readiness:monitor:gate:test
```

结果：
```text
storage readiness monitor status gate can write CI summary artifacts: pass
tests 23, pass 23
```

实际完整 JSON gate：
```powershell
npm run storage:readiness:monitor:gate -- --repeat-count 1 --skip-operator-ui --interval-ms 250 --require-min-duration-ms 250 --strict --ci-artifact-dir tmp/storage-readiness-ci-bytes
```

关键结果：
```text
ciArtifacts.files:
  summary_json | application/json | bytes=1401
  summary_markdown | text/markdown | bytes=578
```

这条证据说明 artifact metadata 现在能直接支持大小展示和上传前检查。

## 2026-06-28 CI artifact sha256 metadata 复验

本轮在 `ciArtifacts.files[*]` 中新增 `sha256`，用于校验 artifact 内容。

聚焦单测：
```powershell
npm run storage:readiness:monitor:gate:test
```

结果：
```text
storage readiness monitor status gate can write CI summary artifacts: pass
tests 23, pass 23
```

实际完整 JSON gate：
```powershell
npm run storage:readiness:monitor:gate -- --repeat-count 1 --skip-operator-ui --interval-ms 250 --require-min-duration-ms 250 --strict --ci-artifact-dir tmp/storage-readiness-ci-sha
```

关键结果：
```text
ciArtifacts.files:
  summary_json | sha256=5e4c84b1c00de3d9...
  summary_markdown | sha256=dba0d0d0e0347b24...
```

这条证据说明完整 gate result 现在可以同时索引 artifact 路径、类型、大小和内容指纹。

## 2026-06-28 CI artifact portable path 复验

本轮在 `ciArtifacts.files[*]` 中新增 `portablePath`，用于跨平台展示 artifact 路径。

聚焦单测：
```powershell
npm run storage:readiness:monitor:gate:test
```

结果：
```text
storage readiness monitor status gate can write CI summary artifacts: pass
tests 23, pass 23
```

实际完整 JSON gate：
```powershell
npm run storage:readiness:monitor:gate -- --repeat-count 1 --skip-operator-ui --interval-ms 250 --require-min-duration-ms 250 --strict --ci-artifact-dir tmp/storage-readiness-ci-portable
```

关键结果：
```text
path:
  tmp\storage-readiness-ci-portable\ci-summary.json
portablePath:
  tmp/storage-readiness-ci-portable/ci-summary.json
```

这条证据说明完整 gate result 同时提供本机路径和跨平台展示路径。

## 2026-06-28 CI artifact aggregate metadata 复验

本轮在 `ciArtifacts` 顶层新增汇总字段，供 CI 日志和发布面板快速展示。

聚焦单测：
```powershell
npm run storage:readiness:monitor:gate:test
```

结果：
```text
storage readiness monitor status gate can write CI summary artifacts: pass
tests 23, pass 23
```

实际完整 JSON gate：
```powershell
npm run storage:readiness:monitor:gate -- --repeat-count 1 --skip-operator-ui --interval-ms 250 --require-min-duration-ms 250 --strict --ci-artifact-dir tmp/storage-readiness-ci-aggregate
```

关键结果：
```text
ciArtifacts.fileCount: 2
ciArtifacts.totalBytes: 1979
ciArtifacts.kinds:
  summary_json
  summary_markdown
```

这条证据说明完整 gate result 现在既能展开 artifact 明细，也能直接读取顶层汇总。

## 2026-06-28 CI artifact contract metadata 复验

本轮在 `ciArtifacts` 顶层新增 `contractVersion` 和 `scope`。

聚焦单测：
```powershell
npm run storage:readiness:monitor:gate:test
```

结果：
```text
storage readiness monitor status gate can write CI summary artifacts: pass
tests 23, pass 23
```

实际完整 JSON gate：
```powershell
npm run storage:readiness:monitor:gate -- --repeat-count 1 --skip-operator-ui --interval-ms 250 --require-min-duration-ms 250 --strict --ci-artifact-dir tmp/storage-readiness-ci-contract
```

关键结果：
```text
ciArtifacts.contractVersion: 1
ciArtifacts.scope: storage_readiness_ci_artifacts
ciArtifacts.fileCount: 2
```

这条证据说明 artifact 索引现在有独立合同标识，后续面板可以先识别 scope/version 再消费字段。

## 2026-06-28 CI artifact manifest file 复验

本轮在 `--ci-artifact-dir` 模式下新增 `ci-artifacts.json` manifest。

聚焦单测：
```powershell
npm run storage:readiness:monitor:gate:test
```

结果：
```text
storage readiness monitor status gate can write CI summary artifacts: pass
tests 23, pass 23
```

实际 observation artifact gate：
```powershell
npm run storage:readiness:monitor:gate:ci-artifacts -- --repeat-count 1 --skip-operator-ui --interval-ms 250 --require-min-duration-ms 250 --strict --ci-summary-only
```

关键结果：
```text
tmp/storage-readiness-ci/ci-artifacts.json
manifestWritten: true
fileCount: 2
writtenFiles:
  tmp/storage-readiness-ci/ci-summary.json
  tmp/storage-readiness-ci/ci-summary.md
  tmp/storage-readiness-ci/ci-artifacts.json
```

这条证据说明 artifact 目录现在自带索引文件，后续 CI 步骤不必依赖 stdout 才能发现摘要文件。

## 2026-06-28 CI artifact manifest source metadata 复验

本轮在 `ciArtifacts` / `ci-artifacts.json` 中新增 gate 来源元数据。

聚焦单测：
```powershell
npm run storage:readiness:monitor:gate:test
```

结果：
```text
storage readiness monitor status gate can write CI summary artifacts: pass
tests 23, pass 23
```

实际 observation artifact gate：
```powershell
npm run storage:readiness:monitor:gate:ci-artifacts -- --repeat-count 1 --skip-operator-ui --interval-ms 250 --require-min-duration-ms 250 --strict --ci-summary-only
```

关键结果：
```text
manifest.generatedAt:
  2026-06-28T...
manifest.gateKind:
  storage_readiness_monitor_status_gate
manifest.gateOk:
  true
```

这条证据说明 manifest 文件脱离 stdout 后，也能表达 gate 来源、生成时间和 gate 运行结果。

## 2026-06-28 CI artifact manifest readiness summary 复验

本轮在 `ciArtifacts` / `ci-artifacts.json` 中新增 promotion/readiness 摘要字段。

聚焦单测：
```powershell
npm run storage:readiness:monitor:gate:test
```

结果：
```text
storage readiness monitor status gate can write CI summary artifacts: pass
tests 23, pass 23
```

实际 observation artifact gate：
```powershell
npm run storage:readiness:monitor:gate:ci-artifacts -- --repeat-count 1 --skip-operator-ui --interval-ms 250 --require-min-duration-ms 250 --strict --ci-summary-only
```

关键结果：
```text
manifest.gateOk: true
manifest.promotionMode: observation
manifest.promotionReady: false
manifest.promotionStatus: blocked
manifest.promotionReasonCodes:
  checks_not_ready
  external_dependencies_not_ready
```

这条证据说明 manifest 现在能独立表达“gate 成功运行，但 readiness 仍阻塞”的状态。

## 2026-06-28 CI artifact manifest next action 复验

本轮在 `ciArtifacts` / `ci-artifacts.json` 中新增 next action 和 remediation action 摘要。

聚焦单测：
```powershell
npm run storage:readiness:monitor:gate:test
```

结果：
```text
storage readiness monitor status gate can write CI summary artifacts: pass
tests 23, pass 23
```

实际 observation artifact gate：
```powershell
npm run storage:readiness:monitor:gate:ci-artifacts -- --repeat-count 1 --skip-operator-ui --interval-ms 250 --require-min-duration-ms 250 --strict --ci-summary-only
```

关键结果：
```text
manifest.promotionNextActionCode:
  configure_windchill_source_base_url
manifest.promotionNextActionConfigured:
  false
manifest.remediationMissingEnvVarCount:
  13
manifest.remediationBlockedActionCodes:
  configure_windchill_source_base_url
  configure_windchill_source_credentials
  configure_windchill_project_scope
  configure_object_store_backend
```

这条证据说明 manifest 现在不只表达 blocked 状态，也能直接给出下一步 remediation 摘要。

## 2026-06-28 CI artifact manifest text summary 复验

本轮在 `ciArtifacts` / `ci-artifacts.json` 中新增 `promotionHeadline` 和 `promotionDetail`。

聚焦单测：
```powershell
npm run storage:readiness:monitor:gate:test
```

结果：
```text
storage readiness monitor status gate can write CI summary artifacts: pass
tests 23, pass 23
```

实际 observation artifact gate：
```powershell
npm run storage:readiness:monitor:gate:ci-artifacts -- --repeat-count 1 --skip-operator-ui --interval-ms 250 --require-min-duration-ms 250 --strict --ci-summary-only
```

关键结果：
```text
manifest.promotionHeadline:
  storage readiness observation blocked; next=configure_windchill_source_base_url
manifest.promotionDetail:
  reasons=checks_not_ready|external_dependencies_not_ready; blockedActions=4; configuredActions=0; missingEnvVars=13
```

这条证据说明 manifest 可以直接生成发布面板顶部的人读摘要。

## 2026-06-28 CI artifact directory metadata 复验

本轮在 `ciArtifacts` / `ci-artifacts.json` 中新增 artifact 根目录 metadata。

聚焦单测：
```powershell
npm run storage:readiness:monitor:gate:test
```

结果：
```text
storage readiness monitor status gate can write CI summary artifacts: pass
tests 23, pass 23
```

实际 observation artifact gate：
```powershell
npm run storage:readiness:monitor:gate:ci-artifacts -- --repeat-count 1 --skip-operator-ui --interval-ms 250 --require-min-duration-ms 250 --strict --ci-summary-only
```

关键结果：
```text
manifest.artifactDir:
  tmp/storage-readiness-ci
manifest.artifactPortableDir:
  tmp/storage-readiness-ci
```

这条证据说明 manifest 现在可以直接定位 artifact bundle 根目录。

## 2026-06-28 CI artifact top-level portable files 复验

本轮在 `ciArtifacts` 顶层新增 summary/Markdown 的 portable file 字段。

聚焦单测：
```powershell
npm run storage:readiness:monitor:gate:test
```

结果：
```text
storage readiness monitor status gate can write CI summary artifacts: pass
tests 23, pass 23
```

实际 observation artifact gate：
```powershell
npm run storage:readiness:monitor:gate:ci-artifacts -- --repeat-count 1 --skip-operator-ui --interval-ms 250 --require-min-duration-ms 250 --strict --ci-summary-only
```

关键结果：
```text
summaryPortableFile:
  tmp/storage-readiness-ci/ci-summary.json
markdownPortableFile:
  tmp/storage-readiness-ci/ci-summary.md
manifestPortablePath:
  tmp/storage-readiness-ci/ci-artifacts.json
```

这条证据说明调用方不用按 kind 查找，也能直接读取三份核心 artifact 的展示路径。

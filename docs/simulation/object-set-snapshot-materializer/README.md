# Object Set Snapshot Materializer 介入设计

日期：2026-06-25

## 目标

`object_set` snapshot materializer 是 `core.simulation` 第一次真正读取真实对象世界的入口。它的职责不是运行仿真，也不是写回对象，而是在创建 run 前，把一个已保存的 ObjectSet 解析成可审计、可复现、不会漂移的 `SimulationSnapshotReference`。

本设计只定义介入方式、权限语义、快照摘要、失败原子性和代码闸门。当前不实现真实对象读取代码，也不新增数据库表。

## 当前项目依据

当前代码里已经有可复用的对象边界：

```text
packages/shared/src/objects.ts
apps/api/src/core/runtime/platform_runtime_services.ts
apps/api/src/platform/objects/platform_object_service.ts
apps/api/src/platform/objects/platform_object_saved_sets.ts
apps/api/src/platform/simulation/simulation_adapters.ts
apps/api/src/platform/simulation/simulation_snapshot_materializer.ts
```

关键现有接口：

```text
PlatformObjectService.getSavedObjectSet(objectSetId, access, options)
PlatformSavedObjectSetRecord
PlatformSavedObjectSetResponse
PlatformObjectSetAccessRequest
PlatformObjectSetAccessDecision
SimulationSnapshotMaterializer
SimulationSnapshotMaterializeInput
SimulationSnapshotReference
```

这意味着第一版 `object_set` materializer 不需要直接查询对象表，也不应该绕过 `PlatformObjectService`。它只允许通过现有对象服务读取 saved ObjectSet。

## 非目标

当前不要做：

- 不在 `PlatformSimulationService` 里 import `PlatformObjectService`。
- 不让 simulation route 直接读取 ObjectSet 内容。
- 不把完整对象 JSON 塞进 `SimulationRun.snapshot`。
- 不新增 proposal、governed write 或真实对象写入。
- 不新增 TimescaleDB、PostGIS 或 worker。
- 不让 UI 传入对象明细来代替后端快照。
- 不在没有权限上下文的情况下读取 saved ObjectSet。

当前代码状态：

```text
apps/api/src/platform/simulation/object_set_snapshot_materializer.ts
apps/api/src/platform/simulation/object_set_snapshot_materializer.test.ts
```

这一批只落 `object_set` adapter 骨架和 contract 测试。它通过注入的 `objects.getSavedObjectSet` 读取 saved ObjectSet 摘要，并在 adapter input 上预留 `objectSetAccess`。默认 runtime 仍不切换到 `object_set`；route 层只在创建 run 时注入 `"use"` 模式的 ObjectSet access，不直接读取 ObjectSet。

## 分层边界

```mermaid
flowchart TB
  route["simulation route\nproject guard"]
  service["PlatformSimulationService\ncreateRun"]
  adapter["ObjectSetSnapshotMaterializer\nadapter implementation"]
  objects["PlatformObjectService\ngetSavedObjectSet"]
  saved["PlatformSavedObjectSetRecord\nmembership/version"]
  run["SimulationRun\nsnapshot reference"]
  store["SimulationStore\nrun ledger"]

  route --> service
  service --> adapter
  adapter --> objects
  objects --> saved
  adapter --> run
  service --> store
```

依赖方向必须保持：

```text
object_set materializer -> PlatformObjectService
PlatformSimulationService -> SimulationSnapshotMaterializer
PlatformSimulationService -/-> PlatformObjectService
SimulationStore -/-> PlatformObjectService
```

## 输入契约

现有 `SimulationSnapshotMaterializeInput` 已经包含：

```text
scenario
runId
snapshot
scope
actor
```

`object_set` 阶段还需要补一个权限上下文，不能只靠 actor 字符串：

```text
access.principal
access.mode = "use" or "read"
access.projectId
access.resourceId
access.resourceType
access.scope
admin override, if any, must be explicit
```

第一批代码建议新增 API 内部类型，不放进 shared 公共包：

```text
SimulationSnapshotAccessContext
SimulationSnapshotMaterializeInput.objectSetAccess?
```

这样 route 可以继续做 project guard，adapter 读取 ObjectSet 时也能带着真实的 `PlatformObjectSetAccessRequest`。

## ObjectSet 读取语义

第一版读取顺序：

```text
1. validate scenario.savedObjectSetId or request.snapshot.sourceSavedObjectSetId
2. build PlatformObjectSetAccessRequest from simulation snapshot access context
3. call objects.getSavedObjectSet(savedObjectSetId, access, readOptions)
4. reject null as 404
5. reject access.ok === false as 403
6. build SimulationSnapshotReference from saved object set metadata
7. return snapshot reference to createRun
8. createRun stores the run only after materializer succeeds
```

读取选项应该保守：

```text
objectIdsLimit: configured preview/member proof limit
objectIdsCursor: undefined for the first gate
```

不要在第一版中分页拉完整对象全集。完整对象快照如果未来需要，应走单独 snapshot storage，而不是塞进 run。

## Snapshot Reference 映射

`SimulationSnapshotReference` 应从 saved ObjectSet 摘要映射：

```text
snapshotId
sourceSavedObjectSetId
objectCount
linkCount
ontologyVersion
frozenAt
lineage
```

建议字段：

```text
snapshotId = "object-set-snapshot:<runId>:<membershipVersion>"
sourceSavedObjectSetId = saved.objectSetId
objectCount = saved.objectIdsTotal ?? saved.total
linkCount = response.records links summary, or omitted until indexed link counts exist
ontologyVersion = scenario.ontologyVersion or saved.query ontology metadata when available
frozenAt = materialization time
```

`lineage` 至少包含：

```text
source = "saved_object_set"
sourceObjectSetId
membershipVersion
lineageVersion
savedAt
updatedAt
query
objectTypeId
objectIdsTotal
objectIdsTotalMode
objectIdsHasMore
materializer
materializerVersion
generatedAt
generatedBy
projectId
resourceId
resourceType
```

如果 `PlatformSavedObjectSetResponse.kernel` 可用，可以附加：

```text
kernel.readSurface.source
kernel.readSurface.snapshotId
kernel.activeView
```

但不要把完整 `records` 或完整 `objectIds` 全量写入 lineage。

## 数量与性能边界

第一版只支持摘要快照：

```text
maxObjectIdsPreview: 500 or lower
maxSnapshotObjectsForInlineRun: 0
maxMaterializationMs: explicit config later
full object records in run.snapshot: forbidden
```

当 saved ObjectSet 很大时，materializer 仍然可以创建 run，但只能保存摘要和 lineage。后续需要完整状态时，再新增：

```text
platform_simulation_snapshots
platform_simulation_snapshot_objects
platform_simulation_snapshot_links
```

这一组表必须另开设计和 migration gate，不和第一版 adapter 混在一起。

## 权限语义

Project guard 只证明用户可以进入 simulation project，不等于可以读取任意 saved ObjectSet。

`object_set` materializer 必须调用：

```text
objects.getSavedObjectSet(savedObjectSetId, access, options)
```

其中 `access` 至少应带：

```text
mode: "use"
principal
projectId
resourceId
resourceType
scope
```

如果当前 object service 只对 `read` 做显式策略，第一版可以先使用 `mode: "read"`，但设计上应保留 `use`，因为 simulation run 是执行用途，不只是页面查看。

禁止：

```text
objects.getSavedObjectSet(savedObjectSetId)
objects.query(saved.query) without access
objects.objectSet(saved.query) without access
```

## 原子性和失败语义

Materializer 失败时：

```text
no run
no tick
no event
no metric
no state
```

错误映射：

```text
400 missing savedObjectSetId
403 object set access denied
404 saved object set not found
409 object set version mismatch
413 object set exceeds configured snapshot policy
503 object service unavailable
```

如果未来写入 snapshot storage，必须先设计 orphan cleanup 或 abandoned marker。没有 cleanup 设计前，不允许在 createRun 前写不可追踪的 snapshot 业务事实。

## Drift 规则

run 创建后，snapshot 不能跟着 saved ObjectSet 更新漂移。

必须记录：

```text
membershipVersion
lineageVersion
savedAt
updatedAt
sourceObjectSetId
materializerVersion
```

如果用户想基于新 ObjectSet 版本重跑，应创建新 run，而不是刷新旧 run snapshot。

## 第一批代码闸门

允许新增：

```text
apps/api/src/platform/simulation/object_set_snapshot_materializer.ts
apps/api/src/platform/simulation/object_set_snapshot_materializer.test.ts
```

当前已落地：

```text
adapter calls objects.getSavedObjectSet with scoped access
missing savedObjectSetId rejects before object service call
access denied response rejects and creates no run
missing saved ObjectSet rejects
snapshot lineage includes membershipVersion and scope
returned run snapshot is defensive cloned
PlatformSimulationService does not import PlatformObjectService
simulation route createRun injects ObjectSet use access into materializer input
```

允许改动：

```text
apps/api/src/platform/simulation/simulation_adapters.ts
apps/api/src/platform/simulation/platform_simulation.ts
```

前提是只增加 adapter 输入里的权限上下文，不让 service 直接依赖对象服务。

第一批测试必须证明：

```text
adapter calls objects.getSavedObjectSet with scoped access
missing savedObjectSetId rejects before object service call
access denied response rejects and creates no run
missing saved ObjectSet rejects and creates no run
snapshot lineage includes membershipVersion and scope
returned run snapshot is defensive cloned
PlatformSimulationService does not import PlatformObjectService
```

验证命令：

```text
npx tsx --test apps/api/src/platform/simulation/object_set_snapshot_materializer.test.ts apps/api/src/platform/simulation/simulation_snapshot_materializer.test.ts apps/api/src/platform/simulation/platform_simulation.test.ts
npm --prefix apps/api run typecheck
npm run typecheck
git diff --check
```

## 与 manual materializer 的关系

`manual` materializer 适合外部系统已经生成了 snapshot 摘要的场景。它不读取对象服务。

`object_set` materializer 适合平台内 saved ObjectSet 作为 run 输入的场景。它读取对象服务，但只通过 adapter 读取。

两者共同约束：

```text
snapshot is run input
snapshot does not drift
snapshot does not write real objects
snapshot failure creates no run
```

## 后续升级

后续如果要从摘要快照升级到完整状态快照，必须新增独立设计：

```text
snapshot storage schema
snapshot object paging
snapshot link paging
snapshot checksum
orphan cleanup
restore/replay contract
capacity test
```

这一步应排在 PostgreSQL ledger gate 稳定之后，不能和 `object_set` adapter 第一版同时推进。

## 结论

`object_set` materializer 可以把仿真推进到真实对象世界的边缘，但边界必须很窄：只通过 `PlatformObjectService.getSavedObjectSet` 读取、只写 run snapshot 摘要、只记录可审计 lineage、不产生真实世界副作用。这样 simulation 可以成长为推演沙盘，同时仍然和对象账本、治理写入、重型计算保持分层。

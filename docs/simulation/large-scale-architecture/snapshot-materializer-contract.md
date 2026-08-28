# Snapshot Materializer Contract 设计

日期：2026-06-25

## 目标

`SimulationSnapshotMaterializer` 是 simulation 从 detached 沙盘进入真实对象世界的第一道闸门。它允许 run 基于真实 ObjectSet、本体版本和对象链接生成冻结快照，但不允许 `PlatformSimulationService` 直接读取真实对象内核。

本文件定义 snapshot adapter 的契约、边界、失败语义和测试要求。进入代码前必须先满足这里的设计约束。

## 核心原则

- snapshot 是 run 的输入，不是实时查询。
- materializer 可以读取真实对象，但 service 不直接读。
- snapshot 一旦创建，历史 run 不随真实对象变化而漂移。
- materialization 失败不能产生半创建 run。
- snapshot lineage 必须足够审计：来源、版本、过滤条件、生成时间、对象数量。
- snapshot adapter 不生成 proposal，不真实写入对象。

## 分层位置

```mermaid
flowchart TB
  scenario["SimulationScenario\nsavedObjectSetId / ontologyVersion"]
  service["PlatformSimulationService\ncreateRun"]
  materializer["SimulationSnapshotMaterializer\nadapter contract"]
  objects["core.objects\nObjectSet / objects / links"]
  ontology["core.ontology\nobject/link semantics"]
  run["SimulationRun\nsnapshot reference"]
  store["SimulationStore\nrun + ledger"]

  scenario --> service
  service --> materializer
  materializer --> objects
  materializer --> ontology
  materializer --> run
  service --> store
```

允许依赖：

```text
adapter implementation -> core.objects
adapter implementation -> core.ontology
adapter implementation -> project/resource permissions
```

禁止依赖：

```text
PlatformSimulationService -> core.objects
PlatformSimulationService -> ontology storage
materializer -> write.proposals
materializer -> source plugin writes
```

## 输入契约

materializer 输入应包含：

```text
scenario
runId
snapshot request
scope
actor
```

重要字段：

```text
scenario.scenarioId
scenario.savedObjectSetId
scenario.ontologyVersion
scenario.parameters
request.snapshot
scope.organizationId
scope.spaceId
scope.projectId
scope.resourceId
scope.resourceType
actor
```

输入不得包含：

```text
HTTP request
raw session object
database connection owned by route
UI-only filters
```

## 输出契约

materializer 输出应返回 `SimulationSnapshotReference`：

```text
snapshotId
sourceSavedObjectSetId
objectCount
linkCount
ontologyVersion
frozenAt
lineage
```

建议扩展 lineage：

```text
lineage.source = "saved_object_set" | "manual" | "external"
lineage.sourceVersion
lineage.materializer
lineage.materializerVersion
lineage.objectSetHash
lineage.filterHash
lineage.generatedBy
lineage.generatedAt
lineage.warnings
```

`lineage` 可以先是普通 JSON，但字段含义必须稳定，未来才能支撑审计和 replay。

## Snapshot 模式

### None

不读取真实对象。适用于当前 detached 阶段。

```text
snapshotMaterializer.mode = none
```

### Manual

调用方显式提供 snapshot 摘要，materializer 只补齐 lineage。适合 demo、测试和外部系统已经生成快照的场景。

```text
snapshotMaterializer.mode = manual
```

### Object Set

从 saved ObjectSet 读取对象、链接和版本信息，生成冻结快照引用。适合真实项目运行。

```text
snapshotMaterializer.mode = object_set
```

## 快照内容边界

第一阶段 snapshot 可以只保存引用和摘要：

```text
snapshotId
sourceSavedObjectSetId
objectCount
linkCount
ontologyVersion
frozenAt
lineage
```

后续如果需要保存完整对象状态，必须通过单独的 snapshot storage：

```text
platform_simulation_snapshots
platform_simulation_snapshot_objects
platform_simulation_snapshot_links
```

不要把完整对象 JSON 直接塞进 `SimulationRun.snapshot`。

## 原子性语义

`createRun` 使用 materializer 时必须满足：

```text
1. validate scenario
2. call materializer
3. materializer returns snapshot reference
4. create run with snapshot
5. store run
```

如果 materializer 在第 2 步失败：

- 不创建 run。
- 不创建 tick。
- 不写 event/metric/state。
- 返回可映射的错误。

如果 store run 在第 5 步失败：

- 不应留下不可追踪的 snapshot 作为业务事实。
- 如果 snapshot storage 已落库，应支持 orphan cleanup 或标记 abandoned。

## 权限语义

materializer 必须遵守项目和资源权限：

```text
projectId
resourceId
resourceType
actor
actorGroups
organizationId
spaceId
```

权限检查可以在 route 层完成项目入口控制，但 materializer 读取真实 ObjectSet 时仍应带上 scoped access options。不要用 unrestricted 读取绕过真实对象权限。

平台管理员例外必须显式出现在 access options 中，而不是隐藏在 adapter 内部。

## 版本与漂移

Snapshot 必须记录：

```text
ontologyVersion
objectSetVersion or objectSetHash
sourceUpdatedAt
frozenAt
materializerVersion
```

漂移规则：

- scenario 更新不改变已存在 run 的 snapshot。
- ObjectSet 更新不改变已存在 run 的 snapshot。
- ontology 发布新版本不改变已存在 run 的 snapshot。
- replay 需要新版本时，应创建新 run。

## 错误分类

建议错误状态：

```text
400 invalid snapshot request
403 snapshot source access forbidden
404 saved object set not found
409 ontology or object set version mismatch
413 snapshot source too large for configured limits
503 snapshot materializer unavailable
```

错误消息应能被 route/service 映射，但不要泄露底层 SQL 或源系统路径。

## Contract Test 要求

后续代码测试至少覆盖：

- detached mode 不读取真实对象。
- manual mode 能补齐 lineage。
- object_set mode 只通过 adapter 读取对象。
- materializer failure 不创建 run。
- snapshot reference 被保存到 run。
- scenario 更新后历史 run snapshot 不变。
- materializer 输出被 clone 或不可被外部 mutation 影响。

## 文件拆分建议

未来代码位置：

```text
apps/api/src/platform/simulation/simulation_snapshot_materializer.ts
apps/api/src/platform/simulation/simulation_snapshot_materializer.test.ts
apps/api/src/platform/simulation/simulation_snapshot_contract.test.ts
```

当前已落地的代码入口：

```text
apps/api/src/platform/simulation/simulation_snapshot_materializer.ts
apps/api/src/platform/simulation/simulation_snapshot_materializer.test.ts
```

这一批只实现 `manual` materializer helper：调用方必须提供可审计的 snapshot 摘要，helper 负责补齐 lineage、版本、scope 和 run 关联。它不读取真实 ObjectSet，不写 proposal，也不改变默认 detached runtime。`object_set` materializer 仍留在下一阶段，必须在真实对象权限和快照存储设计确认后再接入。

`object_set` 阶段的详细介入设计见：

```text
docs/simulation/object-set-snapshot-materializer/README.md
```

如果接真实对象：

```text
apps/api/src/platform/simulation/object_set_snapshot_materializer.ts
apps/api/src/platform/simulation/object_set_snapshot_materializer.test.ts
```

## 不做清单

当前不要做：

- 在 service 中直接查询 ObjectSet。
- 在 run snapshot 中塞完整对象全集。
- materializer 内生成 proposal。
- materializer 内写真实对象。
- 让 snapshot 随真实对象自动刷新。
- 用 UI 提供的对象数据代替后端快照。

## 结论

Snapshot Materializer 是 simulation 和真实世界之间的可控读边界。它让仿真可以基于真实对象启动，但不让仿真运行时变成真实对象服务的副作用。

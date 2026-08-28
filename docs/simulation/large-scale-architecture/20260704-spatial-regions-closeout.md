# 2026-07-04 Spatial Regions Closeout

## 当前任务结论

本轮在 Phase 8 的 spatial semantic adapter 线上完成了一个收束切口：在已有 region membership 查询之外，补齐了 run-scoped semantic spatial regions summary 查询。它仍然只读取 simulation state，不引入 PostGIS、graph path finding、runner commit 或 ontology service 写入逻辑。

## 已完成范围

- `packages/shared/src/simulation.ts` 增加 `SimulationSpatialRegionsQuery`、`SimulationSpatialRegionSummary`、`SimulationSpatialRegionsResponse` 和 response guard。
- `apps/api/src/platform/simulation/simulation_semantic_spatial_query_service.ts` 增加 `regions(...)`，复用有界 source-state scan，返回 `sourceStateCount` 和 `sourceTruncated`。
- `apps/api/src/platform/simulation/platform_simulation.ts` 与 `apps/api/src/core/runtime/platform_runtime_object_services.ts` 接入 `spatialRegions(...)`。
- `apps/api/src/routes/simulation.ts` 增加 `GET /api/simulation-runs/:runId/spatial/regions`。
- `apps/api/src/routes/simulation_spatial_regions_query_route_contract.ts` 增加独立 route contract。
- `apps/foundry-web/src/features/simulation/clients/simulationSpatialClient.ts` 增加 `loadSimulationSpatialRegions(...)` 和 path builder。
- `docs/simulation/large-scale-architecture/implementation-sequencing-and-code-gates.md` 已补 Phase 8 current evidence。

## 验证结果

```text
npx.cmd tsx --test packages/shared/src/simulation.test.ts apps/api/src/platform/simulation/simulation_semantic_spatial_query_service.test.ts apps/api/src/platform/simulation/platform_simulation.test.ts apps/api/src/routes/simulation_spatial_regions_query_route_contract.test.ts apps/api/src/routes/simulation_spatial_region_membership_route_contract.test.ts apps/api/src/routes/simulation.test.ts
52/52 passed

npm --prefix apps/foundry-web run test -- simulationSpatialClient.test.ts index.test.ts
15/15 passed

npm --prefix packages/shared run build
passed

npm --prefix apps/api run typecheck
passed

npm --prefix apps/foundry-web run typecheck
passed

node tools/quality/check_architecture_boundaries.mjs
passed, 3183 TypeScript source files scanned

git diff --check -- touched spatial/docs files
passed, with existing CRLF warning on apps/api/src/routes/simulation.test.ts
```

## 暂停点

当前切口可以暂停。下一次继续 sim spatial 时，建议不要马上做 PostGIS；先从下面三选一：

1. 把 regions summary 接入 minimal closed-loop summary/report，让 UI 和 proof bundle 能显示 `sourceTruncated`。
2. 增加 semantic adjacency/nearby 的只读 contract test，但仍基于 state semantic fields。
3. 开始设计 PostGIS adapter 之前的 adapter interface，让 semantic adapter 和 future PostGIS adapter 共用同一服务边界。

本轮停止在 semantic regions summary，未继续打开 nearby/path/distance 分支。

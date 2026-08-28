# Lim Shrimp 早期验证 Demo：现场核验记录（2026-08-01）

## 已完成

- 10 份运营型合成 CSV 已接入项目 `project-singapore-e57a8d12` 的数据管道 `project-singapore-e57a8d12-data-pipeline-20c6eb7e`，管道最终部署结果为“成功”，范围为选中输出 10、同步 0、连接 0。
- 10 个养虾运营对象类型已逐个经过本体草稿、校验、提交审核、带审计的管理员批准和发布：`AquacultureFarm`、`CultureUnit`、`ShrimpBatch`、`SensorDevice`、`WaterQualityReading`、`FeedingEvent`、`HealthEvent`、`EquipmentWorkOrder`、`CustomerOrder`、`HarvestPlan`。
- 对象索引通过平台持久化运维入口重建并完成：任务 `object-index:project:all:runtime:all:rebuild:2026-08-01T13:36:14.430Z:f4c55d61-0025-452c-89b4-1bf302337453`，快照 `object-index:2026-08-01T13:36:26.357Z:1vlwu04`，总对象 34,921、总链接 133。

## Demo 数据核验

| 对象类型 | 对象数 |
| --- | ---: |
| `AquacultureFarm` | 1 |
| `CultureUnit` | 2 |
| `ShrimpBatch` | 1 |
| `SensorDevice` | 4 |
| `WaterQualityReading` | 24 |
| `FeedingEvent` | 4 |
| `HealthEvent` | 1 |
| `EquipmentWorkOrder` | 1 |
| `CustomerOrder` | 1 |
| `HarvestPlan` | 1 |
| **合计** | **40** |

这 40 条记录均使用 `DEMO-` 前缀并带有来源记录 ID。合成关系共 65 条，数据库核验没有缺失目标；例如水质读数可沿 `water-reading-sensor` 读到 `DEMO-SENSOR-DO-01`，收获计划可同时读到批次和订单。

既有决策 Demo 也已核验：`DEMO-CASE-20260720-RAIN` 能读到 1 条公开天气观测和 1 条公开产量统计；3 个决策选项通过 `shrimp-decision-option-case` 的 **incoming** 方向读回。该方向已写入 `lim-shrimp-ai-readonly-demo-contract.json`。

## 数据分级与边界

- `DEMO-` 记录是 synthetic early-validation 数据，不是 Lim Shrimp 的真实生产记录。
- 新加坡天气与产量记录标为 public，并保留来源 ID/URL；养殖指导单独保存在 `lso_public_aquaculture_guidance.csv`，不冒充农场测量值、许可证或实验结果。
- 健康事件的 `labResult=not_tested`，收获计划的 `approvalStatus=not_submitted`，订单为 `demo_uncommitted`；没有真实写回、审批创建或外部系统提交。
- `/api/health` 当前 `realWritesEnabled=false`。`/api/ask` 实测返回 `mode=read_only`、`llmUsed=false`，并以 `LLM execution is not configured for the source-neutral platform runtime.` fail-closed；因此不能把当前系统描述成已经具备生产级 AI 决策能力。

## 公开来源

- [Singapore Food Agency — Responsibilities of licensed farms](https://www.sfa.gov.sg/farming/responsibilities-of-farms/responsibilities-of-licensed-farms)
- [Singapore Food Agency — Aquaculture technologies](https://www.sfa.gov.sg/food-science-and-technology/technology/aquaculture-technologies)
- [Singapore Food Agency — Aquaculture biosecurity guidelines](https://www.sfa.gov.sg/docs/default-source/food-farming/aquaculture-biosecurity-guidelines_nov21.pdf)
- [WOAH — White spot disease](https://www.woah.org/en/disease/white-spot-disease/)

## Ontology health finding (not closed)

The live ontology health endpoint is not green: 30 observations, all 30 open, including 20 blocking errors and 10 warnings. The ten new operational object types each currently have two visible semantic definitions with the same ID/API name: one project-level blueprint definition and one `data-pipeline`-scoped Pipeline Builder definition. The catalog can select a canonical card for reads, which is why the UI and Object API return the expected demo counts, but the health layer correctly reports `duplicate_semantic_id` and `duplicate_api_name` rather than hiding the collision.

I ran a governed, read-only deletion preflight before touching anything. A pipeline-scoped preflight reports zero object records but warns about 11 related link definitions; a project-scoped preflight reports all 40 demo records and would require archiving or transitioning them. Because the pipeline-scoped definitions carry the live pipeline dataset bindings, no delete or SQL cleanup was performed. The next remediation must choose and reconcile one canonical definition per object type, preserve the live dataset binding, then go through the normal draft/review/administrator-approval/publish flow and rebuild the Object Index.

## 下一步阻塞点

早期验证 Demo 的本体、数据管道、对象索引和只读关系读取已经打通。要继续到“真实场景 AI”还需要用户提供有授权的真实数据接入方式，以及为 source-neutral runtime 配置并绑定可审计的 LLM 能力；在此之前继续保持只读和合成/公开数据边界。

## Public guidance output deployment (live, 2026-08-01)

- The governed project upload resource now contains 15 files. The append transaction is `project-file-append-825944a6-883d-4c18-bff0-cf5456e2110d`; the new file is `lso_public_aquaculture_guidance.csv` (`file-lso-public-aquaculture-guidance-csv-e822c85`) with SHA-256 `0f4a369d8e0d6774d3fdcd5ca2386de40fdfeb65a9405212a63d06e39955d6a5`.
- The new `AquacultureGuidance` output was reviewed and published through the normal Foundry Config workflow. The single-output pipeline deployment succeeded with execution `f459fd1a-aa2e-47eb-be4a-8ae346a80fab`, dataset resource `pipeline-output-e82fbd100ea9d625baff5a93`, and 4 materialized rows.
- Read-only Object API verification returned 4 `AquacultureGuidance` records. The records retain source URLs and are explicitly labeled `public_guidance`; they are not farm measurements or licensing evidence.
- The explicit Object Index rebuild completed successfully: job `object-index:project:all:runtime:all:rebuild:2026-08-01T14:13:12.016Z:d6eb176c-d979-4e64-b2b0-e9a29a9a58fe`, snapshot `object-index:2026-08-01T14:14:29.966Z:1vcuy7g`, 34,925 objects and 133 links. The active-view schema includes `AquacultureGuidance:4`.

## Canonical ontology decision

For this early-validation demo, the `data-pipeline`-scoped Pipeline Builder definitions are the runtime canonical source because they carry the deployed dataset binding, output lineage, and deployment version. The project-level JSON blueprint remains a design contract only (`recordCount=0`, `prepared_not_deployed`). This decision preserves the existing 40 operational demo records and their 65 links.

The ontology health result is intentionally still open (30 observations, all 30 open, 20 blocking errors): the duplicate project-level blueprint definitions have not been destructively removed. Removing them requires a separately governed reconciliation that proves object/link continuity, followed by draft, review, administrator approval, publish, and another index rebuild. No SQL cleanup or direct deletion was used.

## Official licensed-farm statistics output (live, 2026-08-01)

- The project upload resource now contains 16 files. The append transaction is `project-file-append-df827361-c950-4821-a430-12e23983a264`; the new file is `lso_public_licensed_local_food_farms_annual.csv` (`file-lso-public-licensed-local-food-farms-ann-5255f952`) with SHA-256 `f6dd18859d2866a65d0d96bf1a4bbf64f9cedb4132fa29ec46c9da4aab7bd8c`.
- The source is the Singapore Department of Statistics / Singapore Food Agency dataset `d_ba0b5bd3c9de5570bcdc470a883a86c7`, “Licensed Local Food Farms, Annual”, covering 2019–2025. The demo normalizes the six published series into 42 rows while retaining the source dataset ID and URL.
- A live fetch of the source API (`https://data.gov.sg/api/action/datastore_search?resource_id=d_ba0b5bd3c9de5570bcdc470a883a86c7`) matched all 6 source series × 7 years against the normalized CSV with zero value mismatches.
- `LicensedLocalFoodFarmStatistic` passed the normal draft, review, administrator-approval, and publish workflow. Selected-output deployment succeeded with execution `632334d4-67ed-4f00-89ae-31bedf51c3be`, dataset resource `pipeline-output-d4086d7067b9d44c6ee5c321`, and 42 materialized rows.
- Read-only Object API verification returned all 42 records. The records are national public context only; they are not a Lim Shrimp farm count, licence fact, or farm-level measurement.
- The follow-up Object Index rebuild completed successfully: job `object-index:project:all:runtime:all:rebuild:2026-08-01T14:30:11.478Z:503a359a-afa6-4ac6-bf37-431a8a91a844`, snapshot `object-index:2026-08-01T14:30:34.257Z:hajb3l`, 34,967 objects and 133 links. The active-view schema includes `LicensedLocalFoodFarmStatistic:42` and still includes `AquacultureGuidance:4`.

## Official FAO Singapore PNV production context (live, 2026-08-01)

- The project upload resource now contains 17 files. The append transaction is `project-file-append-bfa25894-3e88-45e2-b511-ad0d5099e95d`; the new file is `lso_public_fao_singapore_pnv_aquaculture_quantity_1950_2024.csv` (`file-lso-public-fao-singapore-pnv-aquaculture-71a412b4`) with SHA-256 `48ea525991dae3a1fa39a6c1d616a6bd86cad978c6578068cb623c1482badc97`.
- The source is FAO FishStat Aquaculture release `Aquaculture_2026.1.0` (Singapore UN code `702`, species `PNV`, area `71`, environments `BW` and `MA`, measure `Q_tlw`). The normalized public file contains 147 rows for 1950-2024, keeps the source status and release, and explicitly states that it is national context rather than Lim Shrimp production or a farm-level measurement.
- The official source package is [FAO Aquaculture_2026.1.0](https://www.fao.org/fishery/static/Data/Aquaculture_2026.1.0.zip); the release is documented in [FAO's March 2026 global production update](https://www.fao.org/statistics/events/events-detail/global-production.-march-2026-update/en).
- `FaoSingaporePnvAquacultureQuantity` passed the normal draft, review, administrator-approval, and publish workflow. Selected-output deployment succeeded with execution `d24a0817-9da8-4fe9-9228-c19edec1bfd`, dataset resource `pipeline-output-4a2dff061c40172cc85281c4`, and 147 materialized rows.
- Read-only Object API pagination returned 147 records with 147 unique IDs across two pages. Every record points to the deployed FAO dataset source instance and retains `dataClass=public`.
- The follow-up Object Index rebuild completed successfully: job `object-index:project:all:runtime:all:rebuild:2026-08-01T14:58:45.699Z:4695eca3-272e-48ff-950e-e16e6bb6f7a5`, snapshot `object-index:2026-08-01T14:59:42.483Z:74tol4`, 35,114 objects and 133 links. The active-view schema includes `FaoSingaporePnvAquacultureQuantity:147`, `LicensedLocalFoodFarmStatistic:42`, and `AquacultureGuidance:4`.

## Official NEA rainfall context output (live, 2026-08-01)

- The project upload resource now contains 18 files. The append transaction is `project-file-append-4370ce00-ae47-4f0f-ae48-12139c1b48c2`; the new file is `lso_public_nea_singapore_rainfall_daily_20260720.csv` (`file-lso-public-nea-singapore-rainfall-daily--47ebba1b`) with SHA-256 `f9471832da5fb92384431d24a87dbb468a171b9d1ad4e1f615506fe0e487edd2`.
- The official NEA/data.gov.sg API returned 12 pages for `date=2026-07-20`: 288 five-minute timestamps, 77 stations, and 22,166 station readings. Seventy-four station-days were complete; three stations had four missing timestamps. The normalized row keeps this coverage evidence and explicitly disclaims farm-level measurement or weather causality. Source: [Rainfall across Singapore](https://data.gov.sg/datasets/d_6580738cdd7db79374ed3152159fbd69/view).
- `NeaRainfallDailyContext` passed the normal draft, review, explicit administrator approval, and publish workflow. The published draft is `pipeline-object-543bff97f4c253cc0d4de31b60a6e182`, version `foundry-config-2026-08-01T15-37-43-976Z`; selected-output deployment succeeded with execution `525ab0a0-d6fc-4b73-b60f-f9a05f1ba192`, dataset resource `pipeline-output-489098669fbc369910f10238`, and 1 materialized row.
- Read-only Object API verification returned 1 `NeaRainfallDailyContext` record with `dataClass=public_observation`, source instance `pipeline-output-489098669fbc369910f10238`, and primary key `SG-NEA-RAINFALL-20260720`.
- The follow-up Object Index rebuild completed: job `object-index:project:all:runtime:all:rebuild:2026-08-01T15:38:28.255Z:d9c7a8a7-ef4d-4a9f-8125-ca4eead47a5b`, snapshot `object-index:2026-08-01T15:38:49.043Z:8kvb4x`, 35,115 objects and 133 links; diagnostics report `providers=144` and `objectTypes=43`.

## Official NEA air-temperature context output (live, 2026-08-01)

- The governed project upload resource now contains 19 files. The append transaction is `project-file-append-efb3ae3c-fe3e-4f12-9eb3-a53a23b022a3`; the new file is `lso_public_nea_singapore_air_temperature_window_20260720.csv` (`file-lso-public-nea-singapore-air-temperature-92df8370`) with SHA-256 `8581eb6dc420ae84d0b266aa8965d48ca3a3526f15b5239bbc7d77c801b949c0`.
- The official NEA/data.gov.sg API returned a first page covering 25 one-minute timestamps across 15 stations and 375 station readings for `date=2026-07-20`. The normalized row preserves the 25-minute window, mean `27.702 deg C`, minimum `25.7 deg C`, maximum `29.4 deg C`, source dataset ID, API URL, and the explicit non-farm/non-causal boundary. Source: [Air Temperature across Singapore](https://data.gov.sg/datasets/d_66b77726bbae1b33f218db60ff5861f0/view).
- `NeaAirTemperatureWindowContext` passed the normal draft, review, explicit administrator approval, and publish workflow. The published draft is `pipeline-object-5fb89851b715104ed64e351df6371917`, version `foundry-config-2026-08-01T15-59-26-879Z`; selected-output deployment succeeded with execution `e36298ba-b42d-4637-a7fb-d497e18e9b99`, dataset resource `pipeline-output-72528904b4c1e0a7513c794b`, and 1 materialized row.
- Read-only Object API verification returned 1 `NeaAirTemperatureWindowContext` record with `dataClass=public_observation`, source instance `pipeline-output-72528904b4c1e0a7513c794b`, and primary key `SG-NEA-AIRTEMP-20260720-2359`.
- After refreshing the signed-in Singapore养虾 project in Ontology Manager, the UI showed 34 object types. Searching `NeaAirTemperatureWindowContext` showed the published type as ready with 26 properties, `statisticId` as the primary key, and 1 object; the expanded preview row matched the 15-station/25-timestamp/375-reading summary and the `public_observation` boundary.
- The rebuild worker wrote active Object Index snapshot `object-index:2026-08-01T16:06:03.638Z:abzchr`; the active view reports 34,972 objects and 133 links and includes `NeaAirTemperatureWindowContext:1` and `NeaRainfallDailyContext:1`. The corresponding materialization job `object-index:project:all:runtime:all:rebuild:2026-08-01T16:04:33.280Z:ea12c370-ed82-470c-ac1a-5fa34ecadfb8` is still recorded as `running` with an expired lease because its terminal update was lost after the snapshot commit; the live Object API and active-view proof are authoritative, and no direct SQL or destructive recovery was used.

## Duplicate ontology reconciliation audit (live, 2026-08-01)

- The live ontology health endpoint currently reports 30 open observations: 20 blocking errors and 10 warnings. The blocking errors are duplicate semantic/API definitions for the ten operational Lim Shrimp object types.
- Object provenance is pipeline-canonical: the 40 operational records returned by the Object API point to the ten `pipeline-output-*` dataset instances, not the project-level blueprint sources. The 65 existing links are still present in the active Object Index.
- Governed deletion preflight is scope-sensitive for records but not for related links: project scope reports 40 object records and 11 related links; pipeline scope reports 0 object records and the same 11 related links. The project-scope preflight also produces ten breaking changes requiring the explicit `drop_all_edits` migration strategy.
- A non-published reconciliation draft `5287b42e-f2bd-4380-abeb-493e57d04a27` was created for only the ten project-level definitions. Validation is intentionally blocked until a schema-migration plan and link-preserving proof are supplied. No object records, links, datasets, SQL rows, or live ontology definitions were deleted.
- The detailed plan is [LIM_SHRIMP_ONTOLOGY_DUPLICATE_RECONCILIATION_PLAN_2026-08-01.md](./LIM_SHRIMP_ONTOLOGY_DUPLICATE_RECONCILIATION_PLAN_2026-08-01.md).
- The current 11-link operational snapshot is preserved in [lim-shrimp-operational-link-catalog-2026-08-01.json](./lim-shrimp-operational-link-catalog-2026-08-01.json) for field-level candidate comparison.
- The first pipeline-scoped single-link pilot for `culture-unit-farm` was accepted and validated as draft `96b058d1-0348-4164-8d23-1207d92ddeef`, then explicitly rejected after inspection because route acceptance alone did not prove a unified `payload.links[]` ontology projection. The rejection is recorded on the draft; no live definition changed.
- The corrected all-links continuity candidate is non-published draft `c8690201-edb5-4af6-9741-9c667e7f8c8f`. It contains all 11 operational links plus 11 server-authoritative change-impact snapshots under one `kind: ontology` payload scoped to the pipeline resource. Validation returned `ok=true`, zero errors, zero breaking changes, and 49 warnings. It remains `validated` and unpublished; a future publish still requires review, distinct administrator approval, Object Index rebuild, and post-publish verification of all 40 records and 65 links.

Follow-up live verification after the candidate was validated: the draft is still `validated` at revision 2; the live ontology health remains 30 open observations (20 blocking); the live link registry still contains 11 operational links; and the Object Index active view still reports 35,114 rows. These unchanged live counts are evidence that the candidate has not been published.

## Read-only AI contract extension (live, 2026-08-01)

- `lim-shrimp-ai-readonly-demo-contract.json` is now version `1.4.0` and explicitly admits `FaoSingaporePnvAquacultureQuantity` (147 public records), `LicensedLocalFoodFarmStatistic` (42 public records), `NeaRainfallDailyContext` (1 public-observation record), and `NeaAirTemperatureWindowContext` (1 public-observation record) as context-only object types.
- The contract requires source/class labels and forbids inferred joins from either national context dataset to the synthetic farm, batch, or decision case. The runtime remains `read_only`, with write-back and approval creation disabled.

## Chosen AI scenario: water-quality early-warning triage (validated candidate, not published)

- The first scenario is intentionally narrow and evidence-led: start from `WaterQualityReading`, traverse `water-reading-culture-unit` to `CultureUnit`, then `shrimp-batch-culture-unit` to `ShrimpBatch`, and finally read `HealthEvent` and `FeedingEvent` through their existing links.
- A governed `kind: ontology` draft `14b6794f-bba2-4198-a122-b429ff6725d2` added query pattern `lso-water-quality-early-warning-triage` in the pipeline scope. Validation returned `ok=true`, zero errors, zero breaking changes, and one affected query-pattern resource; the draft remains `validated` and unpublished.
- The scenario only returns source rows, timestamps, lineage, and data-class labels. It must not infer disease, real production performance, approval state, or an operational write-back. The public FAO, licensed-farm, NEA rainfall, and NEA air-temperature datasets remain context-only and are not joined into this path.
- Live Object API evidence for `DEMO-RAS-GROW-01` returned 24 water readings, 1 batch, 4 feeding events, and 1 health event; the water ranges, feed totals, health evidence flags, and pipeline-output source instances are recorded in [LIM_SHRIMP_WATER_QUALITY_EARLY_WARNING_LIVE_EVIDENCE_2026-08-01.md](./LIM_SHRIMP_WATER_QUALITY_EARLY_WARNING_LIVE_EVIDENCE_2026-08-01.md).
- Live `/api/ask` probes remained fail-closed: `useLlm=false` used the source-neutral `platform.echo` capability with no ontology evidence, and `useLlm=true` returned `llmUsed=false` with `LLM execution is not configured for the source-neutral platform runtime.` Therefore no LLM answer is claimed until an auditable runtime model/provider is configured.

## Platform Assistant live check (read-only, 2026-08-01)

- From the signed-in Ontology Manager object-types view, the Platform Assistant opened successfully after the frontend asset refresh. It reported `ontology` region status `ready`, 44 visible objects, 5 actions, and 34 tools.
- A read-only question asking why water-quality early-warning triage was selected returned a low-confidence `platform.echo` capability response and the explicit fallback `LLM execution is not configured for the source-neutral platform runtime.` The assistant did not synthesize a Lim Shrimp operational answer, which is the intended fail-closed behavior until a governed model/provider is configured.

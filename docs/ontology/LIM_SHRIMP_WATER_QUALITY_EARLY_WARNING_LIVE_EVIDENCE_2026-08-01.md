# Lim Shrimp water-quality early-warning scenario: live read-only evidence

This is a live Object API read, not an AI diagnosis. All records below are `synthetic_demo` and remain read-only.

## Traversal

`WaterQualityReading` → `water-reading-culture-unit` → `CultureUnit` → `shrimp-batch-culture-unit` → `ShrimpBatch` → `HealthEvent` / `FeedingEvent`

Root unit: `DEMO-RAS-GROW-01` (`Grow-out RAS 01`, `demo_active`)

## Evidence returned

| Evidence | Live count | Observed values |
| --- | ---: | --- |
| Water quality | 24 | 6 temperature, 6 salinity, 6 pH, 6 dissolved-oxygen readings |
| Shrimp batch | 1 | `DEMO-BATCH-20260701-01`, `demo_grow_out`, *Litopenaeus vannamei*, estimated biomass `612` kg, survival-rate field `94.4`, FCR field `1.18` |
| Feeding | 4 | planned `50` kg, actual `44` kg; latest appetite score `4` at `2026-07-20T20:00:00+08:00` |
| Health | 1 | low-severity `demo_monitoring` event at `2026-07-20T16:10:00+08:00`; `labResult=not_tested`; `evidenceStatus=synthetic_demo_only` |

Water-reading ranges in the live response were temperature `28.3–29.5 degC`, salinity `17.4–18.4 ppt`, pH `7.6–7.9`, and dissolved oxygen `4.6–6.2 mg/L`. Every reading carried `qualityFlag=synthetic_demo` and `thresholdStatus=demo_normal`.

## Interpretation boundary

The health record explicitly says “no disease assertion”. The ranges and feed totals are evidence for a demo graph traversal only; they are not Lim Shrimp measurements, scientific thresholds, production claims, or a recommended intervention. The public FAO, licensed-farm, NEA rainfall, and NEA air-temperature datasets are not joined into this scenario.

## Lineage spot-check

The returned source instances were pipeline outputs, including `pipeline-output-f47293130dd90eedcf5c1913` for water readings, `pipeline-output-d7372f01803d1a17df7cca74` for the batch, `pipeline-output-c9836c6dc7c35708cc3b4001` for health, and `pipeline-output-743dfc668e70875fec1057c8` for feeding. No write-back or approval action was attempted.

## Derived evidence-window output (live pipeline attempt)

**2026-08-02 update:** The earlier key-binding step has since been completed in the pipeline UI: `evidenceWindowId` is checked under the write-mode `主键列` for `Snapshot replace`. The output is isolated on governed branch `feature/lim-shrimp-evidence-window`, with an open proposal `Lim Shrimp 水质证据窗口早期验证` targeting `main`. The following earlier error text documents the pre-fix attempt; it is no longer the current blocker.

The local file `docs/ontology/demo_data/lso_synthetic_water_quality_evidence_window_20260720.csv` was uploaded through the pipeline UI as a new structured source. The graph then created a materialized object output whose configured API ID is `WaterQualityEvidenceWindow`, display name is `水质证据窗口`, object-type primary key is `evidenceWindowId`, write mode is `Snapshot replace`, and event-replay allowed purpose is analytics-only.

The save/deploy action was intentionally left fail-closed. The runtime returned:

`pipeline output local-output:local-upload:project-singapore-e57a8d12-upload-files-61278566:19 write mode snapshotReplace requires primary key columns`

This means the output is configured in the pipeline draft but is **not** evidence of a published `WaterQualityEvidenceWindow` object or a live row. The remaining UI action is to open `配置写入模式`, tick `evidenceWindowId` under `主键列`, rebuild, and deploy only this output. Until that succeeds, the row count remains unverified and no downstream AI answer may treat the derived object as live.

## Governed review update (2026-08-02)

The output's pipeline key validation is complete, and the object draft has been rebased, revalidated, and moved to `in_review`. The ontology review card now shows the protected resource at `approved 0/1`; I have not used the platform-administrator break-glass self-approval. The open pipeline proposal still requires its independent approval. The stale duplicate-ontology cleanup draft that proposed deleting 10 operational object types was removed without changing published resources. Publication and live-row counting remain intentionally unverified until those independent approvals are recorded.

## Public rainfall context (separate, non-joined evidence)

`NeaRainfallDailyContext` contributes one public-observation row for 2026-07-20: 77 stations, 288 five-minute timestamps, 22,166 readings, 74 complete station-days, mean station-day total `1.148 mm`, and maximum station-day total `24.6 mm` at `S129` (Bedok Stadium). This row is deliberately not joined to `DEMO-RAS-GROW-01`; it is contextual weather evidence only and does not establish causality.

## Public air-temperature context (separate, non-joined evidence)

`NeaAirTemperatureWindowContext` contributes one public-observation row for 2026-07-20 23:35–23:59+08:00: 15 stations, 25 one-minute timestamps, and 375 station readings. The window mean is `27.702 deg C`; the minimum is `25.7 deg C` at `S23`, and the maximum is `29.4 deg C` at `S43` (Kim Chuan Road). This is national context only, not a farm measurement or causal weather claim, and it is deliberately not joined to `DEMO-RAS-GROW-01`.

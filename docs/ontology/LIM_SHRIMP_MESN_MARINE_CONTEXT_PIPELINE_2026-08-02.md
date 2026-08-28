# Lim Shrimp MESN marine context pipeline validation — 2026-08-02

## Scope

This is a read-only early-validation context layer for the Lim Shrimp demo. It supplements the synthetic operational graph with public monthly marine and atmospheric context; it does not claim a farm measurement, a causal relationship, a disease finding, or a production conclusion.

## Source and normalization

- Official source: NUS Marine Environmental Sensing Network (MESN), data.gov.sg dataset `d_db2cd76f4349bfe4b40db22d8b295e54`.
- Retrieval date: `2026-08-02`.
- Preserved source workbook: `lso_public_mesn_marine_environment_202606.xlsx`.
- Workbook SHA-256: `5A4387787E61011FE663A862C1E205BC5FC8205A1DFECB80CF3C46B8B66E75FF`.
- Normalized UTF-8 CSV: `lso_public_mesn_marine_environment_context_202606.csv`.
- CSV SHA-256: `88BCE95BE66A2F51D51B0D18F7FB39E1048289FD9F0DDCF70A9B3C078D80A514`.
- Result: 67 valid monthly rows across the SJI, RLH, and UBN sheets; four source `No data` air-pressure values remain null rather than being imputed.
- Normalized columns include the stable `contextId`, buoy/location/month, water and atmospheric measures, source sheet/row, source dataset, data class, evidence status, and interpretation boundary.

## System pipeline configuration

- Project: `project-singapore-e57a8d12`.
- Pipeline: `project-singapore-e57a8d12-data-pipeline-20c6eb7e` (`LSO 早期验证 Demo 数据管道`).
- Branch: `feature/lim-shrimp-mesn-context`.
- Input: the normalized CSV uploaded through the pipeline builder as an independent structured dataset.
- Object output: `MarineEnvironmentContext` / `海洋环境上下文`.
- Object primary property: `contextId`.
- Dataset write-mode primary-key column: `contextId`.
- Write mode: `Snapshot replace`; format: UTF-8 CSV.
- Allowed use: analytics-only (`仅分析`); event replay remains unregistered.
- Build scope: single output only (`lso_public_mesn_marine_environment_context_202606`).
- Validation result: build/deploy job succeeded with error count 0; the branch is not merged to `main`.

## Governance boundary

The branch proposal `Lim Shrimp MESN 海洋环境上下文只读早期验证` is open for independent review. Do not self-merge or use break-glass approval. Do not join a buoy record to a farm, culture unit, shrimp batch, sensor, or water-quality reading without an explicitly supplied spatial/temporal design. Do not infer causality, diagnosis, production impact, regulatory status, or an operational write-back from this context alone.


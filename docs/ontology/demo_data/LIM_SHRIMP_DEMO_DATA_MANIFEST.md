# Lim Shrimp early-validation demo data manifest

This folder deliberately separates public observations or guidance from synthetic operational records.

## Data classes

- `public_observation`: a source-derived record, retaining its source and time scope. It is not a Lim Shrimp farm measurement.
- `public_guidance`: a concise index of an authoritative public source. It is not a licence, certification, diagnosis, or farm fact.
- `synthetic_demo`: an invented early-validation record whose identifier begins with `DEMO-`. It must never be represented as measured production data.

## Operational scenario

The synthetic scenario connects one Singapore RAS demo farm to two culture units, one whiteleg-shrimp batch, four sensors, 24 water-quality readings, four feeding events, one precautionary health observation, one equipment inspection, one uncommitted customer order, and one unsubmitted harvest plan.

The scenario is designed to exercise graph traversal and read-only decision support around a rain-linked water-quality change. It does not assert that weather caused any biological outcome. `demo_watch` and `demo_alert` are scenario labels, not regulatory or scientific thresholds. The health event is explicitly `not_tested`; the harvest plan is explicitly `not_submitted`; the order is explicitly `demo_uncommitted`.

## Chosen AI scenario

The first AI surface is `lim-shrimp-water-quality-early-warning`: start with a water-quality reading, traverse to the culture unit and shrimp batch, then collect related health and feeding evidence. The corresponding query pattern candidate is `lso-water-quality-early-warning-triage` (validated but not published). It is evidence-only and read-only; it must label every record `synthetic_demo` and must not infer disease, real production performance, regulatory status, or an approval action.

The next derived object is `WaterQualityEvidenceWindow`, sourced from `lso_synthetic_water_quality_evidence_window_20260720.csv`. It is one deterministic synthetic summary row keyed by `evidenceWindowId`, carrying the 24-reading window, metric-level min/mean/max values, demo alert/watch/normal counts, source reading bounds, and an explicit interpretation boundary. The file was uploaded to the live pipeline and its object output was configured for the runtime ontology with `evidenceWindowId` selected both as the object-type primary key and as the write-mode primary-key column, `Snapshot replace` selected as the write mode, and analytics-only use. The object draft is now `in_review`; publication remains pending on an independent resource approval and the open pipeline proposal, and no key validation was bypassed.

Local file SHA-256: `C89E550336FB2F6E95962145DBC9F252C1E26309F03C04869C9D07DFA97EE3DB`.

## Public-source basis

- Singapore Food Agency, *Aquaculture Biosecurity Guidelines*: record-keeping basis for stock, water quality, feeding, growth, mortality, and laboratory evidence.
- Singapore Food Agency, *Responsibilities of licensed farms*: food-safety and biosecurity governance basis.
- Singapore Food Agency, *Aquaculture technologies*: architecture basis for RAS, monitoring, and feeding automation.
- World Organisation for Animal Health, *White spot disease*: fail-closed basis for not turning an observation into a disease diagnosis.
- Food and Agriculture Organization, *FishStat Aquaculture Quantity* (`Aquaculture_2026.1.0`): public Singapore context for reported Penaeus vannamei production by brackishwater and marine environment, 1950-2024. The normalized demo file preserves the FAO status and source release; it is not Lim Shrimp production or a farm-level measurement.
- Singapore National Environment Agency, *Rainfall across Singapore*: official station-level five-minute rainfall readings for 2026-07-20. The demo adds one derived daily context row (`NeaRainfallDailyContext`) with coverage and missing-reading counts; it is not a farm measurement and must not be used to infer weather causality.
- Singapore National Environment Agency, *Air Temperature across Singapore*: official station-level one-minute air-temperature readings. The demo adds one 25-minute context window row (`NeaAirTemperatureWindowContext`) from the first API page for 2026-07-20; it is not a farm measurement and must not be used to infer weather causality.
- National University of Singapore, *Marine Environmental Sensing Network (MESN)* (`d_db2cd76f4349bfe4b40db22d8b295e54`): official monthly buoy context for St. John's Island, Raffles Lighthouse, and Pulau Ubin. The demo normalizes the public workbook into `MarineEnvironmentContext`; it is external context only and is not a farm-level observation.
- Singapore National Environment Agency, *2-hour Weather Forecast* (`d_3f9e064e25005b0e42969944ccaf2e7a`): official area-level forecast context updated every 30 minutes. The demo captures one 2-hour snapshot as `NeaTwoHourWeatherForecastContext`; it is a forecast signal only, not a farm observation or operational action.
- Singapore Department of Statistics / Singapore Food Agency, *Licensed Local Food Farms, Annual*: public national context for licensed sea-based and land-based farm counts from 2019–2025. The normalized demo file keeps the source dataset ID and URL; it is not a Lim Shrimp farm count or licence fact.
- Singapore Food Agency, *Licensed Land Based Farms* (last updated 27 July 2026) and *Licensed Sea Based Farms* (last updated 3 July 2026): official licensed-farm identity evidence. The normalized `lso_public_sfa_licensed_farm_registry_20260802.csv` contains 197 registry entries (129 land-based and 68 sea-based) with the printed licence identity, source page, source URL, source date, retrieval date, and an explicit no-coordinate boundary. These registry PDFs do not publish an address or coordinate.
- Singapore Food Agency, *Local Farm Activities* (information accurate 19 February 2026): non-exhaustive public-activity evidence for farm addresses and one published GPS coordinate. The normalized `lso_public_sfa_farm_location_evidence_20260219.csv` keeps the source URL, retrieval date, coordinate precision, and identity-match status. It is not a replacement for the complete licensed-farm register and does not assert that an address is the exact sea-plot centroid.

The exact URLs and retrieval timestamps are recorded in `lso_public_aquaculture_guidance.csv`, `lso_public_licensed_local_food_farms_annual.csv`, `lso_public_fao_singapore_pnv_aquaculture_quantity_1950_2024.csv`, `lso_public_nea_singapore_rainfall_daily_20260720.csv`, `lso_public_nea_singapore_air_temperature_window_20260720.csv`, the MESN source/normalized pair `lso_public_mesn_marine_environment_202606.xlsx` / `lso_public_mesn_marine_environment_context_202606.csv`, and `lso_public_nea_two_hour_weather_forecast_context_20260802.csv`.

The SFA location-evidence snapshot is recorded in `lso_public_sfa_farm_location_evidence_20260219.csv`. It deliberately separates a published GPS point (`published_gps`) from address-only candidates (`address_only`). Only an independently verified identity match with an acceptable coordinate precision may be promoted to a canonical `AquacultureFarm` spatial property or a Map layer. The synthetic `DEMO-FARM-SG-001` remains separate and must not inherit any SFA location evidence.

## SFA licensed-farm registry evidence

The official source PDFs are preserved under `sfa_official/`:

- `sfa_licensed_land_based_farms_20260727.pdf`, SHA-256 `16623332B2C8F096AC1B4267355C5A57B320F7C41B1DE4AB101CE51820034731`;
- `sfa_licensed_sea_based_farms_20260703.pdf`, SHA-256 `9562EF56026282C1FB15302895425B98277AB7197071076874E2DFB441C38502`;
- `sfa_local_farm_activities_20260219.pdf`, SHA-256 `D06FF43283D096F45D6A82F2B0E1D8B694795CBCE4A88EA8711CF2D0766ED18B`.

`scripts/build_sfa_farm_registry.py` deterministically extracts the two licensed-farm registers and fails closed unless it finds the complete current serial ranges, 129 land-based rows and 68 sea-based rows, with unique `registryEntryId` values. The normalized registry is identity evidence only. It must be published as a separate read-only object such as `SfaLicensedFarmRegistryEntry`; it must not overwrite `AquacultureFarm`, and it must not be rendered as a Map point until a separately governed spatial-evidence record establishes the coordinate and match precision.

## Join spine

`DEMO-FARM-SG-001` -> `DEMO-RAS-GROW-01` -> `DEMO-BATCH-20260701-01`

The unit ID joins sensors, water readings, feeding, health, and work-order records. The batch ID joins feeding, health, and harvest records. The order ID joins the harvest plan to its synthetic demand context.

## External marine-environment context (pipeline-only)

The normalized file `lso_public_mesn_marine_environment_context_202606.csv` is a 67-row snapshot from the official NUS Marine Environmental Sensing Network (MESN) dataset. It contains monthly buoy context for St. John's Island, Raffles Lighthouse, and Pulau Ubin, with `contextId` as the stable key. The source workbook is preserved as `lso_public_mesn_marine_environment_202606.xlsx`; the normalized CSV is UTF-8 with 17 columns and SHA-256 `88BCE95BE66A2F51D51B0D18F7FB39E1048289FD9F0DDCF70A9B3C078D80A514`.

The file was uploaded through the LSO early-validation data pipeline and built as the read-only `MarineEnvironmentContext` object output on branch `feature/lim-shrimp-mesn-context`. The output uses `Snapshot replace`, `contextId` as both the object-type primary property and write-mode primary-key column, and `仅分析`/analytics-only usage. The single-output build completed successfully and a proposal to merge the branch into `main` is open for independent review. The preserved source workbook SHA-256 is `5A4387787E61011FE663A862C1E205BC5FC8205A1DFECB80CF3C46B8B66E75FF`.

This is public external context, not a live connector and not a farm measurement. Do not join a buoy to a farm, culture unit, shrimp batch, sensor, or water-quality reading without an explicitly supplied spatial/temporal design. Never infer causality, disease, production impact, regulatory status, or an operational write-back from these rows.

## NEA two-hour forecast context (pipeline-only)

The normalized file `lso_public_nea_two_hour_weather_forecast_context_20260802.csv` contains 47 area rows from the official NEA two-hour forecast API. The snapshot was issued at `2026-08-02T03:00:00+08:00` for the `03:00–05:00` validity window and includes the official area coordinates, forecast text, source dataset/API identifiers, retrieval timestamp, evidence status, and interpretation boundary. CSV SHA-256: `E45EE1D92D46E4F621BC0D19119EA4494F4CD4A210C107E58FD929B176E408D9`.

This is a forecast snapshot, not a live connection and not a farm or unit observation. It can support a read-only early-warning context view, but it must not be mapped to a farm, batch, sensor, or water-quality record without an explicitly supplied spatial/temporal design. It must not be used by itself to infer weather causality, disease, production impact, or an operational write-back.

The first governed Map candidate is this NEA forecast-area object because every source row carries official area latitude and longitude. A dedicated system-pipeline transform now constructs the Ontology `geopoint` property `areaGeoPoint` in WGS84 `latitude,longitude` order while preserving the numeric provenance columns. The separate `NeaTwoHourWeatherForecastArea` object output uses `forecastId` as both Dataset and object primary key, `Snapshot replace`, UTF-8 CSV, and analytics-only use.

The spatial output single-build completed successfully at `2026-08-02 13:45` with execution ID `b86194ce-3064-423a-8cc2-70967b7c6062`: 47 rows written, 47 active rows, `SNAPSHOT`, and zero errors. The published `NeaTwoHourWeatherForecastArea` object is now bound to the saved Map through `ontology-geopoint:areaGeoPoint`, and the governed object API returns all 47 project-scoped records.

## SFA farm-location evidence object and Map layer

`lso_public_sfa_farm_location_evidence_20260219.csv` is deployed through Pipeline `project-singapore-e57a8d12-data-pipeline-6466dabc` as the read-only `SfaFarmLocationEvidence` object type. The output uses `evidenceId` as its stable primary key, `Snapshot replace`, and analytics-only use. The successful build wrote seven active records, and the active Object Index snapshot contains all seven.

Only `SFA-ACTIVITY-SMITH-MARINE-20260219` has an official published coordinate (`1.397777778,103.961666667`). The other six records retain blank latitude, longitude, and GeoPoint values. Blank optional GeoPoints are accepted as missing evidence and are never coerced to `0,0`; nonblank invalid GeoPoints remain a deployment error.

The saved Map resource `project-singapore-e57a8d12-runtime-map-93f4d201` contains a `SfaFarmLocationEvidence` layer bound to `ontology-geopoint:locationGeoPoint`. It reads all seven governed evidence objects but renders only the single record with a valid official GeoPoint. Farm names, licence candidates, coordinates, and source metadata remain object properties and are not duplicated into frontend constants or Map configuration.

The published Singapore aquaculture awareness Agent now declares `SfaFarmLocationEvidence` through governed saved ObjectSet `saved-object-set:iygw3e`, whose seven members resolve from Dataset output `pipeline-output-d4e0630881b14255a56449fc`. Agent version 48 remains read-only: `agent.search_platform_context` is its only tool and it declares no Action types. Focused situation loading for `SFA-ACTIVITY-SMITH-MARINE-20260219` returned `ready` with all eight declared sources available. Awareness run `139a1514-5248-46f3-8028-6a7e89089259` completed with zero applicable actions and explicitly rejected disease, production, approval, or execution conclusions because Smith Marine has no governed relationship to the synthetic farm, batch, culture-unit, or water-quality objects.

## Governed manual farm-location candidates

`lso_governed_aquaculture_farm_location_candidates_20260803.csv` contains two explicitly non-canonical location candidates derived from the SFA Local Farm Activities address evidence and the governed local `nominatim-v1` geocoding route. Its SHA-256 is `FEA32E67EF89F2D4786F7797788FEE8E229C262B2E6EEFE60EBADD9ED37880B3`.

The file is deployed as the separate read-only `AquacultureFarmLocationCandidate` object type through Pipeline `project-singapore-e57a8d12-data-pipeline-6466dabc`, Dataset output `pipeline-output-4179cac0112bc5cdef6e588c`, using `candidateId` and `Snapshot replace`. The two records are:

- Blue Aqua International: a `street_segment_candidate` returned for Neo Tiew Lane 1, with an explicit requested/returned postal-code mismatch;
- Blue Ocean Aquaculture Technology: a `named_building_centroid_candidate` for The Westcom, with explicit street-number and postal-code mismatches.

Both records carry `candidateStatus = manual_web_geocode_candidate`, `reviewDecision = retain_as_candidate_only`, the official SFA evidence URL, geocoder query/result identity, returned address, coordinate, retrieval time, and interpretation boundary. Neither record is an exact pond, tank, entrance, licensed-premises boundary, or sea-plot coordinate, and neither may overwrite `AquacultureFarm` or `SfaFarmLocationEvidence`.

The saved Map renders these two objects in a separate orange layer named `养殖场人工定位候选（非精确）`, alongside the green one-point official SFA layer and the preserved NEA weather layer. The browser-verified Map counts are 1 official SFA point, 2 manual candidates, and 47 NEA forecast-area objects.

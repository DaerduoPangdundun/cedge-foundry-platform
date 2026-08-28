# Lim Shrimp governed Map GeoPoint build record — 2026-08-02

## Decision

The first Map construction candidate is `NeaTwoHourWeatherForecastContext`, using the 47 official NEA forecast-area coordinates already preserved in the normalized pipeline input. This remains public forecast context only. It is not a Lim Shrimp farm observation and is not joined automatically to a farm, culture unit, shrimp batch, sensor, or water-quality record.

The static-point contract follows the official Foundry pattern:

1. Construct `areaGeoPoint` in the governed data pipeline.
2. Publish it as an Ontology property of type `geopoint` using WGS84 and `latitude,longitude` value order.
3. Complete independent pipeline and ontology review.
4. Add the canonical object type to Map and visibly verify the loaded records.

The existing `areaLatitude` and `areaLongitude` numeric fields remain source/provenance columns. They are not represented as a completed published spatial object binding.

## Completed in this increment

- Added a dedicated Pipeline Builder transform, `constructOntologyGeoPoint`, that accepts separate latitude and longitude columns. It is intentionally distinct from the existing GeoJSON `GeoPoint` type and from generic casts, parameters, and reusable scalar functions.
- Added fail-closed WGS84 validation: latitude must be within `[-90, 90]`, longitude within `[-180, 180]`, and the canonical output is `latitude,longitude`.
- On `feature/lim-shrimp-nea-forecast-context`, constructed `areaGeoPoint` from `areaLatitude` and `areaLongitude`. The persisted transform preview contains 47 rows and 17 columns, and preserves both numeric source columns.
- Created the independent object output `lso_public_nea_two_hour_weather_forecast_area_map` for `NeaTwoHourWeatherForecastArea`, keyed by `forecastId`, with Dataset and object primary-key bindings, `Snapshot replace`, UTF-8 CSV, and analytics-only use.
- Built only that output successfully at `2026-08-02 13:45`; execution ID `b86194ce-3064-423a-8cc2-70967b7c6062`, 47 rows written, 47 active rows, `SNAPSHOT`, error count 0.
- Kept the existing NEA branch proposal open for independent review. No self-merge or emergency approval was used.
- Added Map record loading for canonical Ontology `geopoint` properties.
- Added default circle, icon, and heatmap geometry selection for those properties.
- Preserved the existing explicit point-binding, track, and geoshape paths.
- Added validation for WGS84 ranges and the official `latitude,longitude` string order.
- Passed 39 focused Map tests and `tsc --noEmit`.

## Current live evidence and governance gate

Browser verification after the successful 13:45 branch build shows that Map is healthy but has no layer. The Add-to-Map dialog still reports `0` mappable object types and instructs the user to publish a spatial point binding first. This is the expected fail-closed state because the NEA proposal is not independently merged and `areaGeoPoint` is not yet a canonical published property.

Therefore this increment does **not** claim:

- a published NEA spatial object type;
- a live Map layer;
- 47 live Map object rows;
- server-side GeoPoint spatial-search indexing;
- any farm relationship, disease assessment, production conclusion, or write-back.

## Next governed action

An independent reviewer must approve and merge the existing NEA pipeline proposal, after which the pipeline-managed `NeaTwoHourWeatherForecastArea` resource must complete its normal Ontology publication gate. Only then add the canonical object type to Map and visibly verify 47 object rows and their coordinates.

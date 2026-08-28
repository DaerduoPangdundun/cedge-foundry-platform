# Use functions in the platform

Date: 2026-07-27  
Scope: Build reusable, governed Functions/Logic calculation capabilities before continuing Map feature work.

## Architecture decision

The calculation layer is system-owned:

- Runtime data comes from governed Ontology Objects and ObjectSets.
- Calculations are represented by versioned Function/Logic definitions.
- Map binds inputs, invokes Functions, and renders outputs; it does not own domain formulas.
- Tenant, project, resource, and actor scope is resolved from the authenticated runtime context and fails closed.
- Object type IDs, property IDs, project IDs, actors, and domain formulas are not guessed or embedded in generic production modules.

## General calculation capabilities implemented

1. Deterministic calculation model
   - Structured calculation AST parsing, validation, static analysis, and evaluation.
   - Explicit input references and output type compatibility checks.
   - Numeric, mathematical, string, temporal, geospatial, and unit operations.
2. Collection and structured-data operations
   - Lists, sets, maps, ranges, projections, and deterministic collection transforms.
   - ObjectSet algebra, joins, table projections, text projections, and statistical reducers.
3. Governed Ontology queries
   - Function blocks query current system Objects/ObjectSets instead of using embedded fixtures.
   - ObjectSet Search Around, ordering, bounded limits, structured filters, and spatial filters.
   - Project and tenant context propagates through the Function execution boundary.
4. Indexed ObjectSet aggregation
   - Scalar and grouped `count`, `sum`, `average`, `min`, `max`, and `cardinality`.
   - Value buckets, numeric ranges, official `top` and `exact` selection modes, and `segmentBy`.
   - Array properties bucket by distinct elements; two array dimensions produce governed Cartesian segments without double-counting an object inside one bucket.
   - PostgreSQL Object Index pushdown and equivalent in-memory semantics.
5. Typed temporal aggregation
   - `average`, `min`, and `max` accept an explicit `valueType` of `number`, `date`, or `timestamp`.
   - The system never infers a temporal type from a property name.
   - Invalid temporal values are excluded from the metric while total ObjectSet membership remains visible.
   - Scalar Function outputs are validated as `date`, `timestamp`, or numeric according to the metric contract.
   - Logic Builder exposes the value type and updates the Function output type when a scalar metric changes.
6. ObjectSet token and fuzzy filters
   - Added `phrase`, `phrase_prefix`, `prefix_on_last_token`, `match_any_token`, `match_all_tokens`, `fuzzy_match_any_token`, and `fuzzy_match_all_tokens`.
   - Fuzzy filters use an explicit bounded contract of `auto`, `0`, `1`, or `2`; no unbounded edit-distance work is accepted.
   - Periods and underscores remain inside one token. Other punctuation and whitespace delimit tokens.
   - A string array matches when any individual string element satisfies the complete filter.
   - The same shared contract is used by direct-property filters, linked-property filters, nested boolean expressions, query routes, and Logic Object queries.
   - PostgreSQL pushdown evaluates the raw indexed JSON property so scalar and array properties preserve equivalent semantics.
7. Typed ObjectSet bucketing
   - Added reusable `fixed_width` numeric buckets and typed `temporal` buckets for both `groupBy` and `segmentBy`.
   - Date buckets support year, quarter, month, week, and day. Timestamp buckets additionally support hour, minute, and second.
   - Explicit bucket sizes are supported for day, hour, minute, and second; unsupported type, unit, and size combinations fail validation.
   - All temporal boundaries are calculated in UTC with strict ISO date/timestamp parsing. Invalid values are excluded instead of being guessed or coerced.
   - Numeric buckets are anchored at zero and use inclusive minimum/exclusive maximum boundaries, including negative values.
   - Shared calculation helpers own bucket validation, key calculation, and ordering; ObjectSet memory evaluation and PostgreSQL pushdown use equivalent contracts.
   - Array-valued group and segment properties expand through the existing distinct-object bucket semantics.
   - Logic definitions, Object routes, PostgreSQL persistence, and the Logic Builder use the same structured bucket definitions.

## Latest verification evidence

- Shared calculation package build: passed.
- API typecheck: passed.
- Targeted API tests: 67 passed.
  - In-memory scalar/grouped temporal aggregation.
  - PostgreSQL date and timestamp SQL pushdown and value restoration.
  - Route contract validation.
  - Logic validation and typed scalar Function execution.
- Logic Builder tests: 35 passed.
- API production compile: passed.
- Foundry Web production build: passed.
- ObjectSet token-filter targeted tests: 48 passed.
  - Shared normalization and in-memory matching.
  - Nested expression and route validation.
  - Direct and linked-property SQL compilation.
  - Logic Object-query propagation.
- Logic Builder focused tests after the contract change: 20 passed.
- Typed bucketing targeted tests: 64 passed.
  - Shared bucket calculation and validation.
  - In-memory fixed-width, date, timestamp, array, `groupBy`, and `segmentBy` behavior.
  - Route and Logic contract rejection for invalid width, type, unit, and size combinations.
  - Parameterized PostgreSQL pushdown and deterministic computed-bucket ordering.
- Typed bucketing Logic Builder focused tests: 20 passed.
- PostgreSQL schema status: passed, 75 of 75 current baseline modules matched.
- Direct PostgreSQL token-filter verification: passed.
  - Phrase, phrase-prefix, last-token prefix, unordered all-token, array-any, underscore tokenization, automatic fuzzy distance, explicit distance `1`, and explicit distance `0` rejection were checked.
- Managed runtime restart: passed.
  - API readiness returned `state: ready`.
  - Web returned HTTP 200.
  - PostgreSQL, Redis, Milvus, PostGIS, and Martin were healthy.
- Live Object Index verification: passed.
  - The validation selected an existing project, object type, and timestamp property dynamically from the authenticated system.
  - PostgreSQL Object Index source: `object_index_projection`.
  - Snapshot: `object-index:2026-07-26T17:51:22.765Z:t0vn5n`.
  - Valid timestamp values: 138.
  - API and independent database calculation matched:
    - minimum: `2026-07-25T23:30:00.000Z`
    - maximum: `2026-07-26T05:22:00.000Z`
    - average: `2026-07-26T02:08:20.869Z`
- Live token-filter Object Index verification: passed.
  - The validation selected a current object type, object, and multi-token string property dynamically from the authenticated global Object Index.
  - Exact phrase, phrase-prefix, unordered all-token, and one-edit fuzzy filters included the selected object.
  - Reversing the phrase excluded the selected object, proving that phrase order was enforced.
  - Every request reported `object_index_projection` as its read source.
- Live typed-bucket Object Index verification: passed.
  - The validation dynamically selected current object types and properties from the authenticated Object Index; the generic implementation contains none of those identifiers.
  - Timestamp grouping selected 138 current objects and produced four two-hour UTC buckets.
  - API bucket boundaries and counts matched an independent query against the same latest Object Index snapshot exactly: `16`, `51`, `42`, and `29`.
  - Fixed-width grouping dynamically selected a numeric indexed property from a different current object type.
  - The API and independent database calculation matched across all 31 returned width-100 buckets and all 6,529 ObjectSet members.
- Managed runtime after the typed-bucket build: passed.
  - The API and Web processes were replaced with newly started processes.
  - API readiness and health returned HTTP 200; the Foundry Web page returned HTTP 200.
- Generic production-module hard-code scan: no vessel, ship, weather, wind, best-speed, or fixed Singapore project branches.
- Touched production files remain below the requested 1,500-line ceiling; the largest checked file is 1,485 lines.

## Map consumption checkpoint

- Map layers can now persist Function-backed computed fields independently of marker color or radius styling.
- The configuration stores the published Function ID, exact version, ObjectSet input, object-map output, and identity path. It stores no copied formula.
- The layer editor lists only compatible published read-only Functions for the layer's system object type.
- The existing Map Function runtime executes configured fields in bounded batches and requires output identities to match every input object exactly.
- Selected-object details render the returned value with Function output and version provenance; pending and failed calculations remain explicit.
- The current system provided a compatible published Function dynamically:
  - Function title: `Vessel recommended speed`
  - input object type: `VesselPositionObservation`
  - queried system object type: `WeatherObservation`
  - output: `recommendedSpeedByVessel`
  - version: `0.1.0`
  - the versioned Logic expression reads system `grossTonnageSourceValue`, vessel heading/course, `windSpeedKnots`, and `windDirectionDegrees`; none of these maritime identifiers are embedded in Map production code.
- The binding was persisted to the existing `新加坡海事与天气综合态势案例` Map resource and verified by a fresh resource read.
- Full current ObjectSet execution passed:
  - 1,125 system vessel objects
  - batches of 500, 500, and 125
  - 1,125 matching output identities
  - returned recommendation range: 4 to 18
- Focused Map computed-field tests: 47 passed.
- Foundry Web production build: passed.
- Strict TypeScript check reported no errors under `src/features/map`; the known Notepad/Tiptap type graph remains outside this work.
- Visible browser click verification remains pending because the in-app browser connection was unavailable at this checkpoint.

## Map ObjectSet histogram checkpoint

- Map Histogram no longer derives authoritative bucket counts from the subset of
  object records currently loaded in the browser.
- The runtime now calls the generic project-scoped
  `POST /api/objects/aggregate` system surface when the Histogram panel is
  active.
- Property discovery comes from the layer's Ontology object-type definition,
  rather than from whichever properties happen to occur in loaded records.
- Object-type totals and bounded top-value, fixed-width, logarithmic-range, and
  temporal property buckets are computed against the filtered system ObjectSet.
  Exact-value grouping remains available on the shared aggregation contract,
  but Map deliberately uses bounded top values for high-cardinality safety.
- Histogram include/exclude filters are translated to the shared typed ObjectSet
  filter-expression contract. Object-type and selected-object filters stay
  fail-closed when they cannot be represented for the active object type.
- Frontend work is limited to choosing presentation binning, rendering returned
  system buckets, and mapping buckets to already-loaded map points for click
  selection. It does not own the authoritative count.
- Focused Histogram tests: 11 passed across the legacy interaction filter model
  and the new system aggregation adapter.
- Foundry Web production build: passed.
- Strict TypeScript check reported no Map errors; the same pre-existing
  Notepad/Tiptap errors remain.
- Managed development runtime was restored and reported healthy API, Web,
  PostgreSQL, Redis, Milvus, PostGIS, and Martin services.
- The unauthenticated live request correctly returned `401 missing session`.
  Authenticated browser verification of the new Histogram network requests is
  still pending; no credential bypass or hard-coded key was introduced.
- The obsolete browser-side Histogram aggregation implementation was then
  physically removed. Map retains only bucket interaction types, local
  selection mapping, and point visibility matching; no alternate local
  exact/equal-width/logarithmic/temporal count engine remains in production.

## Map system property-domain checkpoint

- Weighted Heatmap displays no longer scan the currently loaded layer records
  to derive their minimum and maximum.
- Object-property overlay color, size, heatmap, and direction-magnitude domains
  no longer derive minimum and maximum from the bounded overlay preview.
- Both paths use the generic project-scoped ObjectSet `min` and `max` reducers
  through one reusable Map service contract.
- Repeated Heatmap sources for the same object type and property share one
  in-flight system domain request.
- A configured weighted Heatmap fails closed to zero weight until the system
  domain is available, and a domain failure is surfaced in the Map error panel.
  Unweighted Heatmaps retain unit weight as a rendering default.
- The frontend still owns color interpolation, viewport clustering, pixel
  selection, and geometry drawing because these are render/interaction
  mechanics rather than authoritative business facts.
- Six focused Map test files passed with 35 tests after this checkpoint.
- Strict Foundry Web TypeScript and the production Vite build both passed.
- The Map architecture gate exposed a stricter repository-local 1,200-line
  ceiling for every Map source file. The controller was split by moving object
  addition/loading into `useMapObjectAddition`; `useMapAppController.ts`
  dropped from 1,278 to 1,174 lines without relaxing the gate.
- The architecture capability-directory manifest now records the existing
  `model/functions` boundary.
- The Map architecture suite and six focused behavior suites passed together:
  7 files, 44 tests.

## Map typed time-extent checkpoint

- Timeline-event bindings are now discovered from published Ontology temporal
  properties and display configuration, independently of whether the current
  browser record page happens to contain a valid sample.
- Diamond-event and interval start/end extents use project-scoped ObjectSet
  `min` and `max` reducers with an explicit `date` or `timestamp` value type.
- Repeated object-type/property/value-type requests are deduplicated.
- System event extents are combined with the display extent of explicitly
  projected track time-series samples. The latter remains a rendering concern
  over data already returned by the system time-series projection.
- A failed typed reducer clears the authoritative timeline extent and surfaces
  an error instead of falling back to a partial browser-derived event range.
- Four focused suites passed with 43 tests, including the Map architecture
  gate; strict Foundry Web TypeScript passed.

## Build caveat outside this work

The aggregate `apps/api` build command also rebuilds Notepad Runtime and currently stops on the pre-existing duplicate Tiptap type graph (`toggleBulletList`, `toggleOrderedList`, and incompatible `AnyExtension`). The API's own typecheck and production compile pass, and the Foundry Web production build passes.

## Map system spatial-search checkpoint

- Drawn-area object search no longer loads a browser page and evaluates every
  object with Map-owned spatial business predicates.
- The Map now derives spatial property IDs only from published Ontology WGS84
  point bindings and creates the shared typed `spatial_point` filter
  expression. Multiple published bindings are combined by a system `or`
  expression rather than choosing or guessing a field.
- Search results are returned by the project-scoped ObjectSet query and its
  governed cursor is drained. The browser only renders and lets the user select
  the records returned by the system.
- The shared filter contract now also provides reusable
  `intersects_geometry`, `within_geometry_distance`, and `spatial_shape`
  expressions. Point, line, polygon, rectangle, and circle drawings therefore
  retain their real query geometry; both point bindings and geoshape bindings
  are evaluated by the system.
- The in-memory ObjectSet matcher and PostgreSQL compiler implement the same
  generic geometry contract. PostgreSQL executes point bindings against the
  indexed spatial-point projection and shape bindings through PostGIS GeoJSON
  geometry operations.
- Multiple point and shape bindings are combined by a typed system `or`
  expression. Non-WGS84 bindings remain fail-closed.
- The obsolete local spatial-record matcher, shape-distance matcher, point
  distance matcher, and unused legacy picker filter were physically removed.
- Shared spatial/filter tests passed (13 tests), focused API filter/query tests
  passed (46 tests), and direct PostGIS probes returned `true` for exact
  point-line intersection and shape-distance evaluation.
- The full Map suite passed: 60 files and 275 tests. Strict Foundry Web
  TypeScript and the production Vite build passed.
- The managed runtime reported healthy API, Web, PostgreSQL, Redis, Milvus,
  PostGIS, and Martin services. `/api/ready` and the Map page returned `200`;
  an anonymous ObjectSet spatial request was denied with `403`, confirming the
  route remains governed.
- Authenticated click-through verification is recorded in the following
  checkpoint; no session or credential bypass was introduced.

## Authenticated Map demo and official timeline checkpoint

- Authenticated browser verification completed against the saved Singapore Map
  with 1,125 vessel position objects, 10 maritime reporting points, and the
  governed weather overlay.
- A drawn rectangle returned 168 vessel objects through the system ObjectSet
  intersection predicate. The same rectangle with a five-nautical-mile
  `within_geometry_distance` predicate returned 410 objects.
- The distance-unit selector exposed a React event-lifetime defect in the
  spatial search dialog. Predicate and unit values are now captured before the
  functional state update, with an architecture regression assertion.
- The vessel layer visibly combines the published
  `recommendedSpeedByVessel` Function gradient, the `Observed at` timeline
  geometry, and a point-density Heatmap display. The Function remains a
  versioned system capability rather than a browser formula.
- The timeline was rebuilt against the official Palantir Map timeline
  reference: a bottom-docked control bar, time filter, selected time, latest
  mode, playback and speed, range control, fit action, an explicit left-side
  timeline layer legend, ruler, event rows, and cursor.
- Timeline height now grows from its actual row count. A single event row uses
  124 pixels; additional rows grow toward a 300-pixel cap. The collapsed state
  keeps the official compact controls while hiding event rows.
- Browser console error/warning inspection was empty after the final layout.
  The full Map suite passed with 60 files and 276 tests; strict Foundry Web
  TypeScript and the production build passed.

## Map styling aggregation and exact layer membership checkpoint

- Continuous property color domains and scaled point-radius domains no longer
  derive `min` and `max` from the records currently held by the browser.
- Every ready numeric Ontology property is resolved through the project-scoped
  ObjectSet `min` and `max` reducers. The style editors expose property scaling
  only after the system domain exists and do not invent a `[0, 1]` fallback.
- Property-backed categorical legends no longer count browser records. They
  use the generic ObjectSet values grouping with `selection: "exact"` and a
  `count` metric.
- New Function-backed color or point-size configuration no longer invents a
  `[0, 1]` range. When the selected Function has no cached output, the editor
  runs that exact published version through the Logic system and derives only
  the visual interpolation domain from the identity-validated returned map.
- The former generic browser `mapContinuousDomain` helper was removed.
  `mapFunctionRenderDomain` accepts only a versioned Function value source, so
  ordinary Ontology properties cannot regress to browser-derived domains.
- The shared ObjectSet filter contract now includes reusable `object_ids`
  membership. Empty, explicit, and up-to-10,000-member sets are supported;
  `not(object_ids)` represents an all-object layer with explicit exclusions.
- Shared validation, the in-memory ObjectSet matcher, and the PostgreSQL
  parameterized compiler execute the same identity semantics. PostgreSQL uses
  `object_id = any($n::text[])` rather than interpolating identities into SQL.
- Map property-domain, category, temporal-domain, and histogram requests now
  carry the layer's exact membership: explicit layers send their record
  identities, while all-object layers send only their governed exclusion
  expression.
- Histogram predicates are combined with layer membership as one ObjectSet
  `and` expression. Temporal domains are keyed per layer and pass the same
  membership filter to the typed date/timestamp reducers, so another layer of
  the same object type cannot widen the visible range or histogram.
- Map object Find no longer scans the browser's layer records. Each ready
  layer builds a bounded, typed property predicate and combines it with exact
  layer membership before calling the project-scoped ObjectSet query. String
  properties use contains semantics; numeric and boolean properties use typed
  equality. Coordinate parsing remains a client rendering/navigation concern.
- The obsolete `mapFindResultsOnMap` and generic browser
  `mapRecordMatchesQuery` paths were removed. Search requests debounce for
  250ms, cancel on input or layer changes, and fail closed with an explicit UI
  error state.
- Focused Map verification passed with 6 files and 49 tests. Shared/API filter
  verification passed with 22 tests. The full Map suite passed with 62 files
  and 289 tests across 64 files; Shared build, API and Foundry Web typechecks, the production
  Vite build, `git diff --check`, and the 1,200-line Map source gate passed.
- The managed runtime restarted with healthy PostgreSQL, Redis, Milvus, MinIO,
  etcd, map PostGIS, Martin, API, and Web processes. `/health` and the Map page
  returned HTTP 200.
- Authenticated browser verification reopened the saved Singapore Map with 10
  reporting points, 1,125 vessel position observations, the weather overlay,
  Function gradient, and timeline. Property scaling controls were enabled only
  after the system domains loaded; no danger callout or browser warning/error
  was present.
- Authenticated Find verification searched `EDEN` in the saved Singapore Map
  and returned the matching vessel results through the new ObjectSet-backed
  path. The page remained healthy and browser warning/error inspection was
  empty.
- This earlier checkpoint preceded the governed Object Tile publication
  described below. Basemap Martin sources remain distinct from Ontology object
  tiles.

## Map system geocoding checkpoint

- The existing `foundry-platform-nominatim` service is now a required Map
  runtime dependency rather than an optional container that can be silently
  omitted. Development startup explicitly starts map PostGIS, Martin, and
  Nominatim; runtime status requires all three containers to be healthy.
- The Docker runtime gate also requires the platform geocoding status to report
  the policy-selected `nominatim-v1` provider as configured.
- Forward and reverse geocoding now share a dedicated cross-package contract.
  Provider identity, normalized location records, status, search responses, and
  reverse responses are no longer independently declared in the API and UI.
- The API implements policy-driven forward and reverse adapters for both the
  local Nominatim provider and Mapbox v6. Provider URLs, credentials, language,
  country restrictions, timeouts, and result limits remain server-side.
- `/api/map/geocoding/reverse` validates longitude and latitude before network
  access and returns one normalized location or `null`. Invalid coordinates
  fail closed with `invalid_map_coordinate`; upstream failures and rate limits
  preserve the governed geocoding error contract.
- The Map Find panel no longer calls `fetch` or constructs geocoding API paths.
  It consumes `mapService` through an abortable, debounced runtime Hook for
  status, forward search, and reverse lookup.
- Location queries and ObjectSet-backed object queries now have separate UI
  state. Searching for a place cannot issue a redundant Ontology ObjectSet
  request, while object search remains exclusively system ObjectSet-backed.
- Exact coordinate input triggers reverse geocoding and replaces the raw label
  with the provider-resolved place and address. Both clicking a result and
  submitting the first result reuse the normalized coordinate-match path.
- Live API verification returned six `Marina Bay` results and resolved
  `103.8545, 1.2868` to the Merlion address through the local Nominatim index.
  Invalid longitude `181` returned HTTP 400.
- Authenticated Chrome verification confirmed the same forward results and the
  visible Chinese reverse-geocoded `鱼尾狮` result in the saved Singapore Map.
  Browser warning/error inspection was empty.
- Shared, API, and Foundry Web typechecks passed. Geocoding-focused tests passed
  with 47 assertions, the full Map suite passed with 65 files and 294 tests,
  and the production Vite build passed with 4,398 transformed modules.

## Map governed Object Tile and geoshape checkpoint

- Object Tiles are now a published system capability. The browser requests a
  project-scoped ObjectSet tile provider; the API validates its tenant,
  project, ObjectSet, spatial bindings, provider digest, and expiry before
  proxying the private Martin source.
- Martin connects to both the governed basemap PostGIS database and the
  platform Object Index database. The platform source is explicitly published
  as the PostgreSQL Function Source `platform_object_set_points`; it is not
  exposed through the public basemap source allow-list.
- The tile function evaluates exact ObjectSet membership against the current
  tenant snapshot and emits both published point bindings and published
  geoshape bindings as MVT. The API no longer contains a second direct
  `ST_AsMVT` implementation.
- Object index replacement and historical replay now project declared WGS84
  geoshape properties into a tenant-isolated PostGIS table. Invalid,
  empty, point-shaped, duplicate, and non-WGS84 shape projections fail closed
  or are omitted according to the shared spatial contract.
- Tile coverage counts points and geoshapes through one system query. Tile
  provider requests include only spatial bindings used by displays configured
  for `Tile` or `Auto`; Object-only displays do not widen tile access.
- `Auto` selects tile loading only after the configured ObjectSet threshold and
  complete provider capability are present. Explicit `Tile` remains
  unavailable instead of silently falling back when an official compatibility
  restriction is violated.
- Tile rendering now supports circles, icons, lines, and polygons. Continuous
  and categorical colors and point radius can use Ontology property values
  carried by MVT; category values still come from the system ObjectSet
  aggregation. Function-backed styling, labels, clustering, and time opacity
  remain unavailable in Tile mode, matching the documented compatibility
  boundary.
- Tile-backed shapes can be selected and hydrated through the system object
  record endpoint. Their rendered geometry supplies only a navigation anchor;
  the selection is tagged as tile-backed and is excluded from the
  “create shape from active selection” operation.
- Schema modules `89_object_index_spatial_shapes` and
  `89_object_index_spatial_tiles_v2` applied successfully. Schema status
  reported 78 matched modules with no mismatch, missing module, or unexpected
  module.
- A transaction-scoped database probe executed the tile function as
  `foundry_platform_app` and produced a 161-byte polygon MVT before rollback.
  The existing 1,125-vessel ObjectSet still produced a 59,891-byte point tile
  through Martin after restart.
- Martin health returned HTTP 200 and its live catalog described the source as
  “Governed ObjectSet point and geoshape tiles”. The managed runtime restarted
  with healthy PostgreSQL, Redis, Milvus, map PostGIS, Martin, Nominatim, API,
  and Web processes; API readiness, Map health, geocoding status, and the Web
  root returned successfully.
- The full Map suite passed with 66 files and 299 tests. Focused API Object
  Tile, route, persistence, and spatial projection tests passed; API and
  Foundry Web typechecks and the production Vite build passed. The Object
  Index facade remains below its 1,500-line gate at 1,487 lines, and the Map
  controller remains at its 1,200-line gate.
- The current live Object Index contains no published geoshape rows, so visible
  real-data polygon acceptance remains pending an actual Ontology object source
  with a shape binding. The in-app browser surface was unavailable for this
  checkpoint; no alternate browser backend was substituted as evidence.

## Map governed Choropleth checkpoint

- Choropleth is implemented as a reusable system Object capability rather than
  a browser-side join. `POST /api/objects/choropleth` first runs an exact
  ObjectSet aggregation on the fact object type, then queries the governed
  region object type by its declared identity property and returns only
  published polygon geometry.
- The shared request contract declares the fact object type and filter,
  grouping property, region object type, region identity property, region
  shape binding, metric, project scope, and bounded region count. The response
  contains matched region objects, unmatched keys, and a server-computed
  numeric metric domain.
- Both fact and region object types pass through application-token resource
  restrictions, object-read scope, tenant scope, project scope, and the same
  Object service used by normal queries and aggregations. The browser does not
  calculate buckets, join identities, infer domains, or read raw persistence.
- Region identities must be scalar and unique. Ambiguous identities,
  non-numeric metrics, non-WGS84 geometry, non-polygon shapes, unsupported
  request fields, and requests above 100 regions fail closed. The 100-region
  boundary matches the current governed object-query page limit instead of
  silently truncating a map.
- Map now exposes Choropleth as a first-class display. Its editor selects the
  source region-key property, region object type, region identity property,
  published shape binding, aggregation, metric property, colors, border, and
  zoom range from Ontology metadata.
- The runtime calls only the system Choropleth endpoint, renders its returned
  polygons with the returned metric domain, supports region-object selection
  and hydration, and publishes matched and unmatched region counts in the
  layer legend. Choropleth selections are explicitly excluded from local shape
  creation because their geometry belongs to the governed region object.
- The Map controller was refactored through `useMapFocusPoint` and remains
  below the 1,200-line architecture gate at 1,194 lines. The Object Index
  PostgreSQL module remains at 1,487 lines, below its 1,500-line gate.
- Shared, API, and Foundry Web typechecks passed. Choropleth route and service
  coverage passed in the 41-test focused API run; the complete Map suite passed
  68 files and 304 tests; the production Vite build passed with 4,406
  transformed modules.
- Application-token coverage now verifies the complete two-resource boundary:
  a Choropleth request is rejected unless both the fact object type and region
  object type are selected by the application manifest.
- Metric-operation changes in the Choropleth editor now resolve candidate
  properties against the target operation instead of the previous operation,
  and preserve the current property only when it remains compatible.
- The development runtime restarted healthy with PostgreSQL, Redis, Milvus,
  map PostGIS, Martin, Nominatim, API, and Web. API readiness, Map health, and
  the Web root returned HTTP 200. An unauthenticated live Choropleth request
  returned HTTP 403 at the object-read boundary, confirming that the new route
  does not bypass runtime authorization.
- Visible real-data acceptance remains pending because the live Ontology does
  not yet publish a region object source with polygon bindings. No synthetic
  region objects were inserted merely to produce a screenshot.

## Map governed Choropleth expression checkpoint

- The Choropleth request contract now uses an explicit `value` union. A
  `standard` value contains one ObjectSet metric; an `expression` value
  declares bounded aggregation references, bounded region-object property
  references, and a reusable Calculation expression. The former top-level
  `metric` request shape is no longer accepted.
- Expression definitions support up to eight combined references. Reference
  IDs must be unique safe identifiers, every expression input path must match
  a declared `aggregations.<id>` or `region.<id>` input, and the expression
  must resolve to a numeric value. Undeclared browser inputs, invalid
  operators, non-numeric metrics, duplicate references, excessive references,
  division by zero, and non-finite results fail closed.
- The Object service executes every declared metric through the same exact
  ObjectSet aggregation boundary, verifies that all aggregation references
  resolve identical region buckets and ObjectSet membership, loads region
  properties through the governed region-object query, and evaluates the final
  value through the shared Calculation/Logic evaluator.
- Map persists and forwards the value definition without evaluating it. The
  style editor exposes standard aggregation and the common binary expression
  form that combines one source aggregation with one numeric region property
  using add, subtract, multiply, or divide. The system contract and resource
  parser already preserve general nested expressions and multiple references;
  a full multi-reference visual authoring surface remains a later UI parity
  item.
- Service, parser, resource persistence, system-request derivation, and HTTP
  route tests cover the new path. The focused API run passed 42 tests; the
  complete Map suite passed 69 files and 307 tests; shared, API, and Foundry
  Web typechecks passed; and the production build passed with 4,407 transformed
  modules.
- The restarted development runtime is healthy with PostgreSQL, Redis, Milvus,
  map PostGIS, Martin, Nominatim, API, and Web. API readiness, Map health, and
  the Web root returned HTTP 200. An unauthenticated expression-Choropleth
  request returned HTTP 403 at the governed object-read boundary.
- An authenticated live Ontology read found 56 object types and zero non-empty
  shape-binding declarations. Direct governed queries of `Country`,
  `StraitrepSector`, and `PortTrafficStatistic` likewise found no shape binding
  and no geometry rows. Local Nominatim independently returned the real
  OpenStreetMap Singapore administrative relation `536780` as a
  `MultiPolygon`; the next data task is to ingest such real boundary data
  through a governed connector and Ontology publication path, not to copy it
  directly into Map state.

## Current delivery state

The reusable calculation foundation is materially expanded, but the overall Functions/Logic parity objective remains active. This log is a progress checkpoint, not a claim that every official Function capability is complete.

The next pass should:

1. Continue the official Map capability audit across the full relevant
   documentation surface.
2. Add the next missing Map behavior only after its business-data operation is
   available through a reusable ObjectSet, Function, Logic, or Action contract.
3. Keep execution, validation, persistence, Builder configuration, tests, and
   runtime evidence aligned for every new capability.
4. Keep geometry, viewport, clustering, timeline positioning, and color
   interpolation as explicit rendering mechanics rather than business logic.
5. The next high-value official styling gap is Choropleth expression
   aggregation: multiple governed ObjectSet aggregations and region-object
   properties should be composed through the existing calculation/Logic
   evaluator, with Map remaining only the configuration and rendering surface.

## Reference

- Palantir Functions overview: <https://www.palantir.com/docs/foundry/functions/overview/>
- Palantir ObjectSet API: <https://www.palantir.com/docs/foundry/functions/api-object-sets/>

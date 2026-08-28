# Cross-ecosystem source creation and topology contract

## Scope

This checkpoint covers the source-type catalog and the project source wizard
across database, object-store, SaaS, and local desktop connector ecosystems. It
does not claim that every catalog template already has a live runtime provider.

## Closed contracts

- Source configuration contract version 2 owns required fields, credential
  fields, supported connection modes, and the default connection mode. The
  browser no longer has source-type-specific field branches.
- Worker placement now maps directly to topology: `foundry_worker` enables
  direct connectivity, while `agent_worker` or `local_runtime` enables Agent
  connectivity. A local-only connector cannot advertise direct connectivity.
- Required endpoint and credential fields block wizard completion. Saving a
  draft remains available, but an empty configuration cannot be presented as a
  completed source setup. The API independently rejects missing required fields,
  unknown fields, unsupported credential modes, and unsupported topologies.
- The connection-details screen renders only the topology modes published by
  the source type. Browser verification showed PostgreSQL switching between
  direct and Agent modes, while Creo exposed Agent only.
- The name/location step now says `Continue`; it no longer claims that a source
  has been created before connection details are persisted.
- Source configuration and credential provisioning are represented as two
  explicit stages. If the project source resource is saved but credential
  storage fails, the wizard retains the saved source identity and reports that
  credential setup must be retried. It does not erase the persisted source from
  local state or imply that the first write failed.

## Evidence

- Source catalog and project-resource tests: 16/16.
- Source-creation frontend tests: 36/36.
- Complete Foundry Web typecheck passed.
- Architecture boundary check passed across 3,102 TypeScript files and forbids
  restoring a constant connection-ready state, frontend source-type branches,
  hidden topology defaults, or premature source-created wording.
- Production frontend build completed.
- API process 30256 is healthy with PostgreSQL `ready`.
- Browser verification used `project-demo-3149a44b` and created no test source.

## Runtime binding boundary

Project source identity is now authoritative during PostgreSQL connector
dispatch. The runtime resolves the exact project resource and its source-scoped
secret into a request-scoped adapter. Discovery, schema, preview, connection
tests, planning, and sync execution prefer that adapter by `sourceId`; they do
not borrow another configured PostgreSQL instance or expose secret material in
registry responses.

## Runtime dispatch isolation follow-up

- Browser verification created a project-scoped PostgreSQL source with isolated
  test-only values. The source is projected as `partial` and explicitly reports
  that its connector runtime is not bound.
- A connection test against that saved source previously invoked the
  process-level PostgreSQL adapter and reported the state of
  `PLATFORM_POSTGRES_SOURCE_URL`, not the saved source. Operation execution now
  blocks this case before adapter dispatch and records that the platform-level
  adapter was not used.
- Windchill remains executable because its project source is backed by a
  configured connector instance. After the API restart, a real connection test
  completed and verified six WRS domains; Explore Source returned seven
  resources and 21 entity-set tables.
- Wizard summary actions now have distinct contracts: `Explore` opens the
  Explore Source tab, while `Open source` opens Overview. Credential inputs opt
  out of browser autofill, and an unsaved password is no longer labeled as
  already encrypted.
- Focused API tests pass 20/20, the broader connector/service suite passes
  61/61, source-creation and Source page tests pass 58/58, and the complete
  frontend typecheck passes.

## 2026-07-13 - PostgreSQL instance runtime closure

- Created `PostgreSQL Runtime Closure` in `project-demo-3149a44b` with source id
  `data-connection-project-demo-3149a44b-source-38bf19cb-0891-4e8d-9e0b-8071f8540db4`.
  Its source-scoped connection probe completed and reported 417 discoverable
  tables. The saved negative-test source remained isolated and blocked.
- PostgreSQL discovery now receives the current project `sourceId`. It returned
  the instance's tables, and `public.platform_admin_contact_requests` previewed
  seven columns and two rows. Saved resource ids include the project source id,
  preventing collisions when two databases expose the same schema/table name.
- Every configured PostgreSQL source projects an executable root SNAPSHOT sync.
  A real run materialized one table and two rows, published a ready mirror and
  checkpoint, and retained the completion summary in Explore Source.
- The virtual-table page loaded both active rows and published
  `data_connection_project_demo_3149a44b_source_38bf19cb_0891_4e8d_9e0b_8071f8540db4_table_public_platform_admin_contact_requests`.
  Because the contract is SNAPSHOT-only, the page no longer renders misleading
  latest- or next-increment fields.
- SQL Studio received the exact mirror table through the governed handoff and
  returned 2/2 rows in 22 ms. After rebuilding and restarting the API, a second
  browser probe still reported 417 discoverable tables and the mirror still
  loaded two rows.
- Focused connector/resource tests pass 32/32 and Source-page tests pass 18/18.
  Shared and API typechecks pass. The global architecture check is currently
  blocked only by the concurrent Notepad audit repository generic-storage rule;
  no Data Connection boundary error was reported.

## 2026-07-13 - Credential rotation and restart lifecycle closure

- The generic credential rotation control previously accepted one opaque value.
  For a configured PostgreSQL source this replaced the creation-time
  `{username,password}` JSON secret with a plain string, making the next runtime
  probe impossible to parse. Configured-source rotation now renders fields from
  the same source-type credential schema used by creation and submits a
  structured field map.
- The API independently rejects opaque rotation values, unknown fields, and
  missing required fields for configured sources. It serializes only declared
  fields into the source-scoped secret and never includes values in the response.
  Windchill's live WRS source remains explicitly runtime-managed and does not
  expose a misleading rotation action.
- Browser verification rotated the real `PostgreSQL Runtime Closure` credential
  using its existing username and password. Immediately afterward the source
  still discovered 417 tables and its two-row SNAPSHOT mirror remained readable.
  A subsequent API restart restored the same configured credential state and a
  second probe again discovered 417 tables.
- Directly starting `dist/server.js` or starting the API package without first
  returning to the repository root can initialize connector environment and
  root-relative demo assets incorrectly. `apps/api start` now changes to the
  repository root and invokes `tools/deployment/start_foundry_platform_api.mjs`, which loads
  `.env` before importing connector modules. The package script is protected by
  the architecture gate.
- The corrected `npm --prefix apps/api start` command was exercised against the
  built API. Process 21276 owns ports 8790 and 8791; PostgreSQL persistence is
  ready. After that standard restart, the browser restored Windchill with its
  six-domain probe evidence and PostgreSQL with its 417-table probe evidence.
- Credential/route tests pass 5/5, Source-page/controller tests pass 29/29, the
  complete Foundry Web typecheck passes, and the architecture gate passes across
  3,113 TypeScript source files.

## 2026-07-13 - Source deletion and retained lineage contract

- Source deletion now uses a Data Connection lifecycle endpoint instead of the
  generic project-resource delete API. It removes the active project source,
  deletes the exact project/source-scoped credential, and relies on the project
  resource boundary to archive dependent executable sync configurations.
- Historical mirror rows, published SQL outputs, checkpoints, sync runs, and
  operation audit remain governed lineage evidence; source deletion does not
  silently erase already materialized data. The confirmation dialog states all
  four effects before deletion in Chinese, English, German, and Japanese.
- Browser verification used the existing blocked PostgreSQL negative-test source
  `data-connection-project-demo-3149a44b-source-9e8fa8ae-d2a0-416a-922a-93d20f2a79b9`.
  The dialog disclosed credential removal, sync archival, and mirror/SQL/audit
  retention. After confirmation the source disappeared from the project and its
  direct URL returned Source not found without a delete-error state.
- PostgreSQL verification found zero matching rows in `platform_secrets` after
  deletion and three matching operation-audit rows still present. The primary
  PostgreSQL source remained ready with 417 discoverable tables, while Windchill
  remained ready with all six WRS domains verified.
- Credential tests pass 2/2, Data Connection route tests pass 18/18, related
  frontend tests pass 49/49, and the direct-delete project cascade test proves
  that the dependent sync configuration becomes archived. API and Foundry Web
  typechecks pass; the architecture gate passes across 3,117 TypeScript files.

## 2026-07-13 - Mutable display identity and immutable runtime identity

- Configured-source identity updates previously reused the discovered-object
  metadata parser, so every PostgreSQL name or description save failed with
  `project resource is not a saved Data Connection source`. The identity API now
  accepts both configured-source and discovered-source metadata while preserving
  endpoint, database, credential mode, connection mode, object scope, and sync
  bindings unchanged.
- Newly configured sources now receive a canonical project deep link containing
  `projectId`, exact project `sourceId`, and `sourceTab=overview`. The former link
  contained only `sourceTypeId` and reopened the connector catalog instead of the
  saved source. Configured-source identity saves idempotently backfill that
  canonical URL for legacy resources; the URL is computed only from project and
  resource ids, so mutable names and descriptions cannot make it drift.
- Browser verification temporarily renamed the real PostgreSQL source. The new
  name persisted, while the source URL/id, 417-table health evidence, credential
  ref, two-row SNAPSHOT mirror, published SQL table id, and historical connection
  test log remained attached to the original resource id. The original name and
  description were then restored successfully.
- The same temporary edit/restore cycle passed for Windchill. Its canonical
  source id, `live_wrs_client`, six-domain readiness evidence, SNAPSHOT state, and
  `windchill_wrs_core_entityset_dataadmin_containers` SQL table remained stable.
- Identity errors now expose the authoritative API detail instead of replacing
  every failure with a generic message. Project-resource tests pass 14/14, route
  tests pass 19/19, and the focused Source-page/client tests pass 39/39.
- A no-op identity save backfilled the existing PostgreSQL project's persisted
  `source_url`; a direct PostgreSQL read confirmed the exact canonical URL with
  `projectId=project-demo-3149a44b`, the immutable source id, and
  `sourceTab=overview`.

## 2026-07-13 - Persisted schedule, retry, and concurrency closure

- Due-schedule drains are serialized by a project-scoped PostgreSQL advisory
  lock, so concurrent workers cannot select and execute the same due schedule.
  Failed executions remain active, record `lastStatus=blocked` plus the first
  diagnostic, and advance `nextRunAt` instead of silently disabling retries.
- The planner now distinguishes an enabled plan from a blocked plan awaiting a
  retry and exposes the last result and diagnostic. Pause/resume controls govern
  future scheduled runs; they do not claim to cancel an in-flight transaction.
- Browser verification created an hourly plan for the existing PostgreSQL table
  snapshot sync. The persisted plan showed its next-run time, survived the
  pause/resume cycle, and was left paused to prevent an unattended run.
- Focused API schedule/service tests pass 30/30, SyncPlanner tests pass 4/4,
  both API and Foundry Web typechecks pass, and the architecture gate passes
  across 3,127 TypeScript files.

## 2026-07-13 - Blocked schedule recovery UX

- A blocked schedule previously had no row action even though the backend could
  reactivate it after source recovery. The planner now exposes `Recheck
  schedule`, which requests active status and lets the authoritative registry
  either reactivate the plan or return its current blocker again.
- Only active schedules render a next-run timestamp. Paused and blocked plans
  retain their configured frequency without claiming that the retained
  `nextRunAt` will execute while scheduling is disabled.
- Browser verification confirmed this state for the real paused PostgreSQL plan:
  `Paused`, `Resume schedule`, and `Every hour` remain visible, while no next-run
  claim is rendered. API schedule tests pass 6/6, SyncPlanner tests pass 5/5,
  both typechecks pass, and the architecture gate passes across 3,127 files.

## 2026-07-13 - Multi-sync scheduling safety

- Opening the planner now auto-selects a runnable sync only when the scoped
  source has exactly one. Multi-sync sources start with an empty selection and
  require the operator to choose individual syncs or explicitly select all.
- Scheduling more than one selected sync requires a second, count-bearing
  confirmation click. Changing or clearing the selection disarms confirmation,
  so a stale bulk intent cannot carry into a different set of syncs.
- Browser verification preserved the PostgreSQL single-sync convenience: its
  one table snapshot remained selected on open. Model and planner tests pass
  21/21, Foundry Web typecheck passes, and the architecture gate passes across
  3,127 TypeScript files.

## 2026-07-13 - Complete schedule removal lifecycle

- Pausing no longer substitutes for cancellation. Each persisted schedule now
  exposes a two-step remove action backed by a project-scoped DELETE API and an
  atomic PostgreSQL schedule deletion plus audit event. Historical runs,
  checkpoints, mirrors, and SQL outputs are intentionally retained.
- The real PostgreSQL table-snapshot plan moved from `Scheduled: 1` to
  `Scheduled: 0` and `No schedule` after confirmation, proving the row was not
  merely hidden. It was then recreated and left paused with the same one-sync
  scope.
- Targeted PostgreSQL persistence, schedule, and route tests pass 48/48;
  frontend client/controller/planner tests pass 37/37. Shared and frontend
  typechecks pass, the API production build succeeds, and the architecture gate
  passes across 3,134 TypeScript files.

## 2026-07-13 - Schedule frequency update UX

- The planner no longer hard-codes hourly scheduling over a backend that already
  supports bounded intervals. Both connectors now share one governed selector:
  every 15 minutes, hourly, every 6 hours, or daily. Applying a changed cadence
  updates both `intervalMs` and `nextRunAt`; unchanged active plans retain their
  existing next-run timestamp.
- Browser verification changed the real PostgreSQL plan to every 15 minutes and
  observed the localized frequency plus recalculated next run. The plan was then
  restored to hourly and paused. All four labels and the bulk confirmation are
  localized rather than rendering backend English schedule strings.
- Focused planner/controller tests pass 16/16, Foundry Web typecheck passes, and
  the architecture gate passes across 3,135 TypeScript files.

## 2026-07-13 - Saved cadence hydration and mixed-cadence safety

- Opening or changing planner selection now derives the selector value from the
  selected schedules. One saved interval is hydrated exactly; multiple saved
  intervals produce a mixed-frequency placeholder and disable apply until the
  operator deliberately chooses a common cadence.
- Browser verification saved the PostgreSQL plan at 15 minutes, paused it,
  reloaded the source, and confirmed the newly opened planner still selected 15
  minutes. It was then restored to hourly and paused.
- Model, controller, and planner tests pass 32/32. Foundry Web typecheck and the
  3,135-file architecture gate pass.

## 2026-07-13 - Source-scoped due execution

- Manual due execution now sends the exact schedule ids visible in the current
  source planner. The backend validates every requested id inside the trusted
  project scope and filters before due selection; an explicit empty list runs
  zero schedules rather than falling back to all project schedules.
- The UI now says `Run due schedules` instead of exposing internal drain
  terminology. It is disabled when the current source has no due schedules and
  requires a count-bearing second confirmation when more than one is due.
- Browser verification showed the paused PostgreSQL plan with a disabled run-due
  action. Schedule/route tests pass 27/27, frontend scope/confirmation tests pass
  37/37, all typechecks and the API production build pass, and PostgreSQL is
  ready after restart.

## 2026-07-13 - Connection configuration ownership

- The former `Edit configuration` entry opened a read-only settings page with no
  update contract. It now says `View connection settings`, and the registry
  binding carries authoritative `configurationOwner` instead of asking the UI
  to guess ownership from connector ids or the overloaded binding origin.
- Configured PostgreSQL resources project `configurationOwner=project`. The page
  explains that endpoint/database identity is saved with the project source and
  is read-only here; migration requires a replacement source and successful
  connection test before sync cutover. Credential rotation remains a separate
  governed action.
- Saved runtime-discovered sources project `configurationOwner=runtime`.
  Backend projection tests pass 14/14, Source page tests pass 19/19, and browser
  verification confirmed PostgreSQL displays the project-managed boundary.

## 2026-07-13 - Post-restart connection evidence refresh

- A real PostgreSQL connection test completed at 07:27:19 after the API rebuild.
  The settings result, overview `Last checked`, source health, `postgres_client`
  runtime identity, 417-table discovery summary, and persisted Logs entry all
  converged on the new evidence without changing the source id or mirror state.
- The credential card no longer renders `Not available`, `Not reported`, or `Not
  required` while project credential metadata is still loading. All four facts
  remain explicitly loading until the secret-boundary response resolves.
- Source page tests pass 20/20 and Foundry Web typecheck passes. A first browser
  request immediately across API process replacement briefly saw
  `/api/auth/session` 500, while the server already awaits `auth.ready()` before
  listening; one reload restored the existing verified session. This is tracked
  as restart/cutover timing, not connector health evidence.

## 2026-07-13 - Schedule health failure and recovery propagation

- Listing schedules now reconciles persisted plans against the latest projected
  connector evidence. An active plan becomes `blocked/source_health` immediately
  after a failed source test and returns to active after newer ready evidence.
- Operator intent remains authoritative: paused plans stay paused, and plans
  blocked by DatasetKernel reads retain `kernel_read` instead of being rewritten
  as source-health failures or auto-resumed on connector recovery.
- Projection and schedule tests pass 13/13. Shared/API/frontend typechecks, the
  architecture gate, and the API production build pass. Browser verification
  retained the real PostgreSQL hourly paused plan after restart.

## 2026-07-13 - Source explorer health consistency

- Source exploration now consumes one health-backed blocker instead of a
  PostgreSQL-only UI branch. A blocked connector does not issue discovery,
  schema, or preview requests and shows the authoritative health summary with a
  direct route to connection settings.
- PostgreSQL still requires a ready source before exploration. Windchill keeps
  verified domains explorable when coverage is partial; only a truly blocked
  source suppresses remote discovery.
- Controller and source-page tests pass 34/34. Browser verification confirmed
  the healthy PostgreSQL source still lists 50 tables with live row preview.

## 2026-07-13 - Governed Explore Source save and execution closure

- Explore Source no longer saves every selected object and then invokes the run
  endpoint directly with a forced snapshot. Unsaved objects are persisted once,
  selected objects are grouped by their discovered connector sync, and every
  group flows through the shared plan/run controller with its exact object refs.
- Discovery-level connector sync ids are normalized to the current project
  registry identity before both planning and execution. Plan and run now resolve
  the same project-instance runtime adapter, so a saved connector instance does
  not fall back to catalog identity or a different adapter topology.
- The selected execution scope and result survive discovery/registry refreshes.
  A saved object is not re-saved on retry, and the source-level wrapper returns
  the governed boolean result instead of incorrectly displaying a successful
  run as failed.
- Real browser verification completed PostgreSQL
  `public.platform_admin_contact_requests` through the full Explore Source flow:
  the page reported `Completed: 1`, retained one selected result row, and showed
  the authoritative seven-field, two-row preview. Windchill DataAdmin Containers
  passed the same flow with `Completed: 1` and retained scope evidence.
- Connector service tests pass 26/26 and related Explore/Source/controller tests
  pass 37/37. API and Foundry Web typechecks, the production builds, and the
  architecture gate across 3,139 TypeScript files pass.

## 2026-07-13 - Object-scoped run, checkpoint, and log continuity

- Sync runs and snapshots now retain the effective `objectRefs` used by the
  governed execution. Connector execution, generic planning, lineage digests,
  persisted run audit events, and mirror snapshots all carry the same scope;
  blocked or adapter-normalized paths cannot silently widen an object run.
- Source Logs now resolve both project-projected and connector-canonical source
  identities through explicit source object refs and sync ownership metadata.
  They no longer lose a valid Windchill run merely because the run records
  `source-windchill-wrs-core` while the project page uses its projected id.
- Browser-backed PostgreSQL execution materialized two rows from
  `table:public.platform_admin_contact_requests`; the Logs page displays
  `Sync scope: public.platform_admin_contact_requests` without leaking the
  connector prefix. Its ready checkpoint references the exact completed run.
- Browser-backed Windchill execution materialized seven DataAdmin Containers
  rows. The Logs page displays `Sync scope: DataAdmin/Containers`, and its ready
  checkpoint references the exact completed run. Both persisted scopes survived
  the API rebuild and restart.
- Focused backend tests pass 20/20, connector service tests pass 26/26 from the
  production build, operation-history tests pass 16/16, and Source page tests
  pass 37/37. Shared/API/frontend builds and typechecks pass, as does the
  architecture gate.

## 2026-07-13 - Project source health isolation

- A newly saved project PostgreSQL source no longer inherits `ready` health
  from the platform's built-in PostgreSQL connector. Before a source-specific
  test exists it remains explicitly partial and asks the operator to run a
  connection test, even when another PostgreSQL instance is healthy.
- Only persisted connector health evidence whose connector source identity
  belongs to the project source can promote that source to ready. The waiting
  state is localized in English, Chinese, Japanese, and German; the new locale
  entries introduce no additional i18n gate warnings.
- After the production API rebuild and restart, a live project PostgreSQL test
  completed against the saved `127.0.0.1:5432` endpoint, found 417 tables, and
  wrote ready evidence with the exact project source id. The existing source
  recovered ready from that evidence rather than from global connector health.
- Windchill passed the parallel live test with six verified WRS domains. Its
  evidence retained the canonical `source-windchill-wrs-core` identity and the
  projected project source remained ready, confirming that runtime-managed
  connector aliases and project-managed instance ids stay isolated.

## 2026-07-13 - Source deletion schedule cleanup

- The Data Connection deletion boundary now removes every persisted sync
  schedule owned by the exact project and source id after deleting the project
  resource. Sibling sources and schedules in other projects remain untouched.
- The cleanup receipt no longer reports an unconditional success. Credential or
  schedule-store failures return `failed`; the Source page remains in place,
  disables a misleading retry against the already deleted resource, and tells
  the operator which cleanup step needs follow-up. Mirror and operation-audit
  history remain explicitly retained.
- A live temporary PostgreSQL lifecycle created one paused schedule for
  `data-connection-project-demo-3149a44b-source-e70ca8c0-c841-43f2-891d-42487eb5a346`.
  Deletion returned resource `deleted`, sync cleanup `archived`, mirror history
  `retained`, and audit history `retained`; the subsequent project reads found
  zero schedules and zero active source resources for that id. No formal
  PostgreSQL or Windchill source was deleted.
- Built route tests pass 20/20, built connector-service tests pass 26/26, Source
  page and client tests pass 43/43, and the Foundry Web production build passes.
  The architecture gate continues to enforce scoped schedule cleanup and a
  truthful frontend cleanup state.

## 2026-07-13 - Windchill and PostgreSQL UX closure continuation

- Live connector tests remain green: Windchill reached its configured WRS
  endpoint and verified six domains; the project PostgreSQL source reached
  `127.0.0.1:5432` and discovered 417 tables. Explore Source retained live
  previews for Windchill DataAdmin and PostgreSQL
  `public.platform_admin_contact_requests`.
- PostgreSQL root-sync checkpoints now match persisted checkpoint identity as
  well as target references. Edit Syncs therefore shows the existing governed
  dataset, snapshot transaction, ready cursor, and mirror output instead of the
  contradictory `no checkpoint` state.
- Dynamic connector health, credential diagnostics, PostgreSQL snapshot run
  labels, sync targets, and checkpoint statuses now use the Data Connection
  locale boundary consistently in English, Chinese, Japanese, and German.
- A legacy saved Windchill Containers resource contained the root source's
  namespaced sync ids. Project projection treated those foreign ids as consumed
  and removed all seven root sync contracts. Projection now normalizes saved ids
  back to connector identities and narrows DataAdmin and PrincipalMgmt entity
  sets to their exact contracts.
- After the API production rebuild and restart, the scoped registry reports all
  seven Windchill root syncs plus the exact DataAdmin child sync. Browser
  verification shows seven runnable contracts, zero blocked contracts, one
  persisted paused hourly plan, and the existing checkpoint/mirror evidence.
- Focused frontend tests pass 49/49 and project-resource projection tests pass
  16/16. API and frontend typechecks, both production builds, and the 3,152-file
  architecture boundary check pass. The repository-wide i18n gate still reports
  pre-existing Notepad and locale-naturalization findings; the new Data
  Connection strings introduce no remaining findings.

## 2026-07-14 - Mirrored output to SQL consumption closure

- The PostgreSQL root snapshot sync had a ready checkpoint and two persisted
  mirror rows, but Edit Syncs did not expose Mirrored output or the SQL action.
  Configured PostgreSQL root syncs intentionally declare no static object refs;
  the selected table scope is recorded by the completed checkpoint instead.
- SQL output ownership now accepts dynamic targets only when both the current
  checkpoint generation and its resource-bound mirror rows name the same target.
  Static connector syncs still require their declared object refs, and blocked
  syncs or historical rows without the checkpoint resource binding remain
  excluded.
- Browser verification opened
  `table:public.platform_admin_contact_requests` from PostgreSQL Edit Syncs,
  generated the governed SQL table automatically, and executed the draft query
  in SQL Studio. The result returned 2/2 rows across 20 columns.
- Windchill DataAdmin passed the same downstream path without regression. SQL
  Studio selected `windchill_wrs_core_entityset_dataadmin_containers`, executed
  the generated query, and returned 7/7 rows across 11 columns.
- Source page tests now include a dynamic PostgreSQL checkpoint-bound output
  case and pass 23/23. Frontend typecheck, production build, and architecture
  checks cover the final change.

## 2026-07-14 - Scheduled snapshot and DatasetKernel closure

- The persisted hourly Windchill DataAdmin schedule retained the exact
  `entityset:DataAdmin/Containers` scope. A controlled resume, due-schedule
  drain, and pause completed seven rows with a `ready / serve_current_view`
  DatasetKernel proof. The planner shows the paused plan, its hourly cadence,
  and `completed` as the last result.
- The older PostgreSQL plan had no object refs. Before running it, the plan was
  narrowed to `table:public.platform_admin_contact_requests`; the controlled
  drain therefore could not expand into the 417-table source.
- The PostgreSQL snapshot initially exposed a contract conflict: transaction
  `rowCount` correctly represented four row events (two old-row deletes plus
  two upserts), while the governed read proof incorrectly compared that event
  count with the two-row active view. The proof now compares the projection
  ledger active-view count with the persisted active-view count instead.
- After rebuilding and restarting the production API, the same PostgreSQL plan
  completed two rows. Its active view remains two rows, the read plan is
  `ready / serve_current_view`, and the ledger and active-view transaction ids
  both reference the new run. Repeated snapshots do not grow the active row
  count.
- Pausing a plan now preserves its latest DatasetKernel outcome and diagnostics
  instead of erasing the evidence during the status update. Focused schedule,
  DatasetKernel adapter, and read-planner tests pass 24/24; the API production
  build also passes.

## 2026-07-14 - Incremental-contract failure and snapshot recovery closure

- The current PostgreSQL instance adapter publishes full-table snapshots and
  has no reliable change cursor. `APPEND` and `UPDATE` are now rejected during
  both planning and execution, before the connector can read a table and
  misrepresent a snapshot as incremental data.
- The Windchill WRS runtime keeps the same truthful boundary: incremental runs
  remain blocked until the configured service can provide reliable
  `LastModified` cursor semantics. Repeated connector diagnostics are collapsed
  to one operator-facing blocker.
- Live PostgreSQL verification blocked append run
  `data-connection-project-demo-3149a44b-source-38bf19cb-0891-4e8d-9e0b-8071f8540db4:1783962671676`
  with one blocker, zero output, and no checkpoint advance. Snapshot recovery
  run `data-connection-project-demo-3149a44b-source-38bf19cb-0891-4e8d-9e0b-8071f8540db4:1783962671868`
  then advanced the checkpoint and restored two active governed rows.
- The governed query reports 2 total and 2 active rows. DatasetKernel reports a
  healthy mirror and a two-row active view bound to the recovery transaction.
  The PostgreSQL source tab is now labelled Mirrored data rather than CDC syncs
  or Virtual tables, and unsupported PostgreSQL and Windchill outcomes are
  localized.
- Focused API tests pass 20/20 and focused frontend tests pass 46/46. API and
  frontend typechecks and the rebuilt API runtime also pass.

## 2026-07-14 - Mirrored-data semantics and Pipeline consumption closure

- Source pages now call the materialized row surface Mirrored data in English,
  Chinese, Japanese, and German. The internal `sourceTab=virtualTables` route is
  retained for compatibility, but the UI no longer claims source-federated
  virtual-table behavior that the page does not implement.
- A controlled PostgreSQL row-lifecycle probe moved the source and mirror from
  two to three active rows. A repeated snapshot stayed at three rows with one
  probe row, proving idempotency. The probe was then deleted and a recovery
  snapshot restored the database, mirror, and DatasetKernel active view to two
  rows with no residual probe data.
- Pipeline Graph previously exposed both the materialized Windchill DataAdmin
  sync and an unmaterialized projected child alias. Selecting the alias returned
  zero columns and told the operator to run a sync even though seven mirror rows
  already existed. Graph construction now collapses that alias in favor of the
  active mirror output.
- Output preview requests now carry a stable sync id in addition to their
  display target. Post-restart verification returns one PostgreSQL output with
  2 rows and 20 columns and one Windchill DataAdmin output with 7 rows and 11
  columns; both are `actionable_snapshot` previews backed by
  `data_connection_preview`.
- Pipeline Graph and service tests pass 9/9, Data Connection frontend tests pass
  35/35, API typecheck, both production builds, the 3,152-file architecture
  check, and scoped diff checks pass. The full frontend typecheck remains
  blocked by an unrelated existing Notepad `NotepadRibbonTab` / `design` error.

## 2026-07-14 - Cross-connector relational processing closure

- Pipeline Join previously accepted keys and `inner` / `left` / `right` /
  `full` types but assembled rows by position. That could display a successful
  joined preview without executing the declared relationship.
- Relational preview now resolves column keys, performs many-to-many equality
  matching, preserves the correct unmatched side for outer joins, and fails
  explicitly when either key cannot be resolved. Backend KNN now fails
  explicitly until a vector-distance runtime is configured instead of
  fabricating similarity scores.
- After the API production build and restart, a live join used the current
  PostgreSQL two-row mirror and Windchill DataAdmin seven-row mirror. Their
  `_source_primary_key` values do not overlap: `inner` returned zero rows and
  `full` returned nine rows, which is the expected 2 + 7 outer-join result.
- The full result is `derived_join_preview` with `actionable_snapshot`, two
  source ids, and two sync ids. Pipeline graph and service tests pass 10/10,
  including explicit matched, unmatched, outer-join, and invalid-key
  assertions; API typecheck and production build pass.
- The Pipeline UI now permits backend-owned output nodes with preview requests
  to enter the two-step Join flow. The frontend `auto` sentinel is interpreted
  as automatic common-key selection by the API, so the editor loads all 20
  PostgreSQL columns and all 11 Windchill columns before a key is selected.
- A stale local-tutorial start mode previously hid every remote node after a
  remote Join was applied. Canvas ownership now requires actual local upload
  nodes; backend joins remain on the remote graph. The browser verified the
  full-join editor with both `_source_primary_key` fields and an applied state.

## 2026-07-14 - Executable deployment and materialization closure

- Pipeline deployment previously wrote `succeeded` directly into project
  resource metadata, while the browser independently waited seven seconds and
  synthesized a successful build. Neither path executed the selected graph.
- Deployment now rebuilds the scoped graph, validates requested output and Join
  ids, executes each selected backend preview, rejects non-actionable targets,
  and persists bounded row/column artifacts plus `executionId`, source ids,
  sync ids, provider, and diagnostics. Workspace persistence refuses to record
  success when the artifact list is empty.
- The frontend no longer owns a success timer. It shows running state only
  while the deploy request is active and adopts the server deployment record
  on success; a server error returns the draft to dirty state with the real
  diagnostic.
- Pipeline deep links now give the explicit route resource binding precedence
  over a stale locally restored selection. Browser verification confirmed that
  the requested proof resource opens instead of the previously selected
  pipeline.
- A disposable project resource deployed the live PostgreSQL two-row mirror
  and Windchill DataAdmin seven-row mirror as a full Join on
  `_source_primary_key`. Execution
  `40340a07-2985-472d-b910-3e9818742780` materialized 9 rows and 30 columns as
  `derived_join_preview`, with two source ids and two sync ids. Reloading the
  workspace returned the same execution id and artifact, then the disposable
  resource was deleted.
- Focused API tests pass 18/18 and focused deployment UX tests pass 20/20. API
  and frontend typechecks and both production builds pass; the rebuilt API is
  listening on ports 8790 and 8791.

## 2026-07-14 - Connector execution-port closure

- `DataConnectionConnectorAdapter` no longer exposes flat `planSync`,
  `runSync`, or `writeBackRecords` members. Catalog/read translation remains
  on the adapter, synchronization is exposed through `adapter.sync.plan/run`,
  and governed mutation is exposed through `adapter.writeback.execute`.
- The sync executor is the only platform orchestration layer that dispatches
  the sync runtime port. The writeback proposal/approval service is the only
  platform path that dispatches the writeback runtime port. Architecture checks
  reject restoration of the old flat members.
- After the API production build and restart, the live project PostgreSQL
  source completed a two-row snapshot with one artifact and persisted snapshot
  `sync-snapshot:data-connection-project-demo-3149a44b-source-38bf19cb-0891-4e8d-9e0b-8071f8540db4:1783969754481`.
- The live Windchill DataAdmin Containers sync completed seven rows with one
  artifact and persisted snapshot
  `sync-snapshot:e196fae5-43c5-466c-95a0-4ba07dbc2245`.
- PostgreSQL/registry/sync tests pass 23/23, Windchill connector tests pass
  22/22 including the route-to-object projection, writeback-focused service
  tests pass 7/7, platform runtime projection tests pass 4/4, API typecheck and
  architecture checks pass.

## 2026-07-14 - Connector Agent deployment and dispatch-egress closure

- Connector Agents now have an executable registration lifecycle: deployment
  starts the service boundary, registers its manifest and topology, requires a
  platform-issued lease, heartbeats automatically, and re-registers after a
  rejected lease. Expired leases project as blocked instead of remaining
  visually ready.
- Platform-to-Agent dispatch now evaluates an explicit egress policy both at
  registration and immediately before dispatch. Local Agents are loopback-only;
  LAN services require an allowlisted host and HTTPS unless insecure HTTP is
  explicitly enabled; reverse tunnels remain non-dispatchable until a relay is
  implemented.
- A live local Windchill Agent registered as `ready` at
  `http://127.0.0.1:62231` with connector id `platform.windchill`. Its direct
  egress decision was `allowed / local_loopback`, the platform issued a
  30-second heartbeat lease, and the next heartbeat renewed both the timestamp
  and lease expiry.
- Platform dispatch through that Agent completed the Windchill WRS coverage
  snapshot with 21 entity sets across six domains and no blockers. The
  DataAdmin full-profile attempt correctly failed closed when the live source
  returned HTTP 404 for `DataAdmin/Folders/$count`.
- The proof uncovered and fixed an API/Agent configuration drift: the connector
  service now accepts the same `PLATFORM_WINDCHILL_BASE_URL`, username,
  password, timeout, and page-size aliases used by the platform launcher.
- After proof, the Agent was stopped and marked decommissioned, port 62231 was
  released, and the API was restored to direct mode on 8790/8791. Connector
  tests pass 104/104, focused API Agent/service/route tests pass 56/56,
  Connector Services typecheck and build pass, and the 3,157-file architecture
  boundary check passes.

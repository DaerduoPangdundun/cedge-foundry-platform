# 2026-06-29 Sim Migration Progress

Date: 6-29

This note records the current state of the large sim migration work. The main direction is to move town simulation behavior from UI-side temporary wiring into a backend-summary-driven runtime loop:

- backend rule runners emit stable town metrics and events;
- `simulationApiTownAdapter` materializes those metrics into typed snapshot summaries;
- `apps/sim-sandbox-web/src/runtime` owns scheduler/readiness/action decisions;
- `App.tsx` stays mostly as composition and rendering glue.

The migration is still in progress. This document records the concrete state reached on 6-29, not a completion claim.

## Current Architecture Position

The sim stack is now closer to a three-part loop:

```text
apps/api/src/platform/simulation
  rule runners / metrics / events
    -> apps/sim-sandbox-web/src/runtime/simulationApiTownAdapter.ts
      API metrics to typed TownSimulationSnapshot summaries
        -> apps/sim-sandbox-web/src/runtime/townRunStatus.ts
          readiness checks, next actions, primary scheduler action
            -> apps/sim-sandbox-web/src/App.tsx
              composition, display, button dispatch
```

Important boundary decision:

- The frontend scheduler should not directly understand real-world object ledgers.
- The backend emits abstract simulation facts such as resident coverage, service outcome, policy affordability, lifecycle, facility bottleneck, and run health.
- The frontend runtime consumes those facts as summaries and turns them into sim actions.
- Real object / ontology integration remains outside this loop unless passed through controlled snapshot/materializer or proposal boundaries.

## Backend Summary Surface Added Or Expanded

The backend sim layer now exposes a much heavier town summary surface through metrics and events.

Key backend files:

- `apps/api/src/platform/simulation/rule-runners/town_resource_network_tick_runner.ts`
- `apps/api/src/platform/simulation/rule-runners/town_resident_behavior_tick_output.ts`
- `apps/api/src/platform/simulation/scenario-factories/town_resource_network_scenario_factory.ts`
- `apps/api/src/platform/simulation/simulation_proposal_evidence_service.ts`

Main summary groups now used by the sandbox runtime:

- `town.facility_bottleneck.*`
  Facility constraints, shortage resources, load loss, bottleneck state.
- `town.policy.affordability.*`
  Recommendation count, budget current, budget warning level, total cost, top cost, affordable/unaffordable counts, budget state.
- `town.policy.effects.*`
  Active policy effects, evidence-backed count, missing evidence count.
- `town.policy.lifecycle.*`
  Active policy count, max remaining ticks, priority-scored effects, average priority score, lifecycle state.
- `town.resident.behavior.intent.*`
  Resident behavior intent distribution: high priority, identity review, care seeking, household stabilization, routine work/commute.
- `town.resident.behavior.*`
  Coverage state, covered/missed high-priority counts, coverage rate.
- `town.resident.care_queue.*`
  Resident care queue state, critical count, watch count, resident count.
- `town.resident.care_effectiveness.*`
  Affected targets, improved/worsened targets, stress delta, service-need delta, effectiveness state.
- `town.resident.dossier_queue.*`
  Resident dossier review risk/quiet/active state.
- `town.resident.ontology.*`
  Ontology, district, household, trait linkage readiness.
- `town.resident.identity_continuity.*`
  Retained, entered, exited, moved, phase-changed, identity drift state.
- `town.resident.lifecycle.*`
  Lifecycle event counts and risk state.
- `town.resident.service_outcome.*`
  Demand, served, waiting, capacity, utilization, evidence coverage, queue/overload state.
- `town.resident.policy_effects.*`
  Active resident-facing policy effect count, service count, resident relief count, household income count, broad/active/idle state.
- `town.resident.state_view.*`
  Linked/partial/unlinked identity counts, risk/watch residents, unreviewed identity risk, state-view attention state.
- `town.run_health.*`
  Backend health state, score, blocker/watch counts.

This means the backend is no longer just producing raw ticks. It is now acting as the authoritative summary source for much of the sim scheduler.

## 6-29 Later Pass: Resident Policy Effects Become Ledger Facts

The later 6-29 pass moved one important piece from "frontend can describe an action" toward "backend can persist and replay the effect."

Key backend files:

- `apps/api/src/platform/simulation/rule-runners/town_resident_behavior_tick_output.ts`
- `apps/api/src/platform/simulation/rule-runners/town_resident_behavior_tick_output.test.ts`
- `apps/api/src/platform/simulation/rule-runners/town_resource_network_tick_runner.ts`
- `apps/api/src/platform/simulation/rule-runners/town_resource_network_tick_runner.test.ts`

What changed conceptually:

- Resident policy intents now create `town_policy_effect` state patches.
- Resident-facing policy effects emit lifecycle events:
  - `town.policy.effect_active`
  - `town.policy.effect_cancelled`
  - `town.policy.effect_expired`
- Resident policy effects carry evidence fields, so later UI and history do not need to guess why an effect exists.
- `town.policy.household_income_support` is now treated as a first-class policy effect kind, not only a recommendation label.
- Generic cancellation by active effect id also covers household-income effects.

This matters for the "each resident is different" direction. The system is preparing to track effects against concrete resident, household, cohort, and district targets through the simulation ledger, rather than treating policy as a UI-level slider.

## Policy Effect Summary Merge

The town simulation now has policy effect summaries coming from more than one runner surface. For example, resource-network effects and resident-behavior effects can both produce `town.policy.effects.*` and `town.policy.lifecycle.*` metrics in the same tick.

The 6-29 later pass started moving this merge rule into shared code.

Key files:

- `packages/shared/src/simulation.ts`
- `apps/api/src/platform/simulation/simulation_tick_runner.ts`
- `apps/api/src/platform/simulation/simulation_tick_runner.test.ts`
- `apps/sim-sandbox-web/src/runtime/simulationApiTownAdapter.ts`
- `apps/sim-sandbox-web/src/runtime/simulationApiTownAdapter.test.ts`

New shared API:

- `isSimulationPolicySummaryMetricKey`
- `mergeSimulationPolicySummaryMetrics`

Merge behavior:

- `town.policy.effects.active` sums active effect counts across runner scopes.
- evidence-backed and missing-evidence counts are summed.
- lifecycle priority counts are summed.
- lifecycle average priority is weighted by `priorityScoredCount`.
- remaining ticks and priority scores preserve the highest meaningful pressure.
- evidence and lifecycle states preserve the most severe state.

This is a small but important infrastructure move. Without it, a later city-scale tick would let the "last metric wins" behavior hide part of the policy state.

Current status of this move:

- Shared package source has the merge function.
- Shared package build passed and generated the export into built artifacts.
- Frontend adapter has switched to the shared function.
- API tick runner has switched to the shared function.
- API runtime import resolution is now closed by routing `#shared/simulation` directly through `apps/api/package.json` to `@foundry-platform/shared/simulation`, with `apps/api/tsconfig.json` pointing at `packages/shared/dist/simulation.d.ts`.

This slice is now closed at the contract/import level. API runtime imports and frontend Vite aliases both consume the shared simulation package export directly, so there is no API-local contract wrapper to drift from the shared package surface.

## Adapter And Type Surface

The API adapter maps backend metrics into typed fields on `TownSimulationSnapshot`.

Key frontend runtime files:

- `apps/sim-sandbox-web/src/runtime/simulationApiTownAdapter.ts`
- `apps/sim-sandbox-web/src/runtime/townSimulationTypes.ts`

Snapshot fields currently carrying backend summaries include:

- `facilityBottleneck`
- `policyAffordability`
- `policyEffectEvidence`
- `policyLifecycle`
- `runHealth`
- `residentBehaviorIntent`
- `residentBehaviorCoverage`
- `residentCareQueue`
- `residentCareEffectiveness`
- `residentDossierQueue`
- `residentHouseholdPressure`
- `residentOntologyReadiness`
- `residentIdentityContinuity`
- `residentLifecycle`
- `residentServiceOutcome`
- `residentPolicyEffects`
- `residentStateView`

The adapter still preserves local/draft fallback paths where needed. The target direction is backend-first when an API summary exists, draft/local fallback otherwise.

## Household Income Policy Lever

The frontend adapter now recognizes backend `effectKind: "household_income"` rows as a concrete policy lever.

Key files:

- `apps/sim-sandbox-web/src/runtime/simulationApiTownAdapter.ts`
- `apps/sim-sandbox-web/src/runtime/townPolicyIntent.ts`
- `apps/sim-sandbox-web/src/runtime/townPolicyIntent.test.ts`
- `apps/sim-sandbox-web/src/runtime/townBranchHistoryDetail.ts`
- `apps/sim-sandbox-web/src/runtime/townBranchHistoryDetail.test.ts`

Current behavior:

- Active household-income effects materialize as a `Household income` policy lever.
- The lever carries `activeEffectIds`, including ids like `policy-effect:intent-household-income`.
- Cancel requests include those effect ids in both `effectIds` and `targetObjectIds`.
- Branch history details can show `Policy effects`.
- When a snapshot is present, branch history resolves raw effect ids back to lever labels, for example:
  - `Public services (policy-effect:intent-service)`
  - `Household income (policy-effect:intent-household-income)`

This is important because policy history is now becoming inspectable by effect identity. Later, when one town resident has a different ontology profile, district, household pressure, or work pattern, the action trail can point to the effect that actually touched them or their household.

## Tick Authority Contract

The 6-29 pass also started making the web-game/B-service boundary explicit in the shared tick contract.

Key files:

- `packages/shared/src/simulation.ts`
- `apps/api/src/platform/simulation/platform_simulation.ts`
- `apps/sim-sandbox-web/src/runtime/useTownSimulation.ts`
- `apps/sim-sandbox-web/src/runtime/townSimulationTypes.ts`

New shared authority values:

- `backend_ledger`
  A committed tick returned by the API ledger path. This is the authoritative world state.
- `backend_preview`
  A dry-run tick returned by the API preview path. This is backend-evaluated but not committed.
- `client_projection`
  A local frontend projection used when no API run exists or while showing offline/draft behavior.

Current behavior:

- `SimulationTickResponse` now carries `authority: "backend_ledger"` and `committed: true`.
- `SimulationTickPreviewResponse` now carries `authority: "backend_preview"` and `committed: false`.
- The sandbox frontend keeps local-only previews marked as `client_projection`.
- Backend preview results are marked as `backend_preview` in recommendation/manual-action preview history.
- Branch comparison now ranks same-score `backend_preview` evidence ahead of `client_projection`, and branch history details show readable preview source labels.
- Executed branch history can now carry `commitAuthority`, so committed backend ledger runs and client-only projections stay distinguishable after execution.
- The connection detail shown by the sandbox identifies ledger-backed state as `backend ledger`.

This directly supports the pure-TypeScript web game direction: the browser can project and preview quickly, but the committed world truth remains the backend simulation ledger.

## Runtime Scheduler Migration

The biggest 6-29 movement is that the scheduler is now consuming backend summaries directly in `townRunStatus`.

Key file:

- `apps/sim-sandbox-web/src/runtime/townRunStatus.ts`

`TownRunStatusInput` now accepts backend-derived summaries including:

- `backendRecommendationCount`
- `runHealth`
- `facilityBottleneck`
- `policyAffordability`
- `policyLifecycle`
- `residentBehaviorCoverage`
- `residentCareEffectiveness`
- `residentCareQueue`
- `residentPolicyEffects`
- `residentServiceOutcome`
- `residentStateView`

### Policies Readiness

`Policies` readiness now combines policy affordability and lifecycle:

- `policyAffordability.state === "critical"`
  -> primary action becomes `Buffer inventory`
  -> `manualActionId: "buffer_inventory"`
- `policyAffordability.state === "watch"`
  -> review-only policy budget warning
- `policyLifecycle.state === "expiring"`
  -> primary action becomes `Cancel policies`
  -> `manualActionId: "cancel_policy_effects"`
- active lifecycle with missing evidence
  -> review-only policy evidence warning

This is important because budget and policy-effect lifecycle are now scheduler facts, not only panel text.

### Residents Readiness

`Residents` readiness now combines several backend-derived signals:

- behavior coverage misses;
- resident care queue;
- resident care effectiveness;
- resident state view risk;
- resident policy effect coverage context.

Behavior coverage has been moved into `townRunStatus`:

- missed high-priority care intent
  -> `Run resident relief`
  -> `manualActionId: "resident_relief"`
- missed high-priority identity review intent
  -> `Review resident dossiers`
  -> `manualActionId: "resident_dossier_review"`

`residentPolicyEffects` does not currently change the selected action by itself. It enriches action detail with backend coverage context:

- `idle`: no resident-facing policy effect is active;
- `active`: resident-facing policy coverage exists but is narrow;
- `broad`: multiple resident-facing effect types are active.

This prepares the scheduler for later anti-duplication logic, for example avoiding repeated relief when backend effects already cover the target.

### Services Readiness

`residentServiceOutcome` now drives a `Services` readiness check:

- queued or overloaded service outcome
  -> `Boost services`
  -> `manualActionId: "boost_services"`

### Facilities Readiness

`facilityBottleneck` drives a `Facilities` readiness check:

- bottleneck state watch/critical
  -> `Run bottleneck buffer`
  -> `manualActionId: "buffer_bottleneck"`

### Backend Health Gate

`runHealth` now appears as a backend readiness check. A blocked backend health state closes the automation gate.

## App Layer Cleanup

Key file:

- `apps/sim-sandbox-web/src/App.tsx`

The app now passes backend-derived summaries into `runStatusInput` instead of making as many direct scheduling decisions.

Important cleanup:

- `residentBehaviorCoverage` used to produce a separate App-side primary action override.
- That override has been removed.
- `primaryAction` now comes from `runControlPlan.primaryAction`.
- The old `townResidentBehaviorCoverageAction` module and its test are gone; behavior coverage action selection is now owned by `townRunStatus`.

Remaining App responsibilities:

- building summaries from snapshot and branch history;
- passing them into `buildTownRunControlPlan`;
- rendering panels and buttons;
- dispatching scheduler/manual actions through existing execution hooks.

App is still large and still has too much composition logic, but the direction is now cleaner: decision ownership is moving into runtime modules.

## Manual Action Mapping

Key file:

- `apps/sim-sandbox-web/src/runtime/townManualAction.ts`

The manual action mapper now understands more scheduler text:

- policy lifecycle cancellation -> `cancel_policy_effects`;
- policy budget pressure -> `buffer_inventory`;
- dossier / identity risk -> `resident_dossier_review`;
- resident pressure / resident relief -> `resident_relief`;
- service pressure -> `boost_services`;
- bottleneck -> `buffer_bottleneck`;
- household economy / income stability -> `household_income_support`.

This text mapping is still somewhat heuristic. Long term, scheduler actions should prefer explicit typed action ids over string inference wherever possible.

## Autopilot And Timeline Context

Several runtime modules now consume the richer scheduler and backend summaries:

- `townAutopilotDecision.ts`
  Uses service outcome and resident state view in scoring.
- `townRunTimeline.ts`
  Uses backend resident care effectiveness for resident stress/need deltas when available.
- `townBranchHistory.ts`
  Preserves resident care effectiveness in branch history.
- `townRunOutcome.ts`
  Uses scheduler intent to summarize next action.

This makes the sandbox closer to a run-control loop rather than a pure dashboard.

## Verification Run On 6-29

The following verification commands were run during the 6-29 migration pass:

```powershell
npm.cmd --prefix apps\sim-sandbox-web exec vitest run src\runtime\townRunStatus.test.ts src\runtime\townResidentBehaviorCoverage.test.ts src\runtime\townResidentBehaviorIntent.test.ts
npm.cmd --prefix apps\sim-sandbox-web run typecheck
npm.cmd --prefix apps\sim-sandbox-web exec vitest run src\runtime\townRunStatus.test.ts src\runtime\townSchedulerIntent.test.ts src\runtime\townResidentBehaviorCoverage.test.ts src\runtime\townResidentBehaviorIntent.test.ts src\runtime\townResidentBehaviorCoverageTrend.test.ts src\runtime\townResidentBehaviorCoverageIntensity.test.ts src\runtime\townManualAction.test.ts src\runtime\townAutopilotDecision.test.ts src\runtime\simulationApiTownAdapter.test.ts
npm.cmd --prefix apps\api run typecheck
git diff --check
```

Additional later-pass verification:

```powershell
npm.cmd --prefix packages\shared run build
npm.cmd run node:build
npm.cmd --prefix apps\sim-sandbox-web exec vitest run src\runtime\simulationApiTownAdapter.test.ts
npx.cmd tsx --test src\platform\simulation\rule-runners\town_resource_network_tick_runner.test.ts
npx.cmd tsx --test src\platform\simulation\simulation_tick_runner.test.ts
```

Observed results:

- focused sim runtime tests: 57 passed;
- related sim runtime tests: 103 passed;
- `apps/sim-sandbox-web` typecheck passed;
- `apps/api` typecheck passed;
- `git diff --check` passed with only existing CRLF warnings.
- shared package build passed;
- root node build passed;
- frontend API town adapter focused test passed: 4 passed;
- backend resource-network runner focused test passed: 13 passed;
- backend tick runner focused test now passes after switching `#shared/simulation` to the shared package export.

Known CRLF warnings observed:

- `apps/foundry-web/src/features/pipeline/PipelineBuilderShell.css`
- `apps/foundry-web/src/features/pipeline/canvas/PipelineCanvasGraph.css`
- `apps/foundry-web/src/features/pipeline/transform/TransformEditor.tsx`
- `apps/foundry-web/src/i18n/locales/de-DE/pipeline/preview-output.ts`
- `apps/foundry-web/src/i18n/locales/zh-CN/pipeline.ts`
- `apps/sim-sandbox-web/src/runtime/townRunStatus.test.ts`

These are warnings, not failing whitespace errors.

## Current Risk And Open Work

### 1. App Composition Is Still Heavy

`App.tsx` is still assembling many summaries and manual-action options. The scheduler decisions are moving into runtime, but summary construction and UI dispatch are still concentrated in the app shell.

Next likely work:

- extract run-control input assembly into a runtime helper;
- keep React-specific state and rendering in `App.tsx`;
- test the helper without browser/UI.

### 2. Manual Action Routing Still Uses Some String Inference

`recommendedTownManualActionIdForNextAction` maps text to action ids. This is useful during migration, but it is not the final shape.

Next likely work:

- make readiness checks carry explicit `manualActionId` when possible;
- keep string mapping only for older guard/timeline text.

### 3. Resident Policy Effects Are Context, Not Yet Anti-Duplication Logic

`residentPolicyEffects` now appears in action detail, but it does not yet prevent redundant intervention.

Next likely work:

- if resident relief is already active and broad, downgrade repeated relief to review or dossier-specific action;
- use backend policy effect counts to select relief vs income support more intelligently.

### 4. Backend Summary Coverage Is Broad But Still Town-Specific

The current backend facts are strong for the town simulation scenario, but still scenario-shaped.

Next likely work:

- decide which summaries are generic sim capabilities;
- keep town-specific summaries in town runner modules;
- avoid baking town-specific semantics into `core.simulation` generic contracts.

### 5. Real-World / Ontology Coupling Is Still Intentionally Deferred

The current state does not strongly couple simulation to real-world object ledgers. This is good. The next bridge should be through materialized snapshots or proposals, not direct writes.

### 6. Shared Import Resolution Cleanup

The shared import-resolution issue found during the later pass has been fixed.

Current fix:

- Removed the API-local `simulation_contract.ts` wrapper.
- Updated `apps/api/package.json` so `#shared/simulation` points to `@foundry-platform/shared/simulation` in package runtime mode.
- Updated `apps/api/tsconfig.json` so source tests/typecheck resolve through `packages/shared/dist/simulation.d.ts`.

Verified after the fix:

```powershell
npx.cmd tsx --test src\platform\simulation\simulation_tick_runner.test.ts
npm.cmd --prefix apps\api run typecheck
npm.cmd --prefix apps\sim-sandbox-web exec vitest run src\runtime\simulationApiTownAdapter.test.ts
npm.cmd --prefix apps\sim-sandbox-web run typecheck
git diff --check
```

This was infrastructure cleanup, not a product redesign.

## Practical Meaning

As of 6-29, the system is no longer just a frontend demo with a local action loop. It is becoming a backend-summary-driven simulation control plane:

- backend emits facts;
- adapter materializes facts;
- runtime scheduler chooses actions;
- UI renders and dispatches.

This is the right direction for later town/city simulation because it keeps the accounting ledger, policy effects, resident behavior, service queues, and run health observable and replayable.

It is still not a completed city-scale simulation engine. The current achievement is the foundation for that engine: a growing, typed, test-covered feedback loop between backend simulation facts and frontend runtime decisions.

The most recent 6-29 state is slightly more specific:

- resident-facing policy effects are moving into the backend ledger;
- household-income support is becoming a first-class effect;
- cancellation and branch history can track concrete effect ids;
- policy summary merging is being centralized so frontend and backend do not drift;
- the runtime import-resolution issue for the latest shared merge slice has been fixed through the shared package export;
- tick/preview authority is now explicit: branch history and timeline summaries distinguish backend ledger commits from client projections, and timeline audit raises a commit-authority review when local projections enter executed history.
- backend run records now expose a lightweight `ledger` summary with backend authority, committed tick count, and last committed tick; preview responses can advance the displayed tick without changing the committed ledger count.
- frontend town snapshots now carry structured source authority and committed tick counts; readiness checks pass backend ledger snapshots but warn when the run source is still only a client projection.
- backend ledger summary maintenance is now shared by synchronous service ticks and worker callback commits, so both commit paths update `committedTicks` and `lastCommittedTick` through the same helper.
- API route verification now covers ledger summaries on synchronous tick and worker callback readback; `#shared/projects` resolves through the shared package export so route tests use the same project constants as package runtime.
- B-side foundry-web minimal closed-loop summaries now surface backend ledger authority, committed tick count, last committed tick, and tick authority when the API response carries them, while keeping older planning fixtures compatible.
- B-side closed-loop receipts now diff the ledger-related `resultSummary` evidence fields (`ledgerAuthority`, `tickAuthority`, `committedTickCount`, `lastCommittedTick`) without comparing the entire result payload; authority drift is treated as warning-level audit evidence, while committed tick count movement is tracked as informational evidence.
- B-side planning reports and closed-loop gate reports now persist and validate `summaryChangeCount`, so ledger evidence drift remains visible after copied-report ingestion, report audit, gate evaluation, and archived gate-report validation.
- B-side closed-loop proof bundles now lift `summaryChangeCount` into the top-level proof summary and include it in proof-bundle diffing, so review/report layers can distinguish ledger evidence drift from generic counter or gate drift.
- The sim-sandbox run-control plan now treats a backend ledger with zero committed ticks as a watch state and promotes `Commit first tick` as the primary action, keeping autopilot closed until the run has at least one replayable committed tick.
- The sim-sandbox autopilot decision now blocks explicit client projections and backend ledgers with zero committed ticks before scoring branches, so automatic branch execution requires a replayable backend ledger state rather than only an API-mode run id.
- Both sim-sandbox and foundry-web committed tick clients now enforce runtime response authority: committed tick endpoints must return `backend_ledger` with `committed: true`, and sim-sandbox preview ticks must return `backend_preview` with `committed: false`, preventing preview/commit response mixups from entering game automation or B-side closed-loop reports.
- The committed/preview tick authority checks now live in the shared simulation contract and are reused by both frontend clients. A follow-up runtime fix added the missing foundry-web Vite alias for `#shared/simulation`; this matters because type-only imports passed TypeScript before, but value imports must also be proven through Vite build resolution. The verified rule is now: shared simulation contract changes that add runtime imports need both typecheck and Vite/build evidence, not only TypeScript evidence.
- The API `#shared/simulation` import now resolves directly to `@foundry-platform/shared/simulation`, including the shared committed/preview tick guards as runtime values, not only types. This keeps backend package-runtime imports aligned with the frontend clients and avoids a later split where API code cannot reuse the same authority checks. The shared package was rebuilt after the contract change, and API typecheck verifies both guard functions are present through the package export.
- Ledger read responses now have the same lightweight runtime contract treatment: shared exports guards for `simulation_events`, `simulation_metrics`, and `simulation_state` responses, API runtime imports them from the shared package export, foundry-web ledger reads reject mismatched response kinds, and sim-sandbox snapshot loading rejects mismatched state/metrics/events payloads before they can become town world state. This is intentionally shallow validation (`kind` plus core array field), but it closes the most important drift path where a frontend could accidentally treat the wrong backend ledger payload as authoritative simulation state.
- Simulation control-plane responses now follow the same pattern. Shared guards cover capabilities, scenario list/detail, and run list/detail responses; API runtime imports those guards from `@foundry-platform/shared/simulation`; foundry-web capabilities/discovery clients reject mismatched response kinds; and sim-sandbox snapshot loading rejects a non-`simulation_run` response before projecting ledger state. This keeps B-side closed-loop loading and game snapshot loading aligned around the same backend control-plane contract.
- Derived read surfaces are now guarded as well: shared runtime guards cover metric rollups, proposal evidence bundles, and spatial region membership responses; foundry-web rollup/proposal/spatial clients reject mismatched response kinds before those derived reads can influence closed-loop planning; and API runtime imports the guards from the shared package export. Verification note: rebuild `packages/shared` before API typecheck when shared simulation runtime values change, because API package imports consume the built shared dist.
- Worker query surfaces have started moving into the shared simulation contract too. Shared now owns worker job/result/replay query response types and lightweight guards, API runtime imports those guards from the shared package export, and the foundry-web worker query client reuses the shared types while preserving its existing local export surface for downstream imports. This keeps asynchronous backend worker evidence from being accepted by B-side closed-loop flows when the response kind does not match the requested worker surface.
- Worker write surfaces are now aligned with the same shared-contract direction. Shared owns enqueue, claim, and callback response types plus runtime guards; API enqueue, claim, callback runtime/route interfaces now return those shared response types; and callback coverage reflects both route-adapter placeholder responses and real service outcomes (`committed`, `recorded`, `replayed`). Verified with shared build/typecheck/tests, API typecheck, worker route/runtime closed-loop tests, direct API package-export runtime import, and foundry-web Vite build.
- The sim-sandbox API client can now fetch backend worker evidence without folding it into the normal ledger snapshot. `fetchSimulationWorkerEvidenceSnapshot(...)` reads scoped worker jobs and optional tick result evidence through the same shared runtime guards used by foundry-web, so the game/sandbox side has a clean read-only entry point for asynchronous worker outcomes before UI or autopilot behavior starts depending on them. Verified with sim-sandbox client tests, sim-sandbox typecheck/build, foundry-web worker query tests, shared typecheck, and API typecheck.
- Worker evidence is now consumed by the sim-sandbox runtime status path. `useTownSimulation` fetches worker evidence after successful API ledger refresh/bootstrap/advance, degrades evidence fetch failures to an empty evidence snapshot instead of breaking the ledger poll, and `App` passes a compact worker summary into the run-control readiness model. The readiness list now includes a `Workers` check, so the sandbox can distinguish a live backend ledger with no async worker result evidence from a run that has committed worker results available for review or future autopilot decisions.
- The B-side foundry-web client surface now has a worker write client next to the worker query client. `simulationWorkerWriteClient` exposes enqueue, claim, and callback POST helpers, applies worker lease owner/token headers for claim/callback flows, and validates all write responses with the shared worker write guards. This means B-side tools can now drive the same backend worker closed loop they already inspect, instead of relying on backend-only tests for enqueue/claim/callback coverage.
- The B-side minimal closed-loop client now can orchestrate worker writes as part of the same run proof path: after scenario/run/tick creation it can enqueue a worker job, claim it with lease headers, submit a callback result, and then read back worker jobs/tick results through the guarded query surface. This is the first frontend-side proof that the worker queue is not only inspectable but also drivable from a typed closed-loop flow.
- Worker writes now reach the B-side system-draft layer as well. `SimulationMinimalClosedLoopDraft` and `SimulationSystemDraft` both carry `workerWrite`, the system-draft adapter preserves it, and the Pipeline table-extraction fixture now exercises enqueue, claim, callback, worker job readback, and tick-result readback in one fixture-level closed loop. The fixture harness also emits committed backend-ledger tick responses, so these smoke runs now follow the same tick-authority contract as the real client.
- Worker writes are now visible in the B-side reporting and fixture-evaluation layer. Minimal closed-loop summaries expose `workerWriteStepCount` and `workerCallbackCommitCount`; fixture preview/evaluation totals expose worker-write fixture and step counts; and maturity classification treats worker writes as an async-ready capability signal. This keeps the planning/report/proof layers from flattening worker writes into generic mutating steps.
- Worker-write evidence now flows into closed-loop receipt diffing. Receipt comparisons track `resultSummary.workerWriteStepCount` and `resultSummary.workerCallbackCommitCount` alongside ledger authority/count evidence, so audit view models, report gates, proof summaries, and proof-bundle diffs can observe worker write drift through the existing `summaryChangeCount` path.
- Worker-write HTTP request bodies are now shared across API and foundry-web without making backend runtime state part of the shared contract. Shared owns the enqueue and claim request body types; foundry-web worker-write clients reuse them; API claim normalization aliases the shared claim body; and API enqueue route/runtime handlers pass the request body under `body` while keeping run lookup and service-level `run` context backend-local. The shared package was rebuilt so API typecheck sees the new dist types, and the Vite dev server was probed directly for the worker-write client module to confirm runtime import resolution still works.
- Worker lease headers are now shared runtime constants rather than duplicated string literals. Shared exports `SIMULATION_WORKER_OWNER_HEADER`, `SIMULATION_WORKER_TOKEN_HEADER`, and the lease-header shape; foundry-web uses them when sending claim/callback headers; and API routes use the same constants when deriving claim fallback worker ids and callback lease validation input. This keeps the worker write protocol aligned across the B-side client and backend route boundary.
- Worker write paths are now shared too. Shared owns the enqueue, claim, and callback route templates plus URL builders; API route matchers consume the shared route templates; and foundry-web worker-write client path helpers delegate to the shared builders. This turns worker write routing into an explicit shared protocol instead of parallel string construction in the backend and B-side client.
- Worker query paths have now moved into the same shared protocol layer. Shared owns job list/detail, job-result list, tick-result list, result detail, and output-replay route templates plus URL builders and query-shape types; API worker query route matchers consume the shared templates; and foundry-web worker-query client helpers delegate to the shared builders while preserving their existing export surface. This aligns asynchronous worker evidence reads with the same shared-contract approach already used for worker writes, headers, and response guards.
- Core simulation HTTP paths have started moving into the same shared contract layer. Shared now owns scenario list/detail, scenario run list, run detail, committed tick, tick preview, and town bootstrap route templates/builders; API simulation routes consume the shared templates; foundry-web discovery/ledger clients delegate their existing path helpers to shared builders; and sim-sandbox consumes the same builders for town bootstrap, run detail, committed tick, tick preview, worker jobs, and worker tick results.
- The sim-sandbox API path normalizer now accepts shared absolute `/api/...` builders and preserves existing query parameters before adding scope query values. This fixed the concrete `/api/api/...` regression caught by `simulationApiClient.test.ts` after moving shared paths into the sandbox client.
- Current focused verification after the core-path migration: `npm.cmd --prefix packages\shared run build`, `npx.cmd tsx --test apps/api/src/routes/simulation.test.ts`, focused foundry-web simulation client tests, focused sim-sandbox API client tests, `npm.cmd --prefix apps\api run typecheck`, `npm.cmd --prefix apps\sim-sandbox-web run typecheck`, `npm.cmd --prefix apps\sim-sandbox-web run build`, `npm.cmd --prefix apps\foundry-web run build`, direct API package-export runtime import, and Vite module probes for the foundry-web simulation clients all passed.

## Ontology And Sim Design Position

The current design should be understood as ontology-defined entities plus simulation-owned time evolution, not as one mixed system.

- The ontology layer should define what a town resident, household, district, facility, service, policy, resource, or relation means. It gives stable identity, typed attributes, relation shape, and interpretation boundaries.
- The sim layer should decide what happens over ticks: state patches, metrics, events, policy effects, worker jobs, previews, commits, branch history, and replayable evidence.
- The real-world layer should remain outside the inner loop until data is materialized into snapshots, proposals, or controlled evidence bundles. It should not be directly coupled to each tick runner.
- The frontend game/sandbox should render, preview, and dispatch, but should not become the source of truth for committed world state.

This means the "ledger" is more than a plain accounting book, but it is not the whole theory either. It is the replayable record of sim decisions and state transitions. The ontology supplies meaning; the sim kernel supplies dynamics; the ledger supplies auditability and replay. That separation is what keeps the system usable both as a B-side workflow surface and as a later game/sandbox engine foundation.

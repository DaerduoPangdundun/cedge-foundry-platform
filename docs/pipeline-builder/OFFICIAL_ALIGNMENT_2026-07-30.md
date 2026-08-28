# Pipeline Builder official-alignment baseline

Date: 2026-07-30

This is a bounded implementation audit, not a claim of full Palantir product parity.
The score separates implemented product behavior from capabilities that are
currently usable in the local runtime.

## Baseline

- Code capability coverage: **71%**
- Current runtime availability: **42%**
- Weighted production readiness: **58%**

The percentages use the weighted capability matrix below. A capability receives
full credit only when its UI, API contract, persistence, governance, and focused
tests are present. Runtime availability additionally requires its current
dependency and configured source to be healthy.

| Capability area | Weight | Code | Runtime | Current evidence / gap |
| --- | ---: | ---: | ---: | --- |
| Add existing Foundry data | 10 | 90% | 85% | Dataset selection and Data Connection graph inputs exist. |
| Configure a simple source | 10 | 45% | 25% | Data Connection supports source creation; Builder still redirects for most configuration. |
| Explore source and create batch sync | 10 | 55% | 25% | Sync discovery/run contracts exist; Builder does not yet complete the whole create-sync loop inline. |
| Graph lineage and source identity | 10 | 85% | 70% | Project-scoped graphs exist. Catalog template, configured source, runnable sync, and materialized output are now explicit operational states. |
| Transform authoring and type checks | 15 | 82% | 75% | Local transforms, joins, model inference, checks, and previews exist; the transform catalog is not full parity. |
| Preview and sampling | 10 | 82% | 65% | Node/output preview and sampling strategies exist; some connector previews depend on unavailable runtimes. |
| Output configuration and materialization | 10 | 78% | 60% | Governed outputs and mirror active-view evidence exist. Historical materialization is now kept available when refresh is blocked. |
| Build, deploy, and path pruning | 10 | 68% | 45% | Build/deploy controls and output selection exist; full remote execution parity remains incomplete. |
| Version control and protected branches | 8 | 72% | 55% | Branches, revisions, merge, and persisted workspaces exist; protection/governance is not complete parity. |
| Schedules, retries, and operations | 7 | 55% | 20% | Schedules and run records exist; current Windchill connector/VM health blocks live refresh. |

## Official behavior used as the comparison boundary

- [Pipeline Builder overview](https://www.palantir.com/docs/foundry/pipeline-builder/overview):
  input, transform, preview, output, build/deploy, type safety, checks, and path pruning.
- [Add datasets and sources](https://www.palantir.com/docs/foundry/pipeline-builder/datasets-sources):
  import existing sources, configure simple sources, explore sources, and create
  batch syncs in Builder; advanced source and schedule work may open Data Connection.
- [Preview a pipeline](https://www.palantir.com/docs/foundry/pipeline-builder/outputs-preview-pipeline):
  preview is distinct from materializing or deploying outputs.
- [Deliver a pipeline](https://www.palantir.com/docs/foundry/pipeline-builder/outputs-deliver-pipeline):
  build and deploy are separate lifecycle actions.
- [Schedules](https://www.palantir.com/docs/foundry/pipeline-builder/schedules-overview):
  schedules operate on deployed pipeline outputs and dependency-aware builds.
- [Data Connection overview](https://www.palantir.com/docs/foundry/data-connection/overview):
  source health, retries, monitoring, raw ingestion, and governed outbound connections.

## P0 semantic rule

Pipeline Builder must not collapse these states:

1. **Connector catalog template**: discoverable contract; not proof of a configured connection.
2. **Project-configured source**: project-owned endpoint and credential boundary.
3. **Runnable sync**: configured source, healthy runtime, ready contract, and no blockers.
4. **Materialized output**: persisted rows from a prior successful run, which may
   remain readable even when its refresh path is currently blocked.

When a project has exactly one configured source matching a selected catalog
template, the Data Connection handoff resolves to that configured source and its
projected sync. Ambiguous matches fail closed and retain the catalog template
instead of guessing.

## Next implementation slice

1. Add simple source configuration within the Builder data picker.
2. Add source exploration and batch-sync creation without leaving Builder.
3. Surface connection test, sync blockers, last successful run, and next action
   in the selected-node details.
4. Verify build/deploy/schedule semantics against a healthy live connector.

## Verification update — 2026-08-02

The implementation has moved beyond the original next-slice baseline, but the
scores above remain historical until a controlled source-create/discovery smoke
run is completed. Current evidence is:

- The Builder data picker now contains the governed simple-source form and the
  source-exploration/batch-sync path. The form is fail-closed: only source types
  with both `creationAvailability: wizard` and
  `runtimeAvailability: executable` are offered.
- A real browser check against the Windchill registry switched from MATLAB to
  `PTC Windchill WRS/OData`, rendered the Windchill endpoint, WRS root, domain,
  incremental, and credential fields, and stayed out of the frontend error
  state. This also fixed the previous null `event.currentTarget` crash.
- Selected sync details show connection evidence, the latest committed mirror
  checkpoint, blockers, and the next Data Connection action. The live graph
  still resolves 85 active mirror rows.
- The schedule panel now states that a successful deployment is required and
  disables schedule creation when no successfully deployed output is available.
  The API already rejects schedule targets that are not successful deployment
  artifacts.

Focused regression evidence for this update: Web tests 10/10, API pipeline and
schedule tests 36/36, Web and API typechecks passed. The remaining runtime gap
is a controlled, temporary source-create → explore → batch-sync → cleanup smoke
against a healthy connector; no persistent test source was left behind here.

### Remaining implementation slice

1. Execute and record the temporary source/discovery smoke with cleanup.
2. Verify build, deploy, and schedule execution—not only their fail-closed
   gates—against a healthy live connector and a successfully deployed output.

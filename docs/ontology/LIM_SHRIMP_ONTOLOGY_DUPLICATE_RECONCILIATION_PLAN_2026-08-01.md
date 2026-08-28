# Lim Shrimp ontology duplicate reconciliation plan

Status: governed proposal and continuity candidate prepared; not published.

## Decision

Keep the `data-pipeline`-scoped definitions as the runtime canonical definitions. They are the definitions that carry the deployed dataset bindings, output lineage, and deployment versions. Remove only the ten project-level blueprint definitions after a link-preserving migration is proven.

## Live evidence

- The live ontology health endpoint reports 30 open observations, 20 blocking errors, and 10 warnings. The errors are the duplicate semantic/API definitions for the ten operational object types.
- The ten pipeline definitions resolve to the deployed datasets and the Object API records resolve to those pipeline instances: 40 records total, 65 existing links, and no project-level source instance appears in the record provenance.
- Project-scope deletion preflight reports 40 object records and 11 related links. Pipeline-scope preflight reports zero object records but the same 11 related links. The counts prove that the current deletion helper is scope-aware for records but would still remove the related link definitions.
- The project-scope deletion preflight is otherwise publishable, but validation identifies ten breaking changes, each allowing only `drop_all_edits`. This cannot be assumed safe merely because the current records are pipeline-sourced.

## Governed draft

Draft `5287b42e-f2bd-4380-abeb-493e57d04a27` was created through `/api/foundry-config/drafts/ontology-resources/delete` as a non-published proposal. It selects only the ten project-level object type IDs and no action types. Validation correctly remains blocked on an explicit schema-migration plan for the ten deletion changes. No object records, links, or datasets were deleted.

## Required next step

The 11-link catalog and one unified link-preserving candidate have now been built and validated. Before any publication or deletion approval:

1. Inspect the candidate projection plan and confirm that all 11 links resolve to the surviving pipeline-canonical object definitions, without creating a mixed-scope graph.
2. Prove the 40 object records and 65 links still resolve from the pipeline datasets after the candidate projection.
3. Only then decide whether the ten `drop_all_edits` instructions are acceptable. If not, reject this deletion proposal and retain the duplicate definitions until the platform supports a non-destructive supersede/visibility operation.
4. Publish only through draft validation, review, resource approval, publish, and a fresh Object Index rebuild.

This plan deliberately does not authorize direct SQL cleanup, direct registry mutation, or destructive object-record archival.

The exact live 11-link snapshot is preserved in [lim-shrimp-operational-link-catalog-2026-08-01.json](./lim-shrimp-operational-link-catalog-2026-08-01.json) so a future candidate can be compared field-for-field before publication.

## Link re-home pilot and unified continuity candidate

The first single-link pilot, `culture-unit-farm`, was accepted and validated as draft `96b058d1-0348-4164-8d23-1207d92ddeef`, but it was rejected after inspection. Its route-level `no_change` result did not prove that the published ontology projection would contain the link: the payload was a top-level link object rather than the unified `payload.links[]` projection shape. The rejection is recorded on the draft and caused no live definition change.

The correct all-links candidate is draft `c8690201-edb5-4af6-9741-9c667e7f8c8f`. It uses one `kind: ontology` payload with all 11 operational links and 11 server-authoritative change-impact snapshots, scoped to the surviving data-pipeline resource. Validation returned `ok=true`, zero errors, zero breaking changes, and 49 warnings. It remains `validated` and unpublished; this is a continuity-candidate validation, not proof of a live projection. A publish would still require review, distinct administrator approval, a fresh Object Index rebuild, and post-publish verification of all 40 records and 65 links.

# AIP Logic execution, history, and Ontology alignment

Date: 2026-08-23

## Decision

Execution mutation mode and execution identity scope are independent contracts:

- `execution.defaultMode` / `allowedModes` govern read-only, proposal, or governed execution behavior.
- `execution.scope` declares both the execution authorization boundary and who may
  read run/eval history.
- Missing `execution.scope` is interpreted as `user_scoped`.
- Only an explicit `project_scoped` value plus a persisted project execution-principal
  audit may make another project member's history visible.
- `project_scoped` definitions require both a project and resource binding.
- A project-scoped run requires a live, server-issued project credential bound to the
  project, execution principal, and the current active project resource import set.
  Public requests cannot provide this credential. The route issuer uses the
  verified user only to authorize minting and never copies user roles, groups,
  permissions, markings, or classifications into the project principal.
- Deployed project-scoped Functions receive a five-minute HMAC-signed runtime token
  bound to the tenant, Function, run, project, and synthetic project principal. The
  project token has no generic Platform API scopes or user permissions. Broker callbacks
  re-read the current Function binding, project membership, active project, and active
  import set before using the project Object access request; revocation therefore takes
  effect before the next callback instead of waiting for token expiry.
- The deployed runtime's governed Ontology broker supports bounded object queries,
  aggregations, and link traversal. Object and property identifiers must be present in
  the immutable build import manifest, query responses are capped at 100 records, and
  traversal direction must match the imported link endpoints. TypeScript async Object
  reads and Python object queries use this broker instead of a generic user-token API.

Security scope is authoritative policy data, not a tag. Publishing removes legacy
`security:*` tags and writes the explicit execution policy.

Ontology references are also authoritative contracts rather than editor strings:

- Query objects configuration is selected from the project-scoped Ontology registry.
- Function publication imports every typed input/output, query object type, and
  Search Around link used by the definition.
- Draft publication and execution validate imported object types, implemented links,
  link direction, query properties, filters, aggregation properties, and publication
  bindings against the current project registry.
- Public run requests carry Ontology object identity only. The API replaces those
  identities with current records read through the server-verified user principal,
  project scope, datasource proof, and object-security policy before any block runs.
- `readPolicy: service` fails validation until a dedicated project runtime principal
  is attached. It is not silently executed as the current user.
- Object edits remain proposals applied through Actions; Logic does not mutate the
  Ontology object service directly.

Evaluation Suites may now combine multiple governed ObjectSet case sources with manual
cases:

- Each source has a stable suite-local ID. The persisted suite stores its object type, filter, row limit, and Function-input
  mappings; it does not store materialized Ontology records.
- Each run queries the current project ObjectSet using the verified execution principal:
  the initiating user for user scope and the server-owned project principal for project
  scope. Object mappings carry identity only and are rehydrated immediately before
  Function execution.
- Property mappings use the current authorized/redacted row. A mapped redacted property
  fails closed instead of becoming a hidden fixture value.
- Linked-object mappings traverse only Function-imported, currently implemented Ontology
  links in the configured direction. They can project a linked object identity, linked
  ObjectSet identities, one linked property, or a bounded list of linked properties.
- The current project registry is authoritative for link endpoints and target properties;
  stale suite mappings fail before the source query or Function execution begins.
- Run history records every source ID, object type, generated-case count, and
  `current_authorized_records` resolution mode, including sources that resolve to zero rows.
- Generated case IDs include the source ID, so overlapping ObjectSets can intentionally
  select the same object without colliding. Manual cases plus all declared source limits
  remain bounded to 50 cases per suite; at most 20 ObjectSet sources may be configured.
- Legacy persisted single-source suites are normalized on read; new API writes and Agent
  Studio use only the plural source contract.
- Evaluation execution is simulation-only. `dryRun: false` is rejected, so an
  Evaluation Suite cannot commit Ontology edits.
- Every case iteration receives a new in-memory Ontology transaction. A Function's
  versioned `ontologyEditPlan` is parsed, checked against its declared object/link
  imports, validated against current authorized endpoint objects, and applied
  atomically to that transaction or rejected as a whole.
- Created, updated, deleted, and linked objects are visible through the transaction's
  query, aggregation, direct-get, and traversal view after the producing Function
  completes. The durable Object and Action services expose no write path to this view.
- Run audit records the transaction identifier, edit counts, and the explicit
  `discarded` persistence result; transactions are never shared between cases or
  iterations.
- A suite may bind same-project, published evaluator Functions. Evaluators must allow
  read-only execution, have no Action bindings, and map every required input explicitly
  from tested inputs, tested outputs, or a static JSON value.
- Evaluators execute only after the tested Function and its edit plan complete, so their
  direct reads, searches, Search Around traversals, and aggregations use the simulated
  Ontology view. They cannot stage a second edit plan. Boolean and finite numeric outputs
  are supported directly; one object/struct output may be split into multiple metrics by
  explicit paths.
- Boolean objectives compare exact values. Numeric objectives support equality with an
  optional tolerance and ordered threshold operators. Runtime type mismatches and stale
  evaluator bindings fail the case closed and are written to the result Dataset.
- Manual cases can persist a case-local JSON object of expected values. Custom evaluator
  inputs may resolve an explicit path from tested input, tested output, the current
  case's expected values, or a static JSON value. Expected values are copied into the
  immutable eval run record and result Dataset rows for actual-versus-expected analysis.
- Every ObjectSet source may also map current objects, properties, linked objects or
  ObjectSets, linked properties, and static JSON values into named expected-value
  columns. Input and expected projections share the same initiating-user authorization,
  redaction checks, current Ontology link validation, and traversal cache. The suite
  stores mapping definitions only; expected values are materialized afresh for each run.

Project-scoped Evaluation Suites may also bind one active Dataset in the same project:

- Suite update validates the Dataset against current Project state and rejects the
  binding for user-scoped Functions.
- The project runtime credential must include the Dataset in its active import set.
- After the run history commits, a registered, resource-bounded service identity appends
  one JSONL row per case iteration, including inputs, outputs, evaluator values/results,
  execution metadata, and errors. A zero-case blocked run still emits a run-level row.
- The API returns the committed file name, row count, schema version, and Dataset Kernel
  transaction ID; a Dataset write failure is not returned as a successful projection.

Use LLM blocks now own versioned model parameters independently of the governed model
registration:

- Temperature, maximum output tokens, and reasoning mode are optional block fields.
  Omitted values inherit the selected model registration; overrides never mutate that
  registration or affect another Function/block.
- Publication rejects parameters on non-LLM blocks, temperatures outside 0-2,
  non-integral or unbounded token limits, and unknown reasoning modes.
- Builder save/restore, immutable Function definitions, the runtime provider request,
  and token-limit audit all use the same block configuration.

Evaluation experiments now execute a server-owned bounded grid search over Function
inputs:

- An experiment names one to five Function inputs and provides unique JSON candidate
  values. Parameters are ordered by the published Function signature, not request-object
  insertion order, so the combination preview and execution order are deterministic.
- The grid is limited to 25 combinations and 500 total case iterations. Unknown inputs,
  duplicate candidates, non-JSON values, and oversized work fail before any Function is
  executed or run history is written.
- Every combination overrides the corresponding inputs on all selected manual and
  current-authorized ObjectSet cases, then creates an independent Eval Run with a shared
  experiment ID, concrete parameters, and combination index/count.
- All Function/Eval history for the experiment is committed in one PostgreSQL history
  batch. A bound results Dataset receives one JSONL file containing every combination.
  The ordinary response fields continue to expose the last run, matching the AIP Logic
  most-recent-run view, while the experiment response includes all run summaries.

Evaluation Suites now support a configured built-in Exact Match evaluator without an
additional evaluator Function:

- The suite persists a stable evaluator binding and Boolean metric ID separately from
  the built-in evaluator catalog entry.
- `actual` resolves an explicit tested Function input or output path. `expected`
  resolves an explicit per-case/ObjectSet expected-value column or a static JSON value.
- Missing paths fail the case closed and are audited as evaluator-resolution errors;
  they never compare as an implicit `undefined` value.
- JSON arrays compare in order and object fields compare independent of key order.
  Ontology objects compare by object type and object ID, so a current hydrated record
  can match an identity-only expected value without persisting governed properties.
- Agent Studio authors the mapping directly, preserves it across suite updates, and
  writes the Boolean metric through the ordinary Eval Run and result Dataset contracts.

Evaluation Suites also support the Ontology-specific Object Set Contains evaluator:

- `actual` must resolve to one typed Ontology object input or output. Suite validation
  rejects primitive and generic JSON roots before the configuration is persisted.
- `expected` resolves a current ObjectSet/linked ObjectSet expected-value column or a
  static array of identity-only `{ objectTypeId, objectId }` references.
- Membership compares governed object identity only. Hydrated properties are neither
  required nor copied into evaluator configuration or result history.
- A malformed actual object or target set fails closed with a typed evaluator problem;
  it is not reported as a valid negative membership result.

Evaluation Suites also expose a type-specific Exact Object Match evaluator:

- `actual` must be a declared Ontology `object` input or output; generic JSON roots are
  rejected before Suite persistence.
- Static expected values contain only `{ objectTypeId, objectId }`. Runtime hydrated
  records compare by that identity, so governed/redacted properties never enter the
  evaluator binding, run metric, or result Dataset.
- Missing or malformed identities fail closed as a typed evaluator error. Different
  valid identities produce a valid `false` result rather than a configuration error.

Evaluation Suites also support the Ontology-specific Object Set Size Range evaluator:

- `actual` must resolve to a typed `object_set` Function input or output. Runtime values
  must be a duplicate-free array of valid Ontology object identities.
- `expected` is an inclusive `{ min?, max? }` range with at least one bound. Bounds are
  non-negative integers and `min` cannot exceed `max`.
- ObjectSet-backed cases may provide the range only through a validated static
  expected-value mapping; arbitrary object properties are not interpreted as ranges.
- Invalid ranges, duplicate identities, and non-ObjectSet arrays fail closed with a
  typed evaluator problem instead of producing a misleading size result.

Evaluation Suites also support the type-specific Exact String Match evaluator:

- Both actual and expected runtime values must be strings; numeric coercion and generic
  JSON comparison are intentionally rejected.
- Matching is case-sensitive and preserves surrounding whitespace by default. Authors
  may explicitly enable case folding and/or trimming of surrounding whitespace, and the
  selected options are persisted with the suite binding.
- Agent Studio selects only string Function inputs/outputs for the actual mapping and
  exposes both matching options directly. Runtime type mismatches fail closed with a
  typed evaluator problem.

Evaluation Suites also support Palantir-aligned type-specific Boolean, numeric, and
array exact-match evaluators plus String Length:

- Exact Boolean and Exact Numeric accept only their declared scalar Function types;
  numeric runtime values must be finite. Neither evaluator coerces strings or generic
  JSON values into the requested type.
- Exact Boolean Array, Exact String Array, and Exact Numeric Array require an
  `array`/`list` parameter with the matching declared element type. They compare in
  order by default. Authors may explicitly enable order-independent multiset matching,
  which preserves duplicate counts rather than collapsing values to a set.
- Exact String Array also exposes the same explicit case-folding and surrounding-
  whitespace options as Exact String Match. Defaults remain strict.
- String Length accepts only a string actual value and an inclusive non-negative safe-
  integer `{ min?, max? }` range. Length counts Unicode code points, so a surrogate-pair
  emoji counts as one character. Invalid arrays, elements, options, or ranges fail
  closed and emit an audited evaluator problem.
- Keyword Checker accepts a bounded string plus a non-empty array of at most 100 literal
  keywords, each capped at 256 characters. Every keyword must be present; matching is
  deliberately case-sensitive and substring-based because Palantir's public contract
  documents presence checking but does not publish additional any/all, case, or word-
  boundary options. This explicit minimal behavior avoids inventing hidden semantics.
- Levenshtein Distance emits a numeric metric over Unicode code points. Inputs are
  limited to 4,096 code points each and four million dynamic-programming cells, with a
  two-row memory implementation; oversized work fails closed rather than creating an
  unbounded CPU/memory path. Agent Studio defaults its numeric objective to distance
  `<= 0`, while authors can configure the ordinary numeric threshold operators. The
  numeric value persists in Eval history and the result Dataset separately from the
  Boolean objective result.

Evaluation Suites also support the type-specific Regex Match evaluator:

- `actual` must resolve from a string Function input or output and `expected` must
  resolve to a regular-expression string. Matching uses Unicode regular-expression
  semantics and does not invent implicit flags.
- Static patterns are validated before a Suite is persisted. Patterns resolved from a
  current test-case/ObjectSet expected column are validated again for every iteration.
- Patterns are capped at 500 characters, actual values at 100,000 characters, and
  `safe-regex2` rejects nested or excessive repetition that could cause catastrophic
  backtracking. Invalid, unsafe, oversized, or non-string values fail closed with an
  audited evaluator problem.
- Agent Studio selects only string Function inputs/outputs and authors the expected
  pattern through the ordinary expected-column or static JSON mapping.

Evaluation Suites also support Integer Range and Floating-point Range evaluators:

- Integer Range accepts only `integer`, `long`, or `short` Function parameters and
  safe-integer runtime values. Floating-point Range accepts every declared numeric
  Function type but rejects `NaN` and infinities.
- Both use an inclusive `{ min?, max? }` contract with at least one finite bound and
  reject inverted ranges or unknown keys. Integer bounds must also be safe integers.
- Static ranges are validated before Suite persistence. ObjectSet-backed expected
  columns must be explicit static range mappings; arbitrary governed properties are not
  reinterpreted as range objects. Manual expected columns are checked at run time.
- Agent Studio selects a compatible numeric input/output and authors ranges through the
  same expected-column/static JSON mapping. Invalid values fail closed and persist an
  audited evaluator problem.

Evaluation Suites also support the type-specific Temporal Range evaluator:

- `actual` must resolve from a declared `date` or `timestamp` Function input/output.
  Date values use strict `YYYY-MM-DD`; Timestamp values use RFC 3339 date-times with an
  explicit `Z` or numeric offset. Invalid calendar dates and implicit local time zones
  are rejected.
- `expected` is an inclusive `{ min?, max? }` range with at least one bound. Both bounds
  must use the same temporal type as the actual mapping, and `min` cannot exceed `max`.
- Static ranges are validated before Suite persistence. ObjectSet-backed expected
  columns must be explicit static temporal ranges; manual expected columns are validated
  for every iteration. Type mismatches and invalid ranges fail closed and are audited.
- Agent Studio selects only Date/Timestamp parameters and initializes a type-correct
  range when an author switches between Date and Timestamp mappings.

## Palantir comparison

The implementation aligns this batch with Palantir's documented distinction between
user-scoped and project-scoped execution, including the different execution-log
visibility rules:

- [AIP Logic core concepts](https://www.palantir.com/docs/foundry/logic/core-concepts)
- [Execution mode settings](https://www.palantir.com/docs/foundry/logic/execution-mode-settings)
- [Getting started and run history](https://www.palantir.com/docs/foundry/logic/getting-started)
- [Function types and Ontology objects](https://www.palantir.com/docs/foundry/functions/types-reference)
- [Objects and links API](https://www.palantir.com/docs/foundry/functions/api-objects-links)
- [Ontology edits from Functions](https://www.palantir.com/docs/foundry/functions/api-ontology-edits)
- [Function-backed Actions](https://www.palantir.com/docs/foundry/action-types/function-actions-getting-started)
- [Create an AIP Evaluation Suite](https://www.palantir.com/docs/foundry/aip-evals/create-suite)
- [Run an AIP Evaluation Suite](https://www.palantir.com/docs/foundry/aip-evals/run-suite)
- [Ontology edits in AIP Evals](https://www.palantir.com/docs/foundry/aip-evals/ontology-edits)
- [Evaluation results dataset](https://www.palantir.com/docs/foundry/aip-evals/results-dataset)
- [Evaluation experiments](https://www.palantir.com/docs/foundry/aip-evals/experiments)

| Contract | Local state after this batch |
| --- | --- |
| User-scoped execution history | Owner-only, enforced on list, get, and eval comparison |
| Project-scoped execution history | Visible to authorized project readers only when a project execution-principal audit is persisted |
| Legacy records without scope or project-principal proof | Fail closed as user-scoped |
| Project aggregate active view | Not attached to actor-filtered history responses |
| Scope configuration | Explicit execution policy; no security-tag or initiating-user authority |
| Deployed project scope | Signed, five-minute, zero-user-grant token; live Project/import revalidation on broker callbacks |
| Deployed Ontology reads | Import-checked query, aggregation, and Search Around broker; 100-record read boundary |
| Published definition validation | Invalid scopes and unbound project scope are rejected |
| Ontology object inputs | Client identity is resolved to a current governed server record |
| Query objects authoring | Project object, link, and property selectors; no free-text identifiers |
| Ontology binding validation | Current project registry checked on draft publication and execution |
| Ontology writes | Proposal-only Logic output; governed Action remains the write boundary |
| ObjectSet-backed eval cases | Multiple current-authorized ObjectSets can be mixed with manual cases; objects, properties, linked objects, linked ObjectSets, linked properties, and static values map independently to Function inputs and expected-value columns at run time |
| Empty ObjectSet | Produces a blocked zero-case run; never falls back to a fabricated fixture or false pass |
| Eval Ontology edits | Simulation-only; production Ontology cannot be changed by an eval run |
| Eval Ontology transaction | Atomic per case/iteration overlay for objects, properties, links, searches, and aggregations; always discarded |
| Custom evaluator Functions | Same-project read-only Function, explicit inputs, Boolean/numeric/struct metrics, evaluated against the simulated Ontology |
| Per-case expected values | Versioned JSON values map explicitly into evaluator inputs and persist beside actual outputs |
| Eval source audit | Stable source ID, type, generated count, and current-record resolution are persisted per source |
| Project result Dataset | Active same-project Dataset only; case-iteration JSONL with committed transaction receipt |
| Use LLM model parameters | Versioned per block; provider defaults inherited when omitted; runtime and token audit use the effective values |
| Evaluation experiments | Server-owned deterministic grid search; independent persisted Eval Runs share experiment metadata; bounded to 25 combinations and 500 case iterations |
| Built-in Exact Match evaluator | Explicit actual/expected mappings; JSON deep comparison and Ontology reference equality; Boolean metric persists in run history and result Dataset |
| Object Set Contains evaluator | Typed Ontology object against current/static identity-only ObjectSet; malformed reference values fail closed |
| Exact Object Match evaluator | Typed Ontology objects compare only by object type and object ID; properties never persist in evaluator state |
| Object Set Size Range evaluator | Typed, duplicate-free Ontology ObjectSet against an inclusive non-negative integer range |
| Exact String Match evaluator | Strict typed strings by default; explicit case and surrounding-whitespace relaxations |
| Exact Boolean and Numeric evaluators | Type-specific scalar equality without JSON/string coercion; numeric values must be finite |
| Exact typed array evaluators | Boolean, string, or numeric element contract; ordered by default with explicit multiset comparison |
| String Length evaluator | Unicode code-point length against an inclusive non-negative safe-integer range |
| Keyword Checker evaluator | Every bounded literal keyword must be present in the bounded actual string |
| Levenshtein Distance evaluator | Bounded Unicode edit distance as a numeric metric with configurable threshold objective |
| Regex Match evaluator | Typed strings with bounded, publication- and runtime-validated safe patterns |
| Integer Range evaluator | Safe integers against an inclusive safe-integer range |
| Floating-point Range evaluator | Finite numeric values against an inclusive finite range |
| Temporal Range evaluator | Strict Date or timezone-qualified Timestamp values against an inclusive same-type range |

## Remaining parity work

These are intentionally not represented as complete:

1. A generic Dataset is intentionally not represented as a test-case source: Palantir's
   documented authoring model uses manual cases and one or more ObjectSets, while a
   configured project Dataset is the result sink. Additional source kinds require a
   separate authoritative product contract rather than being inferred from Dataset files.
2. The broader built-in evaluator catalog still needs ROUGE and LLM-as-a-judge
   evaluators. Exact Match; type-specific Boolean, string,
   numeric, and array matches; Regex Match; String Length; Integer, Floating-point, and
   Temporal ranges; Object Set Contains; and Object Set Size Range are configured.
3. Metrics need a dedicated authorization surface rather than reuse of private run
   history responses.
4. Direct generic Platform SDK access for a deployed project token remains intentionally
   zero-scoped. Project-scoped Ontology reads cross the import-validating runtime broker;
   additional non-Ontology SDK endpoints need the same explicit Project-aware policy
   before they can be enabled.
5. Manual eval fixtures can still contain primitive snapshots by design; governed
   Ontology inputs and ObjectSet sources always resolve under the current initiating
   user. Named immutable Ontology snapshot pinning remains future work.

Palantir references for those later batches:

- [Staged writes](https://www.palantir.com/docs/foundry/logic/staged-writes)
- [Logic metrics](https://www.palantir.com/docs/foundry/logic/logic-metrics)
- [AIP Logic FAQ: model parameters](https://www.palantir.com/docs/foundry/logic/faq)
- [AIP Evals](https://www.palantir.com/docs/foundry/aip-evals/getting-started)
- [AIP Evals experiments](https://www.palantir.com/docs/foundry/aip-evals/experiments)
- [Logic branching](https://www.palantir.com/docs/foundry/logic/branching-logic)

## Acceptance boundary

Unit tests, type checks, and architecture checks prove repository behavior only. A
release is not accepted until a real user-scoped run, a project-scoped run, and their
eval histories are exercised against the configured PostgreSQL tenant and deployed
runtime with two distinct project users. Ontology acceptance additionally requires a
real project object read that proves row/property redaction, a hidden-object denial,
a Search Around traversal, and an Action-backed proposal/application audit. Evaluation
acceptance also requires one mixed manual/multi-ObjectSet suite whose two users materialize
different authorized case counts, a rejected `dryRun: false` request, and a project-scoped
suite that appends a readable result file to a real same-project Dataset. The suite must
also execute one Exact Match metric from a current ObjectSet expected-value mapping and
prove that a missing expected path fails closed. It must additionally execute one Object
Set Contains metric from a current linked ObjectSet projection and prove that a malformed
object reference fails closed rather than being counted as a valid non-member. One current
ObjectSet must also run through the size-range evaluator, including a rejected duplicate
identity or invalid range fixture.

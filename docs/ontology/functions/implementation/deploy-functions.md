# Deploy functions

Original checkpoint: 2026-07-25
Current status: active official Functions completion work; the original
two-capability stopping point below is historical and superseded.

## Completed

### 1. Real Code Repository build and immutable artifact

- Build candidates are bounded to 2,000 files and 16 MiB of source.
- TypeScript/TSX and JavaScript are compiled to CommonJS; JSON is parsed; Python is syntax-compiled in an isolated interpreter process.
- Compilation errors fail the build and publish no artifact.
- Successful output is sorted, deterministically serialized, gzip-compressed, and written to the platform Blob Store using its content-addressed reference.
- The build persists SHA-256, source digest, byte size, format version, languages, compiled-file count, entrypoints, and publication time.
- Identical source produces the same artifact hash and reference.

### 2. Verified artifact execution worker

- Only successful builds with a published artifact are executable.
- Blob size/hash, manifest version/source digest, and each bundled file hash are verified before execution.
- Code Repository preview execution uses a separate Node or Python child
  process with a reduced environment, a 128 MiB Node heap ceiling, a
  100-30,000 ms timeout range, a 1 MiB input ceiling, and a 4 MiB output
  ceiling.
- JavaScript runs in a VM context without `process` or `require`; Python receives a deliberately small built-in set.
- The API requires platform-admin permission and uses the verified session user as the audit actor.
- Audit records contain build/artifact/entrypoint/runtime/status/duration metadata, never the execution input or output.
- The Code Repository build view shows artifact metadata, entrypoint selection, JSON input, execution state, and result/error.

## Verification

- Artifact/runtime tests: 3 passed.
  - Deterministic TypeScript build, immutable reference, integrity verification, and child-worker result.
  - Invalid JSON fails closed and publishes no artifact.
  - Mutated artifact bytes are rejected before execution.
- Existing Code persistence tests plus artifact tests: 5 passed.
- Code route tests: 9 passed, including admin authorization and verified-actor forwarding.
- Code Repository component tests: 2 passed.
- Foundry web production build: passed.
- Shared package build: passed.
- Architecture configuration check: passed.
- API type surface for these changes is clean; the remaining API typecheck error is the unrelated existing `src/routes/projects.test.ts:303` unknown response-body type.
- Live runtime: Code Repositories opened successfully in the running authenticated Foundry UI. The selected project had no repository, so the artifact panel was verified through its component test and production bundle rather than by creating test data in the user's project.
- File-size gate: every file added or changed for these two advanced capabilities is below 1,000 lines; the largest is `apps/foundry-web/src/shared/types.ts` at 957 lines.

## Deliberately deferred

- Functions-native serverless/deployed worker integration.
- Dependency resolution/bundling and third-party package installation.
- Remote build/worker fleet, autoscaling, queueing, retries, promotion, and rollback.
- Per-Function-version memory and consistent-snapshot enforcement.
- A hardened OS/container security boundary suitable for untrusted multi-tenant code.

No further advanced Functions work is included in this delivery.

## 2026-07-28 Functions-native integration

Work resumed against the full official Functions objective.

- A published Code Repository Function version now carries an immutable
  `buildId`, artifact SHA-256, and entrypoint.
- Serverless/deployed declarations fail closed unless the concrete Function is
  marked isolated and has that complete immutable artifact binding.
- Function execution resolves the exact tenant-scoped build, verifies its
  repository, digest, and entrypoint, and invokes the existing isolated worker.
  It never falls forward to the newest repository build.
- Worker results are validated against the declared Function output contract
  before becoming Function outputs.
- The resulting Function run contains version, build, artifact, runtime,
  deployment, duration, trace, log, and root-span provenance without recording
  input or output values in telemetry.
- Cancellation now terminates the child worker.

Verification:

- Complete Logic suite: 158 passed.
- Code artifact/runtime tests: 3 passed.
- Shared package build: passed.
- API typecheck: passed.

This closes the first internal execution link, not the entire official deploy
surface. Remaining work includes automatic artifact binding during release,
the documented TypeScript v2 full Node.js and dependency environment, Python
runtime packaging, enforceable CPU/memory/snapshot controls, deployed
repository lifecycle and autoscaling, and a hardened remote worker boundary.

## 2026-07-28 hardened Functions container boundary

- Formal Function execution no longer uses the Code Repository preview VM.
  It requests a dedicated container execution profile containing language
  generation, serverless/deployed mode, version memory, and snapshot mode.
- The worker materializes only files from the hash-verified immutable artifact
  into a fresh temporary workspace. Repository paths are normalized, duplicate
  and reserved runtime paths are rejected, and every file is created without
  overwrite.
- Node and Python containers run with no network, a read-only root filesystem
  and workspace, a bounded tmpfs, a hard memory limit, a matching memory-swap
  limit, a PID limit, all Linux capabilities removed, and
  `no-new-privileges`.
- Runtime images must be configured explicitly and pinned by SHA-256 digest.
  If the container runtime is disabled, an image is absent or mutable, or the
  container cannot start, Function execution fails closed.
- The official 60-second default and version timeout range are accepted by the
  Function path; the 30-second Code preview ceiling no longer blocks formal
  Function execution.
- Multi-file CommonJS imports and Python imports execute from the same verified
  artifact. Function stdout/stderr is captured as bounded worker logs.
- Snapshot-enabled execution fails closed because no Ontology snapshot-session
  provider is wired into the worker yet; passing a mode string alone is not
  treated as consistent-snapshot enforcement.
- Cancellation and timeout terminate the client process and force-remove the
  named container. Generated workspaces are removed only after their location
  is verified beneath the operating-system temporary directory.

Verification:

- API typecheck: passed.
- Focused Logic/Code suite: 18 passed, 2 opt-in container tests skipped.
- Live Docker acceptance with digest-pinned images: multi-file TypeScript and
  multi-file Python Functions both passed.

This closes the local hardened TypeScript/Python container boundary. It does
not close dependency installation, production remote worker scheduling,
Ontology snapshot-session propagation, or long-lived deployed autoscaling.

## 2026-07-28 governed NPM dependency bundle

- A Function build with runtime `dependencies` now requires a committed
  `package-lock.json` using lockfile version 2 or 3.
- Direct dependencies must use registry versions or ranges. Git, URL, file,
  workspace, and other non-registry specifications fail the build.
- Every locked package must contain an integrity digest and immutable resolved
  URL whose origin appears in the configured registry allowlist.
- Dependency installation is disabled by default. Enabling it requires an
  explicit registry URL, Docker network, and digest-pinned Node image.
- Private registries can use a restricted host `npmrc` mounted read-only into
  the build container. Registry credentials are not read into application
  memory, command arguments, logs, or the published artifact.
- `npm ci --ignore-scripts --omit=dev` runs in a bounded, read-only-root build
  container. Lifecycle scripts are deliberately disabled; native packages that
  depend on them are not claimed as supported.
- Installed dependency bytes are size/file bounded, hashed, base64-encoded into
  the content-addressed artifact, verified again on read, and materialized into
  `node_modules` before the no-network runtime container starts.
- Artifact metadata exposes the lock digest, direct package count, bundled file
  count/bytes, allowed registry origins, and the fact that install scripts were
  disabled.

Verification:

- Missing-lockfile build rejection: passed.
- Live registry build: `is-number@7.0.0` installed from its integrity-protected
  lock entry, bundled into the artifact, and executed successfully inside the
  no-network Function container.

Remaining dependency work is backing-repository discovery and UI,
registry egress proxying, vulnerability/license policy, native package build
profiles, and the Code Repositories library-management UI.

## 2026-07-28 immutable artifact rollback release

- Rollback does not mutate, delete, or retarget any published Function version.
- A manager selects an existing source version, supplies a reason, and chooses
  a new stable SemVer greater than the current release.
- The new release reuses the selected version's exact definition and immutable
  artifact, then repeats tenant-scoped repository/build/digest/entrypoint
  preflight before publication.
- The immutable version ledger records `kind=rollback`, source version, reason,
  build ID, and artifact SHA-256. Normal publications record their build and
  digest as `kind=publish`.
- The rollback API requires Logic management permission and project write
  access. Repeated publication cannot overwrite an existing SemVer.

Verification:

- Full Logic and Logic route suite: 179 passed.
- Rollback test proves that a newer version is published against the prior
  digest and retains its release provenance.
- Scoped route test proves the authenticated manager identity and project
  context reach the release operation.

## 2026-07-28 repository deployment control plane

- A deployed Function is now selected at repository level. The persisted
  deployment pins one immutable build/digest and exactly one version of each
  Function from that repository.
- Save-without-start, start, status, and stop use explicit desired and observed
  states. Failed or unattached runtimes are persisted as failed evidence; the
  API never reports a synthetic running state.
- CPU, GPU, memory, min/max replica, and environment configuration is validated
  before persistence. Environment events contain names only, never literal
  values or secret references.
- Start and stop transitions use tenant-scoped optimistic persistence and a
  repository advisory lock. A running deployment cannot be switched to a
  different build.
- Published `deployed` Functions no longer use the one-shot serverless
  container path. Execution requires a running deployment with matching
  repository, build, digest, Function version, runtime identity, and replica
  evidence.
- The API can attach to an independent worker control plane over HTTPS for
  start, execute, and stop. Requests carry the tenant scope and use a dedicated
  bearer credential; a read-only token file is preferred. Partial
  configuration fails startup, response sizes are bounded, and insecure HTTP
  is allowed only for an explicitly enabled loopback development worker.
- The API process still does not receive a Docker socket. The worker boundary
  is an external attachment configured through
  `FOUNDRY_FUNCTIONS_DEPLOYMENT_RUNTIME_URL`.

Verification:

- Deployment state/configuration tests: 4 passed.
- Deployed dispatch and immutable identity tests: 9 passed in the isolated
  execution suite.
- HTTP worker adapter tests: 3 passed.
- Scoped deployment route suite: 17 passed, including save and stop.
- Combined focused deployment/route run: 33 passed.

This closes the governed API/control-plane contract and fail-closed dispatch.
It does not yet prove a production worker implementation, actual long-lived
language-process caching, autoscaling reconciliation, GPU scheduling, secret
resolution, or live browser operation. Those remain required before the
official Deploy functions page can be marked Verified.

## 2026-07-28 independent deployed Functions worker

- The worker is now a separate executable and HTTP/TLS service. The API sends
  only authenticated, tenant-scoped lifecycle requests and never receives the
  Docker socket.
- A start request carries the private immutable artifact descriptor over the
  trusted control channel. The worker reads the content-addressed Blob Store,
  verifies the compressed artifact, manifest, repository, digest and every
  file hash, then materializes it beneath a deletion-safe work root.
- One repository fleet hosts every declared entrypoint in that build. Node and
  Python modules are loaded lazily once per replica and remain cached across
  requests.
- Replica containers enforce the configured CPU, memory, memory-swap, PID and
  GPU allocation; use a read-only root and artifact; drop all capabilities;
  enable `no-new-privileges`; and expose their execution port only on the
  worker's loopback interface.
- Environment literals are delivered through a short-lived mode-0600 env file.
  Secret references are resolved from the tenant-scoped platform Secret Store
  inside the worker and never cross to the API response or audit log.
- Concurrent demand adds replicas up to `maxReplicas`. Periodic reconciliation
  replaces unhealthy replicas, maintains `minReplicas`, and removes surplus
  idle replicas. Status reads query the live worker rather than trusting stale
  persisted replica counts.
- A worker restart self-heals on the next invocation using the same immutable
  build descriptor. Mismatched repository, Function version, build, digest,
  entrypoint, tenant, response identity, or missing secret fails closed.
- `compose.functions.yaml` supplies a dedicated TLS worker profile, token and
  certificate secrets, a shared artifact work volume, and an explicit
  Docker-enabled image target. The ordinary API image remains the final,
  non-Docker, non-root target.

Verification:

- Worker fleet, protocol, deployment manager, dispatch and route suites:
  39 passed.
- Real Docker deployed-runtime acceptance: TypeScript/Node and Python both
  passed two sequential calls and returned counter values 1 then 2, proving
  module state remained warm in the same replica.
- Docker cleanup check found no residual deployed Function containers.
- API package compilation passed.
- Base plus Functions Compose configuration validated for both
  `compose.yaml` and `compose.runtime.yaml`.

The remaining Deploy functions gaps are consistent Ontology snapshot sessions,
an end-to-end TLS Compose launch against a real published Function, positive
browser proof of the deployed configuration panel, and production GPU-host
acceptance.

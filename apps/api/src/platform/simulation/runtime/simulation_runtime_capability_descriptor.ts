import type {
  PlatformRuntimeCapabilityDescriptor
} from "../../../core/runtime/platform_runtime_capabilities.js";

export const SIMULATION_PENDING_RECOVERY_SCHEDULER_STATUS_CAPABILITY_ID =
  "core.simulation.pending-recovery-scheduler-status";
export const SIMULATION_WORKER_CLOSED_LOOP_SURFACE_CAPABILITY_ID =
  "core.simulation.worker-closed-loop-surface";

export const SIMULATION_PENDING_RECOVERY_SCHEDULER_STATUS_CAPABILITY:
  PlatformRuntimeCapabilityDescriptor = {
    id: SIMULATION_PENDING_RECOVERY_SCHEDULER_STATUS_CAPABILITY_ID,
    title: "Simulation pending recovery scheduler status",
    description:
      "Read-only discovery metadata for the pending recovery scheduler status snapshot boundary.",
    category: "core",
    service: "simulation",
    readiness: {
      status: "ready",
      domains: [{
        id: "status_snapshot_contract",
        label: "Status snapshot contract",
        status: "ready",
        evidence: [
          "A defensive scheduler status snapshot builder exists in the simulation module.",
          "The snapshot builder uses injected status providers and does not read routes, PostgreSQL, or process state."
        ]
      }, {
        id: "runtime_preset_wiring",
        label: "Runtime preset wiring",
        status: "ready",
        evidence: [
          "Runtime timer config, env mapping, wiring, shutdown hook, and process lifecycle adapters are split behind explicit gates.",
          "The canonical scheduler lifecycle derives enablement from the composed scheduler service, starts it once, and stops it during runtime shutdown.",
          "PostgreSQL runtime composition replaces the memory scheduler and keeps the system status closure bound to the active service."
        ]
      }, {
        id: "operations_surface",
        label: "Operations surface",
        status: "ready",
        evidence: [
          "The authenticated system summary exposes the redacted scheduler status alongside other platform schedulers.",
          "Runtime dependency health reports disabled, ready, stale, and failed scheduler states without exposing recovery payloads.",
          "Lifecycle startup emits a bounded structured scheduler summary and failure details remain behind the existing diagnostics sink."
        ]
      }],
      next: [
        "Enable the scheduler in durable deployments and verify a real pending-commit recovery cycle.",
        "Keep recovery payloads and mutation controls out of user-facing operations surfaces."
      ]
    }
  };

export const SIMULATION_WORKER_CLOSED_LOOP_SURFACE_CAPABILITY:
  PlatformRuntimeCapabilityDescriptor = {
    id: SIMULATION_WORKER_CLOSED_LOOP_SURFACE_CAPABILITY_ID,
    title: "Simulation worker closed-loop surface",
    description:
      "Read and write route metadata for the minimal worker closed loop, including result and replay evidence queries.",
    category: "core",
    service: "simulation",
    routes: [
      "/api/simulations/exchanges/jobs",
      "/api/simulation-runs/:runId/worker-jobs/enqueue",
      "/api/simulation-workers/jobs/claim",
      "/api/simulation-workers/registrations",
      "/api/simulation-workers/metrics",
      "/api/simulation-workers/telemetry/observations",
      "/api/simulation-workers/telemetry/alert-events",
      "/api/simulation-workers/telemetry/sampler-coordination",
      "/api/simulation-workers/scaling/recommendation",
      "/api/simulation-workers/scaling/evaluations",
      "/api/simulation-workers/scaling/proposal-draft",
      "/api/simulation-workers/scaling/capacity-handoffs",
      "/api/simulation-workers/operations",
      "/api/simulation-workers/:workerId/heartbeat",
      "/api/simulation-runs/:runId/worker-jobs/:jobId/ticks/:tickIndex/result",
      "/api/simulation-runs/:runId/worker-jobs",
      "/api/simulation-runs/:runId/worker-jobs/:jobId",
      "/api/simulation-runs/:runId/worker-jobs/:jobId/results",
      "/api/simulation-runs/:runId/ticks/:tickIndex/worker-results",
      "/api/simulation-runs/:runId/worker-results/:resultId",
      "/api/simulation-runs/:runId/worker-results/:resultId/output-replay"
    ],
    readiness: {
      status: "partial",
      domains: [{
        id: "route_contracts",
        label: "Worker route contracts",
        status: "ready",
        evidence: [
          "A versioned exchange-job envelope can atomically restore a frozen Scenario/Run and enqueue its first durable worker job.",
          "Profile capabilities expose request, job, input, and projection schema compatibility; the dispatcher rejects stale caller bindings before materialization.",
          "Worker callbacks revalidate the frozen Run/Profile binding and declared event, metric, state, and Action output boundary before recording a result.",
          "Profile-bound jobs carry exact Profile, manifest, exchange-input, execution-input, projection, and rule-pack capability selectors; incompatible workers cannot acquire their lease.",
          "Workers register a project-scoped capability inventory bound to their authenticated principal, then renew an expiring lease through an exact-capability heartbeat.",
          "Capability-aware claims require the active registration lease, enforce ready state and max concurrency, and cannot cross project boundaries.",
          "A claim whose frozen execution context cannot be prepared releases its exact lease and restores the attempt budget before the request fails.",
          "Worker enqueue, claim, callback, job query, result query, and output replay query routes have focused contract tests.",
          "The output replay route is read-scoped and delegates through an injected handler."
        ]
      }, {
        id: "minimal_closed_loop",
        label: "Minimal closed loop",
        status: "ready",
        evidence: [
          "The closed-loop route test creates a scenario and run, enqueues a job, claims it, accepts a callback, reads result metadata, and resolves replay evidence.",
          "Memory runtime wiring stores callback replay evidence behind the same source interface used by PostgreSQL output replay."
        ]
      }, {
        id: "production_operations",
        label: "Production operations",
        status: "partial",
        evidence: [
          "PostgreSQL worker jobs, registrations, lease heartbeats, and output replay source adapters exist behind interfaces.",
          "Worker inventory supports keyset pagination and ready, draining, blocked, and expired health totals.",
          "A read-only project fleet snapshot reports declared slots, active and stale leases, available capacity, saturation, orphaned leases, and exact queue-state totals.",
          "A bounded fleet metrics adapter exports only project and finite status/kind labels, with a versioned alert policy for backlog, saturation, stale leases, and orphaned leases.",
          "Explicit telemetry sampling persists project-scoped fleet observations and alert lifecycle transitions under transaction locks, 7/30-day retention, hard row caps, and keyset history reads.",
          "An independent sampler runner uses an atomic tenant-scoped database lease, expiring-owner takeover, stale-token fencing, bounded project fan-out, and aligned time-window idempotency keys.",
          "The sampler reaches that coordinator only through a versioned, project-authorized HTTP anti-corruption boundary; Foundry owns PostgreSQL and never exposes competing owner identities or fencing tokens.",
          "The standalone sampler lifecycle starts with an immediate cycle, prevents local overlap, repeats on a bounded interval, stops gracefully, and exposes a token-redacted operator health projection.",
          "An opt-in simulation-ops Compose supervisor runs the compiled sampler without a database connection, with restart policy, readiness probe, bounded management metrics, and fail-closed project/service-account/coordination-project configuration.",
          "A profile-neutral Worker supervisor accepts the sessionless API-key identity response, requires the exact single Worker permission, renews registration leases, claims only exact installed capabilities, reports failed executions through fenced callbacks, applies bounded retry backoff, and drains in-flight work on shutdown.",
          "Authorization and duplicate-worker registration conflicts enter a non-retrying blocked state; only transport, throttling, and server failures use jittered backoff, preventing replicas with the same workerId from lease flapping.",
          "The maritime resilience executor is an injected Profile adapter; the Worker transport and lifecycle do not import PostgreSQL or storage implementations.",
          "An opt-in simulation-workers Compose profile runs the compiled Worker with a dedicated project-scoped API key, restart policy, readiness probe, and low-cardinality management metrics across local, runtime, AWS, and Aliyun manifests; Worker and elected sampler omit fixed container names so Compose replicas remain horizontally scalable.",
          "Compose keeps both service API-key environment variables blank and delivers distinct credentials through bounded read-only secret-file mounts; direct environment credentials remain a standalone local-process compatibility path only.",
          "An optional OpenMetrics sink publishes the bounded Fleet series through an HTTPS/loopback-only allowlisted endpoint with timeout, redirect rejection, and no worker, lease, run, job, or observation identities.",
          "Gotham reads retained observations and alert transitions without creating samples or exposing telemetry mutation controls.",
          "A versioned scaling policy evaluates retained observations across asymmetric stable windows, capacity-change cooldown, freshness, clock-skew, and lease safety; it emits evidence-backed recommendations with approvalRequired=true and executionExposed=false.",
          "Scaling evaluations carry an algorithm version, deterministic evaluation identity, canonical policy/evidence digests, and the complete context observation identity set required for independent audit.",
          "A bounded read-only evaluation history replays each retained observation as its own as-of decision point without exposing a desired-capacity mutation or provider actuator.",
          "A read-only proposal-draft compiler binds an actionable evaluation to the platform Proposal API through a high-risk blocked external-worker ActionType, deterministic client token, freshness deadline, and compare-and-set capacity precondition.",
          "An explicit requester-only handoff revalidates an approved immutable Proposal and queues it onto the fenced governed-task runtime; provider mutation and observed-state reconciliation remain in the separately deployed capacity provider process.",
          "Gotham renders the project fleet snapshot without claim, heartbeat, scaling, or scheduler controls.",
          "Every worker pool membership carries a server-derived owner principal; callers can name a pool but cannot self-assert its owner."
        ],
        gaps: [
          "The Worker and Fleet sampler deployment supervisor contracts exist, but no production service-account keys, Worker project binding, sampler project set, or governed external metrics endpoint has been bound and the opt-in profiles have not been activated.",
          "Scaling recommendations are read-only; no approved actuator binding, provider adapter, or automatic capacity mutation is attached."
        ]
      }],
      next: [
        "Bind distinct least-privilege Worker and Fleet sampler service accounts, then activate and failover-test both opt-in profiles.",
        "Keep sampler readiness and metrics on the independent management endpoint without exposing lease mutation or scheduler controls to Gotham.",
        "Route any future scaling execution through an independently approved provider adapter and immutable recommendation evidence."
      ]
    }
  };

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { SimulationWorkerFleetObservation } from "#shared/simulation";
import {
  createSimulationWorkerFleetScalingService,
  DEFAULT_SIMULATION_WORKER_FLEET_SCALING_POLICY,
  fleetScalingProposalDraft,
  fleetScalingRecommendation
} from "./simulation_worker_fleet_scaling_service.js";

describe("simulation worker Fleet scaling recommendation", () => {
  it("recommends bounded scale-out only after a stable no-capacity backlog window", () => {
    const result = recommend([
      sample(0, { slots: 2, active: 2, available: 0, claimable: 5 }),
      sample(1, { slots: 2, active: 2, available: 0, claimable: 4 }),
      sample(2, { slots: 2, active: 2, available: 0, claimable: 3 })
    ]);
    assert.deepEqual(result.recommendation, {
      direction: "scale_out",
      reason: "stable_backlog_without_capacity",
      currentSlots: 2,
      desiredSlots: 5,
      delta: 3,
      approvalRequired: true,
      executionExposed: false
    });
    assert.equal(result.evidence.stableSampleCount, 3);
  });

  it("recommends one-slot scale-in after a longer idle window without crossing active leases", () => {
    const result = recommend(Array.from({ length: 5 }, (_, index) =>
      sample(index, { slots: 5, active: 1, available: 4, claimable: 0 })
    ));
    assert.equal(result.recommendation.direction, "scale_in");
    assert.equal(result.recommendation.desiredSlots, 4);
    assert.equal(result.recommendation.delta, -1);
    assert.equal(result.evidence.stableSampleCount, 5);
  });

  it("holds during cooldown and blocks unsafe, stale, or insufficient evidence", () => {
    const cooldown = recommend([
      ...Array.from({ length: 5 }, (_, index) => sample(index, { slots: 4, active: 0, available: 4, claimable: 0 })),
      sample(5, { slots: 2, active: 0, available: 2, claimable: 0 })
    ], "2026-07-23T07:00:30.000Z");
    assert.equal(cooldown.recommendation.reason, "cooldown_active");
    assert.equal(cooldown.recommendation.direction, "hold");

    const unsafe = recommend(Array.from({ length: 3 }, (_, index) =>
      sample(index, { slots: 2, active: 2, available: 0, claimable: 3, stale: index === 0 ? 1 : 0 })
    ));
    assert.equal(unsafe.recommendation.reason, "unsafe_lease_state");
    assert.equal(unsafe.recommendation.direction, "blocked");

    const insufficient = recommend([sample(0, {}), sample(1, {})]);
    assert.equal(insufficient.recommendation.reason, "insufficient_observations");
    assert.equal(insufficient.recommendation.executionExposed, false);

    const stale = recommend(Array.from({ length: 3 }, (_, index) =>
      sample(index + 20, { slots: 2, active: 2, available: 0, claimable: 3 })
    ));
    assert.equal(stale.recommendation.reason, "stale_observations");
  });

  it("holds a mixed window inside the target band", () => {
    const result = recommend([
      sample(0, { slots: 4, active: 2, available: 2, claimable: 0 }),
      sample(1, { slots: 4, active: 3, available: 1, claimable: 1 }),
      sample(2, { slots: 4, active: 2, available: 2, claimable: 0 }),
      sample(3, { slots: 4, active: 2, available: 2, claimable: 0 }),
      sample(4, { slots: 4, active: 2, available: 2, claimable: 0 })
    ]);
    assert.equal(result.recommendation.direction, "hold");
    assert.equal(result.recommendation.reason, "within_target_band");
  });

  it("creates a deterministic evaluation identity from the complete policy and evidence context", () => {
    const observations = Array.from({ length: 6 }, (_, index) =>
      sample(index, { slots: index === 5 ? 2 : 4, active: 0, available: index === 5 ? 2 : 4, claimable: 0 })
    );
    const first = recommend(observations);
    const reordered = recommend([...observations].reverse());
    assert.equal(first.evaluation.evaluationId, reordered.evaluation.evaluationId);
    assert.match(first.evaluation.policyDigest, /^sha256:[a-f0-9]{64}$/);
    assert.match(first.evaluation.evidenceDigest, /^sha256:[a-f0-9]{64}$/);
    assert.equal(first.evaluation.reproducible, true);
    assert.equal(first.evidence.contextObservationIds.length, 6);
    assert.equal(first.evidence.contextSampleCount, 6);
    assert.equal(first.evidence.sampleCount, 5);
    assert.notEqual(
      first.evaluation.evaluationId,
      recommend(observations, "2026-07-23T07:01:01.000Z").evaluation.evaluationId
    );
  });

  it("fails closed when the newest observation exceeds the allowed future clock skew", () => {
    const result = recommend(Array.from({ length: 3 }, (_, index) =>
      sample(-2 + index, { slots: 2, active: 2, available: 0, claimable: 3 })
    ), "2026-07-23T06:57:00.000Z");
    assert.equal(result.recommendation.direction, "blocked");
    assert.equal(result.recommendation.reason, "future_observations");
  });

  it("never emits a desired capacity opposite to the recommendation direction", () => {
    const belowMinimum = fleetScalingRecommendation({
      generatedAt: "2026-07-23T07:01:00.000Z",
      observations: Array.from({ length: 5 }, (_, index) =>
        sample(index, { slots: 0, active: 0, available: 0, claimable: 0 })
      ),
      projectId: "project-one"
    });
    assert.equal(belowMinimum.recommendation.direction, "hold");
    assert.equal(belowMinimum.recommendation.currentSlots, 0);
    assert.equal(belowMinimum.recommendation.desiredSlots, 0);

    const aboveMaximum = fleetScalingRecommendation({
      generatedAt: "2026-07-23T07:01:00.000Z",
      observations: Array.from({ length: 3 }, (_, index) =>
        sample(index, { slots: 3, active: 3, available: 0, claimable: 4 })
      ),
      policy: { ...DEFAULT_SIMULATION_WORKER_FLEET_SCALING_POLICY, maxSlots: 2 },
      projectId: "project-one"
    });
    assert.equal(aboveMaximum.recommendation.direction, "hold");
    assert.equal(aboveMaximum.recommendation.currentSlots, 3);
    assert.equal(aboveMaximum.recommendation.desiredSlots, 3);
  });

  it("replays bounded historical evaluations using each observation as the deterministic as-of point", async () => {
    const observations = Array.from({ length: 9 }, (_, index) =>
      sample(index, { slots: 4, active: 0, available: 4, claimable: 0 })
    );
    const calls: unknown[] = [];
    const service = createSimulationWorkerFleetScalingService({
      telemetry: {
        async observationHistory(input) {
          calls.push(input);
          return {
            ok: true,
            kind: "simulation_worker_fleet_observation_history",
            generatedAt: "2026-07-23T07:02:00.000Z",
            projectId: "project-one",
            retention: {
              schemaVersion: "platform.simulation-worker-fleet-telemetry-retention/v1",
              observationRetentionDays: 7,
              alertEventRetentionDays: 30,
              maxObservationsPerProject: 10_080,
              maxAlertEventsPerProject: 10_000
            },
            items: observations,
            page: { limit: 9, nextCursor: null }
          };
        }
      },
      now: () => "2026-07-23T07:02:00.000Z"
    });
    const result = await service.evaluationHistory({ limit: 3, scope: { projectId: "project-one" } });
    assert.equal(result.items.length, 3);
    assert.equal(result.items[0]?.evaluation.evaluatedAt, observations[0]?.observedAt);
    assert.equal(result.items[1]?.evaluation.evaluatedAt, observations[1]?.observedAt);
    assert.notEqual(result.items[0]?.evaluation.evaluationId, result.items[1]?.evaluation.evaluationId);
    assert.deepEqual(result.page.nextCursor, {
      observedAt: observations[2]?.observedAt,
      observationId: observations[2]?.observationId
    });
    assert.equal((calls[0] as { limit: number }).limit, 9);
  });

  it("compiles an actionable recommendation into a deterministic governed proposal draft", () => {
    const recommendation = recommend(Array.from({ length: 3 }, (_, index) =>
      sample(index, { slots: 2, active: 2, available: 0, claimable: 5 })
    ));
    const first = fleetScalingProposalDraft(recommendation);
    const replay = fleetScalingProposalDraft(recommendation);
    assert.equal(first.eligible, true);
    assert.deepEqual(first.blockers, []);
    assert.equal(first.proposal?.actionTypeId, "platform.simulation-worker-fleet.capacity-change");
    assert.equal(first.proposal?.parameters.currentSlots, 2);
    assert.equal(first.proposal?.parameters.desiredSlots, 5);
    assert.equal(first.proposal?.parameters.direction, "scale_out");
    assert.equal(first.proposal?.parameters.evaluationId, recommendation.evaluation.evaluationId);
    assert.equal(first.proposal?.parameters.evidenceDigest, recommendation.evaluation.evidenceDigest);
    assert.match(first.proposal?.parameters.intentId ?? "", /^simulation-worker-fleet-capacity-intent:[a-f0-9]{64}$/);
    assert.equal(first.proposal?.parameters.intentId, replay.proposal?.parameters.intentId);
    assert.equal(first.handoff.clientToken, first.proposal?.parameters.intentId);
    assert.equal(first.handoff.mode, "governed_external_worker");
    assert.equal(first.handoff.approvalRequired, true);
    assert.equal(first.handoff.providerBindingRequired, true);
    assert.equal(first.handoff.executionExposed, false);
  });

  it("refuses to draft a capacity intent from a hold or expired evidence window", () => {
    const hold = fleetScalingProposalDraft(recommend(Array.from({ length: 5 }, (_, index) =>
      sample(index, { slots: 4, active: 2, available: 2, claimable: 0 })
    )));
    assert.equal(hold.eligible, false);
    assert.deepEqual(hold.blockers, ["recommendation_not_actionable"]);
    assert.equal(hold.proposal, undefined);

    const expiredRecommendation = recommend(Array.from({ length: 3 }, (_, index) =>
      sample(index, { slots: 2, active: 2, available: 0, claimable: 5 })
    ), "2026-07-23T07:04:00.000Z");
    const expired = fleetScalingProposalDraft({
      ...expiredRecommendation,
      recommendation: {
        ...expiredRecommendation.recommendation,
        direction: "scale_out",
        reason: "stable_backlog_without_capacity",
        desiredSlots: 5,
        delta: 3
      }
    });
    assert.equal(expired.eligible, false);
    assert.equal(expired.blockers.includes("evidence_expired"), true);
    assert.equal(expired.proposal, undefined);
  });
});

function recommend(observations: SimulationWorkerFleetObservation[], generatedAt = "2026-07-23T07:01:00.000Z") {
  return fleetScalingRecommendation({ generatedAt, observations, projectId: "project-one" });
}

function sample(index: number, input: {
  slots?: number;
  active?: number;
  available?: number;
  claimable?: number;
  stale?: number;
  orphaned?: number;
}): SimulationWorkerFleetObservation {
  const observedAt = new Date(Date.parse("2026-07-23T07:00:00.000Z") - index * 60_000).toISOString();
  const slots = input.slots ?? 2;
  const active = input.active ?? 1;
  return {
    schemaVersion: "platform.simulation-worker-fleet-observation/v1",
    observationId: `observation-${index}`,
    observedAt,
    projectId: "project-one",
    policy: {
      schemaVersion: "platform.simulation-worker-alert-policy/v1",
      thresholds: { claimableJobsWarning: 10, utilizationWarningPercent: 90 }
    },
    summary: {
      registrations: { total: 1, ready: 1, draining: 0, blocked: 0, expired: 0 },
      capacity: {
        declaredSlots: slots,
        activeLeases: active,
        availableSlots: input.available ?? Math.max(0, slots - active),
        pools: 1,
        saturatedWorkers: 0,
        orphanedActiveLeases: input.orphaned ?? 0
      },
      jobs: {
        queued: input.claimable ?? 0,
        leased: active,
        retry_wait: 0,
        succeeded: 0,
        failed: 0,
        cancelled: 0,
        expired: 0,
        conflict: 0,
        claimable: input.claimable ?? 0,
        activeLeases: active,
        staleLeases: input.stale ?? 0
      }
    },
    alerts: []
  };
}

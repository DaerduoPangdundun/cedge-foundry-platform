import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { PipelineEventReplaySourceDeclaration } from "#shared/pipeline";
import {
  evaluatePipelineEventReplaySourceContract,
  registerPipelineEventReplaySource
} from "./event_replay_source_contract.js";

const scope = {
  projectId: "project-contract",
  resourceId: "pipeline-contract",
  outputId: "asset-events",
  outputCreatedAt: "2026-07-21T00:00:00.000Z"
};

describe("Pipeline event replay source contract", () => {
  it("binds registration to scope and declaration while validating licence lifetime", () => {
    const declaration = replayDeclaration();
    const registration = registerPipelineEventReplaySource(
      scope,
      declaration,
      "governance-operator",
      "2026-07-21T00:00:00.000Z"
    );
    const valid = evaluatePipelineEventReplaySourceContract({
      scope,
      declaration,
      registration,
      evaluatedAt: "2026-07-21T00:00:00.000Z",
      requestedAt: "2026-07-20T12:00:00.000Z"
    });
    assert.equal(valid.onboardingValidated, true);
    assert.equal(valid.licencePolicyValidated, true);
    assert.equal(valid.retentionPolicyValidated, true);
    assert.deepEqual(valid.blockers, []);

    const expiredDeclaration = replayDeclaration();
    expiredDeclaration.sourceContract.licence.validUntil = "2026-07-20T18:00:00.000Z";
    const expiredRegistration = registerPipelineEventReplaySource(
      scope,
      expiredDeclaration,
      "governance-operator",
      "2026-07-20T00:00:00.000Z"
    );
    const expired = evaluatePipelineEventReplaySourceContract({
      scope,
      declaration: expiredDeclaration,
      registration: expiredRegistration,
      evaluatedAt: "2026-07-21T00:00:00.000Z",
      requestedAt: "2026-07-20T12:00:00.000Z"
    });
    assert.equal(expired.onboardingValidated, true);
    assert.equal(expired.licencePolicyValidated, false);
    assert.deepEqual(expired.blockers, ["operational_replay_licence_evidence_invalid"]);
  });

  it("rejects a registration copied to another output and an invalid retention policy", () => {
    const declaration = replayDeclaration();
    declaration.sourceContract.retention.minimumRetentionDays = 0;
    const registration = registerPipelineEventReplaySource(
      scope,
      declaration,
      "governance-operator",
      "2026-07-21T00:00:00.000Z"
    );
    const evidence = evaluatePipelineEventReplaySourceContract({
      scope: { ...scope, outputId: "other-output" },
      declaration,
      registration,
      evaluatedAt: "2026-07-21T00:00:00.000Z"
    });
    assert.equal(evidence.onboardingValidated, false);
    assert.equal(evidence.retentionPolicyValidated, false);
    assert.deepEqual(evidence.blockers, [
      "event_replay_source_not_onboarded",
      "event_replay_retention_policy_invalid"
    ]);
  });

  it("accepts an explicitly perpetual licence without inventing an expiry date", () => {
    const declaration = replayDeclaration();
    declaration.sourceContract.licence.validityMode = "perpetual";
    declaration.sourceContract.licence.validUntil = "";
    const registration = registerPipelineEventReplaySource(
      scope,
      declaration,
      "governance-operator",
      "2026-07-21T00:00:00.000Z"
    );
    const evidence = evaluatePipelineEventReplaySourceContract({
      scope,
      declaration,
      registration,
      evaluatedAt: "2099-07-21T00:00:00.000Z",
      requestedAt: "2026-07-20T12:00:00.000Z"
    });
    assert.equal(evidence.licencePolicyValidated, true);
    assert.deepEqual(evidence.blockers, []);

    declaration.sourceContract.licence.validUntil = "2099-01-01T00:00:00.000Z";
    const inconsistent = evaluatePipelineEventReplaySourceContract({
      scope,
      declaration,
      registration,
      evaluatedAt: "2026-07-21T00:00:00.000Z"
    });
    assert.equal(inconsistent.licencePolicyValidated, false);
  });
});

function replayDeclaration(): PipelineEventReplaySourceDeclaration {
  return {
    mode: "change_log",
    payloadMode: "full_object_state",
    eventTimeColumnKey: "eventAt",
    completenessWatermarkColumnKey: "watermarkAt",
    objectIdentityColumnKeys: ["assetId"],
    sequenceColumnKey: "sequence",
    operationColumnKey: "operation",
    allowedUse: "operational_replay",
    sourceContract: {
      version: 1,
      licence: {
        policyId: "operational-replay-policy",
        grantId: "grant-asset-events",
        validFrom: "2026-01-01T00:00:00.000Z",
        validUntil: "2099-01-01T00:00:00.000Z"
      },
      retention: {
        policyId: "asset-event-retention",
        mode: "append_only",
        retentionStartColumnKey: "retentionStartAt",
        minimumRetentionDays: 1
      }
    }
  };
}

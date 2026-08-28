import { describe, expect, it } from "vitest";
import {
  applyOutcomeEvidenceCandidate,
  decisionReviewRequestFromDraft,
  outcomeObservationRequestFromDraft,
  type OutcomeObservationDraft
} from "./GothamOutcomeWorkflow";

describe("Gotham authoritative outcome workflow", () => {
  it("builds a typed signer-attested observation without manufacturing platform verification", () => {
    const request = outcomeObservationRequestFromDraft(observationDraft());

    expect(request.source.verification).toBe("signer_attested");
    expect(request.source.evidenceDigest).toMatch(/^sha256:[a-f0-9]{64}$/);
    expect(request.metrics).toEqual([
      { metricId: "delay_minutes", semantics: "Observed berth delay", value: 42, unit: "min" },
      { metricId: "documents_ready", semantics: "Documents accepted", value: true }
    ]);
  });

  it("fails closed for missing attestation, invalid evidence digests, and duplicate metric ids", () => {
    expect(() => outcomeObservationRequestFromDraft({ ...observationDraft(), signerAttested: false })).toThrow("signer_attestation_required");
    expect(() => outcomeObservationRequestFromDraft({ ...observationDraft(), evidenceDigest: "sha256:not-real" })).toThrow("evidence_digest_invalid");
    const draft = observationDraft();
    expect(() => outcomeObservationRequestFromDraft({ ...draft, metrics: [draft.metrics[0]!, draft.metrics[0]!] })).toThrow("metric_duplicate");
  });

  it("requests server-side platform verification without allowing external records to claim it", () => {
    const request = outcomeObservationRequestFromDraft({
      ...observationDraft(),
      verificationMode: "request_platform_verification",
      signerAttested: false
    });
    expect(request.source.verification).toBe("request_platform_verification");
    expect(() => outcomeObservationRequestFromDraft({
      ...observationDraft(),
      sourceKind: "external_record",
      verificationMode: "request_platform_verification"
    })).toThrow("external_platform_verification_unavailable");
  });

  it("locks canonical identity, version, and digest to the selected governed source", () => {
    const selected = applyOutcomeEvidenceCandidate(observationDraft(), {
      kind: "ontology_object_version",
      sourceId: "ontology-object:PortCall:tenaga-baru-i",
      sourceVersion: "snapshot-42",
      evidenceDigest: `sha256:${"b".repeat(64)}`,
      label: "TENAGA BARU I",
      description: "PortCall retained at 2026-07-22T10:00:00Z",
      observedIdentity: { objectTypeId: "PortCall", objectId: "tenaga-baru-i", indexedAt: "2026-07-22T10:00:00Z" }
    });
    expect(selected.sourceId).toBe("ontology-object:PortCall:tenaga-baru-i");
    expect(selected.sourceVersion).toBe("snapshot-42");
    expect(selected.evidenceDigest).toBe(`sha256:${"b".repeat(64)}`);
    expect(selected.verificationMode).toBe("request_platform_verification");
    expect(selected.signerAttested).toBe(false);
  });

  it("builds an explicit review over selected observations and non-empty findings", () => {
    expect(decisionReviewRequestFromDraft({
      observationIds: ["outcome-a", "outcome-a", "outcome-b"],
      assessment: "partially_confirmed",
      findings: "Delay improved\nFuel impact remains unknown\n",
      rationale: "Evidence supports only part of the expected change."
    })).toEqual({
      observationIds: ["outcome-a", "outcome-b"],
      assessment: "partially_confirmed",
      findings: ["Delay improved", "Fuel impact remains unknown"],
      rationale: "Evidence supports only part of the expected change."
    });
  });
});

function observationDraft(): OutcomeObservationDraft {
  return {
    observedAt: "2026-07-22T10:00",
    measurementBasis: "Signed terminal event and accepted document status.",
    sourceKind: "ontology_object_version",
    sourceId: "PortCall/name:tenaga-baru-i:id@version-42",
    sourceVersion: "version-42",
    evidenceDigest: `sha256:${"a".repeat(64)}`,
    supersedesObservationId: "",
    verificationMode: "signer_attested",
    signerAttested: true,
    metrics: [
      { metricId: "delay_minutes", semantics: "Observed berth delay", value: "42", valueType: "number", unit: "min" },
      { metricId: "documents_ready", semantics: "Documents accepted", value: "true", valueType: "boolean", unit: "" }
    ]
  };
}

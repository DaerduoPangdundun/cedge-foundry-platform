import assert from "node:assert/strict";
import test from "node:test";
import {
  communicationEvidencePolicyBlockers,
  createCommunicationEvidenceEnvelope
} from "./communication_evidence.js";

const policy = {
  policyId: "school-communications-v1",
  retentionPolicyId: "school-records-24m",
  collectionAuthority: "configured-school-purpose",
  residency: "configured-region"
};

test("communication evidence identity is canonical and version specific", () => {
  const first = createCommunicationEvidenceEnvelope({
    sourceSystemId: "provider-a",
    sourceScopeId: "mailbox-a",
    sourceRecordId: "message-1",
    sourceVersion: "2026-08-09T00:00:00Z",
    sourceUri: "https://provider.example/messages/message-1",
    capturedAt: "2026-08-09T01:00:00Z",
    content: { subject: "Support", body: { content: "Please call", type: "text" } },
    policy
  });
  const reordered = createCommunicationEvidenceEnvelope({
    sourceSystemId: "provider-a",
    sourceScopeId: "mailbox-a",
    sourceRecordId: "message-1",
    sourceVersion: "2026-08-09T00:00:00Z",
    sourceUri: "https://provider.example/messages/message-1",
    capturedAt: "2026-08-09T02:00:00Z",
    content: { body: { type: "text", content: "Please call" }, subject: "Support" },
    policy
  });
  assert.equal(first.evidenceId, reordered.evidenceId);
  assert.equal(first.evidenceContentSha256, reordered.evidenceContentSha256);
  assert.equal(first.evidenceImmutable, true);
  assert.equal(first.evidenceCapturedAt, "2026-08-09T01:00:00.000Z");

  const changed = createCommunicationEvidenceEnvelope({
    sourceSystemId: "provider-a",
    sourceScopeId: "mailbox-a",
    sourceRecordId: "message-1",
    sourceVersion: "2026-08-09T00:01:00Z",
    sourceUri: "https://provider.example/messages/message-1",
    capturedAt: "2026-08-09T02:00:00Z",
    content: { subject: "Support", body: { content: "Please call again", type: "text" } },
    policy
  });
  assert.notEqual(first.evidenceId, changed.evidenceId);
  assert.notEqual(first.evidenceContentSha256, changed.evidenceContentSha256);
});

test("communication evidence fails closed without governance or HTTPS provenance", () => {
  assert.deepEqual(communicationEvidencePolicyBlockers(undefined), [
    "Communication evidence policyId is required.",
    "Communication evidence retentionPolicyId is required.",
    "Communication evidence collectionAuthority is required.",
    "Communication evidence residency is required."
  ]);
  assert.throws(() => createCommunicationEvidenceEnvelope({
    sourceSystemId: "provider-a",
    sourceScopeId: "mailbox-a",
    sourceRecordId: "message-1",
    sourceVersion: "v1",
    sourceUri: "http://provider.example/messages/message-1",
    capturedAt: "2026-08-09T01:00:00Z",
    content: "message",
    policy
  }), /must use HTTPS/);
});

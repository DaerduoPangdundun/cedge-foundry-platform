import assert from "node:assert/strict";
import test from "node:test";
import type { DataConnectionSource } from "#shared/data-connection";
import {
  WINDCHILL_SOURCE_ACL_REVIEW_MARKING,
  sourceAclPublicationBlocker
} from "./source_acl_publication_policy.js";

test("Windchill mirror publication fails closed without reviewed source ACL parity", () => {
  assert.match(sourceAclPublicationBlocker(source()) ?? "", /Windchill sync is blocked/);
  assert.match(sourceAclPublicationBlocker(source({
    policyId: "connector:platform.windchill",
    markings: [WINDCHILL_SOURCE_ACL_REVIEW_MARKING],
    read: { actors: [], groups: ["engineering"] }
  })) ?? "", /named source security policy/);
  assert.match(sourceAclPublicationBlocker(source({
    policyId: "policy:windchill-engineering",
    markings: [WINDCHILL_SOURCE_ACL_REVIEW_MARKING],
    read: { actors: [], groups: [] }
  })) ?? "", /bounded read principal set/);
});

test("Windchill mirror publication accepts an explicit reviewed source ACL boundary", () => {
  assert.equal(sourceAclPublicationBlocker(source({
    policyId: "policy:windchill-engineering",
    markings: ["engineering", WINDCHILL_SOURCE_ACL_REVIEW_MARKING],
    read: { actors: [], groups: ["windchill-engineers"] }
  })), undefined);
});

test("non-Windchill connectors are unaffected", () => {
  assert.equal(sourceAclPublicationBlocker({ ...source(), kind: "postgres" }), undefined);
});

function source(security?: DataConnectionSource["security"]): DataConnectionSource {
  return {
    id: "source-windchill",
    name: "Windchill",
    kind: "windchill-wrs",
    status: "ready",
    runtime: "external_http",
    system: "PTC Windchill",
    description: "Windchill source",
    owner: "engineering",
    authMode: "basic",
    ontologyDataSources: ["ontology/windchill"],
    capabilities: [],
    syncIds: [],
    agentIds: [],
    webhookIds: [],
    ...(security ? { security } : {}),
    health: { configured: true, diagnostics: [] }
  };
}

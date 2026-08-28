import assert from "node:assert/strict";
import test from "node:test";

import {
  evaluateSingaporeMaritimeAuxiliarySources,
  normalizeSingaporeMaritimeAuxiliarySourceContracts
} from "./singapore_maritime_auxiliary_source_contract.mjs";

const contract = {
  contractId: "windchill-maritime-parts",
  kind: "windchill-wrs",
  runtime: "live_wrs_client",
  expectedCount: 2,
  allowedEndpointOrigins: ["http://windchill.internal"],
  allowedApiRoots: ["/Windchill/servlet/odata"],
  allowedStatuses: ["ready", "partial"],
  operationalUse: "nonproduction_auxiliary",
  securityPolicyId: "connector:platform.windchill",
  requiredSecurityMarkings: ["operational"],
  configurationOwnerCounts: { runtime: 1, project: 1 }
};

test("classifies only exact auxiliary Sources and their configuration owners", () => {
  const contracts = normalizeSingaporeMaritimeAuxiliarySourceContracts([contract]);
  const result = evaluateSingaporeMaritimeAuxiliarySources([
    source("runtime-source", "runtime", "ready"),
    source("project-source", "project", "partial"),
    { ...source("wrong-policy", "project", "ready"), security: { policyId: "wrong", markings: ["operational"] } }
  ], contracts, "project-one");

  assert.equal(result.ok, true);
  assert.deepEqual([...result.sourceIds].sort(), ["project-source", "runtime-source"]);
  assert.equal(result.results[0]?.ok, true);
});

test("fails closed when an expected auxiliary owner is absent", () => {
  const contracts = normalizeSingaporeMaritimeAuxiliarySourceContracts([contract]);
  const result = evaluateSingaporeMaritimeAuxiliarySources([
    source("project-source", "project", "ready")
  ], contracts, "project-one");

  assert.equal(result.ok, false);
  assert.equal(result.results[0]?.expectedCount, 2);
});

function source(id, configurationOwner, status) {
  return {
    id,
    kind: "windchill-wrs",
    runtime: "live_wrs_client",
    endpoint: "http://windchill.internal/Windchill/servlet/odata",
    status,
    security: {
      policyId: "connector:platform.windchill",
      markings: ["operational"]
    },
    projectBindings: [{
      projectId: "project-one",
      configurationOwner,
      configuration: { apiRoot: "/Windchill/servlet/odata" }
    }]
  };
}

test("keeps endpoint variants in separate configuration-driven contracts", () => {
  const contracts = normalizeSingaporeMaritimeAuxiliarySourceContracts([{
    ...contract,
    expectedCount: 1,
    configurationOwnerCounts: { project: 1 }
  }]);
  const result = evaluateSingaporeMaritimeAuxiliarySources([
    source("expected-api-root", "project", "ready"),
    {
      ...source("other-api-root", "project", "ready"),
      projectBindings: [{
        projectId: "project-one",
        configurationOwner: "project",
        configuration: { apiRoot: "/other" }
      }]
    }
  ], contracts, "project-one");

  assert.equal(result.ok, true);
  assert.deepEqual([...result.sourceIds], ["expected-api-root"]);
  assert.equal(result.results[0]?.operationalUse, "nonproduction_auxiliary");
});

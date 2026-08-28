import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { ActionSecurityBoundaryDefinition } from "#shared/actions";
import type { OntologyObjectTypeDefinition } from "#shared/ontology";
import {
  actionAccessConstraintsDiffer,
  actionReadSecurityBlockers,
  actionSecurityEvidence,
  actionWriteSecurityBlockers
} from "./action_security_authorization.js";

describe("Action read/write security authorization", () => {
  it("derives server-owned security evidence from matched object and property policies", () => {
    const evidence = actionSecurityEvidence(objectType(), {
      mode: "object_policy",
      objectPolicyIds: ["object-policy"],
      propertyPolicyIds: ["property-policy"]
    });
    assert.deepEqual(evidence, {
      coverage: "verified",
      mandatoryMarkingIds: ["need-to-know", "finance"],
      organizationIds: ["maritime"],
      classificationIds: ["secret"]
    });
  });

  it("blocks inputs above the read boundary", () => {
    const blockers = actionReadSecurityBlockers(boundary({
      classifications: ["internal"],
      markings: ["need-to-know"],
      organizations: ["maritime"]
    }), actionSecurityEvidence(objectType(), {
      mode: "object_policy",
      objectPolicyIds: ["object-policy"],
      propertyPolicyIds: []
    }), "Input vessel");
    assert.match(blockers.join(" "), /classification boundary: secret/);
  });

  it("requires every configured write minimum before mutation", () => {
    const blockers = actionWriteSecurityBlockers(boundary({
      classifications: ["secret", "regulated"],
      markings: ["need-to-know", "export-controlled"],
      organizations: ["maritime", "navy"]
    }), actionSecurityEvidence(objectType(), {
      mode: "object_policy",
      objectPolicyIds: ["object-policy"],
      propertyPolicyIds: []
    }), "Result vessel");
    assert.match(blockers.join(" "), /export-controlled/);
    assert.match(blockers.join(" "), /regulated/);
    assert.doesNotMatch(blockers.join(" "), /organization boundary/);
  });

  it("fails closed when datasource security cannot prove a configured boundary", () => {
    const datasource = {
      ...objectType(),
      security: { ...objectType().security!, inheritance: "datasource" as const }
    };
    const blockers = actionWriteSecurityBlockers(
      boundary({ markings: ["need-to-know"] }),
      actionSecurityEvidence(datasource, {
        mode: "datasource_policy",
        objectPolicyIds: [],
        propertyPolicyIds: []
      }),
      "Result vessel"
    );
    assert.match(blockers.join(" "), /cannot be verified/);
  });

  it("detects an explicit read/write declassification boundary", () => {
    assert.equal(actionAccessConstraintsDiffer({
      enabled: true,
      version: "read-write-v1",
      read: boundary({ classifications: ["secret"] }),
      write: boundary({ classifications: ["internal"] })
    }), true);
  });
});

function boundary(input: {
  classifications?: string[];
  markings?: string[];
  organizations?: string[];
}): ActionSecurityBoundaryDefinition {
  return {
    classification: { mode: "all", markingIds: input.classifications ?? [] },
    mandatoryMarkingIds: input.markings ?? [],
    organizationIds: input.organizations ?? []
  };
}

function objectType(): OntologyObjectTypeDefinition {
  return {
    id: "vessel",
    label: "Vessel",
    description: "Vessel",
    category: "entity",
    primaryKey: "id",
    displayField: "name",
    dataSources: [],
    properties: [],
    tools: [],
    security: {
      inheritance: "override",
      objectPolicies: [{
        id: "object-policy",
        label: "Object policy",
        status: "ready",
        markingIds: ["need-to-know"],
        organizationIds: ["maritime"],
        classificationIds: ["secret"]
      }],
      propertyPolicies: [{
        id: "property-policy",
        label: "Property policy",
        status: "ready",
        markingIds: ["finance"]
      }]
    }
  };
}

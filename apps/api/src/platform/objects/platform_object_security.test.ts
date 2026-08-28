import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { OntologyObjectTypeDefinition } from "#shared/ontology";
import type { PlatformObjectRecord, PlatformObjectSetAccessRequest } from "#shared/objects";
import { authorizePlatformObjectRecord } from "./platform_object_security.js";

describe("platform object cell security", () => {
  it("hides the whole object when a mandatory object marking is missing", () => {
    const result = authorizePlatformObjectRecord(record(), objectType(), access({ markingIds: [] }));
    assert.equal(result.decision.ok, false);
    assert.equal(result.record, undefined);
    assert.match(result.decision.reason, /object-main denied access/i);
  });

  it("does not grant unrestricted data access from legacy role names or policy-management permission", () => {
    for (const principal of [
      { roles: ["admin"] },
      { roles: ["security"] },
      { permissions: ["ontology.object-security.manage"] }
    ]) {
      const result = authorizePlatformObjectRecord(record(), objectType(), access(principal));
      assert.equal(result.decision.ok, false);
      assert.equal(result.record, undefined);
    }
  });

  it("does not let platform administration bypass object and property security", () => {
    const result = authorizePlatformObjectRecord(
      record(),
      objectType(),
      access({ permissions: ["platform.admin"] })
    );
    assert.equal(result.decision.ok, false);
    assert.equal(result.record, undefined);
  });

  it("fails closed for retired role or permission requirements in a published row policy", () => {
    for (const principalRequirements of [
      { roleIds: ["operator"] },
      { permissionIds: ["ontology.read"] }
    ]) {
      const definition = objectType();
      definition.security!.objectPolicies[0]!.principalRequirements = principalRequirements;
      const result = authorizePlatformObjectRecord(
        record(),
        definition,
        access({
          roles: ["operator"],
          permissions: ["ontology.read"],
          markingIds: ["VIP"],
          organizationIds: ["acme"]
        })
      );
      assert.equal(result.decision.ok, false);
    }
  });

  it("fails closed when a published condition reads retired role authority", () => {
    const definition = objectType();
    definition.security!.objectPolicies[0]!.condition = {
      kind: "comparison",
      left: { kind: "principal", attribute: "roles" },
      operator: "contains",
      right: { kind: "literal", value: "operator" }
    };
    const result = authorizePlatformObjectRecord(
      record(),
      definition,
      access({
        roles: ["operator"],
        markingIds: ["VIP"],
        organizationIds: ["acme"]
      })
    );
    assert.equal(result.decision.ok, false);
  });

  it("returns null for protected properties while preserving the visible object", () => {
    const result = authorizePlatformObjectRecord(
      record(),
      objectType(),
      access({ markingIds: ["VIP"], organizationIds: ["acme"] })
    );
    assert.equal(result.decision.ok, true);
    assert.equal(result.record?.properties.name, "Ada");
    assert.equal(result.record?.properties.phone, null);
    assert.equal(result.record?.displayName, undefined);
    assert.deepEqual(result.record?.spatial?.pointBindings, []);
    assert.deepEqual(result.record?.timeSeries?.properties, {});
    assert.deepEqual(result.record?.security?.redactedPropertyIds, ["phone", "longitude", "latitude", "risk"]);
  });

  it("evaluates object values against verified principal attributes", () => {
    const definition = objectType();
    definition.security!.objectPolicies[0]!.condition = {
      kind: "comparison",
      left: { kind: "object_property", propertyId: "ownerId" },
      operator: "equals",
      right: { kind: "principal", attribute: "employeeId" }
    };
    const allowed = authorizePlatformObjectRecord(
      record(),
      definition,
      access({
        markingIds: ["VIP"],
        organizationIds: ["acme"],
        attributes: { employeeId: "employee-1" }
      })
    );
    assert.equal(allowed.decision.ok, true);

    const denied = authorizePlatformObjectRecord(
      record(),
      definition,
      access({
        markingIds: ["VIP"],
        organizationIds: ["acme"],
        attributes: { employeeId: "employee-2" }
      })
    );
    assert.equal(denied.decision.ok, false);
  });

  it("compares list-valued policy inputs structurally", () => {
    const definition = objectType();
    definition.security!.objectPolicies[0]!.condition = {
      kind: "comparison",
      left: { kind: "principal", attribute: "regions" },
      operator: "equals",
      right: { kind: "literal", value: ["north", "east"] }
    };
    const allowed = authorizePlatformObjectRecord(
      record(),
      definition,
      access({
        markingIds: ["VIP"],
        organizationIds: ["acme"],
        attributes: { regions: ["north", "east"] }
      })
    );
    assert.equal(allowed.decision.ok, true);
  });

  it("fails closed when the primary key is assigned to a property policy", () => {
    const definition = objectType();
    definition.security!.propertyPolicies[0]!.propertyIds = ["id"];
    const result = authorizePlatformObjectRecord(
      record(),
      definition,
      access({ markingIds: ["VIP", "PII"], organizationIds: ["acme"] })
    );
    assert.equal(result.decision.ok, false);
    assert.match(result.decision.reason, /primary key/i);
  });

  it("fails closed when one property belongs to multiple active property policies", () => {
    const definition = objectType();
    definition.security!.propertyPolicies.push({
      id: "property-overlap",
      label: "Overlapping property policy",
      status: "ready",
      propertyIds: ["phone"]
    });
    const result = authorizePlatformObjectRecord(
      record(),
      definition,
      access({ markingIds: ["VIP", "PII"], organizationIds: ["acme"] })
    );
    assert.equal(result.decision.ok, false);
    assert.match(result.decision.reason, /more than one/i);
  });

  it("fails closed for unknown object types and unproved datasource delegation", () => {
    assert.equal(authorizePlatformObjectRecord(record(), undefined, access({})).decision.ok, false);
    const definition = objectType();
    definition.security = {
      inheritance: "datasource",
      objectPolicies: [],
      propertyPolicies: []
    };
    const delegated = authorizePlatformObjectRecord(record(), definition, access({}));
    assert.equal(delegated.decision.ok, false);
    assert.match(delegated.decision.reason, /ACL evidence/);
    const proved = authorizePlatformObjectRecord(record(), definition, {
      ...access({}),
      datasourceAccess: { source: "project_acl", projectIds: ["project-one"] }
    });
    assert.equal(proved.decision.ok, true);
    assert.equal(proved.record?.security?.mode, "datasource_policy");
  });
});

function access(
  principal: NonNullable<PlatformObjectSetAccessRequest["principal"]>
): PlatformObjectSetAccessRequest {
  return {
    mode: "read",
    projectId: "project-one",
    principal: { id: "user-1", ...principal }
  };
}

function objectType(): OntologyObjectTypeDefinition {
  return {
    id: "Passenger",
    label: "Passenger",
    description: "Secured passenger",
    category: "transportation",
    primaryKey: "id",
    displayField: "phone",
    projectId: "project-one",
    dataSources: ["passengers"],
    properties: [
      { id: "id", label: "ID", type: "string", required: true },
      { id: "name", label: "Name", type: "string" },
      { id: "phone", label: "Phone", type: "string" },
      { id: "ownerId", label: "Owner", type: "string" },
      { id: "longitude", label: "Longitude", type: "double" },
      { id: "latitude", label: "Latitude", type: "double" },
      { id: "risk", label: "Risk", type: "double" }
    ],
    tools: [],
    security: {
      inheritance: "override",
      objectPolicies: [{
        id: "object-main",
        label: "VIP passenger access",
        status: "ready",
        markingIds: ["VIP"],
        organizationIds: ["acme"]
      }],
      propertyPolicies: [{
        id: "property-pii",
        label: "PII properties",
        status: "ready",
        propertyIds: ["phone", "longitude", "latitude", "risk"],
        markingIds: ["PII"]
      }]
    }
  };
}

function record(): PlatformObjectRecord {
  return {
    objectTypeId: "Passenger",
    objectId: "passenger-1",
    displayName: "+1-555-0100",
    source: { dataSourceId: "dataset:project-one:passengers" },
    properties: {
      id: "passenger-1",
      name: "Ada",
      phone: "+1-555-0100",
      ownerId: "employee-1",
      longitude: 10,
      latitude: 20,
      risk: 0.8
    },
    spatial: {
      pointBindings: [{
        bindingId: "location",
        longitudePropertyId: "longitude",
        latitudePropertyId: "latitude"
      }]
    },
    timeSeries: {
      properties: {
        risk: [{ timestamp: "2026-08-11T00:00:00.000Z", value: 0.8 }]
      }
    }
  };
}

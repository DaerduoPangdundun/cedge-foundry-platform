import assert from "node:assert/strict";
import test from "node:test";
import {
  assertProjectAccessElevation,
  projectAccessAuditEvidence,
  projectAccessIsElevated,
  projectManageAccessElevation,
  projectServiceAccessElevation,
  projectTestServiceAccessElevation
} from "./platform_project_access_elevation.js";
import {
  PLATFORM_PROJECT_SERVICE_ELEVATION_CAPABILITIES,
  PLATFORM_PROJECT_SERVICE_ELEVATION_REGISTRY
} from "./platform_project_service_elevation_registry.js";

test("service elevation registry has unique identities, exact purposes, and bounded capabilities", () => {
  assert.equal(Object.isFrozen(PLATFORM_PROJECT_SERVICE_ELEVATION_REGISTRY), true);
  const serviceIds = new Set<string>();
  const knownCapabilities = new Set<string>(PLATFORM_PROJECT_SERVICE_ELEVATION_CAPABILITIES);
  for (const policy of PLATFORM_PROJECT_SERVICE_ELEVATION_REGISTRY) {
    assert.equal(Object.isFrozen(policy), true);
    assert.equal(Object.isFrozen(policy.purposes), true);
    assert.equal(serviceIds.has(policy.serviceId), false, `duplicate service identity ${policy.serviceId}`);
    serviceIds.add(policy.serviceId);
    assert.ok(policy.owner.startsWith("apps/api/src/"));
    assert.ok(policy.purposes.length > 0);
    const reasons = new Set<string>();
    for (const purpose of policy.purposes) {
      assert.equal(Object.isFrozen(purpose), true);
      assert.equal(Object.isFrozen(purpose.capabilities), true);
      assert.ok(["tenant", "project", "resource"].includes(purpose.scope));
      assert.equal(reasons.has(purpose.reason), false, `duplicate purpose ${policy.serviceId}:${purpose.reason}`);
      reasons.add(purpose.reason);
      assert.ok(purpose.capabilities.length > 0);
      assert.equal(new Set(purpose.capabilities).size, purpose.capabilities.length);
      assert.ok(purpose.capabilities.every((capability) => knownCapabilities.has(capability)));
    }
  }
  assert.equal(serviceIds.size, 16);
});

test("project permission elevation is bound to its verified principal", () => {
  const access = { actor: "manager-1", ...projectManageAccessElevation("manager-1") };
  assert.deepEqual(assertProjectAccessElevation(access), access.elevation);
  assert.throws(
    () => assertProjectAccessElevation({ ...access, actor: "different-user" }),
    /does not match the verified actor/
  );
});

test("naked unrestricted project access fails closed", () => {
  assert.throws(
    () => assertProjectAccessElevation({ actor: "manager-1", unrestricted: true }),
    /requires authorization evidence/
  );
});

test("service elevation requires a registered identity and purpose", () => {
  assert.throws(
    () => projectServiceAccessElevation(
      "platform:pipeline-build-scheduler",
      "execute approved pipeline build schedule"
    ),
    /project service elevation project is invalid/
  );
  const access = projectServiceAccessElevation(
    "platform:pipeline-build-scheduler",
    "execute approved pipeline build schedule",
    { projectId: "project-one", resourceId: "pipeline-one", resourceType: "data-pipeline" }
  );
  const target = { projectId: "project-one", resourceId: "pipeline-one", resourceType: "data-pipeline" };
  assert.deepEqual(assertProjectAccessElevation(access, "resource.read", target), access.elevation);
  assert.equal(projectAccessIsElevated(access, "resource.read", target), true);
  assert.throws(
    () => projectAccessIsElevated(access, "resource.delete", target),
    /does not allow capability 'resource.delete'/
  );
  assert.throws(
    () => projectAccessIsElevated(access, "resource.read", { ...target, projectId: "project-two" }),
    /does not allow the requested project/
  );
  assert.throws(
    () => projectAccessIsElevated(access, "resource.read", { ...target, resourceId: "pipeline-two" }),
    /does not allow the requested resource/
  );
  assert.throws(
    () => projectAccessIsElevated(access, "resource.read"),
    /requires an explicit access target/
  );
  assert.throws(
    () => projectServiceAccessElevation(
      "pipeline-scheduler" as never,
      "execute approved build schedule" as never
    ),
    /not registered/
  );
});

test("Marketplace installation elevation can build declared datasets without broad runtime powers", () => {
  const target = { projectId: "project-shrimp-mobile" };
  const access = projectServiceAccessElevation(
    "mobile-workspace-provisioning",
    "install entitled mobile workspace product",
    target
  );
  assert.equal(projectAccessIsElevated(access, "pipeline.execute", target), true);
  assert.throws(
    () => projectAccessIsElevated(access, "agent.execute", target),
    /does not allow capability 'agent.execute'/
  );
  assert.throws(
    () => projectAccessIsElevated(access, "resource.delete", target),
    /does not allow capability 'resource.delete'/
  );
});

test("issued elevation evidence is immutable and remains bound to its issued fields", () => {
  const access = projectServiceAccessElevation(
    "pipeline-event-replay-governance-scheduler",
    "scan pipeline event replay resources",
    { projectId: "project-one" }
  );
  assert.equal(Object.isFrozen(access.elevation), true);
  assert.throws(
    () => {
      (access.elevation as { reason: string }).reason = "evaluate pipeline event replay governance";
    },
    /read only|Cannot assign/
  );
  assert.equal(projectAccessIsElevated(access, "resource.read", { projectId: "project-one" }), true);
  assert.throws(
    () => projectAccessIsElevated(access, "resource.read", { projectId: "project-two" }),
    /does not allow the requested project/
  );
  assert.throws(
    () => projectAccessIsElevated(access, "resource.write"),
    /does not allow capability 'resource.write'/
  );
});

test("test-only service elevation still validates identity and purpose text", () => {
  assert.throws(
    () => projectTestServiceAccessElevation("pipeline-scheduler", " "),
    /reason is invalid/
  );
});

test("structurally forged permission and service elevation evidence fails closed", () => {
  assert.throws(
    () => assertProjectAccessElevation({
      actor: "manager-1",
      unrestricted: true,
      elevation: {
        kind: "platform_permission",
        principalId: "manager-1",
        permission: "project.manage",
        reason: "project.manage"
      }
    }),
    /trusted server boundary/
  );
  assert.throws(
    () => assertProjectAccessElevation({
      actor: "pipeline-scheduler",
      unrestricted: true,
      elevation: {
        kind: "service",
        serviceId: "pipeline-scheduler",
        reason: "execute approved build schedule",
        scope: { kind: "tenant" }
      }
    }),
    /trusted server boundary/
  );
});

test("elevation evidence without elevated access fails closed", () => {
  const elevated = projectManageAccessElevation("manager-1");
  assert.throws(
    () => assertProjectAccessElevation({ actor: "manager-1", elevation: elevated.elevation }),
    /requires unrestricted access/
  );
});

test("project access audit evidence retains principal and service responsibility", () => {
  assert.deepEqual(projectAccessAuditEvidence({ actor: "member-1", actorGroups: ["group-b", "group-a"] }), {
    kind: "project_access",
    mode: "membership",
    actor: "member-1",
    actorGroups: ["group-a", "group-b"]
  });
  const serviceAccess = {
    ...projectServiceAccessElevation(
      "platform:pipeline-build-scheduler",
      "execute approved pipeline build schedule",
      { projectId: "project-one", resourceId: "pipeline-one", resourceType: "data-pipeline" }
    ),
    actor: "requesting-user"
  };
  assert.deepEqual(projectAccessAuditEvidence(serviceAccess), {
    kind: "project_access",
    mode: "elevated",
    actor: "requesting-user",
    elevation: serviceAccess.elevation
  });
  assert.deepEqual(projectAccessAuditEvidence(serviceAccess, "resource.read", {
    projectId: "project-one",
    resourceId: "pipeline-one",
    resourceType: "data-pipeline"
  }), {
    kind: "project_access",
    mode: "elevated",
    actor: "requesting-user",
    capability: "resource.read",
    elevation: serviceAccess.elevation
  });
});

import assert from "node:assert/strict";
import test from "node:test";
import {
  platformObjectSetDerivedMembershipVersion,
  platformObjectSetQueryMembershipVersion
} from "./platform_object_set_membership_version.js";
import { TRUSTED_OBJECT_INDEX_MAINTENANCE_SECURITY } from "./platform_object_index_security_plan.js";

test("Saved ObjectSet membership version is invariant across result pagination", () => {
  const firstPage = platformObjectSetQueryMembershipVersion({
    snapshotId: "snapshot-one",
    query: {
      security: TRUSTED_OBJECT_INDEX_MAINTENANCE_SECURITY,
      organizationId: "org-one",
      spaceId: "space-one",
      projectId: "project-one",
      objectTypeId: "MaritimeLocation",
      filters: { locationType: { operator: "in", value: ["berth", "port"] } },
      limit: 25
    }
  });
  const nextPage = platformObjectSetQueryMembershipVersion({
    snapshotId: "snapshot-one",
    query: {
      security: TRUSTED_OBJECT_INDEX_MAINTENANCE_SECURITY,
      organizationId: "org-one",
      spaceId: "space-one",
      projectId: "project-one",
      objectTypeId: "MaritimeLocation",
      filters: { locationType: { operator: "in", value: ["berth", "port"] } },
      limit: 100,
      cursor: "opaque-page-cursor"
    }
  });

  assert.equal(firstPage, nextPage);
  assert.match(firstPage, /^membership-v3:/);
});

test("binds derived membership to source membership, snapshot, and link algebra", () => {
  const derivation = {
    kind: "link_targets" as const,
    sourceObjectSetId: "saved-port-calls",
    linkTypeIds: ["portcall-vessel"],
    targetObjectTypeId: "Vessel",
    direction: "outgoing" as const
  };
  const base = platformObjectSetDerivedMembershipVersion({
    snapshotId: "snapshot-one",
    sourceMembershipVersion: "membership-v3:source-one",
    derivation,
    projectId: "project-one"
  });
  const changedSource = platformObjectSetDerivedMembershipVersion({
    snapshotId: "snapshot-one",
    sourceMembershipVersion: "membership-v3:source-two",
    derivation,
    projectId: "project-one"
  });
  const changedLinks = platformObjectSetDerivedMembershipVersion({
    snapshotId: "snapshot-one",
    sourceMembershipVersion: "membership-v3:source-one",
    derivation: { ...derivation, linkTypeIds: ["portcall-arrival-port"] },
    projectId: "project-one"
  });
  assert.match(base, /^membership-v4:/);
  assert.notEqual(base, changedSource);
  assert.notEqual(base, changedLinks);
});

test("Saved ObjectSet membership version changes with snapshot or governed query", () => {
  const base = platformObjectSetQueryMembershipVersion({
    snapshotId: "snapshot-one",
    query: { security: TRUSTED_OBJECT_INDEX_MAINTENANCE_SECURITY, organizationId: "org-one", spaceId: "space-one", projectId: "project-one", objectTypeId: "PortCall" }
  });
  const nextSnapshot = platformObjectSetQueryMembershipVersion({
    snapshotId: "snapshot-two",
    query: { security: TRUSTED_OBJECT_INDEX_MAINTENANCE_SECURITY, organizationId: "org-one", spaceId: "space-one", projectId: "project-one", objectTypeId: "PortCall" }
  });
  const nextProject = platformObjectSetQueryMembershipVersion({
    snapshotId: "snapshot-one",
    query: { security: TRUSTED_OBJECT_INDEX_MAINTENANCE_SECURITY, organizationId: "org-one", spaceId: "space-one", projectId: "project-two", objectTypeId: "PortCall" }
  });

  assert.notEqual(base, nextSnapshot);
  assert.notEqual(base, nextProject);
});

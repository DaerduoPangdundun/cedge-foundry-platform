import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  PLATFORM_PERMISSION_ONTOLOGY_EDIT,
  PLATFORM_PERMISSION_ONTOLOGY_PUBLISH,
  PLATFORM_PERMISSION_ONTOLOGY_REVIEW,
  hasPlatformPermission,
  platformAuthAuthorizationModel,
  type PlatformAuthUser
} from "./platform_auth.js";

describe("ontology authorization grants", () => {
  it("publishes separate edit, review, and publish grants", () => {
    const ids = new Set(platformAuthAuthorizationModel().permissions.map((permission) => permission.id));
    assert.equal(ids.has(PLATFORM_PERMISSION_ONTOLOGY_EDIT), true);
    assert.equal(ids.has(PLATFORM_PERMISSION_ONTOLOGY_REVIEW), true);
    assert.equal(ids.has(PLATFORM_PERMISSION_ONTOLOGY_PUBLISH), true);
  });

  it("does not infer review or publish authority from edit authority", () => {
    const editor = user([PLATFORM_PERMISSION_ONTOLOGY_EDIT]);
    assert.equal(hasPlatformPermission(editor, PLATFORM_PERMISSION_ONTOLOGY_EDIT), true);
    assert.equal(hasPlatformPermission(editor, PLATFORM_PERMISSION_ONTOLOGY_REVIEW), false);
    assert.equal(hasPlatformPermission(editor, PLATFORM_PERMISSION_ONTOLOGY_PUBLISH), false);
  });
});

function user(permissions: string[]): PlatformAuthUser {
  const now = new Date(0).toISOString();
  return {
    userId: "ontology-user",
    username: "ontology-user",
    displayName: "Ontology User",
    status: "active",
    roles: [],
    groups: [],
    permissions,
    createdAt: now,
    updatedAt: now
  };
}

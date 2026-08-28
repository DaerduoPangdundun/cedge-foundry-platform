import { describe, expect, it } from "vitest";
import type { FileExplorerRecord, PlatformAuthSessionResponse } from "../../../shared/types";
import {
  ontologyDraftActionAllowed,
  ontologyProjectCapabilities
} from "../../../shared/ontology-authorization-model";

describe("ontologyProjectCapabilities", () => {
  it("fails closed without an authenticated principal", () => {
    expect(ontologyProjectCapabilities(null, project("owner"))).toEqual({
      projectWritable: false,
      manageDefinitionAccess: false,
      edit: false,
      review: false,
      publish: false,
      manageObjectSecurity: false
    });
  });

  it("requires project owners to retain matching account permissions", () => {
    expect(ontologyProjectCapabilities(session([]), project("owner"))).toEqual({
      projectWritable: true,
      manageDefinitionAccess: false,
      edit: false,
      review: false,
      publish: false,
      manageObjectSecurity: false
    });
    expect(ontologyProjectCapabilities(session([
      "ontology.edit",
      "ontology.review",
      "ontology.publish",
      "ontology.object-security.manage"
    ]), project("owner"))).toEqual({
      projectWritable: true,
      manageDefinitionAccess: true,
      edit: true,
      review: true,
      publish: true,
      manageObjectSecurity: true
    });
  });

  it("keeps edit, review, publish, and object security independent for members", () => {
    const capabilities = ontologyProjectCapabilities(
      session(["ontology.edit", "ontology.object-security.manage"]),
      project("member", ["ontology.edit", "ontology.object-security.manage"])
    );
    expect(capabilities).toEqual({
      projectWritable: true,
      manageDefinitionAccess: true,
      edit: true,
      review: false,
      publish: false,
      manageObjectSecurity: true
    });
    expect(ontologyDraftActionAllowed(capabilities, "validate")).toBe(true);
    expect(ontologyDraftActionAllowed(capabilities, "review")).toBe(true);
    expect(ontologyDraftActionAllowed(capabilities, "reject")).toBe(false);
    expect(ontologyDraftActionAllowed(capabilities, "publish")).toBe(false);
  });

  it("intersects delegated permissions with project write access", () => {
    expect(ontologyProjectCapabilities(
      session(["ontology.edit", "ontology.review", "ontology.publish"]),
      project("viewer")
    )).toEqual({
      projectWritable: false,
      manageDefinitionAccess: false,
      edit: false,
      review: false,
      publish: false,
      manageObjectSecurity: false
    });
  });

  it("does not let an account-wide permission leak into another writable project", () => {
    expect(ontologyProjectCapabilities(
      session(["ontology.edit"]),
      project("member")
    ).edit).toBe(false);
  });

  it("does not let project delegation replace the matching account permission", () => {
    expect(ontologyProjectCapabilities(
      session([]),
      project("member", ["ontology.edit"])
    ).edit).toBe(false);
  });

  it("does not trust the persisted project role when the current principal is only a member", () => {
    const candidate = project("member", []);
    candidate.role = "owner";
    expect(ontologyProjectCapabilities(session(["ontology.edit"]), candidate)).toMatchObject({
      projectWritable: true,
      edit: false
    });
  });

  it("does not let platform administration replace project-side ontology authority", () => {
    expect(ontologyProjectCapabilities(session(["platform.admin"]), project("viewer"))).toMatchObject({
      projectWritable: true,
      manageDefinitionAccess: false,
      edit: false,
      review: false,
      publish: false,
      manageObjectSecurity: false
    });
    expect(ontologyProjectCapabilities(
      session(["platform.admin"]),
      project("member", ["ontology.edit"])
    ).edit).toBe(true);
  });
});

function session(permissions: string[]): PlatformAuthSessionResponse {
  return {
    authenticated: true,
    principal: {
      id: "user-one",
      source: "verified_session",
      roles: [],
      groups: [],
      permissions
    }
  } as unknown as PlatformAuthSessionResponse;
}

function project(
  role: FileExplorerRecord["role"],
  capabilities: string[] = []
): FileExplorerRecord {
  return {
    id: "project-one",
    kind: "project",
    name: "Project One",
    portfolio: "Tests",
    role,
    icon: "folder-close",
    payload: {
      members: [{ principalId: "user-one", role, capabilities }]
    }
  };
}

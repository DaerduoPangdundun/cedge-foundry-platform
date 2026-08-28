import { describe, expect, it } from "vitest";
import type { PlatformProjectEffectiveAccess, PlatformProjectRecord } from "./types";
import {
  fileProjectCanManage,
  fileProjectCanManageMembers,
  fileProjectCanWriteResources,
  projectRecordToFileRecord
} from "./project-records";

describe("project record effective access", () => {
  it("does not authorize from a stale persisted owner role", () => {
    const row = projectRecordToFileRecord(project({
      role: "viewer",
      source: "membership",
      matchedMemberPrincipalIds: ["user-one"],
      canReadResources: true,
      canWriteResources: false,
      canManageProject: false,
      canManageMembers: false
    }));

    expect(row.role).toBe("viewer");
    expect(fileProjectCanWriteResources(row)).toBe(false);
    expect(fileProjectCanManage(row)).toBe(false);
  });

  it("fails closed when the server does not provide effective access", () => {
    const { effectiveAccess: _effectiveAccess, ...withoutEffectiveAccess } = project({
      role: "owner",
      source: "membership",
      matchedMemberPrincipalIds: ["user-one"],
      canReadResources: true,
      canWriteResources: true,
      canManageProject: true,
      canManageMembers: true
    });
    const row = projectRecordToFileRecord(withoutEffectiveAccess);

    expect(row.role).toBe("viewer");
    expect(fileProjectCanWriteResources(row)).toBe(false);
    expect(fileProjectCanManage(row)).toBe(false);
    expect(fileProjectCanManageMembers(row)).toBe(false);
  });

  it("uses server-derived group membership access for project resources", () => {
    const row = projectRecordToFileRecord(project({
      role: "member",
      source: "membership",
      matchedMemberPrincipalIds: ["ontology-editors"],
      canReadResources: true,
      canWriteResources: true,
      canManageProject: false,
      canManageMembers: false
    }));

    expect(row.role).toBe("member");
    expect(fileProjectCanWriteResources(row)).toBe(true);
    expect(fileProjectCanManage(row)).toBe(false);
  });

  it("keeps platform permission access separate from project membership role", () => {
    const row = projectRecordToFileRecord(project({
      role: null,
      source: "platform_permission",
      matchedMemberPrincipalIds: [],
      canReadResources: true,
      canWriteResources: true,
      canManageProject: true,
      canManageMembers: true
    }));

    expect(row.role).toBe("viewer");
    expect(fileProjectCanWriteResources(row)).toBe(true);
    expect(fileProjectCanManage(row)).toBe(true);
  });
});

function project(effectiveAccess: PlatformProjectEffectiveAccess): PlatformProjectRecord {
  return {
    projectId: "project-one",
    name: "Project One",
    portfolio: "Tests",
    role: "owner",
    status: "active",
    icon: "folder-close",
    createdAt: "2026-08-11T00:00:00.000Z",
    createdBy: "owner-one",
    updatedAt: "2026-08-11T00:00:00.000Z",
    updatedBy: "owner-one",
    tags: [],
    members: [],
    effectiveAccess
  };
}

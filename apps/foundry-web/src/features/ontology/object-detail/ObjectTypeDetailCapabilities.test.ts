import { describe, expect, it } from "vitest";
import type { ObjectType } from "../../../shared/types";
import { objectTypeDetailCapabilities } from "./ObjectTypeDetailCapabilities";

describe("object type detail capabilities", () => {
  it("routes published object deletion through governed preflight", () => {
    expect(objectTypeDetailCapabilities(objectType())).toMatchObject({
      configurationLocked: false,
      deleteMode: "published_preflight",
      canOpenObjectExplorer: true
    });
  });

  it("allows an in-review draft to be discarded but keeps its configuration immutable", () => {
    expect(objectTypeDetailCapabilities(objectType({
      localDraft: true,
      draftId: "draft-1",
      draftStatus: "in_review"
    }))).toMatchObject({
      configurationLocked: true,
      deleteLabelKey: "detail.discardObjectTypeDraft",
      deleteMode: "discard_draft",
      canOpenObjectExplorer: false
    });
  });

  it("fails closed when a local draft has no governed draft identity", () => {
    expect(objectTypeDetailCapabilities(objectType({ localDraft: true }))).toMatchObject({
      deleteMode: "unavailable",
      canOpenObjectExplorer: false
    });
  });
});

function objectType(patch: Partial<ObjectType> = {}): ObjectType {
  return {
    id: "PortCall",
    name: "Port call",
    primaryKey: "id",
    displayField: "id",
    keyProperties: ["id"],
    properties: [{ id: "id", label: "ID", type: "string", required: true }],
    ...patch
  } as ObjectType;
}

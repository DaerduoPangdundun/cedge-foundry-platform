import { describe, expect, it } from "vitest";
import {
  objectExplorerObjectTypeRoute,
  objectExplorerObjectTypeTarget,
  objectExplorerRecordRoute,
  objectExplorerRecordTarget
} from "./objectExplorerRoute";

describe("Object Explorer record routes", () => {
  it("opens an object type without fabricating a record id", () => {
    expect(objectExplorerObjectTypeRoute(
      "https://example.test/foundry/?section=ontology&projectId=project-one&objectTypeId=PortCall",
      { objectTypeId: "Port Call" }
    )).toBe(
      "/foundry/?section=objectExplorer&projectId=project-one&objectExplorerObjectTypeId=Port+Call"
    );
    expect(objectExplorerObjectTypeTarget(
      "?section=objectExplorer&objectExplorerObjectTypeId=Port+Call"
    )).toBe("Port Call");
  });

  it("builds a project-scoped record deep link without carrying Map resource state", () => {
    expect(objectExplorerRecordRoute(
      "http://127.0.0.1:5174/foundry/?section=map&projectId=project-one&resourceId=map-one&resourceType=runtime-map",
      {
        projectId: "project-one",
        objectTypeId: "Port Call",
        objectId: "call/one"
      }
    )).toBe(
      "/foundry/?section=objectExplorer&projectId=project-one"
      + "&objectExplorerObjectTypeId=Port+Call&objectExplorerObjectId=call%2Fone"
    );
  });

  it("parses only complete bounded record targets", () => {
    expect(objectExplorerRecordTarget(
      "?objectExplorerObjectTypeId=Port+Call&objectExplorerObjectId=call%2Fone"
    )).toEqual({
      objectTypeId: "Port Call",
      objectId: "call/one"
    });
    expect(objectExplorerRecordTarget(
      "?objectExplorerObjectTypeId=PortCall"
    )).toBeNull();
    expect(objectExplorerRecordTarget(
      `?objectExplorerObjectTypeId=PortCall&objectExplorerObjectId=${"x".repeat(2_049)}`
    )).toBeNull();
  });
});

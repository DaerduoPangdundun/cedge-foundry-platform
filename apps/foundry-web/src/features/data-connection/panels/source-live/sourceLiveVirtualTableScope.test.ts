import { describe, expect, it } from "vitest";
import type { DataConnectionSource } from "#shared/data-connection";
import { sourceLiveVirtualTableScope } from "./sourceLiveVirtualTableScope";

describe("sourceLiveVirtualTableScope", () => {
  it("leaves the root Windchill source unscoped", () => {
    expect(sourceLiveVirtualTableScope(source(["source-windchill-wrs-core"]))).toEqual({
      labels: [],
      targetObjectTypeIds: []
    });
  });

  it("maps saved Windchill entity sets to mirrored object types", () => {
    expect(sourceLiveVirtualTableScope(source(["entityset:PrincipalMgmt/Users"]))).toEqual({
      labels: ["entityset:PrincipalMgmt/Users"],
      targetObjectTypeIds: ["entityset:PrincipalMgmt/Users"]
    });
  });

  it("maps Windchill domain scopes to all covered object types", () => {
    expect(sourceLiveVirtualTableScope(source(["domain:ProdMgmt"]))).toEqual({
      labels: ["domain:ProdMgmt"],
      targetObjectTypeIds: [
        "entityset:ProdMgmt/Parts",
        "entityset:ProdMgmt/PartUses",
        "entityset:ProdMgmt/PartAlternates",
        "entityset:ProdMgmt/PartRepresentations",
        "entityset:ProdMgmt/VendorParts",
        "entityset:ProdMgmt/ManufacturerParts",
        "entityset:ProdMgmt/SupplierParts"
      ]
    });
  });
});

function source(objectRefs: string[]): DataConnectionSource {
  return {
    id: "windchill-saved",
    name: "Windchill saved source",
    kind: "windchill-wrs",
    status: "ready",
    runtime: "external_http",
    system: "PTC Windchill",
    description: "",
    owner: "platform",
    authMode: "planned",
    ontologyDataSources: [],
    capabilities: [],
    syncIds: [],
    agentIds: [],
    webhookIds: [],
    objectRefs,
    health: {
      configured: true,
      diagnostics: []
    }
  };
}

import type { DataConnectionSource } from "#shared/data-connection";

export interface SourceLiveVirtualTableScope {
  labels: string[];
  targetObjectTypeIds: string[];
}

const WINDCHILL_SOURCE_OBJECT_REF = "source-windchill-wrs-core";

const WINDCHILL_DOMAIN_TARGETS: Record<string, string[]> = {
  "domain:CADDocumentMgmt": ["entityset:CADDocumentMgmt/CADDocuments", "entityset:CADDocumentMgmt/CADDocumentUses"],
  "domain:ChangeMgmt": [
    "entityset:ChangeMgmt/ChangeOrders",
    "entityset:ChangeMgmt/ChangeNotices",
    "entityset:ChangeMgmt/Changeables",
    "entityset:ChangeMgmt/RemoteChangeItems",
    "entityset:ChangeMgmt/ChangeTasks",
    "entityset:ChangeMgmt/GenericChangeRequests",
    "entityset:ChangeMgmt/ChangeRequests",
    "entityset:ChangeMgmt/ProblemReports",
    "entityset:ChangeMgmt/Variances",
    "entityset:ChangeMgmt/ChangeIssues"
  ],
  "domain:DataAdmin": ["entityset:DataAdmin/Containers", "entityset:DataAdmin/Folders", "entityset:DataAdmin/LifecycleStates", "entityset:DataAdmin/TypeDefinitions"],
  "domain:DocMgmt": ["entityset:DocMgmt/Documents", "entityset:DocMgmt/DocumentContents"],
  "domain:PrincipalMgmt": ["entityset:PrincipalMgmt/Groups", "entityset:PrincipalMgmt/Users", "entityset:PrincipalMgmt/LicenseGroups", "entityset:PrincipalMgmt/Principals", "entityset:PrincipalMgmt/Organizations"],
  "domain:ProdMgmt": ["entityset:ProdMgmt/Parts", "entityset:ProdMgmt/PartUses", "entityset:ProdMgmt/PartAlternates", "entityset:ProdMgmt/PartRepresentations", "entityset:ProdMgmt/VendorParts", "entityset:ProdMgmt/ManufacturerParts", "entityset:ProdMgmt/SupplierParts"]
};

export function sourceLiveVirtualTableScope(source: DataConnectionSource): SourceLiveVirtualTableScope {
  const objectRefs = source.objectRefs?.filter((objectRef) => objectRef !== WINDCHILL_SOURCE_OBJECT_REF) ?? [];
  if (!objectRefs.length) {
    return {
      labels: [],
      targetObjectTypeIds: []
    };
  }
  return {
    labels: unique(objectRefs),
    targetObjectTypeIds: unique(objectRefs.flatMap((objectRef) => {
      if (objectRef.startsWith("entityset:")) return [objectRef];
      return WINDCHILL_DOMAIN_TARGETS[objectRef] ?? [];
    }))
  };
}

function unique(values: string[]): string[] {
  return Array.from(new Set(values.map((value) => value.trim()).filter(Boolean)));
}

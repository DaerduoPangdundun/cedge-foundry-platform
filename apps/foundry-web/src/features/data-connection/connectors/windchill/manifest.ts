export interface WindchillConnectorFieldDescriptor {
  name: string;
  label: string;
  type: "text" | "password" | "multiline";
  required: boolean;
  runtimeOnly: boolean;
  help: string;
}

export interface WindchillConnectorDescriptor {
  connectorId: string;
  sourceTypeId: string;
  name: string;
  vendor: string;
  category: string;
  protocol: string;
  runtimePlacement: "connector_service";
  operations: string[];
  syncProfiles: Array<{
    syncId: string;
    label: string;
    objectRefs: string[];
  }>;
  setupFields: WindchillConnectorFieldDescriptor[];
  previewObjectRefs: string[];
  objectFamilies: Array<{
    id: string;
    label: string;
    entitySets: string[];
    normalizedFields: string[];
  }>;
  guardrails: string[];
}

export const windchillConnectorDescriptor: WindchillConnectorDescriptor = {
  connectorId: "platform.windchill",
  sourceTypeId: "windchill-wrs",
  name: "PTC Windchill WRS/OData",
  vendor: "PTC",
  category: "PLM and manufacturing",
  protocol: "REST/OData",
  runtimePlacement: "connector_service",
  operations: ["testConnection", "discoverSources", "inspectSchema", "previewRecords", "planSync", "runSync"],
  syncProfiles: [
    {
      syncId: "sync-windchill-wrs-coverage",
      label: "WRS metadata coverage",
      objectRefs: ["source-windchill-wrs-core"]
    },
    {
      syncId: "sync-windchill-data-admin-metadata",
      label: "Data administration metadata",
      objectRefs: ["domain:DataAdmin", "entityset:DataAdmin/Containers", "entityset:DataAdmin/Folders", "entityset:DataAdmin/LifecycleStates", "entityset:DataAdmin/TypeDefinitions"]
    },
    {
      syncId: "sync-windchill-parts-bom",
      label: "Parts and BOM",
      objectRefs: ["domain:ProdMgmt", "entityset:ProdMgmt/Parts", "entityset:ProdMgmt/PartUses", "entityset:ProdMgmt/PartAlternates", "entityset:ProdMgmt/PartRepresentations", "entityset:ProdMgmt/VendorParts", "entityset:ProdMgmt/ManufacturerParts", "entityset:ProdMgmt/SupplierParts"]
    },
    {
      syncId: "sync-windchill-documents-content",
      label: "Documents and content readiness",
      objectRefs: ["domain:DocMgmt", "entityset:DocMgmt/Documents", "entityset:DocMgmt/DocumentContents"]
    },
    {
      syncId: "sync-windchill-cad-relationships",
      label: "CAD relationships",
      objectRefs: ["domain:CADDocumentMgmt", "entityset:CADDocumentMgmt/CADDocuments", "entityset:CADDocumentMgmt/CADDocumentUses"]
    },
    {
      syncId: "sync-windchill-change-traceability",
      label: "Change traceability",
      objectRefs: ["domain:ChangeMgmt", "entityset:ChangeMgmt/ChangeOrders", "entityset:ChangeMgmt/ChangeNotices", "entityset:ChangeMgmt/Changeables", "entityset:ChangeMgmt/RemoteChangeItems", "entityset:ChangeMgmt/ChangeTasks", "entityset:ChangeMgmt/GenericChangeRequests", "entityset:ChangeMgmt/ChangeRequests", "entityset:ChangeMgmt/ProblemReports", "entityset:ChangeMgmt/Variances", "entityset:ChangeMgmt/ChangeIssues"]
    },
    {
      syncId: "sync-windchill-principal-directory",
      label: "Principal directory",
      objectRefs: ["domain:PrincipalMgmt", "entityset:PrincipalMgmt/Groups", "entityset:PrincipalMgmt/Users", "entityset:PrincipalMgmt/LicenseGroups", "entityset:PrincipalMgmt/Principals", "entityset:PrincipalMgmt/Organizations"]
    }
  ],
  setupFields: [
    {
      name: "baseUrl",
      label: "Windchill base URL",
      type: "text",
      required: true,
      runtimeOnly: false,
      help: "Enter the exact Windchill origin reachable by the selected worker."
    },
    {
      name: "username",
      label: "Windchill username",
      type: "text",
      required: true,
      runtimeOnly: true,
      help: "Resolved by the connector service or platform secret reference."
    },
    {
      name: "password",
      label: "Windchill password",
      type: "password",
      required: true,
      runtimeOnly: true,
      help: "Never handled by the browser; stored only behind the runtime boundary."
    },
    {
      name: "domains",
      label: "WRS domains",
      type: "multiline",
      required: true,
      runtimeOnly: false,
      help: "Comma-separated domains such as DataAdmin, DocMgmt, ProdMgmt, ChangeMgmt, CADDocumentMgmt, PrincipalMgmt."
    }
  ],
  previewObjectRefs: [
    "source-windchill-wrs-core",
    "domain:DataAdmin",
    "entityset:DataAdmin/Containers",
    "domain:ProdMgmt",
    "entityset:ProdMgmt/Parts",
    "entityset:ProdMgmt/PartUses",
    "entityset:DocMgmt/Documents",
    "entityset:DocMgmt/DocumentContents",
    "entityset:CADDocumentMgmt/CADDocuments",
    "entityset:CADDocumentMgmt/CADDocumentUses",
    "entityset:ChangeMgmt/ChangeRequests",
    "entityset:PrincipalMgmt/Users",
    "entityset:PrincipalMgmt/Groups"
  ],
  objectFamilies: [
    {
      id: "data-admin",
      label: "Data administration metadata",
      entitySets: ["DataAdmin/Containers", "DataAdmin/Folders", "DataAdmin/LifecycleStates", "DataAdmin/TypeDefinitions"],
      normalizedFields: ["Name", "Modified At", "Raw Type", "Domain", "Entity Set", "Endpoint"]
    },
    {
      id: "parts-bom",
      label: "Parts and BOM",
      entitySets: ["ProdMgmt/Parts", "ProdMgmt/PartUses", "ProdMgmt/PartAlternates", "ProdMgmt/PartRepresentations", "ProdMgmt/VendorParts", "ProdMgmt/ManufacturerParts", "ProdMgmt/SupplierParts"],
      normalizedFields: ["Number", "Name", "State", "Version", "Default Unit", "Parent Part", "Child Part", "Quantity", "Find Number"]
    },
    {
      id: "documents-content",
      label: "Documents and content",
      entitySets: ["DocMgmt/Documents", "DocMgmt/DocumentContents"],
      normalizedFields: ["Number", "Name", "Document Type", "Document Number", "File Name", "Content Role", "Mime Type", "File Size"]
    },
    {
      id: "cad-relationships",
      label: "CAD relationships",
      entitySets: ["CADDocumentMgmt/CADDocuments", "CADDocumentMgmt/CADDocumentUses"],
      normalizedFields: ["Number", "Name", "CAD Type", "Authoring Application", "Related Part", "Parent CAD", "Child CAD"]
    },
    {
      id: "change-traceability",
      label: "Change traceability",
      entitySets: ["ChangeMgmt/ChangeOrders", "ChangeMgmt/ChangeNotices", "ChangeMgmt/Changeables", "ChangeMgmt/RemoteChangeItems", "ChangeMgmt/ChangeTasks", "ChangeMgmt/GenericChangeRequests", "ChangeMgmt/ChangeRequests", "ChangeMgmt/ProblemReports", "ChangeMgmt/Variances", "ChangeMgmt/ChangeIssues"],
      normalizedFields: ["Number", "Name", "State", "Category", "Priority", "Affected Count", "Resulting Count"]
    },
    {
      id: "principal-directory",
      label: "Principal directory",
      entitySets: ["PrincipalMgmt/Groups", "PrincipalMgmt/Users", "PrincipalMgmt/LicenseGroups", "PrincipalMgmt/Principals", "PrincipalMgmt/Organizations"],
      normalizedFields: ["Name", "Modified At", "Raw Type", "Principal", "User", "Group"]
    }
  ],
  guardrails: [
    "Frontend descriptors do not call Windchill directly.",
    "Credentials stay in the connector service or platform secret layer.",
    "Data Connection remains read-only; writeback requires governed Windchill actions."
  ]
};

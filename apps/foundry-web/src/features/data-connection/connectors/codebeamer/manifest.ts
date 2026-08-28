export interface CodebeamerConnectorFieldDescriptor {
  name: string;
  label: string;
  type: "text" | "password" | "multiline";
  required: boolean;
  runtimeOnly: boolean;
  help: string;
}

export interface CodebeamerConnectorDescriptor {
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
  setupFields: CodebeamerConnectorFieldDescriptor[];
  previewObjectRefs: string[];
  objectFamilies: Array<{
    id: string;
    label: string;
    objectRefPatterns: string[];
    normalizedFields: string[];
  }>;
  guardrails: string[];
}

export const codebeamerConnectorDescriptor: CodebeamerConnectorDescriptor = {
  connectorId: "platform.codebeamer",
  sourceTypeId: "codebeamer-rest",
  name: "PTC Codebeamer",
  vendor: "PTC",
  category: "ALM and requirements",
  protocol: "REST",
  runtimePlacement: "connector_service",
  operations: ["testConnection", "discoverSources", "inspectSchema", "previewRecords", "planSync", "runSync", "writeBackRecords"],
  syncProfiles: [
    {
      syncId: "sync-codebeamer-tracker-items",
      label: "Tracker item snapshots",
      objectRefs: ["project:<id>", "tracker:<id>"]
    },
    {
      syncId: "sync-codebeamer-traceability",
      label: "Tracker item traceability",
      objectRefs: ["tracker:<id>"]
    }
  ],
  setupFields: [
    {
      name: "baseUrl",
      label: "Codebeamer base URL",
      type: "text",
      required: true,
      runtimeOnly: false,
      help: "Use the cloud tenant root or include /cb for local and on-prem deployments that use the Codebeamer context path."
    },
    {
      name: "apiRoot",
      label: "REST API root",
      type: "text",
      required: true,
      runtimeOnly: false,
      help: "Default: /api/v3. The connector normalizes leading and trailing slashes before dispatching REST calls."
    },
    {
      name: "token",
      label: "Codebeamer token",
      type: "password",
      required: false,
      runtimeOnly: true,
      help: "Preferred credential path. Never handled by the browser; resolved by the connector service or platform secret layer."
    },
    {
      name: "username",
      label: "Codebeamer username",
      type: "text",
      required: false,
      runtimeOnly: true,
      help: "Basic-auth fallback when a bearer token is not configured."
    },
    {
      name: "password",
      label: "Codebeamer password",
      type: "password",
      required: false,
      runtimeOnly: true,
      help: "Basic-auth fallback secret. Never handled by the browser."
    },
    {
      name: "scope",
      label: "Project or tracker scope",
      type: "multiline",
      required: false,
      runtimeOnly: false,
      help: "Optional project:<id> and tracker:<id> refs used to restrict discovery, preview, and sync planning."
    }
  ],
  previewObjectRefs: [
    "project:<id>",
    "tracker:<id>"
  ],
  objectFamilies: [
    {
      id: "projects-trackers",
      label: "Projects and trackers",
      objectRefPatterns: ["project:<id>", "tracker:<id>"],
      normalizedFields: ["Project", "Tracker", "Type", "Name", "Path", "URL"]
    },
    {
      id: "tracker-items",
      label: "Tracker items",
      objectRefPatterns: ["tracker:<id>"],
      normalizedFields: ["Item ID", "Project", "Tracker", "Type", "Name", "Description", "Status", "Priority", "Assigned To", "Created At", "Modified At", "URL"]
    },
    {
      id: "traceability",
      label: "Traceability",
      objectRefPatterns: ["tracker:<id>"],
      normalizedFields: ["Item ID", "Name", "Parent", "Children", "Upstream Refs", "Downstream Refs", "Suspect Links"]
    }
  ],
  guardrails: [
    "Frontend descriptors do not call Codebeamer REST directly.",
    "Credentials stay in the connector service or platform secret layer.",
    "Source Live preserves selected project:<id> and tracker:<id> refs and sends them through generic Data Connection APIs.",
    "Source Live writeback only calls the generic Data Connection writeback API and starts as a dry-run plan.",
    "Live Codebeamer mutation still requires service-side governed writeback enablement."
  ]
};

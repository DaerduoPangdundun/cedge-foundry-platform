import { describe, expect, it } from "vitest";
import type { DataConnectionCreateSourceResponse } from "#shared/data-connection";
import type { Source } from "./sourceCreationModel";
import {
  sourceFromCreatedSource,
  sourceCredentialValuesFromWizard,
  sourceRequestFromWizard
} from "./sourceWizardPersistentSource";

describe("sourceWizardPersistentSource", () => {
  it("serializes only entered credential fields for the platform secret boundary", () => {
    expect(sourceCredentialValuesFromWizard({
      credentialFields: [
        { key: "username", label: "Username", value: "" },
        { key: "password", label: "Password", value: "", encrypted: true }
      ],
      credentialValues: { username: "service-user", password: "secret-value", ignored: "no" }
    })).toEqual({ username: "service-user", password: "secret-value" });
    expect(sourceCredentialValuesFromWizard({
      credentialFields: [{ key: "password", label: "Password", value: "", encrypted: true }],
      credentialValues: {}
    })).toBeUndefined();
  });

  it("builds a Windchill root source from wizard connection details", () => {
    const source = sourceRequestFromWizard({
      connectionFields: [
        { key: "endpoint", label: "Windchill base URL", value: "Configured through WINDCHILL_BASE_URL", help: "" },
        { key: "apiRoot", label: "WRS API root", value: "/Windchill/servlet/odata", help: "" },
        { key: "domains", label: "WRS domains", value: "DataAdmin,DocMgmt,ProdMgmt", help: "" }
      ],
      connectionFieldValues: {
        endpoint: "http://192.168.200.50",
        apiRoot: "/Windchill/servlet/odata",
        domains: "DataAdmin,DocMgmt,ProdMgmt"
      },
      connectionMode: "agent",
      egressPolicyId: "policy-windchill-agent",
      credentialMode: "runtime",
      localizedSourceDisplayName: "PTC Windchill WRS/OData",
      selectedProject: {
        id: "raw-folder",
        name: "raw",
        path: "/Official Demo/raw",
        type: "folder",
        icon: "folder-close",
        owner: "platform",
        categories: ["projects"]
      },
      sourceId: "source-00000000-0000-4000-8000-000000000001",
      sourceTypeId: "windchill-wrs"
    });

    expect(source).toMatchObject({
      sourceTypeId: "windchill-wrs",
      sourceId: "source-00000000-0000-4000-8000-000000000001",
      name: "PTC Windchill WRS/OData",
      locationPath: "/Official Demo/raw",
      connectionMode: "agent",
      egressPolicyId: "policy-windchill-agent",
      configuration: {
        endpoint: "http://192.168.200.50",
        apiRoot: "/Windchill/servlet/odata",
        domains: "DataAdmin,DocMgmt,ProdMgmt"
      }
    });
  });

  it("opens the saved project source with backend virtual sync ids", () => {
    const response: DataConnectionCreateSourceResponse = {
      ok: true,
      kind: "data_connection_created_source",
      generatedAt: "2026-06-26T00:00:00.000Z",
      source: {
        projectId: "official-demo-project",
        resourceId: "data-connection-codebeamer-rest-tracker:3253",
        resourceType: "data-connection-source",
        sourceId: "data-connection-codebeamer-rest-tracker:3253",
        sourceTypeId: "codebeamer-rest",
        objectRef: "tracker:3253",
        name: "PTC Codebeamer requirements",
        syncIds: ["data-connection-codebeamer-rest-tracker:3253:sync-codebeamer-tracker-items"]
      },
      projectedSource: projectedSource({
        id: "data-connection-codebeamer-rest-tracker:3253",
        name: "PTC Codebeamer requirements",
        status: "partial",
        objectRefs: ["tracker:3253"],
        syncIds: ["data-connection-codebeamer-rest-tracker:3253:sync-codebeamer-tracker-items"]
      })
    };

    expect(sourceFromCreatedSource({ response })).toMatchObject({
      id: "data-connection-codebeamer-rest-tracker:3253",
      name: "PTC Codebeamer requirements",
      status: "partial",
      objectRefs: ["tracker:3253"],
      syncIds: ["data-connection-codebeamer-rest-tracker:3253:sync-codebeamer-tracker-items"]
    });
  });

  it("builds a live source from the save response when no draft source is available", () => {
    const response: DataConnectionCreateSourceResponse = {
      ok: true,
      kind: "data_connection_created_source",
      generatedAt: "2026-06-26T00:00:00.000Z",
      source: {
        projectId: "official-demo-project",
        resourceId: "data-connection-codebeamer-rest-tracker:1176",
        resourceType: "data-connection-source",
        sourceId: "data-connection-codebeamer-rest-tracker:1176",
        sourceTypeId: "codebeamer-rest",
        objectRef: "tracker:1176",
        name: "PTC Codebeamer requirements",
        syncIds: ["data-connection-codebeamer-rest-tracker:1176:sync-codebeamer-tracker-items"]
      },
      projectedSource: projectedSource({
        id: "data-connection-codebeamer-rest-tracker:1176",
        name: "PTC Codebeamer requirements",
        objectRefs: ["tracker:1176"],
        projectBindings: [{
          projectId: "official-demo-project",
          resourceId: "data-connection-codebeamer-rest-tracker:1176",
          resourceType: "data-connection-source",
          origin: "configured_source"
        }]
      })
    };

    expect(sourceFromCreatedSource({ response })).toMatchObject({
      id: "data-connection-codebeamer-rest-tracker:1176",
      name: "PTC Codebeamer requirements",
      kind: "codebeamer-rest",
      status: "partial",
      system: "PTC Codebeamer",
      objectRefs: ["tracker:1176"],
      projectBindings: [{
        projectId: "official-demo-project",
        resourceId: "data-connection-codebeamer-rest-tracker:1176",
        resourceType: "data-connection-source",
        origin: "configured_source"
      }]
    });
  });

  it("uses a Windchill system label for saved Windchill source skeletons", () => {
    const response: DataConnectionCreateSourceResponse = {
      ok: true,
      kind: "data_connection_created_source",
      generatedAt: "2026-06-26T00:00:00.000Z",
      source: {
        projectId: "official-demo-project",
        resourceId: "data-connection-windchill-wrs-source-windchill-wrs-core",
        resourceType: "data-connection-source",
        sourceId: "data-connection-windchill-wrs-source-windchill-wrs-core",
        sourceTypeId: "windchill-wrs",
        objectRef: "source-windchill-wrs-core",
        name: "PTC Windchill WRS/OData",
        syncIds: ["data-connection-windchill-wrs-source-windchill-wrs-core:sync-windchill-wrs-coverage"]
      },
      projectedSource: projectedSource({
        id: "data-connection-windchill-wrs-source-windchill-wrs-core",
        kind: "windchill-wrs",
        system: "PTC Windchill",
        objectRefs: ["source-windchill-wrs-core"]
      })
    };

    expect(sourceFromCreatedSource({ response })).toMatchObject({
      kind: "windchill-wrs",
      system: "PTC Windchill",
      objectRefs: ["source-windchill-wrs-core"]
    });
  });
});

function projectedSource(overrides: Partial<Source>): Source {
  return {
    id: "projected-source",
    name: "Projected source",
    kind: "codebeamer-rest",
    status: "partial",
    runtime: "external_http",
    system: "PTC Codebeamer",
    description: "Authoritative registry projection",
    owner: "platform",
    authMode: "planned",
    ontologyDataSources: [],
    capabilities: [],
    syncIds: [],
    agentIds: [],
    webhookIds: [],
    objectRefs: [],
    projectBindings: [],
    health: {
      configured: false,
      summary: "Credentials are missing.",
      diagnostics: ["credential.missing"]
    },
    ...overrides
  };
}

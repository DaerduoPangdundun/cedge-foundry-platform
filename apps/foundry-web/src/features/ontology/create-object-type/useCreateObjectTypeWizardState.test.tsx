// @vitest-environment happy-dom

import type {
  OntologyObjectTypeCreationPreviewRequest,
  OntologyObjectTypeCreationPreviewResponse
} from "#shared/ontology";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createI18n } from "../../../i18n";
import type { ActionSubmitterPrincipal, CreateObjectTypeWizardValue, DataSource, FileExplorerRecord, OntologySourceMapping } from "../../../shared/types";
import type { CreateObjectTypeInitialState } from "../../../shared/create-object-type-model";
import { useCreateObjectTypeWizardState } from "./useCreateObjectTypeWizardState";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

type HookResult<T> = {
  readonly current: T;
  unmount: () => void;
};

type PreviewRequest = {
  body: OntologyObjectTypeCreationPreviewRequest;
  resolve: (preview: OntologyObjectTypeCreationPreviewResponse) => void;
  reject: (error?: unknown) => void;
};

const mountedHooks: Array<{ unmount: () => void }> = [];
const previewRequests: PreviewRequest[] = [];

afterEach(() => {
  for (const hook of mountedHooks.splice(0)) hook.unmount();
  previewRequests.splice(0);
  vi.restoreAllMocks();
});

describe("useCreateObjectTypeWizardState", () => {
  it("keeps safe lifecycle defaults when an older preview response omits the new fields", async () => {
    mockPreviewEndpoint();
    const hook = renderHook(() => useWizardHarness());
    const legacyPreview = creationPreview({
      id: "PlatformObjectType",
      name: "Platform Object Type",
      pluralName: "Platform Object Types"
    });
    delete (legacyPreview.normalized as Partial<typeof legacyPreview.normalized>).developmentStatus;
    delete (legacyPreview.normalized as Partial<typeof legacyPreview.normalized>).displayVisibility;

    await resolvePreview(previewRequests[0], legacyPreview);

    expect(hook.current.developmentStatus).toBe("experimental");
    expect(hook.current.displayVisibility).toBe("normal");
  });

  it("keeps an API name clear when an older name preview resolves later", async () => {
    mockPreviewEndpoint();
    const hook = renderHook(() => useWizardHarness());

    expect(previewRequests).toHaveLength(1);
    await resolvePreview(previewRequests[0], creationPreview({
      id: "PlatformObjectType",
      name: "Platform Object Type",
      pluralName: "Platform Object Types"
    }));
    expect(hook.current.id).toBe("PlatformObjectType");
    act(() => {
      hook.current.goToStep(1);
    });

    act(() => {
      hook.current.updateName("Delayed Part");
    });
    expect(previewRequests).toHaveLength(2);
    expect(previewRequests[1].body.id).toBe("");

    act(() => {
      hook.current.clearApiName();
    });
    expect(hook.current.id).toBe("");

    await resolvePreview(previewRequests[1], creationPreview({
      id: "DelayedPart",
      name: "Delayed Part",
      pluralName: "Delayed Parts"
    }));

    expect(hook.current.id).toBe("");
    expect(hook.current.stepValidity[1]).toBe(false);
    expect(hook.current.currentStepIssues).toContain(createI18n("en-US").t("objectWizard.validation.apiNameRequired"));
  });

  it("preserves a manually emptied API name input instead of replacing it with a generated id", () => {
    mockPreviewEndpoint();
    const hook = renderHook(() => useWizardHarness());

    act(() => {
      hook.current.updateApiName("");
    });

    expect(hook.current.id).toBe("");
  });

  it("blocks an API name already used by another object type", async () => {
    mockPreviewEndpoint();
    const hook = renderHook(() => useWizardHarness({ existingObjectTypeIds: ["QueueSnapshot"] }));

    await resolvePreview(previewRequests[0], creationPreview({
      id: "QueueSnapshot",
      name: "Queue snapshot",
      pluralName: "Queue snapshots"
    }));
    act(() => {
      hook.current.goToStep(1);
      hook.current.updateApiName("QueueSnapshot");
    });

    expect(hook.current.apiNameConflict).toBe(true);
    expect(hook.current.stepValidity[1]).toBe(false);
    expect(hook.current.currentStepIssues).toContain(
      createI18n("en-US").t("objectWizard.validation.apiNameExists")
    );
  });

  it("starts memory object properties with a primary key but no title property", async () => {
    mockPreviewEndpoint();
    const hook = renderHook(() => useWizardHarness({
      initialState: { name: "Agent Memory", pluralName: "Agent Memories" }
    }));

    await resolvePreview(previewRequests[0], creationPreview({
      id: "AgentMemory",
      name: "Agent Memory",
      pluralName: "Agent Memories",
      properties: [{ id: "Memory ID", label: "Memory ID", required: true, sourceField: "primary-key", type: "string" }],
      primaryKey: "Memory ID",
      titleProperty: null
    }));

    expect(hook.current.properties).toEqual([
      { id: "Memory ID", label: "Memory ID", required: true, sourceField: "primary-key", type: "string" }
    ]);
    expect(hook.current.primaryKeyId).toBe("Memory ID");
    expect(hook.current.titlePropertyId).toBe("");
    expect(hook.current.stepValidity[2]).toBe(false);
  });

  it("uses verified runtime users and groups instead of preview placeholders", async () => {
    mockPreviewEndpoint();
    const hook = renderHook(() => useWizardHarness({
      submitterPrincipals: [
        { scope: "user", principalId: "user-ada", label: "Ada" },
        { scope: "group", principalId: "group-operators", label: "Operators" }
      ]
    }));

    await resolvePreview(previewRequests[0], creationPreview({
      id: "Part",
      name: "Part",
      pluralName: "Parts",
      submitterScopes: []
    }));

    expect(hook.current.submitterScopes.map((scope) => scope.scope)).toEqual(["group", "user"]);
    act(() => {
      hook.current.selectSubmitterScope("group");
    });
    expect(hook.current.submitterScope).toBe("group");
    expect(hook.current.submitterPrincipalId).toBe("group-operators");
  });

  it("keeps a manually changed backing dataset when a name preview resolves later", async () => {
    mockPreviewEndpoint();
    const hook = renderHook(() => useWizardHarness());

    await resolvePreview(previewRequests[0], creationPreview({
      id: "Part",
      name: "Part",
      pluralName: "Parts"
    }));

    act(() => {
      hook.current.updateBackingDatasetName("Custom Parts");
      hook.current.updateName("Delayed Part");
    });

    expect(previewRequests).toHaveLength(2);
    await resolvePreview(previewRequests[1], creationPreview({
      backingDatasetName: "delayed_part_dataset",
      id: "DelayedPart",
      name: "Delayed Part",
      permissionDatasetLocation: "data/delayed_part_dataset",
      pluralName: "Delayed Parts"
    }));

    expect(hook.current.backingDatasetName).toBe("Custom Parts");
    expect(hook.current.id).toBe("DelayedPart");
    expect(hook.current.pluralName).toBe("Delayed Parts");
  });

  it("allows backing dataset names to be edited as raw text before save", async () => {
    mockPreviewEndpoint();
    const hook = renderHook(() => useWizardHarness());

    await resolvePreview(previewRequests[0], creationPreview({
      id: "Part",
      name: "Part",
      pluralName: "Parts"
    }));

    act(() => {
      hook.current.openBackingDatasetDialog();
      hook.current.updateBackingDatasetName("");
    });
    expect(hook.current.backingDatasetName).toBe("");

    act(() => {
      hook.current.updateBackingDatasetName("Custom Parts");
    });
    expect(hook.current.backingDatasetName).toBe("Custom Parts");

    let savePromise: Promise<void> | undefined;
    act(() => {
      savePromise = hook.current.saveBackingDataset();
    });
    expect(previewRequests[1].body.backingDatasetName).toBe("Custom Parts");
    await resolvePreview(previewRequests[1], creationPreview({
      backingDatasetName: "custom_parts",
      id: "Part",
      name: "Part",
      permissionDatasetLocation: "data/custom_parts",
      pluralName: "Parts"
    }));
    await act(async () => {
      await savePromise;
    });

    expect(hook.current.backingDatasetName).toBe("custom_parts");
    expect(hook.current.hasBackingDataset).toBe(true);
  });

  it("scopes generated backing dataset locations to the current project", async () => {
    mockPreviewEndpoint();
    const projectContext = projectRecord();
    const hook = renderHook(() => useWizardHarness({ projectContext }));
    const projectDataLocation = "/Manufacturing Demo/Manufacturing Operations Demo/data";

    expect(previewRequests[0].body.backingDatasetLocation).toBe(projectDataLocation);
    await resolvePreview(previewRequests[0], creationPreview({
      id: "Part",
      name: "Part",
      pluralName: "Parts"
    }));

    expect(hook.current.backingDatasetLocation).toBe(projectDataLocation);
    expect(hook.current.backingDatasetLocations).toContain(projectDataLocation);
    expect(hook.current.backingDatasetLocations).toContain("/Manufacturing Demo/Manufacturing Operations Demo/ontology");
  });

  it("keeps saved backing dataset paths under the current project when the preview normalizes to data", async () => {
    mockPreviewEndpoint();
    const hook = renderHook(() => useWizardHarness({ projectContext: projectRecord() }));
    await resolvePreview(previewRequests[0], creationPreview({
      id: "Part",
      name: "Part",
      pluralName: "Parts"
    }));

    act(() => {
      hook.current.openBackingDatasetDialog();
    });
    let savePromise: Promise<void> | undefined;
    act(() => {
      savePromise = hook.current.saveBackingDataset();
    });
    expect(previewRequests).toHaveLength(2);
    await resolvePreview(previewRequests[1], creationPreview({
      backingDatasetName: "platform_object_type",
      id: "Part",
      name: "Part",
      permissionDatasetLocation: "data/platform_object_type",
      pluralName: "Parts"
    }));
    await act(async () => {
      await savePromise;
    });

    expect(hook.current.backingDatasetLocation).toBe("/Manufacturing Demo/Manufacturing Operations Demo/data");
    expect(hook.current.hasBackingDataset).toBe(true);
  });

  it("does not create a local object type when the creation preview submit fails", async () => {
    mockPreviewEndpoint();
    const onCreate = vi.fn();
    const hook = renderHook(() => useWizardHarness({ onCreate, projectContext: projectRecord() }));

    await resolvePreview(previewRequests[0], creationPreview({
      id: "Part",
      name: "Part",
      pluralName: "Parts"
    }));

    expect(hook.current.canCreate).toBe(true);

    let submitPromise: Promise<void> | undefined;
    act(() => {
      submitPromise = hook.current.submit();
    });
    expect(previewRequests).toHaveLength(2);

    await act(async () => {
      previewRequests[1].reject(new Error("preview unavailable"));
      await submitPromise;
      await flushMicrotasks();
    });

    expect(onCreate).not.toHaveBeenCalled();
    expect(hook.current.creationPreviewError).toBe(
      createI18n("en-US").t("objectWizard.error.previewUnavailable")
    );
  });

  it("preselects an uploaded dataset datasource and columns when provided", async () => {
    mockPreviewEndpoint();
    const datasetSource = datasource("dataset:project-1:resource-1", "sales");
    const initialState: CreateObjectTypeInitialState = {
      backingMode: "existing",
      datasource: datasetSource,
      datasourceId: datasetSource.id,
      id: "Sales",
      name: "sales",
      pluralName: "sales",
      properties: [
        { id: "order_id", label: "order_id", required: true, sourceField: "order_id", type: "string" },
        { id: "product_name", label: "product_name", required: false, sourceField: "product_name", type: "string" }
      ],
      primaryKey: "order_id",
      titleProperty: "product_name"
    };
    const harnessArgs = { dataSources: [datasetSource], initialState };
    const hook = renderHook(() => useWizardHarness(harnessArgs));

    expect(previewRequests[0].body).toMatchObject({
      backingMode: "existing",
      datasourceId: datasetSource.id,
      name: "sales",
      primaryKey: "order_id",
      titleProperty: "product_name"
    });
    expect(hook.current.backingMode).toBe("existing");
    expect(hook.current.datasourceId).toBe(datasetSource.id);
    expect(hook.current.primaryKeyId).toBe("order_id");

    await resolvePreview(previewRequests[0], creationPreview({
      id: "Sales",
      name: "sales",
      pluralName: "sales"
    }));

    expect(hook.current.backingMode).toBe("existing");
    expect(hook.current.properties.map((property) => property.id)).toEqual(["order_id", "product_name"]);
    expect(hook.current.titlePropertyId).toBe("product_name");
  });

  it("automatically maps every live datasource field and uses configured keys", async () => {
    mockPreviewEndpoint();
    const source = {
      ...datasource("source.parts", "Parts"),
      description: "Governed parts inventory"
    };
    const mapping = sourceMapping([
      { sourceField: "part_number", sourceType: "VARCHAR", nullable: false },
      { sourceField: "part_name", sourceType: "VARCHAR", nullable: true },
      { sourceField: "weight", sourceType: "DOUBLE", nullable: true }
    ], {
      primaryKeyField: "part_number",
      displayField: "part_name"
    });
    const hook = renderHook(() => useWizardHarness({
      dataSources: [source],
      projectContext: projectRecord(),
      sourceMappings: [mapping]
    }));
    await resolvePreview(previewRequests[0], creationPreview({
      id: "Part",
      name: "Part",
      pluralName: "Parts",
      titleProperty: null
    }));

    act(() => {
      hook.current.setBackingMode("existing");
    });

    expect(hook.current.properties).toEqual([
      { id: "part_number", label: "part_number", required: true, sourceField: "part_number", type: "string" },
      { id: "part_name", label: "part_name", required: false, sourceField: "part_name", type: "string" },
      { id: "weight", label: "weight", required: false, sourceField: "weight", type: "double" }
    ]);
    expect(hook.current.primaryKeyId).toBe("part_number");
    expect(hook.current.titlePropertyId).toBe("part_name");
    expect(hook.current.name).toBe("Parts");
    expect(hook.current.description).toBe("Governed parts inventory");
    expect(previewRequests[1]?.body.name).toBe("Parts");
    expect(hook.current.stepValidity[0]).toBe(true);
  });

  it("blocks datasources containing MapType or StructType columns", () => {
    mockPreviewEndpoint();
    const source = datasource("source.parts", "Parts");
    const hook = renderHook(() => useWizardHarness({
      dataSources: [source],
      projectContext: projectRecord(),
      sourceMappings: [sourceMapping([
        { sourceField: "part_number", sourceType: "VARCHAR" },
        { sourceField: "attributes", sourceType: "MapType<string,string>" }
      ])]
    }));

    act(() => {
      hook.current.setBackingMode("existing");
    });

    expect(hook.current.selectedDatasourceSchema.unsupportedFields.map((field) => field.sourceField)).toEqual(["attributes"]);
    expect(hook.current.stepValidity[0]).toBe(false);
    expect(hook.current.canCreateDraft).toBe(false);
  });

  it("switches the save project and rebases generated dataset paths", async () => {
    mockPreviewEndpoint();
    const current = projectRecord();
    const target = {
      ...projectRecord(),
      id: "project-logistics",
      name: "Logistics",
      portfolio: "Operations"
    };
    const hook = renderHook(() => useWizardHarness({
      projectContext: current,
      projectOptions: [current, target]
    }));
    await resolvePreview(previewRequests[0], creationPreview({
      id: "Part",
      name: "Part",
      pluralName: "Parts"
    }));

    act(() => {
      hook.current.setSelectedProjectId(target.id);
    });

    expect(hook.current.selectedProjectId).toBe(target.id);
    expect(hook.current.backingDatasetLocation).toBe("/Operations/Logistics/data");
    expect(hook.current.permissionDatasetLocation).toBe("/Operations/Logistics/data/platform_object_type");
  });

  it("creates an incomplete draft before the helper is complete without fabricating missing keys", async () => {
    mockPreviewEndpoint();
    const onCreate = vi.fn();
    const hook = renderHook(() => useWizardHarness({
      onCreate,
      projectContext: projectRecord()
    }));
    await resolvePreview(previewRequests[0], creationPreview({
      id: "Part",
      name: "Part",
      pluralName: "Parts",
      titleProperty: null
    }));

    expect(hook.current.activeStep).toBe(0);
    expect(hook.current.canCreate).toBe(false);
    expect(hook.current.canCreateDraft).toBe(true);

    act(() => {
      hook.current.submitIncomplete();
    });

    expect(onCreate).toHaveBeenCalledWith(expect.objectContaining({
      incomplete: true,
      primaryKey: "PrimaryKey",
      titleProperty: undefined,
      actionIds: [],
      generatedActionKinds: [],
      projectBinding: expect.objectContaining({ projectId: "demo-manufacturing-ops" })
    }));
    expect(previewRequests).toHaveLength(1);
  });
});

function useWizardHarness({
  dataSources = [],
  existingObjectTypeIds,
  initialState,
  onCreate = vi.fn(),
  projectContext,
  projectOptions = projectContext ? [projectContext] : [],
  sourceMappings = [],
  submitterPrincipals = [{ scope: "user", principalId: "user-current", label: "Current user" }]
}: {
  dataSources?: DataSource[];
  existingObjectTypeIds?: string[];
  initialState?: CreateObjectTypeInitialState;
  onCreate?: (value: CreateObjectTypeWizardValue) => void;
  projectContext?: FileExplorerRecord | null;
  projectOptions?: FileExplorerRecord[];
  sourceMappings?: OntologySourceMapping[];
  submitterPrincipals?: ActionSubmitterPrincipal[];
} = {}) {
  return useCreateObjectTypeWizardState({
    creationPreviewEndpoint: "/preview",
    dataSources,
    groups: [],
    existingObjectTypeIds,
    i18n: createI18n("en-US"),
    initialState,
    initialCreationPreviewSeed: { name: "" },
    open: true,
    projectContext,
    projectOptions,
    sourceMappings,
    submitterPrincipals,
    onCreate
  });
}

function datasource(id: string, label?: string): DataSource {
  return {
    id,
    label: label ?? id,
    kind: "uploaded-dataset",
    status: "ready",
    description: "",
    evidence: []
  };
}

function projectRecord(): FileExplorerRecord {
  return {
    id: "demo-manufacturing-ops",
    kind: "project",
    name: "Manufacturing Operations Demo",
    description: "",
    portfolio: "Manufacturing Demo",
    role: "owner",
    icon: "folder-close"
  };
}

function sourceMapping(
  fields: OntologySourceMapping["fields"],
  keys: Pick<OntologySourceMapping, "primaryKeyField" | "displayField"> = {}
): OntologySourceMapping {
  return {
    id: "mapping.parts",
    label: "Parts mapping",
    description: "",
    sourceId: "source.parts",
    artifactId: "artifact.parts",
    entityId: "parts",
    dataSourceId: "source.parts",
    fieldFingerprint: "parts-v1",
    status: "ready",
    fields,
    evidence: [],
    ...keys
  };
}

function renderHook<T>(useHook: () => T): HookResult<T> {
  const container = document.createElement("div");
  document.body.append(container);
  const root: Root = createRoot(container);
  let current: T | undefined;

  function TestComponent() {
    current = useHook();
    return null;
  }

  act(() => {
    root.render(<TestComponent />);
  });

  const hook = {
    get current() {
      if (current === undefined) throw new Error("Hook result was read before render.");
      return current;
    },
    unmount() {
      act(() => {
        root.unmount();
      });
      container.remove();
    }
  };
  mountedHooks.push(hook);
  return hook;
}

function mockPreviewEndpoint() {
  vi.spyOn(globalThis, "fetch").mockImplementation(async (_input, init) => {
    const body = JSON.parse(String(init?.body ?? "{}")) as OntologyObjectTypeCreationPreviewRequest;
    return await new Promise<Response>((resolve, reject) => {
      previewRequests.push({
        body,
        resolve(preview) {
          resolve(new Response(JSON.stringify(preview), {
            headers: { "Content-Type": "application/json" },
            status: 200
          }));
        },
        reject
      });
    });
  });
}

async function resolvePreview(
  request: PreviewRequest,
  preview: OntologyObjectTypeCreationPreviewResponse
) {
  await act(async () => {
    request.resolve(preview);
    await flushMicrotasks();
  });
}

async function flushMicrotasks() {
  await Promise.resolve();
  await Promise.resolve();
}

function creationPreview({
  backingDatasetName,
  id,
  name,
  permissionDatasetLocation,
  pluralName,
  primaryKey,
  properties,
  submitterScopes,
  titleProperty = "PrimaryKey"
}: {
  backingDatasetName?: string;
  id: string;
  name: string;
  permissionDatasetLocation?: string;
  pluralName: string;
  primaryKey?: string;
  properties?: OntologyObjectTypeCreationPreviewResponse["normalized"]["properties"];
  submitterScopes?: OntologyObjectTypeCreationPreviewResponse["defaults"]["submitterScopes"];
  titleProperty?: string | null;
}): OntologyObjectTypeCreationPreviewResponse {
  const normalizedProperties = properties ?? [
    { id: "PrimaryKey", label: "Primary Key", required: true, sourceField: "primary_key", type: "string" }
  ];
  const generatedActionKinds = ["create", "modify", "delete"] as const;
  const actionIds = generatedActionKinds.map((kind) => `${id}.${kind}`);
  const datasetName = backingDatasetName ?? `${id.toLowerCase()}_dataset`;

  return {
    ok: true,
    kind: "ontology_object_type_creation_preview",
    generatedAt: "2026-05-24T00:00:00.000Z",
    defaults: {
      properties: normalizedProperties,
      backingDatasetName: "platform_object_type",
      backingDatasetLocation: "data",
      backingDatasetLocations: ["data", "ontology", "permissions", "drafts"],
      developmentStatus: "experimental",
      displayVisibility: "normal",
      groupIds: [],
      interfaceIds: ["platform-governed-resource"],
      generatedActionKinds: [...generatedActionKinds],
      submitterScopes: submitterScopes ?? [
        { scope: "organization", icon: "office", principalId: "platform-org" },
        { scope: "group", icon: "people", principalId: "platform-operators" },
        { scope: "user", icon: "user", principalId: "current-user" }
      ]
    },
      normalized: {
        backingMode: "generated",
        backingDatasetName: datasetName,
        backingDatasetLocation: "data",
        permissionDatasetLocation: permissionDatasetLocation ?? `data/${datasetName}`,
      name,
      pluralName,
      icon: "cube",
      iconColor: "#2d72d2",
      developmentStatus: "experimental",
      displayVisibility: "normal",
      groupIds: [],
      id,
      description: "",
      properties: normalizedProperties,
      primaryKey: primaryKey ?? "PrimaryKey",
      titleProperty: titleProperty ?? undefined,
      interfaceIds: ["platform-governed-resource"],
      generatedActionKinds: [...generatedActionKinds],
      actionSubmission: {
        scope: "organization",
        principalId: "platform-org"
      },
      actionIds
    },
    generatedActions: generatedActionKinds.map((kind) => ({
      kind,
      id: `${id}.${kind}`,
      objectTypeId: id,
      objectName: name,
      propertyIds: normalizedProperties.map((property) => property.id),
      primaryKey: primaryKey ?? "PrimaryKey"
    })),
    provenance: {
      provider: "ontology_creation_policy",
      diagnostics: []
    }
  };
}

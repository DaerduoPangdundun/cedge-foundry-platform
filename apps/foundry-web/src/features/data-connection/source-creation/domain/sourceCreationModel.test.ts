import { describe, expect, it } from "vitest";
import { createI18n } from "../../../../i18n";
import type { DataConnectionRegistryResponse } from "../../../../shared/types";
import { dataConnectionText } from "../../i18n/dataConnectionI18n";
import {
  agentDisplayHost,
  agentDisplayName,
  agentDisplayRuntime,
  connectionTypeCards,
  customerFacingConnectionText,
  dataConnectionOnboardingLesson,
  dataConnectionRestApiLessonTutorial,
  defaultConnectionMode,
  defaultSourceSetupCredentialMode,
  endpointRows,
  externalStackCardModels,
  externalStackSummaryModel,
  filterSourceProjectPickerItems,
  homeSetupCardActionModel,
  sourceConnectionModeLabel,
  sourceForSourceType,
  sourceForHomeSetupCard,
  sourceDisplayAuthMode,
  sourceDisplayEndpoint,
  sourceDisplayReference,
  sourceDisplayRuntime,
  sourceDisplaySystem,
  sourceDisplayTitle,
  sourceProjectPickerCategoryLabelKey,
  sourceProjectPickerDraftProject,
  sourceProjectPickerRuntimeItems,
  sourceSetupConnectionFields,
  sourceSetupCredentialFields,
  sourceSetupCredentialMode,
  sourceSetupEndpointValue,
  sourceSetupHealthSummary,
  sourceSetupPendingSteps,
  protocolSourceTypeCardModels,
  sourceTypeCardModels,
  sourceTypeIcon,
  sourceTypeSupportsWizardPersistence,
  sourceWizardEndpointSummary,
  sourceWizardConnectionDetailsReady,
  sourceWizardLocationState,
  sourceWizardPersistedActionSource,
  sourceWizardSetupSource,
  sourceWizardShouldRestoreProjectDraft,
  sourceWizardSteps,
  sourceWizardStepState,
  sourceWizardStepStateForSteps,
  type Source,
  type SourceProjectPickerItem,
  type SourceType
} from "./sourceCreationModel";

const testProjectPickerItem: SourceProjectPickerItem = {
  id: "project-test",
  name: "Test project",
  path: "/Test project",
  type: "module",
  icon: "application",
  owner: "Test owner",
  categories: ["recent", "projects"]
};

function makeSourceType(overrides: Partial<SourceType> = {}): SourceType {
  return {
    id: "custom",
    name: "Custom Source",
    family: "Database",
    protocol: "JDBC",
    status: "generally_available",
    description: "Custom connector",
    icon: "database",
    capabilities: [],
    effectiveCapabilities: [],
    runtimeAvailability: "executable",
    creationAvailability: "wizard",
    workerSupport: ["foundry_worker"],
    setupRequirements: [],
    configuration: {
      version: "1",
      connectionModes: ["direct"],
      defaultConnectionMode: "direct",
      fields: [{ key: "endpoint", label: "Endpoint", type: "string", required: false, description: "Source endpoint" }],
      credentialModes: [{ id: "runtime", label: "Runtime credentials", fields: [] }]
    },
    ...overrides
  };
}

function makeSource(overrides: Partial<Source> = {}): Source {
  return {
    id: "source-custom",
    name: "Custom source",
    kind: "custom",
    status: "ready",
    runtime: "external_http",
    system: "Custom",
    description: "Custom source",
    owner: "tester",
    authMode: "local_runtime",
    ontologyDataSources: [],
    capabilities: [],
    syncIds: [],
    agentIds: [],
    webhookIds: [],
    health: {
      configured: true,
      diagnostics: []
    },
    ...overrides
  };
}

function makeRegistry(overrides: Partial<DataConnectionRegistryResponse> = {}): DataConnectionRegistryResponse {
  return {
    ok: true,
    kind: "data_connection_registry",
    generatedAt: "2026-05-24T00:00:00.000Z",
    version: "test",
    summary: {
      sources: 0,
      syncs: 0,
      agents: 0,
      webhooks: 0,
      ready: 0,
      partial: 0,
      blocked: 0,
      planned: 0
    },
    sources: [],
    sourceInstances: [],
    sourceTypes: [],
    syncs: [],
    agents: [],
    webhooks: [],
    configuration: {
      configured: true,
      root: "config/data-connection",
      mode: "configured_overlay",
      files: [],
      validation: { ok: true, errors: [], warnings: [] }
    },
    governance: {
      credentialStorage: "runtime",
      writebackPolicy: "reviewed",
      audit: []
    },
    gaps: [],
    nextActions: [],
    ...overrides
  };
}

describe("dataConnectionSourceCreationModel", () => {
  it("builds the Data Connection onboarding lesson handoff", () => {
    expect(dataConnectionOnboardingLesson()).toEqual({
      projectName: "My Data Project",
      selectedLesson: "Data Connection - Getting Data into Foundry",
      sourceInstructionTitle: "A Source has instructions for connecting to a system",
      launch: {
        query: "data connection",
        resultTitle: "Data Connection",
        primaryAction: "New source"
      },
      steps: [
        { id: "permissions", icon: "lock", title: "Confirm project permissions", detail: expect.stringContaining("permissions"), status: "done" },
        { id: "empty-project", icon: "folder-open", title: "Open an empty project", detail: expect.stringContaining("empty project"), status: "active" },
        { id: "basic-concepts", icon: "learning", title: "Review basic concepts", detail: expect.stringContaining("Sources"), status: "queued" },
        { id: "source-instructions", icon: "manual", title: "Read source instructions", detail: expect.stringContaining("connection instructions"), status: "queued" },
        { id: "sync-instructions", icon: "data-lineage", title: "Review sync instructions", detail: expect.stringContaining("retrieves data"), status: "queued" },
        { id: "egress-policies", icon: "globe-network", title: "Prepare egress policies", detail: expect.stringContaining("network path"), status: "queued" },
        { id: "open-data-connection", icon: "search", title: "Open Data Connection", detail: expect.stringContaining("application search"), status: "queued" },
        { id: "new-source", icon: "add", title: "Start a new source", detail: expect.stringContaining("New source"), status: "queued" }
      ]
    });
  });

  it("builds the REST API lesson input-connection slice", () => {
    expect(dataConnectionRestApiLessonTutorial()).toMatchObject({
      lessonTitle: "Data Connection: REST API",
      sectionTitle: "Input Connection Details",
      selectedStep: "Input Connection Details",
      steps: [
        { id: "overview", label: "Overview", status: "done" },
        { id: "open-source-docs", label: "Open the documentation", status: "done" },
        { id: "source-setup", label: "Source Setup", status: "done" },
        { id: "input-connection-details", label: "Input Connection Details", status: "active" },
        { id: "test-connection", label: "Test Connection", status: "queued" },
        { id: "configure-output", label: "Configure Output", status: "queued" },
        { id: "create-a-sync", label: "Create a Sync", status: "queued" }
      ],
      inputConnectionDetails: {
        heading: "Input Connection Details",
        requiredSections: ["Domain base URL", "Path Parameters", "Auth Headers", "JSON response fields"],
        sourceSetupFields: ["Domain", "Path", "Header name", "Header value"],
        highlightedField: "public training endpoint",
        nextAction: "Next"
      }
    });
  });

  it("keeps source capability labels separate from export configuration wording", () => {
    const en = createI18n("en-US");
    const zh = createI18n("zh-CN");
    const exportIntro = "Enabling exports may be available even if the point-and-click export workflows, such as Table Exports, are not available on this connector. All sources may be used in code, and to use sources in code alongside other Foundry inputs requires exports to be enabled for the source.";
    const postgresqlDescription = "Sync relational tables, export tables, and support code-based connectivity.";
    const awaitingConnectionTest = "Source configuration is saved; run a connection test to verify its project runtime.";

    expect(dataConnectionText(en, "Use in code")).toBe("Runtime access");
    expect(dataConnectionText(zh, "Use in code")).toBe("\u8fd0\u884c\u65f6\u8bbf\u95ee");
    expect(dataConnectionText(en, exportIntro)).toContain("All sources may be used in code");
    expect(dataConnectionText(en, exportIntro)).toContain("use sources in code alongside other Foundry inputs");
    expect(dataConnectionText(zh, exportIntro)).toContain("\u4ee3\u7801");
    expect(dataConnectionText(zh, exportIntro)).toContain("\u542f\u7528\u5bfc\u51fa");
    expect(dataConnectionText(en, postgresqlDescription)).toContain("governed runtime access");
    expect(dataConnectionText(en, postgresqlDescription)).not.toContain("code-based");
    expect(dataConnectionText(zh, postgresqlDescription)).toContain("\u8fd0\u884c\u65f6\u8bbf\u95ee");
    expect(dataConnectionText(zh, postgresqlDescription)).not.toContain("\u4ee3\u7801");
    expect(dataConnectionText(en, awaitingConnectionTest)).toBe(awaitingConnectionTest);
    expect(dataConnectionText(zh, awaitingConnectionTest)).toBe("\u6765\u6e90\u914d\u7f6e\u5df2\u4fdd\u5b58\uff1b\u8bf7\u8fd0\u884c\u8fde\u63a5\u6d4b\u8bd5\u4ee5\u9a8c\u8bc1\u6b64\u9879\u76ee\u8fd0\u884c\u65f6\u3002");
  });

  it("builds wizard navigation and location state", () => {
    const stepState = sourceWizardStepState("connectionDetails");

    expect(stepState.currentStepIndex).toBe(2);
    expect(stepState.previousStep.id).toBe("nameLocation");
    expect(stepState.nextStep.id).toBe("summary");
    expect(stepState.heading).toBe("Source Setup");
    expect(stepState.isFirstStep).toBe(false);
    expect(sourceWizardSteps.map((step) => step.id)).toEqual(["overview", "nameLocation", "connectionDetails", "summary"]);
    expect(sourceWizardStepState("overview").isFirstStep).toBe(true);
    expect(sourceWizardStepState("summary").isLastStep).toBe(true);

    expect(sourceTypeSupportsWizardPersistence(makeSourceType({ id: "codebeamer-rest", status: "beta" }))).toBe(true);
    expect(sourceTypeSupportsWizardPersistence(makeSourceType({ id: "windchill-wrs", status: "beta" }))).toBe(true);
    expect(sourceTypeSupportsWizardPersistence(makeSourceType({ id: "postgresql", status: "generally_available" }))).toBe(true);
    expect(sourceTypeSupportsWizardPersistence(makeSourceType({ id: "rest-api", status: "planned" }))).toBe(false);
    expect(sourceTypeSupportsWizardPersistence(makeSourceType({
      id: "catalog-only",
      runtimeAvailability: "configuration_only",
      creationAvailability: "unavailable"
    }))).toBe(false);
    expect(sourceTypeSupportsWizardPersistence(makeSourceType({
      id: "missing-evidence",
      runtimeAvailability: undefined
    }))).toBe(false);

    const location = sourceWizardLocationState({
      sourceName: " Factory DB ",
      sourceTypeName: "PostgreSQL",
      projectMode: "new",
      selectedProject: testProjectPickerItem
    });

    expect(location).toEqual({
      sourceDisplayName: "Factory DB",
      projectLabel: "",
      projectLabelKey: "dataConnection.newProject",
      projectPath: "/Projects/Factory DB Project"
    });

    const unnamedLocation = sourceWizardLocationState({
      sourceName: " ",
      sourceTypeName: "Redis",
      projectMode: "new",
      selectedProject: testProjectPickerItem
    });

    expect(unnamedLocation.sourceDisplayName).toBe("Redis");
    expect(unnamedLocation.projectPath).toBe("/Projects/Redis Project");
    expect(sourceConnectionModeLabel("agent")).toBe("Private network via Agent proxy");
    expect(sourceConnectionModeLabel("direct")).toBe("Cloud direct connection");
  });

  it("builds pending setup steps for connectors without a configured source", () => {
    const steps = sourceSetupPendingSteps(makeSourceType({
      id: "snowflake",
      name: "Snowflake",
      setupRequirements: ["Network egress or agent connectivity", "Database credentials"],
      workerSupport: ["foundry_worker", "agent_worker"]
    }));

    expect(steps.map((step) => step.label)).toEqual([
      "Connection settings",
      "Credentials",
      "Egress Policies",
      "Review sync contracts"
    ]);
  });

  it("filters project picker items by category, hidden state, type label, and owner", () => {
    const items: SourceProjectPickerItem[] = [
      {
        id: "visible-pipeline",
        name: "Factory Pipeline",
        path: "/Factory/Factory Pipeline",
        type: "pipeline",
        icon: "flow-linear",
        owner: "Gena",
        categories: ["recent"]
      },
      {
        id: "hidden-pipeline",
        name: ".Secret Pipeline",
        path: "/Factory/.Secret Pipeline",
        type: "pipeline",
        icon: "flow-linear",
        owner: "Gena",
        categories: ["recent"]
      },
      {
        id: "runtime-repo",
        name: "Runtime Repo",
        path: "/Local Development/Runtime Repo",
        type: "repository",
        icon: "code",
        owner: "Local admin",
        categories: ["favorites"]
      }
    ];

    expect(filterSourceProjectPickerItems({
      activeCategory: "recent",
      query: "pipeline builder gena",
      showHidden: false,
      items
    }).map((item) => item.id)).toEqual(["visible-pipeline"]);
    expect(filterSourceProjectPickerItems({
      activeCategory: "recent",
      query: "secret",
      showHidden: false,
      items
    })).toHaveLength(0);
    expect(filterSourceProjectPickerItems({
      activeCategory: "recent",
      query: "secret",
      showHidden: true,
      items
    }).map((item) => item.id)).toEqual(["hidden-pipeline"]);

    const favorites = filterSourceProjectPickerItems({
      activeCategory: "favorites",
      query: "code repository local",
      showHidden: false,
      items
    });
    expect(favorites.map((item) => item.id)).toEqual(["runtime-repo"]);
    expect(sourceProjectPickerCategoryLabelKey("favorites")).toBe("dataConnection.favorites");
    expect(sourceProjectPickerDraftProject("visible-pipeline", favorites, items)?.id).toBe("visible-pipeline");
    expect(sourceProjectPickerDraftProject("missing", favorites, items)?.id).toBe("runtime-repo");
  });

  it("keeps source wizard runtime project locations explicit when no project is selected", () => {
    const runtimeItems = sourceProjectPickerRuntimeItems([]);

    expect(runtimeItems).toHaveLength(1);
    expect(runtimeItems[0]).toMatchObject({
      id: "project-required",
      name: "Project required",
      path: "/Project required"
    });
    expect(runtimeItems.some((item) => item.id === testProjectPickerItem.id)).toBe(false);
  });

  it("uses current project locations for source wizard runtime project choices", () => {
    const projectItems: SourceProjectPickerItem[] = [
      {
        id: "project-one",
        name: "Project One",
        path: "/Portfolio/Project One",
        type: "module",
        icon: "application",
        owner: "owner",
        categories: ["recent", "projects"]
      }
    ];

    expect(sourceProjectPickerRuntimeItems(projectItems)).toBe(projectItems);
  });

  it("creates sorted and filtered source type card models", () => {
    const sourceTypes = [
      makeSourceType({ id: "snowflake", name: "Snowflake", description: "Cloud warehouse", setupRequirements: ["Account URL"] }),
      makeSourceType({ id: "redis", name: "Redis", description: "Keyspace connector", capabilities: ["Keyspace preview"], workerSupport: ["local_runtime"] }),
      makeSourceType({
        id: "matlab-engine",
        name: "MATLAB Engine",
        description: "Read MATLAB workspace variables, controlled computations, and script outputs.",
        capabilities: ["Workspace variables", "Workspace writeback", "Controlled computations", "Result snapshots"],
        workerSupport: ["local_runtime"]
      }),
      makeSourceType({
        id: "ptc-creo",
        name: "PTC Creo Parametric",
        description: "Read Creo active models, parameters, BOM, and generated result artifacts.",
        capabilities: ["Creo session", "Model structure", "Parameter read/write", "BOM extraction"],
        workerSupport: ["local_runtime"]
      }),
      makeSourceType({ id: "postgresql", name: "PostgreSQL", description: "Relational database" }),
      makeSourceType({ id: "alloydb-jdbc", name: "AlloyDB", description: "Connect PostgreSQL-compatible AlloyDB tables." }),
      makeSourceType({ id: "ftp-ftps", name: "FTP - FTPS", protocol: "FTP/FTPS" }),
      makeSourceType({ id: "sftp", name: "SFTP", protocol: "SFTP" }),
      makeSourceType({ id: "smb", name: "SMB", protocol: "SMB" }),
      makeSourceType({ id: "custom-jdbc", name: "Custom JDBC" }),
      makeSourceType({ id: "ldap-jdbc", name: "LDAP" }),
      makeSourceType({ id: "rest-api", name: "REST API", protocol: "HTTPS" }),
      makeSourceType({ id: "custom/source", name: "Custom Source", displayOrder: 50 })
    ];

    const cards = sourceTypeCardModels(sourceTypes, "");

    expect(cards.map((card) => card.id)).toEqual(["snowflake", "redis", "matlab-engine", "ptc-creo", "postgresql", "alloydb-jdbc", "ftp-ftps", "sftp", "smb", "custom-jdbc", "ldap-jdbc", "rest-api", "custom/source"]);
    expect(cards.find((card) => card.id === "custom/source")?.cssClass).toBe("source-type-custom-source");
    expect(sourceTypeCardModels(sourceTypes, "keyspace preview").map((card) => card.id)).toEqual(["redis"]);
    expect(sourceTypeCardModels(sourceTypes, "matlab workspace").map((card) => card.id)).toEqual(["matlab-engine"]);
    expect(sourceTypeCardModels(sourceTypes, "controlled computation").map((card) => card.id)).toEqual(["matlab-engine"]);
    expect(sourceTypeCardModels(sourceTypes, "creo parameter").map((card) => card.id)).toEqual(["ptc-creo"]);
    expect(sourceTypeCardModels(sourceTypes, "postgres").map((card) => card.id)).toEqual(["postgresql"]);
    expect(protocolSourceTypeCardModels(sourceTypes).map((card) => card.id)).toEqual(["ftp-ftps", "custom-jdbc", "ldap-jdbc", "rest-api", "sftp", "smb"]);
    expect(sourceTypeIcon("unknown-vendor-icon")).toBe("database");
  });

  it("derives connection defaults, card requirements, and setup fields", () => {
    const postgres = makeSourceType({ id: "postgresql", name: "PostgreSQL", workerSupport: ["foundry_worker"] });
    const redis = makeSourceType({
      id: "redis",
      name: "Redis",
      workerSupport: ["local_runtime"],
      configuration: {
        version: "1",
        connectionModes: ["direct", "agent"],
        defaultConnectionMode: "agent",
        fields: [{ key: "endpoint", label: "Redis URL", type: "string", required: false, description: "Redis endpoint" }],
        credentialModes: [{ id: "runtime", label: "Runtime credentials", fields: [] }]
      }
    });
    const codebeamer = makeSourceType({ id: "codebeamer-rest", name: "Codebeamer", workerSupport: ["local_runtime"], configuration: {
      version: "1",
      connectionModes: ["agent"],
      defaultConnectionMode: "agent",
      fields: [{ key: "endpoint", label: "Codebeamer base URL", type: "string", required: false, defaultValue: "Cloud tenant URL or local /cb context path" }],
      credentialModes: [{ id: "basic", label: "Registered connector service", fields: [] }]
    } });
    const windchill = makeSourceType({
      id: "windchill-wrs",
      name: "Windchill WRS",
      workerSupport: ["local_runtime"],
      configuration: {
        version: "1",
        connectionModes: ["agent"],
        defaultConnectionMode: "agent",
        fields: [{ key: "endpoint", label: "Windchill base URL", type: "string", required: false, defaultValue: "Configured through WINDCHILL_BASE_URL" }],
        credentialModes: [{ id: "serviceAccount", label: "Windchill service account", fields: [] }]
      }
    });
    const creo = makeSourceType({
      id: "ptc-creo",
      name: "PTC Creo Parametric",
      workerSupport: ["local_runtime"],
      configuration: {
        version: "1",
        connectionModes: ["agent"],
        defaultConnectionMode: "agent",
        fields: [
          { key: "serviceEndpoint", label: "Creo connector service URL", type: "string", required: false, description: "Creo connector service and creo-native-bridge", defaultValue: "CREO_CONNECTOR_SERVICE_URL" },
          { key: "nativeBridgePath", label: "Native bridge path", type: "string", required: false, description: "C++ creo-native-bridge", defaultValue: "CREO_NATIVE_BRIDGE_PATH" }
        ],
        credentialModes: [{ id: "runtime", label: "Creo local runtime", fields: [
          { key: "serviceEndpoint", label: "Service endpoint", type: "string", required: false },
          { key: "nativeBridgePath", label: "Native bridge path", type: "string", required: false },
          { key: "writebackSecret", label: "Writeback approval secret", type: "secret", required: false }
        ] }]
      }
    });

    expect(defaultConnectionMode(postgres, makeSource({ endpoint: "postgres://db.internal:5432/app" }))).toBe("direct");
    expect(defaultConnectionMode(postgres, makeSource({ endpoint: "http://localhost:5432" }))).toBe("agent");
    expect(defaultConnectionMode(redis, undefined)).toBe("agent");

    const redisAgentCard = connectionTypeCards(redis).find((card) => card.id === "agent");
    const postgresAgentCard = connectionTypeCards(postgres).find((card) => card.id === "agent");
    expect(connectionTypeCards(redis).map((card) => card.id)).toEqual(["direct", "agent"]);
    expect(redisAgentCard?.rows[2]).toMatchObject({ tone: "neutral" });
    expect(redisAgentCard?.requirements.join(" ")).toContain("network route from the Agent");
    expect(postgresAgentCard?.rows[2]).toMatchObject({ tone: "neutral" });

    expect(endpointRows(codebeamer, undefined)).toContainEqual(["Endpoint", "Cloud tenant URL or local /cb context path"]);
    expect(endpointRows(codebeamer, undefined)).toContainEqual(["Credentials", "Registered connector service"]);
    expect(endpointRows(windchill, undefined).find(([label]) => label === "Endpoint")?.[1]).toContain("WINDCHILL_BASE_URL");
    expect(sourceSetupCredentialMode(windchill)).toBe("Windchill service account");
    expect(endpointRows(creo, undefined)).toContainEqual(["Native bridge path", "CREO_NATIVE_BRIDGE_PATH"]);
    expect(sourceSetupCredentialMode(creo)).toBe("Creo local runtime");
    const creoFields = sourceSetupConnectionFields(creo, undefined);
    expect(creoFields.find((field) => field.label === "Creo connector service URL")?.value).toContain("CREO_CONNECTOR_SERVICE_URL");
    expect(creoFields.find((field) => field.label === "Native bridge path")?.help).toContain("creo-native-bridge");
    const creoCredentials = sourceSetupCredentialFields(creo, "runtime");
    expect(creoCredentials.map((field) => field.label)).toEqual(["Service endpoint", "Native bridge path", "Writeback approval secret"]);
    expect(creoCredentials.find((field) => field.label === "Writeback approval secret")?.token).toBe("writebackSecret");
    expect(sourceSetupConnectionFields(redis, undefined).find((field) => field.label === "Redis URL")?.value).toBe("");
    expect(sourceSetupConnectionFields(redis, makeSource({ endpoint: "redis://127.0.0.1:6379/0" })).find((field) => field.label === "Redis URL")?.value).toBe("redis://127.0.0.1:6379/0");
    expect(sourceSetupEndpointValue("https://redis.example.com:6379")).toBe("https://redis.example.com:6379");
    const s3Fields = sourceSetupConnectionFields(makeSourceType({ id: "amazon-s3", name: "S3", configuration: {
      version: "1",
      connectionModes: ["direct"],
      defaultConnectionMode: "direct",
      fields: [{ key: "endpoint", label: "S3 endpoint", type: "string", required: false, defaultValue: "https://s3.amazonaws.com" }],
      credentialModes: [{ id: "none", label: "None", fields: [] }]
    } }), undefined);
    expect(s3Fields.find((field) => field.label === "S3 endpoint")?.value).toBe("https://s3.amazonaws.com");
    expect(s3Fields.map((field) => `${field.value} ${field.help}`).join(" ")).not.toContain("localhost");
    const restFields = sourceSetupConnectionFields(makeSourceType({ id: "rest-api", name: "REST API", configuration: {
      version: "2",
      connectionModes: ["direct", "agent"],
      defaultConnectionMode: "direct",
      fields: [{
        key: "paginationMode",
        label: "Pagination mode",
        type: "select",
        required: false,
        defaultValue: "single",
        options: ["single", "offset", "next_link"]
      }],
      credentialModes: [{ id: "none", label: "None", fields: [] }]
    } }), undefined);
    expect(restFields[0]).toMatchObject({
      key: "paginationMode",
      type: "select",
      value: "single",
      options: ["single", "offset", "next_link"]
    });
    expect(endpointRows(makeSourceType({ id: "amazon-s3", name: "S3" }), undefined).flat().join(" ")).not.toContain("local MinIO");
    const snowflakeRows = endpointRows(makeSourceType({ id: "snowflake", name: "Snowflake" }), undefined);
    expect(snowflakeRows[0]).toEqual(["Protocol", "JDBC"]);
    expect(sourceWizardEndpointSummary(snowflakeRows)).toBe("To be configured");
    expect(sourceSetupHealthSummary(makeSource({
      health: {
        configured: true,
        summary: "Connected to http://127.0.0.1:9000",
        diagnostics: []
      }
    }))).toBe("Connected to http://127.0.0.1:9000");
  });

  it("requires every schema-required connection and credential field before source creation", () => {
    const connectionFields = [{
      key: "endpoint",
      label: "Host URL",
      value: "",
      help: "PostgreSQL endpoint",
      required: true,
      type: "string" as const
    }, {
      key: "schema",
      label: "Schema",
      value: "public",
      help: "Database schema",
      required: false,
      type: "string" as const
    }];
    const credentialFields = [{
      key: "username",
      label: "Username",
      value: "",
      required: true
    }, {
      key: "password",
      label: "Password",
      value: "",
      required: true,
      encrypted: true
    }];

    expect(sourceWizardConnectionDetailsReady({
      connectionFields,
      connectionFieldValues: {},
      credentialFields,
      credentialValues: {}
    })).toBe(false);
    expect(sourceWizardConnectionDetailsReady({
      connectionFields,
      connectionFieldValues: { endpoint: "postgres://db.internal:5432/factory" },
      credentialFields,
      credentialValues: { username: "reader", password: "secret" }
    })).toBe(true);
    expect(sourceWizardConnectionDetailsReady({
      connectionFields,
      connectionFieldValues: { endpoint: "postgres://db.internal:5432/factory" },
      credentialAlreadyConfigured: true,
      credentialFields,
      credentialValues: {}
    })).toBe(true);
  });

  it("preserves authoritative source, agent, endpoint, and diagnostic values", () => {
    const zh = createI18n("zh-CN");
    const s3Source = makeSource({
      kind: "s3",
      name: "S3-compatible Object Storage",
      system: "MinIO S3",
      runtime: "s3_client",
      authMode: "basic",
      endpoint: "http://127.0.0.1:9000/foundry-platform-demo/foundry/source/"
    });
    const seedSource = makeSource({
      kind: "synthetic_seed",
      system: "ERP",
      runtime: "local_filesystem",
      authMode: "none",
      endpoint: "D:\\foundry_seed\\manufacturing_demo\\erp.json"
    });
    const apiKeySource = makeSource({ kind: "rest-api", authMode: "api_key" });
    const codebeamerSource = makeSource({ kind: "codebeamer_rest", runtime: "external_http" });
    const windchillSource = makeSource({ kind: "windchill_wrs", runtime: "live_wrs_client" });
    const creoSource = makeSource({ kind: "ptc-creo", runtime: "external_http" });
    const customRuntimeSource = makeSource({ kind: "custom", runtime: "derived_runtime" });
    const agentRuntimeSource = makeSource({ kind: "custom", runtime: "local_store" });

    expect(sourceDisplaySystem(s3Source)).toBe("MinIO S3");
    expect(sourceDisplayRuntime(s3Source)).toBe("s3_client");
    expect(sourceDisplayAuthMode(s3Source)).toBe("Username and password");
    expect(sourceDisplayEndpoint(s3Source, "N/A")).toBe("http://127.0.0.1:9000/foundry-platform-demo/foundry/source/");
    expect(sourceDisplaySystem(seedSource)).toBe("ERP");
    expect(sourceDisplayRuntime(seedSource)).toBe("local_filesystem");
    expect(sourceDisplayRuntime(codebeamerSource)).toBe("external_http");
    expect(sourceDisplayRuntime(windchillSource)).toBe("live_wrs_client");
    expect(sourceDisplayRuntime(creoSource)).toBe("external_http");
    expect(sourceDisplayRuntime(customRuntimeSource)).toBe("derived_runtime");
    expect(sourceDisplayRuntime(agentRuntimeSource)).toBe("local_store");
    expect(sourceDisplayAuthMode(seedSource)).toBe("Not required");
    expect(sourceDisplayAuthMode(apiKeySource)).toBe("API key");
    expect(sourceDisplayEndpoint(seedSource, "N/A")).toBe("D:\\foundry_seed\\manufacturing_demo\\erp.json");
    expect(agentDisplayName({ name: "S3 Node client" }, s3Source)).toBe("S3 Node client");
    expect(agentDisplayName({ name: "Manufacturing seed local reader" }, seedSource)).toBe("Manufacturing seed local reader");
    expect(agentDisplayRuntime({ runtime: "node_api" })).toBe("node_api");
    expect(agentDisplayHost({ host: "redis://127.0.0.1:6379/0" })).toBe("redis://127.0.0.1:6379/0");
    expect(agentDisplayHost({ host: "agent-01.customer.internal" })).toBe("agent-01.customer.internal");
    expect(sourceDisplayReference({ ...s3Source, id: "source-s3-minio-local", name: "S3-compatible Object Storage" })).toBe("source-s3-minio-local");
    expect(sourceDisplayTitle(s3Source, (value) => dataConnectionText(zh, value))).toBe("S3 \u517c\u5bb9\u5bf9\u8c61\u5b58\u50a8 (MinIO S3)");
    expect(sourceDisplayTitle(makeSource({ kind: "postgresql", name: "PostgreSQL", system: "PostgreSQL" }), (value) => dataConnectionText(zh, value))).toBe("PostgreSQL");
    expect(sourceDisplayTitle(makeSource({ kind: "redis", name: "Redis", system: "Redis" }), (value) => dataConnectionText(zh, value))).toBe("Redis");
    expect(sourceDisplayTitle(makeSource({ kind: "postgresql", name: "Factory ERP", system: "PostgreSQL" }), (value) => dataConnectionText(zh, value))).toBe("Factory ERP (PostgreSQL)");
    expect(customerFacingConnectionText("Using FOUNDRY_DATABASE_URL as a local development source fallback.")).toBe("Using FOUNDRY_DATABASE_URL as a local development source fallback.");
    expect(customerFacingConnectionText("Using local MinIO as an S3-compatible development endpoint.")).toBe("Using local MinIO as an S3-compatible development endpoint.");
    expect(customerFacingConnectionText("PostgreSQL Node client")).toBe("PostgreSQL Node client");
    expect(customerFacingConnectionText("Connected to http://127.0.0.1:9000")).toBe("Connected to http://127.0.0.1:9000");
    expect(customerFacingConnectionText(
      "Windchill WRS sync completed with no materialized rows for the selected object references."
    )).toBe("Windchill WRS sync completed with no materialized rows for the selected object references.");
    expect(customerFacingConnectionText(
      "Windchill WRS incremental sync completed with no new rows after the checkpoint; the existing mirror remains unchanged."
    )).toBe("Windchill WRS incremental sync completed with no new rows after the checkpoint; the existing mirror remains unchanged.");
  });

  it("finds live source examples for catalog source types", () => {
    const sources = [
      makeSource({ id: "source-s3", kind: "amazon-s3" }),
      makeSource({ id: "source-codebeamer-rest", kind: "codebeamer-rest" }),
      makeSource({ id: "source-windchill-live-wrs", kind: "windchill-wrs" }),
      makeSource({ id: "source-matlab-engine", kind: "matlab-engine" }),
      makeSource({ id: "source-ptc-creo-local-session", kind: "ptc-creo" }),
      makeSource({ id: "source-redis-live", kind: "redis" })
    ];

    expect(sourceForSourceType(makeSourceType({ id: "amazon-s3" }), sources)?.id).toBe("source-s3");
    expect(sourceForSourceType(makeSourceType({ id: "codebeamer-rest" }), sources)?.id).toBe("source-codebeamer-rest");
    expect(sourceForSourceType(makeSourceType({ id: "windchill-wrs" }), sources)?.id).toBe("source-windchill-live-wrs");
    expect(sourceForSourceType(makeSourceType({ id: "matlab-engine" }), sources)?.id).toBe("source-matlab-engine");
    expect(sourceForSourceType(makeSourceType({ id: "ptc-creo" }), sources)?.id).toBe("source-ptc-creo-local-session");
    expect(sourceForSourceType(makeSourceType({ id: "redis" }), sources)?.id).toBe("source-redis-live");
  });

  it("keeps create, resume, clone, and persisted-summary source identities separate", () => {
    const existingRestSource = makeSource({ id: "source-existing-rest", kind: "rest-api", name: "Existing REST source" });
    const persistedNewSource = makeSource({ id: "source-new-rest", kind: "rest-api", name: "New REST source" });

    expect(sourceWizardSetupSource({ mode: "create", sourceTemplate: existingRestSource })).toBeUndefined();
    expect(sourceWizardSetupSource({ mode: "resume", sourceTemplate: existingRestSource })).toBeUndefined();
    expect(sourceWizardSetupSource({ mode: "clone", sourceTemplate: existingRestSource })).toBe(existingRestSource);
    expect(sourceWizardSetupSource({ mode: "create", source: persistedNewSource, sourceTemplate: existingRestSource })).toBe(persistedNewSource);

    expect(sourceWizardShouldRestoreProjectDraft("create")).toBe(false);
    expect(sourceWizardShouldRestoreProjectDraft("clone")).toBe(false);
    expect(sourceWizardShouldRestoreProjectDraft("resume")).toBe(true);

    expect(sourceWizardPersistedActionSource({ source: persistedNewSource })).toBe(persistedNewSource);
    expect(sourceWizardPersistedActionSource({ savedSource: persistedNewSource, source: existingRestSource })).toBe(persistedNewSource);
    expect(sourceWizardPersistedActionSource({})).toBeUndefined();
  });

  it("routes home setup cards to real source paths when available", () => {
    const sources = [
      makeSource({ id: "source-s3-minio-local", kind: "amazon-s3", status: "ready" }),
      makeSource({ id: "source-manufacturing-erp-seed", kind: "synthetic_seed", status: "ready" }),
      makeSource({ id: "source-manufacturing-mes-seed", kind: "synthetic_seed", status: "ready" })
    ];

    expect(sourceForHomeSetupCard("upload", sources)?.id).toBe("source-s3-minio-local");
    expect(sourceForHomeSetupCard("generate", sources)?.id).toBe("source-manufacturing-erp-seed");

    expect(homeSetupCardActionModel("external", sources)).toMatchObject({
      actionKey: "Choose connector",
      statusKey: "Cloud direct or Agent",
      statusIntent: "success"
    });
    expect(homeSetupCardActionModel("upload", sources)).toMatchObject({
      actionKey: "Open object storage",
      sourceTab: "exploreSource",
      statusKey: "Ready",
      statusIntent: "success"
    });
    expect(homeSetupCardActionModel("generate", sources)).toMatchObject({
      actionKey: "Open sample data",
      sourceTab: "exploreSource",
      statusKey: "Ready",
      statusIntent: "success"
    });
    expect(homeSetupCardActionModel("upload", [])).toMatchObject({
      actionKey: "Choose connector",
      statusKey: "Needs setup",
      statusIntent: "warning"
    });
  });

  it("models external stack status from registry-backed syncs, agents, and webhooks", () => {
    const registry = makeRegistry({
      syncs: [{
        id: "sync-ready",
        sourceId: "source-custom",
        name: "Ready sync",
        mode: "batch",
        status: "ready",
        target: "dataset",
        description: "ready sync",
        schedule: "daily",
        tools: [],
        blockers: []
      }],
      agents: [{
        id: "agent-ready",
        sourceId: "source-custom",
        name: "Ready agent",
        runtime: "node_api",
        status: "ready",
        host: "agent-host",
        capabilities: [],
        diagnostics: []
      }],
      webhooks: []
    });

    expect(externalStackSummaryModel(registry)).toEqual({
      statusKey: "Ready",
      statusIntent: "success"
    });
    expect(externalStackCardModels(registry).map((card) => ({
      id: card.id,
      statusKey: card.statusKey,
      statusIntent: card.statusIntent,
      actionKey: card.actionKey,
      target: card.target
    }))).toEqual([
      { id: "foundryWorker", statusKey: "Ready", statusIntent: "success", actionKey: "Open syncs", target: "syncs" },
      { id: "agentBridge", statusKey: "Ready", statusIntent: "success", actionKey: "Open agents", target: "agents" },
      { id: "outbound", statusKey: "not configured", statusIntent: "warning", actionKey: "Open webhooks", target: "webhooks" }
    ]);

    const registryWithWebhook = makeRegistry({
      webhooks: [{
        id: "webhook-ready",
        sourceId: "source-custom",
        name: "Governed callback",
        direction: "outbound",
        status: "ready",
        endpointPolicy: "signed callback",
        actionTypes: ["approveChange"],
        guardrails: ["review required"],
        description: "governed callback"
      }]
    });

    expect(externalStackCardModels(registryWithWebhook).find((card) => card.id === "outbound")).toMatchObject({
      statusKey: "Ready",
      statusIntent: "success",
      actionKey: "Open webhooks",
      target: "webhooks"
    });
  });

});

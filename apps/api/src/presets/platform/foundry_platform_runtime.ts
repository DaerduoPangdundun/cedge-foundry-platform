import type {
  PlatformRuntime,
  PlatformRuntimeMetadata,
  PlatformRuntimePresetDescriptor
} from "../../core/runtime/platform_runtime_core.js";
import type { ActionTypeDefinition } from "#shared/actions";
import type { OntologyRegistryResponse } from "#shared/ontology";
import type { DataConnectionConnectorAdapter } from "../../data_connection/connectors/adapter.js";
import { createManufacturingSeedDataConnectionConnectorAdapter } from "../../data_connection/manufacturing_seed/manufacturing_seed_connector.js";
import {
  buildManufacturingSeedObjectRecords,
  MANUFACTURING_DEMO_SENTINEL_OBJECT_TYPE,
  manufacturingSeedObjectProviderRegistry
} from "../../data_connection/manufacturing_seed/manufacturing_seed_objects.js";
import { platformPlugins } from "../../plugins/index.js";
import type { PlatformRuntimeCapabilityRegistry } from "../../core/runtime/platform_runtime_capabilities.js";
import { composePlatformRuntime } from "../../core/runtime/platform_runtime_composition.js";
import type { PlatformRuntimeServices } from "../../core/runtime/platform_runtime_services.js";
import {
  PLATFORM_DEMO_CAPABILITIES,
  PLATFORM_DEMO_SOURCE_SYSTEM,
  buildPlatformDemoRuntimeAssetCatalog
} from "../demo/platform_demo_runtime_assets.js";
import {
  PLATFORM_AGENT_STUDIO_TOOLBOX,
  PLATFORM_AGENT_STUDIO_TOOLS
} from "../core/platform_core_runtime_seed.js";
import { localized } from "../core/platform_core_runtime_model.js";
import { createPlatformCoreRuntimeServicesAsync } from "../core/platform_core_runtime_services.js";
import { foundryRuntimeId } from "../../core/runtime/runtime_env.js";
import {
  AIP_LOGIC_INCIDENT_ACTION_TYPE_ID,
  AIP_LOGIC_INCIDENT_LOGIC_FUNCTION_ID,
  AIP_LOGIC_INCIDENT_OBJECT_TYPE_ID,
  createEmptyFoundryOntologyRegistry
} from "./foundry_platform_ontology.js";
import { simulationWorkerFleetCapacityChangeActionType } from "../../platform/simulation/simulation_worker_fleet_scaling_governance.js";
import { configuredPlatformActionBranchService } from "../../actions/branching/action_branch_http_service.js";
import { configuredPlatformActionScheduleService } from "../../actions/scheduling/action_schedule_http_service.js";
import { platformSystemTenantScope } from "../../platform/tenancy/platform_tenant_scope.js";
import { FOUNDRY_PLATFORM_MARKETPLACE_CATALOG } from "./foundry_platform_marketplace_catalog.js";

export const FOUNDRY_PLATFORM_TENANT = Object.freeze(platformSystemTenantScope());

const FOUNDRY_PLATFORM_DESCRIPTION = {
  default: "Source-neutral Foundry platform baseline for ontology, objects, tools, actions, data connections, scenarios, and logic.",
  translations: {
    "zh-CN": "面向本体、对象、工具、动作、数据连接、场景和逻辑的中立 Foundry 平台基线。",
    "ja-JP": "業務モデル、対象データ、実行機能、操作、外部情報接続、シナリオ、業務処理を扱う、接続元に依存しない Foundry 基盤の標準構成です。"
  }
};

function hasManufacturingDemoOntology(ontology: OntologyRegistryResponse): boolean {
  return ontology.objectTypes.some((objectType) => objectType.id === MANUFACTURING_DEMO_SENTINEL_OBJECT_TYPE);
}

class FoundryPlatformRuntime implements PlatformRuntime {
  readonly id: string;
  readonly title = "Foundry Platform";
  services!: PlatformRuntimeServices;
  capabilities!: PlatformRuntimeCapabilityRegistry;

  private constructor(private readonly appRoot: string) {
    this.id = foundryRuntimeId();
  }

  private coreRuntimeServiceOptions(): Parameters<typeof createPlatformCoreRuntimeServicesAsync>[1] {
    const ontologyContributions = installedPluginOntologyContributions(this);
    const actionContributions = [
      ...foundryPlatformAipLogicActionTypes(),
      simulationWorkerFleetCapacityChangeActionType(),
      ...installedPluginActionContributions(this)
    ];
    return {
      runtimeId: this.id,
      sourceConnector: "none",
      sourceSystem: "local-platform",
      presetEnvHint: "PLATFORM_PRESET_ID=foundry-platform",
      logicVersion: `${this.id}-logic-v1`,
      organizationId: FOUNDRY_PLATFORM_TENANT.organizationId,
      defaultSpaceId: FOUNDRY_PLATFORM_TENANT.spaceId,
      enableFoundryCoreServices: true,
      marketplaceCatalog: FOUNDRY_PLATFORM_MARKETPLACE_CATALOG,
      runtime: () => this,
      actionTypes: actionContributions,
      actionBranchService: configuredPlatformActionBranchService(),
      actionScheduleService: configuredPlatformActionScheduleService(),
      governedWriteExecutorBindings: installedPluginGovernedWriteExecutorContributions(this),
      ontologyRegistry: () => createEmptyFoundryOntologyRegistry(this.id, ontologyContributions),
      objectRecords: [],
      dataConnectionConnectorAdapters: [
        createManufacturingSeedDataConnectionConnectorAdapter({ appRoot: this.appRoot }),
        ...installedPluginDataConnectionConnectorAdapters(this)
      ],
      objectRecordExtensions: [
        (ontology) => hasManufacturingDemoOntology(ontology)
          ? buildManufacturingSeedObjectRecords(this.appRoot)
          : []
      ],
      dataConnectionObjectRecordExtensions: installedPluginDataConnectionObjectRecordExtensions(this),
      objectProviderRegistryExtensions: [
        (ontology) => hasManufacturingDemoOntology(ontology)
          ? manufacturingSeedObjectProviderRegistry()
          : undefined,
        ...installedPluginObjectProviderRegistryExtensions(this)
      ]
    };
  }

  private compose(services: PlatformRuntimeServices): void {
    const composition = composePlatformRuntime({
      plugins: platformPlugins,
      services
    });
    this.services = composition.services;
    this.capabilities = composition.capabilities;
  }

  get dataLabel(): string {
    return "source-neutral Foundry platform";
  }

  static async create(appRoot: string): Promise<FoundryPlatformRuntime> {
    const runtime = new FoundryPlatformRuntime(appRoot);
    runtime.compose(await createPlatformCoreRuntimeServicesAsync(
      runtime.appRoot,
      runtime.coreRuntimeServiceOptions()
    ));
    await runtime.services.ontology?.refresh?.();
    await runtime.rebuildIndexes();
    return runtime;
  }

  async metadata(): Promise<PlatformRuntimeMetadata> {
    const assets = buildPlatformDemoRuntimeAssetCatalog();
    const capabilityDescriptors = this.capabilities.list();
    const capabilityIds = capabilityDescriptors.map((capability) => capability.id);
    return {
      ok: true,
      kind: "platform_runtime",
      generatedAt: new Date().toISOString(),
      id: this.id,
      title: localized("Foundry Platform", "Foundry 平台", "Foundry 基盤"),
      dataLabel: this.dataLabel,
      preset: {
        id: this.id,
        title: localized("Foundry Platform baseline", "Foundry 平台基线", "Foundry 基盤標準構成"),
        description: foundryPlatformRuntimePreset.description,
        category: foundryPlatformRuntimePreset.category
      },
      sourceSystem: PLATFORM_DEMO_SOURCE_SYSTEM,
      shell: {
        workspaceName: localized("Speed workspace", "Speed 工作区", "Speed 作業領域"),
        searchPlaceholder: localized(
          "Search platform assets, capabilities, tools, and applications",
          "搜索平台资产、能力、工具和应用",
          "基盤資産、機能、実行機能、業務画面を検索"
        ),
        assistName: localized("Platform Assist", "平台助手", "基盤支援 AI")
      },
      capabilities: capabilityIds,
      capabilityDescriptors,
      businessCapabilities: [
        {
          id: "platform-runtime-foundation",
          title: localized("Platform runtime foundation", "平台运行时基础", "基盤実行環境の基礎"),
          summary: localized(
            "Source-neutral runtime shell, capability discovery, ontology registry, object query, tools, actions, data connections, scenarios, logic, marketplace, code, workshop, memory, and assistant services.",
            "中立运行时外壳、能力发现、本体注册表、对象查询、工具、动作、数据连接、场景、逻辑、应用市场、代码、应用构建、记忆和助手服务。",
            "接続元に依存しない実行環境の画面枠、機能検出、業務モデル台帳、対象照会、実行機能、操作、外部情報接続、シナリオ、業務処理、導入ひな型、コード管理、業務画面、記憶、支援 AI サービスです。"
          ),
          domain: "platform",
          status: "ready",
          demoFit: "current-demo",
          objectTypes: [AIP_LOGIC_INCIDENT_OBJECT_TYPE_ID],
          links: [],
          dataSources: ["local-platform"],
          toolboxes: ["platform.core", PLATFORM_AGENT_STUDIO_TOOLBOX.id],
          tools: [
            "/api/runtime",
            "/api/runtime/plugins",
            "/api/runtime/capabilities",
            "/api/model-studio",
            "/api/sql-studio",
            "/api/objects",
            "/api/object-sets/query",
            "/api/object-links/traverse",
            "/api/toolboxes",
            "/api/foundry-config",
            "/api/marketplace",
            "/api/code",
            "/api/foundry-code",
            "/api/memory",
            "/api/workshop",
            "/api/ask",
            ...PLATFORM_AGENT_STUDIO_TOOLS.map((tool) => tool.name)
          ],
          actionTypes: this.services.actions?.registry().actionTypes.map((action) => action.id) ?? [],
          scenarios: ["platform-runtime-smoke"],
          marketplaceProducts: ["foundry-platform-starter-kit"],
          frontendSections: [
            "overview",
            "files",
            "aipControl",
            "aipLogic",
            "agentStudio",
            "marketplace",
            "dataConnection",
            "pipeline",
            "modelStudio",
            "sqlStudio",
            "workflowLineage",
            "analysis",
            "workshop",
            "ontology",
            "code",
            "toolboxes",
            "actions",
            "sources",
            "scenarios",
            "governance"
          ],
          gaps: platformPlugins.length
            ? ["Installed source plugins are loaded through the plugin registry; source-specific runtime contexts remain plugin-owned."]
            : ["The source-neutral baseline intentionally excludes source-system semantics."],
          nextActions: platformPlugins.length
            ? ["Open a plugin connector from Data Connection, then bind credentials and source-specific syncs through that plugin."]
            : ["Install source plugins to add source-specific ontology mappings, tools, actions, and apps."]
        }
      ],
      sections: assets.sections,
      applications: assets.applications,
      homeActions: assets.homeActions,
      scenarioAssets: assets.scenarioAssets,
      assetPacks: assets.assetPacks,
      toolModules: [
        {
          id: "foundry-platform-core",
          title: localized("Foundry Platform Core", "Foundry 平台核心", "Foundry 基盤中核機能"),
          ontologySurface: "project-scoped-empty",
          objectTypes: [AIP_LOGIC_INCIDENT_OBJECT_TYPE_ID],
          toolboxes: ["platform.core", PLATFORM_AGENT_STUDIO_TOOLBOX.id],
          links: [],
          capabilities: capabilityIds,
          warnings: platformPlugins.length ? [] : [
            "Source plugins are not installed in the baseline runtime."
          ]
        }
      ]
    };
  }

  async rebuildIndexes(): Promise<void> {
    return;
  }
}

export async function createFoundryPlatformRuntime(appRoot: string): Promise<PlatformRuntime> {
  return FoundryPlatformRuntime.create(appRoot);
}

function installedPluginDataConnectionConnectorAdapters(runtime: PlatformRuntime): DataConnectionConnectorAdapter[] {
  return platformPlugins.flatMap((plugin) => plugin.dataConnectionConnectorAdapters?.(runtime) ?? []);
}

function installedPluginActionContributions(runtime: PlatformRuntime): ActionTypeDefinition[] {
  return platformPlugins.flatMap((plugin) => plugin.actionContributions?.(runtime) ?? []);
}

function installedPluginGovernedWriteExecutorContributions(runtime: PlatformRuntime) {
  return platformPlugins.flatMap((plugin) => plugin.governedWriteExecutorContributions?.(runtime) ?? []);
}

export function foundryPlatformAipLogicActionTypes(): ActionTypeDefinition[] {
  type LogicExecutor = NonNullable<ActionTypeDefinition["executor"]> & { function: { functionId: string } };
  return [{
    id: AIP_LOGIC_INCIDENT_ACTION_TYPE_ID,
    version: "1.0.0",
    title: "Create Flight Training Incident Report with AIP",
    description: "Collect a report text input, let AIP Logic derive structured incident fields, and submit a governed object-write proposal.",
    operation: "create_flight_training_incident_report",
    objectTypes: [AIP_LOGIC_INCIDENT_OBJECT_TYPE_ID],
    ontology: {
      primaryObjectType: AIP_LOGIC_INCIDENT_OBJECT_TYPE_ID,
      affectedObjectTypes: [AIP_LOGIC_INCIDENT_OBJECT_TYPE_ID],
      effectObjectTypes: [AIP_LOGIC_INCIDENT_OBJECT_TYPE_ID]
    },
    riskLevel: "medium",
    executionMode: "executor_v0",
    approvalRequired: true,
    realWriteEnvironmentFlag: "FOUNDRY_AIP_LOGIC_DEMO_WRITE_ENABLED",
    parameters: [
      {
        id: "reportText",
        label: "Report Text",
        type: "string",
        required: true,
        description: "Unstructured flight-training incident text."
      }
    ],
    validationRules: [{
      id: "report-text-required",
      phase: "proposal",
      severity: "medium",
      expression: "reportText.trim().length > 0",
      message: "Report Text is required before preparing an incident report proposal."
    }],
    effects: [{
      id: "create-flight-training-incident-report",
      kind: "function",
      target: AIP_LOGIC_INCIDENT_LOGIC_FUNCTION_ID,
      description: "Creates a Flight Training Incident Report proposal with title, hazards, severity, and follow-up steps.",
      function: {
        functionId: AIP_LOGIC_INCIDENT_LOGIC_FUNCTION_ID,
        version: "1.0.0",
        autoUpgrade: false,
        inputMappings: [{ functionInputId: "reportText", parameterId: "reportText" }],
        provenanceObjectTypeIds: [AIP_LOGIC_INCIDENT_OBJECT_TYPE_ID]
      }
    }],
    requiredToolboxes: ["platform.core"],
    executor: ({
      name: "logic_function",
      supported: true,
      function: { functionId: AIP_LOGIC_INCIDENT_LOGIC_FUNCTION_ID },
      notes: ["Backed by the official demo AIP Logic draft; the runtime prepares proposals before any write."]
    } as LogicExecutor),
    guardrails: ["proposal_required", "human_review_required"]
  }];
}

function installedPluginOntologyContributions(
  runtime: PlatformRuntime
): Parameters<typeof createEmptyFoundryOntologyRegistry>[1] {
  return platformPlugins.flatMap((plugin) => plugin.ontologyContributions?.(runtime) ?? []);
}

function installedPluginDataConnectionObjectRecordExtensions(runtime: PlatformRuntime) {
  return platformPlugins.flatMap((plugin) => plugin.dataConnectionObjectRecordExtensions?.(runtime) ?? []);
}

function installedPluginObjectProviderRegistryExtensions(runtime: PlatformRuntime) {
  return platformPlugins.flatMap((plugin) => plugin.objectProviderRegistryExtensions?.(runtime) ?? []);
}

export const foundryPlatformRuntimePreset: PlatformRuntimePresetDescriptor = {
  id: "foundry-platform",
  title: localized("Foundry Platform", "Foundry 平台", "Foundry 基盤"),
  description: FOUNDRY_PLATFORM_DESCRIPTION,
  category: "platform",
  sourceSystem: PLATFORM_DEMO_SOURCE_SYSTEM,
  capabilities: PLATFORM_DEMO_CAPABILITIES,
  create: createFoundryPlatformRuntime
};

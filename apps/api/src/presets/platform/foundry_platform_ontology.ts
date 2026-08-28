import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { OntologyRegistryResponse } from "#shared/ontology";
import { OFFICIAL_DEMO_HAUNTED_HOUSE_PIPELINE_RESOURCE_ID, OFFICIAL_DEMO_PROJECT_ID } from "#shared/projects";
import { heavyConnectorRuntimeOntologyDataSources } from "../../data_connection/connectors/runtime_ontology_data_sources.js";
import { dataConnectionMirroredDatasetOntologyContribution } from "../../data_connection/storage/mirror_dataset_object_projection.js";
import { manufacturingSeedOntologyDataSources } from "../../data_connection/manufacturing_seed/manufacturing_seed_connector.js";
import { withDerivedOntologyResources } from "../../ontology/registry/ontology_resource_derivation.js";
import { localized } from "../core/platform_core_runtime_model.js";
import { platformModelResourceOntologySlice } from "../core/platform_core_runtime_registry.js";
import {
  AIP_LOGIC_INCIDENT_OBJECT_TYPE_ID,
  HALLOWEEN_HAUNTED_HOUSE_OBJECT_TYPE_ID,
  HALLOWEEN_RECOMMEND_HAUNTED_HOUSE_LOGIC_FUNCTION_ID,
  HALLOWEEN_MONSTER_OBJECT_TYPE_ID
} from "./foundry_platform_demo_ids.js";

export type FoundryPlatformOntologyContribution = Pick<OntologyRegistryResponse, "dataSources" | "objectTypes" | "links" | "queryPatterns">;

const OFFICIAL_DEMO_ONTOLOGY_ASSET_DIR = join(process.cwd(), "apps", "foundry-web", "public", "assets", "demo-ontology");

export {
  AIP_LOGIC_INCIDENT_ACTION_TYPE_ID,
  AIP_LOGIC_INCIDENT_LOGIC_FUNCTION_ID,
  AIP_LOGIC_INCIDENT_OBJECT_TYPE_ID,
  HALLOWEEN_HAUNTED_HOUSE_OBJECT_TYPE_ID,
  HALLOWEEN_RECOMMEND_HAUNTED_HOUSE_LOGIC_FUNCTION_ID,
  HALLOWEEN_MONSTER_OBJECT_TYPE_ID
} from "./foundry_platform_demo_ids.js";

export function createEmptyFoundryOntologyRegistry(
  runtimeId: string,
  contributions: FoundryPlatformOntologyContribution[] = []
): OntologyRegistryResponse {
  const generatedAt = new Date().toISOString();
  const aipLogicDemoOntology = foundryPlatformAipLogicDemoOntology();
  const halloweenRagOntology = foundryPlatformHalloweenRagDemoOntology();
  const coffeeOsdkDemoOntology = foundryPlatformCoffeeOsdkDemoOntology();
  const mirrorDatasetOntology = dataConnectionMirroredDatasetOntologyContribution();
  const modelResourceOntology = platformModelResourceOntologySlice({
    runtimeId,
    sourceConnector: "none",
    sourceSystem: "local-platform",
    presetEnvHint: "PLATFORM_PRESET_ID=foundry-platform",
    logicVersion: `${runtimeId}-logic-v1`,
    enableFoundryCoreServices: true
  });
  const dataSources = [
    {
      id: "local-platform",
      label: localized("Local Platform", "本地平台", "ローカル基盤"),
      kind: "local_store",
      status: "ready",
      description: localized(
        "Project-scoped local runtime storage.",
        "项目范围内的本地运行时存储。",
        "案件範囲のローカル実行環境保管です。"
      ),
      evidence: ["No external source connector required."]
    },
    ...modelResourceOntology.dataSources,
    ...heavyConnectorRuntimeOntologyDataSources(),
    ...mirrorDatasetOntology.dataSources,
    ...aipLogicDemoOntology.dataSources,
    ...halloweenRagOntology.dataSources,
    ...coffeeOsdkDemoOntology.dataSources,
    ...manufacturingSeedOntologyDataSources(),
    ...contributions.flatMap((contribution) => contribution.dataSources)
  ] satisfies OntologyRegistryResponse["dataSources"];
  const objectTypes = [
    ...modelResourceOntology.objectTypes,
    ...mirrorDatasetOntology.objectTypes,
    ...aipLogicDemoOntology.objectTypes,
    ...halloweenRagOntology.objectTypes,
    ...coffeeOsdkDemoOntology.objectTypes,
    ...contributions.flatMap((contribution) => contribution.objectTypes)
  ] satisfies OntologyRegistryResponse["objectTypes"];
  const links = [
    ...modelResourceOntology.links,
    ...mirrorDatasetOntology.links,
    ...aipLogicDemoOntology.links,
    ...halloweenRagOntology.links,
    ...coffeeOsdkDemoOntology.links,
    ...contributions.flatMap((contribution) => contribution.links)
  ] satisfies OntologyRegistryResponse["links"];
  const queryPatterns = [
    ...modelResourceOntology.queryPatterns,
    ...mirrorDatasetOntology.queryPatterns,
    ...aipLogicDemoOntology.queryPatterns,
    ...halloweenRagOntology.queryPatterns,
    ...coffeeOsdkDemoOntology.queryPatterns,
    ...contributions.flatMap((contribution) => contribution.queryPatterns)
  ] satisfies OntologyRegistryResponse["queryPatterns"];
  return withDerivedOntologyResources({
    ok: true,
    kind: "ontology_registry",
    generatedAt,
    version: `${runtimeId}-ontology-v1`,
    summary: {
      nodeTypes: objectTypes.length,
      linkTypes: links.length,
      dataSources: dataSources.length,
      queryPatterns: queryPatterns.length,
      implementedLinks: links.filter((link) => link.implemented).length,
      sampleNodes: 0
    },
    objectTypes,
    links,
    dataSources,
    sourceMappings: [],
    queryPatterns,
    configuration: {
      configured: false,
      root: `${runtimeId}://ontology`,
      mode: "configuration_required",
      files: [],
      validation: {
        ok: true,
        errors: [],
        warnings: ["Ontology configuration is required before runtime object types are available."]
      }
    },
    governance: {
      configurable: true,
      graphDatabase: false,
      versionedDefinitions: true,
      approvalRequiredForChanges: true,
      notes: [
        "The Foundry Platform runtime starts with an empty project-scoped ontology; add object types through Foundry Config."
      ]
    },
    gaps: [
      "No project-specific object types have been configured yet."
    ],
    nextActions: [
      "Create ontology object types in the active project before querying domain objects."
    ]
  });
}

export function foundryPlatformHalloweenRagDemoOntology(): FoundryPlatformOntologyContribution {
  return readOfficialDemoOntologyContribution("official-demo-hauntology-ontology.json");
}

function readOfficialDemoOntologyContribution(fileName: string): FoundryPlatformOntologyContribution {
  const parsed = JSON.parse(readFileSync(join(OFFICIAL_DEMO_ONTOLOGY_ASSET_DIR, fileName), "utf8")) as Partial<FoundryPlatformOntologyContribution>;
  const hauntedHouse = parsed.objectTypes?.find((objectType) => objectType.id === HALLOWEEN_HAUNTED_HOUSE_OBJECT_TYPE_ID);
  const monster = parsed.objectTypes?.find((objectType) => objectType.id === HALLOWEEN_MONSTER_OBJECT_TYPE_ID);
  const queryPattern = parsed.queryPatterns?.find((pattern) => pattern.id === "official-demo-hauntology-rag");
  if (
    !Array.isArray(parsed.dataSources) ||
    !Array.isArray(parsed.objectTypes) ||
    !Array.isArray(parsed.links) ||
    !Array.isArray(parsed.queryPatterns) ||
    hauntedHouse?.projectBinding?.projectId !== OFFICIAL_DEMO_PROJECT_ID ||
    hauntedHouse.projectBinding.resourceId !== OFFICIAL_DEMO_HAUNTED_HOUSE_PIPELINE_RESOURCE_ID ||
    hauntedHouse.projectBinding.resourceType !== "data-pipeline" ||
    monster?.projectBinding?.projectId !== OFFICIAL_DEMO_PROJECT_ID ||
    monster.projectBinding.resourceId !== OFFICIAL_DEMO_HAUNTED_HOUSE_PIPELINE_RESOURCE_ID ||
    monster.projectBinding.resourceType !== "data-pipeline" ||
    !queryPattern?.tools.includes(HALLOWEEN_RECOMMEND_HAUNTED_HOUSE_LOGIC_FUNCTION_ID)
  ) {
    throw new Error(`invalid official demo ontology asset: ${fileName}`);
  }
  return parsed as FoundryPlatformOntologyContribution;
}

export function foundryPlatformAipLogicDemoOntology(): FoundryPlatformOntologyContribution {
  return {
    dataSources: [{
      id: "aip-logic-action-demo",
      label: localized("AIP Logic action demo", "AIP Logic 动作示例", "業務処理操作デモ"),
      kind: "local_store",
      status: "ready",
      description: localized(
        "Source-neutral demonstration ontology used by the AIP Logic tool-use video flow.",
        "AIP Logic 工具使用视频流程所用的中立演示本体。",
        "業務処理の実行機能利用デモで使う、接続元に依存しない見本の業務モデルです。"
      ),
      evidence: ["Matches the Flight Training Incident Report object and action proposal used in the demo."]
    }],
    objectTypes: [{
      id: AIP_LOGIC_INCIDENT_OBJECT_TYPE_ID,
      label: localized("Flight Training Incident Report", "飞行训练事件报告", "飛行訓練インシデント報告"),
      description: localized(
        "A governed report object prepared from unstructured flight-training incident text.",
        "从非结构化飞行训练事件文本准备的受治理报告对象。",
        "構造化されていない飛行訓練インシデント文から作成される、統制対象の報告オブジェクトです。"
      ),
      category: "aip.logic.demo",
      primaryKey: "primaryKey",
      displayField: "reportTitle",
      dataSources: ["aip-logic-action-demo"],
      properties: [
        { id: "primaryKey", label: localized("Primary Key", "主键", "主キー"), type: "string", required: true },
        { id: "reportTitle", label: localized("Report Title", "报告标题", "報告タイトル"), type: "string", required: true },
        { id: "reportText", label: localized("Report Text", "报告正文", "報告本文"), type: "string", required: true },
        { id: "hazardsFound", label: localized("Hazards Found", "发现的风险", "検出された危険要因"), type: "string" },
        { id: "severity", label: localized("Severity", "严重度", "重大度"), type: "string" },
        { id: "followUpSteps", label: localized("Follow-up Steps", "后续步骤", "後続対応"), type: "string" }
      ],
      tools: ["agent.apply_action"],
      sampleCount: 0
    }],
    links: [],
    queryPatterns: [{
      id: "flight-training-incident-action-review",
      label: localized("Flight training incident action review", "飞行训练事件动作审阅", "飛行訓練インシデント操作確認"),
      description: localized(
        "Review AIP-generated incident report proposals before a governed object write.",
        "在受治理对象写入前审阅 AIP 生成的事件报告提案。",
        "統制された対象書き込みの前に、AI が生成したインシデント報告提案を確認します。"
      ),
      startTypes: [AIP_LOGIC_INCIDENT_OBJECT_TYPE_ID],
      traverses: [],
      tools: ["agent.apply_action"],
      scenarioIds: ["platform-runtime-smoke"],
      status: "ready"
    }]
  };
}

export function foundryPlatformCoffeeOsdkDemoOntology(): FoundryPlatformOntologyContribution {
  const dataSourceId = "coffee-osdk-demo";
  return {
    dataSources: [{
      id: dataSourceId,
      label: localized("Coffee OSDK demo", "Coffee OSDK 示例", "Coffee OSDK デモ"),
      kind: "local_store",
      status: "ready",
      description: localized(
        "Governed sample data for the Coffee Operating Picture OSDK tutorial.",
        "用于 Coffee Operating Picture OSDK 教程的受治理示例数据。",
        "Coffee Operating Picture OSDK チュートリアル向けの統制されたサンプルデータです。"
      ),
      evidence: ["Provides the Supplier, Delivery Log, and Ingredient object types used by the OSDK tutorial."]
    }],
    objectTypes: [
      {
        id: "OsdkSupplier",
        label: "[OSDK] Supplier",
        description: "Coffee suppliers and their delivery relationships.",
        category: "osdk.coffee",
        primaryKey: "supplierId",
        displayField: "supplierName",
        dataSources: [dataSourceId],
        properties: [
          { id: "supplierId", label: "Supplier ID", type: "string", required: true },
          { id: "supplierName", label: "Supplier name", type: "string", required: true }
        ],
        tools: [],
        sampleCount: 0
      },
      {
        id: "OsdkDeliveryLog",
        label: "[OSDK] Delivery Log",
        description: "Delivery dates, quantities, and receipt status for coffee inventory.",
        category: "osdk.coffee",
        primaryKey: "deliveryId",
        displayField: "deliveryId",
        dataSources: [dataSourceId],
        properties: [
          { id: "deliveryId", label: "Delivery ID", type: "string", required: true },
          { id: "dueAt", label: "Due at", type: "datetime" },
          { id: "status", label: "Status", type: "string" }
        ],
        tools: [],
        sampleCount: 0
      },
      {
        id: "OsdkIngredient",
        label: "[OSDK] Ingredient",
        description: "Coffee ingredients and their current inventory availability.",
        category: "osdk.coffee",
        primaryKey: "ingredientId",
        displayField: "ingredientName",
        dataSources: [dataSourceId],
        properties: [
          { id: "ingredientId", label: "Ingredient ID", type: "string", required: true },
          { id: "ingredientName", label: "Ingredient name", type: "string", required: true },
          { id: "inventoryStatus", label: "Inventory status", type: "string" }
        ],
        tools: [],
        sampleCount: 0
      }
    ],
    links: [
      {
        id: "OsdkSupplier.deliveries",
        label: "Supplier deliveries",
        from: "OsdkSupplier",
        to: "OsdkDeliveryLog",
        cardinality: "one_to_many",
        fromSide: {
          objectTypeId: "OsdkSupplier",
          displayName: "Supplier",
          pluralDisplayName: "Suppliers",
          apiName: "suppliers",
          visibility: "normal"
        },
        toSide: {
          objectTypeId: "OsdkDeliveryLog",
          displayName: "Delivery",
          pluralDisplayName: "Deliveries",
          apiName: "deliveries",
          visibility: "normal"
        },
        description: "Deliveries recorded for a supplier.",
        dataSources: [dataSourceId],
        resolverTools: [],
        implemented: true,
        sampleCount: 0
      },
      {
        id: "OsdkSupplier.ingredients",
        label: "Supplier ingredients",
        from: "OsdkSupplier",
        to: "OsdkIngredient",
        cardinality: "many_to_many",
        fromSide: {
          objectTypeId: "OsdkSupplier",
          displayName: "Supplier",
          pluralDisplayName: "Suppliers",
          apiName: "ingredientSuppliers",
          visibility: "normal"
        },
        toSide: {
          objectTypeId: "OsdkIngredient",
          displayName: "Ingredient",
          pluralDisplayName: "Ingredients",
          apiName: "ingredients",
          visibility: "normal"
        },
        description: "Ingredients provided by a supplier.",
        dataSources: [dataSourceId],
        resolverTools: [],
        implemented: true,
        sampleCount: 0
      }
    ],
    queryPatterns: []
  };
}

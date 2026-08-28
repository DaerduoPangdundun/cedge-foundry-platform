import {
  actionAuthorizationUsesPrincipalConstraints,
  actionAuthorizationUsesSecurityConstraints,
  type ActionTypeRegistryResponse
} from "#shared/actions";
import type { OntologyDataSourceDefinition, OntologyRegistryResponse } from "#shared/ontology";
import type { PlatformCoreRuntimeServiceOptions } from "./platform_core_runtime_model.js";
import type { PlatformObjectProviderRegistryScope } from "../../core/runtime/platform_runtime_services.js";
import {
  DATA_CONNECTION_MIRROR_ONTOLOGY_DATA_SOURCE_ID,
  dataConnectionMirroredDatasetOntologyContribution
} from "../../data_connection/storage/mirror_dataset_object_projection.js";
import {
  HEAVY_CONNECTOR_RUNTIME_ONTOLOGY_DATA_SOURCE_IDS,
  heavyConnectorRuntimeOntologyDataSources
} from "../../data_connection/connectors/runtime_ontology_data_sources.js";
import { withDerivedOntologyResources } from "../../ontology/registry/ontology_resource_derivation.js";
import { nowIso } from "./platform_core_runtime_model.js";
import {
  PLATFORM_CORE_ECHO_TOOL,
  PLATFORM_CORE_SCENARIO
} from "./platform_core_runtime_seed.js";
import { localized } from "./platform_core_runtime_model.js";

export function emptyPlatformCoreActionRegistry(options: PlatformCoreRuntimeServiceOptions): ActionTypeRegistryResponse {
  const generatedAt = nowIso();
  const actionTypes = options.actionTypes ?? [];
  const hasActionTypes = actionTypes.length > 0;
  return {
    ok: true,
    kind: "action_type_registry",
    generatedAt,
    version: `${options.runtimeId}-actions-v1`,
    summary: actionRegistrySummary(actionTypes),
    actionTypes,
    configuration: {
      configured: true,
      root: `${options.runtimeId}://actions`,
      mode: "configured_overlay",
      files: [],
      validation: {
        ok: true,
        errors: [],
        warnings: hasActionTypes
          ? []
          : [`The ${options.runtimeId} runtime intentionally exposes no write action types.`]
      }
    },
    governance: {
      configurable: true,
      versionedDefinitions: true,
      approvalRequiredForChanges: true,
      roleBasedAuthorization: actionTypes.some((action) =>
        actionAuthorizationUsesPrincipalConstraints(action.authorization)
      ),
      markingBasedAuthorization: actionTypes.some((action) =>
        actionAuthorizationUsesSecurityConstraints(action.authorization)
      ),
      notes: [
        hasActionTypes
          ? "Write governance routes are present; installed action types are proposal-first unless an executor explicitly supports real writes."
          : "Write governance routes are present, but this source-neutral preset declares no executable write operations."
      ]
    },
    gaps: hasActionTypes
      ? actionTypes
        .filter((action) => action.executionMode !== "executor_v0" || !action.executor?.supported)
        .map((action) => `ActionType ${action.id} is registered without a real-write executor.`)
      : [
          "Install or define action types before using governed write proposals in this preset."
        ],
    nextActions: hasActionTypes
      ? [
          "Create governed proposals against the registered ActionTypes before attaching any real-write executor."
        ]
      : [
          "Use Marketplace or Foundry Config drafts to add source-neutral action definitions."
        ]
  };
}

function actionRegistrySummary(actionTypes: ActionTypeRegistryResponse["actionTypes"]): ActionTypeRegistryResponse["summary"] {
  return {
    actionTypes: actionTypes.length,
    executorV0Supported: actionTypes.filter((action) => action.executionMode === "executor_v0" && action.executor?.supported).length,
    blocked: actionTypes.filter((action) => action.executionMode === "blocked").length,
    approvalRequired: actionTypes.filter((action) => action.approvalRequired).length,
    roleProtected: actionTypes.filter((action) =>
      actionAuthorizationUsesPrincipalConstraints(action.authorization)
    ).length,
    markingProtected: actionTypes.filter((action) =>
      actionAuthorizationUsesSecurityConstraints(action.authorization)
    ).length
  };
}

export function createPlatformCoreOntologyRegistry(
  options: PlatformCoreRuntimeServiceOptions,
  _scope?: PlatformObjectProviderRegistryScope
): OntologyRegistryResponse {
  const mirrorDatasetOntology = dataConnectionMirroredDatasetOntologyContribution();
  const dataSources = [
    {
      id: "local-platform",
      label: localized("Local Platform", "本地平台", "ローカル基盤"),
      kind: "local_store",
      status: "ready",
      description: localized(
        "Source-neutral local runtime metadata and platform storage.",
        "中立的本地运行时元数据和平台存储。",
        "接続元に依存しないローカル実行環境のメタデータと基盤保管です。"
      ),
      evidence: ["No external source connector required."]
    },
    {
      id: "platform-model-registry",
      label: localized("Platform Model Registry", "平台模型注册表", "基盤モデル台帳"),
      kind: "local_store",
      status: "ready",
      description: localized(
        "First-class platform model, endpoint, binding, and vector index registry.",
        "平台模型、端点、绑定和向量索引的一等注册表。",
        "基盤モデル、応答先、紐付け、ベクトル索引を管理対象として扱う台帳です。"
      ),
      evidence: ["Backed by the model-resources runtime service."]
    },
    ...heavyConnectorRuntimeOntologyDataSources(),
    ...mirrorDatasetOntology.dataSources,
    ...platformCoreOntologyDataSourceExtensions(options)
  ] satisfies OntologyDataSourceDefinition[];

  return withDerivedOntologyResources({
    ok: true,
    kind: "ontology_registry",
    generatedAt: nowIso(),
    version: `${options.runtimeId}-ontology-v1`,
    summary: {
      nodeTypes: 6,
      linkTypes: 9,
      dataSources: dataSources.length,
      queryPatterns: 2,
      implementedLinks: 9,
      sampleNodes: 0
    },
    objectTypes: [
      {
        id: "PlatformAsset",
        label: localized("Platform Asset", "平台资产", "基盤資産"),
        description: localized(
          "A generic reusable asset exposed by a runtime preset.",
          "运行时预设公开的通用可复用资产。",
          "実行環境プリセットが公開する汎用的な再利用可能資産です。"
        ),
        category: "platform",
        primaryKey: "id",
        displayField: "name",
        dataSources: ["local-platform"],
        properties: [
          { id: "id", label: "ID", type: "string", required: true },
          { id: "name", label: localized("Name", "名称", "名称"), type: "string", required: true },
          { id: "kind", label: localized("Kind", "类型", "種別"), type: "string" }
        ],
        tools: [PLATFORM_CORE_ECHO_TOOL.name],
        sampleCount: 0
      },
      {
        id: "RuntimeCapability",
        label: localized("Runtime Capability", "运行时能力", "実行環境機能"),
        description: localized(
          "A capability descriptor installed by the active runtime.",
          "当前运行时安装的能力描述。",
          "現在の実行環境に導入されている機能の説明です。"
        ),
        category: "platform",
        primaryKey: "id",
        displayField: "title",
        dataSources: ["local-platform"],
        properties: [
          { id: "id", label: "ID", type: "string", required: true },
          { id: "category", label: localized("Category", "类别", "分類"), type: "string" },
          { id: "service", label: localized("Service", "服务", "サービス"), type: "string" }
        ],
        tools: [PLATFORM_CORE_ECHO_TOOL.name],
        sampleCount: 0
      },
      {
        id: "platform.AIModel",
        label: localized("AI Model", "AI 模型", "AI モデル"),
        description: localized(
          "A governed chat or embedding model registered for platform use.",
          "已登记供平台使用的受治理对话或嵌入模型。",
          "基盤で利用するために登録された、統制対象の対話モデルまたは埋め込みモデルです。"
        ),
        category: "platform.model",
        primaryKey: "assetId",
        displayField: "displayName",
        dataSources: ["platform-model-registry"],
        properties: [
          { id: "assetId", label: localized("Asset ID", "资产 ID", "資産 ID"), type: "string", required: true },
          { id: "displayName", label: localized("Display name", "显示名称", "表示名"), type: "string", required: true },
          { id: "kind", label: localized("Kind", "类型", "種別"), type: "string", required: true },
          { id: "provider", label: localized("Provider", "提供方", "提供元"), type: "string", required: true },
          { id: "providerModel", label: localized("Provider model", "提供方模型", "提供元モデル"), type: "string", required: true },
          { id: "status", label: localized("Status", "状态", "状態"), type: "string", required: true },
          { id: "capabilities", label: localized("Capabilities", "能力", "機能"), type: "array", arrayItemType: "string" },
          { id: "scopeType", label: localized("Scope type", "范围类型", "範囲種別"), type: "string" },
          { id: "scopeId", label: localized("Scope ID", "范围 ID", "範囲 ID"), type: "string" },
          { id: "experimental", label: localized("Experimental", "实验性", "試験提供"), type: "boolean" },
          { id: "notes", label: localized("Notes", "备注", "備考"), type: "string" }
        ],
        tools: [PLATFORM_CORE_ECHO_TOOL.name],
        sampleCount: 0
      },
      {
        id: "platform.ModelEndpoint",
        label: localized("Model Endpoint", "模型端点", "モデル応答先"),
        description: localized(
          "A callable endpoint and protocol adapter for a registered model.",
          "已注册模型的可调用端点和协议适配器。",
          "登録済みモデルを呼び出すための応答先と通信方式のアダプターです。"
        ),
        category: "platform.model",
        primaryKey: "endpointId",
        displayField: "displayName",
        dataSources: ["platform-model-registry"],
        properties: [
          { id: "endpointId", label: localized("Endpoint ID", "端点 ID", "応答先 ID"), type: "string", required: true },
          { id: "assetId", label: localized("Asset ID", "资产 ID", "資産 ID"), type: "string", required: true },
          { id: "displayName", label: localized("Display name", "显示名称", "表示名"), type: "string", required: true },
          { id: "protocol", label: localized("Protocol", "协议", "通信方式"), type: "string", required: true },
          { id: "provider", label: localized("Provider", "提供方", "提供元"), type: "string", required: true },
          { id: "apiBase", label: localized("API base", "API 基址", "API 基点"), type: "string" },
          { id: "apiPath", label: localized("API path", "API 路径", "API 経路"), type: "string" },
          { id: "requestFormat", label: localized("Request format", "请求格式", "要求形式"), type: "string" },
          { id: "authMode", label: localized("Auth mode", "认证模式", "認証方式"), type: "string", required: true },
          { id: "status", label: localized("Status", "状态", "状態"), type: "string", required: true }
        ],
        tools: [PLATFORM_CORE_ECHO_TOOL.name],
        sampleCount: 0
      },
      {
        id: "platform.ModelBinding",
        label: localized("Model Binding", "模型绑定", "モデル紐付け"),
        description: localized(
          "A scoped capability binding that selects which model endpoint powers a platform task.",
          "按范围选择模型端点来支撑平台任务的能力绑定。",
          "基盤作業に使うモデル応答先を範囲ごとに選択する機能紐付けです。"
        ),
        category: "platform.model",
        primaryKey: "bindingId",
        displayField: "bindingId",
        dataSources: ["platform-model-registry"],
        properties: [
          { id: "bindingId", label: localized("Binding ID", "绑定 ID", "紐付け ID"), type: "string", required: true },
          { id: "capability", label: localized("Capability", "能力", "機能"), type: "string", required: true },
          { id: "scopeType", label: localized("Scope type", "范围类型", "範囲種別"), type: "string", required: true },
          { id: "scopeId", label: localized("Scope ID", "范围 ID", "範囲 ID"), type: "string" },
          { id: "default", label: localized("Default", "默认", "標準"), type: "boolean" }
        ],
        tools: [PLATFORM_CORE_ECHO_TOOL.name],
        sampleCount: 0
      },
      {
        id: "platform.VectorIndex",
        label: localized("Vector Index", "向量索引", "ベクトル索引"),
        description: localized(
          "A vector collection backed by an embedding model endpoint.",
          "由嵌入模型端点支撑的向量集合。",
          "埋め込みモデル応答先によって作成されるベクトル集合です。"
        ),
        category: "platform.model",
        primaryKey: "indexId",
        displayField: "displayName",
        dataSources: ["platform-model-registry"],
        properties: [
          { id: "indexId", label: localized("Index ID", "索引 ID", "索引 ID"), type: "string", required: true },
          { id: "displayName", label: localized("Display name", "显示名称", "表示名"), type: "string", required: true },
          { id: "vectorStore", label: localized("Vector store", "向量存储", "ベクトル保管"), type: "string", required: true },
          { id: "collectionName", label: localized("Collection", "集合", "集合"), type: "string", required: true },
          { id: "dimension", label: localized("Dimension", "维度", "次元"), type: "number" },
          { id: "distanceMetric", label: localized("Distance metric", "距离度量", "距離尺度"), type: "string" },
          { id: "scopeType", label: localized("Scope type", "范围类型", "範囲種別"), type: "string" },
          { id: "scopeId", label: localized("Scope ID", "范围 ID", "範囲 ID"), type: "string" }
        ],
        tools: [PLATFORM_CORE_ECHO_TOOL.name],
        sampleCount: 0
      },
      ...mirrorDatasetOntology.objectTypes
    ],
    links: [
      {
        id: "asset-uses-capability",
        label: localized("Asset uses capability", "资产使用能力", "資産が機能を使用"),
        from: "PlatformAsset",
        to: "RuntimeCapability",
        cardinality: "many_to_many",
        description: localized(
          "Maps generic platform assets to the runtime capabilities they require.",
          "将通用平台资产映射到其所需的运行时能力。",
          "汎用的な基盤資産を、それが必要とする実行環境機能へ対応付けます。"
        ),
        dataSources: ["local-platform"],
        resolverTools: [PLATFORM_CORE_ECHO_TOOL.name],
        implemented: true,
        sampleCount: 0
      },
      {
        id: "ai-model-has-endpoint",
        label: localized("AI model has endpoint", "AI 模型拥有端点", "AI モデルが応答先を持つ"),
        from: "platform.AIModel",
        to: "platform.ModelEndpoint",
        cardinality: "one_to_many",
        ...bidirectionalLinkSides({
          from: "platform.AIModel",
          fromName: localized("AI model", "AI 模型", "AI モデル"),
          fromPlural: localized("AI models", "AI 模型", "AI モデル"),
          fromApiName: "aiModels",
          to: "platform.ModelEndpoint",
          toName: localized("Model endpoint", "模型端点", "モデル応答先"),
          toPlural: localized("Model endpoints", "模型端点", "モデル応答先"),
          toApiName: "endpoints"
        }),
        description: localized(
          "Connects a registered model asset to its callable endpoint adapters.",
          "将已注册模型资产连接到可调用端点适配器。",
          "登録済みモデル資産を、呼び出し可能な応答先アダプターへ接続します。"
        ),
        dataSources: ["platform-model-registry"],
        resolverTools: [PLATFORM_CORE_ECHO_TOOL.name],
        implemented: true,
        sampleCount: 0
      },
      {
        id: "ai-model-has-binding",
        label: localized("AI model has binding", "AI 模型拥有绑定", "AI モデルが紐付けを持つ"),
        from: "platform.AIModel",
        to: "platform.ModelBinding",
        cardinality: "one_to_many",
        ...bidirectionalLinkSides({
          from: "platform.AIModel",
          fromName: localized("AI model", "AI 模型", "AI モデル"),
          fromPlural: localized("AI models", "AI 模型", "AI モデル"),
          fromApiName: "aiModels",
          to: "platform.ModelBinding",
          toName: localized("Model binding", "模型绑定", "モデル紐付け"),
          toPlural: localized("Model bindings", "模型绑定", "モデル紐付け"),
          toApiName: "bindings"
        }),
        description: localized(
          "Connects a registered model to platform capabilities that currently select it.",
          "将已注册模型连接到当前选择它的平台能力。",
          "登録済みモデルを、それを現在選択している基盤機能へ接続します。"
        ),
        dataSources: ["platform-model-registry"],
        resolverTools: [PLATFORM_CORE_ECHO_TOOL.name],
        implemented: true,
        sampleCount: 0
      },
      {
        id: "ai-model-powers-vector-index",
        label: localized("AI model powers vector index", "AI 模型支撑向量索引", "AI モデルがベクトル索引を支える"),
        from: "platform.AIModel",
        to: "platform.VectorIndex",
        cardinality: "one_to_many",
        ...bidirectionalLinkSides({
          from: "platform.AIModel",
          fromName: localized("Embedding model", "嵌入模型", "埋め込みモデル"),
          fromPlural: localized("Embedding models", "嵌入模型", "埋め込みモデル"),
          fromApiName: "embeddingModels",
          to: "platform.VectorIndex",
          toName: localized("Vector index", "向量索引", "ベクトル索引"),
          toPlural: localized("Vector indexes", "向量索引", "ベクトル索引"),
          toApiName: "poweredVectorIndexes"
        }),
        description: localized(
          "Connects an embedding model to vector indexes built with it.",
          "将嵌入模型连接到由它构建的向量索引。",
          "埋め込みモデルを、それによって作成されたベクトル索引へ接続します。"
        ),
        dataSources: ["platform-model-registry"],
        resolverTools: [PLATFORM_CORE_ECHO_TOOL.name],
        implemented: true,
        sampleCount: 0
      },
      {
        id: "model-endpoint-serves-model",
        label: localized("Model endpoint serves model", "模型端点服务模型", "モデル応答先がモデルを提供"),
        from: "platform.ModelEndpoint",
        to: "platform.AIModel",
        cardinality: "many_to_one",
        ...bidirectionalLinkSides({
          from: "platform.ModelEndpoint",
          fromName: localized("Model endpoint", "模型端点", "モデル応答先"),
          fromPlural: localized("Model endpoints", "模型端点", "モデル応答先"),
          fromApiName: "modelEndpoints",
          to: "platform.AIModel",
          toName: localized("Served model", "所服务模型", "提供対象モデル"),
          toApiName: "servedModel"
        }),
        description: localized(
          "Connects an endpoint adapter back to the model asset it serves.",
          "将端点适配器连接回它服务的模型资产。",
          "応答先アダプターを、それが提供するモデル資産へ接続し直します。"
        ),
        dataSources: ["platform-model-registry"],
        resolverTools: [PLATFORM_CORE_ECHO_TOOL.name],
        implemented: true,
        sampleCount: 0
      },
      {
        id: "model-binding-selects-model",
        label: localized("Model binding selects model", "模型绑定选择模型", "モデル紐付けがモデルを選択"),
        from: "platform.ModelBinding",
        to: "platform.AIModel",
        cardinality: "many_to_one",
        ...bidirectionalLinkSides({
          from: "platform.ModelBinding",
          fromName: localized("Model binding", "模型绑定", "モデル紐付け"),
          fromPlural: localized("Model bindings", "模型绑定", "モデル紐付け"),
          fromApiName: "modelBindings",
          to: "platform.AIModel",
          toName: localized("Selected model", "选定模型", "選択モデル"),
          toApiName: "selectedModel"
        }),
        description: localized(
          "Connects a capability binding to the selected model asset.",
          "将能力绑定连接到选定的模型资产。",
          "機能紐付けを、選択されたモデル資産へ接続します。"
        ),
        dataSources: ["platform-model-registry"],
        resolverTools: [PLATFORM_CORE_ECHO_TOOL.name],
        implemented: true,
        sampleCount: 0
      },
      {
        id: "model-binding-uses-endpoint",
        label: localized("Model binding uses endpoint", "模型绑定使用端点", "モデル紐付けが応答先を使用"),
        from: "platform.ModelBinding",
        to: "platform.ModelEndpoint",
        cardinality: "many_to_one",
        ...bidirectionalLinkSides({
          from: "platform.ModelBinding",
          fromName: localized("Model binding", "模型绑定", "モデル紐付け"),
          fromPlural: localized("Model bindings", "模型绑定", "モデル紐付け"),
          fromApiName: "endpointBindings",
          to: "platform.ModelEndpoint",
          toName: localized("Runtime endpoint", "运行时端点", "実行時応答先"),
          toApiName: "runtimeEndpoint"
        }),
        description: localized(
          "Connects a capability binding to the endpoint used for runtime calls.",
          "将能力绑定连接到运行时调用使用的端点。",
          "機能紐付けを、実行時呼び出しで使う応答先へ接続します。"
        ),
        dataSources: ["platform-model-registry"],
        resolverTools: [PLATFORM_CORE_ECHO_TOOL.name],
        implemented: true,
        sampleCount: 0
      },
      {
        id: "vector-index-uses-embedding-model",
        label: localized("Vector index uses embedding model", "向量索引使用嵌入模型", "ベクトル索引が埋め込みモデルを使用"),
        from: "platform.VectorIndex",
        to: "platform.AIModel",
        cardinality: "many_to_one",
        ...bidirectionalLinkSides({
          from: "platform.VectorIndex",
          fromName: localized("Vector index", "向量索引", "ベクトル索引"),
          fromPlural: localized("Vector indexes", "向量索引", "ベクトル索引"),
          fromApiName: "vectorIndexes",
          to: "platform.AIModel",
          toName: localized("Embedding model", "嵌入模型", "埋め込みモデル"),
          toApiName: "embeddingModel"
        }),
        description: localized(
          "Connects a vector index to the embedding model that generated its vectors.",
          "将向量索引连接到生成其向量的嵌入模型。",
          "ベクトル索引を、そのベクトルを生成した埋め込みモデルへ接続します。"
        ),
        dataSources: ["platform-model-registry"],
        resolverTools: [PLATFORM_CORE_ECHO_TOOL.name],
        implemented: true,
        sampleCount: 0
      },
      {
        id: "vector-index-uses-embedding-endpoint",
        label: localized("Vector index uses embedding endpoint", "向量索引使用嵌入端点", "ベクトル索引が埋め込み応答先を使用"),
        from: "platform.VectorIndex",
        to: "platform.ModelEndpoint",
        cardinality: "many_to_one",
        ...bidirectionalLinkSides({
          from: "platform.VectorIndex",
          fromName: localized("Vector index", "向量索引", "ベクトル索引"),
          fromPlural: localized("Vector indexes", "向量索引", "ベクトル索引"),
          fromApiName: "embeddingVectorIndexes",
          to: "platform.ModelEndpoint",
          toName: localized("Embedding endpoint", "嵌入端点", "埋め込み応答先"),
          toApiName: "embeddingEndpoint"
        }),
        description: localized(
          "Connects a vector index to the endpoint used to generate embeddings.",
          "将向量索引连接到用于生成嵌入的端点。",
          "ベクトル索引を、埋め込み生成に使う応答先へ接続します。"
        ),
        dataSources: ["platform-model-registry"],
        resolverTools: [PLATFORM_CORE_ECHO_TOOL.name],
        implemented: true,
        sampleCount: 0
      }
    ],
    dataSources,
    sourceMappings: [],
    queryPatterns: [
      {
        id: "runtime-capability-review",
        label: localized("Runtime capability review", "运行时能力检查", "実行環境機能の確認"),
        description: localized(
          "Review installed capabilities and the assets that depend on them.",
          "检查已安装能力以及依赖它们的资产。",
          "導入済み機能と、それに依存する資産を確認します。"
        ),
        startTypes: ["PlatformAsset"],
        traverses: ["asset-uses-capability"],
        tools: [PLATFORM_CORE_ECHO_TOOL.name],
        scenarioIds: [PLATFORM_CORE_SCENARIO.id],
        status: "ready"
      },
      {
        id: "model-resource-governance",
        label: localized("Model resource governance", "模型资源治理", "モデル資産統制"),
        description: localized(
          "Review model assets, callable endpoints, default bindings, and vector indexes as governed ontology objects.",
          "将模型资产、可调用端点、默认绑定和向量索引作为受治理本体对象进行检查。",
          "モデル資産、呼び出し可能な応答先、標準紐付け、ベクトル索引を、統制対象の業務モデル対象として確認します。"
        ),
        startTypes: ["platform.AIModel"],
        traverses: [
          "ai-model-has-endpoint",
          "ai-model-has-binding",
          "ai-model-powers-vector-index"
        ],
        tools: [PLATFORM_CORE_ECHO_TOOL.name],
        scenarioIds: [PLATFORM_CORE_SCENARIO.id],
        status: "ready"
      },
      ...mirrorDatasetOntology.queryPatterns
    ],
    configuration: {
      configured: true,
      root: `${options.runtimeId}://ontology`,
      mode: "configured_overlay",
      files: [],
      validation: {
        ok: true,
        errors: [],
        warnings: ["Platform Core ontology is declared by the runtime preset."]
      }
    },
    governance: {
      configurable: true,
      graphDatabase: false,
      versionedDefinitions: true,
      approvalRequiredForChanges: true,
      notes: [
        "This ontology is intentionally small and source-neutral."
      ]
    },
    gaps: [
      "No production source connector is attached to this preset."
    ],
    nextActions: [
      "Use this preset to test new platform capabilities before binding them to a source system."
    ]
  });
}

export function platformModelResourceOntologySlice(
  options: PlatformCoreRuntimeServiceOptions
): Pick<OntologyRegistryResponse, "dataSources" | "objectTypes" | "links" | "queryPatterns"> {
  const registry = createPlatformCoreOntologyRegistry(options);
  return {
    dataSources: registry.dataSources.filter((source) => source.id === "platform-model-registry"),
    objectTypes: registry.objectTypes.filter((objectType) => objectType.id.startsWith("platform.")),
    links: registry.links.filter((link) => link.dataSources.includes("platform-model-registry")),
    queryPatterns: registry.queryPatterns.filter((pattern) => pattern.id === "model-resource-governance")
  };
}

function bidirectionalLinkSides(input: {
  from: string;
  fromName: OntologyRegistryResponse["links"][number]["label"];
  fromPlural?: OntologyRegistryResponse["links"][number]["label"];
  fromApiName: string;
  to: string;
  toName: OntologyRegistryResponse["links"][number]["label"];
  toPlural?: OntologyRegistryResponse["links"][number]["label"];
  toApiName: string;
}): Pick<OntologyRegistryResponse["links"][number], "fromSide" | "toSide"> {
  return {
    fromSide: {
      objectTypeId: input.from,
      displayName: input.fromName,
      ...(input.fromPlural ? { pluralDisplayName: input.fromPlural } : {}),
      apiName: input.fromApiName,
      visibility: "normal"
    },
    toSide: {
      objectTypeId: input.to,
      displayName: input.toName,
      ...(input.toPlural ? { pluralDisplayName: input.toPlural } : {}),
      apiName: input.toApiName,
      visibility: "normal"
    }
  };
}

function platformCoreOntologyDataSourceExtensions(options: PlatformCoreRuntimeServiceOptions): OntologyDataSourceDefinition[] {
  const extensions = typeof options.ontologyDataSourceExtensions === "function"
    ? options.ontologyDataSourceExtensions()
    : options.ontologyDataSourceExtensions ?? [];
  const seen = new Set([
    "local-platform",
    "platform-model-registry",
    ...HEAVY_CONNECTOR_RUNTIME_ONTOLOGY_DATA_SOURCE_IDS,
    DATA_CONNECTION_MIRROR_ONTOLOGY_DATA_SOURCE_ID
  ]);
  return extensions.filter((source) => {
    if (!source.id.trim() || seen.has(source.id)) return false;
    seen.add(source.id);
    return true;
  });
}

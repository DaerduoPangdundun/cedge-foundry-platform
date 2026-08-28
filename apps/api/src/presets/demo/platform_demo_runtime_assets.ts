import type {
  PlatformRuntimeAssetPack,
  PlatformRuntimeHomeAction,
  PlatformRuntimeLocalizedText,
  PlatformRuntimeNavigationAsset,
  PlatformRuntimeScenarioAsset
} from "../../core/runtime/platform_runtime_metadata.js";
import type { PlatformRuntimeMetadata } from "../../core/runtime/platform_runtime_core.js";

export interface PlatformDemoRuntimeAssetCatalog {
  sections: PlatformRuntimeNavigationAsset[];
  applications: PlatformRuntimeNavigationAsset[];
  homeActions: PlatformRuntimeHomeAction[];
  scenarioAssets: PlatformRuntimeScenarioAsset[];
  assetPacks: PlatformRuntimeAssetPack[];
}

export const PLATFORM_DEMO_PRESET_DESCRIPTION: PlatformRuntimeLocalizedText = {
  default: "A source-neutral platform runtime preset for validating the shell, capability registry, ontology, objects, tools, actions, data connections, scenarios, and logic services.",
  translations: {
    "zh-CN": "用于验证外壳、能力注册表、本体、对象、工具、动作、数据连接、场景和逻辑服务的平台运行时预设。",
    "ja-JP": "画面枠、機能台帳、業務モデル、対象データ、実行機能、操作、外部情報接続、シナリオ、業務処理サービスを検証するための、接続元に依存しない実行環境構成です。"
  }
};

export const PLATFORM_DEMO_SOURCE_SYSTEM: NonNullable<PlatformRuntimeMetadata["sourceSystem"]> = {
  id: "local-platform",
  name: {
    default: "Local Platform",
    translations: {
      "zh-CN": "本地平台",
      "ja-JP": "自環境基盤"
    }
  },
  description: {
    default: "A local, source-neutral runtime used to prove the platform kernel can run without a Windchill connector.",
    translations: {
      "zh-CN": "用于验证平台内核无需 Windchill 连接器也能运行的本地中立运行时。",
      "ja-JP": "Windchill 接続機能がなくても基盤中核が動作することを確認するための、接続元に依存しない自環境向け実行環境です。"
    }
  }
};

export const PLATFORM_DEMO_CAPABILITIES = [
  "runtime_metadata",
  "asset_packs",
  "scenario_catalog",
  "ontology_registry",
  "object_query",
  "toolbox_registry",
  "source_neutral_runtime"
];

const PLATFORM_DEMO_SECTIONS: PlatformRuntimeNavigationAsset[] = [
  {
    id: "section-overview",
    label: { default: "Home", translations: { "zh-CN": "首页", "ja-JP": "開始画面" } },
    description: { default: "Runtime home, search, recommended applications, and recent platform assets.", translations: { "zh-CN": "运行时首页、搜索、推荐应用和最近的平台资产。", "ja-JP": "実行環境の開始画面、検索、おすすめ機能、最近使った基盤資産を表示します。" } },
    icon: "home",
    section: "overview",
    category: "primary",
    order: 10
  },
  {
    id: "section-files",
    label: { default: "Files", translations: { "zh-CN": "文件", "ja-JP": "文書" } },
    description: { default: "Browse workspace files, drafts, and project context.", translations: { "zh-CN": "浏览工作区文件、草稿和项目上下文。", "ja-JP": "作業領域の文書、下書き、案件の文脈を参照します。" } },
    icon: "folder-open",
    section: "files",
    category: "primary",
    order: 15
  },
  {
    id: "section-resource-management",
    label: { default: "Resource Management", translations: { "zh-CN": "资源管理", "ja-JP": "資産・利用管理" } },
    description: { default: "Review enrollment usage, AIP capacity, rate limits, and resource optimization signals.", translations: { "zh-CN": "查看租户用量、AIP 容量、速率限制和资源优化信号。", "ja-JP": "利用状況、AI 基盤容量、利用上限、資産最適化の兆候を確認します。" } },
    icon: "timeline-line-chart",
    section: "resourceManagement",
    category: "applications",
    order: 17
  },
  {
    id: "section-aip-control",
    label: { default: "AIP Control Panel", translations: { "zh-CN": "平台控制台", "ja-JP": "基盤管理" } },
    description: { default: "Configure AIP enablement, registered models, defaults, and access policy.", translations: { "zh-CN": "配置 AIP 启用状态、已注册模型、默认值和访问策略。", "ja-JP": "AI 基盤の有効化、登録モデル、標準設定、アクセス方針を管理します。" } },
    icon: "cog",
    section: "aipControl",
    category: "applications",
    order: 18
  },
  {
    id: "section-aip-logic",
    label: { default: "AIP Logic", translations: { "zh-CN": "逻辑编排", "ja-JP": "業務処理設計" } },
    description: { default: "Source-neutral Logic functions, block plans, eval suites, and run records.", translations: { "zh-CN": "管理中立逻辑函数、块计划、评测套件和运行记录。", "ja-JP": "接続元に依存しない業務処理関数、処理ブロック、評価手順、実行記録を管理します。" } },
    icon: "data-lineage",
    section: "aipLogic",
    category: "applications",
    order: 20
  },
  {
    id: "section-agent-studio",
    label: { default: "Agent Studio", translations: { "zh-CN": "智能体设计", "ja-JP": "業務支援 AI 設計" } },
    description: { default: "Inspect source-neutral agent scenarios and runtime assistant behavior.", translations: { "zh-CN": "检查中立智能体场景和运行时助手行为。", "ja-JP": "接続元に依存しない支援 AI のシナリオと実行時の応答を確認します。" } },
    icon: "robot",
    section: "agentStudio",
    category: "applications",
    order: 25
  },
  {
    id: "section-notepad",
    label: { default: "Notepad", translations: { "zh-CN": "业务文档", "ja-JP": "業務文書" } },
    description: { default: "Create, register, and reuse project documentation for AIP Assist.", translations: { "zh-CN": "为 AIP 助手创建、登记和复用项目文档。", "ja-JP": "支援 AI が参照する案件文書を作成、登録、再利用します。" } },
    icon: "document",
    section: "notepad",
    category: "applications",
    order: 26
  },
  {
    id: "section-marketplace",
    label: { default: "Marketplace", translations: { "zh-CN": "应用市场", "ja-JP": "導入ひな型" } },
    description: { default: "Install source-neutral platform starter assets.", translations: { "zh-CN": "安装中立平台起步资产。", "ja-JP": "接続元に依存しない業務ひな型を選んで導入します。" } },
    icon: "shop",
    section: "marketplace",
    category: "applications",
    order: 28
  },
  {
    id: "section-data-connection",
    label: { default: "Data Connection", translations: { "zh-CN": "数据连接", "ja-JP": "外部情報接続" } },
    description: { default: "Inspect local data connection contracts.", translations: { "zh-CN": "检查本地数据连接契约。", "ja-JP": "自環境の外部情報接続契約を確認します。" } },
    icon: "database",
    section: "dataConnection",
    category: "applications",
    order: 30
  },
  {
    id: "section-pipeline",
    label: { default: "Pipeline Builder", translations: { "zh-CN": "管道构建", "ja-JP": "取込・変換経路" } },
    description: { default: "Compose source-neutral data flows from runtime data connections.", translations: { "zh-CN": "基于运行时数据连接编排中立数据流。", "ja-JP": "実行環境の外部情報接続を使って、接続元に依存しないデータ取込・変換手順を組み立てます。" } },
    icon: "flow-linear",
    section: "pipeline",
    category: "applications",
    order: 32
  },
  {
    id: "section-model-studio",
    label: { default: "Model Studio", translations: { "zh-CN": "模型工作台", "ja-JP": "予測モデル管理" } },
    description: { default: "Train models, review experiments, and publish model versions.", translations: { "zh-CN": "训练模型、查看实验并发布模型版本。", "ja-JP": "予測モデルの学習、実験結果の確認、モデル版の公開を行います。" } },
    icon: "cube",
    section: "modelStudio",
    category: "applications",
    order: 33
  },
  {
    id: "section-sql-studio",
    label: { default: "SQL Studio", translations: { "zh-CN": "SQL 工作台", "ja-JP": "データ照会" } },
    description: { default: "Query governed datasets and save result tables.", translations: { "zh-CN": "查询受治理的数据集并保存结果表。", "ja-JP": "管理対象のデータ集合を照会し、結果表を保存します。" } },
    icon: "database",
    section: "sqlStudio",
    category: "applications",
    order: 34
  },
  {
    id: "section-workflow-lineage",
    label: { default: "Workflow Relationships", translations: { "zh-CN": "工作流关系", "ja-JP": "処理関係図" } },
    description: { default: "Review platform workflow relationships and ontology traceability.", translations: { "zh-CN": "查看平台工作流关系和本体可追溯性。", "ja-JP": "基盤内の処理関係と業務モデルへの追跡関係を確認します。" } },
    icon: "git-branch",
    section: "workflowLineage",
    category: "applications",
    order: 34
  },
  {
    id: "section-analysis",
    label: { default: "Analysis", translations: { "zh-CN": "数据分析", "ja-JP": "業務分析" } },
    description: { default: "Analyze source-neutral runtime objects and capability alignment.", translations: { "zh-CN": "分析中立运行时对象和能力匹配情况。", "ja-JP": "接続元に依存しない対象データと機能の対応状況を分析します。" } },
    icon: "timeline-line-chart",
    section: "analysis",
    category: "applications",
    order: 36
  },
  {
    id: "section-workshop",
    label: { default: "Workshop", translations: { "zh-CN": "应用构建", "ja-JP": "業務画面作成" } },
    description: { default: "Build and publish source-neutral workshop applications.", translations: { "zh-CN": "构建并发布中立业务应用。", "ja-JP": "接続元に依存しない業務画面を作成して公開します。" } },
    icon: "layout",
    section: "workshop",
    category: "applications",
    order: 38
  },
  {
    id: "section-ontology",
    label: { default: "Ontology Manager", translations: { "zh-CN": "本体管理器", "ja-JP": "業務モデル管理" } },
    description: { default: "Inspect source-neutral object types, links, and query patterns.", translations: { "zh-CN": "检查中立对象类型、关联和查询模式。", "ja-JP": "接続元に依存しない対象型、関連、照会方式を確認します。" } },
    icon: "cube",
    section: "ontology",
    category: "manager",
    order: 40
  },
  {
    id: "section-code",
    label: { default: "Code", translations: { "zh-CN": "代码仓库", "ja-JP": "コード管理" } },
    description: { default: "Review runtime code repositories, builds, and lineage.", translations: { "zh-CN": "查看运行时代码仓库、构建和血缘。", "ja-JP": "実行環境のコード保管先、構築、処理関係を確認します。" } },
    icon: "code",
    section: "code",
    category: "applications",
    order: 45
  },
  {
    id: "section-toolboxes",
    label: { default: "Toolboxes", translations: { "zh-CN": "工具箱", "ja-JP": "実行機能" } },
    description: { default: "Run platform demo tools.", translations: { "zh-CN": "运行平台演示工具。", "ja-JP": "基盤検証用の実行機能を動かします。" } },
    icon: "box",
    section: "toolboxes",
    category: "manager",
    order: 50
  },
  {
    id: "section-actions",
    label: { default: "Actions", translations: { "zh-CN": "动作", "ja-JP": "操作" } },
    description: { default: "Review write governance boundaries for this preset.", translations: { "zh-CN": "查看此预设的写入治理边界。", "ja-JP": "この構成における書き込み統制の境界を確認します。" } },
    icon: "endorsed",
    section: "actions",
    category: "manager",
    order: 60
  },
  {
    id: "section-sources",
    label: { default: "Sources", translations: { "zh-CN": "来源", "ja-JP": "情報源" } },
    description: { default: "Inspect local data connection contracts.", translations: { "zh-CN": "检查本地数据连接契约。", "ja-JP": "自環境の外部情報接続契約を確認します。" } },
    icon: "database",
    section: "sources",
    category: "manager",
    order: 70
  },
  {
    id: "section-scenarios",
    label: { default: "Scenarios", translations: { "zh-CN": "场景", "ja-JP": "検証シナリオ" } },
    description: { default: "Run source-neutral platform smoke scenarios.", translations: { "zh-CN": "运行中立平台冒烟场景。", "ja-JP": "接続元に依存しない基盤の疎通確認シナリオを実行します。" } },
    icon: "flows",
    section: "scenarios",
    category: "manager",
    order: 80
  },
  {
    id: "section-governance",
    label: { default: "Governance", translations: { "zh-CN": "治理", "ja-JP": "統制" } },
    description: { default: "Review Foundry configuration drafts and action governance posture.", translations: { "zh-CN": "查看 Foundry 配置草稿和动作治理状态。", "ja-JP": "Foundry 設定下書きと操作統制の状態を確認します。" } },
    icon: "shield",
    section: "governance",
    category: "manager",
    order: 90
  }
];

const PLATFORM_DEMO_APPLICATIONS: PlatformRuntimeNavigationAsset[] = [
  {
    id: "ontology-manager",
    label: { default: "Ontology Manager", translations: { "zh-CN": "本体管理器", "ja-JP": "業務モデル管理" } },
    description: { default: "Inspect generic platform ontology objects and relationships.", translations: { "zh-CN": "检查通用平台本体对象和关系。", "ja-JP": "汎用的な基盤の業務モデル対象と関係を確認します。" } },
    icon: "cube",
    tone: "cyan",
    section: "ontology",
    category: "modeling",
    order: 10
  },
  {
    id: "data-connection",
    label: { default: "Data Connection", translations: { "zh-CN": "数据连接", "ja-JP": "外部情報接続" } },
    description: { default: "Review the local platform data source contract.", translations: { "zh-CN": "查看本地平台数据来源契约。", "ja-JP": "自環境基盤の情報源接続契約を確認します。" } },
    icon: "database",
    tone: "green",
    section: "dataConnection",
    category: "integration",
    order: 20
  },
  {
    id: "sql-studio",
    label: { default: "SQL Studio", translations: { "zh-CN": "SQL 工作台", "ja-JP": "データ照会" } },
    description: { default: "Query datasets, use SQL AI, and save governed result tables.", translations: { "zh-CN": "查询数据集、使用 SQL AI，并保存受治理的结果表。", "ja-JP": "データ集合を照会し、SQL 支援 AI を使い、管理対象の結果表として保存します。" } },
    icon: "database",
    tone: "cyan",
    section: "sqlStudio",
    category: "analytics",
    order: 21
  },
  {
    id: "model-studio",
    label: { default: "Model Studio", translations: { "zh-CN": "模型工作台", "ja-JP": "予測モデル管理" } },
    description: { default: "Train models, review experiments, and publish governed model versions.", translations: { "zh-CN": "训练模型、查看实验并发布受治理的模型版本。", "ja-JP": "予測モデルを学習し、実験結果を確認し、管理対象のモデル版を公開します。" } },
    icon: "cube",
    tone: "purple",
    section: "modelStudio",
    category: "modeling",
    order: 23
  },
  {
    id: "resource-management",
    label: { default: "Resource Management", translations: { "zh-CN": "资源管理", "ja-JP": "資産・利用管理" } },
    description: { default: "Manage platform usage, AIP capacity, and resource governance.", translations: { "zh-CN": "管理平台用量、AIP 容量和资源治理。", "ja-JP": "基盤の利用状況、AI 基盤容量、資産統制を管理します。" } },
    icon: "timeline-line-chart",
    tone: "teal",
    section: "resourceManagement",
    category: "platform",
    order: 22
  },
  {
    id: "aip-control",
    label: { default: "AIP Control Panel", translations: { "zh-CN": "平台控制台", "ja-JP": "基盤管理" } },
    description: { default: "Manage platform AIP model registration, defaults, and access policy.", translations: { "zh-CN": "管理平台 AIP 模型注册、默认值和访问策略。", "ja-JP": "基盤の AI モデル登録、標準設定、アクセス方針を管理します。" } },
    icon: "cog",
    tone: "slate",
    section: "aipControl",
    category: "platform",
    order: 25
  },
  {
    id: "aip-logic",
    label: { default: "AIP Logic", translations: { "zh-CN": "逻辑编排", "ja-JP": "業務処理設計" } },
    description: { default: "Open source-neutral Logic functions and dry-run previews.", translations: { "zh-CN": "打开中立逻辑函数和试运行预览。", "ja-JP": "接続元に依存しない業務処理関数と試験実行の確認画面を開きます。" } },
    icon: "data-lineage",
    tone: "indigo",
    section: "aipLogic",
    category: "logic",
    order: 30
  },
  {
    id: "marketplace",
    label: { default: "Marketplace", translations: { "zh-CN": "应用市场", "ja-JP": "導入ひな型" } },
    description: { default: "Install source-neutral platform starter assets.", translations: { "zh-CN": "安装中立平台起步资产。", "ja-JP": "接続元に依存しない基盤用の導入ひな型を追加します。" } },
    icon: "shop",
    tone: "blue",
    section: "marketplace",
    category: "distribution",
    order: 40
  },
  {
    id: "code-workspace",
    label: { default: "Code Workspace", translations: { "zh-CN": "代码工作区", "ja-JP": "コード管理" } },
    description: { default: "Open runtime repositories, checks, builds, and code lineage.", translations: { "zh-CN": "打开运行时仓库、检查、构建和代码血缘。", "ja-JP": "実行環境の保管先、検査、構築、コードの処理関係を開きます。" } },
    icon: "code",
    tone: "green",
    section: "code",
    category: "engineering",
    order: 50
  },
  {
    id: "workshop-builder",
    label: { default: "Workshop Builder", translations: { "zh-CN": "应用构建", "ja-JP": "業務画面作成" } },
    description: { default: "Build source-neutral operational apps on top of runtime assets.", translations: { "zh-CN": "基于运行时资产构建中立业务应用。", "ja-JP": "実行環境の資産を使って、接続元に依存しない業務画面を作成します。" } },
    icon: "layout",
    tone: "purple",
    section: "workshop",
    category: "applications",
    order: 60
  },
  {
    id: "agent-studio",
    label: { default: "Agent Studio", translations: { "zh-CN": "智能体设计", "ja-JP": "業務支援 AI 設計" } },
    description: { default: "Inspect platform smoke scenarios and assistant behavior.", translations: { "zh-CN": "检查平台冒烟场景和助手行为。", "ja-JP": "基盤の疎通確認シナリオと支援 AI の応答を確認します。" } },
    icon: "robot",
    tone: "teal",
    section: "agentStudio",
    category: "agent",
    order: 70
  },
  {
    id: "notepad",
    label: { default: "Notepad", translations: { "zh-CN": "业务文档", "ja-JP": "業務文書" } },
    description: { default: "Create object-aware project documents and register them as AIP Assist documentation.", translations: { "zh-CN": "创建对象感知项目文档，并登记为 AIP 助手文档。", "ja-JP": "対象データを意識した案件文書を作成し、支援 AI の参照文書として登録します。" } },
    icon: "document",
    tone: "indigo",
    section: "notepad",
    category: "agent",
    order: 35
  }
];

const PLATFORM_DEMO_HOME_ACTIONS: PlatformRuntimeHomeAction[] = [
  {
    id: "start-platform-smoke",
    title: { default: "Get started", translations: { "zh-CN": "开始使用", "ja-JP": "はじめる" } },
    description: {
      default: "Run a source-neutral smoke scenario to verify the platform runtime without a source connector.",
      translations: {
        "zh-CN": "运行中立冒烟场景，在不接入源连接器的情况下验证平台运行时。",
        "ja-JP": "接続元の接続機能なしで基盤の実行環境を確認する疎通シナリオを実行します。"
      }
    },
    buttonLabel: { default: "Start smoke run", translations: { "zh-CN": "开始冒烟运行", "ja-JP": "疎通確認を開始" } },
    icon: "flows",
    tone: "blue",
    section: "scenarios",
    order: 10
  }
];

const PLATFORM_DEMO_SCENARIO_ASSETS: PlatformRuntimeScenarioAsset[] = [
  {
    id: "platform-runtime-smoke-asset",
    scenarioId: "platform-runtime-smoke",
    name: { default: "Platform runtime smoke", translations: { "zh-CN": "平台运行时冒烟验证", "ja-JP": "基盤実行環境の疎通確認" } },
    description: { default: "Validate runtime metadata, ontology, object query, toolboxes, actions, data connections, and logic services without Windchill.", translations: { "zh-CN": "在没有 Windchill 的情况下验证运行时元数据、本体、对象查询、工具箱、动作、数据连接和逻辑服务。", "ja-JP": "Windchill なしで、実行環境メタデータ、業務モデル、対象照会、実行機能、操作、外部情報接続、業務処理サービスを確認します。" } },
    category: "platform",
    requiredToolboxes: ["platform.core"],
    section: "scenarios",
    order: 10
  }
];

const PLATFORM_DEMO_ASSET_PACKS: PlatformRuntimeAssetPack[] = [
  {
    id: "platform-demo-core",
    name: { default: "Platform demo core assets", translations: { "zh-CN": "平台演示核心资产", "ja-JP": "基盤検証中核資産" } },
    description: {
      default: "Source-neutral platform assets for validating runtime capabilities and frontend discovery.",
      translations: {
        "zh-CN": "用于验证运行时能力和前端发现流程的中立平台资产。",
        "ja-JP": "実行環境の機能と画面上の検出導線を確認するための、接続元に依存しない基盤資産です。"
      }
    },
    sourceSystem: "local-platform",
    applicationIds: PLATFORM_DEMO_APPLICATIONS.map((item) => item.id),
    scenarioIds: PLATFORM_DEMO_SCENARIO_ASSETS.map((item) => item.scenarioId)
  }
];

export function buildPlatformDemoRuntimeAssetCatalog(): PlatformDemoRuntimeAssetCatalog {
  return {
    sections: PLATFORM_DEMO_SECTIONS,
    applications: PLATFORM_DEMO_APPLICATIONS,
    homeActions: PLATFORM_DEMO_HOME_ACTIONS,
    scenarioAssets: PLATFORM_DEMO_SCENARIO_ASSETS,
    assetPacks: PLATFORM_DEMO_ASSET_PACKS
  };
}

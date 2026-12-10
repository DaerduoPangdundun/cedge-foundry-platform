import type {
  PlatformRuntimeCapabilityDescriptor,
  PlatformRuntimeCapabilityRegistry,
  PlatformRuntimeCapabilityServiceKey
} from "./platform_runtime_capabilities.js";
import type { PlatformRuntime } from "./platform_runtime_core.js";
import type { PlatformRuntimeLocalizedText } from "./platform_runtime_metadata.js";
import type { PlatformRuntimeServices } from "./platform_runtime_services.js";
import {
  SIMULATION_PENDING_RECOVERY_SCHEDULER_STATUS_CAPABILITY,
  SIMULATION_WORKER_CLOSED_LOOP_SURFACE_CAPABILITY
} from "../../platform/simulation/runtime/simulation_runtime_capability_descriptor.js";

const text = (defaultText: string, zhCN: string, jaJP: string): PlatformRuntimeLocalizedText => ({
  default: defaultText,
  translations: {
    "zh-CN": zhCN,
    "ja-JP": jaJP
  }
});

export const PLATFORM_SERVICE_CAPABILITIES: PlatformRuntimeCapabilityDescriptor[] = [
  {
    id: "core.system",
    title: text("System service", "系统服务", "システムサービス"),
    category: "core",
    service: "system",
    routes: [
      "/api/health",
      "/api/ready",
      "/api/runtime/dependencies",
      "/api/runtime/dependency-monitor",
      "/api/runtime/dependency-alerts",
      "/api/runtime/diagnostic-alerts",
      "/api/runtime/diagnostics",
      "/api/runtime/lifecycle-events",
      "/api/summary",
      "/api/search"
    ]
  },
  {
    id: "core.identity",
    title: text("Platform identity", "平台身份", "基盤 ID"),
    category: "core",
    service: "identity",
    routes: ["/api/runtime/identity", "/api/runtime/principal"]
  },
  {
    id: "core.map-runtime",
    title: text("Map runtime", "地图运行时", "地図ランタイム"),
    description: text(
      "Configuration-governed same-origin vector map proxy with catalog-backed health.",
      "由版本化配置治理、具备目录健康校验的同源矢量地图代理。",
      "バージョン管理された設定とカタログ健全性検証を備える同一オリジンのベクター地図プロキシです。"
    ),
    category: "core",
    routes: ["/api/map/health", "/api/map/:source/:z/:x/:y", "/api/map/font/:fontstack/:range"]
  },
  {
    id: "core.rate-limits",
    title: "Runtime rate limits",
    description: "Shared request rate limiting for runtime HTTP surfaces.",
    category: "core",
    service: "rateLimits"
  },
  {
    id: "core.persistence",
    title: text("Platform persistence", "平台持久化", "基盤永続化"),
    category: "core",
    service: "persistence",
    routes: [
      "/api/runtime/persistence",
      "/api/runtime/persistence/summary",
      "/api/runtime/persistence/projections",
      "/api/runtime/persistence/dataset-kernel",
      "/api/runtime/persistence/projections/rebuild",
      "/api/runtime/persistence/projections/compact",
      "/api/runtime/persistence/materializations",
      "/api/runtime/persistence/materializations/worker/run"
    ]
  },
  {
    id: "core.governed-tasks",
    title: text("Governed external tasks", "受治理外部任务", "管理対象外部タスク"),
    description: text(
      "Approval-bound durable task queue for independently hosted workers with leases, heartbeats, idempotency, retries, and terminal audit events.",
      "面向独立运行 Worker 的审批绑定持久任务队列，提供租约、心跳、幂等、重试和终态审计事件。",
      "独立運用 Worker 向けの承認連携永続タスクキューで、リース、ハートビート、冪等性、再試行、終端監査イベントを提供します。"
    ),
    category: "governance",
    service: "governedTasks",
    routes: [
      "/api/runtime/governed-tasks",
      "/api/runtime/backups/postgres",
      "/api/runtime/governed-tasks/alerts",
      "/api/runtime/governed-tasks/claim",
      "/api/runtime/governed-tasks/workers/heartbeat",
      "/api/runtime/governed-tasks/workers/self",
      "/api/runtime/governed-tasks/workers/lifecycle-events",
      "/api/runtime/governed-tasks/workers/:workerId/lifecycle",
      "/api/runtime/governed-tasks/:runId/heartbeat",
      "/api/runtime/governed-tasks/:runId/complete",
      "/api/runtime/governed-tasks/:runId/cancel",
      "/api/runtime/governed-tasks/:runId/retry"
    ]
  },
  {
    id: "core.projections",
    title: text("Projection workers", "投影工作器", "投影処理"),
    description: text(
      "Token-guarded read-model workers for transaction-driven incremental projections.",
      "用于事务驱动增量投影的读模型工作器，受令牌保护。",
      "取引に連動した増分投影を行う、トークン保護付きの読み取りモデル処理です。"
    ),
    category: "core",
    service: "projections",
    routes: ["/api/runtime/projections", "/api/runtime/projections/drain", "/api/runtime/projections/:workerId/run"]
  },
  {
    id: "core.projection-scheduler",
    title: text("Projection scheduler", "投影调度器", "投影実行予定"),
    description: text(
      "Opt-in background scheduler for transaction-driven projection worker drains.",
      "按需启用的后台调度器，用于驱动事务投影工作器排空队列。",
      "取引に連動した投影処理の排出を、必要時にバックグラウンドで予定実行します。"
    ),
    category: "core",
    service: "projectionScheduler",
    routes: [
      "/api/runtime/projections/scheduler",
      "/api/runtime/projections/scheduler/start",
      "/api/runtime/projections/scheduler/stop",
      "/api/runtime/projections/scheduler/run"
    ]
  },
  {
    id: "core.agent-job-scheduler",
    title: text("Agent job scheduler", "智能体作业调度器", "支援 AI 作業予定"),
    description: text(
      "Opt-in background scheduler for durable Agent Studio harness jobs.",
      "按需启用的后台调度器，用于持久化智能体验证作业。",
      "永続化された業務支援 AI 検証作業を、必要時にバックグラウンドで予定実行します。"
    ),
    category: "core",
    service: "agentJobScheduler",
    routes: [
      "/api/runtime/agents/jobs/scheduler",
      "/api/runtime/agents/jobs/scheduler/start",
      "/api/runtime/agents/jobs/scheduler/stop",
      "/api/runtime/agents/jobs/scheduler/run",
      "/api/runtime/agents/jobs/dynamic-node-queue"
    ]
  },
  {
    id: "core.notepad-ai-job-scheduler",
    title: text("Notepad AI job scheduler", "业务文档 AI 作业调度器", "Notepad AI job scheduler"),
    description: "Opt-in scheduler for Notepad-owned durable proposal jobs.",
    category: "core",
    service: "notepadAiJobScheduler",
    routes: ["/api/projects/:projectId/resources/:resourceId/notepad-ai/jobs"]
  },
  {
    id: "core.agent-session-cleanup-scheduler",
    title: text(
      "Agent session cleanup scheduler",
      "Agent session cleanup scheduler",
      "Agent session cleanup scheduler"
    ),
    description: text(
      "Opt-in background scheduler for expired Agent Lite session knowledge cleanup.",
      "Opt-in background scheduler for expired Agent Lite session knowledge cleanup.",
      "Opt-in background scheduler for expired Agent Lite session knowledge cleanup."
    ),
    category: "core",
    service: "agentSessionCleanupScheduler",
    routes: [
      "/api/runtime/agents/sessions/cleanup-scheduler",
      "/api/runtime/agents/sessions/cleanup-scheduler/start",
      "/api/runtime/agents/sessions/cleanup-scheduler/stop",
      "/api/runtime/agents/sessions/cleanup-scheduler/run"
    ]
  },
  {
    id: "core.ontology",
    title: text("Ontology registry", "本体注册表", "業務モデル台帳"),
    category: "core",
    service: "ontology",
    routes: ["/api/ontology", "/api/ontology/object-types/creation-preview"]
  },
  {
    id: "core.objects",
    title: text("Object query service", "对象查询服务", "対象データ照会サービス"),
    category: "core",
    service: "objects",
    routes: [
      "/api/objects",
      "/api/objects/search",
      "/api/objects/providers",
      "/api/objects/query",
      "/api/objects/query-page",
      "/api/object-sets/search",
      "/api/object-sets/query",
      "/api/object-sets/save",
      "/api/object-sets/saved",
      "/api/object-sets/policies",
      "/api/object-tiles/providers",
      "/api/object-tiles/:objectSetId/:bindingSet/:z/:x/:y.mvt",
      "/api/object-links/traverse"
    ]
  },
  {
    id: "core.analysis",
    title: text("Analysis workspace", "分析工作区", "業務分析領域"),
    category: "core",
    service: "analysis",
    routes: ["/api/analysis"]
  },
  {
    id: "core.simulation",
    title: text("Simulation sandbox", "仿真沙盘", "シミュレーションサンドボックス"),
    description: text(
      "Detached scenario/run/tick/event/metric runtime for safe what-if simulation before governed real-world writes.",
      "独立的 scenario/run/tick/event/metric 运行时，用于在受治理真实写入前做安全推演。",
      "統制された実世界の書き込み前に安全な仮説検証を行う、独立した scenario/run/tick/event/metric 実行基盤。"
    ),
    category: "core",
    service: "simulation",
    readiness: {
      status: "partial",
      domains: [
        {
          id: "detached_ledger",
          label: text("Detached simulation ledger", "独立仿真账本", "独立したシミュレーション台帳"),
          status: "ready",
          evidence: [
            "Scenario, run, tick, event, metric, and state contracts are owned by core.simulation",
            "The foundation service runs without core.objects, core.actions, or governed write dependencies"
          ]
        },
        {
          id: "real_world_boundary",
          label: text("Real-world boundary", "真实世界边界", "実世界境界"),
          status: "partial",
          evidence: [
            "Simulation isolation declares proposal-only external writes",
            "The first adapter is memory-backed and detached from real object ledgers"
          ],
          gaps: [
            "ObjectSet snapshot materialization is not attached yet",
            "Proposal bridge to governed writes is not attached yet"
          ]
        },
        {
          id: "scale_path",
          label: text("Scale path", "规模化路径", "スケール経路"),
          status: "partial",
          evidence: [
            "Run-level event, metric, and state limits are exposed through /api/simulations/capabilities",
            "The API separates events, metrics, and state projections so future PostgreSQL or time-series adapters can replace the store"
          ],
          gaps: ["PostgreSQL simulation tables, partitioning, and heavy compute adapters are future work"]
        }
      ],
      next: [
        "Add PostgreSQL-backed platform_simulation_* tables behind the same service contract",
        "Attach ObjectSet snapshot materialization as an adapter instead of a direct object-service dependency",
        "Attach proposal bridge after the detached run ledger is stable"
      ]
    },
    routes: [
      "/api/simulations/capabilities",
      "/api/simulations/scenarios",
      "/api/simulations/scenarios/:scenarioId",
      "/api/simulations/scenarios/:scenarioId/runs",
      "/api/simulation-runs/:runId",
      "/api/simulation-runs/:runId/ticks",
      "/api/simulation-runs/:runId/events",
      "/api/simulation-runs/:runId/metrics",
      "/api/simulation-runs/:runId/state"
    ]
  },
  SIMULATION_WORKER_CLOSED_LOOP_SURFACE_CAPABILITY,
  {
    id: "core.simulation.worker-callbacks",
    title: "Simulation worker callbacks",
    description: "Runtime handler for committing simulation worker callback results.",
    category: "core",
    service: "simulationWorkerCallbacks",
    routes: ["/api/simulation-runs/:runId/worker-jobs/:jobId/ticks/:tickIndex/result"]
  },
  {
    id: "core.simulation.worker-claims",
    title: "Simulation worker claims",
    description:
      "Runtime handler for project-scoped worker registration, heartbeat, inventory, and leasing the next compatible job.",
    category: "core",
    service: "simulationWorkerClaims",
    routes: [
      "/api/simulation-workers/jobs/claim",
      "/api/simulation-workers/registrations",
      "/api/simulation-workers/operations",
      "/api/simulation-workers/:workerId/heartbeat"
    ]
  },
  {
    id: "core.simulation.worker-telemetry",
    title: "Simulation worker telemetry",
    description: "Project-scoped current metrics, explicit durable observations, and bounded alert transition history.",
    category: "core",
    service: "simulationWorkerTelemetry",
    routes: [
      "/api/simulation-workers/metrics",
      "/api/simulation-workers/telemetry/observations",
      "/api/simulation-workers/telemetry/alert-events"
    ]
  },
  {
    id: "core.simulation.worker-fleet-sampler-coordination",
    title: "Simulation worker Fleet sampler coordination",
    description:
      "Project-authorized HTTP lease coordination for independently deployed Fleet samplers; PostgreSQL remains an internal Foundry implementation detail.",
    category: "core",
    service: "simulationWorkerFleetSamplerCoordination",
    routes: ["/api/simulation-workers/telemetry/sampler-coordination"]
  },
  {
    id: "core.simulation.worker-fleet-scaling",
    title: "Simulation worker Fleet scaling recommendations",
    description:
      "Project-scoped, reproducible and non-executable Fleet scaling recommendations plus deterministic historical evaluations over retained observations.",
    category: "core",
    service: "simulationWorkerFleetScaling",
    routes: [
      "/api/simulation-workers/scaling/recommendation",
      "/api/simulation-workers/scaling/evaluations",
      "/api/simulation-workers/scaling/proposal-draft",
      "/api/simulation-workers/scaling/capacity-handoffs"
    ]
  },
  {
    id: "core.simulation.worker-job-enqueues",
    title: "Simulation worker job enqueues",
    description: "Runtime handler for enqueueing simulation worker jobs from runs.",
    category: "core",
    service: "simulationWorkerJobEnqueues",
    routes: ["/api/simulation-runs/:runId/worker-jobs/enqueue"]
  },
  {
    id: "core.simulation.worker-job-queries",
    title: "Simulation worker job queries",
    description: "Runtime handler for reading simulation worker job state.",
    category: "core",
    service: "simulationWorkerJobQueries",
    routes: ["/api/simulation-runs/:runId/worker-jobs", "/api/simulation-runs/:runId/worker-jobs/:jobId"]
  },
  {
    id: "core.simulation.worker-result-queries",
    title: "Simulation worker result queries",
    description: "Runtime handler for reading simulation worker results.",
    category: "core",
    service: "simulationWorkerResultQueries",
    routes: [
      "/api/simulation-runs/:runId/worker-jobs/:jobId/results",
      "/api/simulation-runs/:runId/ticks/:tickIndex/worker-results",
      "/api/simulation-runs/:runId/worker-results/:resultId"
    ]
  },
  {
    id: "core.simulation.worker-output-replay-queries",
    title: "Simulation worker output replay queries",
    description: "Runtime handler for resolving simulation worker output replay evidence.",
    category: "core",
    service: "simulationWorkerOutputReplayQueries",
    routes: ["/api/simulation-runs/:runId/worker-results/:resultId/output-replay"]
  },
  SIMULATION_PENDING_RECOVERY_SCHEDULER_STATUS_CAPABILITY,
  {
    id: "core.model-studio",
    title: text("Model Studio", "模型工作台", "予測モデル管理"),
    description: text(
      "Model training, experiments, version registry, and model-runtime orchestration.",
      "模型训练、实验、版本注册表和模型运行时编排。",
      "予測モデルの学習、実験、版台帳、モデル実行環境の編成を扱います。"
    ),
    category: "core",
    service: "modelStudio",
    routes: [
      "/api/model-studio",
      "/api/model-studio/runtime",
      "/api/model-studio/training-jobs",
      "/api/model-studio/models/:modelId/versions/:versionId/deployment",
      "/api/model-studio/models/:modelId/deployments/:deploymentId/publish-function"
    ]
  },
  {
    id: "core.model-resources",
    title: text("Model resources", "模型资源", "モデル資産"),
    description: text(
      "First-class model assets, endpoints, bindings, vector indexes, and object projections.",
      "一等模型资产、端点、绑定、向量索引和对象投影。",
      "モデル資産、応答先、紐付け、ベクトル索引、対象投影を管理対象として扱います。"
    ),
    category: "core",
    service: "modelResources",
    routes: ["/api/model-resources"]
  },
  {
    id: "core.vector-store",
    title: text("Vector store", "向量存储", "ベクトル保管"),
    description: text(
      "Default platform vector database capability backed by Milvus.",
      "由 Milvus 支撑的默认平台向量数据库能力。",
      "Milvus を基盤とする標準のベクトルデータベース機能です。"
    ),
    category: "core",
    service: "vectorStore",
    routes: ["/api/vector-store"]
  },
  {
    id: "core.sql-studio",
    title: text("SQL Studio", "SQL 工作台", "データ照会"),
    description: text(
      "SQL worksheets, execution previews, dataset builds, and lineage for project data.",
      "项目数据的 SQL 工作表、执行预览、数据集构建和血缘。",
      "案件データの SQL 作業表、実行確認、データ集合の構築、処理関係を扱います。"
    ),
    category: "core",
    service: "sqlStudio",
    routes: [
      "/api/sql-studio",
      "/api/sql-studio/execute",
      "/api/sql-studio/worksheets",
      "/api/sql-studio/ontology-functions",
      "/api/sql-studio/ai"
    ]
  },
  {
    id: "core.data-connections",
    title: text("Data connection registry", "数据连接注册表", "外部情報接続台帳"),
    category: "core",
    service: "dataConnection",
    routes: [
      "/api/data-connection",
      "/api/data-connection/source-instances",
      "/api/data-connection/health-records",
      "/api/data-connection/operations",
      "/api/data-connection/snapshots"
    ]
  },
  {
    id: "core.data-connections.stream-kernel",
    title: text("Data connection stream kernel", "Data Connection 流内核", "Data Connection stream kernel"),
    description: text(
      "Project-scoped stream append and read capability used by Agent session logs.",
      "供 Agent 会话日志使用的项目级流追加与读取能力。",
      "Agent session logs project-scoped stream capability."
    ),
    category: "core",
    service: "dataConnectionStreamKernel"
  },
  {
    id: "core.data-connections.stream-workers",
    title: text("Data connection stream workers", "Data Connection 流工作器", "Data Connection stream workers"),
    description: text(
      "Background stream workers for governed Data Connection delivery.",
      "受治理 Data Connection 传递的后台流工作器。",
      "Governed Data Connection stream workers."
    ),
    category: "core",
    service: "dataConnectionStreamWorkers"
  },
  {
    id: "core.pipeline",
    title: text(
      "Pipeline graph, preview, and workspace",
      "管道图、预览与工作区",
      "取込・変換経路の関係図、確認画面、作業領域"
    ),
    category: "core",
    service: "pipeline",
    routes: [
      "/api/pipeline/graph",
      "/api/pipeline/preview",
      "/api/pipeline/workspace",
      "/api/pipeline/mapping-blueprints/materialize",
      "/api/pipeline/deploy"
    ]
  },
  {
    id: "core.workflow-native",
    title: "Workflow native operations",
    category: "core",
    service: "workflowNativeOperations",
    routes: ["/api/workflows/native-operations/catalog", "/api/workflow-runs/:runId/nodes/:nodeId/native-result"]
  },
  {
    id: "core.workflow-execution",
    title: "Workflow execution",
    category: "core",
    service: "workflowExecution",
    routes: ["/api/workflow-runs", "/api/workflow-runs/:runId", "/api/workflow-runs/:runId/approval"]
  },
  {
    id: "core.workflow-catalog",
    title: "Workflow catalog",
    category: "core",
    service: "workflowCatalog",
    routes: ["/api/workflows", "/api/workflows/:workflowId/draft", "/api/workflows/:workflowId/publish", "/api/workflows/:workflowId/versions/:version"]
  },
  {
    id: "core.workflow-lineage",
    title: text("Workflow relationships", "工作流关系", "処理関係図"),
    category: "core",
    service: "workflowLineage",
    routes: [
      "/api/workflow-lineage",
      "/api/workflow-lineage/workflow",
      "/api/workflow-lineage/relationships",
      "/api/workflow-lineage/relationships/:relationshipId/history"
    ]
  },
  {
    id: "core.aip-control",
    title: text("AIP control plane", "AIP 控制平面", "AI 基盤管理"),
    category: "core",
    service: "aipControl",
    routes: ["/api/aip-control/settings", "/api/aip-control/llm/probe"]
  },
  {
    id: "core.resource-management",
    title: text("Resource management", "资源管理", "資産・利用管理"),
    description: text(
      "Enrollment-level usage, capacity, AIP limits, and resource optimization surfaces.",
      "租户级用量、容量、AIP 限额和资源优化入口。",
      "利用単位全体の利用状況、容量、AI 基盤の上限、資産最適化の状況を扱います。"
    ),
    category: "core",
    service: "resourceManagement",
    routes: [
      "/api/resource-management/summary",
      "/api/resource-management/aip-usage",
      "/api/resource-management/usage",
      "/api/resource-management/budgets",
      "/api/resource-management/budgets/:budgetId",
      "/api/resource-management/anomaly-detectors",
      "/api/resource-management/anomaly-detectors/:detectorId",
      "/api/resource-management/resource-queues",
      "/api/resource-management/resource-queues/:queueId"
    ]
  },
  {
    id: "core.asset-graph",
    title: text("Platform asset graph", "平台资产图谱", "基盤資産関係図"),
    category: "core",
    service: "assetGraph",
    routes: [
      "/api/assets/schema",
      "/api/assets/graph",
      "/api/assets/graph/query",
      "/api/assets/graph/lineage",
      "/api/assets/graph/impact",
      "/api/assets/graph/validate",
      "/api/assets/graph/snapshots/latest"
    ]
  },
  {
    id: "core.ai-scenarios",
    title: text("AI scenario runtime", "AI 场景运行时", "AI シナリオ実行環境"),
    category: "core",
    service: "ai",
    routes: ["/api/ai"]
  },
  {
    id: "core.tools",
    title: text("Tool registry", "工具注册表", "実行機能台帳"),
    category: "core",
    service: "tools",
    routes: ["/api/toolboxes", "/api/tools"]
  },
  {
    id: "core.mcp",
    title: text("MCP tool surface", "MCP 工具接口", "MCP 実行機能面"),
    description: text(
      "Read-only discovery catalog for ontology, action, Logic, Agent Function, and optional runtime-tool surfaces.",
      "面向本体、动作、逻辑、智能体函数和可选运行时工具接口的只读发现目录。",
      "業務モデル、操作、業務処理、支援 AI 関数、任意の実行環境機能を読み取り専用で発見する台帳です。"
    ),
    category: "core",
    service: "mcp",
    routes: ["/api/mcp", "/api/mcp/tool-surface"]
  },
  {
    id: "core.mcp-tasks",
    title: text("Native MCP tasks", "MCP 原生任务", "MCP ネイティブタスク"),
    description: "Durable transport bindings for authorized native work; the native domain owns execution and results.",
    category: "core",
    service: "mcpTasks"
  },
  {
    id: "core.mcp-oauth",
    title: "MCP OAuth",
    category: "core",
    service: "mcpOAuth"
  },
  {
    id: "core.mcp-outbound",
    title: text("Remote MCP connections", "外部 MCP 连接", "外部 MCP 接続"),
    description: "Explicitly approved remote tools with native project, credential and network authority.",
    category: "core",
    service: "mcpOutbound",
    routes: ["/api/mcp-outbound/connection"]
  },
  {
    id: "core.control-panel",
    title: text("Control panel", "控制台", "基盤管理"),
    category: "core",
    service: "controlPanel",
    routes: [
      "/api/control-panel/modules",
      "/api/control-panel/modules/:moduleId/settings",
      "/api/control-panel/approvals"
    ]
  },
  {
    id: "core.actions",
    title: text("Action type registry", "动作类型注册表", "操作種別台帳"),
    category: "core",
    service: "actions",
    routes: [
      "/api/action-types",
      "/api/action-types/config",
      "/api/action-types/validation",
      "/api/action-types/registry-validation",
      "/api/action-types/:actionTypeId",
      "/api/action-types/:actionTypeId/validate",
      "/api/action-types/:actionTypeId/test-run/plan",
      "/api/action-validations",
      "/api/action-validations/:validationId"
    ]
  },
  {
    id: "core.actions.principals",
    title: text("Action principals", "操作参与者", "アクション主体"),
    category: "governance",
    service: "actionPrincipals"
  },
  {
    id: "core.actions.reminders",
    title: text("Action reminders", "操作提醒", "アクション通知"),
    category: "governance",
    service: "actionReminders"
  },
  {
    id: "core.agents.job-reviews",
    title: text("Agent job reviews", "智能体任务审核", "エージェントタスクレビュー"),
    category: "governance",
    service: "agentJobReviews"
  },
  {
    id: "core.actions.branches",
    title: text("Action branches", "Action 分支", "Action branches"),
    description: text(
      "Governed Action branch metadata used by proposal and execution routes.",
      "供提案与执行路由使用的受治理 Action 分支元数据。",
      "Governed Action branch metadata."
    ),
    category: "core",
    service: "actionBranches"
  },
  {
    id: "core.actions.test-runs",
    title: text("Action Test Runs", "Action 测试运行", "Action テスト実行"),
    description: text(
      "Computes governed Action results without applying Ontology edits or post-apply side effects.",
      "在不应用本体编辑和后置副作用的情况下计算受治理的 Action 结果。",
      "Ontology 編集や適用後の副作用を適用せずに、管理された Action の結果を計算します。"
    ),
    category: "core",
    service: "actionTestRuns",
    routes: [
      "/api/action-types/:actionTypeId/test-run",
      "/api/action-types/:actionTypeId/test-runs"
    ]
  },
  {
    id: "core.actions.schedules",
    title: text("Action schedules", "Action 调度", "Action schedules"),
    description: text(
      "Durable Action schedule operations used by scheduled execution routes.",
      "供定时执行路由使用的持久化 Action 调度能力。",
      "Durable Action schedule operations."
    ),
    category: "core",
    service: "actionSchedules"
  },
  {
    id: "core.function-model-authority",
    title: "Function original model authority",
    description: "Canonical credential and immutable publication admission for deployed Function model calls.",
    category: "logic",
    service: "functionModelAuthority"
  },
  {
    id: "core.logic",
    title: text("Logic functions", "逻辑函数", "業務処理関数"),
    category: "logic",
    service: "logic",
    routes: [
      "/api/logic/functions",
      "/api/logic/drafts",
      "/api/logic/drafts/:draftId",
      "/api/logic/previews",
      "/api/logic/runs",
      "/api/logic/runs/:runId",
      "/api/logic/eval-runs",
      "/api/logic/eval-runs/:evalRunId",
      "/api/logic/eval-runs/:evalRunId/compare"
    ]
  },
  {
    id: "core.foundry-config",
    title: text("Foundry configuration drafts", "Foundry 配置草稿", "Foundry 設定下書き"),
    category: "core",
    service: "foundryConfig",
    routes: [
      "/api/foundry-config",
      "/api/foundry-config/ontology-overlays/export",
      "/api/foundry-config/ontology-overlays/preview",
      "/api/foundry-config/ontology-overlays/approve",
      "/api/foundry-config/ontology-overlays/approvals",
      "/api/foundry-config/ontology-overlays/import"
    ]
  },
  {
    id: "core.marketplace",
    title: text("Marketplace catalog", "应用市场目录", "導入ひな型台帳"),
    category: "core",
    service: "marketplace",
    routes: ["/api/marketplace"]
  },
  {
    id: "core.cad",
    title: "CAD runtime",
    description: "Optional CAD runtime ownership for native modeling and live views.",
    category: "core",
    service: "cad",
    routes: ["/api/cad"]
  },
  {
    id: "core.projects",
    title: text("Project registry", "项目注册表", "案件台帳"),
    description: text(
      "Persisted platform projects and project resource records.",
      "已持久化的平台项目和项目资源记录。",
      "永続化された基盤の案件と案件資産の記録を扱います。"
    ),
    category: "core",
    service: "projects",
    routes: [
      "/api/projects",
      "/api/projects/resource-types",
      "/api/projects/:projectId/resources",
      "/api/projects/:projectId/logic"
    ]
  },
  {
    id: "core.code",
    title: text("Code workspace", "代码工作区", "コード管理"),
    category: "core",
    service: "code",
    routes: ["/api/code"]
  },
  {
    id: "core.memory",
    title: text("Memory store", "记忆存储", "記憶保管"),
    category: "core",
    service: "memory",
    routes: [
      "/api/memory",
      "/api/memory/long-turn",
      "/api/memory/long-turn/ingest",
      "/api/memory/long-turn/ingest-jobs",
      "/api/memory/long-turn/ingest-jobs/drain",
      "/api/memory/long-turn/ingest-jobs/metrics",
      "/api/memory/long-turn/ingest-jobs/:jobId/replay",
      "/api/memory/long-turn/search"
    ]
  },
  {
    id: "core.workshop",
    title: text("Workshop applications", "应用构建程序", "業務画面"),
    category: "core",
    service: "workshop",
    routes: ["/api/workshop", "/api/workshop/bindings", "/api/workshop/apps"]
  },
  {
    id: "core.applications",
    title: text("Application registry", "应用注册表", "機能台帳"),
    category: "core",
    service: "applications",
    routes: ["/api/apps", "/api/apps/:applicationId"]
  },
  {
    id: "core.developer-applications",
    title: text("Developer applications and OSDK", "开发者应用与 OSDK", "開発者アプリケーションと OSDK"),
    description: text(
      "Project-scoped application restrictions, immutable OSDK generation, versioning, and artifact delivery.",
      "项目范围的应用限制、不可变 OSDK 生成、版本管理和制品交付。",
      "プロジェクトスコープのアプリ制限、不変 OSDK 生成、バージョン管理、成果物配布。"
    ),
    category: "core",
    service: "developerApplications",
    routes: ["/api/developer-applications"]
  },
  {
    id: "core.applications.native",
    title: "Published application native operations",
    description: "Publication-bound aliases and native job references under the original credential and source authority.",
    category: "core",
    service: "freeApplicationNative",
    routes: ["/api/free-apps/:resourceId/native-operations/catalog", "/api/free-apps/:resourceId/native-operations/call",
      "/api/free-apps/:resourceId/native-operations/jobs/:handle/status", "/api/free-apps/:resourceId/native-operations/jobs/:handle/cancel",
      "/api/free-apps/:resourceId/native-operations/jobs/:handle/window", "/api/free-apps/:resourceId/native-operations/jobs/:handle/index"]
  },
  {
    id:"core.applications.read",
    title:"Published application synchronous reads",
    description:"Sealed read aliases over actual native source operations under original caller authority.",
    category:"core",service:"freeApplicationRead",
    routes:["/api/free-apps/:resourceId/read-operations/catalog","/api/free-apps/:resourceId/read-operations/call"]
  },
  {
    id:"core.applications.connector-read",title:"Published application connector object reads",
    description:"Sealed connector object aliases under the original caller, source and installation authority.",
    category:"core",service:"freeApplicationConnectorRead",
    routes:["/api/free-apps/:resourceId/connector-read-operations/catalog","/api/free-apps/:resourceId/connector-read-operations/call"]
  },
  {id:"core.applications.logic",title:"Published application native calculations",description:"Exact server-sealed foreground pure Function calculations and native result authorization.",category:"core",service:"freeApplicationLogic",routes:["/api/free-apps/:resourceId/logic-operations/call","/api/free-apps/:resourceId/logic-operations/result","/api/free-apps/:resourceId/logic-operations/catalog"]},
  {
    id: "core.assistant",
    title: text("Assistant", "助手", "支援 AI"),
    category: "core",
    service: "assistant",
    routes: ["/api/ask"]
  },
  {
    id: "core.agents",
    title: text("Agent Studio", "智能体设计", "業務支援 AI 設計"),
    description: text(
      "Ontology-scoped agent authoring, harness execution, durable job orchestration, and runtime diagnostics.",
      "围绕本体范围的智能体编写、验证执行、持久作业编排和运行时诊断。",
      "業務モデル範囲での支援 AI 作成、検証実行、永続作業の編成、実行環境診断を扱います。"
    ),
    category: "core",
    service: "agents",
    readiness: {
      status: "partial",
      domains: [
        {
          id: "ontology_native",
          label: text("Ontology-native execution", "本体原生执行", "業務モデルに沿った実行"),
          status: "ready",
          evidence: [
            "Project-resource scoped agent drafts and published apps",
            "Object, Logic, ActionType, and long-turn memory tool bindings validated at publish/run time",
            "Dynamic object-query allowlists constrain model-selected ontology object types"
          ]
        },
        {
          id: "orchestration",
          label: text("Durable orchestration", "持久化编排", "永続作業の編成"),
          status: "partial",
          evidence: [
            "Queued published-run jobs persist plan DAG v1 with readiness and scheduling snapshots",
            "Runtime-created model/tool nodes are projected into durable progress",
            "Retry attempts consume deterministic context compaction packets"
          ],
          gaps: ["Runtime dynamic nodes still complete through the owning agent_run job payload"]
        },
        {
          id: "harness",
          label: text("Harness and regression gates", "验证框架与回归门禁", "検証基盤と回帰確認"),
          status: "ready",
          evidence: [
            "Harness cases assert answer, tools, trace metadata, progress metadata, runtime continuation, dynamic subplans, dynamic-node queue, and budget ceilings",
            "Named and scheduled harness suites can run through the durable job queue"
          ]
        },
        {
          id: "high_intensity_runtime",
          label: text("High-intensity runtime controls", "高强度运行时控制", "高負荷実行時の制御"),
          status: "partial",
          evidence: [
            "Runtime budgets cover turns, provider calls, tool calls, wall-clock time, tokens, and estimated cost",
            "Provider usage ledgers expose scoped shared windows, reset metadata, and persisted alert records",
            "Context compaction readiness and runtime dynamic-node queue lifecycle authority are exposed in API responses",
            "Runtime dynamic-node queue items can distinguish active row storage from owner-job payload fallback",
            "Runtime dynamic-node diagnostics expose terminalEvidence rows and lifecycleAuthority.terminalRows without claiming independent terminal ownership",
            "The default same-process progress hub supports both single-job and scoped progress fanout",
            "An opt-in Redis JSON pub/sub bridge can carry the same progress contract across processes"
          ],
          gaps: [
            "Default-on cross-process progress bus and terminal dynamic-node lifecycle ownership are still future work"
          ]
        }
      ],
      next: [
        "Promote runtime dynamic nodes from owner-job projection to a verified independent queue lifecycle",
        "Add load tests for large ontology allowlists/schema payloads and multi-scheduler fairness",
        "Enable Redis hot counters or progress pub/sub only where measured pressure requires it"
      ]
    },
    routes: [
      "/api/agents",
      "/api/agents/apps",
      "/api/agents/apps/:agentId",
      "/api/agents/:agentId/draft",
      "/api/agents/:agentId/publish",
      "/api/agents/:agentId/test-run",
      "/api/agents/:agentId/provider-usage",
      "/api/agents/:agentId/provider-usage/alerts",
      "/api/agents/:agentId/runtime-budget-policy",
      "/api/agents/:agentId/conversations/:conversationId",
      "/api/agents/:agentId/runs",
      "/api/agents/:agentId/runs/:runId/feedback",
      "/api/agents/:agentId/harness",
      "/api/agents/:agentId/harness/:harnessRunId",
      "/api/agents/:agentId/harness-suites",
      "/api/agents/:agentId/harness-suites/:suiteId",
      "/api/agents/:agentId/harness-suites/:suiteId/run",
      "/api/agents/:agentId/harness-suites/:suiteId/jobs",
      "/api/agents/runtime-dynamic-node-queue",
      "/api/agents/:agentId/jobs",
      "/api/agents/:agentId/jobs/:jobId",
      "/api/agents/:agentId/jobs/:jobId/cancel",
      "/api/agents/:agentId/jobs/:jobId/progress",
      "/api/agents/:agentId/jobs/:jobId/progress/stream"
    ]
  },
  {
    id: "content.document-index",
    title: text("Document content index", "文档内容索引", "文書内容索引"),
    category: "content",
    service: "documentContent",
    routes: ["/api/document-content"]
  },
  {
    id: "write.proposals",
    title: text("Governed write proposals", "受治理写入提案", "統制された書き込み提案"),
    category: "governance",
    service: "writeProposals",
    routes: [
      "/api/proposals",
      "/api/proposals/:proposalId",
      "/api/proposals/:proposalId/approve",
      "/api/proposals/:proposalId/reject"
    ]
  },
  {
    id: "write.dry-runs",
    title: text("Governed write dry-runs", "受治理写入试运行", "統制された書き込み試行"),
    category: "governance",
    service: "writeDryRuns",
    routes: ["/api/proposals/:proposalId/dry-run"]
  },
  {
    id: "write.executions",
    title: text("Governed write executions", "受治理写入执行", "統制された書き込み実行"),
    category: "governance",
    service: "writeExecutions",
    routes: [
      "/api/proposals/:proposalId/execute",
      "/api/proposals/execution-outbox",
      "/api/proposals/execution-outbox/drain"
    ]
  }
];

export function createPlatformRuntimeCapabilityRegistry(
  services: PlatformRuntimeServices,
  descriptors: PlatformRuntimeCapabilityDescriptor[] = PLATFORM_SERVICE_CAPABILITIES
): PlatformRuntimeCapabilityRegistry {
  const seen = new Set<string>();
  for (const descriptor of descriptors) {
    if (seen.has(descriptor.id)) {
      throw new Error(`Duplicate platform runtime capability descriptor: ${descriptor.id}`);
    }
    seen.add(descriptor.id);
  }
  const installed = descriptors.filter((descriptor) =>
    descriptor.service ? Boolean(services[descriptor.service]) : true
  );
  const byId = new Map(installed.map((descriptor) => [descriptor.id, descriptor]));

  return {
    list: () => installed,
    has: (capabilityId) => byId.has(capabilityId),
    getDescriptor: (capabilityId) => byId.get(capabilityId),
    getService: (service) => services[service] as NonNullable<PlatformRuntimeServices[typeof service]> | undefined
  };
}

export function runtimeCapabilityService<K extends PlatformRuntimeCapabilityServiceKey>(
  runtime: PlatformRuntime,
  capabilityId: string,
  service: K
): NonNullable<PlatformRuntimeServices[K]> | undefined {
  const descriptor = runtime.capabilities.getDescriptor(capabilityId);
  if (!descriptor) {
    return undefined;
  }
  if (descriptor.service !== service) {
    throw new Error(
      `Capability '${capabilityId}' is mapped to service '${descriptor.service ?? "none"}', expected '${String(service)}'.`
    );
  }
  return runtime.capabilities.getService(service);
}

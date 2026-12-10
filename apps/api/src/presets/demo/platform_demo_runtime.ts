import type {
  PlatformRuntime,
  PlatformRuntimeMetadata,
  PlatformRuntimePresetDescriptor
} from "../../core/runtime/platform_runtime_core.js";
import type { PlatformRuntimeCapabilityRegistry } from "../../core/runtime/platform_runtime_capabilities.js";
import { composePlatformRuntime } from "../../core/runtime/composition/platform_runtime_composition.js";
import type { PlatformRuntimeServices } from "../../core/runtime/platform_runtime_services.js";
import {
  PLATFORM_DEMO_CAPABILITIES,
  PLATFORM_DEMO_PRESET_DESCRIPTION,
  PLATFORM_DEMO_SOURCE_SYSTEM,
  buildPlatformDemoRuntimeAssetCatalog
} from "./platform_demo_runtime_assets.js";
import { createPlatformDemoRuntimeServices } from "./platform_demo_runtime_services.js";
import { localized } from "../core/platform_core_runtime_model.js";

class PlatformDemoRuntime implements PlatformRuntime {
  readonly id = "platform-demo";
  readonly title = "Platform Demo";
  readonly services: PlatformRuntimeServices;
  readonly capabilities: PlatformRuntimeCapabilityRegistry;

  private constructor(private readonly appRoot: string) {
    const composition = composePlatformRuntime({
      services: createPlatformDemoRuntimeServices(this.appRoot, {
        runtimeId: this.id,
        sourceConnector: "none",
        sourceSystem: "local-platform",
        presetEnvHint: "PLATFORM_PRESET_ID=platform-demo",
        logicVersion: `${this.id}-logic-v1`,
        organizationId: "platform",
        defaultSpaceId: "platform-default",
        enableFoundryCoreServices: false,
        runtime: () => this
      })
    });
    this.services = composition.services;
    this.capabilities = composition.capabilities;
  }

  get dataLabel(): string {
    return "source-neutral local platform runtime";
  }

  static async create(appRoot: string): Promise<PlatformDemoRuntime> {
    const runtime = new PlatformDemoRuntime(appRoot);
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
      title: localized("Platform Demo", "平台演示", "基盤検証環境"),
      dataLabel: this.dataLabel,
      preset: {
        id: this.id,
        title: localized("Platform Demo preset", "平台演示预设", "基盤検証構成"),
        description: platformDemoRuntimePreset.description,
        category: platformDemoRuntimePreset.category
      },
      sourceSystem: PLATFORM_DEMO_SOURCE_SYSTEM,
      shell: {
        workspaceName: localized("Platform Demo workspace", "平台演示工作区", "基盤検証用作業領域"),
        searchPlaceholder: localized(
          "Search source-neutral platform assets, capabilities, tools, and files",
          "搜索中立平台资产、能力、工具和文件",
          "接続元に依存しない基盤資産、機能、実行機能、文書を検索"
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
            "Source-neutral runtime shell, capability discovery, ontology registry, object query, tools, actions, data connections, scenarios, and logic services.",
            "中立运行时外壳、能力发现、本体注册表、对象查询、工具、动作、数据连接、场景和逻辑服务。",
            "接続元に依存しない実行環境の画面枠、機能検出、業務モデル台帳、対象照会、実行機能、操作、外部情報接続、シナリオ、業務処理サービスです。"
          ),
          domain: "platform",
          status: "ready",
          demoFit: "current-demo",
          objectTypes: ["PlatformAsset", "RuntimeCapability"],
          links: ["asset-uses-capability"],
          dataSources: ["local-platform"],
          toolboxes: ["platform.core"],
          tools: [
            "/api/runtime",
            "/api/runtime/plugins",
            "/api/runtime/capabilities",
            "/api/model-studio",
            "/api/objects",
            "/api/object-sets/query",
            "/api/object-links/traverse",
            "/api/toolboxes"
          ],
          actionTypes: [],
          scenarios: ["platform-runtime-smoke"],
          marketplaceProducts: [],
          frontendSections: [
            "overview",
            "aipControl",
            "aipLogic",
            "dataConnection",
            "pipeline",
            "modelStudio",
            "ontology",
            "toolboxes",
            "actions",
            "sources",
            "scenarios"
          ],
          gaps: ["This preset intentionally avoids source-system business semantics."],
          nextActions: ["Use it to verify that the platform shell does not require Windchill-specific services."]
        }
      ],
      sections: assets.sections,
      applications: assets.applications,
      homeActions: assets.homeActions,
      scenarioAssets: assets.scenarioAssets,
      assetPacks: assets.assetPacks,
      toolModules: [
        {
          id: "platform-demo-core",
          title: localized("Platform Demo Core", "平台演示核心", "基盤検証中核機能"),
          ontologySurface: "source-neutral-platform",
          objectTypes: ["PlatformAsset", "RuntimeCapability"],
          toolboxes: ["platform.core"],
          links: ["asset-uses-capability"],
          capabilities: capabilityIds,
          warnings: [
            "This preset intentionally excludes Windchill, PLM, CAPA, and document-content optional services."
          ]
        }
      ]
    };
  }

  async rebuildIndexes(): Promise<void> {
    return;
  }
}

export async function createPlatformDemoRuntime(appRoot: string): Promise<PlatformRuntime> {
  return PlatformDemoRuntime.create(appRoot);
}

export const platformDemoRuntimePreset: PlatformRuntimePresetDescriptor = {
  id: "platform-demo",
  title: localized("Platform Demo", "平台演示", "基盤検証環境"),
  description: PLATFORM_DEMO_PRESET_DESCRIPTION,
  category: "platform",
  sourceSystem: PLATFORM_DEMO_SOURCE_SYSTEM,
  capabilities: PLATFORM_DEMO_CAPABILITIES,
  create: createPlatformDemoRuntime
};

import type {
  PlatformRuntime,
  PlatformRuntimeMetadata,
  PlatformRuntimePresetDescriptor
} from "../../core/runtime/platform_runtime_core.js";
import type { PlatformRuntimeCapabilityRegistry } from "../../core/runtime/platform_runtime_capabilities.js";
import { composePlatformRuntime } from "../../core/runtime/composition/platform_runtime_composition.js";
import type { PlatformRuntimeServices } from "../../core/runtime/platform_runtime_services.js";
import { localized } from "../core/platform_core_runtime_model.js";

const PLATFORM_MINIMAL_CAPABILITIES = ["core.system"];

class PlatformMinimalRuntime implements PlatformRuntime {
  readonly id = "platform-minimal";
  readonly title = "Platform Minimal";
  readonly services: PlatformRuntimeServices;
  readonly capabilities: PlatformRuntimeCapabilityRegistry;

  private constructor() {
    const composition = composePlatformRuntime({
      services: {
        system: {
          health: () => ({
            ok: true,
            preset: this.id,
            services: ["system"]
          }),
          summary: () => ({
            ok: true,
            runtimeId: this.id,
            installedCapabilities: this.capabilities.list().map((capability) => capability.id)
          }),
          search: (query, limit, kind) => ({
            query,
            limit,
            kind,
            results: []
          }),
          searchDiagnostics: (query, limit, kind) => ({
            query,
            limit,
            kind,
            diagnostics: []
          }),
          listSessions: async () => []
        }
      }
    });
    this.services = composition.services;
    this.capabilities = composition.capabilities;
  }

  get dataLabel(): string {
    return "system-only runtime";
  }

  static async create(): Promise<PlatformMinimalRuntime> {
    return new PlatformMinimalRuntime();
  }

  async metadata(): Promise<PlatformRuntimeMetadata> {
    const capabilities = this.capabilities.list();
    return {
      ok: true,
      kind: "platform_runtime",
      generatedAt: new Date().toISOString(),
      id: this.id,
      title: localized("Platform Minimal", "最小平台运行时", "最小実行環境"),
      dataLabel: this.dataLabel,
      preset: {
        id: this.id,
        title: localized("Platform Minimal preset", "最小平台运行时预设", "最小実行環境構成"),
        description: platformMinimalRuntimePreset.description,
        category: platformMinimalRuntimePreset.category
      },
      shell: {
        workspaceName: localized("Platform Minimal workspace", "最小平台运行时工作区", "最小構成の作業領域"),
        searchPlaceholder: localized("Search the minimal runtime", "搜索最小运行时", "最小実行環境を検索"),
        assistName: localized("Assist", "助手", "支援 AI")
      },
      capabilities: capabilities.map((capability) => capability.id),
      capabilityDescriptors: capabilities,
      businessCapabilities: [],
      sections: [],
      applications: [],
      homeActions: [],
      scenarioAssets: [],
      assetPacks: [],
      toolModules: []
    };
  }

  async rebuildIndexes(): Promise<void> {
    return;
  }
}

export async function createPlatformMinimalRuntime(): Promise<PlatformRuntime> {
  return PlatformMinimalRuntime.create();
}

export const platformMinimalRuntimePreset: PlatformRuntimePresetDescriptor = {
  id: "platform-minimal",
  title: localized("Platform Minimal", "最小平台运行时", "最小実行環境"),
  description: localized(
    "System-only runtime preset used to verify that optional platform services are not required by the API or shell.",
    "仅包含系统服务的运行时预设，用于验证 API 或外壳不依赖可选平台服务。",
    "API と画面枠が任意の基盤サービスに依存しないことを確認するための、システム機能のみの実行環境構成です。"
  ),
  category: "platform",
  capabilities: PLATFORM_MINIMAL_CAPABILITIES,
  create: createPlatformMinimalRuntime
};

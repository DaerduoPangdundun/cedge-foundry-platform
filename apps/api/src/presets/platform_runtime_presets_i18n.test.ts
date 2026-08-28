import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { PlatformRuntimeMetadata, PlatformRuntimePresetDescriptor } from "../core/runtime/platform_runtime_core.js";
import { platformDemoRuntimePreset } from "./demo/platform_demo_runtime.js";
import { platformMinimalRuntimePreset } from "./minimal/platform_minimal_runtime.js";

describe("platform runtime preset localization", () => {
  it("publishes demo preset metadata with Chinese and Japanese text", async () => {
    const metadata = await metadataFor(platformDemoRuntimePreset);

    assertLocalized(platformDemoRuntimePreset.title);
    assertLocalized(platformDemoRuntimePreset.description);
    assertLocalized(metadata.title);
    assertLocalized(metadata.preset.title);
    assertLocalized(metadata.shell.workspaceName);
    assertLocalized(metadata.shell.searchPlaceholder);
    assertLocalized(metadata.shell.assistName);
    assertLocalized(metadata.businessCapabilities?.[0]?.title);
    assertLocalized(metadata.businessCapabilities?.[0]?.summary);
    assertLocalized(metadata.toolModules?.[0]?.title);
  });

  it("publishes minimal preset metadata with Chinese and Japanese text", async () => {
    const metadata = await metadataFor(platformMinimalRuntimePreset);

    assertLocalized(platformMinimalRuntimePreset.title);
    assertLocalized(platformMinimalRuntimePreset.description);
    assertLocalized(metadata.title);
    assertLocalized(metadata.preset.title);
    assertLocalized(metadata.shell.workspaceName);
    assertLocalized(metadata.shell.searchPlaceholder);
    assertLocalized(metadata.shell.assistName);
  });
});

async function metadataFor(preset: PlatformRuntimePresetDescriptor): Promise<PlatformRuntimeMetadata> {
  const originalPersistenceMode = process.env.PLATFORM_PERSISTENCE_MODE;
  process.env.PLATFORM_PERSISTENCE_MODE = "memory";
  try {
    const runtime = await preset.create(process.cwd());
    return await runtime.metadata();
  } finally {
    if (originalPersistenceMode === undefined) {
      delete process.env.PLATFORM_PERSISTENCE_MODE;
    } else {
      process.env.PLATFORM_PERSISTENCE_MODE = originalPersistenceMode;
    }
  }
}

function assertLocalized(value: unknown): void {
  assert.equal(typeof value, "object");
  assert.notEqual(value, null);
  const translations = (value as { translations?: Record<string, string> }).translations;
  const zhCN = translations?.["zh-CN"];
  const jaJP = translations?.["ja-JP"];
  assert.ok(typeof zhCN === "string");
  assert.ok(typeof jaJP === "string");
  assert.notEqual(zhCN.trim(), "");
  assert.notEqual(jaJP.trim(), "");
}

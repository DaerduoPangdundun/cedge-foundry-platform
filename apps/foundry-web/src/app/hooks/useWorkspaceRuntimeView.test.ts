import { describe, expect, it } from "vitest";
import { createI18n } from "../../i18n";
import type { PlatformRuntimeResponse } from "../../shared/types";
import { buildProductRailItems, buildRuntimeSections, runtimeSearchPlaceholder } from "../../shared/runtime-ui";
import { sectionNavigationItemFromDefinition } from "./useWorkspaceRuntimeView";

describe("useWorkspaceRuntimeView section metadata", () => {
  it("resolves the active route section from the registry when runtime sections are unavailable", () => {
    const i18n = createI18n("en-US");

    expect(buildRuntimeSections(null, i18n)).toEqual([]);

    const activeSection = sectionNavigationItemFromDefinition("analysis", i18n);

    expect(activeSection).toMatchObject({
      id: "analysis",
      icon: "timeline-line-chart",
      label: i18n.t("section.analysis.label")
    });
  });

  it("passes section descriptions through to product navigation items", () => {
    const i18n = createI18n("en-US");
    const analysisSection = sectionNavigationItemFromDefinition("analysis", i18n);

    const productItems = buildProductRailItems(null, [analysisSection], i18n);
    const analysisItem = productItems.find((item) => item.targetSection === "analysis");

    expect(analysisItem).toMatchObject({
      description: "Visual analysis for datasets, object sets, and metrics"
    });
    expect(analysisItem?.description).not.toBe(i18n.t("launch.openModule"));
  });

  it("labels the fixed files destination as Projects in top navigation", () => {
    const i18n = createI18n("zh-CN");
    const filesSection = sectionNavigationItemFromDefinition("files", i18n);

    const productItems = buildProductRailItems(null, [filesSection], i18n);

    expect(productItems.find((item) => item.targetSection === "files")).toMatchObject({
      label: "项目",
      targetSection: "files"
    });
    expect(filesSection.label).toBe("文件");
  });

  it("keeps Notepad visible when the runtime has agent service but omits the section asset", () => {
    const i18n = createI18n("en-US");
    const runtime = {
      capabilityDescriptors: [
        { id: "core.agents", service: "agents", label: "Agents", status: "ready" }
      ],
      sections: [
        {
          id: "section-agent-studio",
          label: { default: "Agent Studio" },
          description: { default: "Agent authoring" },
          icon: "robot",
          section: "agentStudio",
          category: "applications",
          order: 25
        }
      ]
    } as unknown as PlatformRuntimeResponse;

    const sections = buildRuntimeSections(runtime, i18n);
    const productItems = buildProductRailItems(runtime, sections, i18n);

    expect(sections.some((section) => section.id === "notepad")).toBe(true);
    expect(productItems.find((item) => item.targetSection === "notepad")).toMatchObject({
      label: "Notepad",
      targetSection: "notepad"
    });
  });

  it("uses registry capability requirements when adding local runtime section fallbacks", () => {
    const i18n = createI18n("en-US");
    const runtime = {
      capabilityDescriptors: [
        { id: "core.data-connections", service: "dataConnection", label: "Data Connection", status: "ready" },
        { id: "core.projects", service: "projects", label: "Projects", status: "ready" }
      ],
      sections: [
        {
          id: "section-data-connection",
          label: { default: "Data Connection" },
          description: { default: "Source management" },
          icon: "database",
          section: "dataConnection",
          category: "applications",
          order: 20
        }
      ]
    } as unknown as PlatformRuntimeResponse;

    const sections = buildRuntimeSections(runtime, i18n);

    expect(sections.some((section) => section.id === "sqlStudio")).toBe(true);

    const missingProjectRuntime = {
      ...runtime,
      capabilityDescriptors: [
        { id: "core.data-connections", service: "dataConnection", label: "Data Connection", status: "ready" }
      ]
    } as unknown as PlatformRuntimeResponse;

    expect(buildRuntimeSections(missingProjectRuntime, i18n).some((section) => section.id === "sqlStudio")).toBe(false);
  });

  it("keeps section availability compatible with runtime capability id lists", () => {
    const i18n = createI18n("en-US");
    const runtime = {
      capabilities: ["core.system", "core.data-connections", "core.projects"],
      sections: [],
      applications: [],
      homeActions: [],
      scenarioAssets: [],
      assetPacks: []
    } as unknown as PlatformRuntimeResponse;

    const sections = buildRuntimeSections(runtime, i18n);

    expect(sections.some((section) => section.id === "overview")).toBe(true);
    expect(sections.some((section) => section.id === "dataConnection")).toBe(true);
    expect(sections.some((section) => section.id === "sqlStudio")).toBe(true);
  });

  it("uses localized shell copy for the global search placeholder", () => {
    const runtime = {
      shell: {
        searchPlaceholder: { default: "Search platform assets, capabilities, tools, and applications" }
      }
    } as unknown as PlatformRuntimeResponse;

    expect(runtimeSearchPlaceholder(runtime, createI18n("zh-CN"))).toBe("搜索当前工作区内的任何内容");
    expect(runtimeSearchPlaceholder(runtime, createI18n("en-US"))).toBe("Search platform assets, capabilities, tools, and applications");

    expect(runtimeSearchPlaceholder({
      shell: {
        searchPlaceholder: {
          default: "Search platform assets, capabilities, tools, and applications",
          translations: { "zh-CN": "搜索平台资产、能力、工具和应用" }
        }
      }
    } as unknown as PlatformRuntimeResponse, createI18n("zh-CN"))).toBe("搜索平台资产、能力、工具和应用");
  });
});

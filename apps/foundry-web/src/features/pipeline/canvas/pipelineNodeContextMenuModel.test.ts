import { describe, expect, it } from "vitest";
import type { PipelineNode } from "../core/pipelineTypes";
import { pipelineNodeCapabilities, pipelineNodeContextMenuSections } from "./pipelineNodeContextMenuModel";

describe("pipelineNodeContextMenuModel", () => {
  it("exposes source-specific Data Connection actions when handlers are available", () => {
    expect(actionsFor(node("source"), {
      canConfigureSource: true,
      canExploreSource: true,
      canImportSyncedData: true
    })).toEqual(expect.arrayContaining([
      "open",
      "importSyncedData",
      "configureSource",
      "exploreSource",
      "copy",
      "copyRid"
    ]));
    expect(actionsFor(node("source"), {
      canConfigureSource: true,
      canExploreSource: true,
      canImportSyncedData: true,
      canSample: true
    })).toEqual(expect.not.arrayContaining([
      "actions",
      "transform",
      "join",
      "sampling",
      "setSamplingFirstRows"
    ]));
  });

  it("keeps the official action surface while disabling unsupported actions", () => {
    const items = itemsFor(node("sync"));
    const actionMenu = items.find((item) => item.action === "actions");

    expect(actionMenu).toMatchObject({
      hasSubmenu: true
    });
    expect(actionMenu?.submenu?.find((item) => item.action === "transform")?.disabled).toBe(false);
    expect(actionMenu?.submenu?.find((item) => item.action === "join")?.disabled).toBe(false);
    expect(actionMenu?.submenu?.find((item) => item.action === "union")?.disabled).toBe(false);
    expect(items.find((item) => item.action === "copy")?.disabled).toBe(true);
    expect(items.find((item) => item.action === "paste")?.disabled).toBe(true);
    expect(items.find((item) => item.action === "paste")?.hasSubmenu).not.toBe(true);
    expect(items.find((item) => item.action === "paste")?.submenu).toBeUndefined();
    expect(items.find((item) => item.action === "duplicate")?.disabled).toBe(true);
  });

  it("exposes paste as a direct action when the clipboard capability is available", () => {
    const pasteItem = itemsFor(node("output"), { canPasteNode: true }).find((item) => item.action === "paste");

    expect(pasteItem?.disabled).toBe(false);
    expect(pasteItem?.hasSubmenu).not.toBe(true);
    expect(pasteItem?.submenu).toBeUndefined();
  });

  it("shows read mode only for sync nodes", () => {
    expect(actionsFor(node("sync"), { canSetReadMode: true })).toContain("readMode");
    expect(actionsFor(node("sync"), { canSetReadMode: true })).toEqual(expect.arrayContaining([
      "setReadModeSnapshot",
      "setReadModeIncremental"
    ]));
    expect(actionsFor(node("source"), { canSetReadMode: true })).not.toContain("readMode");
    expect(actionsFor(node("output"), { canSetReadMode: true })).not.toContain("readMode");
  });

  it("marks the active sync read mode", () => {
    const items = itemsFor(node("sync"), { canSetReadMode: true }, { syncReadMode: "incremental" });

    expect(items.find((item) => item.action === "setReadModeSnapshot")?.active).toBe(false);
    expect(items.find((item) => item.action === "setReadModeIncremental")?.active).toBe(true);
  });

  it("enables build and packaging actions for output nodes and downstream sync nodes", () => {
    expect(actionsFor(node("output"), {
      canAssignJobGroup: true,
      canPackageOutput: true
    })).toEqual(expect.arrayContaining([
      "assignJobGroup",
      "packaging"
    ]));
    expect(actionsFor(node("sync"), {
      canAssignJobGroup: true,
      canPackageOutput: true
    }).find((action) => action === "assignJobGroup")).toBe("assignJobGroup");
    const syncItems = itemsFor(node("sync"), {
      canAssignJobGroup: true,
      canPackageOutput: true
    });
    expect(syncItems.find((item) => item.action === "assignJobGroup")?.disabled).toBe(false);
    expect(syncItems.find((item) => item.action === "packaging")?.disabled).toBe(false);
    const jobGroupItem = itemsFor(node("output"), {
      canAssignJobGroup: true
    }).find((item) => item.action === "assignJobGroup");
    expect(jobGroupItem?.hasSubmenu).not.toBe(true);
    expect(jobGroupItem?.submenu).toBeUndefined();
  });

  it("enables rename and remove only for local graph records", () => {
    const remoteItems = itemsFor(node("sync"));
    expect(remoteItems.find((item) => item.action === "rename")?.disabled).toBe(true);
    expect(remoteItems.find((item) => item.action === "remove")?.disabled).toBe(true);

    const localUploadItems = itemsFor({
      ...node("source"),
      id: "local-upload:resource-one:0",
      localPreview: {
        kind: "tabular",
        fileName: "parts.csv",
        sizeBytes: 128,
        columns: [],
        rows: [],
        rowCount: 0,
        datasetName: "Parts"
      }
    });
    expect(localUploadItems.find((item) => item.action === "rename")?.disabled).not.toBe(true);
    expect(localUploadItems.find((item) => item.action === "remove")?.disabled).not.toBe(true);

    const localOutputItems = itemsFor({
      ...node("output"),
      id: "local-output:source",
      localPreview: {
        kind: "tabular",
        fileName: "parts.csv",
        sizeBytes: 128,
        columns: [],
        rows: [],
        rowCount: 0,
        datasetName: "Parts output"
      }
    });
    expect(localOutputItems.find((item) => item.action === "rename")?.disabled).not.toBe(true);
    expect(localOutputItems.find((item) => item.action === "remove")?.disabled).toBe(true);
  });

  it("keeps unfinished graph view and runtime commands visible but disabled", () => {
    const disabledItems = itemsFor(node("sync"));
    expect(disabledItems.find((item) => item.action === "colorNodes")?.disabled).toBe(true);
    expect(disabledItems.find((item) => item.action === "hideNodes")?.disabled).toBe(true);
    expect(disabledItems.find((item) => item.action === "sampling")?.disabled).toBe(true);
    expect(disabledItems.find((item) => item.action === "setSamplingFirstRows")?.disabled).toBe(true);

    expect(actionsFor(node("sync"), {
      canHideNodes: true,
      canSample: true,
      canSetNodeColor: true
    })).toEqual(expect.arrayContaining([
      "colorNodes",
      "clearNodeColor",
      "hideNodes",
      "sampling",
      "setNodeColorBlue",
      "setNodeColorGreen",
      "setNodeColorOrange",
      "setNodeColorPurple",
      "setNodeColorGray",
      "setSamplingNone",
      "setSamplingFirstRows",
      "setSamplingProfiledRows",
      "setSamplingPercentage10",
      "setSamplingPercentage25",
      "setSamplingPercentage50",
      "setSamplingPercentageCustom"
    ]));
  });

  it("marks the active sampling strategy", () => {
    const items = itemsFor(node("sync"), {
      canSample: true
    }, {
      samplingStrategy: "profiledRows"
    });

    const sampling = items.find((item) => item.action === "sampling");
    expect(sampling?.hasSubmenu).toBe(true);
    expect(sampling?.submenu?.find((item) => item.action === "setSamplingNone")?.active).toBe(false);
    expect(sampling?.submenu?.find((item) => item.action === "setSamplingProfiledRows")?.active).toBe(true);
  });

  it("marks a percentage sampling preset active", () => {
    const items = itemsFor(node("sync"), { canSample: true }, { samplingStrategy: "percentage:25" });
    const sampling = items.find((item) => item.action === "sampling");
    expect(sampling?.submenu?.find((item) => item.action === "setSamplingPercentage25")?.active).toBe(true);
  });

  it("keeps custom percentage configuration available and does not mark it as a preset", () => {
    const items = itemsFor(node("sync"), { canSample: true }, { samplingStrategy: "percentage:37" });
    const sampling = items.find((item) => item.action === "sampling");

    expect(sampling?.submenu?.find((item) => item.action === "setSamplingPercentageCustom")).toMatchObject({
      disabled: false,
      icon: "edit",
      labelKey: "pipeline.context.sampling.configurePercentage"
    });
    expect(sampling?.submenu?.find((item) => item.action === "setSamplingPercentage10")?.active).toBe(false);
    expect(sampling?.submenu?.find((item) => item.action === "setSamplingPercentage25")?.active).toBe(false);
    expect(sampling?.submenu?.find((item) => item.action === "setSamplingPercentage50")?.active).toBe(false);
  });

  it("exposes official checkpoint strategies only for local transforms", () => {
    const transform = {
      ...node("sync"),
      id: "local-transform:checkpoint",
      localTransform: {
        sourceNodeId: "sync:source",
        steps: [],
        checkpoint: { strategy: "memory" }
      }
    } as PipelineNode;
    const items = itemsFor(transform, { canConfigureCheckpoint: true });
    const checkpoint = items.find((item) => item.action === "checkpoint");

    expect(checkpoint?.hasSubmenu).toBe(true);
    expect(checkpoint?.submenu?.map((item) => item.action)).toEqual([
      "setCheckpointShortTermDisk",
      "setCheckpointMemory",
      "setCheckpointOutputData",
      "unmarkCheckpoint"
    ]);
    expect(checkpoint?.submenu?.find((item) => item.action === "setCheckpointMemory")?.active).toBe(true);
    expect(itemsFor(node("sync"), { canConfigureCheckpoint: true })
      .find((item) => item.action === "checkpoint")).toBeUndefined();
  });

  it("marks active node color choice and hidden view state", () => {
    const items = itemsFor(node("sync"), {
      canHideNodes: true,
      canSetNodeColor: true
    }, {
      nodeViewState: { color: "green", hidden: true }
    });

    const colorNodes = items.find((item) => item.action === "colorNodes");
    expect(colorNodes?.hasSubmenu).toBe(true);
    expect(colorNodes?.submenu?.find((item) => item.action === "setNodeColorGreen")?.active).toBe(true);
    expect(colorNodes?.submenu?.find((item) => item.action === "setNodeColorBlue")?.active).toBe(false);
    expect(colorNodes?.submenu?.find((item) => item.action === "clearNodeColor")?.active).toBe(false);
    expect(items.find((item) => item.action === "showNode")?.active).toBe(true);
    expect(items.find((item) => item.action === "hideNodes")).toBeUndefined();
  });

  it("uses named color groups and exposes the official new-color action", () => {
    const items = itemsFor(node("sync"), {
      canSetNodeColor: true
    }, {
      colorGroups: [{ color: "blue", name: "Reviewed outputs" }],
      nodeViewState: {}
    });
    const colorMenu = items.find((item) => item.action === "colorNodes");

    expect(colorMenu?.submenu?.map((item) => item.action)).toEqual([
      "createColorGroup",
      "setNodeColorBlue",
      "clearNodeColor"
    ]);
    expect(colorMenu?.submenu?.find((item) => item.action === "setNodeColorBlue")
      ?.labelText?.["en-US"]).toBe("Reviewed outputs");
    expect(colorMenu?.submenu?.find((item) => item.action === "createColorGroup")
      ?.disabled).toBe(false);
  });

  it("builds node capabilities from node kind and available handlers", () => {
    expect(pipelineNodeCapabilities(node("source"), {
      canConfigureSource: true,
      canSample: true,
      canSetReadMode: true
    })).toMatchObject({
      canConfigureSource: true,
      canJoin: false,
      canSample: false,
      canSetReadMode: false,
      canShowSampling: false,
      canTransform: false
    });
    expect(pipelineNodeCapabilities({
      ...node("source"),
      id: "local-upload:resource-one:0",
      localPreview: {
        kind: "tabular",
        fileName: "parts.csv",
        sizeBytes: 128,
        columns: [],
        rows: [],
        rowCount: 0,
        datasetName: "Parts"
      }
    }, { canSample: true })).toMatchObject({
      canJoin: true,
      canSample: true,
      canShowSampling: true,
      canTransform: true
    });
    expect(pipelineNodeCapabilities(node("sync"), { canSetReadMode: true })).toMatchObject({
      canSetReadMode: true,
      canConfigureSource: false,
      canTransform: true,
      canJoin: true,
      canUnion: true
    });
  });
});

function actionsFor(
  sourceNode: PipelineNode,
  capabilities?: Parameters<typeof pipelineNodeContextMenuSections>[1]
) {
  return itemsFor(sourceNode, capabilities).map((item) => item.action);
}

function itemsFor(
  sourceNode: PipelineNode,
  capabilities?: Parameters<typeof pipelineNodeContextMenuSections>[1],
  state?: Parameters<typeof pipelineNodeContextMenuSections>[2]
) {
  return pipelineNodeContextMenuSections(sourceNode, capabilities, state)
    .flatMap((section) => flattenItems(section.items));
}

function flattenItems(items: ReturnType<typeof pipelineNodeContextMenuSections>[number]["items"]) {
  return items.flatMap((item): typeof items => [item, ...(item.submenu ? flattenItems(item.submenu) : [])]);
}

function node(kind: PipelineNode["kind"]): PipelineNode {
  return {
    id: `${kind}:node`,
    kind,
    label: `${kind} node`,
    payload: {},
    status: "ready",
    subtitle: "test",
    x: 10,
    y: 20,
    provenance: {
      confidence: "declared",
      sourceContract: "test"
    }
  } as PipelineNode;
}

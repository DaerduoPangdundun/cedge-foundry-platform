import type { MessageKey } from "../../../i18n";
import {
  defaultPipelineSamplingStrategy,
  defaultPipelineSyncReadMode,
  type PipelineColorGroupDefinition,
  type PipelineNode,
  type PipelineNodeViewColor,
  type PipelineNodeViewState,
  pipelineNodeViewColors,
  type PipelineSamplingStrategy,
  type PipelineSyncReadMode
} from "../core/pipelineTypes";
import {
  pipelineNodeCapabilities,
  type PipelineNodeCapabilities,
  type PipelineNodeContextMenuCapabilities
} from "./pipelineNodeCapabilities";
import { samplingPercentage } from "../domain/pipelineSamplingStrategyModel";

export {
  pipelineNodeCapabilities,
  type PipelineNodeCapabilities,
  type PipelineNodeContextMenuCapabilities
} from "./pipelineNodeCapabilities";

type LocaleLabel = Partial<Record<"zh-CN" | "en-US" | "ja-JP" | "de-DE", string>>;

export type PipelineNodeContextMenuAction =
  | "open"
  | "actions"
  | "transform"
  | "join"
  | "union"
  | "importSyncedData"
  | "configureSource"
  | "exploreSource"
  | "rename"
  | "copyRid"
  | "copy"
  | "paste"
  | "duplicate"
  | "readMode"
  | "setReadModeSnapshot"
  | "setReadModeIncremental"
  | "colorNodes"
  | "createColorGroup"
  | "clearNodeColor"
  | "setNodeColorBlue"
  | "setNodeColorGreen"
  | "setNodeColorOrange"
  | "setNodeColorPurple"
  | "setNodeColorGray"
  | "collapseColors"
  | "expandColors"
  | "hideNodes"
  | "hideSelectedNodes"
  | "hideOtherNodes"
  | "showNode"
  | "assignJobGroup"
  | "checkpoint"
  | "setCheckpointShortTermDisk"
  | "setCheckpointMemory"
  | "setCheckpointOutputData"
  | "unmarkCheckpoint"
  | "packaging"
  | "sampling"
  | "setSamplingNone"
  | "setSamplingFirstRows"
  | "setSamplingProfiledRows"
  | "setSamplingPercentage10"
  | "setSamplingPercentage25"
  | "setSamplingPercentage50"
  | "setSamplingPercentageCustom"
  | "remove";

export type PipelineNodeContextMenuItem = {
  action: PipelineNodeContextMenuAction;
  danger?: boolean;
  disabled?: boolean;
  hasSubmenu?: boolean;
  icon: string;
  labelKey?: MessageKey;
  labelText?: LocaleLabel;
  active?: boolean;
  submenu?: PipelineNodeContextMenuItem[];
};

export type PipelineNodeContextMenuSection = {
  id: string;
  items: PipelineNodeContextMenuItem[];
};

export function pipelineNodeContextMenuSections(
  node: PipelineNode,
  capabilities: PipelineNodeContextMenuCapabilities = {},
  state: {
    nodeViewState?: PipelineNodeViewState;
    colorGroups?: PipelineColorGroupDefinition[];
    samplingStrategy?: PipelineSamplingStrategy;
    syncReadMode?: PipelineSyncReadMode;
  } = {}
): PipelineNodeContextMenuSection[] {
  const nodeCapabilities = pipelineNodeCapabilities(node, capabilities);
  const sections: PipelineNodeContextMenuSection[] = [{
    id: "primary",
    items: nodeCapabilities.canOpen ? [{
      action: "open",
      icon: "document-open",
      labelKey: "pipeline.context.open"
    }] : []
  }];

  const actionItems = actionContextMenuItems(nodeCapabilities);
  if (actionItems.length) sections.push({ id: "actions", items: actionItems });

  const sourceItems = sourceContextMenuItems(nodeCapabilities);
  if (sourceItems.length) sections.push({ id: "source", items: sourceItems });

  const identityItems = identityContextMenuItems(nodeCapabilities);
  if (identityItems.length) sections.push({ id: "identity", items: identityItems });

  const viewItems = graphViewContextMenuItems(nodeCapabilities, state);
  if (viewItems.length) sections.push({ id: "graph-view", items: viewItems });

  const runtimeItems = runtimeContextMenuItems(node, nodeCapabilities, state);
  if (runtimeItems.length) sections.push({ id: "runtime", items: runtimeItems });

  sections.push({
    id: "danger",
    items: [{
      action: "remove",
      danger: true,
      disabled: !nodeCapabilities.canRemove,
      icon: "remove",
      labelKey: "pipeline.context.removeNode"
    }]
  });

  return sections.filter((section) => section.items.length);
}

function actionContextMenuItems(capabilities: PipelineNodeCapabilities): PipelineNodeContextMenuItem[] {
  const submenu: PipelineNodeContextMenuItem[] = [
    {
      action: "transform",
      disabled: !capabilities.canTransform,
      icon: "changes",
      labelKey: "pipeline.action.transform"
    },
    {
      action: "join",
      disabled: !capabilities.canJoin,
      icon: "path",
      labelKey: "pipeline.action.join"
    },
    {
      action: "union",
      disabled: !capabilities.canUnion,
      icon: "merge-links",
      labelKey: "pipeline.action.union"
    }
  ];
  if (!submenu.some((item) => !item.disabled)) return [];
  return [
    {
      action: "actions",
      hasSubmenu: true,
      icon: "walk",
      labelKey: "pipeline.context.actions",
      submenu
    }
  ];
}

function sourceContextMenuItems(capabilities: PipelineNodeCapabilities): PipelineNodeContextMenuItem[] {
  return ([
    capabilities.canImportSyncedData ? {
      action: "importSyncedData",
      icon: "panel-table",
      labelKey: "pipeline.context.importSyncedData"
    } : null,
    capabilities.canConfigureSource ? {
      action: "configureSource",
      icon: "cog",
      labelKey: "pipeline.context.configureSource"
    } : null,
    capabilities.canExploreSource ? {
      action: "exploreSource",
      icon: "search-template",
      labelKey: "pipeline.context.exploreSource"
    } : null
  ] as Array<PipelineNodeContextMenuItem | null>).filter((item): item is PipelineNodeContextMenuItem => Boolean(item));
}

function identityContextMenuItems(capabilities: PipelineNodeCapabilities): PipelineNodeContextMenuItem[] {
  const items: PipelineNodeContextMenuItem[] = [
    {
      action: "rename",
      disabled: !capabilities.canRename,
      icon: "edit",
      labelKey: "pipeline.context.rename"
    },
    {
      action: "copyRid",
      disabled: !capabilities.canCopyRid,
      icon: "clipboard",
      labelKey: "pipeline.context.copyRid"
    },
    {
      action: "copy",
      disabled: !capabilities.canCopyNode,
      icon: "duplicate",
      labelKey: "pipeline.context.copy"
    },
    {
      action: "paste",
      disabled: !capabilities.canPasteNode,
      icon: "clipboard",
      labelKey: "pipeline.context.paste"
    },
    {
      action: "duplicate",
      disabled: !capabilities.canDuplicateNode,
      icon: "stacked-chart",
      labelKey: "pipeline.context.duplicate"
    }
  ];
  return items;
}

function graphViewContextMenuItems(
  capabilities: PipelineNodeCapabilities,
  state: {
    nodeViewState?: PipelineNodeViewState;
    colorGroups?: PipelineColorGroupDefinition[];
    syncReadMode?: PipelineSyncReadMode;
  }
): PipelineNodeContextMenuItem[] {
  const colorItems = capabilities.canSetNodeColor
    ? [nodeColorContextMenu(state.nodeViewState?.color, false, state.colorGroups)]
    : [nodeColorContextMenu(undefined, true, state.colorGroups)];
  const viewItems: PipelineNodeContextMenuItem[] = [
    {
      action: "collapseColors",
      disabled: !capabilities.canCollapseColors,
      icon: "panel-stats",
      labelKey: "pipeline.context.collapseColors"
    },
    {
      action: "expandColors",
      disabled: !capabilities.canExpandColors,
      icon: "more",
      labelKey: "pipeline.context.expandColors"
    },
    state.nodeViewState?.hidden
      ? {
          action: "showNode",
          active: true,
          disabled: !capabilities.canHideNodes,
          icon: "eye-open",
          labelKey: "pipeline.context.showNode"
        }
      : {
          action: "hideNodes",
          disabled: !capabilities.canHideNodes,
          hasSubmenu: true,
          icon: "eye-off",
          labelKey: "pipeline.context.hideNodes",
          submenu: [
            {
              action: "hideSelectedNodes",
              disabled: !capabilities.canHideNodes,
              icon: "eye-off",
              labelKey: "pipeline.context.hideSelectedNodes"
            },
            {
              action: "hideOtherNodes",
              disabled: !capabilities.canHideNodes,
              icon: "filter-list",
              labelKey: "pipeline.context.hideOtherNodes"
            }
          ]
        }
  ];

  if (!capabilities.canSetReadMode) return [...colorItems, ...viewItems];

  const activeReadMode = state.syncReadMode ?? defaultPipelineSyncReadMode;
  return [
    readModeContextMenu(activeReadMode, false),
    ...colorItems,
    ...viewItems
  ];
}

function readModeContextMenu(activeReadMode: PipelineSyncReadMode, disabled: boolean): PipelineNodeContextMenuItem {
  return {
    action: "readMode",
    disabled,
    hasSubmenu: true,
    icon: "eye-open",
    labelKey: "pipeline.context.readMode",
    submenu: [
      {
        action: "setReadModeSnapshot",
        active: activeReadMode === "snapshot",
        disabled,
        icon: "camera",
        labelKey: "pipeline.context.readMode.snapshot"
      },
      {
        action: "setReadModeIncremental",
        active: activeReadMode === "incremental",
        disabled,
        icon: "changes",
        labelKey: "pipeline.context.readMode.incremental"
      }
    ]
  };
}

function nodeColorContextMenu(
  activeColor: PipelineNodeViewColor | undefined,
  disabled = false,
  colorGroups?: PipelineColorGroupDefinition[]
): PipelineNodeContextMenuItem {
  const availableColors = colorGroups?.map((group) => group.color) ?? pipelineNodeViewColors;
  const groupNameByColor = new Map(colorGroups?.map((group) => [group.color, group.name]) ?? []);
  const canCreateColorGroup = pipelineNodeViewColors.some((color) => !availableColors.includes(color));
  return {
    action: "colorNodes",
    disabled,
    hasSubmenu: true,
    icon: "tint",
    labelKey: "pipeline.context.colorNodes",
    submenu: [
      {
        action: "createColorGroup",
        disabled: disabled || !canCreateColorGroup,
        icon: "add",
        labelKey: "pipeline.context.newColor"
      },
      ...availableColors.map((color) => ({
        ...pipelineNodeColorMenuItem(color, activeColor, groupNameByColor.get(color)),
        disabled
      })),
      {
        action: "clearNodeColor",
        active: !activeColor,
        disabled,
        icon: "disable",
        labelText: {
          "de-DE": "Farbe entfernen",
          "en-US": "Clear color",
          "ja-JP": "\u8272\u3092\u89e3\u9664",
          "zh-CN": "\u6e05\u9664\u989c\u8272"
        }
      }
    ]
  };
}

function pipelineNodeColorMenuItem(
  color: PipelineNodeViewColor,
  activeColor: PipelineNodeViewColor | undefined,
  groupName?: string
): PipelineNodeContextMenuItem {
  return {
    action: pipelineNodeColorAction(color),
    active: activeColor === color,
    icon: "symbol-circle",
    labelText: groupName ? pipelineNodeColorGroupLabelText(groupName) : pipelineNodeColorLabelText(color)
  };
}

function pipelineNodeColorGroupLabelText(name: string): LocaleLabel {
  return {
    "de-DE": name,
    "en-US": name,
    "ja-JP": name,
    "zh-CN": name
  };
}

function pipelineNodeColorAction(color: PipelineNodeViewColor): PipelineNodeContextMenuAction {
  return ({
    blue: "setNodeColorBlue",
    gray: "setNodeColorGray",
    green: "setNodeColorGreen",
    orange: "setNodeColorOrange",
    purple: "setNodeColorPurple"
  } satisfies Record<PipelineNodeViewColor, PipelineNodeContextMenuAction>)[color];
}

function pipelineNodeColorLabelText(color: PipelineNodeViewColor): LocaleLabel {
  return ({
    blue: {
      "de-DE": "Blau",
      "en-US": "Blue",
      "ja-JP": "\u9752",
      "zh-CN": "\u84dd\u8272"
    },
    gray: {
      "de-DE": "Grau",
      "en-US": "Gray",
      "ja-JP": "\u30b0\u30ec\u30fc",
      "zh-CN": "\u7070\u8272"
    },
    green: {
      "de-DE": "Gruen",
      "en-US": "Green",
      "ja-JP": "\u7dd1",
      "zh-CN": "\u7eff\u8272"
    },
    orange: {
      "de-DE": "Orange",
      "en-US": "Orange",
      "ja-JP": "\u30aa\u30ec\u30f3\u30b8",
      "zh-CN": "\u6a59\u8272"
    },
    purple: {
      "de-DE": "Violett",
      "en-US": "Purple",
      "ja-JP": "\u7d2b",
      "zh-CN": "\u7d2b\u8272"
    }
  } satisfies Record<PipelineNodeViewColor, LocaleLabel>)[color];
}

function runtimeContextMenuItems(
  node: PipelineNode,
  capabilities: PipelineNodeCapabilities,
  state: { samplingStrategy?: PipelineSamplingStrategy }
): PipelineNodeContextMenuItem[] {
  const activeSamplingStrategy = state.samplingStrategy ?? defaultPipelineSamplingStrategy;
  const runtimeItems: PipelineNodeContextMenuItem[] = [];
  if (capabilities.canShowOutputRuntime) {
    runtimeItems.push(
      {
        action: "assignJobGroup",
        disabled: !capabilities.canAssignJobGroup,
        icon: "build",
        labelKey: "pipeline.context.assignJobGroup"
      },
      {
        action: "packaging",
        disabled: !capabilities.canPackageOutput,
        icon: "box",
        labelKey: "pipeline.context.packaging"
      }
    );
  }
  if (capabilities.canShowSampling) {
    runtimeItems.push({
      action: "sampling",
      disabled: !capabilities.canSample,
      hasSubmenu: true,
      icon: "random",
      labelKey: "pipeline.context.sampling",
      submenu: [
        {
          action: "setSamplingNone",
          active: activeSamplingStrategy === "none",
          disabled: !capabilities.canSample,
          icon: "disable",
          labelKey: "pipeline.preview.noInputSampling"
        },
        {
          action: "setSamplingFirstRows",
          active: activeSamplingStrategy === "firstRows",
          disabled: !capabilities.canSample,
          icon: "panel-table",
          labelKey: "pipeline.context.sampling.firstRows"
        },
        {
          action: "setSamplingProfiledRows",
          active: activeSamplingStrategy === "profiledRows",
          disabled: !capabilities.canSample,
          icon: "series-search",
          labelKey: "pipeline.context.sampling.profiledRows"
        },
        {
          action: "setSamplingPercentage10",
          active: samplingPercentage(activeSamplingStrategy) === 10,
          disabled: !capabilities.canSample,
          icon: "filter-list",
          labelText: { "de-DE": "10%-Probe", "en-US": "10% sample", "zh-CN": "10% 采样", "ja-JP": "10% サンプル" }
        },
        {
          action: "setSamplingPercentage25",
          active: samplingPercentage(activeSamplingStrategy) === 25,
          disabled: !capabilities.canSample,
          icon: "filter-list",
          labelText: { "de-DE": "25%-Probe", "en-US": "25% sample", "zh-CN": "25% 采样", "ja-JP": "25% サンプル" }
        },
        {
          action: "setSamplingPercentage50",
          active: samplingPercentage(activeSamplingStrategy) === 50,
          disabled: !capabilities.canSample,
          icon: "filter-list",
          labelText: { "de-DE": "50%-Probe", "en-US": "50% sample", "zh-CN": "50% 采样", "ja-JP": "50% サンプル" }
        },
        {
          action: "setSamplingPercentageCustom",
          disabled: !capabilities.canSample,
          icon: "edit",
          labelKey: "pipeline.context.sampling.configurePercentage"
        }
      ]
    });
  }
  if (capabilities.canConfigureCheckpoint) {
    const strategy = node.localTransform?.checkpoint?.strategy;
    runtimeItems.push({
      action: "checkpoint",
      active: Boolean(strategy),
      hasSubmenu: true,
      icon: "saved",
      labelKey: strategy ? "pipeline.context.checkpoint.configure" : "pipeline.context.checkpoint.mark",
      submenu: [
        {
          action: "setCheckpointShortTermDisk",
          active: strategy === "shortTermDisk",
          icon: "database",
          labelKey: "pipeline.context.checkpoint.shortTermDisk"
        },
        {
          action: "setCheckpointMemory",
          active: strategy === "memory",
          icon: "flash",
          labelKey: "pipeline.context.checkpoint.memory"
        },
        {
          action: "setCheckpointOutputData",
          active: strategy === "outputData",
          icon: "cloud-upload",
          labelKey: "pipeline.context.checkpoint.outputData"
        },
        {
          action: "unmarkCheckpoint",
          disabled: !strategy,
          icon: "disable",
          labelKey: "pipeline.context.checkpoint.unmark"
        }
      ]
    });
  }
  return runtimeItems;
}

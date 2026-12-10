import { Icon } from "@blueprintjs/core";
import { useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import type { I18nApi } from "../../../i18n";
import type {
  PipelineNode,
  PipelineColorGroupDefinition,
  PipelineCheckpointStrategy,
  PipelineNodeViewColor,
  PipelineNodeViewState,
  PipelineSamplingStrategy,
  PipelineSyncReadMode
} from "../core/pipelineTypes";
import {
  nextPipelineColorGroupColor
} from "../graph/pipelineColorGroupModel";
import { percentageSamplingStrategy, samplingPercentage } from "../domain/pipelineSamplingStrategyModel";
import {
  PipelineColorGroupEditorDialog,
  type PipelineColorGroupEditorState
} from "./PipelineColorGroupEditorDialog";
import {
  PipelineSamplingPercentageDialog,
  type PipelineSamplingPercentageEditorState
} from "./PipelineSamplingPercentageDialog";
import {
  pipelineNodeContextMenuSections,
  type PipelineNodeContextMenuAction,
  type PipelineNodeContextMenuItem
} from "./pipelineNodeContextMenuModel";

export function PipelineNodeContextMenu({
  i18n,
  node,
  x,
  y,
  onClose,
  onAssignJobGroup,
  onCopy,
  onCopyRid,
  onConfigureSource,
  onCreateColorGroup,
  onDuplicate,
  onExploreSource,
  onImportSyncedData,
  onJoin,
  onOpen,
  onPackaging,
  onPaste,
  onRemove,
  onRename,
  onSetCheckpointStrategy,
  onSetNodeColor,
  onSetSamplingStrategy,
  onSetReadMode,
  onCollapseColorGroup,
  onExpandColorGroup,
  onHideOtherNodes,
  onHideSelectedNodes,
  onShowNode,
  onTransform,
  onToggleNodeHidden,
  nodeViewState,
  colorGroups,
  samplingStrategy,
  syncReadMode
}: {
  i18n: I18nApi;
  node: PipelineNode;
  x: number;
  y: number;
  onClose: () => void;
  onAssignJobGroup?: () => void;
  onCopy?: () => void;
  onConfigureSource?: () => void;
  onCreateColorGroup?: (group: PipelineColorGroupDefinition) => void;
  onCopyRid: () => void;
  onDuplicate?: () => void;
  onExploreSource?: () => void;
  onImportSyncedData?: () => void;
  onJoin?: () => void;
  onOpen: () => void;
  onPackaging?: () => void;
  onPaste?: () => void;
  onRemove: () => void;
  onRename: () => void;
  onSetCheckpointStrategy?: (strategy: PipelineCheckpointStrategy | null) => void;
  onSetNodeColor?: (color: PipelineNodeViewColor | null) => void;
  onSetSamplingStrategy?: (strategy: PipelineSamplingStrategy) => void;
  onSetReadMode?: (mode: PipelineSyncReadMode) => void;
  onCollapseColorGroup?: () => void;
  onExpandColorGroup?: () => void;
  onHideOtherNodes?: () => void;
  onHideSelectedNodes?: () => void;
  onShowNode?: () => void;
  onTransform?: () => void;
  onToggleNodeHidden?: () => void;
  nodeViewState?: PipelineNodeViewState;
  colorGroups?: PipelineColorGroupDefinition[];
  samplingStrategy?: PipelineSamplingStrategy;
  syncReadMode?: PipelineSyncReadMode;
}) {
  const menuRef = useRef<HTMLDivElement | null>(null);
  const [colorGroupEditor, setColorGroupEditor] =
    useState<PipelineColorGroupEditorState | null>(null);
  const [samplingPercentageEditor, setSamplingPercentageEditor] =
    useState<PipelineSamplingPercentageEditorState | null>(null);
  const [menuStyle, setMenuStyle] = useState<CSSProperties>(() => contextMenuStyleForViewport(x, y));
  const nextColorGroupColor = nextPipelineColorGroupColor(colorGroups ?? []);
  const sections = pipelineNodeContextMenuSections(node, {
    canAssignJobGroup: Boolean(onAssignJobGroup),
    canConfigureCheckpoint: Boolean(onSetCheckpointStrategy),
    canConfigureSource: Boolean(onConfigureSource),
    canCopyNode: Boolean(onCopy),
    canDuplicateNode: Boolean(onDuplicate),
    canExploreSource: Boolean(onExploreSource),
    canImportSyncedData: Boolean(onImportSyncedData),
    canPackageOutput: Boolean(onPackaging),
    canPasteNode: Boolean(onPaste),
    canCollapseColors: Boolean(onCollapseColorGroup),
    canExpandColors: Boolean(onExpandColorGroup),
    canHideNodes: Boolean(onToggleNodeHidden || onHideSelectedNodes || onHideOtherNodes || onShowNode),
    canSample: Boolean(onSetSamplingStrategy),
    canSetNodeColor: Boolean(onSetNodeColor),
    canSetReadMode: Boolean(onSetReadMode)
  }, {
    nodeViewState,
    colorGroups,
    samplingStrategy,
    syncReadMode
  });
  useLayoutEffect(() => {
    setMenuStyle(contextMenuStyleForViewport(x, y, menuRef.current));
  }, [x, y, sections.length]);

  const actionHandlers: Partial<Record<PipelineNodeContextMenuAction, () => void>> = {
    assignJobGroup: onAssignJobGroup,
    configureSource: onConfigureSource,
    createColorGroup: onCreateColorGroup && nextColorGroupColor
      ? () => setColorGroupEditor({
          previousColor: null,
          color: nextColorGroupColor,
          name: ""
        })
      : undefined,
    copy: onCopy,
    copyRid: onCopyRid,
    duplicate: onDuplicate,
    exploreSource: onExploreSource,
    importSyncedData: onImportSyncedData,
    hideNodes: onToggleNodeHidden,
    hideSelectedNodes: onHideSelectedNodes,
    hideOtherNodes: onHideOtherNodes,
    showNode: onShowNode,
    collapseColors: onCollapseColorGroup,
    expandColors: onExpandColorGroup,
    join: onJoin,
    open: onOpen,
    packaging: onPackaging,
    paste: onPaste,
    remove: onRemove,
    rename: onRename,
    transform: onTransform,
    setCheckpointShortTermDisk: onSetCheckpointStrategy ? () => onSetCheckpointStrategy("shortTermDisk") : undefined,
    setCheckpointMemory: onSetCheckpointStrategy ? () => onSetCheckpointStrategy("memory") : undefined,
    setCheckpointOutputData: onSetCheckpointStrategy ? () => onSetCheckpointStrategy("outputData") : undefined,
    unmarkCheckpoint: onSetCheckpointStrategy ? () => onSetCheckpointStrategy(null) : undefined,
    clearNodeColor: onSetNodeColor ? () => onSetNodeColor(null) : undefined,
    setNodeColorBlue: onSetNodeColor ? () => onSetNodeColor("blue") : undefined,
    setNodeColorGray: onSetNodeColor ? () => onSetNodeColor("gray") : undefined,
    setNodeColorGreen: onSetNodeColor ? () => onSetNodeColor("green") : undefined,
    setNodeColorOrange: onSetNodeColor ? () => onSetNodeColor("orange") : undefined,
    setNodeColorPurple: onSetNodeColor ? () => onSetNodeColor("purple") : undefined,
    setSamplingFirstRows: onSetSamplingStrategy ? () => onSetSamplingStrategy("firstRows") : undefined,
    setSamplingNone: onSetSamplingStrategy ? () => onSetSamplingStrategy("none") : undefined,
    setSamplingProfiledRows: onSetSamplingStrategy ? () => onSetSamplingStrategy("profiledRows") : undefined,
    setSamplingPercentage10: onSetSamplingStrategy ? () => onSetSamplingStrategy(percentageSamplingStrategy(10)) : undefined,
    setSamplingPercentage25: onSetSamplingStrategy ? () => onSetSamplingStrategy(percentageSamplingStrategy(25)) : undefined,
    setSamplingPercentage50: onSetSamplingStrategy ? () => onSetSamplingStrategy(percentageSamplingStrategy(50)) : undefined,
    setSamplingPercentageCustom: onSetSamplingStrategy ? () => setSamplingPercentageEditor({
      value: String(samplingPercentage(samplingStrategy ?? "none") ?? 25)
    }) : undefined,
    setReadModeIncremental: onSetReadMode ? () => onSetReadMode("incremental") : undefined,
    setReadModeSnapshot: onSetReadMode ? () => onSetReadMode("snapshot") : undefined
  };

  return (
    <>
      <div className="pipeline-node-context-backdrop" onMouseDown={onClose} role="presentation">
        <div
          aria-label={i18n.t("pipeline.context.menu")}
          className="pipeline-node-context-menu"
          onMouseDown={(event) => event.stopPropagation()}
          ref={menuRef}
          role="menu"
          style={menuStyle}
        >
          {sections.map((section, index) => (
            <MenuSection
              actionHandlers={actionHandlers}
              i18n={i18n}
              isLast={index === sections.length - 1}
              key={section.id}
              items={section.items}
            />
          ))}
        </div>
      </div>
      <PipelineColorGroupEditorDialog
        editor={colorGroupEditor}
        existingGroups={colorGroups ?? []}
        i18n={i18n}
        onChange={setColorGroupEditor}
        onClose={() => setColorGroupEditor(null)}
        onSave={(group) => {
          onCreateColorGroup?.(group);
          setColorGroupEditor(null);
        }}
      />
      <PipelineSamplingPercentageDialog
        editor={samplingPercentageEditor}
        i18n={i18n}
        onChange={setSamplingPercentageEditor}
        onClose={() => setSamplingPercentageEditor(null)}
        onSave={(percentage) => {
          onSetSamplingStrategy?.(percentageSamplingStrategy(percentage));
          setSamplingPercentageEditor(null);
          onClose();
        }}
      />
    </>
  );
}

export function contextMenuStyleForViewport(x: number, y: number, menu?: HTMLElement | null): CSSProperties {
  const viewportWidth = typeof window === "undefined" ? 1280 : window.innerWidth;
  const viewportHeight = typeof window === "undefined" ? 720 : window.innerHeight;
  const margin = 12;
  const measuredRect = menu?.getBoundingClientRect();
  const menuWidth = measuredRect?.width || 220;
  const menuHeight = measuredRect?.height || 430;
  const maxHeight = Math.max(180, viewportHeight - margin * 2);
  const effectiveHeight = Math.min(menuHeight, maxHeight);
  const leftLimit = Math.max(margin, viewportWidth - menuWidth - margin);
  const topLimit = Math.max(margin, viewportHeight - effectiveHeight - margin);
  const left = Math.min(Math.max(margin, x), leftLimit);
  const top = Math.min(Math.max(margin, y), topLimit);

  return {
    left: `${Math.round(left)}px`,
    maxHeight: `${Math.round(maxHeight)}px`,
    top: `${Math.round(top)}px`
  };
}

function MenuSection({
  actionHandlers,
  i18n,
  isLast,
  items
}: {
  actionHandlers: Partial<Record<PipelineNodeContextMenuAction, () => void>>;
  i18n: I18nApi;
  isLast: boolean;
  items: PipelineNodeContextMenuItem[];
}) {
  return (
    <>
      {items.map((item) => (
        <MenuItem actionHandlers={actionHandlers} i18n={i18n} item={item} key={item.action} />
      ))}
      {!isLast ? <span className="pipeline-node-context-menu__divider" aria-hidden /> : null}
    </>
  );
}

function MenuItem({
  actionHandlers,
  i18n,
  item
}: {
  actionHandlers: Partial<Record<PipelineNodeContextMenuAction, () => void>>;
  i18n: I18nApi;
  item: PipelineNodeContextMenuItem;
}) {
  const [submenuOpen, setSubmenuOpen] = useState(false);
  const handler = actionHandlers[item.action];
  const hasSubmenu = Boolean(item.submenu?.length);
  const itemClassName = [item.danger ? "danger" : "", item.active ? "active" : ""].filter(Boolean).join(" ") || undefined;
  return (
    <div
      className={["pipeline-node-context-menu__item", submenuOpen ? "open" : ""].filter(Boolean).join(" ")}
      onMouseEnter={() => {
        if (hasSubmenu) setSubmenuOpen(true);
      }}
    >
      <button
        aria-expanded={hasSubmenu ? submenuOpen : undefined}
        aria-haspopup={hasSubmenu ? "menu" : undefined}
        className={itemClassName}
        disabled={item.disabled}
        type="button"
        role="menuitem"
        onClick={() => {
          if (hasSubmenu && !handler) {
            setSubmenuOpen((open) => !open);
            return;
          }
          handler?.();
        }}
        onFocus={() => {
          if (hasSubmenu) setSubmenuOpen(true);
        }}
      >
        <Icon icon={item.icon as never} />
        <span>{item.labelKey ? i18n.t(item.labelKey) : item.labelText?.[i18n.locale] ?? item.labelText?.["en-US"] ?? ""}</span>
        {item.hasSubmenu || hasSubmenu ? <Icon icon="caret-right" /> : null}
      </button>
      {hasSubmenu ? (
        <div className="pipeline-node-context-submenu" role="menu">
          {item.submenu?.map((child) => (
            <MenuItem actionHandlers={actionHandlers} i18n={i18n} item={child} key={child.action} />
          ))}
        </div>
      ) : null}
    </div>
  );
}

import {
  Alert,
  Button,
  Icon,
  InputGroup,
  Menu,
  MenuItem,
  Popover,
  Tag,
  Tooltip
} from "@blueprintjs/core";
import { useEffect, useRef, useState, type KeyboardEvent, type MouseEvent } from "react";
import type { I18nApi } from "../../../i18n";
import {
  projectIdFromWorkspaceUrl,
  workspaceHistoryStateWithProjectId,
  workspacePathWithoutProjectId
} from "../../../shared/workspace-route-state";
import {
  actionLabelKeys,
  canvasToolGroups,
  transformActions
} from "../core/pipelineConstants";
import { currentDataConnectionHref } from "../integrations/pipelineDataConnectionNavigation";
import { pipelineToolActionIsUnavailable } from "../domain/pipelineToolActions";
import type {
  PipelineActionId,
  PipelineColorGroupDefinition,
  PipelineNode,
  PipelineNodeViewColor,
  PipelineNodeViewState
} from "../core/pipelineTypes";
import {
  effectivePipelineColorGroups,
  nextPipelineColorGroupColor
} from "../graph/pipelineColorGroupModel";
import {
  PipelineColorGroupEditorDialog,
  type PipelineColorGroupEditorState
} from "./PipelineColorGroupEditorDialog";

const secondaryCanvasActionIds: PipelineActionId[] = ["trainedModel", "useLlm", "generate", "explain"];

export function PipelineCanvasToolbar({
  canvasSearchOpen,
  collapsedColorGroups = [],
  colorGroups = [],
  i18n,
  localQuery,
  nodes = [],
  nodeViewStates = {},
  onLocalQueryChange,
  onCreateCustomTransformFromSelection = () => undefined,
  onCollapsedColorGroupsChange = () => undefined,
  onColorGroupChange = () => undefined,
  onImportDataToFoundry,
  onNodesHiddenChange = () => undefined,
  onSelectColorGroupNodes = () => undefined,
  onOpenCustomFunctions,
  onToggleCanvasSearch,
  onToolAction,
  onUploadFromComputer,
  selectedTransformBoardCount = 0
}: {
  canvasSearchOpen: boolean;
  collapsedColorGroups?: PipelineNodeViewColor[];
  colorGroups?: PipelineColorGroupDefinition[];
  i18n: I18nApi;
  localQuery: string;
  nodes?: PipelineNode[];
  nodeViewStates?: Record<string, PipelineNodeViewState>;
  onLocalQueryChange: (value: string) => void;
  onCreateCustomTransformFromSelection?: () => void;
  onCollapsedColorGroupsChange?: (colors: PipelineNodeViewColor[]) => void;
  onColorGroupChange?: (
    previousColor: PipelineNodeViewColor | null,
    nextGroup: PipelineColorGroupDefinition | null
  ) => void;
  onImportDataToFoundry: () => void;
  onNodesHiddenChange?: (nodeIds: string[], hidden: boolean) => void;
  onSelectColorGroupNodes?: (nodeIds: string[]) => void;
  onOpenCustomFunctions?: () => void;
  onToggleCanvasSearch: () => void;
  onToolAction: (actionId: PipelineActionId) => void;
  onUploadFromComputer: () => void;
  selectedTransformBoardCount?: number;
}) {
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const [colorGroupEditor, setColorGroupEditor] =
    useState<PipelineColorGroupEditorState | null>(null);
  const [colorGroupPendingDelete, setColorGroupPendingDelete] =
    useState<PipelineColorGroupDefinition | null>(null);
  const importDataHref = currentDataConnectionHref();
  const addDataLabel = i18n.t("pipeline.tool.addData");
  const parametersLabel = i18n.t("pipeline.tool.parameters");
  const reusablesLabel = i18n.t("pipeline.reusables.title");
  const effectiveColorGroups = effectivePipelineColorGroups(
    colorGroups,
    nodeViewStates,
    (color) => pipelineLegendColorLabel(color, i18n)
  );
  const legendGroups = effectiveColorGroups.map((definition) => {
    const { color } = definition;
    const colorNodes = nodes.filter((node) => nodeViewStates[node.id]?.color === color);
    return {
      ...definition,
      color,
      collapsed: collapsedColorGroups.includes(color),
      hidden: colorNodes.length > 0 && colorNodes.every((node) => nodeViewStates[node.id]?.hidden),
      nodeIds: colorNodes.map((node) => node.id)
    };
  });
  const nextColor = nextPipelineColorGroupColor(effectiveColorGroups);
  const hiddenNodeCount = nodes.filter((node) => nodeViewStates[node.id]?.hidden).length;

  useEffect(() => {
    if (canvasSearchOpen || localQuery) searchInputRef.current?.focus();
  }, [canvasSearchOpen, localQuery]);

  function handleImportDataToFoundry(event: MouseEvent<HTMLAnchorElement>) {
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    event.stopPropagation();
    if (typeof window === "undefined") {
      onImportDataToFoundry();
      return;
    }
    const routeProjectId = projectIdFromWorkspaceUrl(importDataHref);
    window.history.pushState(
      workspaceHistoryStateWithProjectId(window.history.state, routeProjectId),
      "",
      workspacePathWithoutProjectId(importDataHref)
    );
    onImportDataToFoundry();
  }

  function handleOpenCustomFunctions() {
    if (onOpenCustomFunctions) onOpenCustomFunctions();
    else onToolAction("customFunctions");
  }

  function handleSearchKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key !== "Escape") return;
    event.preventDefault();
    onLocalQueryChange("");
    if (canvasSearchOpen) onToggleCanvasSearch();
  }

  const addDataMenu = (
    <Menu className="pipeline-add-data-menu" onPointerDown={(event) => event.stopPropagation()}>
      <MenuItem
        icon="panel-table"
        text={i18n.t("pipeline.welcome.foundryData.title")}
        onClick={() => onToolAction("addData")}
      />
      <a
        className="bp6-menu-item bp6-popover-dismiss"
        href={importDataHref}
        onClick={handleImportDataToFoundry}
        role="menuitem"
      >
        <Icon icon="database" />
        <div className="bp6-text-overflow-ellipsis bp6-fill">
          {i18n.t("pipeline.welcome.importToFoundry.title")}
        </div>
      </a>
      <MenuItem
        icon="upload"
        text={i18n.t("pipeline.welcome.uploadLocal.title")}
        onClick={onUploadFromComputer}
      />
    </Menu>
  );

  const reusablesMenu = (
    <Menu onPointerDown={(event) => event.stopPropagation()}>
      <MenuItem
        icon="function"
        shouldDismissPopover
        text={i18n.t("pipeline.customFunctions.title")}
        onClick={handleOpenCustomFunctions}
      />
    </Menu>
  );
  const legendMenu = (
    <Menu onPointerDown={(event) => event.stopPropagation()}>
      <MenuItem
        disabled={!nextColor}
        icon="add"
        text={i18n.t("pipeline.legend.addColor")}
        onClick={() => {
          if (nextColor) setColorGroupEditor({ previousColor: null, color: nextColor, name: "" });
        }}
      />
      {legendGroups.map((group) => (
        <MenuItem
          icon="symbol-circle"
          key={group.color}
          text={`${group.name} (${i18n.number(group.nodeIds.length)})`}
          onClick={() => onSelectColorGroupNodes(group.nodeIds)}
        >
          <MenuItem
            icon={group.hidden ? "eye-open" : "eye-off"}
            text={group.hidden
              ? i18n.t("pipeline.legend.showColor")
              : i18n.t("pipeline.legend.hideColor")}
            onClick={() => onNodesHiddenChange(group.nodeIds, !group.hidden)}
          />
          <MenuItem
            disabled={group.nodeIds.length < 2}
            icon={group.collapsed ? "unresolve" : "collapse-all"}
            text={group.collapsed
              ? i18n.t("pipeline.legend.expandColor")
              : i18n.t("pipeline.legend.collapseColor")}
            onClick={() => onCollapsedColorGroupsChange(group.collapsed
              ? collapsedColorGroups.filter((color) => color !== group.color)
              : [...collapsedColorGroups, group.color])}
          />
          <MenuItem
            icon="filter-list"
            text={i18n.t("pipeline.legend.hideOtherColors")}
            onClick={() => {
              onNodesHiddenChange(nodes.map((node) => node.id), true);
              onNodesHiddenChange(group.nodeIds, false);
            }}
          />
          <MenuItem
            icon="edit"
            text={i18n.t("pipeline.legend.editColor")}
            onClick={() => setColorGroupEditor({
              previousColor: group.color,
              color: group.color,
              name: group.name
            })}
          />
        </MenuItem>
      ))}
      <MenuItem
        disabled={!hiddenNodeCount}
        icon="eye-open"
        text={i18n.t("pipeline.legend.showHiddenNodes", { count: i18n.number(hiddenNodeCount) })}
        onClick={() => onNodesHiddenChange(nodes.map((node) => node.id), false)}
      />
    </Menu>
  );

  return (
    <>
      <div className="pipeline-canvas-toolbar pipeline-canvas-floating-ui">
        <div className="pipeline-canvas-tools" aria-label={i18n.t("pipeline.tools")} role="toolbar">
          {canvasToolGroups.map((group) => (
            <div className="pipeline-canvas-tool-group" key={group.labelKey}>
              <div className="pipeline-canvas-tool-icons">
                {group.tools.map((tool, index) => {
                  const actionId = tool.id as PipelineActionId;
                  const actionTitle = i18n.t(tool.titleKey ?? actionLabelKeys[actionId]);
                  return (
                    <button
                      aria-label={actionTitle}
                      disabled={pipelineToolActionIsUnavailable(actionId)}
                      key={`${group.labelKey}-${tool.icon}-${index}`}
                      type="button"
                      onClick={() => onToolAction(actionId)}
                      title={actionTitle}
                    >
                      <Icon icon={tool.icon as never} />
                    </button>
                  );
                })}
              </div>
              <span>{i18n.t(group.labelKey)}</span>
            </div>
          ))}
        </div>
        <div className="pipeline-canvas-commandbar" aria-label={i18n.t("pipeline.tools")} role="toolbar">
          <div className="pipeline-canvas-command-group">
            {selectedTransformBoardCount > 1 ? (
              <>
                <Tag icon="multi-select" intent="primary" minimal>
                  {i18n.t("pipeline.customFunctions.selectedBoards", {
                    count: i18n.number(selectedTransformBoardCount)
                  })}
                </Tag>
                <Button
                  aria-label={i18n.t("pipeline.customFunctions.createFromSelection")}
                  icon="add"
                  intent="primary"
                  onClick={onCreateCustomTransformFromSelection}
                  small
                  title={i18n.t("pipeline.customFunctions.createFromSelection")}
                />
              </>
            ) : null}
            <Popover content={addDataMenu} placement="bottom-start">
              <Button aria-label={addDataLabel} icon="download" rightIcon="caret-down" small title={addDataLabel}>{addDataLabel}</Button>
            </Popover>
            <Button aria-label={parametersLabel} icon="variable" onClick={() => onToolAction("parameters")} small title={parametersLabel}>{parametersLabel}</Button>
            <Popover content={reusablesMenu} placement="bottom-start">
              <Button aria-label={reusablesLabel} icon="layers" rightIcon="caret-down" small title={reusablesLabel}>{reusablesLabel}</Button>
            </Popover>
          </div>
          <PipelineCanvasActionButtons
            actions={transformActions.slice(0, 4)}
            i18n={i18n}
            onToolAction={onToolAction}
          />
          <PipelineCanvasActionButtons
            actions={secondaryCanvasActionIds.flatMap((actionId) => transformActions.find((action) => action.id === actionId) ?? [])}
            i18n={i18n}
            onToolAction={onToolAction}
          />
        </div>
      </div>
      <div className="pipeline-canvas-rightbar pipeline-canvas-floating-ui">
        {canvasSearchOpen || localQuery ? (
          <InputGroup
            className="pipeline-search"
            inputRef={searchInputRef}
            leftIcon="search"
            placeholder={i18n.t("pipeline.searchPlaceholder")}
            rightElement={localQuery
              ? <Button aria-label={i18n.t("common.clearSearch")} icon="cross" minimal onClick={() => onLocalQueryChange("")} small />
              : undefined}
            value={localQuery}
            onChange={(event) => onLocalQueryChange(event.currentTarget.value)}
            onKeyDown={handleSearchKeyDown}
          />
        ) : null}
        <Button
          aria-label={i18n.t("pipeline.searchPlaceholder")}
          icon="search"
          minimal
          onClick={onToggleCanvasSearch}
          small
          title={i18n.t("pipeline.searchPlaceholder")}
        />
        <Popover content={legendMenu} placement="bottom-end">
          <Button
            aria-label={i18n.t("pipeline.legend")}
            icon="eye-open"
            minimal
            rightIcon="caret-down"
            small
          >
            {i18n.t("pipeline.legend")}
          </Button>
        </Popover>
      </div>
      <PipelineColorGroupEditorDialog
        editor={colorGroupEditor}
        existingGroups={effectiveColorGroups}
        i18n={i18n}
        onChange={setColorGroupEditor}
        onClose={() => setColorGroupEditor(null)}
        onDelete={colorGroupEditor?.previousColor ? () => {
          const group = effectiveColorGroups.find((candidate) =>
            candidate.color === colorGroupEditor.previousColor);
          if (group) setColorGroupPendingDelete(group);
        } : undefined}
        onSave={(group) => {
          onColorGroupChange(colorGroupEditor?.previousColor ?? null, group);
          setColorGroupEditor(null);
        }}
      />
      <Alert
        cancelButtonText={i18n.t("common.cancel")}
        confirmButtonText={i18n.t("pipeline.legend.deleteColor")}
        intent="danger"
        isOpen={Boolean(colorGroupPendingDelete)}
        onCancel={() => setColorGroupPendingDelete(null)}
        onConfirm={() => {
          if (colorGroupPendingDelete) onColorGroupChange(colorGroupPendingDelete.color, null);
          setColorGroupPendingDelete(null);
          setColorGroupEditor(null);
        }}
      >
        {i18n.t("pipeline.legend.deleteColorConfirm", {
          name: colorGroupPendingDelete?.name ?? ""
        })}
      </Alert>
    </>
  );
}

function pipelineLegendColorLabel(color: PipelineNodeViewColor, i18n: I18nApi): string {
  return i18n.t(`pipeline.legend.color.${color}`);
}

function PipelineCanvasActionButtons({
  actions,
  i18n,
  onToolAction
}: {
  actions: Array<(typeof transformActions)[number]>;
  i18n: I18nApi;
  onToolAction: (actionId: PipelineActionId) => void;
}) {
  return (
    <div className="pipeline-canvas-command-group pipeline-transform-icons">
      {actions.map((action) => {
        const actionTitle = i18n.t(action.titleKey ?? actionLabelKeys[action.id]);
        return (
          <Tooltip content={actionTitle} key={action.id} openOnTargetFocus={false} placement="bottom">
            <Button
              aria-label={actionTitle}
              className={`pipeline-icon-tool ${action.tone}`}
              disabled={pipelineToolActionIsUnavailable(action.id)}
              icon={action.icon as never}
              minimal
              onClick={() => onToolAction(action.id)}
              small
              title={actionTitle}
            />
          </Tooltip>
        );
      })}
    </div>
  );
}

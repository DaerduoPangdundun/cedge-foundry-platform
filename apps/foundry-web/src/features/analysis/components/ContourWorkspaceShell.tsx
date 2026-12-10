import { Button, Icon, Spinner, Tag } from "@blueprintjs/core";
import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type Ref } from "react";
import {
  useProductContextActions,
  useProductContextCrumb,
  useProductContextMenu
} from "../../../components/layout/ProductContextActions";
import { useI18n } from "../../../i18n/context";
import type { ContourEditMode } from "../AnalysisViewModel";
import type { ContourAnalysisPathId, ContourResultingSetPath, ContourResultingSetPathId } from "../hooks/useContourWorkspacePathController";

export const CONTOUR_BOARD_COPY_EVENT = "contour-board-copy";
export const CONTOUR_BOARD_CLIPBOARD_STORAGE_KEY = "contour-board-clipboard";

type ContourNewPathMenuItem = "datasets" | "paths" | "selectDataset" | "copiedPath" | null;

export type ContourCopiedBoardPayload = {
  copiedAt: string;
  title: string;
};

export function ContourAddToDashboardButton({
  added,
  label,
  onAdd
}: {
  added?: boolean;
  label: string;
  onAdd?: () => void;
}) {
  const [localAdded, setLocalAdded] = useState(false);
  const isAdded = added ?? localAdded;

  return (
    <Button
      aria-pressed={isAdded}
      icon="desktop"
      minimal
      onClick={() => {
        if (onAdd) {
          onAdd();
          return;
        }
        setLocalAdded(true);
      }}
      {...(isAdded ? { active: true, rightIcon: "tick" as const } : {})}
      small
    >
      {label}
    </Button>
  );
}

export function ContourBoardFullscreenButton({ label }: { label: string }) {
  const buttonRef = useRef<HTMLSpanElement | null>(null);
  const [expanded, setExpanded] = useState(false);

  useEffect(() => {
    const board = buttonRef.current?.closest("section");
    if (!(board instanceof HTMLElement)) return;
    board.classList.toggle("is-contour-board-expanded", expanded);
    board.setAttribute("data-contour-board-expanded", expanded ? "true" : "false");
    return () => {
      board.classList.remove("is-contour-board-expanded");
      board.removeAttribute("data-contour-board-expanded");
    };
  }, [expanded]);

  return (
    <span className="contour-board-fullscreen-control" ref={buttonRef}>
      <Button
        aria-label={label}
        aria-pressed={expanded}
        icon={expanded ? "minimize" : "fullscreen"}
        minimal
        onClick={() => setExpanded((current) => !current)}
        {...(expanded ? { active: true } : {})}
        small
      />
    </span>
  );
}

export function ContourBoardMenuButton({
  boardTitle,
  label
}: {
  boardTitle?: string;
  label: string;
}) {
  const i18n = useI18n();
  const menuRef = useRef<HTMLSpanElement | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [status, setStatus] = useState<string | null>(null);
  const resolvedTitle = boardTitle || label;

  useEffect(() => {
    if (!menuOpen) return;

    function closeOnOutsidePointer(event: MouseEvent) {
      if (event.target instanceof Node && menuRef.current?.contains(event.target)) return;
      setMenuOpen(false);
    }

    function closeOnEscape(event: globalThis.KeyboardEvent) {
      if (event.key === "Escape") setMenuOpen(false);
    }

    document.addEventListener("mousedown", closeOnOutsidePointer);
    document.addEventListener("keydown", closeOnEscape);
    return () => {
      document.removeEventListener("mousedown", closeOnOutsidePointer);
      document.removeEventListener("keydown", closeOnEscape);
    };
  }, [menuOpen]);

  async function copyBoardLink() {
    const url = typeof window === "undefined" ? resolvedTitle : `${window.location.href}#${slugifyBoardTitle(resolvedTitle)}`;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(url);
      } else {
        copyTextFallback(url);
      }
    } catch {
      copyTextFallback(url);
    }
    setStatus(i18n.t("contourAnalysis.copied"));
    setMenuOpen(false);
  }

  function copyBoardToAnalysisClipboard() {
    const payload: ContourCopiedBoardPayload = {
      copiedAt: new Date().toISOString(),
      title: resolvedTitle
    };
    try {
      window.localStorage?.setItem(CONTOUR_BOARD_CLIPBOARD_STORAGE_KEY, JSON.stringify(payload));
    } catch {
      // Local storage can be unavailable in restricted contexts; the page event still enables paste.
    }
    try {
      window.dispatchEvent(new CustomEvent(CONTOUR_BOARD_COPY_EVENT, { detail: payload }));
    } catch {
      // Dispatch can fail during isolated tests; the visible status still confirms intent.
    }
    setStatus(i18n.t("contourAnalysis.copyToNewAnalysisStaged", { name: resolvedTitle }));
    setMenuOpen(false);
  }

  function showDetails() {
    setStatus(i18n.t("datasetPreview.detailsDescription"));
    setMenuOpen(false);
  }

  return (
    <span className="contour-board-menu-control" ref={menuRef}>
      <Button
        active={menuOpen ? true : undefined}
        aria-expanded={menuOpen}
        aria-haspopup="menu"
        aria-label={label}
        icon="more"
        minimal
        onClick={() => setMenuOpen((open) => !open)}
        small
      />
      {menuOpen ? (
        <span className="contour-board-actions-menu" role="menu">
          <button onClick={showDetails} role="menuitem" type="button">
            <Icon icon="search" size={13} />
            <span>{i18n.t("datasetPreview.viewDetails")}</span>
          </button>
          <button onClick={copyBoardLink} role="menuitem" type="button">
            <Icon icon="clipboard" size={13} />
            <span>{i18n.t("contourAnalysis.copyToAnotherAnalysis")}</span>
          </button>
          <button onClick={copyBoardToAnalysisClipboard} role="menuitem" type="button">
            <Icon icon="duplicate" size={13} />
            <span>{i18n.t("contourAnalysis.copyToNewAnalysis")}</span>
          </button>
          <span className="contour-analysis-path-actions-separator" />
          <button disabled role="menuitem" type="button">
            <Icon icon="trash" size={13} />
            <span>{i18n.t("contourAnalysis.deletePath")}</span>
          </button>
        </span>
      ) : null}
      {status ? <span className="contour-board-menu-status" role="status">{status}</span> : null}
    </span>
  );
}

export function ContourWorkspaceTopbar({
  analysisTitle,
  canEdit,
  editModeLabel,
  editModeMenuOpen,
  fileCount,
  hasAnalysisResource,
  parentFolderName,
  projectLabel,
  saveStatusLabel,
  showSaveStatusTag,
  learnMenuOpen,
  onOpenHome,
  onOpenLearn,
  onOpenSaveDialog,
  onSelectEditMode,
  onToggleLearnMenu,
  onToggleEditModeMenu
}: {
  analysisTitle: string;
  canEdit: boolean;
  editModeLabel: string;
  editModeMenuOpen: boolean;
  fileCount: number;
  hasAnalysisResource: boolean;
  parentFolderName: string | null;
  projectLabel: string;
  saveStatusLabel: string;
  showSaveStatusTag: boolean;
  learnMenuOpen: boolean;
  onOpenHome: () => void;
  onOpenLearn: () => void;
  onOpenSaveDialog: () => void;
  onSelectEditMode: (mode: ContourEditMode) => void;
  onToggleLearnMenu: () => void;
  onToggleEditModeMenu: () => void;
}) {
  const i18n = useI18n();
  const [shareCopied, setShareCopied] = useState(false);

  async function shareAnalysisPath() {
    const url = typeof window === "undefined" ? analysisTitle : window.location.href;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(url);
      } else {
        copyTextFallback(url);
      }
      setShareCopied(true);
      window.setTimeout(() => setShareCopied(false), 1600);
    } catch {
      copyTextFallback(url);
      setShareCopied(true);
      window.setTimeout(() => setShareCopied(false), 1600);
    }
  }

  const contextHandlersRef = useRef({
    onOpenHome,
    onOpenLearn,
    onOpenSaveDialog,
    onSelectEditMode,
    onToggleEditModeMenu,
    onToggleLearnMenu,
    shareAnalysisPath
  });
  contextHandlersRef.current = {
    onOpenHome,
    onOpenLearn,
    onOpenSaveDialog,
    onSelectEditMode,
    onToggleEditModeMenu,
    onToggleLearnMenu,
    shareAnalysisPath
  };

  const contextCrumb = useMemo(() => (
    <div className="contour-analysis-title-line contour-analysis-context-crumb">
      <Icon icon="folder-close" />
      <button
        className="contour-analysis-project"
        onClick={() => contextHandlersRef.current.onOpenHome()}
        type="button"
      >
        {projectLabel}
      </button>
      {parentFolderName ? (
        <>
          <Icon icon="chevron-right" size={12} />
          <span className="contour-analysis-folder">
            <Icon icon="folder-close" />
            <span>{parentFolderName}</span>
          </span>
        </>
      ) : null}
      <Icon icon="chevron-right" size={12} />
      <strong>{analysisTitle}</strong>
      {hasAnalysisResource ? <Icon className="contour-analysis-title-favorite" icon="star-empty" size={14} /> : null}
    </div>
  ), [analysisTitle, hasAnalysisResource, parentFolderName, projectLabel]);

  const contextMenu = useMemo(() => (
    <div className="contour-analysis-menu-row contour-analysis-context-menu">
      <button type="button">
        {i18n.t("logic.menuFile")} <Icon icon="caret-down" size={10} />
      </button>
      <span className="contour-analysis-help-wrap">
        <button
          aria-expanded={learnMenuOpen}
          aria-haspopup="menu"
          onClick={() => contextHandlersRef.current.onToggleLearnMenu()}
          type="button"
        >
          {i18n.t("logic.menuHelp")} <Icon icon="caret-down" size={10} />
        </button>
        {learnMenuOpen ? (
          <div className="contour-analysis-help-menu" role="menu">
            <button onClick={() => contextHandlersRef.current.onOpenLearn()} role="menuitem" type="button">
              <Icon icon="learning" />
              <span>{i18n.t("contourLearn.introductionToBoards")}</span>
            </button>
            <button onClick={() => contextHandlersRef.current.onOpenLearn()} role="menuitem" type="button">
              <Icon icon="clean" />
              <span>{i18n.t("contourLearn.dataCleaning")}</span>
            </button>
          </div>
        ) : null}
      </span>
      <span><Icon icon="panel-table" size={13} /> {i18n.number(fileCount)}</span>
      {showSaveStatusTag ? <Tag minimal intent={hasAnalysisResource ? "success" : "warning"}>{saveStatusLabel}</Tag> : null}
    </div>
  ), [fileCount, hasAnalysisResource, i18n, learnMenuOpen, saveStatusLabel, showSaveStatusTag]);

  const contextActions = useMemo(() => (
    <div className="contour-analysis-actions contour-analysis-context-actions">
      <div className="contour-analysis-mode-control">
        <Button
          aria-expanded={editModeMenuOpen}
          aria-haspopup="menu"
          icon={canEdit ? "edit" : "eye-open"}
          outlined
          rightIcon="caret-down"
          small
          onClick={() => contextHandlersRef.current.onToggleEditModeMenu()}
        >
          {editModeLabel}
        </Button>
        {editModeMenuOpen ? (
          <div className="contour-analysis-mode-menu" role="menu">
            <button
              className={canEdit ? "active" : ""}
              onClick={() => contextHandlersRef.current.onSelectEditMode("editing")}
              role="menuitemradio"
              aria-checked={canEdit}
              type="button"
            >
              <Icon icon="edit" />
              <span>
                <strong>{i18n.t("contourAnalysis.editingMode")}</strong>
                <small>{i18n.t("contourAnalysis.editingModeDescription")}</small>
              </span>
              {canEdit ? <Icon icon="tick" /> : null}
            </button>
            <button
              className={!canEdit ? "active" : ""}
              onClick={() => contextHandlersRef.current.onSelectEditMode("viewing")}
              role="menuitemradio"
              aria-checked={!canEdit}
              type="button"
            >
              <Icon icon="eye-open" />
              <span>
                <strong>{i18n.t("contourAnalysis.viewingMode")}</strong>
                <small>{i18n.t("contourAnalysis.viewingModeDescription")}</small>
              </span>
              {!canEdit ? <Icon icon="tick" /> : null}
            </button>
          </div>
        ) : null}
      </div>
      {(
        <Button
          className="contour-analysis-save"
          disabled={!canEdit}
          intent="success"
          onClick={() => contextHandlersRef.current.onOpenSaveDialog()}
          small
        >
          {i18n.t(hasAnalysisResource ? "resourceManagement.rename" : "contourAnalysis.saveAs")}
        </Button>
      )}
      <Button
        icon={shareCopied ? "tick" : "people"}
        minimal
        onClick={() => { void contextHandlersRef.current.shareAnalysisPath(); }}
        small
      >
        {i18n.t(shareCopied ? "contourAnalysis.copied" : "contourAnalysis.share")}
      </Button>
      <Button aria-label={i18n.t("contourAnalysis.boardMenu")} icon="menu" minimal small />
    </div>
  ), [canEdit, editModeLabel, editModeMenuOpen, hasAnalysisResource, i18n, shareCopied]);

  useProductContextCrumb(contextCrumb);
  useProductContextMenu(contextMenu);
  useProductContextActions(contextActions);

  return null;
}

function copyTextFallback(value: string) {
  const textArea = document.createElement("textarea");
  textArea.value = value;
  textArea.setAttribute("readonly", "");
  textArea.style.position = "fixed";
  textArea.style.left = "-9999px";
  document.body.appendChild(textArea);
  textArea.select();
  document.execCommand("copy");
  textArea.remove();
}

function slugifyBoardTitle(value: string) {
  return value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "") || "board";
}

export function ContourWorkspacePathbar({
  onRefresh,
  refreshing,
  activeAnalysisPath,
  activePathTagDraft,
  canEdit,
  copiedPathName,
  currentDatasetName,
  currentPathName,
  datasetName,
  newPathHoveredMenuItem,
  newPathMenuOpen,
  newPathMenuRef,
  pathActionsMenuOpen,
  pathRenameDraft,
  pathRenameEditing,
  pathRenameInputRef,
  pathTagMenuOpen,
  pathTabPreviewOpen,
  pathTabPreviewRef,
  resultingSetPathName,
  resultingSetPathOpen,
  resultingSetPaths,
  onAddResultingSetPathTag,
  onCancelResultingSetPathRename,
  onCommitResultingSetPathRename,
  onCreateCopiedPathFromMenu,
  onCreateNewPathFromMenu,
  onCreateResultingSetPathFromMenu,
  onDeleteResultingSetPath,
  onDuplicateResultingSetPath,
  onSelectDatasetForNewPath,
  onSelectResultingSetPath,
  onSelectSourcePath,
  onSetNewPathHoveredMenuItem,
  onSetPathRenameDraft,
  onSetPathTagDraft,
  onStagePathCopy,
  onRemoveResultingSetPathTag,
  onStartPathFromResult,
  onStartResultingSetPathRename,
  onTagResultingSetPath,
  onToggleNewPathMenu,
  onToggleResultingSetPathActionsMenu,
  onToggleResultingSetPathPreview
}: {
  activeAnalysisPath: ContourAnalysisPathId;
  activePathTagDraft: string;
  canEdit: boolean;
  copiedPathName: string | null;
  currentDatasetName: string;
  currentPathName: string;
  datasetName: string;
  newPathHoveredMenuItem: ContourNewPathMenuItem;
  newPathMenuOpen: boolean;
  newPathMenuRef: Ref<HTMLDivElement>;
  pathActionsMenuOpen: boolean;
  pathRenameDraft: string;
  pathRenameEditing: boolean;
  pathRenameInputRef: Ref<HTMLInputElement>;
  pathTagMenuOpen: boolean;
  pathTabPreviewOpen: boolean;
  pathTabPreviewRef: Ref<HTMLDivElement>;
  resultingSetPathName: string;
  resultingSetPathOpen: boolean;
  resultingSetPaths: ContourResultingSetPath[];
  onAddResultingSetPathTag: () => void;
  onCancelResultingSetPathRename: () => void;
  onCommitResultingSetPathRename: () => void;
  onCreateCopiedPathFromMenu: () => void;
  onCreateNewPathFromMenu: () => void;
  onCreateResultingSetPathFromMenu: () => void;
  onDeleteResultingSetPath: () => void;
  onDuplicateResultingSetPath: () => void;
  onSelectDatasetForNewPath: () => void;
  onSelectResultingSetPath: (id: ContourResultingSetPathId) => void;
  onSelectSourcePath: () => void;
  onSetNewPathHoveredMenuItem: (item: ContourNewPathMenuItem) => void;
  onSetPathRenameDraft: (value: string) => void;
  onSetPathTagDraft: (value: string) => void;
  onStagePathCopy: (action: "copyToNewAnalysis" | "copyToAnotherAnalysis") => void;
  onRemoveResultingSetPathTag: (tag: string) => void;
  onStartPathFromResult: () => void;
  onStartResultingSetPathRename: () => void;
  onTagResultingSetPath: () => void;
  onToggleNewPathMenu: () => void;
  onRefresh?: () => void;
  refreshing?: boolean;
  onToggleResultingSetPathActionsMenu: () => void;
  onToggleResultingSetPathPreview: () => void;
}) {
  const i18n = useI18n();
  const isResultingSetPath = activeAnalysisPath !== "source";
  const activeResultingSetPath = resultingSetPaths.find((path) => path.id === activeAnalysisPath) ?? null;

  function handleRenameKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === "Enter") {
      event.preventDefault();
      onCommitResultingSetPathRename();
    }
    if (event.key === "Escape") {
      event.preventDefault();
      onCancelResultingSetPathRename();
    }
  }

  function handleTagDraftKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key !== "Enter") return;
    event.preventDefault();
    onAddResultingSetPathTag();
  }

  return (
    <nav className="contour-analysis-pathbar">
      <Button aria-label={i18n.t("contourAnalysis.sideNav")} icon="menu" minimal small />
      <Button aria-label={i18n.t("contourAnalysis.boards")} icon="layout-grid" minimal small />
      <button
        className={`contour-analysis-dataset-tab${activeAnalysisPath === "source" ? " active" : ""}`}
        onClick={onSelectSourcePath}
        type="button"
      >
        <span>{datasetName}</span>
        <Icon icon="caret-down" size={10} />
      </button>
      {resultingSetPathOpen ? (
        <div className="contour-analysis-path-tab-wrap" ref={pathTabPreviewRef}>
          {resultingSetPaths.map((path) => {
            const isActivePath = activeAnalysisPath === path.id;
            return (
              <div
                className={`contour-analysis-dataset-tab contour-analysis-path-tab${isActivePath ? " active" : ""}`}
                key={path.id}
              >
                {pathRenameEditing && isActivePath ? (
                  <input
                    aria-label={i18n.t("contourAnalysis.renamePath")}
                    className="contour-analysis-path-rename-input"
                    onBlur={onCommitResultingSetPathRename}
                    onChange={(event) => onSetPathRenameDraft(event.currentTarget.value)}
                    onKeyDown={handleRenameKeyDown}
                    ref={pathRenameInputRef}
                    value={pathRenameDraft}
                  />
                ) : (
                  <button
                    aria-expanded={isActivePath ? pathTabPreviewOpen : false}
                    className="contour-analysis-path-label"
                    onClick={() => {
                      if (isActivePath) {
                        onToggleResultingSetPathPreview();
                        return;
                      }
                      onSelectResultingSetPath(path.id);
                    }}
                    type="button"
                  >
                    <span>{path.name}</span>
                    {path.tags?.length ? (
                      <span className="contour-analysis-path-tag-strip" aria-label={i18n.t("contourAnalysis.pathTags")}>
                        {path.tags.slice(0, 2).map((tag) => (
                          <small key={tag}>{tag}</small>
                        ))}
                      </span>
                    ) : null}
                  </button>
                )}
                <button
                  aria-expanded={isActivePath ? pathActionsMenuOpen : false}
                  aria-label={i18n.t("contourAnalysis.pathActions")}
                  className="contour-analysis-path-caret"
                  disabled={pathRenameEditing && isActivePath}
                  onClick={() => {
                    if (!isActivePath) {
                      onSelectResultingSetPath(path.id);
                      return;
                    }
                    onToggleResultingSetPathActionsMenu();
                  }}
                  type="button"
                >
                  <Icon icon="caret-down" size={10} />
                </button>
              </div>
            );
          })}
          {pathTabPreviewOpen ? (
            <div className="contour-analysis-path-tab-preview" role="menu">
              <strong>{resultingSetPathName}</strong>
              <span><Icon icon="flows" size={15} /> {datasetName}</span>
              <small>{i18n.t("contourAnalysis.noDescription")}</small>
            </div>
          ) : null}
          {pathActionsMenuOpen ? (
            <div className="contour-analysis-path-actions-menu" role="menu">
              <button onClick={onStartResultingSetPathRename} role="menuitem" type="button">
                <Icon icon="edit" size={15} />
                <span>{i18n.t("contourAnalysis.renamePath")}</span>
              </button>
              <button onClick={onTagResultingSetPath} role="menuitem" type="button">
                <Icon icon="tag" size={15} />
                <span>{i18n.t("contourAnalysis.tagPath")}</span>
                <Icon className="contour-analysis-path-actions-caret" icon="caret-right" size={11} />
              </button>
              {pathTagMenuOpen ? (
                <div className="contour-analysis-path-tag-editor" role="group" aria-label={i18n.t("contourAnalysis.pathTags")}>
                  <label>
                    <span>{i18n.t("contourAnalysis.pathTagPlaceholder")}</span>
                    <input
                      onChange={(event) => onSetPathTagDraft(event.currentTarget.value)}
                      onKeyDown={handleTagDraftKeyDown}
                      placeholder={i18n.t("contourAnalysis.pathTagPlaceholder")}
                      value={activePathTagDraft}
                    />
                  </label>
                  <Button disabled={!activePathTagDraft.trim()} icon="plus" onClick={onAddResultingSetPathTag} small>
                    {i18n.t("contourAnalysis.addPathTag")}
                  </Button>
                  {activeResultingSetPath?.tags?.length ? (
                    <div className="contour-analysis-path-tag-list">
                      {activeResultingSetPath.tags.map((tag) => (
                        <button key={tag} onClick={() => onRemoveResultingSetPathTag(tag)} type="button">
                          <span>{tag}</span>
                          <Icon icon="cross" size={11} />
                        </button>
                      ))}
                    </div>
                  ) : (
                    <small>{i18n.t("contourAnalysis.noPathTags")}</small>
                  )}
                </div>
              ) : null}
              <span className="contour-analysis-path-actions-separator" />
              <button onClick={onDuplicateResultingSetPath} role="menuitem" type="button">
                <Icon icon="duplicate" size={15} />
                <span>{i18n.t("contourAnalysis.duplicatePath")}</span>
              </button>
              <button onClick={onStartPathFromResult} role="menuitem" type="button">
                <Icon icon="flows" size={15} />
                <span>{i18n.t("contourAnalysis.startNewPathFromResult")}</span>
              </button>
              <button onClick={() => onStagePathCopy("copyToNewAnalysis")} role="menuitem" type="button">
                <Icon icon="document-open" size={15} />
                <span>{i18n.t("contourAnalysis.copyToNewAnalysis")}</span>
              </button>
              <button onClick={() => onStagePathCopy("copyToAnotherAnalysis")} role="menuitem" type="button">
                <Icon icon="share" size={15} />
                <span>{i18n.t("contourAnalysis.copyToAnotherAnalysis")}</span>
              </button>
              <span className="contour-analysis-path-actions-separator" />
              <button className="danger" onClick={onDeleteResultingSetPath} role="menuitem" type="button">
                <Icon icon="trash" size={15} />
                <span>{i18n.t("contourAnalysis.deletePath")}</span>
              </button>
            </div>
          ) : null}
        </div>
      ) : null}
      <div className="contour-analysis-new-path-wrap" ref={newPathMenuRef}>
        <button
          aria-expanded={newPathMenuOpen}
          aria-label={resultingSetPathOpen ? i18n.t("contourAnalysis.newPath") : undefined}
          className={`contour-analysis-new-path${resultingSetPathOpen ? " contour-analysis-add-path" : ""}`}
          disabled={!canEdit}
          onClick={onToggleNewPathMenu}
          type="button"
        >
          <Icon icon="plus" size={13} />
          {resultingSetPathOpen ? null : <span>{i18n.t("contourAnalysis.newPath")}</span>}
        </button>
        {newPathMenuOpen ? (
          <div className="contour-new-path-menu" role="menu">
            <button
              className={newPathHoveredMenuItem === "datasets" ? "active" : ""}
              onClick={() => onSetNewPathHoveredMenuItem("datasets")}
              onMouseEnter={() => onSetNewPathHoveredMenuItem("datasets")}
              role="menuitem"
              type="button"
            >
              <Icon icon="panel-table" size={15} />
              <span>{i18n.t("contourAnalysis.datasetsInAnalysis")}</span>
              <Icon className="contour-new-path-menu-caret" icon="caret-right" size={11} />
            </button>
            <button
              className={newPathHoveredMenuItem === "paths" ? "active" : ""}
              onClick={() => onSetNewPathHoveredMenuItem("paths")}
              onMouseEnter={() => onSetNewPathHoveredMenuItem("paths")}
              role="menuitem"
              type="button"
            >
              <Icon icon="flows" size={15} />
              <span>{i18n.t("contourAnalysis.pathsInAnalysis")}</span>
              <Icon className="contour-new-path-menu-caret" icon="caret-right" size={11} />
            </button>
            {copiedPathName ? (
              <button
                className={newPathHoveredMenuItem === "copiedPath" ? "active" : ""}
                onClick={onCreateCopiedPathFromMenu}
                onMouseEnter={() => onSetNewPathHoveredMenuItem("copiedPath")}
                role="menuitem"
                type="button"
              >
                <Icon icon="clipboard" size={15} />
                <span>{i18n.t("contourAnalysis.pasteCopiedPath")}</span>
                <small>{copiedPathName}</small>
              </button>
            ) : null}
            <button
              className={newPathHoveredMenuItem === "selectDataset" ? "active" : ""}
              onClick={onSelectDatasetForNewPath}
              onMouseEnter={() => onSetNewPathHoveredMenuItem("selectDataset")}
              role="menuitem"
              type="button"
            >
              <Icon icon="folder-open" size={15} />
              <span>{i18n.t("contourAnalysis.selectDataset")}</span>
            </button>
            {newPathHoveredMenuItem === "datasets" || newPathHoveredMenuItem === "paths" ? (
              <div className="contour-new-path-submenu" role="menu">
                <button
                  onClick={newPathHoveredMenuItem === "datasets" ? onCreateNewPathFromMenu : onCreateResultingSetPathFromMenu}
                  role="menuitem"
                  type="button"
                >
                  <Icon icon={newPathHoveredMenuItem === "datasets" ? "panel-table" : "flows"} size={15} />
                  <span>{newPathHoveredMenuItem === "datasets" ? currentDatasetName : currentPathName}</span>
                </button>
              </div>
            ) : null}
          </div>
        ) : null}
      </div>
      <span className="contour-analysis-pathbar-spacer" />
      <Button aria-label={i18n.t("contourAnalysis.undo")} icon="undo" minimal small />
      <Button aria-label={i18n.t("contourAnalysis.redo")} icon="redo" minimal small />
      <Button aria-label={i18n.t("common.refresh")} icon="refresh" disabled={!onRefresh || refreshing} onClick={onRefresh} minimal small />
      <Button aria-label={i18n.t("contourAnalysis.layout")} icon="panel-stats" minimal small />
    </nav>
  );
}

export function ContourWorkspaceRail({
  activeProjectLabel,
  parametersPanelOpen,
  onOpenParameters
}: {
  activeProjectLabel: string;
  parametersPanelOpen: boolean;
  onOpenParameters: () => void;
}) {
  const i18n = useI18n();

  return (
    <aside className="contour-analysis-workspace-rail" aria-label={i18n.t("contourAnalysis.sideNav")}>
      <button aria-label={i18n.t("contourAnalysis.newPath")} type="button">
        <span className="contour-analysis-workspace-rail-formula">(x)</span>
      </button>
      <button aria-label={i18n.t("contourAnalysis.addToDashboard")} type="button">
        <Icon icon="desktop" size={16} />
      </button>
      <button aria-label={i18n.t("contourAnalysis.layout")} type="button">
        <Icon icon="cog" size={16} />
      </button>
      <button
        aria-label={i18n.t("contourAnalysis.parameters")}
        className={parametersPanelOpen ? "active" : ""}
        onClick={onOpenParameters}
        type="button"
      >
        <Icon icon="variable" size={16} />
      </button>
      <span className="contour-analysis-workspace-rail-divider" aria-hidden="true" />
      <button aria-label={i18n.t("contourAnalysis.startAnalysis")} className="active" type="button">
        <Icon icon="timeline-line-chart" size={16} />
      </button>
      <button aria-label={activeProjectLabel} type="button">
        <Icon icon="folder-open" size={16} />
      </button>
      <button aria-label={i18n.t("contourAnalysis.boards")} type="button">
        <Icon icon="layout-grid" size={16} />
      </button>
      <span className="contour-analysis-workspace-rail-spacer" aria-hidden="true" />
      <button aria-label={i18n.t("dataConnection.help")} type="button">
        <Icon icon="help" size={16} />
      </button>
      <button aria-label={i18n.t("contourAnalysis.sideNav")} type="button">
        <span className="contour-analysis-workspace-rail-avatar">GC</span>
      </button>
    </aside>
  );
}

export function ContourWorkspaceSourceCard({
  activePathName,
  activePathTableSizeLabel,
  canEdit,
  datasetName,
  datasetPath,
  isResultingSetPath,
  resourceId,
  selected,
  sourceDataOpen,
  sourceDescriptionLabel,
  tableSizeLabel,
  updatedAtLabel,
  onSelect,
  onToggleData
}: {
  activePathName: string;
  activePathTableSizeLabel: string;
  canEdit: boolean;
  datasetName: string;
  datasetPath: string;
  isResultingSetPath: boolean;
  resourceId: string;
  selected: boolean;
  sourceDataOpen: boolean;
  sourceDescriptionLabel: string;
  tableSizeLabel: string;
  updatedAtLabel: string;
  onSelect: () => void;
  onToggleData: () => void;
}) {
  const i18n = useI18n();

  return (
    <section
      aria-label={activePathName}
      aria-selected={selected}
      className={[
        "contour-analysis-source-card",
        selected ? "is-selected" : "",
        isResultingSetPath ? "is-resulting-set" : ""
      ].filter(Boolean).join(" ")}
      onClick={onSelect}
      onFocus={onSelect}
      tabIndex={0}
    >
      <div className="contour-analysis-source-title">
        <div>
          <h1>{activePathName}</h1>
          <p>{sourceDescriptionLabel}</p>
        </div>
        <Button aria-label={i18n.t("contourAnalysis.boardMenu")} icon="more" minimal small />
      </div>
      <div className="contour-analysis-source-body">
        <div className="contour-analysis-source-summary">
          <Icon icon={isResultingSetPath ? "flows" : "panel-table"} />
          <strong>{datasetName}</strong>
          {isResultingSetPath ? <span>{activePathTableSizeLabel}</span> : null}
          {isResultingSetPath ? null : (
            <Button aria-label={i18n.t("common.edit")} disabled={!canEdit} icon="edit" minimal small />
          )}
          {isResultingSetPath ? null : (
            <dl>
              <dt>{i18n.t("contourAnalysis.updated")}</dt>
              <dd>{updatedAtLabel}</dd>
              <dt>{i18n.t("contourAnalysis.branch")}</dt>
              <dd>master</dd>
            </dl>
          )}
        </div>
        {isResultingSetPath ? null : (
          <dl className="contour-analysis-source-meta">
            <dt>{i18n.t("contourAnalysis.tableSize")}</dt>
            <dd>{tableSizeLabel}</dd>
            <dt>{i18n.t("contourAnalysis.filePath")}</dt>
            <dd>{datasetPath || resourceId}</dd>
          </dl>
        )}
      </div>
      <button
        aria-expanded={sourceDataOpen}
        className={`contour-analysis-show-data${sourceDataOpen ? " is-active" : ""}`}
        onClick={(event) => {
          event.stopPropagation();
          onToggleData();
        }}
        type="button"
      >
        <Icon icon="panel-table" size={13} />
        <span>{i18n.t(sourceDataOpen ? "contourAnalysis.hideSourceData" : "contourAnalysis.showSourceData")}</span>
      </button>
    </section>
  );
}

export function ContourFlowArrow({
  canEditPath = false,
  canInsertBoard = false,
  canPasteBoard = false,
  onEditPath,
  onInsertBoard,
  onPasteBoard
}: {
  canEditPath?: boolean;
  canInsertBoard?: boolean;
  canPasteBoard?: boolean;
  onEditPath?: () => void;
  onInsertBoard?: () => void;
  onPasteBoard?: () => void;
} = {}) {
  const i18n = useI18n();
  const arrowRef = useRef<HTMLDivElement | null>(null);
  const [collapsed, setCollapsed] = useState(false);

  useEffect(() => {
    const arrow = arrowRef.current;
    if (!arrow) return;

    const updateCollapsedState = () => {
      const previousElement = arrow.previousElementSibling;
      if (
        previousElement instanceof HTMLElement &&
        previousElement.classList.contains("contour-analysis-board") &&
        previousElement.classList.contains("has-upstream-board")
      ) {
        setCollapsed(true);
        return;
      }

      let nextElement = arrow.nextElementSibling;
      while (nextElement instanceof HTMLElement && !nextElement.classList.contains("contour-analysis-flow-arrow")) {
        const nextHeight = nextElement.getBoundingClientRect().height;
        if (nextHeight > 4) {
          setCollapsed(false);
          return;
        }
        nextElement = nextElement.nextElementSibling;
      }

      if (!(nextElement instanceof HTMLElement)) {
        setCollapsed(false);
        return;
      }
      if (nextElement.classList.contains("contour-analysis-flow-arrow")) {
        setCollapsed(true);
        return;
      }

      setCollapsed(false);
    };

    updateCollapsedState();
    const arrowParent = arrow.parentElement;
    const mutationObserver = typeof MutationObserver === "undefined" || !arrowParent
      ? null
      : new MutationObserver(updateCollapsedState);
    if (arrowParent) mutationObserver?.observe(arrowParent, { childList: true });
    if (typeof ResizeObserver === "undefined") {
      return () => mutationObserver?.disconnect();
    }
    const resizeObserver = new ResizeObserver(updateCollapsedState);
    let observedElement = arrow.nextElementSibling;
    while (observedElement instanceof HTMLElement) {
      resizeObserver.observe(observedElement);
      if (observedElement.classList.contains("contour-analysis-flow-arrow")) break;
      observedElement = observedElement.nextElementSibling;
    }
    return () => {
      resizeObserver.disconnect();
      mutationObserver?.disconnect();
    };
  }, []);

  return (
    <div
      aria-hidden={collapsed ? true : undefined}
      className={`contour-analysis-flow-arrow${collapsed ? " is-collapsed" : ""}`}
      hidden={collapsed}
      ref={arrowRef}
    >
      <div className="contour-analysis-path-actions" aria-label={i18n.t("contourAnalysis.pathActions")}>
        <button disabled={!canEditPath} onClick={onEditPath} type="button">
          <Icon icon="edit" size={14} />
          <span>{i18n.t("contourAnalysis.editPath")}</span>
        </button>
        <button disabled={!canInsertBoard} onClick={onInsertBoard} type="button">
          <Icon icon="add" size={14} />
          <span>{i18n.t("contourAnalysis.insertBoard")}</span>
        </button>
        <button disabled={!canPasteBoard} onClick={onPasteBoard} type="button">
          <Icon icon="clipboard" size={14} />
          <span>{i18n.t("contourAnalysis.pasteBoard")}</span>
        </button>
      </div>
    </div>
  );
}

export function ContourBoardInsertionLoading({ label }: { label: string }) {
  return (
    <div className="contour-analysis-inserting-board" role="status" aria-label={label}>
      <div className="contour-analysis-inserting-board__spinner">
        <Spinner size={28} />
        <Icon icon="panel-table" size={18} />
      </div>
      <div className="contour-analysis-inserting-board__lines" aria-hidden="true">
        <span />
        <span />
        <span />
      </div>
    </div>
  );
}

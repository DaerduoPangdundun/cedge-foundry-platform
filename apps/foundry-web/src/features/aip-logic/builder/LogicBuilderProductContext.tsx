import { Button, Icon, Intent, Tag } from "@blueprintjs/core";
import { useEffect, useMemo, useRef } from "react";
import type { MutableRefObject, RefObject } from "react";
import {
  useProductContextActions,
  useProductContextCrumb,
  useProductContextMenu
} from "../../../components/layout/ProductContextActions";
import { useI18n } from "../../../i18n/context";
import type { LogicDraftRecord, LogicDraftStatus } from "../../../shared/types";
import { formatDate, logicDisplayText } from "../shared/logic-format";

export type LogicTopMenu = "file" | "view";

export type LogicBuilderDeleteTarget = {
  draftId: string;
  title: string;
};

type ProductContextHandlers = {
  clearDraftInputDrafts: () => void;
  commitTitleDraft: () => Promise<void>;
  loadDraft: (draft: LogicDraftRecord) => void;
  loadDrafts: () => Promise<void>;
  onOpenAipControl: () => void;
  onOpenWorkflowLineage?: () => void;
  onProjectHome: () => void;
  openPublishConfig: () => void;
  requestDeleteDraft: (target: LogicBuilderDeleteTarget) => void;
  resetDraftInputDrafts: () => void;
  runPreviewFromTopMenu: () => void;
  saveDraft: () => Promise<unknown>;
  toggleDraftMenu: () => void;
  toggleTopMenu: (menu: LogicTopMenu) => void;
};

export function useLogicBuilderProductContext({
  activeTopMenu,
  backendDraftId,
  canRenameTitle,
  definitionInputCount,
  definitionTitle,
  definitionUpdatedAt,
  draftDeleteLoading,
  draftMenuError,
  draftMenuLoading,
  draftMenuOpen,
  draftPreviewLoading,
  draftPublishLoading,
  draftSaveLoading,
  drafts,
  handlers,
  onOpenWorkflowLineage,
  previewMode,
  projectName,
  publishMessage,
  running,
  saveFlash,
  savedAt,
  setActiveTopMenu,
  setTitleDraft,
  setTitleEditing,
  titleDraft,
  titleEditCancelledRef,
  titleEditing,
  titleInputRef
}: {
  activeTopMenu: LogicTopMenu | null;
  backendDraftId: string | null;
  canRenameTitle: boolean;
  definitionInputCount: number;
  definitionTitle: string;
  definitionUpdatedAt: string;
  draftDeleteLoading: boolean;
  draftMenuError: string | null;
  draftMenuLoading: boolean;
  draftMenuOpen: boolean;
  draftPreviewLoading: boolean;
  draftPublishLoading: boolean;
  draftSaveLoading: boolean;
  drafts: LogicDraftRecord[];
  handlers: ProductContextHandlers;
  onOpenWorkflowLineage?: () => void;
  previewMode: boolean;
  projectName: string;
  publishMessage: { text: string; intent: Intent } | null;
  running: boolean;
  saveFlash: boolean;
  savedAt: string | null;
  setActiveTopMenu: (menu: LogicTopMenu | null) => void;
  setTitleDraft: (title: string) => void;
  setTitleEditing: (editing: boolean) => void;
  titleDraft: string;
  titleEditCancelledRef: MutableRefObject<boolean>;
  titleEditing: boolean;
  titleInputRef: RefObject<HTMLInputElement>;
}) {
  const i18n = useI18n();
  const topMenuRef = useRef<HTMLDivElement | null>(null);
  const draftMenuRef = useRef<HTMLDivElement | null>(null);
  const handlersRef = useRef(handlers);
  handlersRef.current = handlers;
  const shortProjectName = useMemo(() => truncateBreadcrumbLabel(projectName), [projectName]);

  useEffect(() => {
    if (!activeTopMenu) return;
    function closeOnPointerDown(event: MouseEvent) {
      if (topMenuRef.current && !topMenuRef.current.contains(event.target as Node)) setActiveTopMenu(null);
    }
    function closeOnEscape(event: KeyboardEvent) {
      if (event.key === "Escape") setActiveTopMenu(null);
    }
    document.addEventListener("mousedown", closeOnPointerDown);
    document.addEventListener("keydown", closeOnEscape);
    return () => {
      document.removeEventListener("mousedown", closeOnPointerDown);
      document.removeEventListener("keydown", closeOnEscape);
    };
  }, [activeTopMenu, setActiveTopMenu]);

  useEffect(() => {
    if (!draftMenuOpen) return;
    function closeOnPointerDown(event: MouseEvent) {
      if (draftMenuRef.current && !draftMenuRef.current.contains(event.target as Node)) {
        handlersRef.current.toggleDraftMenu();
      }
    }
    function closeOnEscape(event: KeyboardEvent) {
      if (event.key === "Escape") handlersRef.current.toggleDraftMenu();
    }
    document.addEventListener("mousedown", closeOnPointerDown);
    document.addEventListener("keydown", closeOnEscape);
    return () => {
      document.removeEventListener("mousedown", closeOnPointerDown);
      document.removeEventListener("keydown", closeOnEscape);
    };
  }, [draftMenuOpen]);

  const labels = useMemo(() => ({
    backendDrafts: i18n.t("logic.backendDrafts"),
    branchMain: i18n.t("pipeline.branchMain" as never),
    commonLoading: i18n.t("common.loading"),
    deleteDraft: i18n.t("logic.deleteDraft"),
    drafts: i18n.t("logic.drafts"),
    favorite: i18n.t("logic.favorite"),
    menuFile: i18n.t("logic.menuFile"),
    menuFileDeleteDraft: i18n.t("logic.menuFileDeleteDraft"),
    menuFileOpenDrafts: i18n.t("logic.menuFileOpenDrafts"),
    menuFileOpenWorkflowLineage: i18n.t("workshop.menu.openInWorkflowLineage" as never),
    menuFilePublish: i18n.t("logic.menuFilePublish"),
    menuFileSaveDraft: i18n.t("logic.menuFileSaveDraft"),
    menuView: i18n.t("logic.menuView"),
    menuViewClearInput: i18n.t("logic.menuViewClearInput"),
    menuViewModelSettings: i18n.t("logic.menuViewModelSettings"),
    menuViewResetInput: i18n.t("logic.menuViewResetInput"),
    menuViewRunPreview: i18n.t("logic.menuViewRunPreview"),
    noDrafts: i18n.t("logic.noDrafts"),
    publish: i18n.t("logic.publish"),
    renameDraft: i18n.t("logic.renameDraft"),
    save: i18n.t("logic.save"),
    saved: i18n.t("logic.saved"),
    share: i18n.t("logic.share")
  }), [i18n]);
  const lastSavedLabel = useMemo(
    () => i18n.t("logic.lastSaved", { date: formatDate(savedAt ?? definitionUpdatedAt) }),
    [definitionUpdatedAt, i18n, savedAt]
  );
  const draftMenuRows = useMemo(() => drafts.map((draft) => {
    const title = logicDisplayText(draft.title, i18n, draft.draftId);
    return {
      active: draft.draftId === backendDraftId,
      draft,
      problemCount: i18n.t("logic.draftProblemCount", { count: i18n.number(draft.validationProblems.length) }),
      statusIntent: draftStatusIntent(draft.status),
      statusLabel: i18n.status(draft.status),
      title,
      updatedMeta: i18n.t("logic.draftUpdatedMeta", {
        blocks: i18n.number(draft.definition.blocks.length),
        date: formatDate(draft.updatedAt)
      })
    };
  }), [backendDraftId, drafts, i18n]);

  const contextCrumb = useMemo(() => (
    <div className="logic-builder-title-line logic-builder-context-crumb">
      <Icon icon="folder-close" />
      <button
        className="logic-builder-project-name"
        onClick={() => handlersRef.current.onProjectHome()}
        title={projectName}
        type="button"
      >
        {shortProjectName}
      </button>
      <Icon icon="chevron-right" size={12} />
      {titleEditing ? (
        <input
          ref={titleInputRef}
          aria-label={labels.renameDraft}
          className="logic-builder-title-input"
          maxLength={120}
          value={titleDraft}
          onBlur={() => { void handlersRef.current.commitTitleDraft(); }}
          onChange={(event) => setTitleDraft(event.currentTarget.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              event.preventDefault();
              void handlersRef.current.commitTitleDraft();
            }
            if (event.key === "Escape") {
              event.preventDefault();
              titleEditCancelledRef.current = true;
              setTitleDraft(definitionTitle);
              setTitleEditing(false);
            }
          }}
        />
      ) : canRenameTitle ? (
        <button
          className="logic-builder-title-name logic-builder-title-rename"
          onClick={() => {
            titleEditCancelledRef.current = false;
            setTitleDraft(definitionTitle);
            setTitleEditing(true);
          }}
          title={labels.renameDraft}
          type="button"
        >
          {definitionTitle}
        </button>
      ) : (
        <strong className="logic-builder-title-name">{definitionTitle}</strong>
      )}
      <Button aria-label={labels.favorite} icon="star-empty" minimal small />
    </div>
  ), [
    canRenameTitle,
    definitionTitle,
    labels.favorite,
    labels.renameDraft,
    projectName,
    setTitleDraft,
    setTitleEditing,
    shortProjectName,
    titleDraft,
    titleEditCancelledRef,
    titleEditing,
    titleInputRef
  ]);
  useProductContextCrumb(contextCrumb);

  const contextMenu = useMemo(() => (
    <div className="logic-builder-menu-row logic-builder-context-menu" ref={topMenuRef}>
      <div className="logic-builder-menu-wrap">
        <button
          aria-expanded={activeTopMenu === "file"}
          className={`logic-builder-menu-item${activeTopMenu === "file" ? " is-active" : ""}`}
          onClick={() => handlersRef.current.toggleTopMenu("file")}
          type="button"
        >
          {labels.menuFile} <Icon icon="caret-down" size={10} />
        </button>
        {activeTopMenu === "file" ? (
          <div className="logic-builder-top-menu" role="menu">
            <button disabled={draftSaveLoading} onClick={() => { setActiveTopMenu(null); void handlersRef.current.saveDraft(); }} role="menuitem" type="button">
              <Icon icon="floppy-disk" size={13} />
              <span>{labels.menuFileSaveDraft}</span>
            </button>
            <button onClick={() => { setActiveTopMenu(null); void handlersRef.current.loadDrafts(); }} role="menuitem" type="button">
              <Icon icon="folder-open" size={13} />
              <span>{labels.menuFileOpenDrafts}</span>
            </button>
            <button
              disabled={!backendDraftId || draftDeleteLoading}
              onClick={() => {
                if (!backendDraftId) return;
                handlersRef.current.requestDeleteDraft({ draftId: backendDraftId, title: definitionTitle });
              }}
              role="menuitem"
              type="button"
            >
              <Icon icon="trash" size={13} />
              <span>{labels.menuFileDeleteDraft}</span>
            </button>
            <span className="logic-builder-top-menu-separator" />
            <button disabled={draftPublishLoading} onClick={() => { setActiveTopMenu(null); handlersRef.current.openPublishConfig(); }} role="menuitem" type="button">
              <Icon icon="upload" size={13} />
              <span>{labels.menuFilePublish}</span>
            </button>
            {onOpenWorkflowLineage ? (
              <button
                onClick={() => {
                  setActiveTopMenu(null);
                  onOpenWorkflowLineage();
                }}
                role="menuitem"
                type="button"
              >
                <Icon icon="layout-hierarchy" size={13} />
                <span>{labels.menuFileOpenWorkflowLineage}</span>
                <small>Ctrl+I</small>
              </button>
            ) : null}
          </div>
        ) : null}
      </div>
      <div className="logic-builder-menu-wrap">
        <button
          aria-expanded={activeTopMenu === "view"}
          className={`logic-builder-menu-item${activeTopMenu === "view" ? " is-active" : ""}`}
          onClick={() => handlersRef.current.toggleTopMenu("view")}
          type="button"
        >
          {labels.menuView} <Icon icon="caret-down" size={10} />
        </button>
        {activeTopMenu === "view" ? (
          <div className="logic-builder-top-menu" role="menu">
            <button disabled={running || draftPreviewLoading} onClick={() => handlersRef.current.runPreviewFromTopMenu()} role="menuitem" type="button">
              <Icon icon="play" size={13} />
              <span>{labels.menuViewRunPreview}</span>
            </button>
            <button disabled={!previewMode || !definitionInputCount} onClick={() => { setActiveTopMenu(null); handlersRef.current.resetDraftInputDrafts(); }} role="menuitem" type="button">
              <Icon icon="reset" size={13} />
              <span>{labels.menuViewResetInput}</span>
            </button>
            <button disabled={!previewMode || !definitionInputCount} onClick={() => { setActiveTopMenu(null); handlersRef.current.clearDraftInputDrafts(); }} role="menuitem" type="button">
              <Icon icon="cross" size={13} />
              <span>{labels.menuViewClearInput}</span>
            </button>
            <span className="logic-builder-top-menu-separator" />
            <button onClick={() => { setActiveTopMenu(null); handlersRef.current.onOpenAipControl(); }} role="menuitem" type="button">
              <Icon icon="cog" size={13} />
              <span>{labels.menuViewModelSettings}</span>
            </button>
          </div>
        ) : null}
      </div>
      <Tag className="logic-builder-last-saved" minimal icon="tick-circle" intent={saveFlash ? Intent.SUCCESS : Intent.PRIMARY}>
        {lastSavedLabel}
      </Tag>
    </div>
  ), [
    activeTopMenu,
    backendDraftId,
    definitionInputCount,
    definitionTitle,
    draftDeleteLoading,
    draftPreviewLoading,
    draftPublishLoading,
    draftSaveLoading,
    labels,
    lastSavedLabel,
    previewMode,
    running,
    saveFlash,
    setActiveTopMenu,
    onOpenWorkflowLineage
  ]);
  useProductContextMenu(contextMenu);

  const contextActions = useMemo(() => (
    <div className="logic-builder-actions logic-builder-context-actions">
      <Button className="logic-builder-branch-selector" icon="git-branch" minimal rightIcon="caret-down">
        {labels.branchMain}
      </Button>
      <Button icon="undo" minimal />
      <Button icon="redo" minimal />
      <span className="logic-builder-status-dot" aria-hidden="true" />
      <div className="logic-builder-draft-menu-wrap" ref={draftMenuRef}>
        <Button
          aria-expanded={draftMenuOpen}
          className="logic-builder-draft-menu-button"
          icon="folder-open"
          loading={draftMenuLoading}
          minimal
          rightIcon="caret-down"
          onClick={() => handlersRef.current.toggleDraftMenu()}
        >
          {labels.drafts}
        </Button>
        {draftMenuOpen ? (
          <div className="logic-builder-draft-menu" role="menu">
            <header>
              <strong>{labels.backendDrafts}</strong>
              <Button icon="refresh" minimal small onClick={() => { void handlersRef.current.loadDrafts(); }} />
            </header>
            {draftMenuError ? <div className="logic-builder-draft-menu-empty is-error">{draftMenuError}</div> : null}
            {!draftMenuError && draftMenuLoading ? (
              <div className="logic-builder-draft-menu-empty">{labels.commonLoading}</div>
            ) : null}
            {!draftMenuError && !draftMenuLoading && draftMenuRows.length ? draftMenuRows.map((row) => (
              <div
                className={`logic-builder-draft-row${row.active ? " is-active" : ""}`}
                key={row.draft.draftId}
                role="menuitem"
              >
                <button className="logic-builder-draft-row-open" onClick={() => handlersRef.current.loadDraft(row.draft)} type="button">
                  <span className="logic-builder-draft-row-main">
                    <strong>{row.title}</strong>
                    <small>{row.updatedMeta}</small>
                  </span>
                </button>
                <span className="logic-builder-draft-row-meta">
                  <Tag minimal intent={row.statusIntent}>{row.statusLabel}</Tag>
                  <Tag minimal>{row.problemCount}</Tag>
                  <Button
                    aria-label={labels.deleteDraft}
                    icon="trash"
                    intent={Intent.DANGER}
                    minimal
                    small
                    title={labels.deleteDraft}
                    onClick={() => handlersRef.current.requestDeleteDraft({ draftId: row.draft.draftId, title: row.title })}
                  />
                </span>
              </div>
            )) : null}
            {!draftMenuError && !draftMenuLoading && !draftMenuRows.length ? (
              <div className="logic-builder-draft-menu-empty">{labels.noDrafts}</div>
            ) : null}
          </div>
        ) : null}
      </div>
      <Button
        className="logic-builder-save-action"
        icon="floppy-disk"
        loading={draftSaveLoading}
        outlined
        rightIcon="caret-down"
        onClick={() => { void handlersRef.current.saveDraft(); }}
      >
        {saveFlash ? labels.saved : labels.save}
      </Button>
      <Button
        className="logic-builder-publish-action"
        intent={Intent.PRIMARY}
        loading={draftPublishLoading}
        rightIcon="caret-down"
        onClick={() => handlersRef.current.openPublishConfig()}
      >
        {labels.publish}
      </Button>
      {publishMessage ? (
        <Tag className="logic-builder-publish-message" minimal intent={publishMessage.intent}>
          {publishMessage.text}
        </Tag>
      ) : null}
      <Button icon="people" minimal>{labels.share}</Button>
      <Button icon="properties" minimal />
    </div>
  ), [
    draftMenuError,
    draftMenuLoading,
    draftMenuOpen,
    draftMenuRows,
    draftPublishLoading,
    draftSaveLoading,
    labels,
    publishMessage,
    saveFlash
  ]);
  useProductContextActions(contextActions);
}

function truncateBreadcrumbLabel(value: string, maxLength = 10) {
  const characters = Array.from(value.trim());
  return characters.length > maxLength ? `${characters.slice(0, maxLength).join("")}...` : value;
}

function draftStatusIntent(status: LogicDraftStatus): Intent {
  if (status === "publish_ready") return Intent.SUCCESS;
  if (status === "validated") return Intent.PRIMARY;
  return Intent.WARNING;
}

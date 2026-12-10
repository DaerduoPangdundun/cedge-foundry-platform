import { projectDisplayName } from "../../shared/project-records";
import {
  Button,
  Callout,
  HTMLTable,
  Icon,
  InputGroup,
  Intent,
  Tag
} from "@blueprintjs/core";
import { useState, type ReactNode } from "react";
import {
  useProductContextActions,
  useProductContextCrumb,
  useProductContextMenu
} from "../../components/layout/ProductContextActions";
import { EmptyState } from "../../components/common";
import type { I18nApi, MessageKey } from "../../i18n";
import { useI18n } from "../../i18n/context";
import type {
  FileExplorerRecord,
  LogicDraftRecord,
  LogicFunctionDefinition,
  LogicFunctionRunRecord,
  PlatformAuthSessionResponse,
  PlatformProjectResourceRecord,
  Selection
} from "../../shared/types";
import { statusIntent } from "../../shared/utils";
import { modeLabel } from "./builder/logic-run-utils";
import { formatDate, logicDisplayText } from "./shared/logic-format";

const RUNTIME_LOGIC_RESOURCE_TYPE = "runtime-logic";

export type LogicFunctionView = "recents" | "favorites" | "all";

export type CreateLogicDialogState = {
  fileName: string;
  mode: "create" | "chooseLocation";
  submitting: boolean;
};

export type LogicHomeRow =
  | { kind: "function"; id: string; updatedAt: string; definition: LogicFunctionDefinition }
  | { kind: "draft"; id: string; updatedAt: string; draft: LogicDraftRecord };

const logicFunctionViews: Array<{ id: LogicFunctionView; labelKey: MessageKey }> = [
  { id: "recents", labelKey: "logic.viewRecents" },
  { id: "favorites", labelKey: "logic.viewFavorites" },
  { id: "all", labelKey: "logic.viewAll" }
];

export function AipLogicHomeContextActions({
  createLabel,
  search,
  searchPlaceholder,
  onCreate,
  onSearchChange
}: {
  createLabel: string;
  search: string;
  searchPlaceholder: string;
  onCreate: () => void;
  onSearchChange: (value: string) => void;
}) {
  return (
    <div className="aip-logic-context-actions">
      <div className="aip-logic-context-primary">
        <InputGroup
          className="aip-logic-context-search"
          leftIcon="search"
          placeholder={searchPlaceholder}
          rightElement={search ? <Button icon="cross" minimal onClick={() => onSearchChange("")} /> : undefined}
          value={search}
          onChange={(event) => onSearchChange(event.currentTarget.value)}
        />
        <Button icon="plus" intent={Intent.SUCCESS} onClick={onCreate}>
          {createLabel}
        </Button>
      </div>
    </div>
  );
}

export function AipLogicHomeView({
  actions,
  actorDisplayNames,
  createDialog,
  createDialogFileNameSuggestions,
  currentProjectDisplayPath,
  currentProjectId,
  displayedLogicRows,
  displayedNotice,
  emptyLogicDescription,
  emptyLogicTitle,
  functionView,
  loadingProjectLogic,
  noticeIntent,
  projectContext,
  runs,
  onCloseCreateDialog,
  onCreateLogic,
  onFunctionViewChange,
  onOpenFunction,
  onOpenLogicDraft,
  onSubmitCreateDialog,
  onUpdateCreateDialog
}: {
  actions: ReactNode;
  actorDisplayNames: Map<string, string>;
  createDialog: CreateLogicDialogState | null;
  createDialogFileNameSuggestions: readonly string[];
  currentProjectDisplayPath: string;
  currentProjectId: string | null;
  displayedLogicRows: readonly LogicHomeRow[];
  displayedNotice: string | null;
  emptyLogicDescription: string;
  emptyLogicTitle: string;
  functionView: LogicFunctionView;
  loadingProjectLogic: boolean;
  noticeIntent?: Intent;
  projectContext: FileExplorerRecord | null;
  runs: readonly LogicFunctionRunRecord[];
  onCloseCreateDialog: () => void;
  onCreateLogic: () => void;
  onFunctionViewChange: (view: LogicFunctionView) => void;
  onOpenFunction: (definition: LogicFunctionDefinition) => void;
  onOpenLogicDraft: (draft: LogicDraftRecord) => void;
  onSubmitCreateDialog: () => void;
  onUpdateCreateDialog: (patch: Partial<CreateLogicDialogState>) => void;
}) {
  const i18n = useI18n();
  return (
    <div className="aip-logic-page">
      <AipLogicHomeProductContext actions={actions} />
      {createDialog ? (
        <CreateLogicProjectDialog
          fileName={createDialog.fileName}
          fileNameSuggestions={createDialogFileNameSuggestions}
          mode={createDialog.mode}
          projectName={projectDisplayName(projectContext, i18n.t("logic.createDialogNoProject"))}
          submitting={createDialog.submitting}
          onClose={onCloseCreateDialog}
          onFileNameChange={(fileName) => onUpdateCreateDialog({ fileName })}
          onSubmit={onSubmitCreateDialog}
        />
      ) : null}
      <main className="aip-logic-canvas">
        <section className="aip-logic-hero" aria-labelledby="aip-logic-hero-title">
          <div className="aip-logic-hero__inner">
            <div className="aip-logic-hero__copy">
              <h1 id="aip-logic-hero-title">{i18n.t("logic.heroTitle")}</h1>
              <p>{i18n.t("logic.heroDescription")}</p>
            </div>
            <div className="aip-logic-hero__art" aria-hidden="true">
              <svg className="aip-logic-hero__svg" viewBox="35 36 470 190" role="presentation">
                <path className="aip-logic-hero__grid" d="M48 210h420M48 150h420M48 90h420M110 36v190M230 36v190M350 36v190M468 36v190" />
                <g className="aip-logic-hero__tile aip-logic-hero__tile--blue">
                  <rect className="aip-logic-hero__shape" x="78" y="118" width="96" height="96" />
                </g>
                <g className="aip-logic-hero__tile aip-logic-hero__tile--teal">
                  <rect className="aip-logic-hero__shape" x="246" y="62" width="154" height="94" />
                </g>
                <g className="aip-logic-hero__tile aip-logic-hero__tile--gray">
                  <circle className="aip-logic-hero__shape" cx="404" cy="190" r="48" />
                </g>
                <path className="aip-logic-hero__flow" d="M62 178c54-82 107-98 160-48c62 60 122 51 182-27c25-32 53-48 86-50" />
              </svg>
            </div>
          </div>
        </section>
        <div className="aip-logic-content">
          {displayedNotice ? (
            <Callout className="aip-logic-notice" intent={noticeIntent}>
              {displayedNotice}
            </Callout>
          ) : null}
          <section className="aip-logic-list-section">
            <div className="aip-logic-section-heading">
              <div className="aip-logic-view-title">
                <strong>{i18n.t("logic.viewProjectLogic")}</strong>
                <div className="aip-logic-view-tabs" role="tablist" aria-label={i18n.t("logic.viewProjectLogic")}>
                  {logicFunctionViews.map((view) => (
                    <button
                      aria-selected={functionView === view.id}
                      className={functionView === view.id ? "is-active" : ""}
                      key={view.id}
                      onClick={() => onFunctionViewChange(view.id)}
                      role="tab"
                      type="button"
                    >
                      {i18n.t(view.labelKey)}
                    </button>
                  ))}
                </div>
                <div className="aip-logic-project-context">
                  <span>{i18n.t("logic.currentProject")}</span>
                  <strong>{projectDisplayName(projectContext, i18n.t("logic.createDialogNoProject"))}</strong>
                </div>
              </div>
              <Tag minimal>
                {i18n.t("logic.logicItemCount", { count: i18n.number(displayedLogicRows.length) })}
              </Tag>
            </div>
            <div className={`aip-logic-table-card${displayedLogicRows.length ? "" : " is-empty"}`}>
              {displayedLogicRows.length ? (
                <HTMLTable compact interactive className="aip-logic-function-table">
                  <thead>
                    <tr>
                      <th>{i18n.t("logic.tableLogicFile")}</th>
                      <th>{i18n.t("logic.tableCreator")}</th>
                      <th>{i18n.t("logic.tableLastEditedBy")}</th>
                      <th>{i18n.t("logic.tableLastViewed")}</th>
                      <th>{i18n.t("table.status")}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {displayedLogicRows.map((row) => (
                      <tr
                        key={`${row.kind}:${row.id}`}
                        onClick={() => row.kind === "function"
                          ? onOpenFunction(row.definition)
                          : onOpenLogicDraft(row.draft)}
                      >
                        <td>
                          <div className="aip-logic-file-cell">
                            <Icon icon={row.kind === "function" ? "function" : "document"} />
                            <span>
                              <strong>{logicHomeRowTitle(row, i18n)}</strong>
                              <small>
                                {logicHomeRowPath(
                                  row,
                                  currentProjectDisplayPath,
                                  currentProjectId,
                                  i18n.t("logic.title")
                                )}
                              </small>
                            </span>
                          </div>
                        </td>
                        <td>{logicHomeRowOwner(row, actorDisplayNames)}</td>
                        <td>{logicHomeRowOwner(row, actorDisplayNames)}</td>
                        <td>{logicHomeRowDate(row, runs)}</td>
                        <td>
                          <div className="aip-logic-status-cell">
                            <Tag minimal intent={statusIntent(logicHomeRowStatus(row))}>
                              {i18n.status(logicHomeRowStatus(row))}
                            </Tag>
                            {row.kind === "function" ? (
                              <Tag minimal>{i18n.status(modeLabel(row.definition.execution.defaultMode))}</Tag>
                            ) : (
                              <Tag minimal>
                                {i18n.t("logic.draftProblemCount", {
                                  count: i18n.number(row.draft.validationProblems.length)
                                })}
                              </Tag>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </HTMLTable>
              ) : (
                <div className="aip-logic-empty-state">
                  <EmptyState
                    title={loadingProjectLogic ? i18n.t("common.loading") : emptyLogicTitle}
                    description={loadingProjectLogic
                      ? i18n.t("logic.projectLogicLoading")
                      : emptyLogicDescription}
                  />
                  {!loadingProjectLogic ? (
                    <Button icon="plus" intent={Intent.PRIMARY} onClick={onCreateLogic}>
                      {i18n.t("logic.createNew")}
                    </Button>
                  ) : null}
                </div>
              )}
            </div>
          </section>
        </div>
      </main>
    </div>
  );
}

function AipLogicHomeProductContext({ actions }: { actions: ReactNode }) {
  useProductContextCrumb(null);
  useProductContextMenu(false);
  useProductContextActions(actions);
  return null;
}

export function CreateLogicProjectDialog({
  fileName,
  fileNameSuggestions = [],
  mode = "create",
  projectName,
  submitting,
  onClose,
  onFileNameChange,
  onSubmit
}: {
  fileName: string;
  fileNameSuggestions?: readonly string[];
  mode?: "create" | "chooseLocation";
  projectName: string;
  submitting: boolean;
  onClose: () => void;
  onFileNameChange: (value: string) => void;
  onSubmit: () => void;
}) {
  const i18n = useI18n();
  const nameInvalid = !fileName.trim();
  const [locationMenuOpen, setLocationMenuOpen] = useState(false);
  const [suggestionsOpen, setSuggestionsOpen] = useState(false);
  const choosingLocation = mode === "chooseLocation";
  const title = choosingLocation
    ? i18n.t("logic.createDialogChooseLocationTitle")
    : i18n.t("logic.createDialogTitle");
  const locationLabel = choosingLocation
    ? i18n.t("logic.createDialogLocationLabel")
    : i18n.t("logic.createDialogLocation");
  const submitLabel = choosingLocation
    ? i18n.t("logic.createDialogSaveButton")
    : i18n.t("logic.createDialogCreateButton");
  const suggestionNeedle = fileName.trim().toLowerCase();
  const visibleSuggestions = choosingLocation && suggestionsOpen && suggestionNeedle
    ? fileNameSuggestions
      .filter((suggestion) => suggestion.toLowerCase().includes(suggestionNeedle))
      .filter((suggestion) => suggestion !== fileName)
      .slice(0, 6)
    : [];

  return (
    <div className="aip-logic-create-modal" role="presentation">
      <form
        aria-label={title}
        className="aip-logic-create-dialog"
        onSubmit={(event) => {
          event.preventDefault();
          onSubmit();
        }}
      >
        <header className="aip-logic-create-dialog__header">
          <strong>{title}</strong>
          <Button
            aria-label={i18n.t("common.close")}
            disabled={submitting}
            icon="cross"
            minimal
            small
            onClick={onClose}
            type="button"
          />
        </header>
        <div className="aip-logic-create-dialog__body">
          <label className="aip-logic-create-field aip-logic-create-name-field">
            <span>{i18n.t("logic.createDialogFileName")}</span>
            <div className="aip-logic-create-name-input">
              <InputGroup
                autoFocus
                disabled={submitting}
                intent={nameInvalid ? Intent.DANGER : undefined}
                leftIcon="function"
                placeholder={i18n.t("logic.createDialogFileNamePlaceholder")}
                value={fileName}
                onBlur={() => window.setTimeout(() => setSuggestionsOpen(false), 120)}
                onChange={(event) => {
                  onFileNameChange(event.currentTarget.value);
                  setSuggestionsOpen(true);
                }}
                onFocus={() => setSuggestionsOpen(true)}
              />
              {visibleSuggestions.length ? (
                <div className="aip-logic-create-name-suggestions" role="listbox">
                  {visibleSuggestions.map((suggestion) => (
                    <button
                      key={suggestion}
                      role="option"
                      type="button"
                      onMouseDown={(event) => event.preventDefault()}
                      onClick={() => {
                        onFileNameChange(suggestion);
                        setSuggestionsOpen(false);
                      }}
                    >
                      {suggestion}
                    </button>
                  ))}
                </div>
              ) : null}
            </div>
            {nameInvalid ? (
              <small className="aip-logic-create-error">
                <Icon icon="error" size={12} />
                {i18n.t("logic.createDialogNameRequired")}
              </small>
            ) : null}
          </label>
          <label className="aip-logic-create-field">
            <span>{locationLabel}</span>
            <div className="aip-logic-create-location">
              <div className={choosingLocation ? "aip-logic-create-location-row" : undefined}>
                <button
                  aria-expanded={locationMenuOpen}
                  className={choosingLocation
                    ? "aip-logic-create-project aip-logic-create-project--compact"
                    : "aip-logic-create-project"}
                  disabled={submitting}
                  type="button"
                  onClick={() => setLocationMenuOpen((current) => !current)}
                >
                  <Icon icon="folder-close" size={13} />
                  <span>
                    <strong>{projectName}</strong>
                    <small>{i18n.t("logic.createDialogProjectHelp")}</small>
                  </span>
                  {!choosingLocation ? <Icon icon="caret-down" size={13} /> : null}
                </button>
                {choosingLocation ? (
                  <>
                    <Button
                      disabled={submitting}
                      small
                      type="button"
                      onClick={() => setLocationMenuOpen(true)}
                    >
                      {i18n.t("logic.createDialogBrowseButton")}
                    </Button>
                    <Button
                      aria-label={i18n.t("logic.createDialogLocationMenu")}
                      disabled={submitting}
                      icon="caret-down"
                      small
                      type="button"
                      onClick={() => setLocationMenuOpen((current) => !current)}
                    />
                  </>
                ) : null}
              </div>
              {locationMenuOpen ? (
                <div className="aip-logic-create-location-menu" role="menu">
                  <button
                    className="is-selected"
                    role="menuitem"
                    type="button"
                    onClick={() => setLocationMenuOpen(false)}
                  >
                    <Icon icon="tick-circle" />
                    <span>
                      <strong>{projectName}</strong>
                      <small>{i18n.t("logic.createDialogCurrentProject")}</small>
                    </span>
                  </button>
                  <div>
                    <Icon icon="folder-open" />
                    <span>
                      <strong>{i18n.t("logic.title")}</strong>
                      <small>{i18n.t("logic.createDialogFolderHint")}</small>
                    </span>
                  </div>
                  <div>
                    <Icon icon="function" />
                    <span>
                      <strong>{i18n.t("logic.createDialogResourceType")}</strong>
                      <small>{i18n.t("logic.createDialogResourceTypeHint")}</small>
                    </span>
                  </div>
                </div>
              ) : null}
            </div>
          </label>
        </div>
        <footer className="aip-logic-create-dialog__footer">
          <Button disabled={submitting} onClick={onClose} type="button">
            {i18n.t("common.cancel")}
          </Button>
          <Button
            disabled={nameInvalid || submitting}
            intent={Intent.SUCCESS}
            loading={submitting}
            type="submit"
          >
            {submitLabel}
          </Button>
        </footer>
      </form>
    </div>
  );
}

export function projectDisplayPath(
  project: FileExplorerRecord | null,
  projectIdHint: string | null
): string {
  const segments = [project?.name]
    .map((segment) => segment?.trim())
    .filter((segment): segment is string => Boolean(segment));
  return segments.length ? segments.join(" / ") : projectIdHint ?? "Project";
}

export function visibleLogicHomeRows(
  rows: readonly LogicHomeRow[],
  view: LogicFunctionView
): LogicHomeRow[] {
  const sorted = [...rows].sort((left, right) => right.updatedAt.localeCompare(left.updatedAt));
  if (view === "favorites") {
    return sorted.filter((row) => logicHomeRowTags(row).some((tag) => isFavoriteTag(tag)));
  }
  if (view === "recents") return sorted.slice(0, 8);
  return sorted;
}

export function filterLogicDrafts(
  drafts: readonly LogicDraftRecord[],
  query: string,
  i18n: I18nApi
): LogicDraftRecord[] {
  const normalized = query.trim().toLowerCase();
  if (!normalized) return [...drafts];
  return drafts.filter((draft) => [
    draft.draftId,
    draft.resourceId,
    draft.projectId,
    logicDisplayText(draft.title, i18n, draft.draftId),
    logicDisplayText(draft.definition.description, i18n, ""),
    draft.definition.tags.join(" ")
  ].some((value) => String(value ?? "").toLowerCase().includes(normalized)));
}

function isFavoriteTag(tag: string): boolean {
  return ["favorite", "favourite", "pinned"].includes(tag.toLowerCase());
}

function logicHomeRowTags(row: LogicHomeRow): string[] {
  return row.kind === "function" ? row.definition.tags : row.draft.definition.tags;
}

function logicHomeRowTitle(row: LogicHomeRow, i18n: I18nApi): string {
  return row.kind === "function"
    ? logicDisplayText(row.definition.title, i18n, row.definition.id)
    : logicDisplayText(row.draft.title, i18n, row.draft.draftId);
}

function logicHomeRowPath(
  row: LogicHomeRow,
  currentProjectDisplayPath: string,
  currentProjectId: string | null,
  logicFolderName: string
): string {
  const projectId = row.kind === "function"
    ? row.definition.projectBinding?.projectId ?? currentProjectId
    : row.draft.projectId ?? currentProjectId;
  const projectLabel = projectId && projectId !== currentProjectId
    ? projectId
    : currentProjectDisplayPath;
  return `${projectLabel} / ${logicFolderName}`;
}

function logicHomeRowOwner(row: LogicHomeRow, actorDisplayNames: Map<string, string>): string {
  const actor = row.kind === "function" ? logicOwner(row.definition) : logicDraftOwner(row.draft);
  return displayActor(actor, actorDisplayNames);
}

function logicHomeRowDate(
  row: LogicHomeRow,
  runs: readonly LogicFunctionRunRecord[]
): string {
  return row.kind === "function"
    ? lastViewedLabel(row.definition, runs)
    : formatDate(row.draft.updatedAt);
}

function logicHomeRowStatus(row: LogicHomeRow): string {
  return row.kind === "function" ? row.definition.status : row.draft.status;
}

function logicOwner(definition: LogicFunctionDefinition): string {
  return definition.tags.find((tag) => tag.startsWith("owner:"))
    ?.slice("owner:".length)
    .trim() || "Platform Runtime";
}

function logicDraftOwner(draft: LogicDraftRecord): string {
  return draft.createdBy || "Platform Runtime";
}

export function logicActorDisplayNames(
  authSession: PlatformAuthSessionResponse | null,
  projectContext: FileExplorerRecord | null
): Map<string, string> {
  const names = new Map<string, string>();
  const currentUserId = textRecordValue(authSession?.user?.userId);
  const currentDisplayName = textRecordValue(authSession?.user?.displayName)
    ?? textRecordValue(authSession?.user?.username);
  if (currentUserId && currentDisplayName) names.set(currentUserId, currentDisplayName);
  const principal = recordValue(authSession?.principal);
  const principalId = textRecordValue(principal?.id);
  const principalName = textRecordValue(principal?.displayName);
  if (principalId && principalName) names.set(principalId, principalName);

  const project = recordValue(projectContext?.payload);
  const members = Array.isArray(project?.members) ? project.members : [];
  for (const memberValue of members) {
    const member = recordValue(memberValue);
    const memberPrincipalId = textRecordValue(member?.principalId);
    const displayName = textRecordValue(member?.displayName);
    if (memberPrincipalId && displayName) names.set(memberPrincipalId, displayName);
  }
  return names;
}

function displayActor(actor: string, actorDisplayNames: Map<string, string>): string {
  const value = actor.trim();
  if (!value) return "Platform Runtime";
  return actorDisplayNames.get(value) ?? compactActorId(value);
}

function compactActorId(actor: string): string {
  if (actor.length <= 24) return actor;
  if (/^user_[0-9a-f-]{16,}$/i.test(actor)) {
    return `${actor.slice(0, 13)}...${actor.slice(-6)}`;
  }
  return `${actor.slice(0, 18)}...${actor.slice(-6)}`;
}

export function runtimeLogicProjectResourceFromSelection(
  selection: Selection,
  currentProjectId: string | null
): PlatformProjectResourceRecord | null {
  if (!currentProjectId || !selection) return null;
  if (selection.type !== "projectNewResource" && selection.type !== "projectRepository") return null;
  const payload = recordValue(selection.payload);
  if (!payload) return null;
  const resource = projectResourceRecord(payload.resource) ?? projectResourceRecord(payload);
  if (!resource) return null;
  if (
    resource.projectId !== currentProjectId
    || resource.resourceType !== RUNTIME_LOGIC_RESOURCE_TYPE
  ) {
    return null;
  }
  return resource;
}

export function runtimeLogicCreateIntentFromSelection(
  selection: Selection,
  currentProjectId: string | null
): {
  key: string;
  suggestedFileName: string | null;
  mode: "create" | "chooseLocation";
} | null {
  if (!currentProjectId || !selection || selection.type !== "projectNewResource") return null;
  const payload = recordValue(selection.payload);
  if (!payload) return null;
  if (projectResourceRecord(payload.resource) ?? projectResourceRecord(payload)) return null;
  if (textRecordValue(payload.projectId) !== currentProjectId) return null;
  if (textRecordValue(payload.resourceType) !== RUNTIME_LOGIC_RESOURCE_TYPE) return null;
  const source = textRecordValue(payload.source);
  return {
    key: `${currentProjectId}:${selection.id}:${source ?? "create-runtime-logic"}`,
    mode: source === "globalSearchAipLogicApp" ? "chooseLocation" : "create",
    suggestedFileName: textRecordValue(payload.suggestedFileName)
  };
}

function projectResourceRecord(value: unknown): PlatformProjectResourceRecord | null {
  const record = recordValue(value);
  if (!record) return null;
  if (
    typeof record.resourceId !== "string"
    || typeof record.projectId !== "string"
    || typeof record.resourceType !== "string"
    || typeof record.name !== "string"
  ) {
    return null;
  }
  return record as unknown as PlatformProjectResourceRecord;
}

function recordValue(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown>
    : null;
}

function textRecordValue(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

function lastViewedLabel(
  definition: LogicFunctionDefinition,
  runs: readonly LogicFunctionRunRecord[]
): string {
  const latestRun = runs.find((run) => run.functionId === definition.id);
  return formatDate(latestRun?.startedAt ?? definition.updatedAt);
}

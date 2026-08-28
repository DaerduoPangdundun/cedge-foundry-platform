import {
  Button,
  Callout,
  Checkbox,
  Icon,
  InputGroup,
  Intent,
  ProgressBar,
  Spinner,
  Tag,
  type IconName
} from "@blueprintjs/core";
import { useMemo } from "react";
import "./KnowledgeBuildPanel.css";

export type KnowledgeBuildFileSupport = "ready" | "ocr" | "unsupported";
export type KnowledgeBuildStatusKind = "queued" | "running" | "completed" | "failed";
export type KnowledgeBuildSelectionMode = "multiple" | "none";
export type KnowledgeBuildTagIntent = "none" | "primary" | "success" | "warning" | "danger";

export interface KnowledgeBuildFileItem {
  id: string;
  name: string;
  meta: string;
  icon: IconName;
  support: KnowledgeBuildFileSupport;
  supportLabel: string;
  statusIntent?: KnowledgeBuildTagIntent;
  disabled?: boolean;
  searchText?: string;
}

export interface KnowledgeBuildResourceGroup {
  id: string;
  name: string;
  icon: IconName;
  items: KnowledgeBuildFileItem[];
  error?: string | null;
  loading?: boolean;
  fileCountLabel?: string;
  action?: KnowledgeBuildFileAction;
}

export type KnowledgeBuildStatus =
  | {
      kind: "muted";
      title: string;
      detail?: string;
    }
  | {
      kind: "ready";
      title: string;
      label: string;
      summary: string;
      tags?: string[];
    }
  | {
      kind: "job";
      status: KnowledgeBuildStatusKind;
      title: string;
      label: string;
      summary: string;
      progress: number;
      running?: boolean;
      error?: string | null;
    };

export interface KnowledgeBuildPanelCopy {
  searchPlaceholder: string;
  selectAll: string;
  clearSelection: string;
  loadingTitle: string;
  emptyTitle: string;
  noMatchesTitle: string;
  loadFailedTitle: string;
  resourceLoadFailedPrefix: string;
  build: string;
  building: string;
}

export interface KnowledgeBuildFileAction {
  text: string;
  helpText?: string;
  icon?: IconName;
  disabled?: boolean;
  loading?: boolean;
  onClick: () => void;
}

export interface KnowledgeBuildPanelProps {
  title: string;
  titleIcon?: IconName;
  metadataTags?: string[];
  groups: KnowledgeBuildResourceGroup[];
  loading?: boolean;
  error?: string | null;
  query: string;
  selectionMode?: KnowledgeBuildSelectionMode;
  selectedIds?: Set<string>;
  selectedSummary: string;
  helpText?: string;
  copy: KnowledgeBuildPanelCopy;
  status: KnowledgeBuildStatus;
  building?: boolean;
  buildDisabled?: boolean;
  actionIcon?: IconName;
  fileAction?: KnowledgeBuildFileAction;
  secondaryAction?: KnowledgeBuildFileAction;
  listAction?: KnowledgeBuildFileAction;
  onQueryChange: (query: string) => void;
  onSelectItem?: (itemId: string, selected: boolean) => void;
  onSelectAll?: (selected: boolean) => void;
  onBuild: () => void;
}

const EMPTY_SELECTED_IDS = new Set<string>();

export function KnowledgeBuildPanel({
  title,
  titleIcon = "folder-open",
  metadataTags = [],
  groups,
  loading = false,
  error,
  query,
  selectionMode = "multiple",
  selectedIds = EMPTY_SELECTED_IDS,
  selectedSummary,
  helpText,
  copy,
  status,
  building = false,
  buildDisabled = false,
  actionIcon = "database",
  fileAction,
  secondaryAction,
  listAction,
  onQueryChange,
  onSelectItem,
  onSelectAll,
  onBuild
}: KnowledgeBuildPanelProps) {
  const allItems = useMemo(() => groups.flatMap((group) => group.items), [groups]);
  const selectableItems = useMemo(() => selectionMode === "multiple"
    ? allItems.filter((item) => item.support === "ready" && !item.disabled)
    : [], [allItems, selectionMode]);
  const allSelectableSelected = selectableItems.length > 0
    && selectableItems.every((item) => selectedIds.has(item.id));
  const normalizedQuery = query.trim().toLowerCase();
  const visibleGroups = useMemo(() => groups.map((group) => {
    const visibleItems = group.items.filter((item) => {
      if (!normalizedQuery) return true;
      const haystack = [
        item.name,
        item.meta,
        item.searchText ?? "",
        group.name
      ].join(" ").toLowerCase();
      return haystack.includes(normalizedQuery);
    });
    return { ...group, items: visibleItems };
  }).filter((group) => group.items.length || group.error || group.loading), [groups, normalizedQuery]);

  return (
    <div className="agent-knowledge-build">
      <header className="agent-knowledge-build__heading">
        <span>
          <Icon icon={titleIcon} />
          <strong>{title}</strong>
        </span>
        {metadataTags.length || (allItems.length && (fileAction || secondaryAction)) ? (
          <span>
            {metadataTags.map((tag) => <Tag key={tag} minimal>{tag}</Tag>)}
            {allItems.length && fileAction ? (
              <Button
                disabled={fileAction.disabled}
                icon={fileAction.icon ?? "upload"}
                loading={fileAction.loading}
                minimal
                small
                text={fileAction.text}
                onClick={fileAction.onClick}
              />
            ) : null}
            {allItems.length && secondaryAction ? (
              <Button
                disabled={secondaryAction.disabled}
                icon={secondaryAction.icon ?? "trash"}
                loading={secondaryAction.loading}
                minimal
                small
                text={secondaryAction.text}
                onClick={secondaryAction.onClick}
              />
            ) : null}
          </span>
        ) : null}
      </header>
      <div className={`agent-knowledge-build__toolbar ${selectionMode === "none" ? "no-selection" : ""}`}>
        <InputGroup
          fill
          leftIcon="search"
          placeholder={copy.searchPlaceholder}
          value={query}
          onChange={(event) => onQueryChange(event.currentTarget.value)}
        />
        {selectionMode === "multiple" ? (
          <Button
            disabled={!selectableItems.length}
            icon={allSelectableSelected ? "selection" : "multi-select"}
            small
            text={allSelectableSelected ? copy.clearSelection : copy.selectAll}
            onClick={() => onSelectAll?.(!allSelectableSelected)}
          />
        ) : null}
      </div>
      <div className="agent-knowledge-build__summary">
        <strong>{selectedSummary}</strong>
        {helpText ? <small>{helpText}</small> : null}
      </div>
      {error ? (
        <Callout icon="warning-sign" intent={Intent.DANGER} title={copy.loadFailedTitle}>
          {error}
        </Callout>
      ) : null}
      <div className="agent-knowledge-build__file-list">
        {loading ? (
          <div className="agent-knowledge-build__empty">
            <Icon icon="refresh" />
            <strong>{copy.loadingTitle}</strong>
          </div>
        ) : visibleGroups.length ? (
          visibleGroups.map((group) => (
            <KnowledgeBuildResourceGroupView
              key={group.id}
              group={group}
              selectionMode={selectionMode}
              resourceLoadFailedPrefix={copy.resourceLoadFailedPrefix}
              selectedIds={selectedIds}
              onSelectItem={onSelectItem}
            />
          ))
        ) : (
          <div className="agent-knowledge-build__empty">
            <Icon icon="folder-close" />
            <strong>{allItems.length ? copy.noMatchesTitle : copy.emptyTitle}</strong>
            {!allItems.length && fileAction ? (
              <>
                <Button
                  disabled={fileAction.disabled}
                  icon={fileAction.icon ?? "upload"}
                  loading={fileAction.loading}
                  text={fileAction.text}
                  onClick={fileAction.onClick}
                />
                {fileAction.helpText ? <small>{fileAction.helpText}</small> : null}
              </>
            ) : null}
          </div>
        )}
        {listAction ? (
          <Button
            className="agent-knowledge-build__load-more"
            disabled={listAction.disabled}
            fill
            icon={listAction.icon ?? "chevron-down"}
            loading={listAction.loading}
            minimal
            small
            text={listAction.text}
            onClick={listAction.onClick}
          />
        ) : null}
      </div>
      <KnowledgeBuildStatusCard status={status} />
      <div className="agent-knowledge-build__action">
        <Button
          disabled={buildDisabled}
          fill
          icon={actionIcon}
          intent={Intent.PRIMARY}
          loading={building}
          text={building ? copy.building : copy.build}
          onClick={onBuild}
        />
      </div>
    </div>
  );
}

function KnowledgeBuildResourceGroupView({
  group,
  selectionMode,
  selectedIds,
  resourceLoadFailedPrefix,
  onSelectItem
}: {
  group: KnowledgeBuildResourceGroup;
  selectionMode: KnowledgeBuildSelectionMode;
  selectedIds: Set<string>;
  resourceLoadFailedPrefix: string;
  onSelectItem?: (itemId: string, selected: boolean) => void;
}) {
  const readyItems = selectionMode === "multiple"
    ? group.items.filter((item) => item.support === "ready" && !item.disabled)
    : [];
  const allSelected = readyItems.length > 0 && readyItems.every((item) => selectedIds.has(item.id));
  const someSelected = readyItems.some((item) => selectedIds.has(item.id));
  const flattenedItem = !group.error && !group.action && group.items.length === 1 && group.name.trim() === group.items[0]?.name.trim()
    ? group.items[0]
    : null;

  function setGroupSelected(selected: boolean): void {
    if (!onSelectItem) return;
    for (const item of readyItems) onSelectItem(item.id, selected);
  }

  if (flattenedItem) {
    return (
      <section className="agent-knowledge-build__resource flat">
        <div className="agent-knowledge-build__file-table">
          <KnowledgeBuildFileRow
            item={flattenedItem}
            selectionMode={selectionMode}
            selected={selectionMode === "multiple" && selectedIds.has(flattenedItem.id)}
            onSelectItem={onSelectItem}
          />
        </div>
      </section>
    );
  }

  return (
    <section className="agent-knowledge-build__resource">
      <header className={selectionMode === "none" ? "no-selection" : ""}>
        {selectionMode === "multiple" ? (
          <Checkbox
            checked={allSelected}
            disabled={!readyItems.length}
            indeterminate={someSelected && !allSelected}
            onChange={(event) => setGroupSelected(event.currentTarget.checked)}
          />
        ) : null}
        <Icon icon={group.icon} />
        <strong>{group.name}</strong>
        {group.fileCountLabel ? <Tag minimal>{group.fileCountLabel}</Tag> : null}
        {group.loading ? <Spinner size={14} /> : null}
        {group.action ? (
          <Button
            aria-label={group.action.text}
            disabled={group.action.disabled}
            icon={group.action.icon ?? "trash"}
            loading={group.action.loading}
            minimal
            small
            title={group.action.helpText}
            onClick={group.action.onClick}
          />
        ) : null}
      </header>
      {group.error ? (
        <Callout icon="warning-sign" intent={Intent.WARNING}>
          {resourceLoadFailedPrefix}: {group.error}
        </Callout>
      ) : null}
      <div className="agent-knowledge-build__file-table">
        {group.items.map((item) => (
          <KnowledgeBuildFileRow
            key={item.id}
            item={item}
            selectionMode={selectionMode}
            selected={selectionMode === "multiple" && selectedIds.has(item.id)}
            onSelectItem={onSelectItem}
          />
        ))}
      </div>
    </section>
  );
}

function KnowledgeBuildFileRow({
  item,
  selectionMode,
  selected,
  onSelectItem
}: {
  item: KnowledgeBuildFileItem;
  selectionMode: KnowledgeBuildSelectionMode;
  selected: boolean;
  onSelectItem?: (itemId: string, selected: boolean) => void;
}) {
  return (
    <div className={`agent-knowledge-build__file-row ${item.support} ${selectionMode === "none" ? "no-selection" : ""}`}>
      {selectionMode === "multiple" ? (
        <Checkbox
          checked={selected}
          disabled={item.support !== "ready" || item.disabled}
          onChange={(event) => onSelectItem?.(item.id, event.currentTarget.checked)}
        />
      ) : null}
      <Icon icon={item.icon} />
      <span>
        <strong>{item.name}</strong>
        <small>{item.meta}</small>
      </span>
      <Tag
        minimal
        intent={fileTagIntent(item)}
      >
        {item.supportLabel}
      </Tag>
    </div>
  );
}

export function KnowledgeBuildStatusCard({ status }: { status: KnowledgeBuildStatus }) {
  if (status.kind === "muted") {
    return (
      <div className="agent-knowledge-build__resource-card muted">
        <strong>{status.title}</strong>
        {status.detail ? <small>{status.detail}</small> : null}
      </div>
    );
  }
  if (status.kind === "ready") {
    return (
      <div className="agent-knowledge-build__status completed">
        <header>
          <span>
            <Icon icon="tick-circle" />
            <strong>{status.title}</strong>
          </span>
          <Tag minimal intent={Intent.SUCCESS}>{status.label}</Tag>
        </header>
        <ProgressBar intent={Intent.SUCCESS} value={1} />
        <small>{status.summary}</small>
        {status.tags?.length ? (
          <span>
            {status.tags.map((tag) => <Tag key={tag} minimal>{tag}</Tag>)}
          </span>
        ) : null}
      </div>
    );
  }
  const intent = statusIntent(status.status);
  return (
    <div className={`agent-knowledge-build__status ${status.status}`}>
      <header>
        <span>
          <Icon icon={status.status === "completed" ? "tick-circle" : status.status === "failed" ? "warning-sign" : "time"} />
          <strong>{status.title}</strong>
        </span>
        <Tag minimal intent={intent}>{status.label}</Tag>
      </header>
      <ProgressBar
        animate={status.running}
        intent={intent}
        stripes={status.running}
        value={status.progress}
      />
      <small>{status.summary}</small>
      {status.error ? <small>{status.error}</small> : null}
    </div>
  );
}

function statusIntent(status: KnowledgeBuildStatusKind): Intent {
  if (status === "completed") return Intent.SUCCESS;
  if (status === "failed") return Intent.DANGER;
  return Intent.PRIMARY;
}

function fileTagIntent(item: KnowledgeBuildFileItem): KnowledgeBuildTagIntent | Intent | undefined {
  if (item.statusIntent) return item.statusIntent === "none" ? undefined : item.statusIntent;
  if (item.support === "ready") return Intent.SUCCESS;
  if (item.support === "ocr") return Intent.WARNING;
  return undefined;
}

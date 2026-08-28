import { Button, Icon, InputGroup } from "@blueprintjs/core";
import { useState } from "react";
import type { SqlStudioWorkspaceResponse as SqlStudioWorkspace } from "#shared/sql-studio";
import { useI18n } from "../../../i18n/context";
import {
  SQL_STUDIO_PROJECT_PICKER_CURRENT_SPACE_ID,
  createSqlStudioProjectPickerItems,
  deriveSqlStudioProjectPickerView,
  selectSqlStudioProjectPickerItem,
  sqlStudioProjectPickerRootItemId,
  type SqlStudioProjectPickerItemKind,
  type SqlStudioProjectPickerNavId,
  type SqlStudioProjectPickerTypeId
} from "../model/sqlStudioProjectPicker";
import { CopyField } from "./SqlStudioCopyField";

function sqlStudioProjectPickerItemIcon(kind: SqlStudioProjectPickerItemKind): Parameters<typeof Icon>[0]["icon"] {
  if (kind === "project") return "folder-shared";
  if (kind === "dataset") return "panel-table";
  return "folder-close";
}

export function ProjectPickerDialog({
  workspace,
  onClose,
  onSelect
}: {
  workspace: SqlStudioWorkspace;
  onClose: () => void;
  onSelect: () => void;
}) {
  const i18n = useI18n();
  const [activeProjectNav, setActiveProjectNav] = useState<SqlStudioProjectPickerNavId>("recent");
  const [selectedProjectItemId, setSelectedProjectItemId] = useState(() => sqlStudioProjectPickerRootItemId(workspace));
  const [selectedTypeFilters, setSelectedTypeFilters] = useState<Set<SqlStudioProjectPickerTypeId>>(() => new Set());
  const [showAllTypeFilters, setShowAllTypeFilters] = useState(false);
  const [projectSearch, setProjectSearch] = useState("");
  const [tagPickerOpen, setTagPickerOpen] = useState(false);
  const [selectedTags, setSelectedTags] = useState<Set<string>>(() => new Set());
  const [spaceMenuOpen, setSpaceMenuOpen] = useState(false);
  const [activeSpaceId, setActiveSpaceId] = useState(SQL_STUDIO_PROJECT_PICKER_CURRENT_SPACE_ID);
  const projectSpaces = [
    { id: SQL_STUDIO_PROJECT_PICKER_CURRENT_SPACE_ID, label: workspace.project.name || workspace.project.id }
  ];
  const activeSpaceLabel = projectSpaces.find((space) => space.id === activeSpaceId)?.label ?? projectSpaces[0].label;
  const projectNavItems: Array<{ id: SqlStudioProjectPickerNavId; label: string; icon: Parameters<typeof Icon>[0]["icon"] }> = [
    { id: "recent", label: i18n.t("sqlStudio.projectPicker.recentFiles"), icon: "history" },
    { id: "favorites", label: i18n.t("sqlStudio.projectPicker.favorites"), icon: "star" },
    { id: "projects", label: i18n.t("sqlStudio.projectPicker.allProjects"), icon: "briefcase" },
    { id: "catalog", label: i18n.t("sqlStudio.projectPicker.dataCatalog"), icon: "panel-table" },
    { id: "objects", label: i18n.t("sqlStudio.projectPicker.objectDatasources"), icon: "cube" },
    { id: "shared", label: i18n.t("sqlStudio.projectPicker.sharedWithYou"), icon: "people" }
  ];
  const activeProjectNavLabel = activeProjectNav === "yours"
    ? i18n.t("sqlStudio.projectPicker.yourFiles")
    : (projectNavItems.find((item) => item.id === activeProjectNav)?.label ?? i18n.t("sqlStudio.projectPicker.recentFiles"));
  const projectTypeLabels: Record<SqlStudioProjectPickerTypeId, string> = {
    dataset: i18n.t("agentStudio.knowledgeSourceType.dataset"),
    folder: i18n.t("files.newResource.folder"),
    action: i18n.t("managerNav.actionTypes"),
    pipeline: i18n.t("section.pipeline.label"),
    aipLogic: i18n.t("section.aipLogic.label")
  };
  const allProjectItems = createSqlStudioProjectPickerItems(workspace);
  const projectPickerView = deriveSqlStudioProjectPickerView(allProjectItems, {
    spaceId: activeSpaceId,
    navId: activeProjectNav,
    query: projectSearch,
    typeIds: selectedTypeFilters,
    tags: selectedTags
  });
  const projectItems = projectPickerView.items;
  const selectedProjectItem = selectSqlStudioProjectPickerItem(projectItems, selectedProjectItemId);
  const selectedProjectCanOpen = Boolean(selectedProjectItem?.openable);
  const hasActiveProjectFilters = activeSpaceId !== SQL_STUDIO_PROJECT_PICKER_CURRENT_SPACE_ID
    || activeProjectNav !== "recent"
    || Boolean(projectSearch.trim())
    || selectedTypeFilters.size > 0
    || selectedTags.size > 0;
  const typeFilters = [
    { id: "dataset" as const, label: projectTypeLabels.dataset, icon: "th" as const, count: projectPickerView.typeCounts.dataset, width: 78 },
    { id: "folder" as const, label: projectTypeLabels.folder, icon: "folder-close" as const, count: projectPickerView.typeCounts.folder, width: 78 },
    { id: "action" as const, label: projectTypeLabels.action, icon: "document" as const, count: projectPickerView.typeCounts.action, width: 62 },
    { id: "pipeline" as const, label: projectTypeLabels.pipeline, icon: "series-configuration" as const, count: projectPickerView.typeCounts.pipeline, width: 34 },
    { id: "aipLogic" as const, label: projectTypeLabels.aipLogic, icon: "changes" as const, count: projectPickerView.typeCounts.aipLogic, width: 22 }
  ];
  const visibleTypeFilters = showAllTypeFilters ? typeFilters : typeFilters.slice(0, 3);
  const visibleTagOptions = projectPickerView.tagOptions;

  function toggleTypeFilter(id: SqlStudioProjectPickerTypeId) {
    setSelectedTypeFilters((current) => {
      const next = new Set(current);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  }

  function toggleTag(tag: string) {
    setSelectedTags((current) => {
      const next = new Set(current);
      if (next.has(tag)) {
        next.delete(tag);
      } else {
        next.add(tag);
      }
      return next;
    });
  }

  function clearProjectFilters() {
    setActiveSpaceId(SQL_STUDIO_PROJECT_PICKER_CURRENT_SPACE_ID);
    setActiveProjectNav("recent");
    setProjectSearch("");
    setSelectedTypeFilters(new Set());
    setSelectedTags(new Set());
    setSpaceMenuOpen(false);
    setTagPickerOpen(false);
  }

  return (
    <div className="sql-studio-dialog-backdrop" onMouseDown={(event) => {
      if (event.target === event.currentTarget) onClose();
    }}>
      <section aria-label={i18n.t("sqlStudio.projectPicker.title")} aria-modal="true" className="sql-studio-project-dialog" role="dialog">
        <header className="sql-studio-project-dialog-header">
          <strong>{i18n.t("sqlStudio.projectPicker.title")}</strong>
          <div className="sql-studio-project-dialog-nav">
            <Button aria-label={i18n.t("common.back")} disabled icon="arrow-left" minimal small />
            <Button aria-label={i18n.t("common.next")} disabled icon="arrow-right" minimal small />
          </div>
          <InputGroup
            leftIcon="search"
            placeholder={i18n.t("sqlStudio.projectPicker.searchFiles")}
            value={projectSearch}
            onChange={(event) => setProjectSearch(event.currentTarget.value)}
          />
          <Button aria-label={i18n.t("common.close")} icon="cross" minimal onClick={onClose} />
        </header>
        <main>
          <aside className="sql-studio-project-browser-sidebar">
            <button
              aria-expanded={spaceMenuOpen}
              aria-haspopup="menu"
              className="sql-studio-space-selector"
              type="button"
              onClick={() => setSpaceMenuOpen((open) => !open)}
            >
              <Icon icon="folder-open" />
              <span>{activeSpaceLabel}</span>
              <Icon icon="caret-down" />
            </button>
            {spaceMenuOpen ? (
              <div className="sql-studio-space-menu" role="menu" aria-label={i18n.t("sqlStudio.projectPicker.selectSpace")}>
                {projectSpaces.map((space) => (
                  <button
                    className={activeSpaceId === space.id ? "is-active" : ""}
                    key={space.id}
                    role="menuitem"
                    type="button"
                    onClick={() => {
                      setActiveSpaceId(space.id);
                      setSpaceMenuOpen(false);
                    }}
                  >
                    <Icon icon={activeSpaceId === space.id ? "tick" : "blank"} />
                    <span>{space.label}</span>
                  </button>
                ))}
              </div>
            ) : null}
            <div className="sql-studio-project-nav-group">
              {projectNavItems.map((item) => (
                <button
                  aria-pressed={activeProjectNav === item.id}
                  className={activeProjectNav === item.id ? "is-active" : ""}
                  key={item.id}
                  type="button"
                  onClick={() => setActiveProjectNav(item.id)}
                >
                  <Icon icon={item.icon} />
                  {item.label}
                </button>
              ))}
            </div>
            <div className="sql-studio-project-nav-group sql-studio-project-nav-user">
              <button
                aria-pressed={activeProjectNav === "yours"}
                className={activeProjectNav === "yours" ? "is-active" : ""}
                type="button"
                onClick={() => setActiveProjectNav("yours")}
              >
                <Icon icon="user" />
                {i18n.t("sqlStudio.projectPicker.yourFiles")}
              </button>
            </div>
            <div className="sql-studio-project-filter-group">
              <strong>{i18n.t("sqlStudio.projectPicker.type")}</strong>
              <>
                  {visibleTypeFilters.map((filter) => (
                    <label className={`sql-studio-project-type-filter${selectedTypeFilters.has(filter.id) ? " is-active" : ""}`} key={filter.id}>
                      <input checked={selectedTypeFilters.has(filter.id)} type="checkbox" onChange={() => toggleTypeFilter(filter.id)} />
                      <Icon icon={filter.icon} />
                      <span>{filter.label}</span>
                      <small>{filter.count}</small>
                      <b aria-hidden="true"><i style={{ width: `${filter.width}%` }} /></b>
                    </label>
                  ))}
                  <button
                    aria-expanded={showAllTypeFilters}
                    className="sql-studio-project-show-more"
                    type="button"
                    onClick={() => setShowAllTypeFilters((current) => !current)}
                  >
                    {i18n.t(showAllTypeFilters ? "sqlStudio.projectPicker.showLess" : "sqlStudio.projectPicker.showMore")}
                  </button>
              </>
            </div>
            <div className="sql-studio-project-tags">
              <strong>{i18n.t("sqlStudio.projectPicker.tags")}</strong>
              <button
                aria-expanded={tagPickerOpen}
                className={selectedTags.size ? "is-active" : ""}
                type="button"
                onClick={() => setTagPickerOpen((open) => !open)}
              >
                <Icon icon="tag" />
                <span>{selectedTags.size ? Array.from(selectedTags).join(", ") : i18n.t("sqlStudio.projectPicker.searchTags")}</span>
                <Icon icon={tagPickerOpen ? "caret-up" : "caret-down"} />
              </button>
              {tagPickerOpen ? (
                <div className="sql-studio-project-tag-options">
                  {visibleTagOptions.map((tag) => (
                    <button
                      aria-pressed={selectedTags.has(tag)}
                      className={selectedTags.has(tag) ? "is-active" : ""}
                      key={tag}
                      type="button"
                      onClick={() => toggleTag(tag)}
                    >
                      {tag}
                    </button>
                  ))}
                </div>
              ) : null}
            </div>
          </aside>
          <div className="sql-studio-project-browser-main">
            <div className="sql-studio-project-list-toolbar">
              <span>{i18n.t("sqlStudio.projectPicker.all")} <Icon icon="chevron-right" /> {activeProjectNavLabel}</span>
              <div>
                {hasActiveProjectFilters ? (
                  <button className="sql-studio-project-clear-filters" type="button" onClick={clearProjectFilters}>
                    {i18n.t("sqlStudio.projectPicker.clearFilters")}
                  </button>
                ) : null}
              </div>
            </div>
            <div className="sql-studio-project-list">
                {projectItems.length ? projectItems.map((item) => (
                  <button
                    aria-pressed={selectedProjectItem?.id === item.id}
                    className={selectedProjectItem?.id === item.id ? "is-selected" : ""}
                    key={item.id}
                    type="button"
                    onClick={() => setSelectedProjectItemId(item.id)}
                    onDoubleClick={item.openable ? onSelect : undefined}
                  >
                    <Icon icon={sqlStudioProjectPickerItemIcon(item.kind)} />
                    <span>{item.name}</span>
                    <small>{item.path}</small>
                    {item.openable ? <span className="sql-studio-project-row-action">{i18n.t("sqlStudio.projectPicker.open")}</span> : <Icon icon="chevron-right" />}
                  </button>
                )) : (
                  <div className="sql-studio-project-list-empty">
                    <Icon icon="search" size={28} />
                    <span>{i18n.t("sqlStudio.projectPicker.noMatchingFiles")}</span>
                    {hasActiveProjectFilters ? (
                      <button type="button" onClick={clearProjectFilters}>{i18n.t("sqlStudio.projectPicker.clearFilters")}</button>
                    ) : null}
                  </div>
                )}
            </div>
          </div>
          <aside className="sql-studio-project-details">
            {!selectedProjectItem ? null : (
              <>
                <h3><Icon icon={sqlStudioProjectPickerItemIcon(selectedProjectItem.kind)} /> {selectedProjectItem.name}</h3>
                <p>{i18n.t("sqlStudio.projectPicker.noDescription")}</p>
                <dl>
                  {selectedProjectItem.updatedAt ? <><dt>{i18n.t("sqlStudio.projectPicker.updated")}</dt><dd>{selectedProjectItem.updatedAt}</dd></> : null}
                  <dt>{i18n.t("sqlStudio.projectPicker.location")}</dt>
                  <dd>
                    {selectedProjectItem.path}
                    <CopyField className="sql-studio-project-copy-link" displayValue={i18n.t("common.copy")} value={selectedProjectItem.path} />
                  </dd>
                  <dt>{i18n.t("sqlStudio.projectPicker.type")}</dt><dd>{projectTypeLabels[selectedProjectItem.typeId]}</dd>
                  <dt>{i18n.t("sqlStudio.projectPicker.rid")}</dt><dd><CopyField className="sql-studio-project-rid" value={selectedProjectItem.rid} /></dd>
                </dl>
              </>
            )}
          </aside>
        </main>
        <footer>
          <Button onClick={onClose}>{i18n.t("common.cancel")}</Button>
          <Button disabled={!selectedProjectCanOpen} intent="primary" onClick={onSelect}>{i18n.t("sqlStudio.projectPicker.select")}</Button>
        </footer>
      </section>
    </div>
  );
}

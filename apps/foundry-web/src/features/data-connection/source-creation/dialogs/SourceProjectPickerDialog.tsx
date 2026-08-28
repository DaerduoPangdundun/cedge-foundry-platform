import { Button, HTMLTable, Icon, InputGroup, Tag } from "@blueprintjs/core";
import { useI18n } from "../../../../i18n/context";
import {
  sourceProjectPickerCategories,
  sourceProjectPickerTypeFilters,
  sourceProjectTypeLabelKey,
  type SourceProjectPickerItem
} from "../domain/sourceCreationModel";
import { useSourceProjectPickerDialogController } from "./useSourcePickerDialogsController";

export function SourceProjectPickerDialog({
  items,
  selectedProject,
  onClose,
  onSelect
}: {
  items: SourceProjectPickerItem[];
  selectedProject: SourceProjectPickerItem;
  onClose: () => void;
  onSelect: (project: SourceProjectPickerItem) => void;
}) {
  const i18n = useI18n();
  const {
    activeCategory,
    activeCategoryLabel,
    draftProject,
    draftProjectId,
    query,
    showHidden,
    visibleProjects,
    setActiveCategory,
    setDraftProjectId,
    setQuery,
    setShowHidden
  } = useSourceProjectPickerDialogController({
    i18n,
    items,
    selectedProject
  });

  function confirmSelection(project = draftProject) {
    if (!project) return;
    onSelect(project);
  }

  return (
    <div
      className="dc-project-picker-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
      role="presentation"
    >
      <section
        aria-label={i18n.t("dataConnection.nameAndLocation")}
        aria-modal="true"
        className="dc-project-picker-dialog"
        onKeyDown={(event) => {
          if (event.key === "Escape") onClose();
        }}
        role="dialog"
      >
        <header className="dc-project-picker-header">
          <strong>{i18n.t("dataConnection.nameAndLocation")}</strong>
          <Button aria-label={i18n.t("dataConnection.back")} icon="arrow-left" minimal small />
          <Button aria-label={i18n.t("dataConnection.forward")} icon="arrow-right" minimal small />
          <InputGroup
            autoFocus
            aria-label={i18n.t("dataConnection.searchFiles")}
            onChange={(event) => setQuery(event.currentTarget.value)}
            placeholder={i18n.t("dataConnection.searchFilesPlaceholder")}
            value={query}
          />
          <Button aria-label={i18n.t("dataConnection.closeProjectPicker")} icon="cross" minimal onClick={onClose} small />
        </header>
        <div className="dc-project-picker-body">
          <aside className="dc-project-picker-sidebar">
            <button className="dc-project-picker-space" type="button">
              <span><Icon icon="folder-shared-open" /> {i18n.t("dataConnection.selectSpace")}</span>
              <Icon icon="caret-down" />
            </button>
            <nav aria-label={i18n.t("dataConnection.projectLocations")}>
              {sourceProjectPickerCategories.slice(0, 6).map((category) => (
                <button
                  className={activeCategory === category.id ? "active" : ""}
                  key={category.id}
                  onClick={() => setActiveCategory(category.id)}
                  type="button"
                >
                  <Icon icon={category.icon as never} />
                  <span>{i18n.t(category.labelKey)}</span>
                </button>
              ))}
            </nav>
            <button
              className={`dc-project-picker-your-files ${activeCategory === "yourFiles" ? "active" : ""}`}
              onClick={() => setActiveCategory("yourFiles")}
              type="button"
            >
              <Icon icon="user" />
              <span>{i18n.t("dataConnection.yourFiles")}</span>
            </button>
            <div className="dc-project-picker-filters">
              <strong>{i18n.t("dataConnection.type")}</strong>
              {sourceProjectPickerTypeFilters.map((filter) => (
                <label key={filter.id}>
                  <input defaultChecked type="checkbox" />
                  <Icon icon={filter.id === "repository" ? "code" : filter.id === "dataset" ? "database" : filter.id === "pipeline" ? "flow-linear" : filter.id === "module" ? "application" : "folder-close"} />
                  <span>{i18n.t(filter.labelKey)}</span>
                  <em>{filter.count}</em>
                  <i style={{ background: filter.tone }} />
                </label>
              ))}
              <Button minimal small text={i18n.t("dataConnection.showMore")} />
            </div>
          </aside>
          <section className="dc-project-picker-browser">
            <div className="dc-project-picker-pathbar">
              <div>
                <span>{i18n.t("dataConnection.all")}</span>
                <Icon icon="chevron-right" />
                <strong>{activeCategoryLabel}</strong>
              </div>
              <label>
                <span>{i18n.t("dataConnection.showHidden")}</span>
                <input checked={showHidden} onChange={(event) => setShowHidden(event.currentTarget.checked)} type="checkbox" />
              </label>
            </div>
            <div className="dc-project-picker-list" role="listbox">
              {visibleProjects.length ? visibleProjects.map((project) => (
                <button
                  aria-selected={draftProjectId === project.id}
                  className={draftProjectId === project.id ? "active" : ""}
                  key={project.id}
                  onClick={() => setDraftProjectId(project.id)}
                  onDoubleClick={() => confirmSelection(project)}
                  role="option"
                  type="button"
                >
                  <span className="dc-project-picker-row-icon"><Icon icon={project.icon as never} /></span>
                  <span className="dc-project-picker-row-copy">
                    <strong>{project.name}</strong>
                    <small>{project.path}</small>
                  </span>
                  <span className="dc-project-picker-row-type">{i18n.t(sourceProjectTypeLabelKey(project.type))}</span>
                  <span className="dc-project-picker-row-open">{i18n.t("dataConnection.open")} <Icon icon="chevron-right" /></span>
                </button>
              )) : (
                <div className="dc-project-picker-empty">
                  <Icon icon="search" />
                  <strong>{i18n.t("dataConnection.noMatchingProjects")}</strong>
                  <span>{i18n.t("dataConnection.tryDifferentProjectSearch")}</span>
                </div>
              )}
            </div>
          </section>
        </div>
        <footer className="dc-project-picker-footer">
          <Button onClick={onClose} text={i18n.t("common.cancel")} />
          <Button disabled={!draftProject} intent="primary" onClick={() => confirmSelection()} text={i18n.t("dataConnection.term.select")} />
        </footer>
      </section>
    </div>
  );
}


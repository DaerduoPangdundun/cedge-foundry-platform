import { Button, Icon, InputGroup } from "@blueprintjs/core";
import { useI18n } from "../../../i18n/context";
import type { ContourJoinDatasetPickerItem } from "../hooks/useContourJoinDatasetController";

export function ContourJoinDatasetPicker({
  currentFolderName,
  folderOpen,
  items,
  loading,
  projectName,
  search,
  selectedItemId,
  selectDisabled,
  onCancel,
  onOpenItem,
  onSearchChange,
  onSelect,
  onSelectItem
}: {
  currentFolderName: string;
  folderOpen: boolean;
  items: ContourJoinDatasetPickerItem[];
  loading: boolean;
  projectName: string;
  search: string;
  selectedItemId: string | null;
  selectDisabled: boolean;
  onCancel: () => void;
  onOpenItem: (itemId: string) => void;
  onSearchChange: (value: string) => void;
  onSelect: () => void;
  onSelectItem: (itemId: string) => void;
}) {
  const i18n = useI18n();
  const selectedItem = items.find((item) => item.id === selectedItemId) ?? null;
  const typeCounts = folderOpen ? [
    { id: "dataset", label: i18n.t("modelStudio.filePicker.dataset"), icon: "panel-table" as const, count: 2 },
    { id: "analysis", label: i18n.t("section.analysis.label"), icon: "document" as const, count: 1 }
  ] : [
    { id: "folder", label: i18n.t("dataConnection.projectType.folder"), icon: "folder-open" as const, count: 7 },
    { id: "module", label: i18n.t("dataConnection.projectType.module"), icon: "cube" as const, count: 4 },
    { id: "aipLogic", label: i18n.t("section.aipLogic.label"), icon: "flows" as const, count: 3 },
    { id: "dataset", label: i18n.t("modelStudio.filePicker.dataset"), icon: "panel-table" as const, count: Math.max(2, items.filter((item) => item.kind === "dataset").length) },
    { id: "pipeline", label: i18n.t("section.pipeline.label"), icon: "flows" as const, count: 1 }
  ];

  return (
    <div className="contour-join-picker-overlay" role="presentation">
      <section className={`contour-join-picker${folderOpen ? " is-folder-open" : ""}`} role="dialog" aria-modal="true" aria-label={i18n.t("contourAnalysis.selectDatasetTitle")}>
        <header className="contour-join-picker-header">
          <strong>{i18n.t("contourAnalysis.selectDatasetTitle")}</strong>
          <Button aria-label={i18n.t("common.back")} icon="arrow-left" minimal small />
          <Button aria-label={i18n.t("common.next")} icon="arrow-right" minimal small />
          <InputGroup
            aria-label={i18n.t("modelStudio.filePicker.searchFiles")}
            disabled={folderOpen && loading}
            placeholder={i18n.t("modelStudio.filePicker.searchFilesPlaceholder")}
            value={search}
            onChange={(event) => onSearchChange(event.currentTarget.value)}
          />
          <Button aria-label={i18n.t("common.cancel")} icon="cross" minimal small onClick={onCancel} />
        </header>
        <div className="contour-join-picker-body">
          <aside className="contour-join-picker-sidebar">
            <button className="contour-join-picker-space" type="button">
              <Icon icon="folder-open" size={15} />
              <span>{i18n.t("modelStudio.filePicker.selectSpace")}</span>
              <Icon icon="caret-down" size={12} />
            </button>
            <nav aria-label={i18n.t("modelStudio.filePicker.recentFiles")}>
              <button className="active" type="button"><Icon icon="history" size={15} /><span>{i18n.t("modelStudio.filePicker.recentFiles")}</span></button>
              <button type="button"><Icon icon="star" size={15} /><span>{i18n.t("modelStudio.filePicker.favorites")}</span></button>
              <button type="button"><Icon icon="projects" size={15} /><span>{i18n.t("modelStudio.filePicker.allProjects")}</span></button>
              <button type="button"><Icon icon="tick-circle" size={15} /><span>{i18n.t("modelStudio.filePicker.dataCatalog")}</span></button>
              <button type="button"><Icon icon="cube" size={15} /><span>{i18n.t("modelStudio.filePicker.objectDatasources")}</span></button>
              <button type="button"><Icon icon="people" size={15} /><span>{i18n.t("modelStudio.filePicker.sharedWithYou")}</span></button>
            </nav>
            <button className="contour-join-picker-your-files" type="button">
              <Icon icon="user" size={15} />
              <span>{i18n.t("modelStudio.filePicker.yourFiles")}</span>
            </button>
            <div className="contour-join-picker-filter">
              <strong>{i18n.t("modelStudio.filePicker.type")}</strong>
              {typeCounts.map((type) => (
                <label key={type.id}>
                  <input type="checkbox" />
                  <Icon icon={type.icon} size={14} />
                  <span>{type.label}</span>
                  <small>{type.count}</small>
                  <i aria-hidden="true"><b style={{ width: `${Math.min(100, 18 + type.count * 8)}%` }} /></i>
                </label>
              ))}
              <button type="button">{i18n.t("contourAnalysis.showMore")}</button>
            </div>
            <div className="contour-join-picker-tags">
              <strong>{i18n.t("modelStudio.filePicker.tags")}</strong>
              <span>{folderOpen ? i18n.t("contourAnalysis.pickerTagsSearch") : ""}</span>
              {folderOpen ? (
                <>
                  <strong>{i18n.t("contourAnalysis.pickerCreated")}</strong>
                  <div className="contour-join-picker-date-row"><span>{i18n.t("contourAnalysis.pickerStartDate")}</span><span>{i18n.t("contourAnalysis.pickerEndDate")}</span></div>
                  <strong>{i18n.t("contourAnalysis.pickerLastModified")}</strong>
                  <div className="contour-join-picker-date-row"><span>{i18n.t("contourAnalysis.pickerStartDate")}</span><span>{i18n.t("contourAnalysis.pickerEndDate")}</span></div>
                </>
              ) : null}
            </div>
          </aside>
          <div className="contour-join-picker-content">
            <div className="contour-join-picker-toolbar">
              <span>{i18n.t("modelStudio.filePicker.all")}</span>
              <Icon icon="chevron-right" size={12} />
              <span>{i18n.t("modelStudio.filePicker.recentFiles")}</span>
              {folderOpen ? (
                <>
                  <Icon icon="chevron-right" size={12} />
                  <Icon icon="folder-open" size={14} />
                  <span>{currentFolderName}</span>
                </>
              ) : null}
              <label>
                <span>{i18n.t("modelStudio.filePicker.showHidden")}</span>
                <input type="checkbox" />
              </label>
            </div>
            <div className="contour-join-picker-main">
              <div className="contour-join-picker-list" role="listbox" aria-label={i18n.t("modelStudio.filePicker.recentFiles")}>
                {loading ? (
                  Array.from({ length: folderOpen ? 3 : 4 }).map((_, index) => (
                    <div className="contour-join-picker-skeleton" key={index}>
                      <span />
                      <i />
                      <b />
                    </div>
                  ))
                ) : (
                  items.map((item) => (
                    <button
                      aria-selected={selectedItemId === item.id}
                      className={selectedItemId === item.id ? "active" : ""}
                      key={item.id}
                      onClick={() => {
                        if (item.isDataset) onSelectItem(item.id);
                        else onOpenItem(item.id);
                      }}
                      onDoubleClick={item.isDataset ? onSelect : undefined}
                      role="option"
                      type="button"
                    >
                      <Icon icon={item.icon} size={16} />
                      <span>
                        <strong>{item.name}</strong>
                        {folderOpen ? null : <small>{item.path}</small>}
                      </span>
                      {item.isDataset ? null : <em>{i18n.t("contourAnalysis.pickerOpen")}</em>}
                      {!item.isDataset ? <Icon icon="chevron-right" size={14} /> : null}
                    </button>
                  ))
                )}
              </div>
              {folderOpen ? (
                <aside className="contour-join-picker-detail">
                  {loading ? (
                    <div className="contour-join-picker-detail-loading">
                      <span />
                      <i />
                    </div>
                  ) : (
                    <>
                      <div className="contour-join-picker-detail-title">
                        <Icon icon={selectedItem?.isDataset ? "panel-table" : "folder-open"} size={16} />
                        <strong>{selectedItem?.name ?? currentFolderName}</strong>
                      </div>
                      {selectedItem?.isDataset ? (
                        <div className="contour-join-picker-detail-tabs">
                          <button className="active" type="button">{i18n.t("contourAnalysis.pickerAbout")}</button>
                          <button type="button">{i18n.t("contourAnalysis.pickerColumns")}</button>
                          <button type="button">{i18n.t("contourAnalysis.pickerPreview")}</button>
                        </div>
                      ) : null}
                      <p>{i18n.t("contourAnalysis.noDescription")}</p>
                      <dl>
                        <dt>{i18n.t("contourAnalysis.pickerCreated")}</dt>
                        <dd>{i18n.t("contourAnalysis.pickerCreatedByMinutes", { count: 30, name: "Gena Coblentz" })}</dd>
                        <dt>{i18n.t("contourAnalysis.pickerLocation")}</dt>
                        <dd>{selectedItem?.path ?? `/Ontologize Public-33fd9b/${projectName}/${currentFolderName}`}</dd>
                        <dt>{i18n.t("contourAnalysis.pickerType")}</dt>
                        <dd>{selectedItem?.isDataset ? i18n.t("modelStudio.filePicker.dataset") : i18n.t("contourAnalysis.pickerFolder")}</dd>
                        <dt>{i18n.t("contourAnalysis.pickerRid")}</dt>
                        <dd><code>4e71-aa48-8abe6972e304</code></dd>
                      </dl>
                    </>
                  )}
                </aside>
              ) : null}
            </div>
          </div>
        </div>
        <footer className="contour-join-picker-footer">
          <Button onClick={onCancel}>{i18n.t("common.cancel")}</Button>
          <Button disabled={selectDisabled} intent="primary" onClick={onSelect}>{i18n.t("contourAnalysis.selectDatasetAction")}</Button>
        </footer>
      </section>
    </div>
  );
}

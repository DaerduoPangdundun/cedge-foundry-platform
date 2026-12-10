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
  return <div className="contour-join-picker-backdrop">
    <section className="contour-join-picker" role="dialog" aria-modal="true" aria-label={i18n.t("contourAnalysis.selectDatasetAction")}>
      <header className="contour-join-picker-header"><strong>{i18n.t("contourAnalysis.selectDatasetAction")}</strong>
        <Button icon="cross" minimal onClick={onCancel} aria-label={i18n.t("common.cancel")} />
      </header>
      <InputGroup leftIcon="search" value={search} onChange={event=>onSearchChange(event.target.value)} aria-label={i18n.t("modelStudio.filePicker.allProjects")} />
      <div className="contour-join-picker-toolbar">
        <Button minimal icon="projects" onClick={()=>onOpenItem("")}>{i18n.t("modelStudio.filePicker.allProjects")}</Button>
        <span>{items.length}</span>
      </div>
      <div className="contour-join-picker-list" role="listbox" aria-label={i18n.t("contourAnalysis.selectDatasetAction")} style={{overflowY:"auto",minHeight:220,maxHeight:"55vh"}}>
        {loading ? <span>{i18n.t("common.loading")}</span> : items.map(item=><button key={item.id} type="button" role="option"
          aria-selected={selectedItemId===item.id} className={selectedItemId===item.id?"active":""}
          onClick={()=>item.isDataset?onSelectItem(item.id):onOpenItem(item.id)}>
          <Icon icon={item.icon}/><span><strong>{item.name}</strong><small>{item.path}</small></span>
        </button>)}
      </div>
      {selectedItem?.source ? <p><code>{selectedItem.source.projectId} / {selectedItem.source.resourceId}</code></p> : null}
      <footer className="contour-join-picker-footer">
        <Button onClick={onCancel}>{i18n.t("common.cancel")}</Button>
        <Button disabled={selectDisabled || loading} intent="primary" onClick={onSelect}>{i18n.t("contourAnalysis.selectDatasetAction")}</Button>
      </footer>
    </section>
  </div>;
}

import { Button, Icon, Spinner } from "@blueprintjs/core";
import type { IconName } from "@blueprintjs/icons";
import { useEffect, useRef } from "react";
import type { ModelStudioDatasetReference } from "#shared";
import type { I18nApi } from "../../i18n";
import { useI18n } from "../../i18n/context";
import {
  datasetDisplayName,
  useCreatePipelineDialogController,
  useModelStudioFilePickerController
} from "./controllers/useModelStudioFilePickerController";

export function CreatePipelineDialog({
  datasetOptions,
  error,
  locationLabel,
  pipelineName,
  saving = false,
  onCancel,
  onChange,
  onSave
}: {
  datasetOptions: ModelStudioDatasetReference[];
  error?: string | null;
  locationLabel: string;
  pipelineName: string;
  saving?: boolean;
  onCancel: () => void;
  onChange: (value: string) => void;
  onSave: (selectedDataset: ModelStudioDatasetReference | null) => void | Promise<void>;
}) {
  const i18n = useI18n();
  const nameInputRef = useRef<HTMLInputElement | null>(null);
  const {
    browseOpen,
    selectedDataset,
    setBrowseOpen,
    setSelectedDatasetId
  } = useCreatePipelineDialogController(datasetOptions);

  useEffect(() => {
    const frame = window.requestAnimationFrame(() => {
      nameInputRef.current?.select();
    });
    return () => window.cancelAnimationFrame(frame);
  }, []);

  return (
    <div className="model-studio-modal-backdrop" role="presentation">
      <section aria-modal="true" className="model-studio-create-pipeline-dialog" role="dialog">
        <header>
          <strong>{i18n.t("modelStudio.pipelineDialog.title")}</strong>
          <Button aria-label={i18n.t("common.close")} disabled={saving} icon="cross" minimal onClick={onCancel} small />
        </header>
        <div className="model-studio-create-pipeline-dialog__body">
          {error ? (
            <div className="model-studio-create-pipeline-dialog__error" role="alert">
              <Icon icon="error" />
              <span>{error}</span>
            </div>
          ) : null}
          <label className="model-studio-dialog-field">
            <span>{i18n.t("modelStudio.pipelineDialog.fileName")}</span>
            <div className="model-studio-dialog-input-wrap">
              <Icon icon="flow-linear" />
              <input autoFocus disabled={saving} ref={nameInputRef} value={pipelineName} onChange={(event) => onChange(event.currentTarget.value)} />
              <Icon className="model-studio-dialog-valid" icon="tick-circle" />
            </div>
          </label>

          <label className="model-studio-dialog-field">
            <span>{i18n.t("modelStudio.pipelineDialog.location")}</span>
            <div className="model-studio-dialog-location">
              <button type="button"><Icon icon="folder-open" /> {locationLabel} <Icon icon="caret-down" /></button>
              <Button disabled={saving} rightIcon="caret-down" text={i18n.t("modelStudio.action.browse")} onClick={() => setBrowseOpen(true)} />
            </div>
          </label>

          <label className="model-studio-dialog-field">
            <span>{i18n.t("modelStudio.pipelineDialog.bootstrapDataset")} <small>{i18n.t("modelStudio.optional")}</small></span>
            <button className="model-studio-dialog-dataset" type="button">
              <Icon icon="th" />
              {datasetDisplayName(selectedDataset) ?? i18n.t("modelStudio.pipelineDialog.noDatasetSelected")}
            </button>
            <small>{i18n.t("modelStudio.pipelineDialog.datasetHint")}</small>
          </label>
        </div>
        <footer>
          <Button disabled={saving} text={i18n.t("common.cancel")} onClick={onCancel} />
          <Button disabled={saving} intent="success" loading={saving} text={i18n.t("common.save")} onClick={() => onSave(selectedDataset)} />
        </footer>
      </section>
      {browseOpen ? (
        <ModelStudioFilePicker
          datasetOptions={datasetOptions}
          locationLabel={locationLabel}
          onCancel={() => setBrowseOpen(false)}
          onSelect={(dataset) => {
            setSelectedDatasetId(dataset.datasetId);
            setBrowseOpen(false);
          }}
        />
      ) : null}
    </div>
  );
}

function ModelStudioFilePicker({
  datasetOptions,
  locationLabel,
  onCancel,
  onSelect
}: {
  datasetOptions: ModelStudioDatasetReference[];
  locationLabel: string;
  onCancel: () => void;
  onSelect: (dataset: ModelStudioDatasetReference) => void;
}) {
  const i18n = useI18n();
  const {
    copyDatasetValue,
    copyStatus,
    loadingStage,
    ready,
    selectedDataset,
    selectedDatasetName,
    selectedDatasetPath,
    selectedDatasetRid,
    setSelectedDatasetId
  } = useModelStudioFilePickerController({
    datasetOptions,
    i18n,
    locationLabel
  });

  return (
    <div className="model-studio-file-picker-backdrop" role="presentation">
      <section aria-modal="true" className="model-studio-file-picker" role="dialog">
        <header>
          <strong>{i18n.t("modelStudio.filePicker.open")}</strong>
          <div className="model-studio-file-picker__nav">
            <Button icon="arrow-left" minimal small />
            <Button icon="arrow-right" minimal small />
          </div>
          <input aria-label={i18n.t("modelStudio.filePicker.searchFiles")} placeholder={i18n.t("modelStudio.filePicker.searchFilesPlaceholder")} />
          <Button aria-label={i18n.t("common.close")} icon="cross" minimal onClick={onCancel} small />
        </header>
        <div className="model-studio-file-picker__space">
          <button type="button"><Icon icon="folder-open" /> {i18n.t("modelStudio.filePicker.selectSpace")} <Icon icon="caret-down" /></button>
          <label>{i18n.t("modelStudio.filePicker.showHidden")} <input type="checkbox" /></label>
        </div>
        <div className={`model-studio-file-picker__body model-studio-file-picker__body--${loadingStage}`} aria-busy={!ready}>
          {loadingStage === "shell" ? (
            <div className="model-studio-file-picker__loading model-studio-file-picker__loading--shell">
              <Spinner size={32} />
            </div>
          ) : (
            <>
              <aside className="model-studio-file-picker__sidebar">
                {filePickerSidebarItems(i18n).map((item) => (
                  <button className={item.id === "allProjects" ? "active" : ""} key={item.id} type="button">
                    <Icon icon={item.icon} />
                    {item.label}
                  </button>
                ))}
                <strong>{i18n.t("modelStudio.filePicker.yourFiles")}</strong>
                <section className="model-studio-file-picker__filters">
                  <strong>{i18n.t("modelStudio.filePicker.type")}</strong>
                  <label><input type="checkbox" /> <Icon icon="th" /> {i18n.t("modelStudio.filePicker.dataset")} <span>{datasetOptions.length}</span></label>
                  <label><input type="checkbox" /> <Icon icon="learning" /> {i18n.t("modelStudio.title")} <span>1</span></label>
                  <label><input type="checkbox" /> <Icon icon="cube" /> {i18n.t("modelStudio.detail.model")} <span>1</span></label>
                  <strong>{i18n.t("modelStudio.filePicker.tags")}</strong>
                  <input placeholder={i18n.t("modelStudio.filePicker.searchTagsPlaceholder")} />
                  <strong>{i18n.t("modelStudio.detail.created")}</strong>
                  <div className="model-studio-file-picker__date-row">
                    <input placeholder={i18n.t("modelStudio.filePicker.startDate")} />
                    <input placeholder={i18n.t("modelStudio.filePicker.endDate")} />
                  </div>
                </section>
              </aside>
              <main className="model-studio-file-picker__list">
                <nav>{i18n.t("modelStudio.filePicker.all")} <Icon icon="chevron-right" /> {i18n.t("modelStudio.filePicker.allProjects")} <Icon icon="chevron-right" /> <Icon icon="folder-open" /> {locationLabel}</nav>
                {ready ? datasetOptions.length ? (
                  datasetOptions.map((dataset) => (
                    <button className={selectedDataset?.datasetId === dataset.datasetId ? "active" : ""} key={dataset.datasetId} type="button" onClick={() => setSelectedDatasetId(dataset.datasetId)}>
                      <Icon icon="th" />
                      {datasetDisplayName(dataset)}
                    </button>
                  ))
                ) : (
                  <div className="model-studio-file-picker__empty">
                    <Icon icon="th" />
                    <span>{i18n.t("modelStudio.filePicker.noDatasets")}</span>
                  </div>
                ) : (
                  <div className="model-studio-file-picker__loading model-studio-file-picker__loading--browse">
                    <Spinner size={28} />
                  </div>
                )}
              </main>
              {ready && selectedDataset ? (
                <aside className="model-studio-file-picker__details">
                  <h3><Icon icon="th" /> {selectedDatasetName}</h3>
                  <nav>
                    <button className="active" type="button">{i18n.t("modelStudio.detail.about")}</button>
                    <button type="button">{i18n.t("modelStudio.filePicker.columns")}</button>
                    <button type="button">{i18n.t("modelStudio.filePicker.preview")}</button>
                  </nav>
                  <p>{i18n.t("modelStudio.filePicker.noDescription")}</p>
                  <dl>
                    <div><dt>{i18n.t("modelStudio.detail.updated")}</dt><dd>{i18n.t("modelStudio.filePicker.sampleUpdated")}</dd></div>
                    <div><dt>{i18n.t("modelStudio.detail.created")}</dt><dd>{i18n.t("modelStudio.filePicker.sampleCreated")}</dd></div>
                    <div>
                      <dt>{i18n.t("modelStudio.pipelineDialog.location")}</dt>
                      <dd className="model-studio-file-picker__path">
                        <span>{selectedDatasetPath}</span>
                        <button
                          className={copyStatus === "path" ? "model-studio-file-picker__copy-button model-studio-file-picker__copy-button--copied" : "model-studio-file-picker__copy-button"}
                          type="button"
                          onClick={() => copyDatasetValue("path", selectedDatasetPath)}
                        >
                          {i18n.t(copyStatus === "path" ? "modelStudio.copy.copied" : "modelStudio.action.copy")}
                        </button>
                      </dd>
                    </div>
                    <div><dt>{i18n.t("modelStudio.filePicker.type")}</dt><dd>{i18n.t("modelStudio.filePicker.rawDataset")}</dd></div>
                    <div><dt>{i18n.t("modelStudio.filePicker.rid")}</dt><dd className="model-studio-file-picker__rid"><span>{selectedDatasetRid}</span><Button aria-label={i18n.t("modelStudio.filePicker.copyRid")} className={copyStatus === "rid" ? "model-studio-file-picker__rid-copy model-studio-file-picker__rid-copy--copied" : "model-studio-file-picker__rid-copy"} icon={copyStatus === "rid" ? "tick" : "clipboard"} minimal onClick={() => copyDatasetValue("rid", selectedDatasetRid)} small /></dd></div>
                    <div><dt>{i18n.t("modelStudio.filePicker.size")}</dt><dd className="model-studio-file-picker__size"><span>{i18n.t("modelStudio.filePicker.sampleSize")} <Icon icon="info-sign" /></span><button type="button">{i18n.t("modelStudio.filePicker.calculateRowCount")}</button></dd></div>
                    <div><dt>{i18n.t("modelStudio.filePicker.updatedVia")}</dt><dd>{i18n.t("modelStudio.filePicker.fileImports")}</dd></div>
                  </dl>
                  {copyStatus === "error" ? (
                    <span className="model-studio-copy-status model-studio-copy-status--error" role="alert">
                      {i18n.t("modelStudio.copy.failed")}
                    </span>
                  ) : null}
                  <strong>{i18n.t("modelStudio.filePicker.dataHealth")}</strong>
                  <a>{i18n.t("modelStudio.action.viewDetails")}</a>
                </aside>
              ) : null}
            </>
          )}
        </div>
        <footer>
          <Button text={i18n.t("common.cancel")} onClick={onCancel} />
          <Button disabled={!ready || !selectedDataset} intent="primary" text={i18n.t("modelStudio.action.select")} onClick={() => ready && selectedDataset && onSelect(selectedDataset)} />
        </footer>
      </section>
    </div>
  );
}

function filePickerSidebarItems(i18n: I18nApi): Array<{ id: string; label: string; icon: IconName }> {
  return [
    { id: "recentFiles", label: i18n.t("modelStudio.filePicker.recentFiles"), icon: "history" },
    { id: "favorites", label: i18n.t("modelStudio.filePicker.favorites"), icon: "star" },
    { id: "allProjects", label: i18n.t("modelStudio.filePicker.allProjects"), icon: "folder-open" },
    { id: "dataCatalog", label: i18n.t("modelStudio.filePicker.dataCatalog"), icon: "database" },
    { id: "objectDatasources", label: i18n.t("modelStudio.filePicker.objectDatasources"), icon: "cube" },
    { id: "sharedWithYou", label: i18n.t("modelStudio.filePicker.sharedWithYou"), icon: "people" }
  ];
}

import { Button, Icon, Tag } from "@blueprintjs/core";
import { useState } from "react";
import type { I18nApi } from "../../../../i18n";
import type { CodeNewRepositoryTemplate } from "../../domain/codeTypes";
import { codeNewRepositoryTemplateContent } from "../../home/domain/codeRepositoryTemplateModel";

export { CodeRepositoryCreateDialog } from "./CodeRepositoryCreateDialog";
export { NewRepositoryTemplateDialog } from "./NewRepositoryTemplateDialog";

export function NewRepositoryTransformWizard({
  creating,
  i18n,
  template,
  onBack,
  onClose,
  onCreate
}: {
  creating: boolean;
  i18n: I18nApi;
  template: CodeNewRepositoryTemplate;
  onBack: () => void;
  onClose: () => void;
  onCreate: (path: string, outputDataset?: string) => void;
}) {
  const [filePath, setFilePath] = useState(template.filePath);
  const [datasetPickerOpen, setDatasetPickerOpen] = useState(false);
  const [outputName, setOutputName] = useState("rest_api_calls_clean");
  const [outputLocation, setOutputLocation] = useState("Deep Dive: Creating Your First Data Connection");
  const [locationMenuOpen, setLocationMenuOpen] = useState(false);
  const [outputDataset, setOutputDataset] = useState("");
  const outputLocationOptions = [
    "Deep Dive: Creating Your First Data Connection",
    "Manufacturing Operations Demo/code",
    "Manufacturing Operations Demo/logic"
  ];
  const canCreate = Boolean(filePath.trim() && outputDataset);

  return (
    <div className="code-file-dialog-backdrop code-transform-wizard-backdrop">
      <section aria-label={i18n.t("code.newRepo.createFileFromTemplate")} aria-modal="true" className="code-transform-wizard" role="dialog">
        <header>
          <span><Icon icon="control" /> {i18n.t("code.newRepo.createFileFromTemplate")}</span>
          <Button aria-label={i18n.t("common.close")} disabled={creating} minimal small icon="cross" onClick={onClose} />
        </header>
        <main>
          <aside className="code-transform-wizard__nav">
            <section>
              <strong>{i18n.t("code.newRepo.configureTransform", { name: i18n.t(template.titleKey) })}</strong>
              <small>{i18n.t("code.newRepo.configureTransformDescription")}</small>
            </section>
            <WizardNavGroup title={i18n.t("code.newRepo.configuration")} status={i18n.t("code.newRepo.allSet")} />
            <WizardNavGroup title={i18n.t("code.newRepo.externalSystems")} status={i18n.t("code.newRepo.noneConfigured")} />
            <WizardNavGroup title={i18n.t("code.newRepo.inputs")} status={i18n.t("code.newRepo.noneConfigured")} action={i18n.t("code.newRepo.add")} />
            <WizardNavGroup
              title={i18n.t("code.newRepo.outputs")}
              status={outputDataset ? outputDataset : i18n.t("code.newRepo.outputRequired")}
              action={i18n.t("code.newRepo.add")}
              warning={!outputDataset}
              onAction={() => setDatasetPickerOpen(true)}
            />
          </aside>
          <section className="code-transform-wizard__preview">
            <label className="code-create-field">
              <span>{i18n.t("code.newRepo.filePath")}</span>
              <input value={filePath} onChange={(event) => setFilePath(event.currentTarget.value)} />
            </label>
            <div className="code-transform-preview">
              <header>
                <strong>{i18n.t("code.newRepo.codePreview")}</strong>
                <Tag minimal>{template.id === "spark" ? "Spark" : "Python"}</Tag>
              </header>
              <pre>{codeNewRepositoryTemplateContent(template.id, outputDataset)}</pre>
            </div>
            {datasetPickerOpen ? (
              <div className="code-dataset-picker">
                <header>
                  <strong>{i18n.t("code.newRepo.selectOutputDataset")}</strong>
                  <Button minimal small icon="cross" onClick={() => setDatasetPickerOpen(false)} />
                </header>
                <label>
                  <span>{i18n.t("code.newRepo.fileName")}</span>
                  <input autoFocus value={outputName} onChange={(event) => setOutputName(event.currentTarget.value)} />
                </label>
                <label>
                  <span>{i18n.t("code.home.location")}</span>
                  <span className="code-dataset-location-row">
                    <input readOnly value={outputLocation} />
                    <Button small onClick={() => setLocationMenuOpen((value) => !value)}>{i18n.t("code.newRepo.browse")}</Button>
                  </span>
                </label>
                {locationMenuOpen ? (
                  <div className="code-dataset-location-menu">
                    {outputLocationOptions.map((location) => (
                      <button
                        key={location}
                        onClick={() => {
                          setOutputLocation(location);
                          setLocationMenuOpen(false);
                        }}
                        type="button"
                      >
                        <Icon icon="folder-close" />
                        <span>{location}</span>
                      </button>
                    ))}
                  </div>
                ) : null}
                <div className="code-dataset-picker__actions">
                  <Button small onClick={() => setDatasetPickerOpen(false)}>{i18n.t("common.cancel")}</Button>
                  <Button
                    disabled={!outputName.trim()}
                    intent="success"
                    small
                    onClick={() => {
                      setOutputDataset(`${outputLocation}/${outputName.trim()}`);
                      setDatasetPickerOpen(false);
                    }}
                  >
                    {i18n.t("common.save")}
                  </Button>
                </div>
              </div>
            ) : null}
          </section>
        </main>
        <footer>
          <Button disabled={creating} onClick={onBack}>{i18n.t("common.back")}</Button>
          <Button disabled={!canCreate} intent="success" loading={creating} onClick={() => onCreate(filePath, outputDataset)}>
            {i18n.t("code.newRepo.createFile")}
          </Button>
        </footer>
      </section>
    </div>
  );
}

function WizardNavGroup({
  action,
  status,
  title,
  warning,
  onAction
}: {
  action?: string;
  status: string;
  title: string;
  warning?: boolean;
  onAction?: () => void;
}) {
  return (
    <div className="code-transform-wizard__nav-group">
      <span>
        <strong>{title}</strong>
        {action ? <button onClick={onAction} type="button">{action}</button> : null}
      </span>
      <small className={warning ? "warning" : ""}>{warning ? <Icon icon="warning-sign" /> : null}{status}</small>
    </div>
  );
}

import { Button } from "@blueprintjs/core";
import { useState } from "react";
import type { I18nApi } from "../../../i18n";
import "./CodeRepositorySettingsSection.css";

export function CodeRepositorySettingsSection({
  deletingRepository,
  i18n,
  repoId,
  repoName,
  onDeleteRepository
}: {
  deletingRepository: boolean;
  i18n: I18nApi;
  repoId: string;
  repoName: string;
  onDeleteRepository: () => Promise<boolean>;
}) {
  const [deleteConfirmOpen, setDeleteConfirmOpen] = useState(false);
  const [deleteConfirmValue, setDeleteConfirmValue] = useState("");
  const deleteConfirmed = Boolean(repoName && deleteConfirmValue === repoName);

  return (
    <section className="code-repository-settings">
      <h2>{i18n.t("code.settings.repository")}</h2>
      <div className="code-repository-settings__body">
        <div>
          <strong>{repoName}</strong>
          <span>{repoId}</span>
          <p>{i18n.t("code.settings.repositoryDescription")}</p>
        </div>
        <div className="code-repository-danger-zone">
          <span>
            <strong>{i18n.t("code.settings.dangerZone")}</strong>
            <small>{i18n.t("code.settings.deleteRepositoryDescription")}</small>
          </span>
          <Button
            disabled={!repoId}
            intent="danger"
            outlined
            onClick={() => {
              setDeleteConfirmValue("");
              setDeleteConfirmOpen(true);
            }}
          >
            {i18n.t("code.settings.deleteRepository")}
          </Button>
        </div>
      </div>

      {deleteConfirmOpen ? (
        <div aria-label={i18n.t("code.settings.deleteRepository")} aria-modal="true" className="code-repository-delete-dialog" role="alertdialog">
          <strong>{i18n.t("code.settings.deleteRepository")}</strong>
          <p>{i18n.t("code.settings.deleteConfirmLabel", { name: repoName })}</p>
          <input
            aria-label={i18n.t("code.settings.deleteConfirmPlaceholder")}
            autoFocus
            disabled={deletingRepository}
            placeholder={repoName}
            value={deleteConfirmValue}
            onChange={(event) => setDeleteConfirmValue(event.currentTarget.value)}
          />
          <footer>
            <Button disabled={deletingRepository} onClick={() => setDeleteConfirmOpen(false)}>
              {i18n.t("common.cancel")}
            </Button>
            <Button
              disabled={!deleteConfirmed}
              intent="danger"
              loading={deletingRepository}
              onClick={() => void onDeleteRepository().then((deleted) => {
                if (deleted) setDeleteConfirmOpen(false);
              })}
            >
              {deletingRepository ? i18n.t("code.settings.deletingRepository") : i18n.t("code.settings.deleteRepository")}
            </Button>
          </footer>
        </div>
      ) : null}
    </section>
  );
}

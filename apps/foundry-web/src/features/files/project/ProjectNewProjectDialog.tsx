import { Button, Icon } from "@blueprintjs/core";
import type { FormEvent } from "react";
import { useI18n } from "../../../i18n/context";

type ProjectNewProjectDialogProps = {
  busy: boolean;
  description: string;
  name: string;
  onClose: () => void;
  onDescriptionChange: (description: string) => void;
  onNameChange: (name: string) => void;
  onPortfolioChange: (portfolio: string) => void;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
  portfolio: string;
  portfolioDescription: string;
  portfolioOptions: string[];
};

export function ProjectNewProjectDialog({
  busy,
  description,
  name,
  onClose,
  onDescriptionChange,
  onNameChange,
  onPortfolioChange,
  onSubmit,
  portfolio,
  portfolioDescription,
  portfolioOptions
}: ProjectNewProjectDialogProps) {
  const i18n = useI18n();

  return (
    <div
      className="project-modal-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
      role="presentation"
    >
      <form
        aria-busy={busy}
        aria-label={i18n.t("files.createProjectTitle")}
        aria-modal="true"
        className="project-modal"
        onMouseDown={(event) => event.stopPropagation()}
        onSubmit={onSubmit}
        role="dialog"
      >
        <div className="project-modal__header">
          <div>
            <Icon icon="folder-close" />
            <strong>{i18n.t("files.createProjectTitle")}</strong>
          </div>
          <Button aria-label={i18n.t("files.closeProjectDialog")} disabled={busy} icon="cross" minimal onClick={onClose} type="button" />
        </div>
        <div className="project-modal__body">
          <label className="project-form-field">
            <span>{i18n.t("files.projectName")}</span>
            <textarea
              autoFocus
              disabled={busy}
              onChange={(event) => onNameChange(event.currentTarget.value)}
              placeholder={i18n.t("files.projectNamePlaceholder")}
              rows={2}
              value={name}
            />
          </label>
          <label className="project-form-field">
            <span>{i18n.t("files.projectDescriptionOptional")}</span>
            <textarea
              disabled={busy}
              onChange={(event) => onDescriptionChange(event.currentTarget.value)}
              placeholder={i18n.t("files.projectDescriptionPlaceholder")}
              rows={2}
              value={description}
            />
          </label>
          <label className="project-form-field project-form-field--select">
            <span>{i18n.t("files.projectPortfolioOptional")}</span>
            <select disabled={busy} value={portfolio} onChange={(event) => onPortfolioChange(event.currentTarget.value)}>
              <option value="">{i18n.t("common.none")}</option>
              {portfolioOptions.map((option) => (
                <option key={option} value={option}>
                  {option}
                </option>
              ))}
            </select>
          </label>
          <details className="project-advanced" open>
            <summary>
              <span>{i18n.t("files.projectAdvanced")}</span>
              <Icon icon="chevron-down" />
            </summary>
            <p>{portfolioDescription}</p>
          </details>
        </div>
        <div className="project-modal__footer">
          <Button disabled={busy || !name.trim()} icon="tick" intent="success" loading={busy} type="submit">
            {i18n.t(busy ? "files.creatingProject" : "files.createProject")}
          </Button>
        </div>
      </form>
    </div>
  );
}

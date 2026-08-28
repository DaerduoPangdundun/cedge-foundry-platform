import { Button, Icon, Tag } from "@blueprintjs/core";
import type { FormEvent } from "react";
import type { I18nApi } from "../../../../i18n";
import type { FoundryCodeRepositoryTemplate } from "../../../../shared/types";
import type { CodeHomeCard } from "../../home/domain/codeHomeModel";

export function CodeRepositoryCreateDialog({
  card,
  creating,
  i18n,
  name,
  selectedTemplateId,
  templates,
  onClose,
  onNameChange,
  onSubmit,
  onTemplateChange
}: {
  card: CodeHomeCard;
  creating: boolean;
  i18n: I18nApi;
  name: string;
  selectedTemplateId: string;
  templates: FoundryCodeRepositoryTemplate[];
  onClose: () => void;
  onNameChange: (value: string) => void;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
  onTemplateChange: (value: string) => void;
}) {
  const selectedTemplate = templates.find((template) => template.templateId === selectedTemplateId) ?? templates[0];
  return (
    <div
      className="code-create-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
      role="presentation"
    >
      <form
        aria-label={i18n.t("code.home.createRepository")}
        className="code-create-dialog"
        onMouseDown={(event) => event.stopPropagation()}
        onSubmit={onSubmit}
      >
        <header className="code-create-dialog__header">
          <div>
            <Icon icon={card.icon as never} />
            <span>
              <strong>{i18n.t("code.home.createRepository")}</strong>
              <small>{i18n.t(card.titleKey)}</small>
            </span>
          </div>
          <Button aria-label={i18n.t("code.home.closeCreateRepository")} disabled={creating} icon="cross" minimal onClick={onClose} type="button" />
        </header>

        <div className="code-create-dialog__body">
          <label className="code-create-field">
            <span>{i18n.t("code.home.repositoryName")}</span>
            <input
              autoFocus
              placeholder={selectedTemplate?.defaultName ?? i18n.t("code.home.repositoryName")}
              type="text"
              value={name}
              onChange={(event) => onNameChange(event.currentTarget.value)}
            />
          </label>

          <label className="code-create-field">
            <span>{i18n.t("code.home.template")}</span>
            <select value={selectedTemplate?.templateId ?? ""} onChange={(event) => onTemplateChange(event.currentTarget.value)}>
              {templates.map((template) => (
                <option key={template.templateId} value={template.templateId}>{template.name}</option>
              ))}
            </select>
          </label>

          {selectedTemplate ? (
            <section className="code-create-template-summary">
              <div>
                <strong>{selectedTemplate.name}</strong>
                <p>{selectedTemplate.description}</p>
              </div>
              <div className="code-create-template-tags">
                {selectedTemplate.languages.map((language) => <Tag key={language} minimal>{language}</Tag>)}
                {selectedTemplate.capabilities.slice(0, 4).map((capability) => <Tag key={capability} minimal>{capability}</Tag>)}
                {selectedTemplate.entrypoint ? <Tag icon="document" minimal>{selectedTemplate.entrypoint}</Tag> : null}
              </div>
              {selectedTemplate.starterFiles?.length ? (
                <div className="code-create-template-files">
                  <span>{i18n.t("code.home.starterFiles")}</span>
                  {selectedTemplate.starterFiles.slice(0, 6).map((path) => <small key={path}>{path}</small>)}
                </div>
              ) : null}
            </section>
          ) : null}
        </div>

        <footer className="code-create-dialog__footer">
          <Button disabled={creating} onClick={onClose} type="button">{i18n.t("common.cancel")}</Button>
          <Button disabled={!name.trim() || !selectedTemplate} icon="tick" intent="success" loading={creating} type="submit">
            {i18n.t("code.home.createRepository")}
          </Button>
        </footer>
      </form>
    </div>
  );
}

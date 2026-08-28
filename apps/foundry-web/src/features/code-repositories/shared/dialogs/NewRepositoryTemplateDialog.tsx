import { Button, Icon, Tag } from "@blueprintjs/core";
import type { I18nApi } from "../../../../i18n";
import type { CodeNewRepositoryTemplate } from "../../domain/codeTypes";

export function NewRepositoryTemplateDialog({
  creating,
  i18n,
  templates,
  onClose,
  onSelect
}: {
  creating: boolean;
  i18n: I18nApi;
  templates: CodeNewRepositoryTemplate[];
  onClose: () => void;
  onSelect: (template: CodeNewRepositoryTemplate) => void;
}) {
  return (
    <div className="code-file-dialog-backdrop code-template-dialog-backdrop">
      <section aria-label={i18n.t("code.newRepo.createFileFromTemplate")} aria-modal="true" className="code-template-dialog" role="dialog">
        <header>
          <span><Icon icon="control" /> {i18n.t("code.newRepo.createFileFromTemplate")}</span>
          <Button aria-label={i18n.t("common.close")} disabled={creating} minimal small icon="cross" onClick={onClose} />
        </header>
        <main>
          <h2>{i18n.t("code.newRepo.welcome")}</h2>
          <p>{i18n.t("code.newRepo.description")}</p>
          <div className="code-template-card-grid">
            {templates.map((template) => (
              <button className="code-template-card" disabled={creating} key={template.id} onClick={() => onSelect(template)} type="button">
                <span className="code-template-card__copy">
                  <strong>
                    {i18n.t(template.titleKey)}
                    {template.recommended ? <Tag minimal>{i18n.t("code.home.recommended")}</Tag> : null}
                  </strong>
                  <small>{i18n.t(template.descriptionKey)}</small>
                </span>
                <span className={`code-template-card__diagram ${template.id}`}>
                  <span className="code-template-node root">
                    <Icon icon="desktop" />
                    <small>{template.id === "spark" ? i18n.t("code.newRepo.driver") : i18n.t("code.newRepo.executor")}</small>
                  </span>
                  {template.id === "spark" ? (
                    <>
                      <span className="code-template-node left"><Icon icon="desktop" /><small>{i18n.t("code.newRepo.executor")}</small></span>
                      <span className="code-template-node right"><Icon icon="desktop" /><small>{i18n.t("code.newRepo.executor")}</small></span>
                    </>
                  ) : null}
                </span>
              </button>
            ))}
          </div>
        </main>
        <footer>
          <Button minimal icon="document-open" onClick={() => window.open("https://www.palantir.com/docs/foundry/transforms-python/", "_blank", "noopener,noreferrer")}>
            {i18n.t("code.newRepo.viewDocumentation")}
          </Button>
          <Button disabled={creating} onClick={onClose}>{i18n.t("code.newRepo.skipBlank")}</Button>
        </footer>
      </section>
    </div>
  );
}

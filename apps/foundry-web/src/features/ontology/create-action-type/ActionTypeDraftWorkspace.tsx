import { Button, Icon, Tag } from "@blueprintjs/core";
import type { MessageKey } from "../../../i18n";
import { useI18n } from "../../../i18n/context";
import type { OntologyActionTypeCreateRequest } from "../../../shared/types";
import "../object-detail/ObjectTypeDetail.css";
import "./ActionTypeDraftWorkspace.css";

const actionTypeDraftNavItems: Array<{ icon: string; labelKey: MessageKey; active?: boolean; disabled?: boolean; divider?: boolean }> = [
  { icon: "panel-stats", labelKey: "actionTypeDraft.nav.overview", active: true },
  { icon: "git-branch", labelKey: "actionTypeDraft.nav.rules", disabled: true },
  { icon: "properties", labelKey: "actionTypeDraft.nav.parameters", disabled: true },
  { icon: "application", labelKey: "actionTypeDraft.nav.userInterface", disabled: true },
  { icon: "applications", labelKey: "actionTypeDraft.nav.capabilities", disabled: true },
  { icon: "shield", labelKey: "actionTypeDraft.nav.security", disabled: true },
  { icon: "endorsed", labelKey: "actionTypeDraft.nav.submissionCriteria", disabled: true },
  { icon: "time", labelKey: "actionTypeDraft.nav.automations", disabled: true },
  { icon: "history", labelKey: "actionTypeDraft.nav.history", divider: true, disabled: true },
  { icon: "data-lineage", labelKey: "actionTypeDraft.nav.observability", disabled: true }
];

export function ActionTypeDraftWorkspace({
  actionName,
  request,
  onBack
}: {
  actionName: string;
  request: OntologyActionTypeCreateRequest;
  onBack: () => void;
}) {
  const i18n = useI18n();
  const displayName = actionName.trim() || i18n.t("actionTypeWizard.newActionName");
  const functionTitle = request.publishedFunction?.title;
  return (
    <section className="ontology-object-workspace action-type-draft-workspace">
      <aside className="object-detail-sidebar action-type-draft-sidebar">
        <button className="object-detail-back" onClick={onBack} type="button">
          <Icon icon="arrow-left" />
          <span>{i18n.t("actionTypeDraft.home")}</span>
        </button>
        <div className="object-detail-selected action-type-draft-selected">
          <span className="object-detail-selected__icon">
            <Icon icon="clean" />
          </span>
          <span>
            <strong>{displayName}</strong>
            <small>{i18n.t("actionTypeDraft.typeLabel")}</small>
          </span>
          <Icon className="action-type-draft-issue" icon="error" />
        </div>
        <nav className="object-detail-nav" aria-label={i18n.t("actionTypeDraft.navLabel")}>
          {actionTypeDraftNavItems.map((item) => (
            <button
              className={[
                "object-detail-nav__item",
                item.active ? "active" : "",
                item.disabled ? "disabled" : "",
                item.divider ? "with-divider" : ""
              ].filter(Boolean).join(" ")}
              disabled={item.disabled}
              key={item.labelKey}
              type="button"
            >
              <Icon icon={item.icon as never} />
              <span>{i18n.t(item.labelKey)}</span>
            </button>
          ))}
        </nav>
      </aside>
      <main className="object-detail-main action-type-draft-main">
        <header className="object-detail-main__header">
          <div className="object-detail-title">
            <span className="object-detail-title__icon">
              <Icon icon="clean" />
            </span>
            <div>
              <h2>{displayName}</h2>
              <p>{i18n.t("actionTypeDraft.typeLabel")}</p>
            </div>
          </div>
          <div className="object-detail-main__actions">
            <Button
              className="object-detail-menu-button object-detail-open-button"
              disabled
              outlined
              text={i18n.t("detail.actionsMenu")}
              title={i18n.t("actionTypeDraft.setOnSave")}
            />
          </div>
        </header>
        <section className="action-type-draft-overview" aria-label={i18n.t("actionTypeDraft.nav.overview")}>
          <div className="action-type-draft-fields">
            <div>
              <span>{i18n.t("actionTypeDraft.description")}</span>
              <strong>{i18n.t("actionTypeDraft.descriptionPlaceholder")}</strong>
            </div>
            <div>
              <span>{i18n.t("actionTypeDraft.toolDescription")}</span>
              <strong>{i18n.t("actionTypeDraft.noToolDescription")}</strong>
            </div>
            {functionTitle ? (
              <div>
                <span>{i18n.t("actionTypeDraft.functionBinding")}</span>
                <strong>{functionTitle}</strong>
              </div>
            ) : null}
          </div>
          <aside className="action-type-draft-status">
            <div>
              <span>{i18n.t("actionTypeDraft.status")}</span>
              <Tag minimal intent="warning">{i18n.t("actionTypeDraft.experimental")}</Tag>
            </div>
            <div>
              <span>{i18n.t("actionTypeDraft.rid")}</span>
              <strong>{i18n.t("actionTypeDraft.setOnSave")}</strong>
            </div>
          </aside>
        </section>
      </main>
    </section>
  );
}

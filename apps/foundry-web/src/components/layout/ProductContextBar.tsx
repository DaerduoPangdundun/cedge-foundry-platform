import { Icon } from "@blueprintjs/core";
import type { ReactNode } from "react";
import { useI18n } from "../../i18n/context";
import type { SectionId } from "../../shared/types";
import { ProductRailIcon } from "./ProductRailIcon";

type ProductContextBarProps = {
  activeSection: SectionId;
  actions?: ReactNode;
  contextName: string;
  crumb?: ReactNode;
  menu?: ReactNode;
  sectionIcon: string;
  sectionTitle: string;
};

export function ProductContextBar({
  activeSection,
  actions,
  contextName,
  crumb,
  menu,
  sectionIcon,
  sectionTitle
}: ProductContextBarProps) {
  const i18n = useI18n();
  const pathLabel = activeSection === "analysis"
    ? i18n.t("appContext.analysisPath")
    : i18n.t("appContext.applicationPath");

  return (
    <section className="product-context-bar" aria-label={i18n.t("appContext.label")}>
      <div className="product-context-bar__inner">
        <div className="product-context-bar__body">
          <div className="product-context-bar__crumb">
            {crumb ?? (
              <>
                <ProductRailIcon icon="folder-close" />
                <span>{contextName}</span>
                <Icon icon="chevron-right" aria-hidden="true" />
                <strong>{sectionTitle}</strong>
              </>
            )}
          </div>
          <div className="product-context-bar__menu" aria-label={i18n.t("appContext.menuLabel")}>
            {menu ?? (
              <>
                <span className="product-context-bar__menu-item">
                  {i18n.t("appContext.file")}
                  <Icon icon="caret-down" aria-hidden="true" />
                </span>
                <span className="product-context-bar__menu-item">
                  {i18n.t("appContext.help")}
                  <Icon icon="caret-down" aria-hidden="true" />
                </span>
                <span className="product-context-bar__menu-item product-context-bar__menu-item--path">
                  <ProductRailIcon icon={activeSection === "analysis" ? "timeline-line-chart" : sectionIcon} />
                  {pathLabel}
                </span>
              </>
            )}
          </div>
        </div>
        {actions ? <div className="product-context-bar__actions">{actions}</div> : null}
      </div>
    </section>
  );
}

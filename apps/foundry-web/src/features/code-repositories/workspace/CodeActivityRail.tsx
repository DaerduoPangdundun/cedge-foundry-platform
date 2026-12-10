import { Icon } from "@blueprintjs/core";
import type { I18nApi } from "../../../i18n";
import type { CodeActivityView, CodeMode } from "../domain/codeTypes";

type CodeActivityRailProps = {
  activeView: CodeActivityView;
  i18n: I18nApi;
  onModeChange: (mode: CodeMode) => void;
  onViewChange: (view: CodeActivityView) => void;
  availableViews?: CodeActivityView[];
  allowBranches?: boolean;
  allowExternalSystems?: boolean;
  onSettings?: () => void;
};

export function CodeActivityRail({
  activeView,
  i18n,
  onModeChange,
  onViewChange,
  availableViews,
  allowBranches = true,
  allowExternalSystems = true,
  onSettings
}: CodeActivityRailProps) {
  return (
    <aside className="code-activity">
      {[
        { id: "files", icon: "document", label: i18n.t("code.explorer.files") },
        { id: "search", icon: "search", label: i18n.t("code.libraries.search") },
        { id: "libraries", icon: "briefcase", label: i18n.t("code.libraries.title") },
        { id: "resourceImports", icon: "import", label: "Resource imports" },
        { id: "sourceControl", icon: "changes", label: i18n.t("code.activity.sourceControl") }
      ].filter(item => !availableViews || availableViews.includes(item.id as CodeActivityView)).map((item) => (
        <button
          aria-label={item.label}
          className={activeView === item.id ? "active" : ""}
          data-tooltip={item.label}
          key={item.id}
          onClick={() => onViewChange(item.id as CodeActivityView)}
          title={item.label}
          type="button"
        >
          <Icon icon={item.icon as never} />
        </button>
      ))}
      {[
        { icon: "git-branch", enabled: allowBranches, label: i18n.t("code.activity.branches"), onClick: () => onModeChange("branches") },
        { icon: "globe-network", enabled: allowExternalSystems, label: i18n.t("code.activity.externalSystems"), onClick: () => onViewChange("externalSystems") },
        { icon: "cog", enabled: Boolean(onSettings), label: i18n.t("code.tab.settings"), onClick: onSettings }
      ].filter(item => item.enabled).map((item) => (
        <button aria-label={item.label} data-tooltip={item.label} key={item.icon} title={item.label} type="button" onClick={item.onClick}>
          <Icon icon={item.icon as never} />
        </button>
      ))}
    </aside>
  );
}

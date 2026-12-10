import { Button, Icon } from "@blueprintjs/core";
import { useI18n } from "../../../i18n/context";
import {
  resourceManagementNavigationGroups,
  type ResourceManagementViewId
} from "../model/ResourceManagementNavigation";

export function ResourceManagementSidebar({
  activeView,
  loading,
  onRefresh,
  onViewChange
}: {
  activeView: ResourceManagementViewId;
  loading: boolean;
  onRefresh: () => void;
  onViewChange: (view: ResourceManagementViewId) => void;
}) {
  const i18n = useI18n();
  return (
    <aside className="resource-management-sidebar" aria-label={i18n.t("resourceManagement.sidebarAria")}>
      <div className="resource-management-brand">
        <span className="resource-management-brand-mark" aria-hidden="true" />
      </div>

      <div className="resource-management-navigation">
        {resourceManagementNavigationGroups.map((group) => (
          <div className="resource-management-nav-group" key={group.id}>
            <div className="resource-management-side-label" aria-hidden="true" />
            <nav aria-label={i18n.t(group.labelKey)} className="resource-management-side-nav">
              {group.items.map((item) => (
                <button
                  aria-label={i18n.t(item.labelKey)}
                  aria-current={activeView === item.id ? "page" : undefined}
                  className={activeView === item.id ? "is-active" : ""}
                  key={item.id}
                  onClick={() => onViewChange(item.id)}
                  title={i18n.t(item.labelKey)}
                  type="button"
                >
                  <Icon icon={item.icon as never} />
                </button>
              ))}
            </nav>
          </div>
        ))}
      </div>

      <div className="resource-management-sidebar-footer">
        <Button aria-label={i18n.t("resourceManagement.refresh")} fill icon="refresh" loading={loading} minimal onClick={onRefresh} title={i18n.t("resourceManagement.refresh")} />
      </div>
    </aside>
  );
}

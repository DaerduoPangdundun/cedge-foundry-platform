import { Icon, type IconName } from "@blueprintjs/core";
import type { ReactNode } from "react";

export function AccountSettingsSectionHeader({ icon, title, description, action }: {
  icon: IconName;
  title: string;
  description: string;
  action?: ReactNode;
}) {
  return (
    <header className="account-center-section-header">
      <span className="account-center-section-icon"><Icon icon={icon} /></span>
      <div>
        <h3>{title}</h3>
        <p>{description}</p>
      </div>
      {action ? <div className="account-center-section-action">{action}</div> : null}
    </header>
  );
}

import { Button, Icon, type IconName } from "@blueprintjs/core";

export function MachineryDrawerHeader({
  closeLabel,
  icon,
  onClose,
  title,
}: {
  closeLabel: string;
  icon: IconName;
  onClose: () => void;
  title: string;
}) {
  return (
    <header className="machinery-drawer-header">
      <div className="machinery-drawer-header-main">
        <span aria-hidden="true" className="machinery-drawer-header-icon">
          <Icon icon={icon} size={16} />
        </span>
        <h4>{title}</h4>
      </div>
      <Button
        aria-label={closeLabel}
        className="machinery-drawer-header-close"
        icon="cross"
        minimal
        onClick={onClose}
        small
        title={closeLabel}
      />
    </header>
  );
}

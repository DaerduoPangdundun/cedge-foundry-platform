import { Button, Icon } from "@blueprintjs/core";
import { MACHINERY_PANEL_ICONS } from "./machineryIconography";

export function MachineryToolboxHeading({
  closeLabel,
  label,
  onClose,
}: {
  closeLabel: string;
  label: string;
  onClose: () => void;
}) {
  return (
    <header className="machinery-toolbox-heading">
      <div className="machinery-toolbox-heading-main">
        <span aria-hidden="true" className="machinery-toolbox-heading-icon">
          <Icon icon={MACHINERY_PANEL_ICONS.navigation} size={16} />
        </span>
        <strong>{label}</strong>
      </div>
      <Button
        aria-label={closeLabel}
        className="machinery-toolbox-close"
        icon="cross"
        minimal
        onClick={onClose}
        small
        title={closeLabel}
      />
    </header>
  );
}

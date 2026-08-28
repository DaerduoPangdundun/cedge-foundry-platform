import { Button } from "@blueprintjs/core";
import type { ReactNode } from "react";
import {
  MACHINERY_ELEMENT_ICONS,
  type MachineryElementIconKind,
} from "./machineryIconography";

const TOOLBOX_CREATE_KIND_ATTRIBUTE: Record<MachineryElementIconKind, string> = {
  action: "action",
  automation: "automation",
  rootProcess: "root-process",
  state: "state",
  subprocess: "subprocess",
};

export function MachineryToolboxCreateButton({
  children,
  disabled = false,
  kind,
  onClick,
}: {
  children: ReactNode;
  disabled?: boolean;
  kind: MachineryElementIconKind;
  onClick: () => void;
}) {
  return (
    <Button
      alignText="left"
      className="machinery-toolbox-create-action"
      data-machinery-create-kind={TOOLBOX_CREATE_KIND_ATTRIBUTE[kind]}
      disabled={disabled}
      icon={MACHINERY_ELEMENT_ICONS[kind]}
      minimal
      onClick={onClick}
      rightIcon="plus"
    >
      {children}
    </Button>
  );
}

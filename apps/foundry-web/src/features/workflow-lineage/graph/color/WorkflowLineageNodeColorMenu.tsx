import { Button } from "@blueprintjs/core";
import type { WorkflowLineageCustomColorGroup } from "#shared/workflow-lineage";
import type { I18nApi } from "../../../../i18n";
import {
  workflowLineageCustomColorPalette,
  type WorkflowLineageNodeColorContextMenu
} from "./useWorkflowLineageCustomColors";

export function WorkflowLineageNodeColorMenu({
  context,
  customColorGroups,
  i18n,
  onAssign,
  onClear,
  onCreate
}: {
  context: WorkflowLineageNodeColorContextMenu;
  customColorGroups: readonly WorkflowLineageCustomColorGroup[];
  i18n: I18nApi;
  onAssign: (nodeIds: readonly string[], groupId: string) => void;
  onClear: (nodeIds: readonly string[]) => void;
  onCreate: (nodeIds: readonly string[], color: string) => void;
}) {
  return (
    <div
      aria-label={i18n.t("workflowLineage.customColor.menu")}
      className="workflow-lineage-node-color-menu workflow-lineage-floating-ui"
      role="menu"
      style={{ left: context.left, top: context.top }}
    >
      {customColorGroups.length ? (
        <>
          <strong>{i18n.t("workflowLineage.customColor.existingGroups")}</strong>
          <div className="workflow-lineage-node-color-groups">
            {customColorGroups.map((group) => (
              <Button
                alignText="left"
                key={group.id}
                minimal
                onClick={() => onAssign(context.nodeIds, group.id)}
                small
              >
                <i aria-hidden style={{ backgroundColor: group.color }} />
                {group.name}
              </Button>
            ))}
          </div>
        </>
      ) : null}
      <strong>{i18n.t("workflowLineage.customColor.newGroup")}</strong>
      <div className="workflow-lineage-node-color-palette">
        {workflowLineageCustomColorPalette.map((color) => (
          <button
            aria-label={i18n.t("workflowLineage.customColor.createWithColor", { color })}
            key={color}
            onClick={() => onCreate(context.nodeIds, color)}
            style={{ backgroundColor: color }}
            type="button"
          />
        ))}
      </div>
      <Button
        alignText="left"
        icon="eraser"
        minimal
        onClick={() => onClear(context.nodeIds)}
        small
      >
        {i18n.t("workflowLineage.customColor.clear")}
      </Button>
    </div>
  );
}

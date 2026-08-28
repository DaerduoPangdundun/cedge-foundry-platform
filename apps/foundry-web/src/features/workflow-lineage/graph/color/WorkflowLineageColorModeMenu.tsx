import { Menu, MenuDivider, MenuItem } from "@blueprintjs/core";
import { Fragment } from "react";
import type { WorkflowLineageGraphColorMode } from "#shared/workflow-lineage";
import type { I18nApi, MessageKey } from "../../../../i18n";

const colorModeGroups = [
  {
    id: "general",
    modes: ["nodeType", "custom"]
  },
  {
    id: "permissions",
    modes: ["ontologyPermission", "resourcePermission"]
  },
  {
    id: "usage",
    modes: [
      "usage",
      "outOfDateFunctions",
      "applicationViews",
      "ontologyStatus",
      "actionRule",
      "automationExpiration",
      "lastModified"
    ]
  },
  {
    id: "organization",
    modes: ["folder", "project", "portfolio", "functionsRepository"]
  }
] as const satisfies ReadonlyArray<{
  id: "general" | "permissions" | "usage" | "organization";
  modes: ReadonlyArray<WorkflowLineageGraphColorMode>;
}>;

export type WorkflowLineageColorModeMenuProps = {
  actionRuleAvailable: boolean;
  aipUsageAvailable: boolean;
  availableMetadataColorModes: ReadonlySet<WorkflowLineageGraphColorMode>;
  colorMode: WorkflowLineageGraphColorMode;
  i18n: I18nApi;
  ontologyStatusAvailable: boolean;
  onColorModeChange: (mode: WorkflowLineageGraphColorMode) => void;
};

export function WorkflowLineageColorModeMenu({
  actionRuleAvailable,
  aipUsageAvailable,
  availableMetadataColorModes,
  colorMode,
  i18n,
  ontologyStatusAvailable,
  onColorModeChange
}: WorkflowLineageColorModeMenuProps) {
  return (
    <Menu>
      {colorModeGroups.map((group) => (
        <Fragment key={group.id}>
          <MenuDivider title={i18n.t(`workflowLineage.colorMode.group.${group.id}` as MessageKey)} />
          {group.modes.map((mode) => {
            const disabled = colorModeUnavailable({
              actionRuleAvailable,
              availableMetadataColorModes,
              mode,
              ontologyStatusAvailable
            });
            return (
              <MenuItem
                active={colorMode === mode}
                disabled={disabled}
                icon={colorModeIcon(mode)}
                key={mode}
                labelElement={disabled ? i18n.t("workflowLineage.colorMode.noData") : undefined}
                onClick={() => onColorModeChange(mode)}
                text={i18n.t(`workflowLineage.colorMode.${mode}` as MessageKey)}
              />
            );
          })}
          {group.id === "usage" ? (
            <MenuItem
              active={colorMode === "modelRequests" || colorMode === "tokenUsage"}
              disabled={!aipUsageAvailable}
              icon="predictive-analysis"
              text={i18n.t("workflowLineage.colorMode.modelUsage")}
            >
              <MenuItem
                active={colorMode === "modelRequests"}
                icon="predictive-analysis"
                onClick={() => onColorModeChange("modelRequests")}
                text={i18n.t("workflowLineage.colorMode.modelRequests")}
              />
              <MenuItem
                active={colorMode === "tokenUsage"}
                icon="numerical"
                onClick={() => onColorModeChange("tokenUsage")}
                text={i18n.t("workflowLineage.colorMode.tokenUsage")}
              />
            </MenuItem>
          ) : null}
        </Fragment>
      ))}
    </Menu>
  );
}

function colorModeUnavailable({
  actionRuleAvailable,
  availableMetadataColorModes,
  mode,
  ontologyStatusAvailable
}: {
  actionRuleAvailable: boolean;
  availableMetadataColorModes: ReadonlySet<WorkflowLineageGraphColorMode>;
  mode: WorkflowLineageGraphColorMode;
  ontologyStatusAvailable: boolean;
}) {
  if (mode === "ontologyStatus") return !ontologyStatusAvailable;
  if (mode === "actionRule") return !actionRuleAvailable;
  if (
    mode === "nodeType"
    || mode === "custom"
    || mode === "ontologyPermission"
    || mode === "resourcePermission"
  ) return false;
  return !availableMetadataColorModes.has(mode);
}

function colorModeIcon(mode: WorkflowLineageGraphColorMode) {
  if (mode === "nodeType") return "diagram-tree";
  if (mode === "custom") return "style";
  if (mode === "ontologyStatus") return "tag";
  if (mode === "ontologyPermission") return "shield";
  if (mode === "resourcePermission") return "lock";
  if (mode === "actionRule") return "endorsed";
  return "tint";
}

import { Button, Icon, Popover, Tag } from "@blueprintjs/core";
import { useEffect, useState, type DragEvent } from "react";
import type { WorkflowLineageGraphColorMode } from "#shared/workflow-lineage";
import type { I18nApi } from "../../../../i18n";
import {
  WorkflowLineageColorModeMenu,
  type WorkflowLineageColorModeMenuProps
} from "./WorkflowLineageColorModeMenu";
import type { WorkflowLineageGraphLegendItem } from "./useWorkflowLineageGraphLegend";

type WorkflowLineageColorLegendProps = WorkflowLineageColorModeMenuProps & {
  colorModeLabel: string;
  items: readonly WorkflowLineageGraphLegendItem[];
  securityPrincipalLabel?: string;
  startCollapsed?: boolean;
  onAddCustomColorGroup: () => void;
  onColorGroupDragStart: (event: DragEvent<HTMLElement>, groupId: string) => void;
  onOpenSecurityAnalysis: () => void;
};

export function WorkflowLineageColorLegend({
  actionRuleAvailable,
  aipUsageAvailable,
  availableMetadataColorModes,
  colorMode,
  colorModeLabel,
  i18n,
  items,
  ontologyStatusAvailable,
  securityPrincipalLabel,
  startCollapsed = false,
  onAddCustomColorGroup,
  onColorGroupDragStart,
  onColorModeChange,
  onOpenSecurityAnalysis
}: WorkflowLineageColorLegendProps) {
  const securityMode = colorMode === "ontologyPermission" || colorMode === "resourcePermission";
  const [expanded, setExpanded] = useState(() =>
    !startCollapsed && (typeof window === "undefined" || !window.matchMedia?.("(max-width: 720px)").matches)
  );

  useEffect(() => {
    const media = window.matchMedia?.("(max-width: 720px)");
    if (!media) return;
    const syncExpandedState = (event: MediaQueryListEvent | MediaQueryList) => {
      setExpanded(!startCollapsed && !event.matches);
    };
    syncExpandedState(media);
    media.addEventListener("change", syncExpandedState);
    return () => media.removeEventListener("change", syncExpandedState);
  }, [startCollapsed]);

  return (
    <section
      className="workflow-lineage-color-legend-panel workflow-lineage-floating-ui"
      aria-label={i18n.t("workflowLineage.colorMode.label", { mode: colorModeLabel })}
    >
      <header className="workflow-lineage-color-legend-header">
        <Popover
          placement="bottom-end"
          content={(
            <WorkflowLineageColorModeMenu
              actionRuleAvailable={actionRuleAvailable}
              aipUsageAvailable={aipUsageAvailable}
              availableMetadataColorModes={availableMetadataColorModes}
              colorMode={colorMode}
              i18n={i18n}
              ontologyStatusAvailable={ontologyStatusAvailable}
              onColorModeChange={onColorModeChange}
            />
          )}
        >
          <Button
            alignText="left"
            className="workflow-lineage-color-mode-selector"
            fill
            icon="tint"
            minimal
            text={colorModeLabel}
          />
        </Popover>
        <Button
          aria-expanded={expanded}
          aria-label={expanded
            ? i18n.t("workflowLineage.collapseResources")
            : i18n.t("workflowLineage.expandResources")}
          className="workflow-lineage-color-legend-toggle"
          icon={expanded ? "chevron-up" : "chevron-down"}
          minimal
          onClick={() => setExpanded((current) => !current)}
          small
        />
      </header>

      {expanded && securityMode ? (
        <Button
          alignText="left"
          className="workflow-lineage-color-legend-security"
          icon="user"
          minimal
          onClick={onOpenSecurityAnalysis}
          small
          text={securityPrincipalLabel ?? i18n.t("workflowLineage.security.viewAsUser")}
        />
      ) : null}

      {expanded && (items.length || colorMode === "custom") ? (
        <div className="workflow-lineage-color-legend-body">
          {items.length ? (
            <div className="workflow-lineage-color-legend-items workflow-lineage-color-legend">
              {items.map((item) => (
                <span
                  draggable={colorMode === "custom"}
                  key={item.value}
                  title={item.label}
                  onDragStart={colorMode === "custom"
                    ? (event) => onColorGroupDragStart(event, item.value)
                    : undefined}
                >
                  {item.icon ? (
                    <i className="workflow-lineage-color-legend-icon" aria-hidden style={item.color ? { color: item.color } : undefined}>
                      <Icon icon={item.icon} />
                    </i>
                  ) : (
                    <i
                      className={`mode-${colorMode} value-${item.value}`}
                      aria-hidden
                      style={item.color ? { backgroundColor: item.color } : undefined}
                    />
                  )}
                  <small>{item.label}</small>
                  <Tag minimal>{i18n.number(item.count)}</Tag>
                </span>
              ))}
            </div>
          ) : null}

          {colorMode === "custom" ? (
            <div className="workflow-lineage-color-legend-add">
              <Button icon="plus" onClick={onAddCustomColorGroup} outlined small>
                {i18n.t("workflowLineage.customColor.add")}
              </Button>
            </div>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}

import { Button, Icon, Menu, MenuItem, Popover } from "@blueprintjs/core";
import type { I18nApi } from "../../../i18n";
import type { WorkflowLineageOntologyContext } from "../domain/WorkflowLineageOntologyContext";

export function WorkflowLineageOntologySelector({
  contexts,
  i18n,
  selectedOntologyId,
  onSelect
}: {
  contexts: readonly WorkflowLineageOntologyContext[];
  i18n: I18nApi;
  selectedOntologyId: string;
  onSelect: (ontologyId: string) => void;
}) {
  if (contexts.length < 2) return null;
  const selected = contexts.find((context) => context.id === selectedOntologyId) ?? contexts[0];
  if (!selected) return null;
  const label = i18n.t("workflowLineage.ontology.selector", { ontology: selected.name });
  return (
    <div className="workflow-lineage-ontology-selector workflow-lineage-floating-ui">
      <Popover
        placement="bottom-end"
        content={<Menu aria-label={i18n.t("workflowLineage.ontology.available")}>
          {contexts.map((context) => (
            <MenuItem
              active={context.id === selected.id}
              icon="cube"
              key={context.id}
              onClick={() => onSelect(context.id)}
              text={context.name}
            />
          ))}
        </Menu>}
      >
        <Button
          aria-label={label}
          className="workflow-lineage-ontology-selector-button"
          minimal
          title={label}
        >
          <Icon className="workflow-lineage-ontology-selector-cube" icon="cube" />
          <Icon className="workflow-lineage-ontology-selector-warning" icon="warning-sign" />
        </Button>
      </Popover>
    </div>
  );
}

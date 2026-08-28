import { Button, FormGroup, HTMLSelect, Icon, InputGroup, Tag, TextArea } from "@blueprintjs/core";
import type { Dispatch, SetStateAction } from "react";
import { useI18n } from "../../../i18n/context";
import {
  AGENT_MEMORY_LOGIC_ONTOLOGIES,
  type LogicExecutionMode
} from "./longTurnMemoryLogicDemoModel";

export function LongTurnMemoryLogicConfigTool({
  logicBoundOntologyId,
  logicExecutionMode,
  logicFunctionApiName,
  logicFunctionDisplayName,
  logicFunctionDocumentation,
  setLogicBoundOntologyId,
  setLogicExecutionMode,
  setLogicFunctionApiName,
  setLogicFunctionDisplayName,
  setLogicFunctionDocumentation
}: {
  logicBoundOntologyId: string;
  logicExecutionMode: LogicExecutionMode;
  logicFunctionApiName: string;
  logicFunctionDisplayName: string;
  logicFunctionDocumentation: string;
  setLogicBoundOntologyId: Dispatch<SetStateAction<string>>;
  setLogicExecutionMode: Dispatch<SetStateAction<LogicExecutionMode>>;
  setLogicFunctionApiName: Dispatch<SetStateAction<string>>;
  setLogicFunctionDisplayName: Dispatch<SetStateAction<string>>;
  setLogicFunctionDocumentation: Dispatch<SetStateAction<string>>;
}) {
  const i18n = useI18n();
  const logicBoundOntology = AGENT_MEMORY_LOGIC_ONTOLOGIES.find((ontology) => ontology.id === logicBoundOntologyId)
    ?? AGENT_MEMORY_LOGIC_ONTOLOGIES[0];
  function ontologyLabel(ontology: (typeof AGENT_MEMORY_LOGIC_ONTOLOGIES)[number]): string {
    return "labelKey" in ontology ? i18n.t(ontology.labelKey) : ontology.label;
  }

  return (
    <>
<header>
  <div>
    <strong>{i18n.t("aipControl.longTurnMemory.logicConfiguration")}</strong>
    <Tag minimal icon="floppy-disk">{i18n.t("aipControl.longTurnMemory.logicSaved")}</Tag>
  </div>
  <p>{i18n.t("aipControl.longTurnMemory.logicConfigurationHint")}</p>
</header>
<section className="aip-control-long-turn-logic-config-section">
  <strong>{i18n.t("aipControl.longTurnMemory.boundOntologies")}</strong>
  <FormGroup
    label={i18n.t("aipControl.longTurnMemory.selectOntology")}
    labelFor="agent-memory-logic-ontology"
    helperText={i18n.t("aipControl.longTurnMemory.selectOntologyHint")}
  >
    <HTMLSelect
      id="agent-memory-logic-ontology"
      fill
      value={logicBoundOntologyId}
      onChange={(event) => setLogicBoundOntologyId(event.currentTarget.value)}
    >
      {AGENT_MEMORY_LOGIC_ONTOLOGIES.map((ontology) => (
        <option key={ontology.id} value={ontology.id}>{ontologyLabel(ontology)}</option>
      ))}
    </HTMLSelect>
  </FormGroup>
  <Tag icon={logicBoundOntology.icon} minimal>{ontologyLabel(logicBoundOntology)}</Tag>
</section>
<section className="aip-control-long-turn-logic-config-section">
  <strong>{i18n.t("aipControl.longTurnMemory.functionDetails")}</strong>
  <FormGroup label={i18n.t("aipControl.longTurnMemory.name")} labelFor="agent-memory-logic-function-name">
    <InputGroup
      id="agent-memory-logic-function-name"
      value={logicFunctionDisplayName}
      onChange={(event) => setLogicFunctionDisplayName(event.currentTarget.value)}
    />
  </FormGroup>
  <FormGroup
    label={i18n.t("aipControl.longTurnMemory.apiName")}
    labelFor="agent-memory-logic-api-name"
    helperText={i18n.t("aipControl.longTurnMemory.apiNameHint")}
  >
    <InputGroup
      id="agent-memory-logic-api-name"
      rightElement={<Icon icon="tick" color="#2f7d32" />}
      value={logicFunctionApiName}
      onChange={(event) => setLogicFunctionApiName(event.currentTarget.value)}
    />
  </FormGroup>
  <FormGroup
    label={i18n.t("aipControl.longTurnMemory.documentation")}
    labelFor="agent-memory-logic-documentation"
    helperText={i18n.t("aipControl.longTurnMemory.documentationHint")}
  >
    <TextArea
      id="agent-memory-logic-documentation"
      fill
      rows={3}
      value={logicFunctionDocumentation}
      onChange={(event) => setLogicFunctionDocumentation(event.currentTarget.value)}
    />
  </FormGroup>
</section>
<section className="aip-control-long-turn-logic-config-section">
  <strong>{i18n.t("aipControl.longTurnMemory.executionModeSettings")}</strong>
  <div className="aip-control-long-turn-logic-execution-modes">
    {(["user", "project"] as const).map((mode) => (
      <Button
        key={mode}
        className={logicExecutionMode === mode ? "is-active" : undefined}
        minimal
        onClick={() => setLogicExecutionMode(mode)}
      >
        <Icon icon={mode === "user" ? "user" : "briefcase"} />
        <span>
          <strong>{i18n.t(`aipControl.longTurnMemory.executionMode.${mode}`)}</strong>
          <small>{i18n.t(`aipControl.longTurnMemory.executionMode.${mode}Hint`)}</small>
        </span>
        <Icon icon={logicExecutionMode === mode ? "small-tick" : "circle"} />
      </Button>
    ))}
  </div>
</section>
    </>
  );
}

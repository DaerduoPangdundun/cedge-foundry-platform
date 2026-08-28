import { Button, Callout, Icon, InputGroup, Intent, Tag } from "@blueprintjs/core";
import type { Dispatch, SetStateAction } from "react";
import { useI18n } from "../../../i18n/context";
import type { PublishedAgentSummary } from "./longTurnMemoryAgentDemoModel";
import {
  AGENT_MEMORY_ACTION_TYPES,
  AGENT_MEMORY_FORM_PARAMETERS,
  AGENT_MEMORY_FUNCTION_CODE,
  AGENT_MEMORY_ONTOLOGY_PROPERTIES,
  AGENT_MEMORY_RULE_MAPPINGS,
  type ActionPreviewMode,
  type FunctionCodeTab
} from "./longTurnMemoryAgentMemoryActionModel";

export function LongTurnMemoryAgentMemoryActionBuilder({
  actionPreviewMode,
  functionCodeTab,
  ontologySavedAt,
  publishedAgentSummary,
  setActionPreviewMode,
  setFunctionCodeTab,
  setOntologyReviewOpen
}: {
  actionPreviewMode: ActionPreviewMode;
  functionCodeTab: FunctionCodeTab;
  ontologySavedAt: string | null;
  publishedAgentSummary: PublishedAgentSummary;
  setActionPreviewMode: Dispatch<SetStateAction<ActionPreviewMode>>;
  setFunctionCodeTab: Dispatch<SetStateAction<FunctionCodeTab>>;
  setOntologyReviewOpen: Dispatch<SetStateAction<boolean>>;
}) {
  const i18n = useI18n();

  return (
<div className="aip-control-long-turn-ontology-contract">
  <header>
    <div>
      <strong>{i18n.t("aipControl.longTurnMemory.ontologyContractTitle")}</strong>
      <span>{i18n.t("aipControl.longTurnMemory.ontologyContractHint")}</span>
    </div>
    <div className="aip-control-long-turn-ontology-review-actions">
      {ontologySavedAt ? <Tag intent={Intent.SUCCESS} icon="tick-circle">{i18n.t("aipControl.longTurnMemory.ontologySaved")}</Tag> : null}
      <Tag minimal icon="git-branch">{i18n.t("aipControl.longTurnMemory.ontologyDraftEdits", { count: 42 })}</Tag>
      <Button icon="changes" small onClick={() => setOntologyReviewOpen(true)}>
        {i18n.t("aipControl.longTurnMemory.reviewChanges")}
      </Button>
    </div>
  </header>
  <div className="aip-control-long-turn-ontology-grid">
    <section className="aip-control-long-turn-ontology-overview">
      <div>
        <span className="control-panel-task-card-icon"><Icon icon="database" /></span>
        <div>
          <strong>{i18n.t("aipControl.longTurnMemory.agentMemoryObjectTypeName")}</strong>
          <em>{i18n.t("aipControl.longTurnMemory.agentMemoryObjectType")}</em>
        </div>
        <Tag intent={Intent.SUCCESS} icon="tick-circle">{i18n.t("aipControl.longTurnMemory.ontologyReady")}</Tag>
      </div>
      <dl>
        <div>
          <dt>{i18n.t("aipControl.longTurnMemory.apiName")}</dt>
          <dd>AgentMemory</dd>
        </div>
        <div>
          <dt>{i18n.t("aipControl.longTurnMemory.pluralName")}</dt>
          <dd>{i18n.t("aipControl.longTurnMemory.agentMemoryObjectTypePluralName")}</dd>
        </div>
        <div>
          <dt>{i18n.t("aipControl.longTurnMemory.backingDataset")}</dt>
          <dd>{publishedAgentSummary.datasetId}</dd>
        </div>
      </dl>
    </section>
    <section className="aip-control-long-turn-ontology-properties">
      <header>
        <strong>{i18n.t("aipControl.longTurnMemory.ontologyProperties")} <Tag minimal>{AGENT_MEMORY_ONTOLOGY_PROPERTIES.length}</Tag></strong>
        <span>{i18n.t("aipControl.longTurnMemory.columnsMapped", { count: AGENT_MEMORY_ONTOLOGY_PROPERTIES.length })}</span>
      </header>
      <div>
        {AGENT_MEMORY_ONTOLOGY_PROPERTIES.map((property) => {
          const columnLabel = "columnKey" in property ? i18n.t(property.columnKey) : property.column;

          return (
            <article key={property.id}>
              <Icon icon={property.icon} />
              <strong>{i18n.t(property.nameKey)}</strong>
              <span>{property.type}</span>
              <Tag minimal>{columnLabel}</Tag>
            </article>
          );
        })}
      </div>
    </section>
    <section className="aip-control-long-turn-ontology-actions">
      <header>
        <strong>{i18n.t("aipControl.longTurnMemory.actionTypes")} <Tag minimal>{AGENT_MEMORY_ACTION_TYPES.length}</Tag></strong>
        <span>{i18n.t("aipControl.longTurnMemory.actionTypesHint")}</span>
      </header>
      <div>
        {AGENT_MEMORY_ACTION_TYPES.map((action) => (
          <article key={action.id}>
            <Icon icon={action.icon} />
            <span>{i18n.t(action.nameKey)}</span>
            {action.count ? <Tag minimal intent={Intent.PRIMARY}>{action.count}</Tag> : null}
          </article>
        ))}
      </div>
    </section>
    <section className="aip-control-long-turn-ontology-vector">
      <header>
        <strong>{i18n.t("aipControl.longTurnMemory.embeddingProperty")}</strong>
        <Tag minimal icon="lab-test">{i18n.t("aipControl.experimental")}</Tag>
      </header>
      <dl>
        <div>
          <dt>{i18n.t("aipControl.longTurnMemory.baseType")}</dt>
          <dd>Vector</dd>
        </div>
        <div>
          <dt>{i18n.t("aipControl.longTurnMemory.dimensions")}</dt>
          <dd>1536</dd>
        </div>
        <div>
          <dt>{i18n.t("aipControl.longTurnMemory.similarityFunction")}</dt>
          <dd>{i18n.t("aipControl.longTurnMemory.cosineSimilarity")}</dd>
        </div>
        <div>
          <dt>{i18n.t("aipControl.longTurnMemory.quantization")}</dt>
          <dd>{i18n.t("aipControl.longTurnMemory.binaryQuantization")}</dd>
        </div>
      </dl>
    </section>
  </div>
  <section className="aip-control-long-turn-action-overview">
    <header>
      <strong>{i18n.t("aipControl.longTurnMemory.actionOverview")}</strong>
      <Tag minimal icon="flows">{i18n.t("aipControl.longTurnMemory.createAgentMemory")}</Tag>
    </header>
    <div>
      <div>
        <strong>{i18n.t("aipControl.longTurnMemory.actionInput")}</strong>
        <span>{i18n.t("aipControl.longTurnMemory.memoryText")}</span>
        <span>{i18n.t("aipControl.longTurnMemory.embedding")}</span>
        <span>{i18n.t("aipControl.longTurnMemory.memoryTitle")}</span>
        <span>{i18n.t("aipControl.longTurnMemory.createdAt")}</span>
      </div>
      <Icon icon="arrow-right" />
      <div>
        <strong>{i18n.t("aipControl.longTurnMemory.actionRules")}</strong>
        <span>{i18n.t("aipControl.longTurnMemory.actionCreatesObject")}</span>
        <small>{i18n.t("aipControl.longTurnMemory.actionSetsProperties")}</small>
      </div>
    </div>
  </section>
  <section className="aip-control-long-turn-action-rules">
    <header>
      <div>
        <strong>{i18n.t("aipControl.longTurnMemory.actionRulesMapping")}</strong>
        <span>{i18n.t("aipControl.longTurnMemory.actionRulesMappingHint")}</span>
      </div>
      <Tag minimal icon="warning-sign">{i18n.t("aipControl.longTurnMemory.validationWarning", { count: 1 })}</Tag>
    </header>
    <div className="aip-control-long-turn-rule-card">
      <header>
        <strong>{i18n.t("aipControl.longTurnMemory.createObjectRule")}</strong>
        <Tag minimal icon="cube-add">{i18n.t("aipControl.longTurnMemory.agentMemoryObjectTypeName")}</Tag>
      </header>
      <div className="aip-control-long-turn-rule-headings">
        <span>{i18n.t("aipControl.longTurnMemory.ruleProperty")}</span>
        <span>{i18n.t("aipControl.longTurnMemory.ruleMapTo")}</span>
      </div>
      <div className="aip-control-long-turn-rule-list">
        {AGENT_MEMORY_RULE_MAPPINGS.map((mapping) => (
          <article key={mapping.id}>
            <span><Icon icon={mapping.icon} />{i18n.t(mapping.propertyKey)}</span>
            <Icon icon="arrow-right" />
            <strong><Icon icon={mapping.icon} />{i18n.t(mapping.mapsToKey)}</strong>
          </article>
        ))}
      </div>
      <Button icon="add" fill minimal>
        {i18n.t("aipControl.longTurnMemory.addNewRule")}
      </Button>
    </div>
  </section>
  <section className="aip-control-long-turn-function-code">
    <header>
      <div>
        <strong>{i18n.t("aipControl.longTurnMemory.convertToFunctionCode")}</strong>
        <span>{i18n.t("aipControl.longTurnMemory.convertToFunctionCodeHint")}</span>
      </div>
      <Tag minimal icon="lab-test">{i18n.t("aipControl.experimental")}</Tag>
    </header>
    <div className="aip-control-long-turn-code-tabs" role="tablist" aria-label={i18n.t("aipControl.longTurnMemory.convertToFunctionCode")}>
      {([
        ["typescript-v1", "TypeScript v1", "code"] as const,
        ["python", "Python", "console"] as const,
        ["typescript-v2", "TypeScript v2", "code"] as const
      ]).map(([id, label, icon]) => (
        <Button
          key={id}
          className={functionCodeTab === id ? "is-active" : ""}
          minimal
          role="tab"
          aria-selected={functionCodeTab === id}
          onClick={() => setFunctionCodeTab(id)}
        >
          <Icon icon={icon} />
          {label}
        </Button>
      ))}
    </div>
    <pre><code>{AGENT_MEMORY_FUNCTION_CODE[functionCodeTab]}</code></pre>
  </section>
  <section className="aip-control-long-turn-parameter-preview">
    <div className="aip-control-long-turn-form-content">
      <header>
        <div>
          <strong>{i18n.t("aipControl.longTurnMemory.actionParametersTitle")}</strong>
          <span>{i18n.t("aipControl.longTurnMemory.actionParametersHint")}</span>
        </div>
        <Tag minimal icon="tick-circle">{i18n.t("aipControl.longTurnMemory.ontologyReady")}</Tag>
      </header>
      <div className="aip-control-long-turn-parameter-list">
        {AGENT_MEMORY_FORM_PARAMETERS.map((parameter) => (
          <article key={parameter.id}>
            <span className="aip-control-long-turn-drag-handle" aria-hidden="true">::</span>
            <Icon icon={parameter.icon} />
            <div>
              <strong>{i18n.t(parameter.nameKey)}</strong>
              <span>{parameter.type}</span>
            </div>
            <Tag minimal>{i18n.t("aipControl.longTurnMemory.usedInRules")}</Tag>
          </article>
        ))}
      </div>
      <div className="aip-control-long-turn-parameter-actions">
        <Button icon="add" minimal>{i18n.t("aipControl.longTurnMemory.addNewParameter")}</Button>
        <Button icon="panel-stats" minimal>{i18n.t("aipControl.longTurnMemory.addSection")}</Button>
      </div>
      <Callout icon="info-sign">
        {i18n.t("aipControl.longTurnMemory.submissionOptionsMoved")}
      </Callout>
    </div>
    <aside className="aip-control-long-turn-form-preview">
      <header>
        <strong>{i18n.t("aipControl.longTurnMemory.actionPreviewTitle")}</strong>
        <div className="aip-control-long-turn-preview-toggle" role="tablist" aria-label={i18n.t("aipControl.longTurnMemory.actionPreviewTitle")}>
          {([
            ["form", "formMode"] as const,
            ["table", "tableMode"] as const
          ]).map(([mode, labelKey]) => (
            <Button
              key={mode}
              className={actionPreviewMode === mode ? "is-active" : ""}
              minimal
              role="tab"
              aria-selected={actionPreviewMode === mode}
              onClick={() => setActionPreviewMode(mode)}
            >
              {i18n.t(`aipControl.longTurnMemory.${labelKey}`)}
            </Button>
          ))}
        </div>
      </header>
      {actionPreviewMode === "form" ? (
        <div className="aip-control-long-turn-action-form" role="tabpanel">
          <h4>{i18n.t("aipControl.longTurnMemory.createAgentMemory")}</h4>
          {AGENT_MEMORY_FORM_PARAMETERS.map((parameter) => (
            <label key={parameter.id}>
              <span>{i18n.t(parameter.nameKey)}<em>*</em></span>
              {parameter.id === "embedding" ? (
                <Button icon="add" minimal>
                  {i18n.t("aipControl.longTurnMemory.addItem")}
                </Button>
              ) : (
                <InputGroup readOnly value="" aria-label={i18n.t(parameter.nameKey)} />
              )}
            </label>
          ))}
          <footer>
            <Button minimal>{i18n.t("common.cancel")}</Button>
            <Button intent={Intent.PRIMARY}>{i18n.t("aipControl.longTurnMemory.submitAction")}</Button>
          </footer>
        </div>
      ) : (
        <div className="aip-control-long-turn-action-table" role="tabpanel">
          {AGENT_MEMORY_FORM_PARAMETERS.map((parameter) => (
            <span key={parameter.id}>{i18n.t(parameter.nameKey)}<em>{parameter.type}</em></span>
          ))}
        </div>
      )}
    </aside>
  </section>
  <section className="aip-control-long-turn-preview-table">
    <header>
      <strong>{i18n.t("aipControl.longTurnMemory.previewObjects")}</strong>
      <span>{i18n.t("aipControl.longTurnMemory.editsNotIncluded")}</span>
    </header>
    <div>
      {AGENT_MEMORY_ONTOLOGY_PROPERTIES.map((property) => (
        <span key={property.id}>{i18n.t(property.nameKey)}<em>{property.type}</em></span>
      ))}
    </div>
  </section>
</div>
  );
}

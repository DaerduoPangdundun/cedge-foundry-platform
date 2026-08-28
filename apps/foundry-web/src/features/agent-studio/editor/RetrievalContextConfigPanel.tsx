import {
  Button,
  Callout,
  Checkbox,
  FormGroup,
  HTMLSelect,
  Icon,
  InputGroup,
  Intent,
  NumericInput,
  Tag
} from "@blueprintjs/core";
import type {
  PlatformAgentApplicationVariable,
  PlatformAgentRetrievalContextBinding
} from "#shared/agents";
import type { AipRegisteredModel } from "#shared/aip-control";
import { useI18n } from "../../../i18n/context";
import {
  PROJECT_KNOWLEDGE_RETRIEVAL_LIMIT,
  PROJECT_KNOWLEDGE_RETRIEVAL_MAX_CONTEXT_CHARS,
  PROJECT_KNOWLEDGE_RETRIEVAL_SCORE_THRESHOLD
} from "./retrievalContextConfig";
import type { LogicFunctionToolOption, RuntimeObjectTypeOption } from "../model/types";

export function RetrievalContextConfigPanel({
  context,
  defaultEmbeddingModel,
  defaultEmbeddingModelRecord,
  enabledEmbeddingModelCount,
  loadingLogicFunctions,
  logicFunctionOptions,
  objectTypes,
  variables,
  onBack,
  onDelete,
  onRefreshLogicFunctions,
  onChange
}: {
  context: PlatformAgentRetrievalContextBinding;
  defaultEmbeddingModel: string | null;
  defaultEmbeddingModelRecord: AipRegisteredModel | null;
  enabledEmbeddingModelCount: number;
  loadingLogicFunctions: boolean;
  logicFunctionOptions: LogicFunctionToolOption[];
  objectTypes: RuntimeObjectTypeOption[];
  variables: PlatformAgentApplicationVariable[];
  onBack: () => void;
  onDelete: () => void;
  onRefreshLogicFunctions: () => void;
  onChange: (patch: Partial<PlatformAgentRetrievalContextBinding>) => void;
}) {
  const i18n = useI18n();
  const ontology = context.sourceType === "ontology";
  const functionBacked = context.sourceType === "function";
  const mode = context.mode ?? "relevant_chunks";
  const selectedObjectType = objectTypes.find((objectType) => objectType.id === context.objectTypeId);
  const objectSetVariables = variables.filter((variable) => variable.kind === "objectSet");
  const modelTags = [
    defaultEmbeddingModel
      ? i18n.t("agentStudio.retrievalContextEmbeddingModel", { model: defaultEmbeddingModel })
      : i18n.t("agentStudio.retrievalContextEmbeddingModelMissing"),
    ...(defaultEmbeddingModelRecord?.model
      ? [i18n.t("agentStudio.retrievalContextEndpointModel", { model: defaultEmbeddingModelRecord.model })]
      : []),
    i18n.t("agentStudio.automaticRetrievalEmbeddingSource", { source: "AIP Control" }),
    ...(defaultEmbeddingModelRecord?.provider
      ? [i18n.t("agentStudio.automaticRetrievalEmbeddingProvider", {
          provider: defaultEmbeddingModelRecord.provider
        })]
      : []),
    i18n.t("agentStudio.retrievalContextEmbeddingModelCount", {
      count: i18n.number(enabledEmbeddingModelCount)
    })
  ];
  return (
    <section className="agent-studio-editor__tool-config">
      <header className="agent-studio-editor__tool-config-backbar">
        <Button minimal icon="arrow-left" text={i18n.t("agentStudio.back")} onClick={onBack} />
      </header>
      <header className="agent-studio-editor__tool-config-heading">
        <span>
          <Icon icon={ontology ? "graph" : functionBacked ? "function" : "search-around"} />
          <strong>{context.title || i18n.t(functionBacked
            ? "agentStudio.retrievalContextFunctionTitle"
            : "agentStudio.retrievalContextLongTurnTitle")}</strong>
        </span>
        <Button minimal small icon="trash" aria-label={i18n.t("agentStudio.deleteRetrievalContext")} onClick={onDelete} />
      </header>
      <div className="agent-studio-editor__tool-config-body agent-studio-editor__retrieval-config">
        <FormGroup
          helperText={i18n.t("agentStudio.retrievalContextSourceHelp")}
          label={i18n.t("agentStudio.retrievalContextSourceLabel")}
        >
          <HTMLSelect
            fill
            id="agent-retrieval-source"
            value={context.sourceType}
            onChange={(event) => event.currentTarget.value === "ontology"
              ? onChange({
                  sourceType: "ontology",
                  title: i18n.t("agentStudio.retrievalContextOntologyTitle"),
                  ontologyInputMode: "static",
                  ontologyRetrievalMode: "fixed"
                })
              : event.currentTarget.value === "function"
                ? onChange({
                  sourceType: "function",
                  title: i18n.t("agentStudio.retrievalContextFunctionTitle"),
                  functionId: context.functionId || undefined,
                  applicationVariableIds: context.applicationVariableIds ?? []
                })
                : onChange({
                  sourceType: "long_turn_memory",
                  title: i18n.t("agentStudio.retrievalContextDocumentTitle"),
                  mode: "relevant_chunks"
                })}
          >
            <option value="long_turn_memory">{i18n.t("agentStudio.retrievalContextDocumentSource")}</option>
            <option value="ontology">{i18n.t("agentStudio.retrievalContextOntologySource")}</option>
            <option value="function">{i18n.t("agentStudio.retrievalContextFunctionSource")}</option>
          </HTMLSelect>
        </FormGroup>
        {ontology ? (
          <OntologyRetrievalSettings
            context={context}
            objectSetVariables={objectSetVariables}
            objectTypes={objectTypes}
            selectedObjectType={selectedObjectType}
            onChange={onChange}
          />
        ) : functionBacked ? (
          <FunctionRetrievalSettings
            context={context}
            loading={loadingLogicFunctions}
            options={logicFunctionOptions}
            variables={variables}
            onChange={onChange}
            onRefresh={onRefreshLogicFunctions}
          />
        ) : (
          <>
        <Callout
          className="agent-studio-editor__retrieval-model"
          icon={mode === "full_text" ? "document" : "data-lineage"}
          intent={Intent.PRIMARY}
          title={i18n.t(mode === "full_text"
            ? "agentStudio.retrievalContextFullTextMode"
            : "agentStudio.retrievalContextVectorMode")}
        >
          <p>{i18n.t(mode === "full_text"
            ? "agentStudio.retrievalContextFullTextModeHelp"
            : "agentStudio.retrievalContextVectorModeHelp")}</p>
          {mode === "relevant_chunks" ? (
            <div className="agent-studio-editor__retrieval-model-tags">
              {modelTags.map((tag) => <Tag key={tag} minimal>{tag}</Tag>)}
            </div>
          ) : null}
        </Callout>
        <section className="agent-studio-editor__retrieval-settings">
          <FormGroup
            helperText={i18n.t("agentStudio.retrievalContextModeHelp")}
            label={i18n.t("agentStudio.retrievalContextModeLabel")}
          >
            <HTMLSelect
              fill
              id="agent-retrieval-mode"
              value={mode}
              onChange={(event) => onChange({
                mode: event.currentTarget.value === "full_text" ? "full_text" : "relevant_chunks"
              })}
            >
              <option value="full_text">{i18n.t("agentStudio.retrievalContextFullTextMode")}</option>
              <option value="relevant_chunks">{i18n.t("agentStudio.retrievalContextVectorMode")}</option>
            </HTMLSelect>
          </FormGroup>
          {mode === "relevant_chunks" ? (
            <>
              <FormGroup
                helperText={i18n.t("agentStudio.retrievalContextIndexHelp")}
                label={i18n.t("agentStudio.retrievalContextIndexLabel")}
              >
                <InputGroup
                  fill
                  id="agent-retrieval-index"
                  leftIcon="database"
                  value={context.indexId || "platform_long_turn_memory"}
                  onChange={(event) => onChange({ indexId: event.currentTarget.value })}
                />
              </FormGroup>
              <FormGroup
                helperText={i18n.t("agentStudio.retrievalContextLimitHelp")}
                label={i18n.t("agentStudio.retrievalContextLimitLabel")}
              >
                <NumericInput
                  fill
                  id="agent-retrieval-limit"
                  min={1}
                  max={12}
                  value={context.limit ?? PROJECT_KNOWLEDGE_RETRIEVAL_LIMIT}
                  onValueChange={(value) => onChange({
                    limit: Number.isFinite(value)
                      ? Math.max(1, Math.min(12, Math.round(value)))
                      : PROJECT_KNOWLEDGE_RETRIEVAL_LIMIT
                  })}
                />
              </FormGroup>
              <FormGroup
                helperText={i18n.t("agentStudio.retrievalContextScoreThresholdHelp")}
                label={i18n.t("agentStudio.retrievalContextScoreThresholdLabel")}
              >
                <NumericInput
                  fill
                  id="agent-retrieval-score-threshold"
                  min={0}
                  max={1}
                  minorStepSize={0.01}
                  stepSize={0.05}
                  value={context.scoreThreshold ?? PROJECT_KNOWLEDGE_RETRIEVAL_SCORE_THRESHOLD}
                  onValueChange={(value) => onChange({
                    scoreThreshold: Number.isFinite(value)
                      ? Math.max(0, Math.min(1, value))
                      : PROJECT_KNOWLEDGE_RETRIEVAL_SCORE_THRESHOLD
                  })}
                />
              </FormGroup>
            </>
          ) : null}
          <FormGroup
            helperText={i18n.t("agentStudio.retrievalContextBudgetHelp")}
            label={i18n.t("agentStudio.retrievalContextBudgetLabel")}
          >
            <NumericInput
              fill
              id="agent-retrieval-context-budget"
              min={1000}
              max={20000}
              stepSize={1000}
              value={context.maxContextChars ?? PROJECT_KNOWLEDGE_RETRIEVAL_MAX_CONTEXT_CHARS}
              onValueChange={(value) => onChange({
                maxContextChars: Number.isFinite(value)
                  ? Math.max(1000, Math.min(20000, Math.round(value)))
                  : PROJECT_KNOWLEDGE_RETRIEVAL_MAX_CONTEXT_CHARS
              })}
            />
          </FormGroup>
        </section>
          </>
        )}
      </div>
    </section>
  );
}

function OntologyRetrievalSettings({
  context,
  objectSetVariables,
  objectTypes,
  selectedObjectType,
  onChange
}: {
  context: PlatformAgentRetrievalContextBinding;
  objectSetVariables: PlatformAgentApplicationVariable[];
  objectTypes: RuntimeObjectTypeOption[];
  selectedObjectType?: RuntimeObjectTypeOption;
  onChange: (patch: Partial<PlatformAgentRetrievalContextBinding>) => void;
}) {
  const i18n = useI18n();
  const inputMode = context.ontologyInputMode ?? "static";
  const selectedProperties = new Set(context.propertyIds ?? []);
  return (
    <>
      <Callout
        className="agent-studio-editor__retrieval-model"
        icon="graph"
        intent={Intent.PRIMARY}
        title={i18n.t("agentStudio.retrievalContextOntologyTitle")}
      >
        <p>{i18n.t("agentStudio.retrievalContextOntologyHelp")}</p>
      </Callout>
      <section className="agent-studio-editor__retrieval-settings">
        <FormGroup
          helperText={i18n.t("agentStudio.retrievalContextOntologyInputHelp")}
          label={i18n.t("agentStudio.retrievalContextOntologyInputLabel")}
        >
          <HTMLSelect
            fill
            value={inputMode}
            onChange={(event) => onChange({
              ontologyInputMode: event.currentTarget.value === "variable" ? "variable" : "static"
            })}
          >
            <option value="static">{i18n.t("agentStudio.retrievalContextOntologyStatic")}</option>
            <option value="variable">{i18n.t("agentStudio.retrievalContextOntologyVariable")}</option>
          </HTMLSelect>
        </FormGroup>
        {inputMode === "variable" ? (
          <FormGroup
            helperText={i18n.t("agentStudio.retrievalContextOntologyVariableHelp")}
            label={i18n.t("agentStudio.retrievalContextOntologyVariableLabel")}
          >
            <HTMLSelect
              fill
              value={context.inputVariableId ?? ""}
              onChange={(event) => {
                const variable = objectSetVariables.find((candidate) => candidate.variableId === event.currentTarget.value);
                onChange({
                  inputVariableId: event.currentTarget.value || undefined,
                  ...(variable?.objectTypeId ? { objectTypeId: variable.objectTypeId } : {})
                });
              }}
            >
              <option value="">{i18n.t("agentStudio.retrievalContextOntologyChooseVariable")}</option>
              {objectSetVariables.map((variable) => (
                <option key={variable.variableId} value={variable.variableId}>{variable.name}</option>
              ))}
            </HTMLSelect>
          </FormGroup>
        ) : null}
        <FormGroup
          helperText={i18n.t("agentStudio.retrievalContextOntologyObjectTypeHelp")}
          label={i18n.t("agentStudio.retrievalContextOntologyObjectTypeLabel")}
        >
          <HTMLSelect
            fill
            value={context.objectTypeId ?? ""}
            onChange={(event) => onChange({
              objectTypeId: event.currentTarget.value || undefined,
              propertyIds: []
            })}
          >
            <option value="">{i18n.t("agentStudio.retrievalContextOntologyChooseObjectType")}</option>
            {objectTypes.map((objectType) => (
              <option key={objectType.id} value={objectType.id}>{objectType.label}</option>
            ))}
          </HTMLSelect>
        </FormGroup>
        <FormGroup
          helperText={i18n.t("agentStudio.retrievalContextOntologyRetrievalHelp")}
          label={i18n.t("agentStudio.retrievalContextOntologyRetrievalLabel")}
        >
          <HTMLSelect
            fill
            value={context.ontologyRetrievalMode ?? "fixed"}
            onChange={(event) => onChange({
              ontologyRetrievalMode: event.currentTarget.value === "semantic" ? "semantic" : "fixed"
            })}
          >
            <option value="fixed">{i18n.t("agentStudio.retrievalContextOntologyFixed")}</option>
            <option value="semantic">{i18n.t("agentStudio.retrievalContextOntologySemantic")}</option>
          </HTMLSelect>
        </FormGroup>
        <FormGroup
          helperText={i18n.t("agentStudio.retrievalContextOntologyPropertiesHelp")}
          label={i18n.t("agentStudio.retrievalContextOntologyPropertiesLabel")}
        >
          {selectedObjectType?.properties?.length ? (
            selectedObjectType.properties.map((property) => (
              <Checkbox
                key={property.id}
                checked={selectedProperties.has(property.id)}
                label={property.label}
                onChange={() => onChange({
                  propertyIds: selectedProperties.has(property.id)
                    ? [...selectedProperties].filter((propertyId) => propertyId !== property.id)
                    : [...selectedProperties, property.id]
                })}
              />
            ))
          ) : (
            <Callout icon="info-sign">{i18n.t("agentStudio.retrievalContextOntologyNoProperties")}</Callout>
          )}
        </FormGroup>
        <FormGroup label={i18n.t("agentStudio.retrievalContextObjectLimitLabel")}>
          <NumericInput
            fill
            min={1}
            max={20}
            value={context.limit ?? 5}
            onValueChange={(value) => onChange({
              limit: Number.isFinite(value) ? Math.max(1, Math.min(20, Math.round(value))) : 5
            })}
          />
        </FormGroup>
        <FormGroup label={i18n.t("agentStudio.retrievalContextBudgetLabel")}>
          <NumericInput
            fill
            min={1000}
            max={20000}
            stepSize={1000}
            value={context.maxContextChars ?? 8000}
            onValueChange={(value) => onChange({
              maxContextChars: Number.isFinite(value) ? Math.max(1000, Math.min(20000, Math.round(value))) : 8000
            })}
          />
        </FormGroup>
      </section>
    </>
  );
}

function FunctionRetrievalSettings({
  context,
  loading,
  options,
  variables,
  onChange,
  onRefresh
}: {
  context: PlatformAgentRetrievalContextBinding;
  loading: boolean;
  options: LogicFunctionToolOption[];
  variables: PlatformAgentApplicationVariable[];
  onChange: (patch: Partial<PlatformAgentRetrievalContextBinding>) => void;
  onRefresh: () => void;
}) {
  const i18n = useI18n();
  const retrievalOptions = options.filter((option) => option.functionInterfaceDecorator === "AipAgentsContextRetrieval");
  const selectedFunction = retrievalOptions.find((option) => option.id === context.functionId) ?? null;
  const selectedVariables = new Set(context.applicationVariableIds ?? []);
  return (
    <>
      <Callout
        className="agent-studio-editor__retrieval-model"
        icon="function"
        intent={Intent.PRIMARY}
        title={i18n.t("agentStudio.retrievalContextFunctionTitle")}
      >
        <p>{i18n.t("agentStudio.retrievalContextFunctionHelp")}</p>
      </Callout>
      <section className="agent-studio-editor__retrieval-settings">
        <FormGroup
          helperText={i18n.t("agentStudio.retrievalContextFunctionPickerHelp")}
          label={i18n.t("agentStudio.retrievalContextFunctionLabel")}
        >
          <HTMLSelect
            fill
            disabled={loading}
            value={context.functionId ?? ""}
            onChange={(event) => onChange({ functionId: event.currentTarget.value || undefined })}
          >
            <option value="">{loading
              ? i18n.t("agentStudio.loadingLogicFunctions")
              : i18n.t("agentStudio.retrievalContextFunctionChoose")}</option>
            {retrievalOptions.map((option) => (
              <option key={option.id} value={option.id}>{option.label}</option>
            ))}
          </HTMLSelect>
        </FormGroup>
        {selectedFunction ? (
          <Callout icon="endorsed" intent={Intent.SUCCESS}>
            <strong>{selectedFunction.label}</strong>
            <p>{selectedFunction.description || selectedFunction.id}</p>
          </Callout>
        ) : (
          <Callout icon="info-sign" intent={retrievalOptions.length ? Intent.WARNING : Intent.NONE}>
            {retrievalOptions.length
              ? i18n.t("agentStudio.retrievalContextFunctionChoose")
              : i18n.t("agentStudio.retrievalContextFunctionUnavailable")}
            <Button small icon="refresh" text={i18n.t("agentStudio.refreshLogicFunctions")} onClick={onRefresh} />
          </Callout>
        )}
        <FormGroup
          helperText={i18n.t("agentStudio.retrievalContextFunctionVariablesHelp")}
          label={i18n.t("agentStudio.retrievalContextFunctionVariablesLabel")}
        >
          {variables.length ? variables.map((variable) => (
            <Checkbox
              key={variable.variableId}
              checked={selectedVariables.has(variable.variableId)}
              label={variable.name}
              onChange={() => onChange({
                applicationVariableIds: selectedVariables.has(variable.variableId)
                  ? [...selectedVariables].filter((id) => id !== variable.variableId)
                  : [...selectedVariables, variable.variableId]
              })}
            />
          )) : <Callout icon="info-sign">{i18n.t("agentStudio.retrievalContextFunctionNoVariables")}</Callout>}
        </FormGroup>
        <FormGroup
          helperText={i18n.t("agentStudio.retrievalContextBudgetHelp")}
          label={i18n.t("agentStudio.retrievalContextBudgetLabel")}
        >
          <NumericInput
            fill
            min={1000}
            max={20000}
            stepSize={1000}
            value={context.maxContextChars ?? 10000}
            onValueChange={(value) => onChange({
              maxContextChars: Number.isFinite(value) ? Math.max(1000, Math.min(20000, Math.round(value))) : 10000
            })}
          />
        </FormGroup>
      </section>
    </>
  );
}

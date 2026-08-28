import type { WorkflowLineageNode } from "#shared/workflow-lineage";

export type WorkflowLineageResourceDetailSectionKind =
  | "identity"
  | "objectDefinition"
  | "functionInterface"
  | "dependencies"
  | "sourceCode"
  | "actionConfiguration"
  | "submissionCriteria"
  | "ontologyEdits"
  | "modelMetadata"
  | "workshopMetadata"
  | "automationDependencies";

export type WorkflowLineageResourceDetailLabel =
  | "apiName"
  | "rid"
  | "version"
  | "description"
  | "repository"
  | "filePath"
  | "language"
  | "inputs"
  | "outputs"
  | "blocks"
  | "executionMode"
  | "approvalRequired"
  | "parameters"
  | "objectTypes"
  | "logic"
  | "conditions"
  | "scope"
  | "failureMessage"
  | "primaryKey"
  | "displayField"
  | "dataSources"
  | "properties"
  | "objectCount"
  | "provider"
  | "providerModel"
  | "contextWindow"
  | "creator"
  | "updatedAt"
  | "purpose"
  | "savedBy"
  | "publication"
  | "expiration";

export interface WorkflowLineageResourceDetailRow {
  label: WorkflowLineageResourceDetailLabel;
  value: string;
}

export interface WorkflowLineageResourceDetailSection {
  kind: WorkflowLineageResourceDetailSectionKind;
  rows: WorkflowLineageResourceDetailRow[];
  items?: string[];
  code?: string;
}

export function workflowLineageResourceDetails(
  node: WorkflowLineageNode | undefined,
  locale: string
): WorkflowLineageResourceDetailSection[] {
  if (!node) return [];
  const payload = record(node.payload);
  if (!payload) return [];
  if (isAutomationNode(node)) return automationDetails(payload, locale);
  if (node.kind === "ontology") return objectDetails(payload, locale);
  if (node.kind === "action") return actionDetails(payload, locale);
  if (node.kind === "aip") return functionDetails(payload, locale);
  if (node.kind === "model") return modelDetails(payload, locale);
  if (node.kind === "workshop") return workshopDetails(payload, locale);
  return [];
}

function objectDetails(payload: Record<string, unknown>, locale: string): WorkflowLineageResourceDetailSection[] {
  const identity = rows([
    ["apiName", payload.apiName],
    ["rid", payload.rid],
    ["description", localized(payload.description, locale)]
  ]);
  const definition = rows([
    ["primaryKey", payload.primaryKey],
    ["displayField", payload.displayField],
    ["dataSources", stringList(payload.dataSources).join(", ")],
    ["properties", array(payload.properties).length],
    ["objectCount", payload.objectCount ?? payload.sampleCount]
  ]);
  return sections([
    { kind: "identity", rows: identity },
    { kind: "objectDefinition", rows: definition }
  ]);
}

function actionDetails(payload: Record<string, unknown>, locale: string): WorkflowLineageResourceDetailSection[] {
  const governance = record(payload.workflowLineageGovernance);
  const sourcePayload = record(governance?.sourcePayload);
  const authoritative = sourcePayload ?? payload;
  const submission = record(authoritative.submissionCriteria) ?? record(payload.submissionCriteria);
  const executor = record(authoritative.executor) ?? record(payload.executor);
  const executorFunction = record(executor?.function);
  const actionFunction = record(payload.workflowLineageActionFunction);
  const effects = records(payload.effects);
  const functionEffects = effects.flatMap((effect) => {
    const definition = record(effect.function);
    const functionId = text(definition?.functionId);
    return functionId ? [`${functionId}${text(definition?.version) ? ` @ ${text(definition?.version)}` : ""}`] : [];
  });
  const governedFunctionId = text(executorFunction?.functionId);
  const functionReferences = unique([
    ...(governedFunctionId ? [`${governedFunctionId}${text(executorFunction?.version) ? ` @ ${text(executorFunction?.version)}` : ""}`] : []),
    ...functionEffects
  ]);
  const code = text(record(actionFunction?.source)?.code)
    || text(record(payload.source)?.code)
    || text(record(executor)?.code);
  return sections([
    {
      kind: "identity",
      rows: rows([
        ["apiName", payload.apiName ?? payload.id],
        ["rid", payload.rid],
        ["version", payload.version],
        ["description", localized(payload.description, locale)]
      ])
    },
    {
      kind: "actionConfiguration",
      rows: rows([
        ["executionMode", payload.executionMode],
        ["approvalRequired", booleanText(payload.approvalRequired)],
        ["parameters", array(payload.parameters).length],
        ["objectTypes", stringList(payload.objectTypes).join(", ")]
      ]),
      items: functionReferences
    },
    {
      kind: "submissionCriteria",
      rows: rows([
        ["logic", submission?.logic],
        ["conditions", array(submission?.conditions).length || undefined],
        ["scope", submission?.scope],
        ["failureMessage", submission?.failureMessage]
      ])
    },
    {
      kind: "ontologyEdits",
      rows: [],
      items: effects.flatMap((effect) => {
        const kind = text(effect.kind);
        const target = text(effect.target) || text(effect.targetObjectTypeId);
        return kind ? [`${kind}${target ? ` → ${target}` : ""}`] : [];
      })
    },
    { kind: "sourceCode", rows: [], ...(code ? { code } : {}) }
  ]);
}

function functionDetails(payload: Record<string, unknown>, locale: string): WorkflowLineageResourceDetailSection[] {
  const source = record(payload.source);
  const inputs = records(payload.inputs);
  const outputs = records(payload.outputs);
  const blocks = records(payload.blocks);
  const ontologyBinding = record(payload.ontologyBinding);
  const publication = record(payload.publication);
  const dependencies = unique([
    ...stringList(ontologyBinding?.objectTypeIds).map((value) => `Object: ${value}`),
    ...records(payload.toolBindings).flatMap((binding) => text(binding.toolName) ? [`Tool: ${text(binding.toolName)}`] : []),
    ...records(payload.actionBindings).flatMap((binding) => text(binding.actionTypeId) ? [`Action: ${text(binding.actionTypeId)}`] : []),
    ...blocks.flatMap((block) => [
      text(block.functionId) ? `Function: ${text(block.functionId)}` : "",
      text(block.actionTypeId) ? `Action: ${text(block.actionTypeId)}` : "",
      text(block.model) ? `Model: ${text(block.model)}` : ""
    ].filter(Boolean)),
    ...stringList(publication?.surfaces).map((value) => `Surface: ${value}`)
  ]);
  return sections([
    {
      kind: "identity",
      rows: rows([
        ["apiName", payload.apiName ?? payload.id],
        ["rid", payload.rid],
        ["version", payload.version],
        ["description", localized(payload.description, locale)],
        ["updatedAt", payload.updatedAt]
      ])
    },
    {
      kind: "functionInterface",
      rows: rows([
        ["inputs", inputs.length],
        ["outputs", outputs.length],
        ["blocks", blocks.length],
        ["repository", source?.repositoryName ?? source?.repositoryId],
        ["filePath", source?.filePath],
        ["language", source?.language]
      ]),
      items: [
        ...inputs.flatMap((input) => parameterSummary(input, "in")),
        ...outputs.flatMap((output) => parameterSummary(output, "out"))
      ]
    },
    { kind: "dependencies", rows: [], items: dependencies },
    { kind: "sourceCode", rows: [], ...(text(source?.code) ? { code: text(source?.code) } : {}) }
  ]);
}

function modelDetails(payload: Record<string, unknown>, locale: string): WorkflowLineageResourceDetailSection[] {
  const model = record(payload.workflowLineageModel) ?? payload;
  return sections([{
    kind: "modelMetadata",
    rows: rows([
      ["apiName", model.displayName ?? payload.modelId],
      ["provider", model.provider],
      ["providerModel", model.providerModel],
      ["contextWindow", model.contextWindow],
      ["description", localized(model.notes, locale)],
      ["creator", model.updatedBy],
      ["updatedAt", model.updatedAt]
    ])
  }]);
}

function workshopDetails(payload: Record<string, unknown>, locale: string): WorkflowLineageResourceDetailSection[] {
  const publication = record(payload.workflowLineagePublication);
  const widgets = records(record(payload.payload)?.placedWidgets ?? payload.placedWidgets);
  const dependencies = unique(widgets.flatMap((widget) => [
    text(widget.objectTypeId) ? `Object: ${text(widget.objectTypeId)}` : "",
    text(widget.actionId) ? `Action: ${text(widget.actionId)}` : "",
    text(widget.actionTypeId) ? `Action: ${text(widget.actionTypeId)}` : "",
    text(widget.functionId) ? `Function: ${text(widget.functionId)}` : ""
  ].filter(Boolean)));
  return sections([
    {
      kind: "workshopMetadata",
      rows: rows([
        ["apiName", payload.appId ?? payload.draftId],
        ["purpose", localized(payload.purpose, locale)],
        ["version", payload.version],
        ["savedBy", payload.savedBy],
        ["publication", publication?.state],
        ["updatedAt", payload.updatedAt]
      ])
    },
    { kind: "dependencies", rows: [], items: dependencies }
  ]);
}

function automationDetails(payload: Record<string, unknown>, locale: string): WorkflowLineageResourceDetailSection[] {
  const automation = record(payload.workflowLineageAutomation) ?? payload;
  const condition = record(automation.condition);
  const dependencies = unique([
    ...stringList(condition?.objectTypeIds).map((value) => `Object: ${value}`),
    ...stringList(condition?.propertyIds).map((value) => `Property: ${value}`),
    ...stringList(automation.dependencyIds).map((value) => `Dependency: ${value}`)
  ]);
  return sections([
    {
      kind: "identity",
      rows: rows([
        ["apiName", automation.apiName ?? automation.id],
        ["rid", automation.rid],
        ["description", localized(automation.description, locale)],
        ["expiration", automation.expiresAt ?? automation.expirationDate]
      ])
    },
    { kind: "automationDependencies", rows: [], items: dependencies }
  ]);
}

function sections(values: WorkflowLineageResourceDetailSection[]): WorkflowLineageResourceDetailSection[] {
  return values.filter((section) => section.rows.length > 0 || Boolean(section.code) || Boolean(section.items?.length));
}

function rows(values: Array<[WorkflowLineageResourceDetailLabel, unknown]>): WorkflowLineageResourceDetailRow[] {
  return values.flatMap(([label, value]) => {
    const normalized = scalar(value);
    return normalized ? [{ label, value: normalized }] : [];
  });
}

function parameterSummary(value: Record<string, unknown>, direction: "in" | "out"): string[] {
  const id = text(value.id) || text(value.name);
  if (!id) return [];
  const type = text(value.type) || text(value.valueType);
  return [`${direction}: ${id}${type ? ` (${type})` : ""}`];
}

function isAutomationNode(node: WorkflowLineageNode): boolean {
  return node.provenance.sourceContract.toLowerCase().includes("automat");
}

function record(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : undefined;
}

function records(value: unknown): Record<string, unknown>[] {
  return array(value).flatMap((item) => record(item) ? [record(item)!] : []);
}

function array(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

function stringList(value: unknown): string[] {
  return array(value).flatMap((item) => text(item) ? [text(item)] : []);
}

function localized(value: unknown, locale: string): string {
  if (typeof value === "string") return value.trim();
  const candidate = record(value);
  if (!candidate) return "";
  const translations = record(candidate.translations);
  return text(translations?.[locale]) || text(candidate.default);
}

function booleanText(value: unknown): string {
  return typeof value === "boolean" ? String(value) : "";
}

function scalar(value: unknown): string {
  if (typeof value === "string") return value.trim();
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  if (typeof value === "boolean") return String(value);
  return "";
}

function text(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function unique(values: string[]): string[] {
  return Array.from(new Set(values.filter(Boolean)));
}

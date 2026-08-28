import { Icon } from "@blueprintjs/core";
import type { I18nApi, MessageKey } from "../../../i18n";
import type { WorkflowLineageNode } from "#shared/workflow-lineage";
import {
  workflowLineageResourceDetails,
  type WorkflowLineageResourceDetailLabel,
  type WorkflowLineageResourceDetailSectionKind
} from "./WorkflowLineageResourceDetailsModel";
import "./WorkflowLineageResourceDetails.css";

const sectionLabels: Record<WorkflowLineageResourceDetailSectionKind, MessageKey> = {
  identity: "workflowLineage.resourceDetails.identity",
  objectDefinition: "workflowLineage.resourceDetails.objectDefinition",
  functionInterface: "workflowLineage.resourceDetails.functionInterface",
  dependencies: "workflowLineage.resourceDetails.dependencies",
  sourceCode: "workflowLineage.resourceDetails.sourceCode",
  actionConfiguration: "workflowLineage.resourceDetails.actionConfiguration",
  submissionCriteria: "workflowLineage.resourceDetails.submissionCriteria",
  ontologyEdits: "workflowLineage.resourceDetails.ontologyEdits",
  modelMetadata: "workflowLineage.resourceDetails.modelMetadata",
  workshopMetadata: "workflowLineage.resourceDetails.workshopMetadata",
  automationDependencies: "workflowLineage.resourceDetails.automationDependencies"
};

const rowLabels: Record<WorkflowLineageResourceDetailLabel, MessageKey> = {
  apiName: "workflowLineage.resourceDetails.apiName",
  rid: "workflowLineage.resourceDetails.rid",
  version: "workflowLineage.resourceDetails.version",
  description: "workflowLineage.resourceDetails.description",
  repository: "workflowLineage.resourceDetails.repository",
  filePath: "workflowLineage.resourceDetails.filePath",
  language: "workflowLineage.resourceDetails.language",
  inputs: "workflowLineage.resourceDetails.inputs",
  outputs: "workflowLineage.resourceDetails.outputs",
  blocks: "workflowLineage.resourceDetails.blocks",
  executionMode: "workflowLineage.resourceDetails.executionMode",
  approvalRequired: "workflowLineage.resourceDetails.approvalRequired",
  parameters: "workflowLineage.resourceDetails.parameters",
  objectTypes: "workflowLineage.resourceDetails.objectTypes",
  logic: "workflowLineage.resourceDetails.logic",
  conditions: "workflowLineage.resourceDetails.conditions",
  scope: "workflowLineage.resourceDetails.scope",
  failureMessage: "workflowLineage.resourceDetails.failureMessage",
  primaryKey: "workflowLineage.resourceDetails.primaryKey",
  displayField: "workflowLineage.resourceDetails.displayField",
  dataSources: "workflowLineage.resourceDetails.dataSources",
  properties: "workflowLineage.resourceDetails.properties",
  objectCount: "workflowLineage.resourceDetails.objectCount",
  provider: "workflowLineage.resourceDetails.provider",
  providerModel: "workflowLineage.resourceDetails.providerModel",
  contextWindow: "workflowLineage.resourceDetails.contextWindow",
  creator: "workflowLineage.resourceDetails.creator",
  updatedAt: "workflowLineage.resourceDetails.updatedAt",
  purpose: "workflowLineage.resourceDetails.purpose",
  savedBy: "workflowLineage.resourceDetails.savedBy",
  publication: "workflowLineage.resourceDetails.publication",
  expiration: "workflowLineage.resourceDetails.expiration"
};

export function WorkflowLineageResourceDetails({
  i18n,
  node
}: {
  i18n: I18nApi;
  node: WorkflowLineageNode | undefined;
}) {
  const sections = workflowLineageResourceDetails(node, i18n.locale);
  if (!sections.length) return null;

  return (
    <section
      aria-label={i18n.t("workflowLineage.resourceDetails.label")}
      className="workflow-lineage-resource-details"
      data-testid="workflow-lineage-resource-details"
    >
      {sections.map((section) => (
        <article data-section-kind={section.kind} key={section.kind}>
          <header>
            <Icon icon={sectionIcon(section.kind)} />
            <strong>{i18n.t(sectionLabels[section.kind])}</strong>
          </header>
          {section.rows.length ? (
            <dl>
              {section.rows.map((row) => (
                <div key={row.label}>
                  <dt>{i18n.t(rowLabels[row.label])}</dt>
                  <dd>{localizedBoolean(row.value, i18n)}</dd>
                </div>
              ))}
            </dl>
          ) : null}
          {section.items?.length ? (
            <ul>
              {section.items.map((item) => <li key={item}>{item}</li>)}
            </ul>
          ) : null}
          {section.code ? <pre><code>{section.code}</code></pre> : null}
        </article>
      ))}
    </section>
  );
}

function localizedBoolean(value: string, i18n: I18nApi): string {
  if (value === "true") return i18n.t("common.yes");
  if (value === "false") return i18n.t("common.no");
  return value;
}

function sectionIcon(kind: WorkflowLineageResourceDetailSectionKind) {
  if (kind === "sourceCode") return "code";
  if (kind === "dependencies" || kind === "automationDependencies") return "diagram-tree";
  if (kind === "actionConfiguration" || kind === "ontologyEdits") return "endorsed";
  if (kind === "submissionCriteria") return "form";
  if (kind === "modelMetadata") return "predictive-analysis";
  if (kind === "workshopMetadata") return "layout";
  if (kind === "objectDefinition") return "cube";
  if (kind === "functionInterface") return "function";
  return "info-sign";
}

import { Callout, HTMLTable, Tag } from "@blueprintjs/core";
import type {
  LogicFunctionDefinition,
  LogicFunctionRuntimeCapability
} from "../../../shared/types";
import { useI18n } from "../../../i18n/context";
import { functionRuntimeDescriptor } from "./FunctionVersionConfigurationPanels";

const CAPABILITY_ORDER: LogicFunctionRuntimeCapability[] = [
  "ontologyObjects",
  "ontologyInterfaces",
  "ontologyEdits",
  "workshop",
  "pipelineBuilder",
  "functionsOnModels",
  "semanticSearch",
  "webhooks",
  "externalApiCalls",
  "serverlessExecution",
  "deployedExecution",
  "apiGateway",
  "marketplace",
  "bringYourOwnModel"
];

export function FunctionRuntimeCapabilitiesPanel({
  definition
}: {
  definition: LogicFunctionDefinition;
}) {
  const i18n = useI18n();
  const runtime = functionRuntimeDescriptor(definition);
  const capabilities = {
    ...officialRuntimeCapabilities(runtime.kind),
    ...runtime.capabilities
  };
  const serverlessPending = capabilities.serverlessExecution
    && runtime.deployment === "in_process"
    && !runtime.isolated;

  return (
    <section className="object-resource-card ontology-function-capabilities">
      <header>
        <h4>{i18n.t("ontology.functionLanguageCapabilities")}</h4>
        <Tag minimal>{runtimeLabel(runtime.kind)}</Tag>
      </header>
      <p>{i18n.t("ontology.functionLanguageCapabilitiesDescription")}</p>
      {serverlessPending ? (
        <Callout intent="warning" icon="warning-sign">
          {i18n.t("ontology.functionServerlessExecutorPending")}
        </Callout>
      ) : null}
      <HTMLTable compact striped className="data-table detail-table">
        <thead>
          <tr>
            <th>{i18n.t("ontology.functionCapability")}</th>
            <th>{i18n.t("ontology.functionLanguageSupport")}</th>
          </tr>
        </thead>
        <tbody>
          {CAPABILITY_ORDER.map((capability) => (
            <tr key={capability}>
              <td>{capabilityLabel(capability)}</td>
              <td>
                <Tag intent={capabilities[capability] ? "success" : "none"} minimal>
                  {i18n.bool(capabilities[capability])}
                </Tag>
              </td>
            </tr>
          ))}
        </tbody>
      </HTMLTable>
    </section>
  );
}

export function officialRuntimeCapabilities(
  kind: NonNullable<LogicFunctionDefinition["runtime"]>["kind"]
): Record<LogicFunctionRuntimeCapability, boolean> {
  const common = {
    ontologyObjects: true,
    ontologyEdits: true,
    workshop: true,
    semanticSearch: true,
    serverlessExecution: true,
    apiGateway: true,
    marketplace: true
  };
  if (kind === "ontology_sql") {
    return {
      ...common,
      ontologyEdits: false,
      ontologyInterfaces: false,
      pipelineBuilder: false,
      functionsOnModels: false,
      semanticSearch: false,
      webhooks: false,
      externalApiCalls: false,
      serverlessExecution: false,
      deployedExecution: false,
      marketplace: false,
      bringYourOwnModel: false
    };
  }
  if (kind === "aip_logic") {
    return {
      ...common,
      ontologyInterfaces: false,
      pipelineBuilder: false,
      functionsOnModels: true,
      webhooks: false,
      externalApiCalls: false,
      deployedExecution: false,
      bringYourOwnModel: true
    };
  }
  if (kind === "typescript_v1") {
    return {
      ...common,
      ontologyInterfaces: false,
      pipelineBuilder: false,
      functionsOnModels: true,
      webhooks: true,
      externalApiCalls: true,
      deployedExecution: false,
      bringYourOwnModel: true
    };
  }
  if (kind === "typescript_v2") {
    return {
      ...common,
      ontologyInterfaces: true,
      pipelineBuilder: false,
      functionsOnModels: false,
      webhooks: false,
      externalApiCalls: true,
      deployedExecution: true,
      bringYourOwnModel: false
    };
  }
  return {
    ...common,
    ontologyInterfaces: false,
    pipelineBuilder: true,
    functionsOnModels: false,
    webhooks: false,
    externalApiCalls: true,
    deployedExecution: true,
    bringYourOwnModel: false
  };
}

function capabilityLabel(value: LogicFunctionRuntimeCapability): string {
  const words = value.replace(/([a-z])([A-Z])/g, "$1 $2");
  return words.charAt(0).toUpperCase() + words.slice(1);
}

function runtimeLabel(value: string): string {
  return value
    .replace("typescript_v1", "TypeScript v1")
    .replace("typescript_v2", "TypeScript v2")
    .replace("ontology_sql", "Ontology SQL")
    .replace("aip_logic", "AIP Logic")
    .replace("python", "Python");
}

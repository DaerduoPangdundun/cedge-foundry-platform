import { Button, Icon, Intent } from "@blueprintjs/core";
import type { ChangeEvent } from "react";
import type { MessageKey } from "../../../../i18n";
import { useI18n } from "../../../../i18n/context";
import { MCP_LOGIC_PUBLICATION_SURFACE } from "../../../../shared/types";
import type {
  ActionType,
  LogicFunctionDefinition,
  LogicParameterDefinition,
  LogicPublicationSurface,
  OntologyRegistryResponse,
  RegistryObjectType
} from "../../../../shared/types";
import { logicDisplayText } from "../../shared/logic-format";

export type LogicPublishSecurityScope = "user" | "project";

export type LogicPublishConfiguration = {
  ontologySpaceId: string;
  objectTypeIds: string[];
  surfaces: LogicPublicationSurface[];
  name: string;
  apiName: string;
  documentation: string;
  securityScope: LogicPublishSecurityScope;
};

export function PublishConfigurationPanel({
  attempted,
  actionTypes,
  config,
  definition,
  loading,
  ontology,
  projectName,
  onClose,
  onConfigChange,
  onPublish
}: {
  attempted: boolean;
  actionTypes: readonly ActionType[];
  config: LogicPublishConfiguration;
  definition: LogicFunctionDefinition;
  loading: boolean;
  ontology: OntologyRegistryResponse | null;
  projectName: string;
  onClose: () => void;
  onConfigChange: (patch: Partial<LogicPublishConfiguration>) => void;
  onPublish: () => void;
}) {
  const i18n = useI18n();
  const ontologySpace = ontology ? {
    id: ontology.version || "runtime-ontology",
    label: projectName
      ? i18n.t("logic.publishProjectOntologySpace", { project: projectName })
      : i18n.t("logic.publishRuntimeOntologySpace")
  } : null;
  const ontologyMissing = attempted && !config.ontologySpaceId;
  const nameMissing = attempted && !config.name.trim();
  const apiNameInvalid = attempted && !isLowerCamelCase(config.apiName);
  const surfacesMissing = attempted && !config.surfaces.length;
  const surfaceOptions = publicationSurfaceOptions(Boolean(config.objectTypeIds.length));
  const objectActionEnabled = config.surfaces.includes("object_action");
  const objectActionSummaries = objectActionExposureSummaries(config, ontology, actionTypes, i18n);
  const inputSchema = parameterSchemaLabels(definition.inputs, i18n);
  const outputSchema = parameterSchemaLabels(definition.outputs, i18n);

  function selectOntologySpace(event: ChangeEvent<HTMLSelectElement>) {
    onConfigChange({ ontologySpaceId: event.currentTarget.value });
  }

  function toggleSurface(surface: LogicPublicationSurface, enabled: boolean) {
    const next = new Set(config.surfaces);
    if (enabled) {
      next.add(surface);
    } else {
      next.delete(surface);
    }
    onConfigChange({ surfaces: [...next] });
  }

  return (
    <div className="logic-publish-config-panel">
      <header className="logic-builder-panel-heading">
        <div>
          <h2>{i18n.t("logic.publishConfigTitle")}</h2>
          <p>{i18n.t("logic.publishConfigDescription")}</p>
        </div>
      </header>

      <section className="logic-publish-config-section">
        <h3>{i18n.t("logic.publishScope")}</h3>
        <label className="logic-publish-field logic-publish-ontology-space">
          <span>{i18n.t("logic.publishOntologySpace")}</span>
          <select
            aria-invalid={ontologyMissing}
            className={ontologyMissing ? "is-invalid" : ""}
            value={config.ontologySpaceId}
            onChange={selectOntologySpace}
          >
            <option value="">{i18n.t("logic.publishSelectOntologySpacePlaceholder")}</option>
            {ontologySpace ? <option value={ontologySpace.id}>{ontologySpace.label}</option> : null}
          </select>
          <small className={ontologyMissing ? "is-error" : ""}>
            {ontologyMissing ? i18n.t("logic.publishOntologySpaceRequired") : i18n.t("logic.publishOntologySpaceHelp")}
          </small>
        </label>
        <div className="logic-publish-object-bindings">
          <span>{i18n.t("logic.publishReferencedObjectTypes")}</span>
          <small>{i18n.t("logic.publishReferencedObjectTypesHelp")}</small>
          {objectActionSummaries.length ? (
            <div>
              {objectActionSummaries.map((summary) => (
                <article key={summary.objectTypeId}>
                  <Icon icon="cube" />
                  <strong>{summary.objectLabel}</strong>
                  <small>{summary.objectTypeId}</small>
                </article>
              ))}
            </div>
          ) : (
            <p>{i18n.t("logic.publishNoReferencedObjectTypes")}</p>
          )}
        </div>
      </section>

      <section className="logic-publish-config-section">
        <h3>{i18n.t("logic.publishFunctionDetails")}</h3>
        <label className="logic-publish-field">
          <span>{i18n.t("logic.publishFunctionName")}</span>
          <input
            aria-invalid={nameMissing}
            className={nameMissing ? "is-invalid" : ""}
            value={config.name}
            onChange={(event) => onConfigChange({ name: event.currentTarget.value })}
          />
          <small>{i18n.t("logic.publishFunctionNameHelp")}</small>
        </label>
        <label className="logic-publish-field">
          <span>{i18n.t("logic.publishApiName")}</span>
          <input
            aria-invalid={apiNameInvalid}
            className={apiNameInvalid ? "is-invalid" : ""}
            value={config.apiName}
            onChange={(event) => onConfigChange({ apiName: event.currentTarget.value })}
          />
          <small className={apiNameInvalid ? "is-error" : ""}>
            {apiNameInvalid ? i18n.t("logic.publishApiNameInvalid") : i18n.t("logic.publishApiNameHelp")}
          </small>
        </label>
        <label className="logic-publish-field">
          <span>{i18n.t("logic.publishDocumentation")}</span>
          <textarea
            value={config.documentation}
            onChange={(event) => onConfigChange({ documentation: event.currentTarget.value })}
          />
          <small>{i18n.t("logic.publishDocumentationHelp")}</small>
        </label>
      </section>

      <section className="logic-publish-config-section">
        <h3>{i18n.t("logic.publishSurfaces")}</h3>
        <p className={`logic-publish-section-help${surfacesMissing ? " is-error" : ""}`}>
          {surfacesMissing ? i18n.t("logic.publishSurfaceRequired") : i18n.t("logic.publishSurfacesHelp")}
        </p>
        <div className="logic-publish-surface-options">
          {surfaceOptions.map((option) => (
            <label
              className={`logic-publish-surface-option${config.surfaces.includes(option.id) ? " is-selected" : ""}${option.disabled ? " is-disabled" : ""}`}
              key={option.id}
            >
              <input
                checked={config.surfaces.includes(option.id)}
                disabled={option.disabled}
                type="checkbox"
                onChange={(event) => toggleSurface(option.id, event.currentTarget.checked)}
              />
              <Icon icon={option.icon as never} />
              <span>
                <strong>{i18n.t(option.labelKey)}</strong>
                <small>{i18n.t(option.helpKey)}</small>
              </span>
            </label>
          ))}
        </div>
      </section>

      {objectActionEnabled ? (
        <section className="logic-publish-config-section logic-publish-object-action-summary">
          <h3>{i18n.t("logic.publishObjectActionExposure")}</h3>
          <p className="logic-publish-section-help">{i18n.t("logic.publishObjectActionExposureHelp")}</p>
          <div className="logic-publish-object-action-cards">
            {objectActionSummaries.map((summary) => (
              <article className="logic-publish-object-action-card" key={summary.objectTypeId}>
                <header>
                  <Icon icon="endorsed" />
                  <strong>{summary.objectLabel}</strong>
                </header>
                <dl>
                  <div>
                    <dt>{i18n.t("logic.publishGeneratedActionTypes")}</dt>
                    <dd>
                      {summary.actionLabels.length
                        ? summary.actionLabels.join(", ")
                        : i18n.t("logic.publishNoGeneratedActionTypes")}
                    </dd>
                  </div>
                  <div>
                    <dt>{i18n.t("logic.publishRuntimeInputs")}</dt>
                    <dd>{inputSchema.length ? inputSchema.join(", ") : i18n.t("logic.publishNoRuntimeInputs")}</dd>
                  </div>
                  <div>
                    <dt>{i18n.t("logic.publishOutputSchema")}</dt>
                    <dd>{outputSchema.length ? outputSchema.join(", ") : i18n.t("logic.publishNoOutputs")}</dd>
                  </div>
                  <div>
                    <dt>{i18n.t("logic.publishReviewMode")}</dt>
                    <dd>
                      {config.securityScope === "project"
                        ? i18n.t("logic.publishProjectScopedExecution")
                        : i18n.t("logic.publishUserScopedExecution")}
                    </dd>
                  </div>
                </dl>
              </article>
            ))}
          </div>
        </section>
      ) : null}

      <section className="logic-publish-config-section">
        <h3>{i18n.t("logic.publishExecutionSettings")}</h3>
        <div className="logic-publish-security-label">{i18n.t("logic.publishSecuritySetting")}</div>
        <div className="logic-publish-security-options">
          <button
            className={`logic-publish-security-card${config.securityScope === "user" ? " is-selected" : ""}`}
            type="button"
            onClick={() => onConfigChange({ securityScope: "user" })}
          >
            <Icon icon="user" />
            <span>
              <strong>{i18n.t("logic.publishUserScopedExecution")}</strong>
              <small>{i18n.t("logic.publishUserScopedDescription")}</small>
              <small>{i18n.t("logic.publishUserScopedRetention")}</small>
            </span>
            <span className="logic-publish-radio" aria-hidden="true" />
          </button>
          <button
            className={`logic-publish-security-card${config.securityScope === "project" ? " is-selected" : ""}`}
            type="button"
            onClick={() => onConfigChange({ securityScope: "project" })}
          >
            <Icon icon="briefcase" />
            <span>
              <strong>{i18n.t("logic.publishProjectScopedExecution")}</strong>
              <small>{i18n.t("logic.publishProjectScopedDescription")}</small>
              <small>{i18n.t("logic.publishProjectScopedRetention")}</small>
            </span>
            <span className="logic-publish-radio" aria-hidden="true" />
          </button>
        </div>
      </section>

      <footer className="logic-publish-config-footer">
        <Button minimal onClick={onClose} type="button">
          {i18n.t("common.cancel")}
        </Button>
        <Button
          className="logic-publish-config-submit"
          intent={Intent.PRIMARY}
          loading={loading}
          onClick={onPublish}
          type="button"
        >
          {i18n.t("logic.publish")}
        </Button>
      </footer>
    </div>
  );
}

export function isLowerCamelCase(value: string): boolean {
  return /^[a-z][A-Za-z0-9]*$/.test(value.trim());
}

export function defaultApiNameFromTitle(title: string, fallback: string): string {
  const words = title
    .trim()
    .replace(/[^a-zA-Z0-9]+/g, " ")
    .split(" ")
    .filter(Boolean);
  if (!words.length) return fallback.replace(/[^a-zA-Z0-9]/g, "") || "logicFunction";
  return words
    .map((word, index) => {
      const normalized = word.charAt(0).toUpperCase() + word.slice(1);
      return index === 0 ? normalized.charAt(0).toLowerCase() + normalized.slice(1) : normalized;
    })
    .join("");
}

function publicationSurfaceOptions(hasObjectTypes: boolean): Array<{
  disabled?: boolean;
  helpKey: MessageKey;
  icon: string;
  id: LogicPublicationSurface;
  labelKey: MessageKey;
}> {
  return [
    {
      disabled: !hasObjectTypes,
      helpKey: "logic.publishSurfaceObjectActionHelp",
      icon: "endorsed",
      id: "object_action",
      labelKey: "logic.publishSurfaceObjectAction"
    },
    {
      helpKey: "logic.publishSurfaceAutomateHelp",
      icon: "automatic-updates",
      id: "automate",
      labelKey: "logic.publishSurfaceAutomate"
    },
    {
      helpKey: "logic.publishSurfaceWorkshopHelp",
      icon: "application",
      id: "workshop",
      labelKey: "logic.publishSurfaceWorkshop"
    },
    {
      helpKey: "logic.publishSurfaceApiHelp",
      icon: "code",
      id: "api",
      labelKey: "logic.publishSurfaceApi"
    },
    {
      helpKey: "logic.publishSurfaceAgentToolHelp",
      icon: "build",
      id: "agent_tool",
      labelKey: "logic.publishSurfaceAgentTool"
    },
    {
      helpKey: "logic.publishSurfaceMcpServerHelp",
      icon: "exchange",
      id: MCP_LOGIC_PUBLICATION_SURFACE,
      labelKey: "logic.publishSurfaceMcpServer"
    }
  ];
}

type ObjectActionExposureSummary = {
  actionLabels: string[];
  objectLabel: string;
  objectTypeId: string;
};

function objectActionExposureSummaries(
  config: LogicPublishConfiguration,
  ontology: OntologyRegistryResponse | null,
  actionTypes: readonly ActionType[],
  i18n: ReturnType<typeof useI18n>
): ObjectActionExposureSummary[] {
  const selectedObjectTypeIds = new Set(config.objectTypeIds);
  const registryObjectTypes = ontology?.objectTypes ?? [];
  const selectedObjectTypes = registryObjectTypes.filter((objectType) => selectedObjectTypeIds.has(objectType.id));
  const fallbackObjectTypes = config.objectTypeIds
    .filter((objectTypeId) => !selectedObjectTypes.some((objectType) => objectType.id === objectTypeId))
    .map((objectTypeId) => ({
      id: objectTypeId,
      label: objectTypeId,
      generatedActionKinds: ["create", "modify", "delete"] as const
    }));
  return [...selectedObjectTypes, ...fallbackObjectTypes].map((objectType) => {
    const relevantActions = actionTypes.filter((action) => objectTypeIdsFromAction(action).includes(objectType.id));
    return {
      actionLabels: relevantActions.length
        ? relevantActions.map(actionLabel)
        : generatedObjectActionLabels(objectType),
      objectLabel: objectTypeLabel(objectType, i18n),
      objectTypeId: objectType.id
    };
  });
}

function objectTypeLabel(
  objectType: Pick<RegistryObjectType, "id" | "label">,
  i18n: ReturnType<typeof useI18n>
): string {
  return logicDisplayText(objectType.label ?? objectType.id, i18n, objectType.id);
}

function actionLabel(action: ActionType): string {
  return action.name ?? action.title ?? action.id;
}

function objectTypeIdsFromAction(action: ActionType): string[] {
  return [
    ...(action.objectTypes ?? []),
    action.ontology?.primaryObjectType,
    ...(action.ontology?.affectedObjectTypes ?? []),
    ...(action.ontology?.effectObjectTypes ?? [])
  ].filter((value): value is string => Boolean(value));
}

function generatedObjectActionLabels(
  objectType: Pick<RegistryObjectType, "id" | "label" | "generatedActionKinds"> | {
    id: string;
    label: string;
    generatedActionKinds: readonly ["create", "modify", "delete"][number][];
  }
): string[] {
  const objectLabel = titleCaseObjectLabel(typeof objectType.label === "string" ? objectType.label : objectType.id);
  const kinds = objectType.generatedActionKinds?.length
    ? objectType.generatedActionKinds.filter((kind): kind is "create" | "modify" | "delete" =>
        kind === "create" || kind === "modify" || kind === "delete"
      )
    : ["create", "modify", "delete"] as const;
  return kinds.map((kind) => `${generatedActionVerb(kind)} ${objectLabel}`);
}

function generatedActionVerb(kind: "create" | "modify" | "delete"): string {
  if (kind === "modify") return "Edit";
  if (kind === "delete") return "Delete";
  return "Create";
}

function titleCaseObjectLabel(label: string): string {
  const trimmed = label.trim();
  if (!trimmed || /[A-Z]/.test(trimmed)) return trimmed;
  return trimmed.replace(/\b[a-z0-9]/g, (value) => value.toUpperCase());
}

function parameterSchemaLabels(parameters: readonly LogicParameterDefinition[], i18n: ReturnType<typeof useI18n>): string[] {
  return parameters.map((parameter) => {
    const label = logicDisplayText(parameter.label, i18n, parameter.id);
    const structFields = parameter.structFields
      ?.map((field) => `${field.name || field.id}: ${field.type}`)
      .join(", ");
    return structFields ? `${label}: ${structFields}` : `${label}: ${parameter.type}`;
  });
}

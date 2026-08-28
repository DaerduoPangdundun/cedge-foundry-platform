import { Button, Icon, InputGroup, Tag } from "@blueprintjs/core";
import type { PipelineCustomFunctionDefinition, PipelinePreviewColumn } from "#shared/pipeline";
import type { I18nApi, MessageKey } from "../../../i18n";
import { nodeIcon } from "../graph/pipelineGraphUtils";
import type { PipelineNode } from "../core/pipelineTypes";
import type { TransformDefinition } from "./pipelineTransformCatalog";

export function TransformDetailPanel({
  definition,
  i18n
}: {
  definition: TransformDefinition | undefined;
  i18n: I18nApi;
}) {
  if (!definition) return null;
  return (
    <article className="pipeline-transform-detail-panel">
      <header>
        <strong>{i18n.t(definition.labelKey)}</strong>
        <Tag minimal>{definition.id === "cast" ? "v2" : "v1"}</Tag>
      </header>
      <p>{i18n.t(definition.descriptionKey)}</p>
      {definition.id === "cast" ? (
        <>
          <strong>{i18n.t("pipeline.transform.parameters")}:</strong>
          <ul>
            <li>
              <b>{i18n.t("pipeline.transform.expression")}:</b>{" "}
              {i18n.t("pipeline.transform.castExpressionDescription")}
            </li>
            <li>
              <b>{i18n.t("pipeline.transform.type")}:</b>{" "}
              {i18n.t("pipeline.transform.castTypeDescription")}
            </li>
          </ul>
        </>
      ) : definition.id === "dropColumns" ? (
        <>
          <strong>{i18n.t("pipeline.transform.parameters")}:</strong>
          <ul>
            <li>
              <b>{i18n.t("pipeline.transform.columnsToDrop")}:</b>{" "}
              {i18n.t("pipeline.transform.columnsToDropDescription")}
            </li>
          </ul>
        </>
      ) : definition.id === "extractFileMetadata" ? (
        <>
          <strong>{i18n.t("pipeline.transform.parameters")}:</strong>
          <ul>
            <li>
              <b>{i18n.t("pipeline.transform.datasetInformationToInclude")}:</b>{" "}
              {i18n.t("pipeline.transform.datasetInformationDescription")}
            </li>
          </ul>
        </>
      ) : definition.id === "imageToEmbeddings" ? (
        <>
          <strong>{i18n.t("pipeline.transform.parameters")}:</strong>
          <ul>
            <li>
              <b>{i18n.t("pipeline.transform.mediaReference")}:</b>{" "}
              {i18n.t("pipeline.transform.mediaReferenceDescription")}
            </li>
            <li>
              <b>{i18n.t("pipeline.transform.model")}:</b>{" "}
              {i18n.t("pipeline.transform.embeddingModelDescription")}
            </li>
          </ul>
        </>
      ) : null}
      <Button disabled icon="help" small>{i18n.t("pipeline.transform.examples")}</Button>
    </article>
  );
}

export function TransformCatalogPanel({
  activeCategoryKeys,
  columns,
  filteredTransforms,
  customFunctions,
  i18n,
  node,
  query,
  onBeginTransform,
  onBeginCustomFunction,
  onGenerateSuggestedTransform,
  onQueryChange
}: {
  activeCategoryKeys: MessageKey[];
  columns: PipelinePreviewColumn[];
  filteredTransforms: TransformDefinition[];
  customFunctions: PipelineCustomFunctionDefinition[];
  i18n: I18nApi;
  node: PipelineNode;
  query: string;
  onBeginTransform: (kind: TransformDefinition["id"]) => void;
  onBeginCustomFunction: (definition: PipelineCustomFunctionDefinition) => void;
  onGenerateSuggestedTransform: () => void;
  onQueryChange: (query: string) => void;
}) {
  return (
    <div className="pipeline-transform-main pipeline-transform-catalog-main">
      <div className="pipeline-transform-catalog-card">
        <div className="pipeline-transform-source-strip">
          <Tag minimal icon={nodeIcon(node.kind) as never}>
            <strong>{node.label}</strong>
            <small>{i18n.t("pipeline.preview.columnsCount", { count: i18n.number(columns.length) })}</small>
          </Tag>
        </div>
        <InputGroup
          leftIcon="search"
          placeholder={i18n.t("pipeline.transform.searchPlaceholder")}
          value={query}
          onChange={(event) => onQueryChange(event.currentTarget.value)}
        />
        <div className="pipeline-transform-start-columns">
          <span>{i18n.t("pipeline.transform.startColumns")}</span>
          <div className="pipeline-transform-start-column-list">
            {columns.map((column) => (
              <button key={column.key} type="button">
                <Icon icon={column.type === "Timestamp" ? "time" : "citation"} />
                <span>{column.label}</span>
              </button>
            ))}
          </div>
        </div>
        <div className="pipeline-transform-catalog-browser">
          <nav className="pipeline-transform-categories" aria-label={i18n.t("pipeline.transform.categories")}>
            {activeCategoryKeys.map((key, index) => (
              <button className={index === 0 ? "active" : ""} key={key} type="button">
                {i18n.t(key)}
              </button>
            ))}
          </nav>
          <section aria-label={i18n.t("pipeline.transform.functions")}>
            {filteredTransforms.map((definition, index) => (
              <button className={index === 0 ? "active" : ""} key={definition.id} type="button" onClick={() => onBeginTransform(definition.id)}>
                <span>{i18n.t(definition.labelKey)}</span>
              </button>
            ))}
            {customFunctions
              .filter((definition) => !query.trim()
                || `${definition.name} ${definition.description ?? ""}`.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()))
              .map((definition) => (
                <button key={`custom:${definition.id}`} type="button" onClick={() => onBeginCustomFunction(definition)}>
                  <Icon icon="function" />
                  <span>{definition.name}</span>
                </button>
              ))}
          </section>
        </div>
      </div>
      <Button icon="generate" className="pipeline-transform-catalog-generate" onClick={onGenerateSuggestedTransform} small>
        {i18n.t("pipeline.action.generate")}
      </Button>
    </div>
  );
}

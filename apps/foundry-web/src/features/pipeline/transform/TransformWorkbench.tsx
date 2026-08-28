import { Button, Icon, InputGroup, Tag } from "@blueprintjs/core";
import type { PipelineCustomFunctionDefinition, PipelinePreviewColumn } from "#shared/pipeline";
import type { I18nApi, MessageKey } from "../../../i18n";
import { nodeIcon } from "../graph/pipelineGraphUtils";
import type { PipelineNode, PipelineTransformStep } from "../core/pipelineTypes";
import { columnIconForType, type TransformDefinition } from "./pipelineTransformCatalog";
import type { TransformDraft } from "./pipelineTransformDraftModel";
import { TransformDetailPanel } from "./TransformCatalogPanel";
import { TransformDraftCardHost, type TransformDraftCardHostProps } from "./TransformDraftCardHost";
import { TransformStepRows } from "./TransformStepRows";

export function TransformWorkbench({
  activeCategoryKeys,
  activeColumns,
  draft,
  draftCardHostProps,
  fileOutputTableMode,
  fileSourceOnlyMode,
  fileTransformMode,
  filteredTransforms,
  customFunctions,
  generateTransformSuggestion,
  i18n,
  node,
  openTransform,
  openCustomFunction,
  query,
  searchFocused,
  setQuery,
  setSearchFocused,
  setSelectedPreviewColumnKey,
  steps,
  tableName
}: {
  activeCategoryKeys: MessageKey[];
  activeColumns: PipelinePreviewColumn[];
  draft: TransformDraft | null;
  draftCardHostProps: TransformDraftCardHostProps;
  fileOutputTableMode: boolean;
  fileSourceOnlyMode: boolean;
  fileTransformMode: boolean;
  filteredTransforms: TransformDefinition[];
  customFunctions: PipelineCustomFunctionDefinition[];
  generateTransformSuggestion: () => void;
  i18n: I18nApi;
  node: PipelineNode;
  openTransform: (transformId: TransformDefinition["id"]) => void;
  openCustomFunction: (definition: PipelineCustomFunctionDefinition) => void;
  query: string;
  searchFocused: boolean;
  setQuery: (query: string) => void;
  setSearchFocused: (focused: boolean) => void;
  setSelectedPreviewColumnKey: (columnKey: string) => void;
  steps: PipelineTransformStep[];
  tableName: string;
}) {
  const searchOpen = (searchFocused || query.trim().length > 0) && !draft;
  const showTransformDetail = fileSourceOnlyMode || Boolean(query.trim());
  const startColumnLimit = fileOutputTableMode ? 8 : 6;

  return (
    <div className="pipeline-transform-workbench">
      <div className="pipeline-transform-step-stack">
        {fileTransformMode ? (
          <div className="pipeline-transform-file-source-strip">
            <Tag minimal icon={nodeIcon(node.kind) as never}>
              <strong>{node.label}</strong>
              <small>{i18n.t("pipeline.transform.files")}</small>
            </Tag>
          </div>
        ) : null}
        <TransformStepRows
          activeColumns={activeColumns}
          i18n={i18n}
          steps={steps}
          tableName={tableName}
        />
        <TransformDraftCardHost {...draftCardHostProps} />
        {draft && fileTransformMode ? null : (
          <div className="pipeline-transform-search-row">
            <InputGroup
              leftIcon="search"
              placeholder={i18n.t("pipeline.transform.searchPlaceholder")}
              rightElement={query
                ? <Button icon="cross" minimal onClick={() => setQuery("")} small />
                : searchFocused
                  ? <Button icon="cross" minimal onClick={() => setSearchFocused(false)} small>{i18n.t("pipeline.transform.clear")}</Button>
                  : <span className="pipeline-transform-slash">/</span>}
              value={query}
              onChange={(event) => setQuery(event.currentTarget.value)}
              onFocus={() => setSearchFocused(true)}
            />
            <Button icon="generate" onClick={generateTransformSuggestion} small>{i18n.t("pipeline.action.generate")}</Button>
            <Button aria-label={i18n.t("pipeline.transform.copyStep")} icon="clipboard" minimal small />
            <Button aria-label={i18n.t("pipeline.transform.duplicateStep")} icon="duplicate" minimal small />
            <Button aria-label={i18n.t("pipeline.transform.chart")} icon="chart" minimal small />
          </div>
        )}
      </div>
      {searchOpen ? (
        <div className={`pipeline-transform-search-results${fileSourceOnlyMode ? " file-mode" : ""}${showTransformDetail && !fileSourceOnlyMode ? " with-detail" : ""}`}>
          {!query.trim() && !fileSourceOnlyMode ? (
            <div className="pipeline-transform-search-start-columns">
              <span>{i18n.t("pipeline.transform.startColumns")}</span>
              <div className="pipeline-transform-search-start-column-list">
                {activeColumns.slice(0, startColumnLimit).map((column) => (
                  <button key={column.key} type="button" onClick={() => setSelectedPreviewColumnKey(column.key)}>
                    <Icon icon={columnIconForType(column.type)} />
                    <span>{column.label}</span>
                  </button>
                ))}
                {activeColumns.length > startColumnLimit ? (
                  <button className="pipeline-transform-all-columns-chip" type="button">
                    <Icon icon="stacked-chart" />
                    <span>{i18n.t("pipeline.transform.allColumns")}</span>
                  </button>
                ) : null}
              </div>
            </div>
          ) : null}
          <aside>
            {activeCategoryKeys.map((key, index) => (
              <button className={index === 0 ? "active" : ""} key={key} type="button">{i18n.t(key)}</button>
            ))}
          </aside>
          <section>
            {filteredTransforms.map((definition) => (
              <button key={definition.id} type="button" onClick={() => openTransform(definition.id)}>
                <span>{i18n.t(definition.labelKey)}</span>
              </button>
            ))}
            {customFunctions
              .filter((definition) => !query.trim()
                || `${definition.name} ${definition.description ?? ""}`.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()))
              .map((definition) => (
                <button key={`custom:${definition.id}`} type="button" onClick={() => openCustomFunction(definition)}>
                  <Icon icon="function" />
                  <span>{definition.name}</span>
                  <Tag minimal>{i18n.t(`pipeline.customFunctions.kind.${definition.kind}` as never)}</Tag>
                </button>
              ))}
            {query.trim().toLowerCase() === "drop" || query.trim().toLowerCase() === "agg" ? (
              <button className="pipeline-transform-unsupported-search" type="button">
                {query.trim().toLowerCase() === "agg"
                  ? i18n.t("pipeline.transform.showUnsupportedItem")
                  : i18n.t("pipeline.transform.showUnsupportedItems", { count: i18n.number(2) })}
              </button>
            ) : null}
          </section>
          {showTransformDetail ? <TransformDetailPanel definition={filteredTransforms[0]} i18n={i18n} /> : null}
        </div>
      ) : null}
    </div>
  );
}

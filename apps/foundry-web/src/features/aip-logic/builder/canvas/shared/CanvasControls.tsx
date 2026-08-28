import { Button, Icon, Tag } from "@blueprintjs/core";
import { useId, useState } from "react";
import { useI18n } from "../../../../../i18n/context";
import type { ActionType, LogicFunctionDefinition } from "../../../../../shared/types";
import { logicDisplayText } from "../../../shared/logic-format";
import type { ControlFlowBlockKind, LogicBuilderAddBlockKind } from "../control-flow/control-flow-shared";

type TopLevelCatalogItem = {
  action?: () => void;
  actionType?: ActionType;
  description: string;
  enabled: boolean;
  functionDetails?: {
    inputTypes: string[];
    ontologyBindings: string;
    outputType: string;
    published: string;
    version: string;
  };
  functionDefinition?: LogicFunctionDefinition;
  group: "action" | "ai" | "control" | "data" | "function" | "object";
  icon: string;
  label: string;
  searchTerms?: string;
};

export function LogicBuilderAddBlockToolbar({
  active,
  actionTypes = [],
  canPasteBlock = false,
  onAddAction,
  onAddSemanticSearch,
  onAddUseLlm,
  onAddControlFlowBlock,
  functionDefinitions = [],
  onAddFunction,
  onPasteBlock = () => undefined
}: {
  active?: "semantic" | "llm";
  actionTypes?: ActionType[];
  canPasteBlock?: boolean;
  onAddAction?: (action: ActionType) => void;
  onAddSemanticSearch: () => void;
  onAddUseLlm: () => void;
  onAddControlFlowBlock: (kind: LogicBuilderAddBlockKind) => void;
  functionDefinitions?: LogicFunctionDefinition[];
  onAddFunction?: (definition: LogicFunctionDefinition) => void;
  onPasteBlock?: () => void;
}) {
  const i18n = useI18n();
  const [catalogOpen, setCatalogOpen] = useState(false);
  const unavailableTitle = i18n.t("logic.builderToolUnavailable");
  const pasteBlockTitle = i18n.t("logic.blockToolPaste");
  return (
    <div className="logic-builder-top-add-block">
      <div className="logic-builder-initial-toolbar">
        <Button active={catalogOpen} icon="search" minimal onClick={() => setCatalogOpen((current) => !current)}>
          {i18n.t("logic.allBlocks")} <kbd>/</kbd>
        </Button>
        <UseLlmToolbarButton active={active === "llm"} onAddUseLlm={onAddUseLlm} />
        <SemanticSearchToolbarButton active={active === "semantic"} onAddSemanticSearch={onAddSemanticSearch} />
        <ControlFlowToolbarButton onAddControlFlowBlock={onAddControlFlowBlock} />
        <Button disabled icon="cube" minimal rightIcon="caret-down" title={unavailableTitle}>{i18n.t("logic.ontology")}</Button>
        <Button disabled minimal title={unavailableTitle}>(x)</Button>
        <Button disabled icon={"panel-table" as never} minimal title={unavailableTitle} />
        <Button
          aria-label={pasteBlockTitle}
          disabled={!canPasteBlock}
          icon="clipboard"
          minimal
          title={pasteBlockTitle}
          onClick={onPasteBlock}
        />
      </div>
      {catalogOpen ? (
        <TopLevelBlockCatalog
          actionTypes={actionTypes}
          active={active}
          onAddAction={onAddAction}
          onAddControlFlowBlock={onAddControlFlowBlock}
          onAddSemanticSearch={onAddSemanticSearch}
          onAddUseLlm={onAddUseLlm}
          onClose={() => setCatalogOpen(false)}
          functionDefinitions={functionDefinitions}
          onAddFunction={onAddFunction}
        />
      ) : null}
    </div>
  );
}

function SemanticSearchToolbarButton({
  active,
  onAddSemanticSearch
}: {
  active: boolean;
  onAddSemanticSearch: () => void;
}) {
  const i18n = useI18n();
  const [previewOpen, setPreviewOpen] = useState(false);
  return (
    <div
      className="logic-builder-toolbar-preview-wrap"
      onMouseEnter={() => setPreviewOpen(true)}
      onMouseLeave={() => setPreviewOpen(false)}
    >
      <Button
        active={active}
        icon="search"
        minimal
        onBlur={() => setPreviewOpen(false)}
        onClick={onAddSemanticSearch}
        onFocus={() => setPreviewOpen(true)}
      >
        {i18n.t("logic.semanticSearch")}
      </Button>
      {previewOpen ? (
        <div className="logic-builder-semantic-preview-card" role="tooltip">
          <header>
            <strong>{i18n.t("logic.semanticSearch")}</strong>
            <span>{i18n.t("logic.semanticSearchHoverDescription")}</span>
          </header>
          <div className="logic-builder-semantic-preview-art" aria-hidden="true">
            <section>
              <strong>{i18n.t("logic.semanticSearchPreviewObject")}</strong>
              <small>{i18n.t("logic.semanticSearchPreviewObjectCount", { count: i18n.number(328) })}</small>
              <p>{i18n.t("logic.semanticSearchPreviewQuery")} <b>{i18n.t("logic.semanticSearchPreviewField")}</b></p>
            </section>
            <section>
              <strong>{i18n.t("logic.semanticSearchPreviewResult")}</strong>
              <small>{i18n.t("logic.semanticSearchPreviewResultCount", { count: i18n.number(18) })}</small>
              <p>{i18n.t("logic.semanticSearchPreviewArrivalLate")}</p>
              <p>{i18n.t("logic.semanticSearchPreviewLongWait")}</p>
            </section>
          </div>
        </div>
      ) : null}
    </div>
  );
}

function TopLevelBlockCatalog({
  actionTypes,
  active,
  functionDefinitions,
  onAddAction,
  onAddControlFlowBlock,
  onAddSemanticSearch,
  onAddUseLlm,
  onAddFunction,
  onClose
}: {
  actionTypes: ActionType[];
  active?: "semantic" | "llm";
  functionDefinitions: LogicFunctionDefinition[];
  onAddAction?: (action: ActionType) => void;
  onAddControlFlowBlock: (kind: LogicBuilderAddBlockKind) => void;
  onAddSemanticSearch: () => void;
  onAddUseLlm: () => void;
  onAddFunction?: (definition: LogicFunctionDefinition) => void;
  onClose: () => void;
}) {
  const i18n = useI18n();
  const [query, setQuery] = useState("");
  const [activeItemKey, setActiveItemKey] = useState<string | null>(null);
  const normalizedQuery = query.trim().toLowerCase();
  const items: TopLevelCatalogItem[] = [
    {
      action: () => onAddControlFlowBlock("create_variable"),
      description: i18n.t("logic.createVariable"),
      enabled: true,
      group: "data",
      icon: "variable",
      label: i18n.t("logic.createVariable"),
      searchTerms: "create variable expression calculation formula"
    },
    {
      action: () => onAddControlFlowBlock("query_objects"),
      description: i18n.t("logic.queryObjects"),
      enabled: true,
      group: "data",
      icon: "search",
      label: i18n.t("logic.queryObjects"),
      searchTerms: "query objects ontology objectset spatial filter"
    },
    {
      action: () => onAddUseLlm(),
      description: i18n.t("logic.useLlmHoverDescription"),
      enabled: active !== "llm",
      group: "ai",
      icon: "data-lineage",
      label: i18n.t("logic.useLlm")
    },
    {
      action: () => onAddSemanticSearch(),
      description: i18n.t("logic.semanticSearchDescription"),
      enabled: active !== "semantic",
      group: "ai",
      icon: "search",
      label: i18n.t("logic.semanticSearch")
    },
    {
      action: () => onAddControlFlowBlock("condition"),
      description: i18n.t("logic.conditionalDescription"),
      enabled: true,
      group: "control",
      icon: "git-branch",
      label: i18n.t("logic.conditional")
    },
    {
      action: () => onAddControlFlowBlock("loop"),
      description: i18n.t("logic.loopDescription"),
      enabled: true,
      group: "control",
      icon: "repeat",
      label: i18n.t("logic.loop")
    },
    {
      action: () => onAddControlFlowBlock("create_array"),
      description: i18n.t("logic.createArrayDescription"),
      enabled: true,
      group: "data",
      icon: "panel-table",
      label: i18n.t("logic.createArray"),
      searchTerms: "create array create map from arrays create an empty array"
    },
    {
      action: () => onAddControlFlowBlock("array_to_list"),
      description: i18n.t("logic.arrayToListDescription"),
      enabled: true,
      group: "data",
      icon: "panel-table",
      label: i18n.t("logic.arrayToList")
    },
    {
      action: () => onAddControlFlowBlock("execute_function"),
      description: i18n.t("logic.textEmbeddingAda002Description"),
      enabled: true,
      group: "function",
      icon: "function",
      label: i18n.t("logic.embedding"),
      functionDetails: {
        inputTypes: ["inputs", "params"],
        ontologyBindings: i18n.t("logic.noOntologyBindings"),
        outputType: "FunctionsGenericEmbeddingsResponse",
        published: i18n.t("logic.publishedOneHourAgo"),
        version: "1.133.0"
      },
      searchTerms: "embedding vector text runtime default aip model"
    },
    ...functionDefinitions.map((definition): TopLevelCatalogItem => ({
      action: onAddFunction ? () => onAddFunction(definition) : undefined,
      description: logicDisplayText(definition.description, i18n, i18n.t("logic.noDocumentationProvided")),
      enabled: definition.status !== "deprecated" && Boolean(onAddFunction),
      functionDefinition: definition,
      functionDetails: {
        inputTypes: definition.inputs.length
          ? definition.inputs.map((input) => `${logicDisplayText(input.label, i18n, input.id)}: ${input.type}`)
          : [i18n.t("logic.noValueSet")],
        ontologyBindings: definition.ontologyBinding.objectTypeIds.length
          ? definition.ontologyBinding.objectTypeIds.join(", ")
          : i18n.t("logic.noOntologyBindings"),
        outputType: functionOutputType(definition, i18n),
        published: i18n.status(definition.status),
        version: definition.version
      },
      group: "function",
      icon: "function",
      label: logicDisplayText(definition.title, i18n, definition.id),
      searchTerms: [definition.id, definition.apiName, ...definition.tags].filter(Boolean).join(" ")
    })),
    ...actionTypes.map((action): TopLevelCatalogItem => ({
      action: onAddAction ? () => onAddAction(action) : undefined,
      actionType: action,
      description: action.description?.trim() || i18n.t("logic.noDocumentationProvided"),
      enabled: Boolean(onAddAction),
      group: "action",
      icon: "clean",
      label: actionCatalogLabel(action)
    })),
    {
      description: i18n.t("logic.builderToolUnavailable"),
      enabled: false,
      group: "object",
      icon: "cube",
      label: i18n.t("logic.ontology")
    },
    {
      description: i18n.t("logic.builderToolUnavailable"),
      enabled: false,
      group: "data",
      icon: "code",
      label: i18n.t("logic.inlineCodeBlock")
    }
  ];
  const filteredItems = normalizedQuery
    ? items.filter((item) => `${item.label} ${item.description} ${item.searchTerms ?? ""}`.toLowerCase().includes(normalizedQuery))
    : items;
  const activeItem = filteredItems.find((item) => item.label === activeItemKey)
    ?? filteredItems.find((item) => item.enabled)
    ?? filteredItems[0]
    ?? null;
  const categories = [
    ["all", i18n.t("logic.all"), items.length],
    ["action", i18n.t("logic.action"), items.filter((item) => item.group === "action").length],
    ["function", i18n.t("logic.function"), items.filter((item) => item.group === "function").length],
    ["ai", i18n.t("logic.useLlm"), items.filter((item) => item.group === "ai").length],
    ["control", i18n.t("logic.controlFlow"), items.filter((item) => item.group === "control").length],
    ["data", i18n.t("logic.dataPreparation"), items.filter((item) => item.group === "data").length],
    ["object", i18n.t("logic.object"), items.filter((item) => item.group === "object").length]
  ] as const;

  function select(item: TopLevelCatalogItem) {
    if (!item.enabled || !item.action) return;
    item.action();
    onClose();
  }

  return (
    <div className="logic-builder-global-block-catalog">
      <div className="logic-builder-global-block-catalog-search">
        <button className="logic-builder-global-block-catalog-scope" type="button">
          <Icon icon="cube" />
          <span>{i18n.t("logic.allOntologies")}</span>
          <Icon icon="caret-down" />
        </button>
        <label>
          <Icon icon="search" />
          <input
            autoFocus
            placeholder={i18n.t("logic.searchBlocks")}
            value={query}
            onChange={(event) => setQuery(event.currentTarget.value)}
          />
        </label>
        <button aria-label={i18n.t("logic.clear")} type="button" onClick={onClose}>
          <Icon icon="cross" />
        </button>
      </div>
      <div className="logic-builder-global-block-catalog-body">
        <nav aria-label={i18n.t("logic.allBlocks")}>
          {categories.map(([id, label, count]) => (
            <button className={id === "all" ? "is-active" : undefined} key={id} type="button">
              <span>{label}</span>
              <small>{i18n.number(count)}</small>
            </button>
          ))}
        </nav>
        <div className="logic-builder-global-block-catalog-list">
          {filteredItems.map((item) => (
            <button
              className={item.label === activeItem?.label ? "is-active" : undefined}
              disabled={!item.enabled}
              key={catalogItemKey(item)}
              type="button"
              onClick={() => select(item)}
              onFocus={() => setActiveItemKey(item.label)}
              onMouseEnter={() => setActiveItemKey(item.label)}
            >
              <Icon icon={item.icon as never} />
              <span>{item.label}</span>
            </button>
          ))}
        </div>
        <aside className="logic-builder-global-block-catalog-detail">
          {activeItem ? (
            <>
              <header>
                <span className="logic-builder-global-block-catalog-detail-icon">
                  <Icon icon={activeItem.icon as never} />
                </span>
                <div>
                  <strong>{activeItem.label}</strong>
                  <div className="logic-builder-global-block-catalog-detail-meta">
                    <Tag minimal>{catalogGroupLabel(activeItem.group, i18n)}</Tag>
                    {activeItem.functionDetails ? (
                      <>
                        <span>{activeItem.functionDetails.published}</span>
                        <Tag minimal>{activeItem.functionDetails.version}</Tag>
                        <Tag minimal>{i18n.t("logic.latest")}</Tag>
                      </>
                    ) : null}
                  </div>
                </div>
              </header>
              {activeItem.functionDetails ? (
                <div className="logic-builder-global-block-catalog-function-detail">
                  <section>
                    <strong>{i18n.t("logic.ontologyBindings")}</strong>
                    <p>{activeItem.functionDetails.ontologyBindings}</p>
                  </section>
                  <div className="logic-builder-global-block-catalog-function-io">
                    <section>
                      <strong>{i18n.t("logic.inputs")}</strong>
                      {activeItem.functionDetails.inputTypes.map((inputType) => (
                        <span key={inputType}><Icon icon="help" />{inputType}</span>
                      ))}
                    </section>
                    <section>
                      <strong>{i18n.t("logic.output")}</strong>
                      <span><Icon icon="help" />{activeItem.functionDetails.outputType}</span>
                    </section>
                  </div>
                  <p>{i18n.t("logic.noDocumentationProvided")}</p>
                </div>
              ) : (
                <p>{activeItem.description}</p>
              )}
              {activeItem.actionType ? (
                <dl>
                  <div>
                    <dt>{i18n.t("logic.ontologyBinding")}</dt>
                    <dd>{actionCatalogObjectLabel(activeItem.actionType)}</dd>
                  </div>
                </dl>
              ) : null}
              <button disabled={!activeItem.enabled} type="button" onClick={() => select(activeItem)}>
                {activeItem.enabled ? i18n.t("logic.selectAction") : i18n.t("logic.builderToolUnavailable")}
              </button>
            </>
          ) : (
            <p>{i18n.t("logic.noNextActions")}</p>
          )}
        </aside>
      </div>
    </div>
  );
}

function catalogGroupLabel(group: TopLevelCatalogItem["group"], i18n: ReturnType<typeof useI18n>): string {
  if (group === "action") return i18n.t("logic.action");
  if (group === "ai" || group === "function") return i18n.t("logic.function");
  if (group === "control") return i18n.t("logic.controlFlow");
  if (group === "data") return i18n.t("logic.dataPreparation");
  return i18n.t("logic.object");
}

function catalogItemKey(item: TopLevelCatalogItem): string {
  return item.functionDefinition ? `function:${item.functionDefinition.id}` : `${item.group}:${item.label}`;
}

function functionOutputType(definition: LogicFunctionDefinition, i18n: ReturnType<typeof useI18n>): string {
  if (!definition.outputs.length) return i18n.t("logic.noValueSet");
  if (definition.outputs.length === 1) {
    const output = definition.outputs[0]!;
    return `${logicDisplayText(output.label, i18n, output.id)}: ${output.type}`;
  }
  return definition.outputs.map((output) => `${output.id}: ${output.type}`).join(", ");
}

function actionCatalogLabel(action: ActionType): string {
  return action.name ?? action.title ?? action.id;
}

function actionCatalogObjectLabel(action: ActionType): string {
  const titleObjectLabel = actionCatalogLabel(action).replace(/^(Create|Edit|Modify|Delete)\s+/i, "").trim();
  if (titleObjectLabel && titleObjectLabel !== actionCatalogLabel(action)) return titleObjectLabel;
  return action.ontology?.primaryObjectType ?? action.objectTypes?.[0] ?? action.id;
}

function ControlFlowToolbarButton({
  onAddControlFlowBlock
}: {
  onAddControlFlowBlock: (kind: ControlFlowBlockKind) => void;
}) {
  const i18n = useI18n();
  const tooltipId = useId();
  const [open, setOpen] = useState(false);

  function add(kind: ControlFlowBlockKind) {
    setOpen(false);
    onAddControlFlowBlock(kind);
  }

  return (
    <span className="logic-builder-control-flow-menu-wrap">
      <Button
        aria-expanded={open}
        aria-describedby={tooltipId}
        icon={"git-branch" as never}
        minimal
        rightIcon="caret-down"
        onClick={() => setOpen((current) => !current)}
      >
        {i18n.t("logic.controlFlow")}
      </Button>
      {!open ? (
        <span className="logic-builder-control-flow-preview" id={tooltipId} role="tooltip">
          <span className="logic-builder-control-flow-preview__card">
            <span className="logic-builder-use-llm-preview__header">
              <strong>{i18n.t("logic.controlFlow")}</strong>
              <span>{i18n.t("logic.controlFlowHoverDescription")}</span>
            </span>
            <span className="logic-builder-control-flow-preview__demo" aria-hidden="true">
              <span className="logic-builder-flow-mini-node is-left">
                <i />
                <b />
                <b />
              </span>
              <span className="logic-builder-flow-mini-node is-right">
                <i />
                <b />
                <b />
              </span>
              <span className="logic-builder-flow-mini-card">
                <Icon icon={"git-branch" as never} />
              </span>
              <span className="logic-builder-flow-mini-line is-left-top" />
              <span className="logic-builder-flow-mini-line is-left-bottom" />
              <span className="logic-builder-flow-mini-line is-right-top" />
              <span className="logic-builder-flow-mini-line is-right-bottom" />
            </span>
          </span>
        </span>
      ) : null}
      {open ? (
        <div className="logic-builder-control-flow-menu" role="menu">
          <button onClick={() => add("condition")} role="menuitem" type="button">
            <Icon icon={"git-branch" as never} />
            <span>
              <strong>{i18n.t("logic.conditional")}</strong>
              <small>{i18n.t("logic.conditionalDescription")}</small>
            </span>
          </button>
          <button onClick={() => add("loop")} role="menuitem" type="button">
            <Icon icon="repeat" />
            <span>
              <strong>{i18n.t("logic.loop")}</strong>
              <small>{i18n.t("logic.loopDescription")}</small>
            </span>
          </button>
          <button onClick={() => add("create_array")} role="menuitem" type="button">
            <Icon icon={"panel-table" as never} />
            <span>
              <strong>{i18n.t("logic.createArray")}</strong>
              <small>{i18n.t("logic.createArrayDescription")}</small>
            </span>
          </button>
          <button onClick={() => add("array_to_list")} role="menuitem" type="button">
            <Icon icon={"panel-table" as never} />
            <span>
              <strong>{i18n.t("logic.arrayToList")}</strong>
              <small>{i18n.t("logic.arrayToListDescription")}</small>
            </span>
          </button>
          <button onClick={() => add("query_objects")} role="menuitem" type="button">
            <Icon icon="search" />
            <span>
              <strong>{i18n.t("logic.queryObjects")}</strong>
              <small>{i18n.t("logic.queryObjects")}</small>
            </span>
          </button>
        </div>
      ) : null}
    </span>
  );
}

function UseLlmToolbarButton({
  active,
  onAddUseLlm
}: {
  active: boolean;
  onAddUseLlm: () => void;
}) {
  const i18n = useI18n();
  const tooltipId = useId();

  return (
    <span className="logic-builder-toolbar-preview-wrap">
      <Button
        active={active}
        aria-describedby={tooltipId}
        icon={"data-lineage" as never}
        minimal
        onClick={onAddUseLlm}
      >
        {i18n.t("logic.useLlm")}
      </Button>
      <span className="logic-builder-use-llm-preview" id={tooltipId} role="tooltip">
        <span className="logic-builder-use-llm-preview__card">
          <span className="logic-builder-use-llm-preview__header">
            <strong>{i18n.t("logic.useLlm")}</strong>
            <span>{i18n.t("logic.useLlmHoverDescription")}</span>
          </span>
        </span>
      </span>
    </span>
  );
}

export function LogicBuilderCanvasQuickControls() {
  const i18n = useI18n();
  return (
    <div className="logic-builder-canvas-quick-controls" aria-label={i18n.t("logic.selectedBlockControls")}>
      <button aria-label={i18n.t("logic.moveSelectedBlock")} type="button">
        <Icon icon="swap-vertical" size={14} />
      </button>
      <button aria-label={i18n.t("logic.removeSelectedBlock")} type="button">
        <Icon icon="cross" size={14} />
      </button>
      <button aria-label={i18n.t("logic.showKeyboardShortcuts")} type="button">
        <Icon icon="key-command" size={14} />
      </button>
    </div>
  );
}

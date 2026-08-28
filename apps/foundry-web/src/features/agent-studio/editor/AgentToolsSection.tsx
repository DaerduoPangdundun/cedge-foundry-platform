import { Button, Icon, InputGroup, Tag } from "@blueprintjs/core";
import type { RegisteredToolDescriptor } from "#shared";
import { useEffect, useMemo, useRef, useState } from "react";
import type { MessageKey } from "../../../i18n";
import { useI18n } from "../../../i18n/context";
import { studioCopy } from "../model/copy";
import { QUERY_OBJECT_VARIANTS } from "./editorConfigurationCatalog";

type ToolPickerFilter = "recommended" | "all" | "function" | "data" | "platform" | "application";

const TOOL_PICKER_FILTERS: Array<{ id: ToolPickerFilter; labelKey: MessageKey }> = [
  { id: "recommended", labelKey: "agentStudio.recommended" },
  { id: "function", labelKey: "agentStudio.toolPicker.functions" },
  { id: "data", labelKey: "agentStudio.toolPicker.dataObjects" },
  { id: "platform", labelKey: "agentStudio.toolPicker.platform" },
  { id: "application", labelKey: "agentStudio.toolPicker.application" },
  { id: "all", labelKey: "common.all" }
];

const RECOMMENDED_TOOL_NAMES = new Set([
  "agent.call_function",
  "agent.list_logic_functions",
  "agent.list_project_resources",
  "agent.query_connection_records",
  "agent.read_resource_file",
  "agent.inspect_excel",
  "agent.inspect_pdf",
  "agent.search_platform_context"
]);

const FUNCTION_TOOL_CATEGORIES = new Set(["logic", "mcp"]);
const DATA_TOOL_CATEGORIES = new Set(["ontology", "data", "pipeline", "sql", "geotemporal", "document"]);
const APPLICATION_TOOL_CATEGORIES = new Set(["application-state", "governance"]);

function toolMatchesFilter(tool: RegisteredToolDescriptor, filter: ToolPickerFilter): boolean {
  if (filter === "all") return true;
  if (filter === "recommended") return RECOMMENDED_TOOL_NAMES.has(tool.name);
  if (filter === "function") return FUNCTION_TOOL_CATEGORIES.has(tool.category);
  if (filter === "data") return DATA_TOOL_CATEGORIES.has(tool.category);
  if (filter === "application") {
    return APPLICATION_TOOL_CATEGORIES.has(tool.category)
      || tool.name === "agent.commands"
      || tool.name === "agent.request_clarification";
  }
  return !toolMatchesFilter(tool, "function")
    && !toolMatchesFilter(tool, "data")
    && !toolMatchesFilter(tool, "application");
}

export function AgentToolsSection({
  agentToolNames,
  pickerEmptyMessage,
  pickerLoading,
  pickerTools,
  querySubmenuPosition,
  toolPickerOpen,
  addAgentTool,
  configuredToolTitle,
  onOpenDetailsPanel,
  onRefreshActionTypes,
  onRefreshLogicFunctions,
  onToggleToolPicker,
  openCommandPicker,
  openConfiguredTool,
  openSqlObjectTypePicker,
  positionQuerySubmenu,
  removeToolFromList,
  setActiveToolConfigName,
  toolDescription,
  toolIcon,
  toolTitle
}: {
  agentToolNames: string[];
  pickerEmptyMessage: string;
  pickerLoading: boolean;
  pickerTools: RegisteredToolDescriptor[];
  querySubmenuPosition: { left: number; top: number } | null;
  toolPickerOpen: boolean;
  addAgentTool: (toolName: string) => void;
  configuredToolTitle: (toolName: string) => string;
  onOpenDetailsPanel: () => void;
  onRefreshActionTypes: () => void;
  onRefreshLogicFunctions: () => void;
  onToggleToolPicker: () => void;
  openCommandPicker: () => void;
  openConfiguredTool: (toolName: string) => void;
  openSqlObjectTypePicker: () => void;
  positionQuerySubmenu: (element: HTMLElement) => void;
  removeToolFromList: (toolName: string) => void;
  setActiveToolConfigName: (toolName: string) => void;
  toolDescription: (tool: RegisteredToolDescriptor) => string;
  toolIcon: (toolName: string) => string;
  toolTitle: (toolName: string) => string;
}) {
  const i18n = useI18n();
  const copy = studioCopy(i18n);
  const toolControlRef = useRef<HTMLDivElement | null>(null);
  const [activeToolFilter, setActiveToolFilter] = useState<ToolPickerFilter>("recommended");
  const [toolSearch, setToolSearch] = useState("");
  const normalizedToolSearch = toolSearch.trim().toLocaleLowerCase();
  const toolCountsByFilter = useMemo(() => {
    return TOOL_PICKER_FILTERS.reduce<Record<ToolPickerFilter, number>>((counts, filter) => {
      counts[filter.id] = pickerTools.filter((tool) => toolMatchesFilter(tool, filter.id)).length;
      return counts;
    }, {
      recommended: 0,
      all: 0,
      function: 0,
      data: 0,
      platform: 0,
      application: 0
    });
  }, [pickerTools]);
  const visiblePickerTools = useMemo(() => {
    return pickerTools.filter((tool) => {
      if (!toolMatchesFilter(tool, activeToolFilter)) return false;
      if (!normalizedToolSearch) return true;
      const searchableText = [
        tool.name,
        tool.category,
        toolTitle(tool.name),
        toolDescription(tool)
      ].join(" ").toLocaleLowerCase();
      return searchableText.includes(normalizedToolSearch);
    });
  }, [activeToolFilter, normalizedToolSearch, pickerTools, toolDescription, toolTitle]);

  useEffect(() => {
    if (!toolPickerOpen) return undefined;

    function handlePointerDown(event: PointerEvent): void {
      const target = event.target;
      if (target instanceof Node && toolControlRef.current?.contains(target)) return;
      onToggleToolPicker();
    }

    function handleKeyDown(event: KeyboardEvent): void {
      if (event.key === "Escape") onToggleToolPicker();
    }

    document.addEventListener("pointerdown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("pointerdown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [onToggleToolPicker, toolPickerOpen]);

  function openToolConfig(toolName: string): void {
    addAgentTool(toolName);
    if ([
      "agent.call_function",
      "agent.apply_action",
      "agent.update_application_variable",
      "agent.query_geotemporal_series",
      "agent.query_connection_records"
    ].includes(toolName)) {
      onOpenDetailsPanel();
      setActiveToolConfigName(toolName);
      if (toolName === "agent.call_function") onRefreshLogicFunctions();
      if (toolName === "agent.apply_action") onRefreshActionTypes();
    }
  }

  return (
    <section className="agent-studio-editor__config-section compact">
      <header>
        <strong>{copy.tools}</strong>
        <span><Icon icon="info-sign" size={12} /></span>
        <Icon icon="chevron-up" />
      </header>
      <p>{i18n.t("agentStudio.toolsDescription")}</p>
      <div className="agent-studio-editor__tool-control" ref={toolControlRef}>
        {agentToolNames.length ? (
          <div className="agent-studio-editor__tool-list">
            {agentToolNames.map((toolName) => (
              <div
                className="agent-studio-editor__tool-list-item"
                key={toolName}
              >
                <button
                  className="agent-studio-editor__tool-open"
                  onClick={() => {
                    openConfiguredTool(toolName);
                  }}
                  type="button"
                >
                  <Icon icon={toolIcon(toolName) as never} />
                  <span>{configuredToolTitle(toolName)}</span>
                </button>
                <button
                  aria-label={`${i18n.t("agentStudio.deleteTool")}: ${configuredToolTitle(toolName)}`}
                  className="agent-studio-editor__tool-remove"
                  onClick={() => {
                    removeToolFromList(toolName);
                  }}
                  type="button"
                >
                  <Icon icon="cross" size={12} />
                </button>
              </div>
            ))}
          </div>
        ) : null}
        {toolPickerOpen ? (
          <div className="agent-studio-editor__tool-picker">
            <div className="agent-studio-editor__tool-picker-header">
              <InputGroup
                aria-label={i18n.t("agentStudio.toolPicker.searchPlaceholder")}
                leftIcon="search"
                onChange={(event) => setToolSearch(event.currentTarget.value)}
                placeholder={i18n.t("agentStudio.toolPicker.searchPlaceholder")}
                small
                value={toolSearch}
              />
              <small className="agent-studio-editor__tool-picker-summary">
                {i18n.number(visiblePickerTools.length)} / {i18n.number(pickerTools.length)}
              </small>
            </div>
            <div
              aria-label={i18n.t("agentStudio.toolPicker.categoriesAria")}
              className="agent-studio-editor__tool-filter-row"
              role="tablist"
            >
              {TOOL_PICKER_FILTERS.map((filter) => (
                <button
                  aria-selected={activeToolFilter === filter.id}
                  className={activeToolFilter === filter.id ? "active" : ""}
                  key={filter.id}
                  onClick={() => setActiveToolFilter(filter.id)}
                  role="tab"
                  type="button"
                >
                  <span>{i18n.t(filter.labelKey)}</span>
                  <Tag minimal>{i18n.number(toolCountsByFilter[filter.id])}</Tag>
                </button>
              ))}
            </div>
            <div className="agent-studio-editor__tool-option-list">
              {pickerLoading ? <small>{i18n.t("agentStudio.loadingTools")}</small> : null}
              {visiblePickerTools.map((tool) => {
                const selected = agentToolNames.includes(tool.name);
                const hasSubmenu = tool.name === "agent.query_objects";
                return (
                  <div
                    className={[
                      "agent-studio-editor__tool-option",
                      selected ? "selected" : "",
                      hasSubmenu ? "has-submenu" : ""
                    ].filter(Boolean).join(" ")}
                    key={tool.name}
                    onFocus={(event) => {
                      if (hasSubmenu) positionQuerySubmenu(event.currentTarget);
                    }}
                    onMouseEnter={(event) => {
                      if (hasSubmenu) positionQuerySubmenu(event.currentTarget);
                    }}
                  >
                    <button
                      className="agent-studio-editor__tool-option-button"
                      onClick={(event) => {
                        if (hasSubmenu) {
                          event.preventDefault();
                          positionQuerySubmenu(event.currentTarget.parentElement ?? event.currentTarget);
                          return;
                        }
                        if (tool.name === "agent.commands") {
                          onOpenDetailsPanel();
                          openCommandPicker();
                          return;
                        }
                        openToolConfig(tool.name);
                      }}
                      type="button"
                    >
                      <span className="agent-studio-editor__tool-option-icon">
                        <Icon icon={toolIcon(tool.name) as never} />
                      </span>
                      <span>
                        <strong>{toolTitle(tool.name)}</strong>
                        <small>{toolDescription(tool)}</small>
                      </span>
                      {hasSubmenu ? (
                        <Icon className="agent-studio-editor__tool-option-chevron" icon="chevron-right" size={12} />
                      ) : (
                        <span className="agent-studio-editor__tool-option-spacer" aria-hidden="true" />
                      )}
                    </button>
                    {hasSubmenu ? (
                      <div
                        className="agent-studio-editor__tool-submenu"
                        role="menu"
                        style={querySubmenuPosition ?? undefined}
                      >
                        {QUERY_OBJECT_VARIANTS.map((variant) => (
                          <button
                            key={variant.id}
                            onClick={(event) => {
                              event.stopPropagation();
                              if (variant.id === "sql") {
                                onOpenDetailsPanel();
                                openSqlObjectTypePicker();
                              } else {
                                addAgentTool(tool.name);
                                onOpenDetailsPanel();
                              }
                            }}
                            role="menuitem"
                            type="button"
                          >
                            <span>
                              <strong>{i18n.t(variant.titleKey)}</strong>
                              {variant.recommended ? (
                                <Tag minimal intent="primary">{i18n.t("agentStudio.recommended")}</Tag>
                              ) : null}
                            </span>
                            <small>{i18n.t(variant.descriptionKey)}</small>
                          </button>
                        ))}
                      </div>
                    ) : null}
                  </div>
                );
              })}
              {!visiblePickerTools.length && !pickerLoading ? <small>{pickerEmptyMessage}</small> : null}
            </div>
          </div>
        ) : null}
        <Button fill icon="plus" text={i18n.t("agentStudio.addTool")} onClick={onToggleToolPicker} />
      </div>
    </section>
  );
}

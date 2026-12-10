import { Button, Icon, InputGroup, Tag } from "@blueprintjs/core";
import type { RegisteredToolDescriptor } from "#shared";
import { useMemo, useState } from "react";
import type { MessageKey } from "../../../i18n";
import { useI18n } from "../../../i18n/context";

type ToolFilter = "enabled" | "recommended" | "engineering" | "all" | "function" | "data" | "platform" | "application";
const FILTERS: Array<{ id: ToolFilter; labelKey: MessageKey }> = [
  { id: "enabled", labelKey: "agentStudio.toolPicker.enabled" },
  { id: "recommended", labelKey: "agentStudio.recommended" },
  { id: "engineering", labelKey: "agentStudio.toolPicker.engineering" },
  { id: "function", labelKey: "agentStudio.toolPicker.functions" },
  { id: "data", labelKey: "agentStudio.toolPicker.dataObjects" },
  { id: "platform", labelKey: "agentStudio.toolPicker.platform" },
  { id: "application", labelKey: "agentStudio.toolPicker.application" },
  { id: "all", labelKey: "common.all" }
];
const RECOMMENDED = new Set([
  "agent.call_function", "agent.list_logic_functions", "agent.list_project_resources",
  "agent.query_connection_records", "agent.read_resource_file", "agent.inspect_excel",
  "agent.inspect_pdf", "agent.search_platform_context"
]);
const ENGINEERING = new Set(["agent.cad", "agent.calculate_price"]);
const FUNCTIONS = new Set(["logic", "mcp"]);
const DATA = new Set(["ontology", "data", "pipeline", "sql", "geotemporal", "document"]);
const APPLICATIONS = new Set(["application-state", "governance"]);

function matches(tool: RegisteredToolDescriptor, filter: ToolFilter, enabled: ReadonlySet<string>): boolean {
  if (filter === "enabled") return enabled.has(tool.name);
  if (filter === "all") return true;
  if (filter === "recommended") return RECOMMENDED.has(tool.name);
  if (filter === "engineering") return ENGINEERING.has(tool.name);
  if (filter === "function") return FUNCTIONS.has(tool.category);
  if (filter === "data") return !ENGINEERING.has(tool.name) && DATA.has(tool.category);
  if (filter === "application") return APPLICATIONS.has(tool.category)
    || tool.name === "agent.commands" || tool.name === "agent.request_clarification";
  return !matches(tool, "engineering", enabled) && !matches(tool, "function", enabled)
    && !matches(tool, "data", enabled) && !matches(tool, "application", enabled);
}

export function AgentToolCatalogPanel({
  agentToolNames, emptyMessage, loading, tools, toolDescription, toolIcon, toolTitle, onBack, onToggle
}: {
  agentToolNames: string[];
  emptyMessage: string;
  loading: boolean;
  tools: RegisteredToolDescriptor[];
  toolDescription: (tool: RegisteredToolDescriptor) => string;
  toolIcon: (toolName: string) => string;
  toolTitle: (toolName: string) => string;
  onBack: () => void;
  onToggle: (toolName: string, selected: boolean) => void;
}) {
  const i18n = useI18n();
  const [filter, setFilter] = useState<ToolFilter>("enabled");
  const [search, setSearch] = useState("");
  const query = search.trim().toLocaleLowerCase();
  const enabledTools = useMemo(() => new Set(agentToolNames), [agentToolNames]);
  const counts = useMemo(() => Object.fromEntries(FILTERS.map((item) => [item.id,
    tools.filter((tool) => matches(tool, item.id, enabledTools)).length])) as Record<ToolFilter, number>, [enabledTools, tools]);
  const visible = useMemo(() => tools.filter((tool) => matches(tool, filter, enabledTools) && (!query || [
    tool.name, tool.category, toolTitle(tool.name), toolDescription(tool)
  ].join(" ").toLocaleLowerCase().includes(query))), [enabledTools, filter, query, toolDescription, toolTitle, tools]);

  return <section className="agent-studio-editor__tool-config agent-studio-editor__tool-catalog-page">
    <header className="agent-studio-editor__tool-config-backbar">
      <Button minimal icon="arrow-left" text={i18n.t("agentStudio.back")} onClick={onBack} />
    </header>
    <header className="agent-studio-editor__tool-config-heading">
      <span><Icon icon="build" /><strong>{i18n.t("agentStudio.addTool")}</strong></span>
    </header>
    <div className="agent-studio-editor__tool-catalog-search">
      <InputGroup leftIcon="search" value={search} onChange={(event) => setSearch(event.currentTarget.value)}
        placeholder={i18n.t("agentStudio.toolPicker.searchPlaceholder")} />
      <small>{i18n.number(visible.length)} / {i18n.number(tools.length)}</small>
    </div>
    <div className="agent-studio-editor__tool-catalog-body">
      <nav className="agent-studio-editor__tool-filter-nav agent-studio-editor__tool-filter-nav--horizontal"
        aria-label={i18n.t("agentStudio.toolPicker.categoriesAria")}>
        {FILTERS.map((item) => <button className={filter === item.id ? "active" : ""} key={item.id}
          onClick={() => setFilter(item.id)} type="button">
          <span>{i18n.t(item.labelKey)}</span><Tag minimal>{i18n.number(counts[item.id])}</Tag>
        </button>)}
      </nav>
      <div className="agent-studio-editor__tool-option-list">
        {loading ? <small>{i18n.t("agentStudio.loadingTools")}</small> : null}
        {visible.map((tool) => {
          const selected = agentToolNames.includes(tool.name);
          return <label className={`agent-studio-editor__tool-catalog-option${selected ? " selected" : ""}`}
            key={tool.name}>
            <Icon icon={toolIcon(tool.name) as never} />
            <span><strong>{toolTitle(tool.name)}</strong><small>{toolDescription(tool)}</small></span>
            <input aria-label={toolTitle(tool.name)} checked={selected} onChange={() => onToggle(tool.name, selected)}
              type="checkbox" />
          </label>;
        })}
        {!visible.length && !loading ? <small>{emptyMessage}</small> : null}
      </div>
    </div>
  </section>;
}

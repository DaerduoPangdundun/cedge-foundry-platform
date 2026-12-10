import { ontologyScopedResourceKey } from "#shared/ontology";
import { useEffect, useMemo, useRef, useState } from "react";
import { apiGet } from "../../shared/api";
import { projectBindingFromUnknown } from "../../shared/project-binding-model";
import { useI18n } from "../../i18n/context";
import type { PlatformSearchResponse, ProductRailNavItem, SectionId } from "../../shared/types";
import { ProductRailIcon } from "./ProductRailIcon";

type SearchResult = PlatformSearchResponse["results"][number];
type SearchFilterId = "all" | "apps" | "project" | "data" | "ontology" | "logic" | "tools";

type GlobalSearchDialogProps = {
  items: ProductRailNavItem[];
  open: boolean;
  projectId?: string;
  query: string;
  searchPlaceholder: string;
  onOpenChange: (open: boolean) => void;
  onQueryChange: (query: string) => void;
  onResultOpen: (result: SearchResult) => void;
  onSectionChange: (section: SectionId) => void;
};

type LaunchCommand = {
  id: string;
  filterIds: SearchFilterId[];
  icon: string;
  title: string;
  context: string;
  keywords: string[];
  run: () => void;
};

type SearchRow = {
  id: string;
  context: string;
  icon: string;
  run: () => void;
  tag: string;
  title: string;
};

const searchFilters: SearchFilterId[] = ["all", "apps", "project", "data", "ontology", "logic", "tools"];

function scoreLaunchCommand(command: LaunchCommand, queryNeedle: string) {
  if (!queryNeedle) return 0;
  const title = command.title.trim().toLowerCase();
  const context = command.context.trim().toLowerCase();
  const keywords = command.keywords.map((keyword) => keyword.trim().toLowerCase());
  if (title === queryNeedle) return 0;
  if (title.startsWith(queryNeedle)) return 1;
  if (keywords.includes(queryNeedle)) return 2;
  if (context.includes(queryNeedle)) return 3;
  return 4;
}

function filterLabel(filterId: SearchFilterId, i18n: ReturnType<typeof useI18n>) {
  if (filterId === "all") return i18n.t("launch.filter.all");
  if (filterId === "apps") return i18n.t("launch.filter.apps");
  if (filterId === "project") return i18n.t("launch.filter.projectResources");
  if (filterId === "data") return i18n.t("launch.filter.data");
  if (filterId === "ontology") return i18n.t("launch.filter.ontology");
  if (filterId === "logic") return i18n.t("launch.filter.logic");
  return i18n.t("launch.filter.tools");
}

function filterIdsForSection(section: SectionId): SearchFilterId[] {
  if (section === "files" || section === "resourceManagement") return ["apps", "project"];
  if (section === "dataConnection" || section === "pipeline" || section === "datasetPreview") return ["apps", "data"];
  if (section === "ontology" || section === "sources" || section === "governance") return ["apps", "ontology"];
  if (section === "aipLogic" || section === "agentStudio") return ["apps", "logic"];
  return ["apps"];
}

function resultFilterIds(kind: string): SearchFilterId[] {
  const normalized = kind.toLowerCase();
  if (normalized === "application") return ["apps"];
  if (normalized === "project_resource") return ["project"];
  if (normalized.startsWith("data_connection")) return ["data"];
  if (normalized.startsWith("ontology")) return ["ontology"];
  if (normalized.startsWith("logic")) return ["logic"];
  if (normalized === "tool" || normalized === "toolbox") return ["tools"];
  return [];
}

function resultMatchesFilter(result: SearchResult, selectedFilter: SearchFilterId) {
  if (selectedFilter === "all") return true;
  return resultFilterIds(result.kind).includes(selectedFilter);
}

function commandMatchesFilter(command: LaunchCommand, selectedFilter: SearchFilterId) {
  if (selectedFilter === "all") return true;
  return command.filterIds.includes(selectedFilter);
}

function iconForResult(result: SearchResult) {
  const normalized = result.kind.toLowerCase();
  if (normalized === "application") return "applications";
  if (normalized === "project_resource") return "folder-close";
  if (normalized.startsWith("data_connection")) return "database";
  if (normalized.startsWith("ontology")) return "cube";
  if (normalized.startsWith("logic")) return "function";
  if (normalized === "tool" || normalized === "toolbox") return "cog";
  return "search";
}

function resultTag(result: SearchResult, i18n: ReturnType<typeof useI18n>) {
  const normalized = result.kind.toLowerCase();
  if (normalized === "application") return i18n.t("launch.result.application");
  if (normalized === "project_resource") return i18n.t("launch.result.projectResource");
  if (normalized.startsWith("data_connection")) return i18n.t("launch.result.dataConnection");
  if (normalized.startsWith("ontology")) return i18n.t("launch.result.ontology");
  if (normalized.startsWith("logic")) return i18n.t("launch.result.logic");
  if (normalized === "tool") return i18n.t("launch.result.tool");
  if (normalized === "toolbox") return i18n.t("launch.result.toolbox");
  return result.kind.replaceAll("_", " ");
}

export function GlobalSearchDialog({
  items,
  open,
  projectId,
  query,
  searchPlaceholder,
  onOpenChange,
  onQueryChange,
  onResultOpen,
  onSectionChange
}: GlobalSearchDialogProps) {
  const i18n = useI18n();
  const [results, setResults] = useState<PlatformSearchResponse["results"]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [selectedFilter, setSelectedFilter] = useState<SearchFilterId>("all");
  const [expanded, setExpanded] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const trimmedQuery = query.trim();
  const queryNeedle = trimmedQuery.toLowerCase();

  function closeSearch() {
    onOpenChange(false);
  }

  const launchCommands = useMemo<LaunchCommand[]>(() => {
    const commandItems = items
      .filter((item) => item.targetSection && item.id !== "global-search")
      .map((item) => {
        const targetSection = item.targetSection as SectionId;
        const targetSectionKeyword = targetSection.replace(/([a-z])([A-Z])/g, "$1 $2");
        const context = item.description || i18n.t("launch.openModule");
        return {
          id: `section-${targetSection}`,
          filterIds: filterIdsForSection(targetSection),
          icon: item.icon,
          title: item.label,
          context,
          keywords: [item.label, context, targetSection, targetSectionKeyword],
          run: () => {
            closeSearch();
            onQueryChange("");
            if (targetSection === "workflowLineage") {
              const url = new URL(window.location.href);
              url.searchParams.delete("workflowLineageMode");
              window.history.replaceState(window.history.state, "", `${url.pathname}${url.search}${url.hash}`);
            }
            onSectionChange(targetSection);
          }
        };
      });

    const hasSection = (section: SectionId) => commandItems.some((command) => command.id === `section-${section}`);
    const extraCommands: LaunchCommand[] = [];
    if (!hasSection("code")) {
      extraCommands.push({
        id: "code-workspaces",
        filterIds: ["apps"],
        icon: "code",
        title: i18n.t("launch.codeWorkspaces.title"),
        context: i18n.t("launch.openModule"),
        keywords: ["code", "code workspaces", "workspace", "developer"],
        run: () => {
          closeSearch();
          onQueryChange("");
          onSectionChange("code");
        }
      });
    }
    if (!hasSection("dataConnection")) {
      extraCommands.push({
        id: "data-connection-s3",
        filterIds: ["apps", "data"],
        icon: "database",
        title: i18n.t("launch.dataConnectionS3.title"),
        context: i18n.t("launch.dataConnectionS3.context"),
        keywords: ["s3", "source", "sync", "data connection", "connector"],
        run: () => {
          closeSearch();
          onQueryChange("");
          onSectionChange("dataConnection");
        }
      });
    }
    return [...commandItems, ...extraCommands];
  }, [i18n, items, onOpenChange, onQueryChange, onSectionChange]);

  const visibleLaunchCommands = launchCommands
    .map((command, index) => ({ command, index }))
    .filter(({ command }) => commandMatchesFilter(command, selectedFilter))
    .filter(({ command }) => {
      if (!queryNeedle) return true;
      return [command.title, command.context, ...command.keywords].join(" ").toLowerCase().includes(queryNeedle);
    })
    .sort((left, right) => {
      const scoreDelta = scoreLaunchCommand(left.command, queryNeedle) - scoreLaunchCommand(right.command, queryNeedle);
      return scoreDelta || left.index - right.index;
    })
    .map(({ command }) => command)
    .slice(0, expanded ? 12 : 8);

  const visibleSearchResults = results
    .filter((result) => resultMatchesFilter(result, selectedFilter))
    .slice(0, expanded ? 40 : 10);

  const commandRows: SearchRow[] = visibleLaunchCommands.map((command) => ({
    id: command.id,
    context: command.context,
    icon: command.icon,
    run: command.run,
    tag: i18n.t("launch.appsTag"),
    title: command.title
  }));
  const resultRows: SearchRow[] = visibleSearchResults.map((result) => ({
    id: `result-${ontologyScopedResourceKey({ kind: result.kind, id: result.id, ...projectBindingFromUnknown(result.raw) })}`,
    context: result.context || result.kind,
    icon: iconForResult(result),
    run: () => {
      closeSearch();
      onResultOpen(result);
    },
    tag: resultTag(result, i18n),
    title: result.title
  }));
  const rows = [...commandRows, ...resultRows];

  useEffect(() => {
    if (!open) return;
    const handle = window.setTimeout(() => inputRef.current?.focus(), 0);
    return () => window.clearTimeout(handle);
  }, [open]);

  useEffect(() => {
    if (open) return;
    setExpanded(false);
    setActiveIndex(0);
    setSelectedFilter("all");
  }, [open]);

  useEffect(() => {
    setActiveIndex(0);
  }, [expanded, queryNeedle, selectedFilter]);

  useEffect(() => {
    setActiveIndex((currentIndex) => Math.min(currentIndex, Math.max(rows.length - 1, 0)));
  }, [rows.length]);

  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    const resultLimit = expanded ? "50" : "16";
    setLoading(true);
    setError("");
    const handle = window.setTimeout(() => {
      const params = new URLSearchParams({ q: trimmedQuery, limit: resultLimit });
      if (projectId) params.set("projectId", projectId);
      apiGet<PlatformSearchResponse>(`/api/search?${params.toString()}`, { signal: controller.signal })
        .then((response) => {
          if (controller.signal.aborted) return;
          setResults(response.results ?? []);
        })
        .catch((searchError) => {
          if (controller.signal.aborted) return;
          setResults([]);
          setError(searchError instanceof Error ? searchError.message : i18n.t("launch.searchFailed"));
        })
        .finally(() => {
          if (!controller.signal.aborted) setLoading(false);
        });
    }, 120);
    return () => {
      controller.abort();
      window.clearTimeout(handle);
    };
  }, [expanded, i18n, open, projectId, trimmedQuery]);

  if (!open) return null;

  return (
    <div className="product-launch-backdrop" role="presentation" onMouseDown={closeSearch}>
      <div
        aria-label={i18n.t("launch.title")}
        aria-modal="true"
        className={expanded ? "product-launch expanded" : "product-launch"}
        role="dialog"
        onKeyDown={(event) => {
          if (event.key === "Escape") {
            closeSearch();
            return;
          }
          if (event.key === "ArrowDown") {
            event.preventDefault();
            setActiveIndex((currentIndex) => (rows.length ? (currentIndex + 1) % rows.length : 0));
            return;
          }
          if (event.key === "ArrowUp") {
            event.preventDefault();
            setActiveIndex((currentIndex) => (rows.length ? (currentIndex - 1 + rows.length) % rows.length : 0));
            return;
          }
          if (event.key === "Enter" && (event.ctrlKey || event.metaKey) && queryNeedle) {
            event.preventDefault();
            setExpanded(true);
            return;
          }
          if (event.key === "Enter" && rows[activeIndex]) {
            event.preventDefault();
            rows[activeIndex].run();
          }
        }}
        onMouseDown={(event) => event.stopPropagation()}
      >
        <label className="product-launch__search">
          <ProductRailIcon icon="search" />
          <input
            ref={inputRef}
            value={query}
            placeholder={searchPlaceholder || i18n.t("launch.placeholder")}
            onChange={(event) => onQueryChange(event.currentTarget.value)}
          />
        </label>
        {queryNeedle ? (
          <button className="product-launch__all-results" type="button" onClick={() => setExpanded(true)}>
            <span>{i18n.t("launch.allResults", { query: trimmedQuery })}</span>
            <small>
              <kbd>Ctrl</kbd> + <kbd>Enter</kbd>
              {i18n.t("launch.allResultsHint")}
            </small>
          </button>
        ) : null}
        <div className="product-launch__filters" aria-label={i18n.t("launch.filters")}>
          {searchFilters.map((filterId) => (
            <button
              aria-pressed={selectedFilter === filterId}
              className={selectedFilter === filterId ? "active" : undefined}
              key={filterId}
              type="button"
              onClick={() => setSelectedFilter(filterId)}
            >
              {filterLabel(filterId, i18n)}
            </button>
          ))}
        </div>
        <div className="product-launch__results">
          {commandRows.length ? (
            <section>
              <h2>{queryNeedle ? i18n.t("launch.jumpTo") : i18n.t("launch.localResults")}</h2>
              {commandRows.map((row) => (
                <button className={rows[activeIndex]?.id === row.id ? "product-launch__row active" : "product-launch__row"} key={row.id} type="button" onClick={row.run}>
                  <ProductRailIcon icon={row.icon} />
                  <span>
                    <strong>{row.title}</strong>
                    <small>{row.context}</small>
                  </span>
                  <em>{row.tag}</em>
                </button>
              ))}
            </section>
          ) : null}
          {resultRows.length ? (
            <section>
              <h2>{i18n.t("launch.searchResults")}</h2>
              {resultRows.map((row) => (
                <button className={rows[activeIndex]?.id === row.id ? "product-launch__row active" : "product-launch__row"} key={row.id} type="button" onClick={row.run}>
                  <ProductRailIcon icon={row.icon} />
                  <span>
                    <strong>{row.title}</strong>
                    <small>{row.context}</small>
                  </span>
                  <em>{row.tag}</em>
                </button>
              ))}
            </section>
          ) : null}
          {!rows.length ? (
            <div className="product-launch__empty">
              {loading ? i18n.t("launch.searching") : error || i18n.t("launch.noResults")}
            </div>
          ) : null}
          {rows.length && error ? <div className="product-launch__empty">{error}</div> : null}
        </div>
        <div className="product-launch__hotkeys" aria-label={i18n.t("launch.hotkeys")}>
          <strong>{i18n.t("launch.hotkeys")}</strong>
          <span><kbd>Ctrl</kbd> + <kbd>K</kbd> {i18n.t("launch.hotkeyOpen")}</span>
          <span><kbd>Up</kbd> / <kbd>Down</kbd> {i18n.t("launch.hotkeyMove")}</span>
          <span><kbd>Enter</kbd> {i18n.t("launch.hotkeySelect")}</span>
          <span><kbd>Esc</kbd> {i18n.t("common.close")}</span>
        </div>
      </div>
    </div>
  );
}

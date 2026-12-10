import { useEffect, useMemo, useRef, useState, type MouseEvent } from "react";
import type { MessageKey } from "../../i18n/core";
import { apiGet } from "../../shared/api";
import { useI18n } from "../../i18n/context";
import type { PlatformSearchResponse, ProductRailNavItem, SectionId } from "../../shared/types";
import { ProductRailIcon } from "./ProductRailIcon";
import { ChatBot } from "@carbon/icons-react";
import { SectionCarbonIcon } from "./SectionCarbonIcon";

type ProductRailProps = {
  activeSection: SectionId;
  assistOpen: boolean;
  expanded: boolean;
  items: ProductRailNavItem[];
  onAccountOpen: () => void;
  onAssistOpen: () => void;
  onExpandedChange: (expanded: boolean) => void;
  onOpenSqlStudioProjectFiles: () => void;
  onSectionChange: (section: SectionId) => void;
};

const ontologyManagerSections = new Set<SectionId>([
  "ontology",
  "sources",
  "governance"
]);

type RecentWorkspaceItem = {
  icon: string;
  label: string;
  active?: boolean;
  favorite?: boolean;
  href?: string;
};

type LaunchCommand = {
  id: string;
  icon: string;
  title: string;
  context: string;
  keywords: string[];
  run: () => void;
};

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

function resultKindLabel(kind: string, i18n: ReturnType<typeof useI18n>) {
  const normalized = kind.toLowerCase();
  if (normalized === "application") return i18n.t("launch.result.application");
  if (normalized === "project_resource") return i18n.t("launch.result.projectResource");
  if (normalized.startsWith("data_connection")) return i18n.t("launch.result.dataConnection");
  if (normalized.startsWith("ontology")) return i18n.t("launch.result.ontology");
  if (normalized.startsWith("logic")) return i18n.t("launch.result.logic");
  if (normalized === "tool") return i18n.t("launch.result.tool");
  if (normalized === "toolbox") return i18n.t("launch.result.toolbox");
  return kind.replaceAll("_", " ");
}

const recentWorkspaceItems: RecentWorkspaceItem[] = [
  {
    active: true,
    favorite: true,
    href: "https://ontologize.palantirfoundry.com/workspace/sql-studio/scratch-pad",
    icon: "folder-close",
    label: "sql-studio"
  },
  { icon: "folder-close", label: "gena_test_saved_dataset" },
  { icon: "folder-close", label: "raw_data" },
  { icon: "folder-close", label: "analytics_tables" },
  { icon: "database", label: "Model Inference Results" },
  { icon: "flow-linear", label: "New pipeline (Thu, Apr 9, 2026, 1:13:49 ..." },
  { icon: "function", label: "Crop Yield Inference" },
  { icon: "folder-close", label: "inference" },
  { icon: "function", label: "Crop Yield Model Training" },
  { icon: "cube", label: "Crop Yield Prediction Model" },
  { icon: "folder-close", label: "test" },
  { icon: "folder-close", label: "train" },
  { icon: "function", label: "[Gena] Model Training" },
  { icon: "database", label: "service_visits" }
];

const linkContextActions: Array<{ labelKey: MessageKey; separatorBefore?: boolean }> = [
  { labelKey: "linkContext.openNewTab" },
  { labelKey: "linkContext.openNewWindow" },
  { labelKey: "linkContext.openSplitView" },
  { labelKey: "linkContext.openIncognitoWindow" },
  { labelKey: "linkContext.openAs" },
  { labelKey: "linkContext.saveAs", separatorBefore: true },
  { labelKey: "linkContext.copyAddress" },
  { labelKey: "linkContext.inspect", separatorBefore: true }
];

export function ProductRail({
  activeSection,
  assistOpen,
  expanded,
  items,
  onAccountOpen,
  onAssistOpen,
  onExpandedChange,
  onOpenSqlStudioProjectFiles,
  onSectionChange
}: ProductRailProps) {
  const i18n = useI18n();
  const [recentOpen, setRecentOpen] = useState(false);
  const [recentContextOpen, setRecentContextOpen] = useState(false);
  const [launchOpen, setLaunchOpen] = useState(false);
  const [launchQuery, setLaunchQuery] = useState("");
  const [launchResults, setLaunchResults] = useState<PlatformSearchResponse["results"]>([]);
  const [launchLoading, setLaunchLoading] = useState(false);
  const [launchError, setLaunchError] = useState("");
  const launchInputRef = useRef<HTMLInputElement>(null);
  const bottomItems = items.filter((item) => item.placement === "bottom");
  const mainItems = items.filter((item) => item.placement !== "bottom");
  const queryNeedle = launchQuery.trim().toLowerCase();
  const launchCommands = useMemo<LaunchCommand[]>(() => {
    const commandItems = items
      .filter((item) => item.targetSection && item.id !== "global-search")
      .map((item) => {
        const targetSectionKeyword = (item.targetSection ?? "").replace(/([a-z])([A-Z])/g, "$1 $2");
        const context = item.description || i18n.t("launch.openModule");
        return {
          id: `section-${item.targetSection}`,
          icon: item.icon,
          title: item.label,
          context,
          keywords: [item.label, context, item.targetSection ?? "", targetSectionKeyword],
          run: () => {
            closeRecentSurface();
            setLaunchOpen(false);
            onSectionChange(item.targetSection as SectionId);
          }
        };
      });
    return [
      ...commandItems,
      {
        id: "code-workspaces",
        icon: "code",
        title: i18n.t("launch.codeWorkspaces.title"),
        context: i18n.t("launch.openModule"),
        keywords: ["code", "code workspaces", "workspace", "developer"],
        run: () => {
          closeRecentSurface();
          setLaunchOpen(false);
          onSectionChange("code");
        }
      },
      {
        id: "data-connection-s3",
        icon: "database",
        title: i18n.t("launch.dataConnectionS3.title"),
        context: i18n.t("launch.dataConnectionS3.context"),
        keywords: ["s3", "source", "sync", "data connection", "connector"],
        run: () => {
          closeRecentSurface();
          setLaunchOpen(false);
          onSectionChange("dataConnection");
        }
      }
    ];
  }, [i18n, items, onSectionChange]);
  const visibleLaunchCommands = launchCommands
    .map((command, index) => ({ command, index }))
    .filter(({ command }) => {
      if (!queryNeedle) return true;
      return [command.title, command.context, ...command.keywords].join(" ").toLowerCase().includes(queryNeedle);
    })
    .sort((left, right) => {
      const scoreDelta = scoreLaunchCommand(left.command, queryNeedle) - scoreLaunchCommand(right.command, queryNeedle);
      return scoreDelta || left.index - right.index;
    })
    .map(({ command }) => command)
    .slice(0, 8);

  useEffect(() => {
    if (!launchOpen) return;
    const handle = window.setTimeout(() => launchInputRef.current?.focus(), 0);
    return () => window.clearTimeout(handle);
  }, [launchOpen]);

  useEffect(() => {
    if (!launchOpen) return;
    const controller = new AbortController();
    setLaunchLoading(true);
    setLaunchError("");
    const handle = window.setTimeout(() => {
      const params = new URLSearchParams({ q: launchQuery.trim(), limit: "6" });
      apiGet<PlatformSearchResponse>(`/api/search?${params.toString()}`, { signal: controller.signal })
        .then((response) => {
          if (controller.signal.aborted) return;
          setLaunchResults(response.results ?? []);
        })
        .catch((error) => {
          if (controller.signal.aborted) return;
          setLaunchResults([]);
          setLaunchError(error instanceof Error ? error.message : i18n.t("launch.searchFailed"));
        })
        .finally(() => {
          if (!controller.signal.aborted) setLaunchLoading(false);
        });
    }, 120);
    return () => {
      controller.abort();
      window.clearTimeout(handle);
    };
  }, [i18n, launchOpen, launchQuery]);

  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (!(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== "k") return;
      event.preventDefault();
      setRecentOpen(false);
      setRecentContextOpen(false);
      setLaunchOpen(true);
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, []);

  function closeRecentSurface() {
    setRecentOpen(false);
    setRecentContextOpen(false);
  }

  function renderItem(item: ProductRailNavItem, index: number) {
    const active =
      item.targetSection === activeSection ||
      (item.targetSection === "ontology" && ontologyManagerSections.has(activeSection)) ||
      (assistOpen && item.action === "assist");
    return (
      <div className="product-rail__nav-entry" key={`${item.id}-${index}`}>
        {item.groupLabel ? <div className="product-rail__group-label">{item.groupLabel}</div> : null}
        <button
          aria-label={item.label}
          aria-expanded={item.id === "recent" ? recentOpen : undefined}
          className={`${active ? "product-rail__item active" : "product-rail__item"}${item.indented ? " indented" : ""}`}
          data-product-rail-id={item.id}
          data-section={item.targetSection}
          data-tooltip={expanded || (item.id === "recent" && recentOpen) ? undefined : item.id === "recent" ? i18n.t("primary.recent") : item.label}
          onClick={() => {
            if (item.id === "global-search") {
              closeRecentSurface();
              setLaunchOpen(true);
              return;
            }
            if (item.id === "recent") {
              setRecentOpen((current) => !current);
              setRecentContextOpen(false);
              return;
            }
            if (item.action === "assist") {
              closeRecentSurface();
              onAssistOpen();
              return;
            }
            if (item.action === "account") {
              closeRecentSurface();
              onAccountOpen();
              return;
            }
            if (item.targetSection) {
              closeRecentSurface();
              onSectionChange(item.targetSection);
            }
          }}
          title={item.label}
          type="button"
        >
          {item.action === "assist" ? <ChatBot className="product-rail__carbon-icon" size={22} aria-hidden="true" />
            : item.targetSection === "modelStudio" ? <SectionCarbonIcon sectionId="modelStudio" className="product-rail__carbon-icon" />
            : <ProductRailIcon icon={item.icon} />}
          <span>{item.label}</span>
        </button>
      </div>
    );
  }

  return (
    <>
    <aside className={expanded ? "product-rail expanded" : "product-rail collapsed"} aria-label={i18n.t("app.productNavigation")}>
      <div className="product-rail__top">
        <button
          aria-expanded={expanded}
          aria-label={i18n.t("app.toggleNavigation")}
          className="product-rail__toggle"
          onClick={() => onExpandedChange(!expanded)}
          title={i18n.t("app.toggleNavigation")}
          type="button"
        >
          <ProductRailIcon icon={expanded ? "menu-closed" : "menu-open"} />
        </button>
      </div>
      <nav className="product-rail__nav">
        {mainItems.map(renderItem)}
      </nav>
      <nav className="product-rail__bottom" aria-label={i18n.t("primary.groupAssist")}>
        {bottomItems.map(renderItem)}
      </nav>
      {recentOpen ? (
        <RecentWorkspacePopover
          contextOpen={recentContextOpen}
          onContextClose={() => setRecentContextOpen(false)}
          onOpenLink={closeRecentSurface}
          onOpenSqlStudioProjectFiles={onOpenSqlStudioProjectFiles}
          onPrimaryContextMenu={(event) => {
            event.preventDefault();
            setRecentContextOpen(true);
          }}
        />
      ) : null}
    </aside>
    {launchOpen ? (
      <div className="product-launch-backdrop" role="presentation" onMouseDown={() => setLaunchOpen(false)}>
        <div
          aria-label={i18n.t("launch.title")}
          aria-modal="true"
          className="product-launch"
          role="dialog"
          onKeyDown={(event) => {
            if (event.key === "Escape") {
              setLaunchOpen(false);
              return;
            }
            if (event.key === "Enter" && visibleLaunchCommands[0]) {
              visibleLaunchCommands[0].run();
            }
          }}
          onMouseDown={(event) => event.stopPropagation()}
        >
          <label className="product-launch__search">
            <ProductRailIcon icon="search" />
            <input
              ref={launchInputRef}
              value={launchQuery}
              placeholder={i18n.t("launch.placeholder")}
              onChange={(event) => setLaunchQuery(event.currentTarget.value)}
            />
          </label>
          {queryNeedle ? (
            <button className="product-launch__all-results" type="button">
              <span>{i18n.t("launch.allResults", { query: launchQuery.trim() })}</span>
              <small>
                <kbd>Enter</kbd>
                {i18n.t("launch.allResultsHint")}
              </small>
            </button>
          ) : (
            <div className="product-launch__filters" aria-label={i18n.t("launch.filters")}>
              <span>{i18n.t("launch.filter.project")}</span>
              <span>{i18n.t("launch.filter.objectTypes")}</span>
              <span>{i18n.t("launch.filter.data")}</span>
              <span>{i18n.t("launch.filter.more")}</span>
            </div>
          )}
          <div className="product-launch__results">
            {visibleLaunchCommands.length ? (
              <section>
                <h2>{queryNeedle ? i18n.t("launch.jumpTo") : i18n.t("launch.localResults")}</h2>
                {visibleLaunchCommands.map((command, index) => (
                  <button className={index === 0 ? "product-launch__row active" : "product-launch__row"} key={command.id} type="button" onClick={command.run}>
                    <ProductRailIcon icon={command.icon} />
                    <span>
                      <strong>{command.title}</strong>
                      <small>{command.context}</small>
                    </span>
                    <em>{i18n.t("launch.appsTag")}</em>
                  </button>
                ))}
              </section>
            ) : null}
            {launchResults.length ? (
              <section>
                <h2>{i18n.t("launch.searchResults")}</h2>
                {launchResults.map((result) => (
                  <div className="product-launch__row" key={`${result.kind}-${result.id}`}>
                    <ProductRailIcon icon="search" />
                    <span>
                      <strong>{result.title}</strong>
                      <small>{result.context || resultKindLabel(result.kind, i18n)}</small>
                    </span>
                  </div>
                ))}
              </section>
            ) : null}
            {!visibleLaunchCommands.length && !launchResults.length ? (
              <div className="product-launch__empty">
                {launchLoading ? i18n.t("launch.searching") : launchError || i18n.t("launch.noResults")}
              </div>
            ) : null}
          </div>
          <div className="product-launch__hotkeys" aria-label={i18n.t("launch.hotkeys")}>
            <strong>{i18n.t("launch.hotkeys")}</strong>
            <span><kbd>Ctrl</kbd> + <kbd>J</kbd> {i18n.t("launch.hotkeyOpen")}</span>
            <span><kbd>Up</kbd> / <kbd>Down</kbd> {i18n.t("launch.hotkeyMove")}</span>
            <span><kbd>Enter</kbd> {i18n.t("launch.hotkeySelect")}</span>
            <span><kbd>Tab</kbd> {i18n.t("launch.hotkeyNextCommand")}</span>
          </div>
        </div>
      </div>
    ) : null}
    </>
  );
}

function RecentWorkspacePopover({
  contextOpen,
  onContextClose,
  onOpenLink,
  onOpenSqlStudioProjectFiles,
  onPrimaryContextMenu
}: {
  contextOpen: boolean;
  onContextClose: () => void;
  onOpenLink: () => void;
  onOpenSqlStudioProjectFiles: () => void;
  onPrimaryContextMenu: (event: MouseEvent<HTMLAnchorElement>) => void;
}) {
  const i18n = useI18n();

  return (
    <>
      <div aria-label={i18n.t("recentWorkspace.aria")} className="product-rail-recent-popover" role="menu">
        {recentWorkspaceItems.map((item) => (
          <a
            aria-current={item.active ? "page" : undefined}
            className={item.active ? "product-rail-recent-row active" : "product-rail-recent-row"}
            href={item.href ?? "#"}
            key={item.label}
            onClick={(event) => event.preventDefault()}
            onContextMenu={item.active ? onPrimaryContextMenu : undefined}
            role="menuitem"
          >
            <ProductRailIcon icon={item.icon} />
            <span>{item.label}</span>
            {item.favorite ? <span aria-hidden="true" className="product-rail-recent-row__star">☆</span> : null}
          </a>
        ))}
      </div>
      {contextOpen ? (
        <ProductRailLinkContextMenu
          onClose={onContextClose}
          onOpenLink={onOpenLink}
          onOpenSqlStudioProjectFiles={onOpenSqlStudioProjectFiles}
        />
      ) : null}
    </>
  );
}

function ProductRailLinkContextMenu({
  onClose,
  onOpenLink,
  onOpenSqlStudioProjectFiles
}: {
  onClose: () => void;
  onOpenLink: () => void;
  onOpenSqlStudioProjectFiles: () => void;
}) {
  const i18n = useI18n();

  return (
    <div aria-label={i18n.t("linkContext.aria")} className="product-rail-link-menu" role="menu">
      {linkContextActions.map((action, index) => {
        return (
          <button
            className={index === 0 ? "product-rail-link-menu__item active" : "product-rail-link-menu__item"}
            key={action.labelKey}
            onClick={index === 0 ? () => {
              onOpenSqlStudioProjectFiles();
              onOpenLink();
            } : undefined}
            type="button"
          >
            {action.separatorBefore ? <span className="product-rail-link-menu__separator" /> : null}
            <span>{i18n.t(action.labelKey)}</span>
          </button>
        );
      })}
    </div>
  );
}

import { Button, Icon, InputGroup, Tag } from "@blueprintjs/core";
import { useI18n } from "../../../i18n/context";
import {
  ENTERPRISE_RECENT_SEARCHES,
  ENTERPRISE_SEARCH_FILTERS,
  type EnterpriseSearchFilter
} from "./longTurnMemoryEnterpriseSearchModel";

export function LongTurnMemoryEnterpriseSearchDialog({
  filter,
  onClose,
  onFilterChange,
  onOpenAgentMemoryObject,
  onOpenAgentStudio,
  onOpenObjectExplorer,
  onQueryChange,
  onSearchSelect,
  open,
  query
}: {
  filter: EnterpriseSearchFilter;
  onClose: () => void;
  onFilterChange: (filter: EnterpriseSearchFilter) => void;
  onOpenAgentMemoryObject: () => void;
  onOpenAgentStudio: () => void;
  onOpenObjectExplorer: () => void;
  onQueryChange: (query: string) => void;
  onSearchSelect: (query: string) => void;
  open: boolean;
  query: string;
}) {
  const i18n = useI18n();
  if (!open) return null;

  const normalizedQuery = query.trim().toLowerCase();

  return (
    <div className="aip-control-long-turn-enterprise-search-backdrop" role="presentation" onMouseDown={onClose}>
      <section
        className="aip-control-long-turn-enterprise-search"
        role="dialog"
        aria-modal="true"
        aria-label={i18n.t("aipControl.longTurnMemory.enterpriseSearchTitle")}
        onMouseDown={(event) => event.stopPropagation()}
      >
        <header>
          <Icon icon="search" />
          <InputGroup
            autoFocus
            value={query}
            placeholder={i18n.t("aipControl.longTurnMemory.enterpriseSearchPlaceholder")}
            onChange={(event) => onQueryChange(event.currentTarget.value)}
          />
          <Button icon="cross" minimal aria-label={i18n.t("common.close")} onClick={onClose} />
        </header>
        <div className="aip-control-long-turn-enterprise-search-filters">
          <span>{i18n.t("aipControl.longTurnMemory.enterpriseSearchFilter")}</span>
          {ENTERPRISE_SEARCH_FILTERS.map((searchFilter) => (
            <Button
              key={searchFilter.id}
              className={filter === searchFilter.id ? "is-active" : undefined}
              minimal
              onClick={() => onFilterChange(searchFilter.id)}
            >
              {i18n.t(searchFilter.labelKey)}
              {searchFilter.id === "more" ? <Icon icon="caret-down" /> : null}
            </Button>
          ))}
        </div>
        <div className="aip-control-long-turn-enterprise-search-list">
          {normalizedQuery.includes("object explo") ? (
            <>
              <Button className="aip-control-long-turn-enterprise-search-all-results" minimal onClick={onOpenObjectExplorer}>
                <Icon icon="search" />
                <span>{i18n.t("aipControl.longTurnMemory.enterpriseAllSearchResults", { query: query.trim() })}</span>
                <kbd>Enter</kbd>
              </Button>
              <strong>{i18n.t("aipControl.longTurnMemory.enterpriseJumpTo")}</strong>
              <Button className="aip-control-long-turn-enterprise-search-app-result" minimal onClick={onOpenObjectExplorer}>
                <Icon icon="search-around" />
                <span>
                  <strong>{i18n.t("aipControl.longTurnMemory.objectExplorer")}</strong>
                  <em>{i18n.t("aipControl.longTurnMemory.platformApp")}</em>
                </span>
                <Tag minimal>{i18n.t("aipControl.longTurnMemory.apps")}</Tag>
              </Button>
              <strong>{i18n.t("aipControl.longTurnMemory.highlightedSamples")}</strong>
            </>
          ) : normalizedQuery.includes("aip agent studio") ? (
            <>
              <Button className="aip-control-long-turn-enterprise-search-all-results" minimal onClick={onOpenAgentStudio}>
                <Icon icon="search" />
                <span>{i18n.t("aipControl.longTurnMemory.enterpriseAllSearchResults", { query: query.trim() })}</span>
                <kbd>Enter</kbd>
              </Button>
              <strong>{i18n.t("aipControl.longTurnMemory.enterpriseJumpTo")}</strong>
              <Button className="aip-control-long-turn-enterprise-search-app-result" minimal onClick={onOpenAgentStudio}>
                <Icon icon="application" />
                <span>
                  <strong>{i18n.t("aipControl.longTurnMemory.aipAgentStudioApp")}</strong>
                  <em>{i18n.t("aipControl.longTurnMemory.platformApp")}</em>
                </span>
                <Tag minimal>{i18n.t("aipControl.longTurnMemory.apps")}</Tag>
              </Button>
              <strong>{i18n.t("aipControl.longTurnMemory.highlightedSamples")}</strong>
            </>
          ) : normalizedQuery.includes("agent memory") ? (
            <>
              <Button className="aip-control-long-turn-enterprise-search-all-results" minimal onClick={onOpenAgentMemoryObject}>
                <Icon icon="search" />
                <span>{i18n.t("aipControl.longTurnMemory.enterpriseAllSearchResults", { query: query.trim() })}</span>
                <kbd>Enter</kbd>
              </Button>
              <strong>{i18n.t("aipControl.longTurnMemory.enterpriseObjectResults")}</strong>
              <Button className="aip-control-long-turn-enterprise-search-app-result" minimal onClick={onOpenAgentMemoryObject}>
                <Icon icon="diagram-tree" />
                <span>
                  <strong>{i18n.t("aipControl.longTurnMemory.agentMemoryObjectTypeName")}</strong>
                  <em>{i18n.t("aipControl.longTurnMemory.agentMemoryObjectSearchHint")}</em>
                </span>
                <Tag minimal>{i18n.t("aipControl.longTurnMemory.objectType")}</Tag>
              </Button>
              <strong>{i18n.t("aipControl.longTurnMemory.highlightedSamples")}</strong>
            </>
          ) : (
            <strong>{i18n.t("aipControl.longTurnMemory.recentSearches")}</strong>
          )}
          {(query.trim() ? [query.trim(), ...ENTERPRISE_RECENT_SEARCHES] : ENTERPRISE_RECENT_SEARCHES).slice(0, 8).map((item, index) => (
            <Button
              key={`${item}-${index}`}
              minimal
              onClick={() => onSearchSelect(item)}
            >
              <Icon icon="search" />
              <span>{item}</span>
            </Button>
          ))}
        </div>
        <footer>
          <strong>{i18n.t("aipControl.longTurnMemory.hotkeys")}</strong>
          <kbd>Ctrl</kbd>
          <span>+</span>
          <kbd>K</kbd>
          <span>{i18n.t("aipControl.longTurnMemory.openQuicksearch")}</span>
        </footer>
      </section>
    </div>
  );
}

import {
  Button,
  Icon,
  InputGroup,
  Intent,
  Navbar,
  NavbarDivider,
  NavbarGroup,
  NavbarHeading,
  Tag
} from "@blueprintjs/core";
import { useEffect, useRef, useState } from "react";
import { type Locale, type MessageKey } from "../../i18n/core";
import { useI18n } from "../../i18n/context";
import type { BusinessCapabilityValidationResult } from "#shared/business-capability";
import type { ConfigStatus, FoundryConfigWorkspaceResponse, OntologyCreateKind, SectionId, ThemeMode } from "../../shared/types";
import { statusIntent } from "../../shared/utils";
import { LocaleMenu } from "./LocaleMenu";
import {
  topNavQuicksearchMatches,
  workflowLineageQuicksearchKeywords
} from "./TopNavQuicksearch";

const ontologyCreateItems: Array<{
  kind: OntologyCreateKind;
  icon: string;
  titleKey: MessageKey;
  descriptionKey: MessageKey;
  beta?: boolean;
}> = [
  { kind: "objectType", icon: "cube", titleKey: "createMenu.objectType.title", descriptionKey: "createMenu.objectType.description" },
  { kind: "linkType", icon: "git-merge", titleKey: "createMenu.linkType.title", descriptionKey: "createMenu.linkType.description" },
  { kind: "actionType", icon: "endorsed", titleKey: "createMenu.actionType.title", descriptionKey: "createMenu.actionType.description" },
  { kind: "sharedProperty", icon: "globe-network", titleKey: "createMenu.sharedProperty.title", descriptionKey: "createMenu.sharedProperty.description" },
  { kind: "group", icon: "applications", titleKey: "createMenu.group.title", descriptionKey: "createMenu.group.description" },
  { kind: "interface", icon: "widget", titleKey: "createMenu.interface.title", descriptionKey: "createMenu.interface.description" },
  { kind: "function", icon: "function", titleKey: "createMenu.function.title", descriptionKey: "createMenu.function.description" },
  { kind: "valueType", icon: "numerical", titleKey: "createMenu.valueType.title", descriptionKey: "createMenu.valueType.description" },
  { kind: "ontologyCode", icon: "code", titleKey: "createMenu.ontologyCode.title", descriptionKey: "createMenu.ontologyCode.description", beta: true }
];

type TopNavProps = {
  canEditOntology?: boolean;
  dirty: boolean;
  editCount: number;
  ontologyInReviewCount?: number;
  ontologySubmitCount?: number;
  foundryConfig: FoundryConfigWorkspaceResponse | null;
  isFilesApp: boolean;
  isOntologyApp: boolean;
  showOntologySaveControls: boolean;
  locale: Locale;
  query: string;
  refreshing: boolean;
  savedLabel: string | null;
  searchPlaceholder: string;
  sectionIcon?: string;
  sectionTitle: string;
  accountDisplayName: string;
  accountSubtitle?: string;
  saving: boolean;
  status: ConfigStatus;
  theme: ThemeMode;
  businessCapabilityValidation?: BusinessCapabilityValidationResult;
  onCreateOntologyResource: (kind: OntologyCreateKind) => void;
  onAccountOpen: () => void;
  onLocaleChange: (locale: Locale) => void;
  onOpenAipLogicApp?: () => void;
  onNavigateSection: (section: SectionId) => void;
  onQueryChange: (query: string) => void;
  onRefresh: () => void;
  onLogout: () => void;
  onSaveWorkspace: () => void;
  onThemeToggle: () => void;
};

function accountInitials(displayName: string): string {
  const parts = displayName.trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return "U";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0] ?? ""}${parts[1][0] ?? ""}`.toUpperCase();
}

export function OntologyCreateMenuButton({
  isOntologyApp = true,
  saving,
  onCreateOntologyResource
}: {
  isOntologyApp?: boolean;
  saving: boolean;
  onCreateOntologyResource: (kind: OntologyCreateKind) => void;
}) {
  const i18n = useI18n();
  const [createMenuOpen, setCreateMenuOpen] = useState(false);
  const createMenuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!createMenuOpen) return;
    function handlePointerDown(event: MouseEvent) {
      if (createMenuRef.current && !createMenuRef.current.contains(event.target as Node)) setCreateMenuOpen(false);
    }
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") setCreateMenuOpen(false);
    }
    document.addEventListener("mousedown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [createMenuOpen]);

  function handleCreate(kind: OntologyCreateKind) {
    setCreateMenuOpen(false);
    onCreateOntologyResource(kind);
  }

  return (
    <div className="top-create-menu" ref={createMenuRef}>
      <Button
        aria-expanded={createMenuOpen}
        aria-haspopup="menu"
        className={isOntologyApp ? "new-action ontology-new-action" : "new-action"}
        icon={isOntologyApp ? undefined : "add"}
        intent={isOntologyApp ? undefined : "success"}
        loading={saving}
        onClick={() => setCreateMenuOpen((open) => !open)}
        rightIcon="caret-down"
      >
        {i18n.t("common.new")}
      </Button>
      {createMenuOpen ? (
        <div className="ontology-create-menu" role="menu">
          {ontologyCreateItems.map((item, index) => (
            <button
              className={index === 0 ? "ontology-create-option active" : "ontology-create-option"}
              key={item.kind}
              onClick={() => handleCreate(item.kind)}
              role="menuitem"
              type="button"
            >
              {item.kind === "interface"
                ? <span className="ontology-create-interface-icon"><Icon icon={item.icon as never} /></span>
                : <Icon icon={item.icon as never} />}
              <span>
                <strong>
                  {i18n.t(item.titleKey)}
                  {item.beta ? <Tag minimal className="ontology-create-beta">{i18n.t("createMenu.beta")}</Tag> : null}
                </strong>
                <small>{i18n.t(item.descriptionKey)}</small>
              </span>
              {index === 0 ? <Icon icon="undo" /> : null}
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}

export function TopNav({
  canEditOntology = true,
  dirty,
  editCount,
  ontologyInReviewCount = 0,
  ontologySubmitCount = 0,
  foundryConfig,
  isFilesApp,
  isOntologyApp,
  showOntologySaveControls,
  locale,
  query,
  refreshing,
  savedLabel,
  searchPlaceholder,
  sectionIcon,
  sectionTitle,
  accountDisplayName,
  accountSubtitle,
  saving,
  status,
  theme,
  businessCapabilityValidation,
  onCreateOntologyResource,
  onAccountOpen,
  onLocaleChange,
  onOpenAipLogicApp,
  onNavigateSection,
  onQueryChange,
  onRefresh,
  onLogout,
  onSaveWorkspace,
  onThemeToggle
}: TopNavProps) {
  const i18n = useI18n();
  const [accountMenuOpen, setAccountMenuOpen] = useState(false);
  const [quicksearchOpen, setQuicksearchOpen] = useState(false);
  const accountMenuRef = useRef<HTMLDivElement>(null);
  const quicksearchInputRef = useRef<HTMLInputElement>(null);
  const saveStateLabel = dirty ? i18n.t("workspace.unsaved") : savedLabel ? i18n.t("workspace.savedAt", { time: savedLabel }) : i18n.t("workspace.noLocalChanges");
  const backendDraftLabel = foundryConfig ? i18n.t("workspace.backendDrafts", { count: foundryConfig.summary.total }) : null;
  const validationSummary = businessCapabilityValidation?.summary;
  const validationIssueCount = validationSummary ? validationSummary.errors + validationSummary.warnings : 0;
  const validationIntent = validationSummary?.errors ? Intent.DANGER : validationSummary?.warnings ? Intent.WARNING : Intent.SUCCESS;
  const validationLabel = validationSummary
    ? validationIssueCount > 0
      ? i18n.t("businessCapabilities.validationIssues", { count: validationIssueCount })
      : i18n.t("businessCapabilities.validationReady", { count: validationSummary.capabilities })
    : null;

  useEffect(() => {
    if (!accountMenuOpen) return;
    function handlePointerDown(event: MouseEvent) {
      if (accountMenuRef.current && !accountMenuRef.current.contains(event.target as Node)) setAccountMenuOpen(false);
    }
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") setAccountMenuOpen(false);
    }
    document.addEventListener("mousedown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [accountMenuOpen]);

  useEffect(() => {
    if (!quicksearchOpen) return;
    quicksearchInputRef.current?.focus();
  }, [quicksearchOpen]);

  const quicksearchQuery = query.trim();
  const quicksearchNeedle = quicksearchQuery.toLowerCase();
  const aipLogicTitle = i18n.t("section.aipLogic.label");
  const aipLogicContext = i18n.t("section.aipLogic.description");
  const workflowLineageTitle = i18n.t("section.workflowLineage.label");
  const workflowLineageContext = i18n.t("section.workflowLineage.description");
  const quicksearchCommands = [
    {
      context: aipLogicContext,
      icon: "flows",
      id: "aipLogic",
      keywords: ["aip", "logic", "aip logic", "aip lof"],
      run: () => {
        setQuicksearchOpen(false);
        onQueryChange("");
        if (onOpenAipLogicApp) {
          onOpenAipLogicApp();
        } else {
          onNavigateSection("aipLogic");
        }
      },
      title: aipLogicTitle
    },
    {
      context: workflowLineageContext,
      icon: "data-lineage",
      id: "workflowLineage",
      keywords: workflowLineageQuicksearchKeywords,
      run: () => {
        setQuicksearchOpen(false);
        onQueryChange("");
        const url = new URL(window.location.href);
        url.searchParams.delete("workflowLineageMode");
        window.history.replaceState(window.history.state, "", `${url.pathname}${url.search}${url.hash}`);
        onNavigateSection("workflowLineage");
      },
      title: workflowLineageTitle
    }
  ].filter((command) => {
    return topNavQuicksearchMatches(command, quicksearchNeedle) || quicksearchNeedle.includes("aip lo");
  });

  const searchControl = (
    <>
      <InputGroup
        className="global-search"
        inputRef={quicksearchInputRef}
        leftIcon="search"
        placeholder={searchPlaceholder}
        rightElement={
          query ? <Button aria-label={i18n.t("common.clearSearch")} icon="cross" minimal onClick={() => onQueryChange("")} /> : undefined
        }
        value={query}
        onChange={(event) => {
          onQueryChange(event.currentTarget.value);
          setQuicksearchOpen(true);
        }}
        onFocus={() => setQuicksearchOpen(true)}
        onKeyDown={(event) => {
          if (event.key === "Escape") {
            setQuicksearchOpen(false);
            quicksearchInputRef.current?.blur();
          }
          if (event.key === "Enter" && quicksearchCommands[0]) quicksearchCommands[0].run();
        }}
      />
      {quicksearchOpen ? (
        <div className="product-launch-backdrop top-quicksearch-backdrop" role="presentation" onMouseDown={() => setQuicksearchOpen(false)}>
          <div
            aria-label={i18n.t("launch.title")}
            aria-modal="true"
            className="product-launch top-quicksearch"
            role="dialog"
            onKeyDown={(event) => {
              if (event.key === "Escape") setQuicksearchOpen(false);
              if (event.key === "Enter" && quicksearchCommands[0]) quicksearchCommands[0].run();
            }}
            onMouseDown={(event) => event.stopPropagation()}
          >
            <label className="product-launch__search">
              <Icon icon="search" />
              <input
                ref={quicksearchInputRef}
                value={query}
                placeholder={i18n.t("launch.placeholder")}
                onChange={(event) => onQueryChange(event.currentTarget.value)}
              />
            </label>
            {quicksearchNeedle ? (
              <button className="product-launch__all-results" type="button">
                <span>{i18n.t("launch.allResults", { query: quicksearchQuery })}</span>
                <small><kbd>Enter</kbd>{i18n.t("launch.allResultsHint")}</small>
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
              {quicksearchCommands.length ? (
                <section>
                  <h2>{quicksearchNeedle ? i18n.t("launch.jumpTo") : i18n.t("launch.localResults")}</h2>
                  {quicksearchCommands.map((command, index) => (
                    <button className={index === 0 ? "product-launch__row active" : "product-launch__row"} key={command.id} type="button" onClick={command.run}>
                      <Icon icon={command.icon as never} />
                      <span>
                        <strong>{command.title}</strong>
                        <small>{command.context}</small>
                      </span>
                      <em>{i18n.t("launch.appsTag")}</em>
                    </button>
                  ))}
                </section>
              ) : (
                <div className="product-launch__empty">{i18n.t("launch.noResults")}</div>
              )}
            </div>
            <div className="product-launch__hotkeys" aria-label={i18n.t("launch.hotkeys")}>
              <strong>{i18n.t("launch.hotkeys")}</strong>
              <span><kbd>Ctrl</kbd> + <kbd>J</kbd> {i18n.t("launch.hotkeyOpen")}</span>
              <span><kbd>Enter</kbd> {i18n.t("launch.hotkeySelect")}</span>
              <span><kbd>Esc</kbd> {i18n.t("common.close")}</span>
            </div>
          </div>
        </div>
      ) : null}
    </>
  );
  const createMenu = (
    <OntologyCreateMenuButton
      isOntologyApp={isOntologyApp}
      saving={saving}
      onCreateOntologyResource={onCreateOntologyResource}
    />
  );
  const accountMenu = (
    <div className="top-account-menu" ref={accountMenuRef}>
      <button
        aria-expanded={accountMenuOpen}
        aria-haspopup="menu"
        aria-label={i18n.t("account.menu")}
        className="top-account-button"
        onClick={() => setAccountMenuOpen((open) => !open)}
        type="button"
      >
        <span className="top-account-button__avatar">{accountInitials(accountDisplayName)}</span>
      </button>
      {accountMenuOpen ? (
        <div className="top-account-popover" role="menu">
          <div className="top-account-popover__identity">
            <span className="top-account-popover__avatar">{accountInitials(accountDisplayName)}</span>
            <span>
              <strong>{accountDisplayName}</strong>
              {accountSubtitle ? <small>{accountSubtitle}</small> : null}
            </span>
          </div>
          <button
            className="top-account-popover__item active"
            onClick={() => {
              setAccountMenuOpen(false);
              onAccountOpen();
            }}
            role="menuitem"
            type="button"
          >
            <Icon icon="cog" />
            <span>{i18n.t("account.settings")}</span>
          </button>
          <button
            className="top-account-popover__item"
            onClick={() => {
              setAccountMenuOpen(false);
              onLogout();
            }}
            role="menuitem"
            type="button"
          >
            <Icon icon="log-out" />
            <span>{i18n.t("account.logout")}</span>
          </button>
        </div>
      ) : null}
    </div>
  );

  if (isOntologyApp) {
    return (
      <Navbar className="top-nav ontology-top-nav">
        <NavbarGroup className="ontology-top-nav__identity">
          <span className="ontology-top-nav__logo">
            <Icon icon="cube" />
          </span>
          <NavbarHeading className="top-nav-title">
            <span>{sectionTitle}</span>
          </NavbarHeading>
        </NavbarGroup>
        <NavbarGroup className="ontology-top-nav__search">
          {searchControl}
        </NavbarGroup>
        <NavbarGroup align="right" className="ontology-top-nav__actions">
          {showOntologySaveControls ? (
            <>
              {editCount > 0 ? <span className="ontology-edits-count">{i18n.t("common.edits", { count: editCount })}</span> : null}
              <Button className="ontology-save-action" intent={Intent.SUCCESS} loading={saving} disabled={!canEditOntology || !editCount} onClick={onSaveWorkspace}>
                {i18n.t(ontologySubmitCount > 0
                  ? "reviewChanges.title"
                  : ontologyInReviewCount > 0
                    ? "reviewChanges.awaitingApproval"
                    : "common.save")}
              </Button>
            </>
          ) : null}
          <Tag className="ontology-branch-action" icon="git-branch" minimal title={i18n.t("common.mainBranch")}>
            {i18n.t("common.mainBranch")}
          </Tag>
          {canEditOntology ? createMenu : null}
          {accountMenu}
        </NavbarGroup>
      </Navbar>
    );
  }

  return (
    <Navbar className="top-nav">
      <NavbarGroup className="top-status">
        <NavbarHeading className="top-nav-title">
          {sectionIcon ? <Icon icon={sectionIcon as never} /> : null}
          <span>{sectionTitle}</span>
        </NavbarHeading>
        <NavbarDivider />
        <Tag className="top-status-tag top-status-health" minimal intent={statusIntent(status)} title={i18n.status(status)}>
          {i18n.status(status)}
        </Tag>
        <Tag className="top-status-tag top-status-branch" minimal icon="git-branch" title={i18n.t("common.mainBranch")}>
          {i18n.t("common.mainBranch")}
        </Tag>
        <Tag className="top-status-tag top-status-live" minimal icon="time" title={i18n.t("common.liveConfig")}>
          {i18n.t("common.liveConfig")}
        </Tag>
        {foundryConfig && backendDraftLabel ? (
          <Tag className="top-status-tag top-status-draft" minimal icon="changes" intent={foundryConfig.summary.draft ? Intent.WARNING : Intent.SUCCESS} title={backendDraftLabel}>
            {backendDraftLabel}
          </Tag>
        ) : null}
        {validationLabel ? (
          <Tag className="top-status-tag top-status-validation" minimal icon="data-lineage" intent={validationIntent} title={validationLabel}>
            {validationLabel}
          </Tag>
        ) : null}
      </NavbarGroup>
      <NavbarGroup align="right" className="top-actions">
        {searchControl}
        {!isFilesApp ? (
          <Tag className="workspace-save-status" icon={dirty ? "warning-sign" : "saved"} minimal intent={dirty ? Intent.WARNING : Intent.NONE} title={saveStateLabel}>
            {saveStateLabel}
          </Tag>
        ) : null}
        <LocaleMenu className="top-locale-menu" locale={locale} onLocaleChange={onLocaleChange} />
        {!isFilesApp ? (
          <>
            <Button className="save-action" icon="floppy-disk" intent="success" loading={saving} onClick={onSaveWorkspace}>
              {i18n.t("common.save")}
            </Button>
            {!isOntologyApp || canEditOntology ? createMenu : null}
          </>
        ) : null}
        <Button
          className="theme-toggle"
          icon={theme === "light" ? "moon" : "flash"}
          minimal
          onClick={onThemeToggle}
        >
          {theme === "light" ? i18n.t("common.themeDark") : i18n.t("common.themeDay")}
        </Button>
        <Button className="refresh-action" icon="refresh" loading={refreshing} minimal onClick={onRefresh}>
          {i18n.t("common.refresh")}
        </Button>
        {accountMenu}
      </NavbarGroup>
    </Navbar>
  );
}

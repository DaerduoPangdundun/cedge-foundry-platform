import { Button, Icon } from "@blueprintjs/core";
import { Apps, ChatBot, Notification, Search, User } from "@carbon/icons-react";
import { lazy, Suspense, useEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent as ReactKeyboardEvent, type MouseEvent, type ReactNode } from "react";
import { type Locale } from "../../i18n/core";
import { useI18n } from "../../i18n/context";
import { BrandMark } from "../../branding/BrandMark";
import { productBrand } from "../../branding/brandConfig";
import type { PlatformSearchResponse, ProductRailNavItem, SectionId } from "../../shared/types";
import { LocaleMenu } from "./LocaleMenu";
import { ProductRailIcon } from "./ProductRailIcon";
import { SectionCarbonIcon } from "./SectionCarbonIcon";
import type { ProductContextMode } from "./ProductContextActions";

type SearchResult = PlatformSearchResponse["results"][number];

function visibleApplicationMenuItems(menu: HTMLDivElement | null): HTMLButtonElement[] {
  return Array.from(menu?.querySelectorAll<HTMLButtonElement>('button[role="menuitem"]') ?? [])
    .filter((item) => window.getComputedStyle(item).display !== "none");
}

const GlobalSearchDialog = lazy(() =>
  import("./GlobalSearchDialog").then((module) => ({ default: module.GlobalSearchDialog }))
);
const NotificationInboxPopover = lazy(() =>
  import("./NotificationInboxPopover").then((module) => ({ default: module.NotificationInboxPopover }))
);

type ProductTopBarProps = {
  accountDisplayName: string;
  activeSection: SectionId;
  assistOpen?: boolean;
  assistAvailable?: boolean;
  contextActions?: ReactNode;
  contextCrumb?: ReactNode;
  contextMenu?: ReactNode;
  contextMode?: ProductContextMode;
  contextName: string;
  contextSectionTitle: string;
  items: ProductRailNavItem[];
  globalSearchDisabled?: boolean;
  locale: Locale;
  projectId?: string;
  query: string;
  searchPlaceholder: string;
  showContextChrome: boolean;
  showPlatformUtilities: boolean;
  workspaceName: string;
  onAccountOpen: () => void;
  onAssistOpen: () => void;
  onApplicationHome: () => void;
  onLocaleChange: (locale: Locale) => void;
  onQueryChange: (query: string) => void;
  onSearchResultOpen: (result: SearchResult) => void;
  onSectionChange: (section: SectionId) => void;
  onSectionPreload?: (section: SectionId) => void;
};

const appCenterSectionIds = new Set<SectionId>([
  "overview",
  "files",
  "datasetPreview",
  "dataConnection",
  "pipeline",
  "aipLogic",
  "agentStudio",
  "notepad",
  "marketplace",
  "modelStudio",
  "sqlStudio",
  "workflowLineage",
  "vertex",
  "machinery",
  "analysis",
  "workshop",
  "cad",
  "electrical",
  "map",
  "objectExplorer",
  "resourceManagement",
  "controlPanel",
  "ontology",
  "code",
  "developerConsole"
]);

const pinnedSectionIds: SectionId[] = ["overview", "files"];
const pinnedSectionIdSet = new Set<SectionId>(pinnedSectionIds);
const ontologySections = new Set<SectionId>(["ontology", "sources", "governance"]);

function truncateContextLabel(value: string, maxLength = 10) {
  const characters = Array.from(value.trim());
  return characters.length > maxLength ? `${characters.slice(0, maxLength).join("")}...` : value;
}

export function reorderTemporarySectionIds(
  sectionIds: SectionId[],
  sourceSectionId: SectionId,
  targetSectionId: SectionId
): SectionId[] {
  if (sourceSectionId === targetSectionId) return sectionIds;
  const sourceIndex = sectionIds.indexOf(sourceSectionId);
  const targetIndex = sectionIds.indexOf(targetSectionId);
  if (sourceIndex < 0 || targetIndex < 0) return sectionIds;
  const reordered = [...sectionIds];
  const [source] = reordered.splice(sourceIndex, 1);
  reordered.splice(targetIndex, 0, source);
  return reordered;
}

type ApplicationPanelPosition = {
  left: number;
  top: number;
  width: number;
};

type NotificationPopoverPosition = ApplicationPanelPosition;

export function applicationPanelPosition(
  trigger: Pick<DOMRect, "left" | "bottom">,
  viewportWidth: number,
  preferredWidth = 960
): ApplicationPanelPosition {
  const width = Math.max(0, Math.min(preferredWidth, viewportWidth));
  return {
    left: Math.max(0, Math.min(trigger.left, viewportWidth - width)),
    top: trigger.bottom,
    width
  };
}

export function notificationPopoverPosition(
  trigger: Pick<DOMRect, "left" | "bottom" | "width">,
  viewportWidth: number,
  preferredWidth = 440,
  viewportPadding = 12
): NotificationPopoverPosition {
  const padding = Math.min(viewportPadding, viewportWidth / 2);
  const width = Math.max(0, Math.min(preferredWidth, viewportWidth - (padding * 2)));
  const centeredLeft = trigger.left + (trigger.width / 2) - (width / 2);
  return {
    left: Math.max(padding, Math.min(centeredLeft, viewportWidth - padding - width)),
    top: trigger.bottom + 8,
    width
  };
}

export function ProductTopBar({
  accountDisplayName,
  activeSection,
  assistOpen = false,
  assistAvailable = false,
  contextActions,
  contextCrumb,
  contextMenu,
  contextMode = "default",
  contextName,
  contextSectionTitle,
  items,
  globalSearchDisabled = false,
  locale,
  projectId,
  query,
  searchPlaceholder,
  showContextChrome,
  showPlatformUtilities,
  workspaceName,
  onAccountOpen,
  onAssistOpen,
  onApplicationHome,
  onLocaleChange,
  onQueryChange,
  onSearchResultOpen,
  onSectionChange,
  onSectionPreload
}: ProductTopBarProps) {
  const i18n = useI18n();
  const [appCenterOpen, setAppCenterOpen] = useState(false);
  const [appPanelPosition, setAppPanelPosition] = useState<ApplicationPanelPosition | null>(null);
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [notificationPopoverLayout, setNotificationPopoverLayout] = useState<NotificationPopoverPosition | null>(null);
  const [globalSearchOpen, setGlobalSearchOpen] = useState(false);
  const [globalSearchExpanded, setGlobalSearchExpanded] = useState(false);
  // Seed the current non-pinned section as a window on the first render. The
  // effect below keeps this list in sync when navigation data arrives or the
  // user switches sections, but the Workshop close affordance should not
  // briefly disappear while that data settles.
  const [temporarySectionIds, setTemporarySectionIds] = useState<SectionId[]>(() => (
    !pinnedSectionIdSet.has(activeSection) && appCenterSectionIds.has(activeSection)
      ? [activeSection]
      : []
  ));
  const [draggedTemporarySectionId, setDraggedTemporarySectionId] = useState<SectionId | null>(null);
  const appCenterRef = useRef<HTMLDivElement>(null);
  const appCenterTriggerRef = useRef<HTMLButtonElement>(null);
  const appCenterMenuRef = useRef<HTMLDivElement>(null);
  const appCenterInitialFocus = useRef<"first" | "last" | null>(null);
  const notificationsRef = useRef<HTMLDivElement>(null);
  const notificationsTriggerRef = useRef<HTMLButtonElement>(null);
  const actionsRef = useRef<HTMLDivElement>(null);
  const globalSearchTriggerRef = useRef<HTMLButtonElement>(null);
  const globalSearchInputRef = useRef<HTMLInputElement>(null);
  const temporaryTabRefs = useRef(new Map<SectionId, HTMLButtonElement>());
  const navigationItems = useMemo(
    () => items.filter((item) => item.targetSection && appCenterSectionIds.has(item.targetSection)),
    [items]
  );
  const appCenterItems = useMemo(
    () => navigationItems.filter((item) => item.targetSection && item.targetSection !== "workflowLineage" && !pinnedSectionIdSet.has(item.targetSection)),
    [navigationItems]
  );
  const pinnedItems = useMemo(
    () => pinnedSectionIds
      .map((sectionId) => navigationItems.find((item) => item.targetSection === sectionId))
      .filter((item): item is ProductRailNavItem => Boolean(item)),
    [navigationItems]
  );
  const assistItem = items.find((item) => item.action === "assist");
  const trimmedContextName = contextName.trim();
  const shortContextName = truncateContextLabel(trimmedContextName);
  const contextTopBarMenu = contextMenu ?? null;
  const showContextIdentity = showContextChrome && contextMenu !== false;
  const resourceContext = showContextIdentity && contextMode === "resource";
  const workshopApplicationContext = showContextIdentity && activeSection === "workshop";
  const pipelineApplicationContext = showContextIdentity && activeSection === "pipeline";
  const hasProjectContext = Boolean(projectId?.trim());
  const hasContextActions = Boolean(contextActions);
  const accountTopBarLabel = i18n.t("account.topBarLabel", { name: accountDisplayName });
  const brandWordmark = productBrand.shellWordmark;

  function isActive(item: ProductRailNavItem) {
    return item.targetSection === activeSection || (item.targetSection === "ontology" && ontologySections.has(activeSection));
  }

  const activeItem = navigationItems.find(isActive) ?? navigationItems.find((item) => item.targetSection === activeSection) ?? navigationItems[0];
  const activeSectionTarget = activeItem?.targetSection;
  const temporaryItems = useMemo(
    () => temporarySectionIds
      .map((sectionId) => navigationItems.find((item) => item.targetSection === sectionId))
      .filter((item): item is ProductRailNavItem => Boolean(item)),
    [navigationItems, temporarySectionIds]
  );
  const narrowWorkshopWindow = workshopApplicationContext
    ? temporaryItems.find((item) => item.targetSection === "workshop")
    : undefined;
  const activeWindow = temporaryItems.find((item) => item.targetSection === activeSectionTarget);
  const compactTarget = activeWindow?.targetSection;
  const compactMenuItems = [...pinnedItems, ...temporaryItems].filter((item) =>
    !appCenterItems.some((candidate) => candidate.targetSection === item.targetSection));
  const crowdedNavigation = temporaryItems.length >= 3;

  useEffect(() => {
    if (!activeSectionTarget || pinnedSectionIdSet.has(activeSectionTarget)) return;
    setTemporarySectionIds((currentSectionIds) => (
      currentSectionIds.includes(activeSectionTarget)
        ? currentSectionIds
        : [...currentSectionIds, activeSectionTarget]
    ));
  }, [activeSectionTarget]);

  useEffect(() => {
    const availableSectionIds = new Set(navigationItems.map((item) => item.targetSection).filter((sectionId): sectionId is SectionId => Boolean(sectionId)));
    setTemporarySectionIds((currentSectionIds) => {
      const nextSectionIds = currentSectionIds.filter((sectionId) => availableSectionIds.has(sectionId));
      return nextSectionIds.length === currentSectionIds.length ? currentSectionIds : nextSectionIds;
    });
  }, [navigationItems]);

  function isSectionTargetActive(sectionId: SectionId) {
    return sectionId === activeSectionTarget || (sectionId === "ontology" && ontologySections.has(activeSection));
  }

  function handleCloseTemporaryTab(sectionId: SectionId, event: MouseEvent<HTMLElement>) {
    event.stopPropagation();
    const closingActiveSection = isSectionTargetActive(sectionId);
    const currentIndex = temporarySectionIds.indexOf(sectionId);
    const remainingSectionIds = temporarySectionIds.filter((currentSectionId) => currentSectionId !== sectionId);
    setTemporarySectionIds(remainingSectionIds);
    if (!closingActiveSection) return;

    const fallbackSectionId = remainingSectionIds[currentIndex - 1] ?? remainingSectionIds[currentIndex] ?? "overview";
    onSectionChange(fallbackSectionId);
  }

  function focusTemporaryTab(sectionId: SectionId) {
    onSectionChange(sectionId);
    window.requestAnimationFrame(() => temporaryTabRefs.current.get(sectionId)?.focus());
  }

  function handleTemporaryTabKeyDown(event: ReactKeyboardEvent<HTMLButtonElement>, sectionId: SectionId) {
    const currentIndex = temporarySectionIds.indexOf(sectionId);
    if (currentIndex < 0 || temporarySectionIds.length < 2) return;
    const nextIndex = event.key === "ArrowRight" || event.key === "ArrowDown"
      ? (currentIndex + 1) % temporarySectionIds.length
      : event.key === "ArrowLeft" || event.key === "ArrowUp"
        ? (currentIndex - 1 + temporarySectionIds.length) % temporarySectionIds.length
        : event.key === "Home"
          ? 0
          : event.key === "End"
            ? temporarySectionIds.length - 1
            : -1;
    if (nextIndex < 0) return;
    event.preventDefault();
    focusTemporaryTab(temporarySectionIds[nextIndex]);
  }

  function openGlobalSearch() {
    if (globalSearchDisabled) return;
    setAppCenterOpen(false);
    setNotificationsOpen(false);
    setGlobalSearchExpanded(true);
    setGlobalSearchOpen(true);
  }

  function openApplicationMenu(trigger: HTMLButtonElement) {
    setNotificationsOpen(false);
    setGlobalSearchOpen(false);
    setGlobalSearchExpanded(false);
    setAppPanelPosition(applicationPanelPosition(trigger.getBoundingClientRect(), window.innerWidth));
    setAppCenterOpen(true);
  }

  function handleApplicationTriggerKeyDown(event: ReactKeyboardEvent<HTMLButtonElement>) {
    const backwards = event.key === "ArrowUp";
    if (!backwards && !["ArrowDown", "Enter", " "].includes(event.key)) return;
    event.preventDefault();
    if (appCenterOpen) {
      visibleApplicationMenuItems(appCenterMenuRef.current).at(backwards ? -1 : 0)?.focus();
    } else {
      appCenterInitialFocus.current = backwards ? "last" : "first";
      openApplicationMenu(event.currentTarget);
    }
  }

  function handleApplicationMenuKeyDown(event: ReactKeyboardEvent<HTMLDivElement>) {
    const items = visibleApplicationMenuItems(event.currentTarget);
    const current = items.indexOf(event.target as HTMLButtonElement);
    if (!items.length || current < 0) return;
    const last = items.length - 1;
    let next: number;
    switch (event.key) {
      case "ArrowDown": next = current === last ? 0 : current + 1; break;
      case "ArrowUp": next = current === 0 ? last : current - 1; break;
      case "Home": next = 0; break;
      case "End": next = last; break;
      default: return;
    }
    event.preventDefault();
    items[next]?.focus();
  }

  function expandGlobalSearch() {
    if (globalSearchDisabled) return;
    setAppCenterOpen(false);
    setNotificationsOpen(false);
    setGlobalSearchExpanded(true);
    window.requestAnimationFrame(() => globalSearchInputRef.current?.focus());
  }

  function toggleNotifications() {
    setAppCenterOpen(false);
    setGlobalSearchOpen(false);
    setGlobalSearchExpanded(false);
    setNotificationsOpen((open) => !open);
  }

  function handleGlobalSearchOpenChange(open: boolean) {
    setGlobalSearchOpen(open);
    if (!open) {
      setGlobalSearchExpanded(false);
      globalSearchTriggerRef.current?.focus();
    }
  }

  useEffect(() => {
    if (!globalSearchDisabled) return;
    setAppCenterOpen(false);
    setGlobalSearchOpen(false);
    setGlobalSearchExpanded(false);
  }, [globalSearchDisabled]);

  useEffect(() => {
    if (query.trim()) setGlobalSearchExpanded(true);
  }, [query]);

  useEffect(() => {
    if (!appCenterOpen) return;
    if (appCenterInitialFocus.current) {
      const index = appCenterInitialFocus.current === "last" ? -1 : 0;
      appCenterInitialFocus.current = null;
      visibleApplicationMenuItems(appCenterMenuRef.current).at(index)?.focus();
    }
    function updateAppPanelPosition() {
      const trigger = appCenterTriggerRef.current;
      if (!trigger) return;
      setAppPanelPosition(applicationPanelPosition(trigger.getBoundingClientRect(), window.innerWidth));
    }
    function handlePointerDown(event: PointerEvent) {
      if (appCenterRef.current?.contains(event.target as Node)) return;
      setAppCenterOpen(false);
    }
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key !== "Escape") return;
      if (appCenterRef.current?.contains(document.activeElement)) appCenterTriggerRef.current?.focus();
      setAppCenterOpen(false);
    }
    updateAppPanelPosition();
    window.addEventListener("pointerdown", handlePointerDown);
    window.addEventListener("keydown", handleKeyDown);
    window.addEventListener("resize", updateAppPanelPosition);
    window.addEventListener("scroll", updateAppPanelPosition, true);
    return () => {
      window.removeEventListener("pointerdown", handlePointerDown);
      window.removeEventListener("keydown", handleKeyDown);
      window.removeEventListener("resize", updateAppPanelPosition);
      window.removeEventListener("scroll", updateAppPanelPosition, true);
    };
  }, [appCenterOpen]);

  useEffect(() => {
    if (!notificationsOpen) {
      setNotificationPopoverLayout(null);
      return;
    }
    function updateNotificationPopoverPosition() {
      const trigger = notificationsTriggerRef.current;
      if (!trigger) return;
      const nextPosition = notificationPopoverPosition(
        trigger.getBoundingClientRect(),
        window.innerWidth
      );
      setNotificationPopoverLayout((current) => (
        current?.left === nextPosition.left
        && current.top === nextPosition.top
        && current.width === nextPosition.width
          ? current
          : nextPosition
      ));
    }
    function handlePointerDown(event: PointerEvent) {
      if (notificationsRef.current?.contains(event.target as Node)) return;
      setNotificationsOpen(false);
    }
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") setNotificationsOpen(false);
    }
    updateNotificationPopoverPosition();
    const firstFrame = window.requestAnimationFrame(updateNotificationPopoverPosition);
    const secondFrame = window.requestAnimationFrame(() => {
      window.requestAnimationFrame(updateNotificationPopoverPosition);
    });
    const layoutObserver = typeof ResizeObserver === "undefined" || !actionsRef.current
      ? null
      : new ResizeObserver(updateNotificationPopoverPosition);
    layoutObserver?.observe(actionsRef.current as HTMLDivElement);
    const actionsMutationObserver = actionsRef.current ? new MutationObserver(updateNotificationPopoverPosition) : null;
    actionsMutationObserver?.observe(actionsRef.current as HTMLDivElement, { childList: true });
    const fontReady = document.fonts?.ready.then(updateNotificationPopoverPosition);
    const delayedUpdate = window.setTimeout(updateNotificationPopoverPosition, 160);
    window.addEventListener("pointerdown", handlePointerDown);
    window.addEventListener("keydown", handleKeyDown);
    window.addEventListener("resize", updateNotificationPopoverPosition);
    window.addEventListener("scroll", updateNotificationPopoverPosition, true);
    return () => {
      window.removeEventListener("pointerdown", handlePointerDown);
      window.removeEventListener("keydown", handleKeyDown);
      window.removeEventListener("resize", updateNotificationPopoverPosition);
      window.removeEventListener("scroll", updateNotificationPopoverPosition, true);
      window.cancelAnimationFrame(firstFrame);
      window.cancelAnimationFrame(secondFrame);
      layoutObserver?.disconnect();
      actionsMutationObserver?.disconnect();
      void fontReady;
      window.clearTimeout(delayedUpdate);
    };
  }, [notificationsOpen]);

  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (globalSearchDisabled) return;
      if (!(event.ctrlKey || event.metaKey)) return;
      const key = event.key.toLowerCase();
      if (key !== "k" && key !== "j") return;
      event.preventDefault();
      openGlobalSearch();
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [globalSearchDisabled]);

  return (
    <>
    <header
      className={[
        "product-top-bar",
        activeSection === "ontology" && !trimmedContextName ? "is-ontology-context" : "",
        resourceContext ? "is-resource-context" : "",
        workshopApplicationContext ? "is-workshop-application-context" : "",
        pipelineApplicationContext ? "is-pipeline-application-context" : "",
        crowdedNavigation ? "has-crowded-navigation" : "",
      ].filter(Boolean).join(" ")}
      aria-label={i18n.t("app.productNavigation")}
      data-brand={productBrand.id}
    >
      {showContextIdentity ? (
        <div className="product-top-bar__context-brand">
          {!resourceContext ? (
            <button
              className={`product-top-bar__context-home${hasProjectContext ? " is-home-return" : ""}`}
              type="button"
              aria-label={hasProjectContext ? i18n.t("app.returnToApplicationHome") : productBrand.productName}
              title={hasProjectContext ? i18n.t("app.returnToApplicationHome") : undefined}
              onClick={hasProjectContext ? onApplicationHome : () => onSectionChange("overview")}
            >
              {hasProjectContext ? (
                <Icon className="product-top-bar__home-return-icon" icon="arrow-left" aria-hidden="true" />
              ) : (
                <BrandMark className="product-top-bar__brand-mark" decorative mark={productBrand.shellMark} />
              )}
              {!hasProjectContext ? (
                brandWordmark ? (
                  <span className="product-top-bar__brand-wordmark" aria-hidden="true">
                    <strong>{brandWordmark.primary}</strong>
                    <span>{brandWordmark.accent}</span>
                  </span>
                ) : (
                  <span>{workspaceName}</span>
                )
              ) : null}
            </button>
          ) : null}
          <div className="product-top-bar__context-details">
            <div className="product-top-bar__context-crumb">
              {activeSection === "ontology" ? (trimmedContextName ? (
                <>
                  <ProductRailIcon icon="folder-close" />
                  <span title={trimmedContextName}>{shortContextName}</span>
                </>
              ) : <strong>{i18n.t("ontology.title")}</strong>) : contextCrumb ?? (trimmedContextName ? (
                <>
                  <ProductRailIcon icon="folder-close" />
                  <span title={trimmedContextName}>{shortContextName}</span>
                  <Icon icon="chevron-right" aria-hidden="true" />
                  <strong>{contextSectionTitle}</strong>
                </>
              ) : <strong>{contextSectionTitle}</strong>)}
            </div>
            {activeSection !== "ontology" ? <div className="product-top-bar__context-menu" aria-label={i18n.t("appContext.menuLabel")}>
              {contextTopBarMenu}
            </div> : null}
          </div>
          {narrowWorkshopWindow ? (
            <div className="product-top-bar__narrow-workshop-window">
              <SectionCarbonIcon sectionId="workshop" />
              <span className="product-top-bar__narrow-workshop-window-label" title={narrowWorkshopWindow.label}>{narrowWorkshopWindow.label}</span>
              {contextCrumb ? (
                <div className="product-top-bar__narrow-workshop-window-context">
                  {contextCrumb}
                </div>
              ) : null}
              <button
                aria-label={`${i18n.t("common.close")} ${narrowWorkshopWindow.label}`}
                className="product-top-bar__narrow-workshop-window-close"
                onClick={(event) => handleCloseTemporaryTab("workshop", event)}
                title={`${i18n.t("common.close")} ${narrowWorkshopWindow.label}`}
                type="button"
              >
                <Icon icon="cross" size={12} />
              </button>
            </div>
          ) : null}
        </div>
      ) : (
        <button className="product-top-bar__brand" type="button" aria-label={productBrand.productName} onClick={() => onSectionChange("overview")}>
          <BrandMark className="product-top-bar__brand-mark" decorative mark={productBrand.shellMark} />
          {brandWordmark ? (
            <span className="product-top-bar__brand-wordmark" aria-hidden="true">
              <strong>{brandWordmark.primary}</strong>
              <span>{brandWordmark.accent}</span>
            </span>
          ) : (
            <span>{workspaceName}</span>
          )}
        </button>
      )}

      {!resourceContext ? <div className="product-top-bar__center">
        <nav className="product-top-bar__pinned-nav" aria-label={i18n.t("app.productNavigation")}>
          {pinnedItems.map((item) => (
            <button
              aria-current={isActive(item) ? "page" : undefined}
              aria-label={item.label}
              className={isActive(item) ? "product-top-bar__pinned-item is-active" : "product-top-bar__pinned-item"}
              key={item.id}
              onClick={() => item.targetSection && onSectionChange(item.targetSection)}
              title={item.label}
              type="button"
            >
              <SectionCarbonIcon sectionId={item.targetSection} />
              <span>{item.label}</span>
            </button>
          ))}
        </nav>

        <div
          className="product-top-bar__app-center"
          onBlur={(event) => {
            if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) setAppCenterOpen(false);
          }}
          ref={appCenterRef}
        >
          <button
            aria-label={activeItem?.label ?? i18n.t("launch.title")}
            aria-controls={appCenterOpen ? "product-top-bar-application-menu" : undefined}
            aria-expanded={appCenterOpen}
            aria-haspopup="menu"
            aria-current={activeItem?.targetSection === activeSection ? "page" : undefined}
            className="product-top-bar__app-trigger"
            onClick={(event) => {
              if (appCenterOpen) setAppCenterOpen(false);
              else openApplicationMenu(event.currentTarget);
            }}
            onKeyDown={handleApplicationTriggerKeyDown}
            ref={appCenterTriggerRef}
            title={activeItem?.label ?? i18n.t("launch.title")}
            type="button"
          >
            <Apps className="product-top-bar__carbon-section-icon product-top-bar__app-trigger-grid-icon" />
            <SectionCarbonIcon
              className="product-top-bar__carbon-section-icon product-top-bar__app-trigger-current-icon"
              sectionId={activeItem?.targetSection}
            />
            <span className="product-top-bar__app-trigger-label">
              <em>{i18n.t("primary.applications")}</em>
              <strong>{activeItem?.label ?? i18n.t("launch.title")}</strong>
            </span>
            <Icon icon={appCenterOpen ? "caret-up" : "caret-down"} aria-hidden="true" />
          </button>
          {activeWindow && compactTarget ? (
            <Button
              aria-label={`${i18n.t("common.close")} ${activeWindow.label}`}
              className="product-top-bar__compact-close"
              icon="cross"
              minimal
              onClick={(event) => {
                setAppCenterOpen(false);
                handleCloseTemporaryTab(compactTarget, event);
                window.requestAnimationFrame(() => appCenterTriggerRef.current?.focus());
              }}
              title={`${i18n.t("common.close")} ${activeWindow.label}`}
            />
          ) : null}

          {appCenterOpen ? (
            <div
              className="product-top-bar__app-panel"
              role="menu"
              aria-label={i18n.t("primary.applications")}
              id="product-top-bar-application-menu"
              onKeyDown={handleApplicationMenuKeyDown}
              ref={appCenterMenuRef}
              style={appPanelPosition as CSSProperties | undefined}
            >
              <header>
                <strong>{i18n.t("primary.applications")}</strong>
                <span>{i18n.t("launch.openModule")}</span>
              </header>
              <div className="product-top-bar__app-grid">
                {[...appCenterItems, ...compactMenuItems].map((item) => (
                  <button
                    aria-current={isActive(item) ? "page" : undefined}
                    className={[
                      "product-top-bar__app-tile",
                      isActive(item) ? "is-active" : "",
                      compactMenuItems.includes(item) ? "is-compact-only" : ""
                    ].filter(Boolean).join(" ")}
                    data-section-id={item.targetSection}
                    key={item.id}
                    onClick={() => {
                      if (item.targetSection) onSectionChange(item.targetSection);
                      setAppCenterOpen(false);
                      setNotificationsOpen(false);
                      appCenterTriggerRef.current?.focus();
                    }}
                    onFocus={() => item.targetSection && onSectionPreload?.(item.targetSection)}
                    onPointerEnter={() => item.targetSection && onSectionPreload?.(item.targetSection)}
                    role="menuitem"
                    tabIndex={-1}
                    type="button"
                  >
                    <SectionCarbonIcon sectionId={item.targetSection} />
                    <span>
                      <strong>{item.label}</strong>
                      <small>{item.description || i18n.t("launch.openModule")}</small>
                    </span>
                  </button>
                ))}
              </div>
            </div>
          ) : null}
        </div>

        {temporaryItems.length ? (
          <nav
            className="product-top-bar__temporary-nav"
            aria-label={i18n.t("primary.applications")}
            role="tablist"
            aria-orientation="horizontal"
          >
            {temporaryItems.map((item) => {
              const sectionId = item.targetSection as SectionId;
              const active = isSectionTargetActive(sectionId);
              return (
                <div
                  className={[
                    "product-top-bar__temporary-tab",
                    active ? "is-active" : "",
                    draggedTemporarySectionId === sectionId ? "is-dragging" : ""
                  ].filter(Boolean).join(" ")}
                  draggable
                  key={item.id}
                  onDragEnd={() => setDraggedTemporarySectionId(null)}
                  onDragOver={(event) => {
                    event.preventDefault();
                    if (!draggedTemporarySectionId || draggedTemporarySectionId === sectionId) return;
                    setTemporarySectionIds((currentSectionIds) => reorderTemporarySectionIds(
                      currentSectionIds,
                      draggedTemporarySectionId,
                      sectionId
                    ));
                  }}
                  onDragStart={(event) => {
                    setDraggedTemporarySectionId(sectionId);
                    event.dataTransfer.effectAllowed = "move";
                    event.dataTransfer.setData("text/plain", sectionId);
                  }}
                  onDrop={(event) => {
                    event.preventDefault();
                    setDraggedTemporarySectionId(null);
                  }}
                >
                  <button
                    aria-current={active ? "page" : undefined}
                    aria-label={item.label}
                    aria-selected={active}
                    className="product-top-bar__temporary-tab-main"
                    id={`product-top-bar-temporary-tab-${sectionId}`}
                    onClick={() => onSectionChange(sectionId)}
                    onKeyDown={(event) => handleTemporaryTabKeyDown(event, sectionId)}
                    ref={(element) => {
                      if (element) temporaryTabRefs.current.set(sectionId, element);
                      else temporaryTabRefs.current.delete(sectionId);
                    }}
                    role="tab"
                    tabIndex={active ? 0 : -1}
                    title={item.label}
                    type="button"
                  >
                    <SectionCarbonIcon sectionId={sectionId} />
                    <span>{item.label}</span>
                  </button>
                  <button
                    aria-label={`${i18n.t("common.close")} ${item.label}`}
                    className="product-top-bar__temporary-tab-close"
                    onClick={(event) => handleCloseTemporaryTab(sectionId, event)}
                    title={`${i18n.t("common.close")} ${item.label}`}
                    type="button"
                  >
                    <Icon icon="cross" size={12} />
                  </button>
                </div>
              );
            })}
          </nav>
        ) : null}
        <div className="product-top-bar__rail-fill" aria-hidden="true" />
      </div> : null}

      <div className="product-top-bar__actions" ref={actionsRef}>
        <div className={`product-top-bar__search${globalSearchExpanded ? " is-expanded" : ""}`}>
          <button
            aria-expanded={globalSearchExpanded}
            aria-label={i18n.t("home.searchAria")}
            className="product-top-bar__search-trigger"
            disabled={globalSearchDisabled}
            onClick={expandGlobalSearch}
            ref={globalSearchTriggerRef}
            title={searchPlaceholder}
            type="button"
          >
            <Search className="product-top-bar__carbon-icon" size={20} aria-hidden="true" />
          </button>
          <input
            aria-hidden={!globalSearchExpanded}
            aria-label={i18n.t("home.searchAria")}
            disabled={globalSearchDisabled}
            placeholder={searchPlaceholder}
            ref={globalSearchInputRef}
            tabIndex={globalSearchExpanded ? 0 : -1}
            value={query}
            onChange={(event) => {
              onQueryChange(event.currentTarget.value);
              openGlobalSearch();
            }}
            onFocus={openGlobalSearch}
          />
        </div>
        {hasContextActions ? <div className="product-top-bar__context-actions">{contextActions}</div> : null}
        {hasProjectContext ? (
          <div className="product-top-bar__notifications" ref={notificationsRef}>
            <button
              aria-expanded={notificationsOpen}
              aria-haspopup="dialog"
              aria-label={i18n.t("primary.notifications")}
              className={notificationsOpen ? "product-top-bar__icon-button is-active" : "product-top-bar__icon-button"}
              onClick={toggleNotifications}
              ref={notificationsTriggerRef}
              title={i18n.t("primary.notifications")}
              type="button"
            >
              <Notification className="product-top-bar__carbon-icon" size={20} aria-hidden="true" />
            </button>
            {notificationsOpen && notificationPopoverLayout ? (
              <Suspense fallback={null}>
                <NotificationInboxPopover
                  open={notificationsOpen}
                  projectId={projectId}
                  onClose={() => setNotificationsOpen(false)}
                  position={notificationPopoverLayout}
                />
              </Suspense>
            ) : null}
          </div>
        ) : null}
        {showPlatformUtilities && assistItem ? (
          <button className={`product-top-bar__icon-button${assistOpen ? " is-active-assist" : ""}`} aria-pressed={assistOpen} type="button" onClick={onAssistOpen} title={assistItem.label} aria-label={assistItem.label}>
            <span className="product-top-bar__assist-icon">
              <ChatBot className="product-top-bar__carbon-icon" size={20} aria-hidden="true" />
              {assistAvailable ? <span className="product-top-bar__assist-status" aria-hidden="true" /> : null}
            </span>
          </button>
        ) : null}
        {!showContextChrome ? <LocaleMenu className="product-top-bar__locale-menu" locale={locale} onLocaleChange={onLocaleChange} /> : null}
        {showPlatformUtilities ? (
          <button className="product-top-bar__account" type="button" onClick={onAccountOpen} title={accountTopBarLabel} aria-label={accountTopBarLabel}>
            <User className="product-top-bar__carbon-icon" size={20} aria-hidden="true" />
            <span className="product-top-bar__account-label">{accountTopBarLabel}</span>
          </button>
        ) : null}
        {!hasContextActions ? (
          <button className="product-top-bar__workspace" type="button" onClick={() => onSectionChange("controlPanel")}>
            {i18n.t("workspace.configuration")}
          </button>
        ) : null}
      </div>
    </header>
    {globalSearchOpen ? (
      <Suspense fallback={null}>
        <GlobalSearchDialog
          items={items}
          open={globalSearchOpen}
          projectId={projectId}
          query={query}
          searchPlaceholder={searchPlaceholder}
          onOpenChange={handleGlobalSearchOpenChange}
          onQueryChange={onQueryChange}
          onResultOpen={onSearchResultOpen}
          onSectionChange={(nextSection) => {
            setAppCenterOpen(false);
            onSectionChange(nextSection);
          }}
        />
      </Suspense>
    ) : null}
    </>
  );
}

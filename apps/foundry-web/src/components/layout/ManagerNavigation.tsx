import { Icon, Tag } from "@blueprintjs/core";
import { useEffect, useRef, useState, type CSSProperties } from "react";
import { useI18n } from "../../i18n/context";
import type { ActionDetailTab, ActionType, FileExplorerRecord, FunctionDetailTab, LogicFunctionDefinition, ObjectDetailNavStats, ObjectDetailTab, ObjectType, OntologyManagerView, OntologyResourceCategory, SectionId } from "../../shared/types";
import { actionName } from "../../shared/action-type-model";
import { objectTypeDisplayName } from "../../shared/foundry-model";
import { projectBindingFromUnknown } from "../../shared/project-binding-model";

type ManagerResourceItem = {
  id: string;
  icon: string;
  label: string;
  count?: number;
  active?: boolean;
  separated?: boolean;
  targetSection: SectionId;
  onClick: () => void;
};

type ManagerNavigationProps = {
  actionCount: number;
  assistName: string;
  availableSections: Set<SectionId>;
  functionCount: number;
  groupCount: number;
  interfaceCount: number;
  linkCount: number;
  objectCount: number;
  sourceMappingCount?: number;
  ontologyHealthIssueCount: number;
  ontologyCodeRepositoryCount: number;
  objectDetailStats: ObjectDetailNavStats | null;
  objectDetailTab: ObjectDetailTab;
  actionDetailTab: ActionDetailTab;
  functionDetailTab: FunctionDetailTab;
  ontologyView: OntologyManagerView;
  propertyCount: number;
  sharedPropertyCount: number;
  valueTypeCount: number;
  projectContext: FileExplorerRecord | null;
  projectOptions: FileExplorerRecord[];
  section: SectionId;
  selectedObjectType: ObjectType | null;
  selectedObjectInterfaceCount: number;
  selectedActionType: ActionType | null;
  selectedFunction: LogicFunctionDefinition | null;
  selectedResourceCategory: OntologyResourceCategory | null;
  workspaceName: string;
  onAssistOpen: () => void;
  onObjectDetailTabChange: (tab: ObjectDetailTab) => void;
  onActionDetailTabChange: (tab: ActionDetailTab) => void;
  onFunctionDetailTabChange: (tab: FunctionDetailTab) => void;
  onProjectContextChange: (project: FileExplorerRecord) => void;
  onOntologyResourceCategoryChange: (category: OntologyResourceCategory) => void;
  onSectionChange: (section: SectionId) => void;
  onOntologyViewChange: (view: OntologyManagerView) => void;
};

export function ManagerNavigation({
  actionCount,
  assistName,
  availableSections,
  functionCount,
  groupCount,
  interfaceCount,
  linkCount,
  objectCount,
  sourceMappingCount,
  ontologyHealthIssueCount,
  ontologyCodeRepositoryCount,
  objectDetailStats,
  objectDetailTab,
  actionDetailTab,
  functionDetailTab,
  ontologyView,
  propertyCount,
  sharedPropertyCount,
  valueTypeCount,
  projectContext,
  projectOptions,
  section,
  selectedObjectType,
  selectedObjectInterfaceCount,
  selectedActionType,
  selectedFunction,
  selectedResourceCategory,
  workspaceName,
  onAssistOpen,
  onObjectDetailTabChange,
  onActionDetailTabChange,
  onFunctionDetailTabChange,
  onProjectContextChange,
  onOntologyResourceCategoryChange,
  onSectionChange,
  onOntologyViewChange
}: ManagerNavigationProps) {
  const i18n = useI18n();
  const [projectSwitcherOpen, setProjectSwitcherOpen] = useState(false);
  const projectSwitcherRef = useRef<HTMLDivElement | null>(null);
  const canNavigate = (target: SectionId) => availableSections.has(target);
  const isObjectDetailMode = section === "ontology" && ontologyView === "resources" && selectedObjectType;
  const isActionDetailMode = section === "ontology" && ontologyView === "resources" && selectedActionType;
  const isFunctionDetailMode = section === "ontology" && ontologyView === "resources" && selectedFunction;
  const managerQuickLinks: Array<{ id: string; icon: string; label: string; active: boolean; onClick: () => void }> = [
    {
      id: "discover",
      icon: "compass",
      label: i18n.t("managerNav.discover"),
      active: section === "ontology" && ontologyView === "discover",
      onClick: () => onOntologyViewChange("discover")
    },
    {
      id: "unsaved-changes",
      icon: "changes",
      label: i18n.t("managerNav.unsavedChanges"),
      active: section === "ontology" && ontologyView === "unsavedChanges",
      onClick: () => onOntologyViewChange("unsavedChanges")
    },
    {
      id: "history",
      icon: "history",
      label: i18n.t("managerNav.history"),
      active: section === "ontology" && ontologyView === "history",
      onClick: () => onOntologyViewChange("history")
    }
  ].filter(() => canNavigate("ontology"));
  const openOntologyResources = () => onOntologyViewChange("resources");
  const openOntologyResourceCategory = (category: OntologyResourceCategory) => onOntologyResourceCategoryChange(category);
  const managerResourcesAll: ManagerResourceItem[] = [
    {
      id: "object-types",
      icon: "cube",
      label: i18n.t("managerNav.objectTypes"),
      count: objectCount,
      active: section === "ontology" && ontologyView === "resources" && selectedResourceCategory === "objectTypes",
      targetSection: "ontology",
      onClick: () => openOntologyResourceCategory("objectTypes")
    },
    {
      id: "source-mappings",
      icon: "data-connection",
      label: i18n.t("managerNav.sourceMappings"),
      count: sourceMappingCount,
      active: section === "ontology" && ontologyView === "resources" && selectedResourceCategory === "sourceMappings",
      targetSection: "ontology",
      onClick: () => openOntologyResourceCategory("sourceMappings")
    },
    {
      id: "properties",
      icon: "properties",
      label: i18n.t("managerNav.properties"),
      count: propertyCount,
      active: section === "ontology" && ontologyView === "resources" && selectedResourceCategory === "properties",
      targetSection: "ontology",
      onClick: () => openOntologyResourceCategory("properties")
    },
    {
      id: "shared-properties",
      icon: "globe-network",
      label: i18n.t("managerNav.sharedProperties"),
      count: sharedPropertyCount,
      active: section === "ontology" && ontologyView === "resources" && selectedResourceCategory === "sharedProperties",
      targetSection: "ontology",
      onClick: () => openOntologyResourceCategory("sharedProperties")
    },
    {
      id: "link-types",
      icon: "git-merge",
      label: i18n.t("managerNav.linkTypes"),
      count: linkCount,
      active: section === "ontology" && ontologyView === "resources" && selectedResourceCategory === "linkTypes",
      targetSection: "ontology",
      onClick: () => openOntologyResourceCategory("linkTypes")
    },
    {
      id: "action-types",
      icon: "endorsed",
      label: i18n.t("managerNav.actionTypes"),
      count: actionCount,
      active: section === "ontology" && ontologyView === "resources" && selectedResourceCategory === "actionTypes",
      targetSection: "ontology",
      onClick: () => openOntologyResourceCategory("actionTypes")
    },
    {
      id: "groups",
      icon: "applications",
      label: i18n.t("managerNav.groups"),
      count: groupCount,
      active: section === "ontology" && ontologyView === "resources" && selectedResourceCategory === "groups",
      targetSection: "ontology",
      onClick: () => openOntologyResourceCategory("groups")
    },
    {
      id: "interfaces",
      icon: "widget",
      label: i18n.t("managerNav.interfaces"),
      count: interfaceCount,
      active: section === "ontology" && ontologyView === "resources" && selectedResourceCategory === "interfaces",
      targetSection: "ontology",
      onClick: () => openOntologyResourceCategory("interfaces")
    },
    {
      id: "value-types",
      icon: "numerical",
      label: i18n.t("managerNav.valueTypes"),
      count: valueTypeCount,
      separated: true,
      active: section === "ontology" && ontologyView === "resources" && selectedResourceCategory === "valueTypes",
      targetSection: "ontology",
      onClick: () => openOntologyResourceCategory("valueTypes")
    },
    {
      id: "functions",
      icon: "function",
      label: i18n.t("managerNav.functions"),
      count: functionCount,
      active: section === "ontology" && ontologyView === "resources" && selectedResourceCategory === "functions",
      targetSection: "ontology",
      onClick: () => openOntologyResourceCategory("functions")
    },
    {
      id: "ontology-code",
      icon: "code",
      label: i18n.t("createMenu.ontologyCode.title"),
      count: ontologyCodeRepositoryCount,
      active: section === "ontology" && ontologyView === "resources" && selectedResourceCategory === "ontologyCode",
      targetSection: "ontology",
      onClick: () => openOntologyResourceCategory("ontologyCode")
    },
    {
      id: "health-issues",
      icon: "pulse",
      label: i18n.t("managerNav.healthIssues"),
      count: ontologyHealthIssueCount,
      separated: true,
      active: section === "ontology" && ontologyView === "resources" && selectedResourceCategory === "health",
      targetSection: "ontology",
      onClick: () => openOntologyResourceCategory("health")
    },
    {
      id: "cleanup",
      icon: "clean",
      label: i18n.t("managerNav.cleanup"),
      active: section === "ontology" && ontologyView === "cleanup",
      targetSection: "ontology",
      onClick: () => onOntologyViewChange("cleanup")
    },
    {
      id: "cleanup-flags",
      icon: "flag",
      label: i18n.t("cleanup.flagSettings"),
      active: section === "ontology" && ontologyView === "cleanupFlags",
      targetSection: "ontology",
      onClick: () => onOntologyViewChange("cleanupFlags")
    },
    {
      id: "ontology-configuration",
      icon: "cog",
      label: i18n.t("managerNav.ontologyConfiguration"),
      active: section === "ontology" && ontologyView === "configuration",
      targetSection: "ontology",
      onClick: () => onOntologyViewChange("configuration")
    }
  ];
  const managerResources = managerResourcesAll.filter((item) => canNavigate(item.targetSection));
  const contextTitle = projectContext?.name || i18n.t("ontology.contextName");
  const contextSpace = projectContext
    ? workspaceName || i18n.t("ontology.contextSpace")
    : workspaceName || i18n.t("ontology.contextSpace");
  const contextIcon = projectContext?.icon || "folder-close";

  useEffect(() => {
    if (!projectSwitcherOpen) return;
    const handlePointerDown = (event: MouseEvent) => {
      if (projectSwitcherRef.current?.contains(event.target as Node)) return;
      setProjectSwitcherOpen(false);
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setProjectSwitcherOpen(false);
    };
    document.addEventListener("mousedown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [projectSwitcherOpen]);

  const projectContextControl = (
    <div className="ontology-context-shell" ref={projectSwitcherRef}>
      <button
        aria-expanded={projectSwitcherOpen}
        aria-haspopup="menu"
        aria-label={i18n.t("files.projects")}
        className="ontology-context"
        onClick={() => setProjectSwitcherOpen((open) => !open)}
        title={i18n.t("files.projects")}
        type="button"
      >
        <div className="ontology-context__name">
          <strong>{contextTitle}</strong>
          <Icon icon="double-caret-vertical" />
        </div>
        <div className="ontology-context__space">
          <Icon icon={contextIcon as never} />
          <span>{contextSpace}</span>
        </div>
      </button>
      {projectSwitcherOpen ? (
        <div className="ontology-context-switcher" role="menu" aria-label={i18n.t("files.projects")}>
          {projectOptions.map((project) => {
            const selected = projectContext?.id === project.id;
            return (
              <button
                aria-checked={selected}
                className={`ontology-context-option${selected ? " active" : ""}`}
                key={project.id}
                onClick={() => {
                  onProjectContextChange(project);
                  setProjectSwitcherOpen(false);
                }}
                role="menuitemradio"
                type="button"
              >
                <span className="ontology-context-option__icon">
                  <Icon icon={project.icon as never} />
                </span>
                <span className="ontology-context-option__body">
                  <strong>{project.name}</strong>
                </span>
                {selected ? <Icon icon="tick" /> : null}
              </button>
            );
          })}
        </div>
      ) : null}
    </div>
  );

  if (isObjectDetailMode && selectedObjectType && objectDetailStats) {
    const objectName = objectTypeDisplayName(selectedObjectType, i18n);
    const binding = projectBindingFromUnknown(selectedObjectType);
    const resourceName = binding?.resourceId ? binding.resourceName || binding.resourceId : undefined;
    const objectDetailItems: Array<{
      id?: ObjectDetailTab;
      icon: string;
      label: string;
      count?: number;
      disabled?: boolean;
      separated?: boolean;
      onClick?: () => void;
    }> = [
      { id: "overview", icon: "desktop", label: i18n.t("detail.overview") },
      { id: "properties", icon: "properties", label: i18n.t("detail.properties"), count: objectDetailStats.properties },
      { id: "security", icon: "shield", label: i18n.t("detail.security") },
      { id: "data", icon: "database", label: i18n.t("ontology.datasources"), count: objectDetailStats.dataSources },
      { id: "config", icon: "layers", label: i18n.t("detail.config"), separated: true },
      { id: "objectViews", icon: "page-layout", label: i18n.t("detail.objectViews") },
      { id: "links", icon: "git-merge", label: i18n.t("detail.links"), count: objectDetailStats.links },
      { id: "interfaces", icon: "widget", label: i18n.t("managerNav.interfaces"), count: selectedObjectInterfaceCount },
      { id: "actions", icon: "endorsed", label: i18n.t("detail.actions"), count: objectDetailStats.actions },
      { id: "usage", icon: "timeline-events", label: i18n.t("detail.usage") },
      { id: "history", icon: "history", label: i18n.t("managerNav.history") }
    ];

    return (
      <aside className="left-rail">
        <div className="manager-nav-title">{i18n.t("app.ontologyTitle")}</div>
        {projectContextControl}
        <nav className="manager-quick-nav object-context-nav" aria-label={i18n.t("detail.objectTypeTitle")}>
          <button
            aria-label={i18n.t("managerNav.discover")}
            className="manager-quick-link"
            onClick={() => onOntologyViewChange("discover")}
            title={i18n.t("managerNav.discover")}
            type="button"
          >
            <Icon icon="arrow-left" />
            <span>{i18n.t("managerNav.discover")}</span>
          </button>
          <div className="object-context-card">
            <span
              className="object-context-card__icon"
              style={{ "--object-context-icon-color": selectedObjectType.iconColor?.trim() || "var(--blue)" } as CSSProperties}
            >
              <Icon icon={(selectedObjectType.icon?.trim() || "cube") as never} />
            </span>
            <span>
              <strong>{objectName}</strong>
              {resourceName ? <small title={resourceName}>{resourceName}</small> : null}
              <small>{objectDetailStats.objectCount === undefined
                ? i18n.t(`ontology.objectIndex.${objectDetailStats.objectCountStatus}`)
                : i18n.t("common.objects", { count: i18n.number(objectDetailStats.objectCount) })}</small>
            </span>
            <Icon className="object-context-card__status" icon="tick-circle" />
          </div>
        </nav>

        <nav className="section-nav object-detail-section-nav" aria-label={i18n.t("detail.objectTypeTitle")}>
          {objectDetailItems.map((item) => (
            <button
              aria-label={item.label}
              className={`${item.id === objectDetailTab ? "nav-item active" : "nav-item"}${item.separated ? " nav-item--separated" : ""}${item.disabled ? " nav-item--disabled" : ""}`}
              disabled={item.disabled || (!item.id && !item.onClick)}
              key={`${item.label}-${item.id ?? "action"}`}
              onClick={() => item.onClick ? item.onClick() : item.id ? onObjectDetailTabChange(item.id) : undefined}
              title={item.label}
              type="button"
            >
              <Icon icon={item.icon as never} />
              <span>
                <strong>{item.label}</strong>
              </span>
              {typeof item.count === "number" ? <Tag minimal>{i18n.number(item.count)}</Tag> : null}
            </button>
          ))}
        </nav>
      </aside>
    );
  }

  if (isActionDetailMode && selectedActionType) {
    const actionDisplayName = actionName(selectedActionType);
    const parameterCount = selectedActionType.parameters?.length ?? 0;
    // The Rules page renders ordered Action effects. Validation rules belong to
    // the security/submission boundary and must not inflate this badge.
    const ruleCount = selectedActionType.effects?.length ?? 0;
    const sideEffectCount = (selectedActionType.effects ?? []).filter((effect) =>
      effect.kind === "webhook" || effect.kind === "notify"
    ).length;
    const securityCount = [
      selectedActionType.approvalRequired,
      selectedActionType.dryRunSupported,
      selectedActionType.writeCapable,
      selectedActionType.guardrails?.length
    ].filter(Boolean).length;
    const actionDetailItems: Array<{ id?: ActionDetailTab; icon: string; label: string; count?: number; disabled?: boolean; separated?: boolean }> = [
      { id: "overview", icon: "desktop", label: i18n.t("detail.overview") },
      { id: "rules", icon: "git-branch", label: i18n.t("actionTypeDraft.nav.rules"), count: ruleCount },
      { id: "parameters", icon: "properties", label: i18n.t("actionDetail.forms.nav"), count: parameterCount },
      { id: "capabilities", icon: "applications", label: i18n.t("actionTypeDraft.nav.capabilities") },
      { id: "security", icon: "shield", label: i18n.t("actionTypeDraft.nav.security"), count: securityCount },
      { id: "automations", icon: "exchange", label: i18n.t("actionDetail.sideEffects.nav"), count: sideEffectCount, separated: true },
      { id: "history", icon: "history", label: i18n.t("actionTypeDraft.nav.history") },
      { id: "observability", icon: "pulse", label: i18n.t("actionTypeDraft.nav.observability") }
    ];

    return (
      <aside className="left-rail">
        <div className="manager-nav-title">{i18n.t("app.ontologyTitle")}</div>
        {projectContextControl}
        <nav className="manager-quick-nav object-context-nav" aria-label={i18n.t("actionDetail.title")}>
          <button
            aria-label={i18n.t("managerNav.discover")}
            className="manager-quick-link"
            onClick={() => onOntologyViewChange("discover")}
            title={i18n.t("managerNav.discover")}
            type="button"
          >
            <Icon icon="arrow-left" />
            <span>{i18n.t("managerNav.discover")}</span>
          </button>
          <div className="object-context-card">
            <span
              className="object-context-card__icon"
              style={{ "--object-context-icon-color": selectedActionType.iconColor?.trim() || "#6f5fba" } as CSSProperties}
            >
              <Icon icon={(selectedActionType.icon?.trim() || "flash") as never} />
            </span>
            <span>
              <strong>{actionDisplayName}</strong>
              <small>{i18n.t("actionTypeDraft.typeLabel")}</small>
            </span>
            <Icon className="object-context-card__status" icon={selectedActionType.localDraft ? "error" : "tick-circle"} />
          </div>
        </nav>

        <nav className="section-nav object-detail-section-nav" aria-label={i18n.t("actionDetail.title")}>
          {actionDetailItems.map((item) => (
            <button
              aria-label={item.label}
              className={`${item.id === actionDetailTab ? "nav-item active" : "nav-item"}${item.separated ? " nav-item--separated" : ""}${item.disabled ? " nav-item--disabled" : ""}`}
              disabled={item.disabled || !item.id}
              key={`${item.label}-${item.id ?? "disabled"}`}
              onClick={() => item.id ? onActionDetailTabChange(item.id) : undefined}
              title={item.label}
              type="button"
            >
              <Icon icon={item.icon as never} />
              <span>
                <strong>{item.label}</strong>
              </span>
              {typeof item.count === "number" ? <Tag minimal>{i18n.number(item.count)}</Tag> : null}
            </button>
          ))}
        </nav>
      </aside>
    );
  }

  if (isFunctionDetailMode && selectedFunction) {
    const functionName = localizedText(selectedFunction.title, i18n.locale, selectedFunction.id);
    const surfaceCount = functionPublicationSurfaceCount(selectedFunction);
    const configurationCount = functionRuntimeConfigurationCount(selectedFunction);
    const functionDetailItems: Array<{ id?: FunctionDetailTab; icon: string; label: string; count?: number; disabled?: boolean; separated?: boolean }> = [
      { id: "overview", icon: "desktop", label: i18n.t("detail.overview") },
      ...(functionSupportsRuntimeConfiguration(selectedFunction)
        ? [{
            id: "configuration" as const,
            icon: "cog",
            label: i18n.t("ontology.functionConfiguration"),
            ...(configurationCount ? { count: configurationCount } : {})
          }]
        : []),
      { id: "observability", icon: "pulse", label: i18n.t("ontology.observability"), separated: true },
      { id: "performance", icon: "timeline-line-chart", label: i18n.t("ontology.functionPerformance") },
      { id: "publication", icon: "cloud-upload", label: i18n.t("ontology.functionPublication"), count: surfaceCount, separated: true },
    ];

    return (
      <aside className="left-rail">
        <div className="manager-nav-title">{i18n.t("app.ontologyTitle")}</div>
        {projectContextControl}
        <nav className="manager-quick-nav object-context-nav" aria-label={i18n.t("ontology.functionResourceType")}>
          <button
            aria-label={i18n.t("managerNav.discover")}
            className="manager-quick-link"
            onClick={() => onOntologyViewChange("discover")}
            title={i18n.t("managerNav.discover")}
            type="button"
          >
            <Icon icon="arrow-left" />
            <span>{i18n.t("managerNav.discover")}</span>
          </button>
          <div className="object-context-card">
            <span className="object-context-card__icon function-context-card__icon">
              <Icon icon="function" />
            </span>
            <span>
              <strong>{functionName}</strong>
              <small>{i18n.t("ontology.functionResourceType")}</small>
            </span>
            <Icon className="object-context-card__status" icon={selectedFunction.status === "draft" ? "error" : "tick-circle"} />
          </div>
          <div className="ontology-function-version-navigation-slot" data-ontology-function-version-navigation-slot />
        </nav>

        <nav className="section-nav object-detail-section-nav" aria-label={i18n.t("ontology.functionResourceType")}>
          {functionDetailItems.map((item) => (
            <button
              aria-label={item.label}
              className={`${item.id === functionDetailTab ? "nav-item active" : "nav-item"}${item.separated ? " nav-item--separated" : ""}${item.disabled ? " nav-item--disabled" : ""}`}
              disabled={item.disabled || !item.id}
              key={`${item.label}-${item.id ?? "disabled"}`}
              onClick={() => item.id ? onFunctionDetailTabChange(item.id) : undefined}
              title={item.label}
              type="button"
            >
              <Icon icon={item.icon as never} />
              <span>
                <strong>{item.label}</strong>
              </span>
              {typeof item.count === "number" ? <Tag minimal>{i18n.number(item.count)}</Tag> : null}
            </button>
          ))}
        </nav>
      </aside>
    );
  }

  return (
    <aside className="left-rail">
      <div className="manager-nav-title">{i18n.t("app.ontologyTitle")}</div>
      {projectContextControl}
      <div className="ontology-detail-navigation-slot" data-ontology-detail-navigation-slot />

      <nav className="manager-quick-nav" aria-label={i18n.t("managerNav.primary")}>
        {managerQuickLinks.map((item) => (
          <button
            aria-label={item.label}
            className={item.active ? "manager-quick-link active" : "manager-quick-link"}
            key={item.id}
            onClick={item.onClick}
            title={item.label}
            type="button"
          >
            <Icon icon={item.icon as never} />
            <span>{item.label}</span>
          </button>
        ))}
      </nav>

      <div className="section-nav-label">{i18n.t("managerNav.resources")}</div>

      <nav className="section-nav">
        {managerResources.map((item) => (
          <button
            aria-label={item.label}
            className={`${item.active ? "nav-item active" : "nav-item"}${item.separated ? " nav-item--separated" : ""}`}
            key={item.id}
            onClick={item.onClick}
            title={item.label}
            type="button"
          >
            {item.id === "interfaces"
              ? <span className="manager-interface-nav-icon"><Icon icon={item.icon as never} size={12} /></span>
              : <Icon icon={item.icon as never} />}
            <span>
              <strong>{item.label}</strong>
            </span>
            {typeof item.count === "number" ? <Tag minimal>{i18n.number(item.count)}</Tag> : null}
          </button>
        ))}
      </nav>

      <button className="assist-launch" onClick={onAssistOpen} type="button">
        <Icon icon="chat" />
        <span>
          <strong>{assistName}</strong>
          <small>{i18n.t("assist.sidebarHint")}</small>
        </span>
      </button>
    </aside>
  );
}

function functionPublicationSurfaceCount(definition: LogicFunctionDefinition): number {
  const surfaces = definition.publication?.surfaces ?? [];
  return surfaces.length;
}

function functionRuntimeConfigurationCount(definition: LogicFunctionDefinition): number {
  const configuration = definition.runtimeConfiguration;
  if (!configuration) return 0;
  return [
    configuration.timeoutMs,
    configuration.memoryMb,
    configuration.concurrency,
    configuration.retryCount,
    configuration.snapshotMode
  ].filter((value) => value !== undefined).length;
}

function functionSupportsRuntimeConfiguration(definition: LogicFunctionDefinition): boolean {
  if (definition.runtime) {
    return definition.runtime.supportsConfiguration
      && definition.runtime.configurableResources.length > 0;
  }
  return definition.runtimeConfiguration !== undefined;
}

function localizedText(value: unknown, locale: string, fallback: string): string {
  if (typeof value === "string") return value.trim() || fallback;
  if (!value || typeof value !== "object" || Array.isArray(value)) return fallback;
  const record = value as Record<string, unknown>;
  for (const key of [locale, "default", "en-US", "zh-CN"]) {
    const text = record[key];
    if (typeof text === "string" && text.trim()) return text.trim();
  }
  return fallback;
}

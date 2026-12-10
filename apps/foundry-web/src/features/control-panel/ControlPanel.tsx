import { Button, Callout, Icon, Intent } from "@blueprintjs/core";
import { Suspense, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import "../../styles/vendor/blueprint-deferred-forms.scss";
import {
  useProductContextActions,
  useProductContextCrumb,
  useProductContextMenu
} from "../../components/layout/ProductContextActions";
import { apiDelete, apiGet, apiPatch, apiPost, apiPut } from "../../shared/api";
import { useI18n } from "../../i18n/context";
import type {
  AipAccessPolicy,
  AipControlSettingsUpdateRequest,
  AipControlSettingsResponse,
  AipLlmConnectionTestResponse,
  AipModelCredentialDeleteResponse,
  AipModelCredentialsResponse,
  AipModelCredentialUpdateResponse,
  AipProviderConnection,
  AipRegisteredModel,
  AipRegisteredModelKind,
  ControlPanelModuleDescriptor,
  ControlPanelModulesResponse,
  FileExplorerRecord,
  PlatformAuthSessionResponse,
  PlatformSecretMetadata,
  PlatformSecretScope,
  SectionId
} from "../../shared/types";
import "./ControlPanel.css";
import type { CredentialWritePermissions } from "./model-registry/ModelRegistry";
import {
  ensureProviderConnectionForModel,
  newProviderConnection,
  newRegisteredModel,
  providerConnectionsForModels
} from "./model-registry/ModelRegistryModel";
import {
  controlPanelViewRequiresAipSettings,
  providerCredentialSavePlan,
  registeredModelCredentialSavePlan
} from "./settings/aipControlBoundary";
import {
  AdvancedSettings,
  ControlPanelActionRegistry,
  ControlPanelApprovals,
  ControlPanelAuditLog,
  ControlPanelAuthentication,
  ControlPanelCodeWorkbookProfiles,
  ControlPanelContentSecurityPolicy,
  ControlPanelContactInformation,
  ControlPanelDataConnectionGovernance,
  ControlPanelEmailSettings,
  ControlPanelFoundrySuite,
  ControlPanelGovernanceOverview,
  ControlPanelLogicGovernance,
  ControlPanelLongTurnMemory,
  ControlPanelModelingObjective,
  ControlPanelNetworkEgress,
  ControlPanelObjectDatabases,
  ControlPanelOrganizationPermissions,
  ControlPanelPersistence,
  ControlPanelPlatformExperience,
  ControlPanelPluginRegistry,
  ControlPanelResourceManagement,
  ControlPanelRemoteMarketplaceStores,
  ControlPanelFoundryProducts,
  ControlPanelConnectedHubs,
  ControlPanelRuntimeCapabilities,
  ControlPanelSimulationPlanning,
  ControlPanelServiceAccounts,
  ControlPanelSessionManagement,
  ControlPanelToolboxRegistry,
  ControlPanelUserActivityMetrics,
  ModelCredentialInventory,
  ModelRegistry,
  ProviderConnectionRegistry
} from "./shell/lazyControlPanelViews";
import {
  AIP_CONTROL_MANAGE_PERMISSION,
  PLATFORM_ADMIN_PERMISSION,
  controlPanelViewForSession,
  sessionHasPlatformPermission
} from "./shared/access";
import { compactDateTimeLabel, serviceAccountErrorMessage } from "./shared/utils";
import { ControlPanelModuleSettings, nativeControlPanelModuleViews } from "./modules/ModuleSettings";
import { ControlPanelAllSettings, ControlPanelHome, ControlPanelSearch, controlPanelSettingGroups } from "./home/ControlPanelHome";
import { ControlPanelNav } from "./home/ControlPanelNav";
import type { ControlPanelFavoriteView, ControlPanelView } from "./shared/types";
import {
  controlPanelModuleIdFromUrl,
  controlPanelViewFromUrl,
  readStoredControlPanelFavoriteViews,
  syncControlPanelNavigationUrl,
  writeStoredControlPanelFavoriteViews
} from "./navigation/ControlPanelNavigationState";

type AipControlTab = "settings" | "llmModels" | "embeddingModels" | "speechModels";

function isConversationalModel(model: Pick<AipRegisteredModel, "kind">): boolean {
  return model.kind === "chat" || model.kind === "omni";
}
const AIP_CREDENTIAL_WRITE_USER_PERMISSION = "aip-control.credential.write.user";
const AIP_CREDENTIAL_WRITE_PLATFORM_PERMISSION = "aip-control.credential.write.platform";

type ControlPanelContextTab = {
  id: AipControlTab;
  label: string;
};

function ControlPanelContextSlots({
  viewLabel
}: {
  viewLabel: string;
}) {
  const i18n = useI18n();
  const crumb = useMemo(() => (
    <div className="aip-control-context-crumb">
      <span className="aip-control-context-icon" aria-hidden="true">
        <Icon icon="desktop" />
      </span>
      <strong>{i18n.t("controlPanel.shell.title")}</strong>
      <Icon icon="chevron-right" size={12} />
      <span>{viewLabel}</span>
    </div>
  ), [i18n, viewLabel]);
  useProductContextCrumb(crumb);
  useProductContextMenu(null);
  useProductContextActions(null);

  return null;
}

function AipControlSettingsActions({
  canManageConfiguration,
  defaultModelName,
  isAipEnabled,
  isAipSettingsFavorite,
  saving,
  testingLlm,
  onOpenAipLogic,
  onSaveSettings,
  onTestConnection,
  onToggleAipSettingsFavorite
}: {
  canManageConfiguration: boolean;
  defaultModelName: string;
  isAipEnabled: boolean;
  isAipSettingsFavorite: boolean;
  saving: boolean;
  testingLlm: boolean;
  onOpenAipLogic: () => void;
  onSaveSettings: () => void;
  onTestConnection: () => void;
  onToggleAipSettingsFavorite: () => void;
}) {
  const i18n = useI18n();
  return (
    <div className="aip-control-actions aip-control-context-actions">
      <div className="aip-control-header-meta" aria-label={i18n.t("aipControl.summaryTitle")}>
        <span>
          <strong>{i18n.t("aipControl.summaryAipStatus")}</strong>
          <b className={isAipEnabled ? "is-enabled" : "is-disabled"}>
            {isAipEnabled ? i18n.t("aipControl.enabled") : i18n.t("aipControl.disabled")}
          </b>
        </span>
        <span>
          <strong>{i18n.t("aipControl.defaultModel")}</strong>
          <b>{defaultModelName}</b>
        </span>
      </div>
      <Button
        icon={isAipSettingsFavorite ? "star" : "star-empty"}
        intent={isAipSettingsFavorite ? Intent.WARNING : Intent.NONE}
        minimal
        title={isAipSettingsFavorite ? i18n.t("aipControl.removeFavorite") : i18n.t("aipControl.addFavorite")}
        onClick={onToggleAipSettingsFavorite}
      />
      <Button icon="data-lineage" minimal onClick={onOpenAipLogic}>
        {i18n.t("aipControl.openLogic")}
      </Button>
      <Button disabled={!canManageConfiguration} icon="pulse" minimal loading={testingLlm} onClick={onTestConnection}>
        {i18n.t("aipControl.testConnection")}
      </Button>
      <Button disabled={!canManageConfiguration} icon="floppy-disk" intent={Intent.PRIMARY} loading={saving} onClick={onSaveSettings}>
        {i18n.t("common.save")}
      </Button>
    </div>
  );
}

function AipControlPageTabs({
  activeTab,
  tabs,
  onTabChange
}: {
  activeTab: AipControlTab;
  tabs: ControlPanelContextTab[];
  onTabChange: (tab: AipControlTab) => void;
}) {
  const i18n = useI18n();
  return (
    <nav className="aip-control-tabs aip-control-page-tabs" aria-label={i18n.t("aipControl.tabs.navigation")}>
      {tabs.map((tab) => (
        <Button
          className={activeTab === tab.id ? "is-active" : ""}
          key={tab.id}
          minimal
          onClick={() => onTabChange(tab.id)}
        >
          {tab.label}
        </Button>
      ))}
    </nav>
  );
}

function AipControlSettingsHeader({
  actions,
  activeTab,
  tabs,
  onTabChange
}: {
  actions?: ReactNode;
  activeTab: AipControlTab;
  tabs: ControlPanelContextTab[];
  onTabChange: (tab: AipControlTab) => void;
}) {
  const i18n = useI18n();
  return (
    <header className="control-panel-home-header aip-control-settings-header">
      <div className="control-panel-home-heading aip-control-settings-heading">
        <div>
          <h1>{i18n.t("aipControl.title")}</h1>
          <p>{i18n.t("aipControl.subtitle")}</p>
        </div>
      </div>
      <div className="aip-control-settings-tabbar">
        <AipControlPageTabs activeTab={activeTab} tabs={tabs} onTabChange={onTabChange} />
        {actions ? <div className="aip-control-settings-actions">{actions}</div> : null}
      </div>
    </header>
  );
}

function ControlPanelHomeContextSlots({ onOpenSearch }: { onOpenSearch: () => void }) {
  const i18n = useI18n();
  const handlersRef = useRef({ onOpenSearch });
  handlersRef.current = { onOpenSearch };
  const actions = useMemo(() => (
    <div className="aip-control-home-context-actions">
      <Button className="aip-control-home-context-search" icon="search" minimal onClick={() => handlersRef.current.onOpenSearch()}>
        <span>{i18n.t("aipControl.home.searchPlaceholder")}</span>
        <kbd>{i18n.t("aipControl.search.shortcut")}</kbd>
      </Button>
    </div>
  ), [i18n]);

  useProductContextCrumb(null);
  useProductContextMenu(false);
  useProductContextActions(actions);
  return null;
}

function credentialWritePermissionsFor(session: PlatformAuthSessionResponse | null): CredentialWritePermissions {
  return {
    canWriteUserCredential: sessionHasPlatformPermission(session, AIP_CREDENTIAL_WRITE_USER_PERMISSION),
    canWritePlatformCredential: sessionHasPlatformPermission(session, AIP_CREDENTIAL_WRITE_PLATFORM_PERMISSION)
  };
}

export function ControlPanel({
  aipControl,
  authSession,
  onChanged,
  onAipControlRequested,
  onNavigate,
  projectContext
}: {
  aipControl: AipControlSettingsResponse | null;
  authSession: PlatformAuthSessionResponse | null;
  onChanged: (response: AipControlSettingsResponse) => void;
  onAipControlRequested: () => void;
  onNavigate: (section: SectionId) => void;
  projectContext: FileExplorerRecord | null;
}) {
  const i18n = useI18n();
  const [controlView, setControlView] = useState<ControlPanelView>(() =>
    controlPanelViewForSession(authSession, controlPanelViewFromUrl())
  );
  const [favoriteViews, setFavoriteViews] = useState<ControlPanelFavoriteView[]>(() => readStoredControlPanelFavoriteViews());
  const [controlPanelSearchQuery, setControlPanelSearchQuery] = useState("");
  const [activeTab, setActiveTab] = useState<AipControlTab>("settings");
  const [aipEnabled, setAipEnabled] = useState(() => aipControl?.settings.aipEnabled ?? true);
  const [allowExperimentalModels, setAllowExperimentalModels] = useState(
    () => aipControl?.settings.allowExperimentalModels ?? false
  );
  const [defaultChatModelId, setDefaultChatModelId] = useState(() => aipControl?.settings.defaultChatModelId ?? "");
  const [defaultEmbeddingModelId, setDefaultEmbeddingModelId] = useState(() => aipControl?.settings.defaultEmbeddingModelId ?? "");
  const [defaultSpeechModelId, setDefaultSpeechModelId] = useState(() => aipControl?.settings.defaultSpeechModelId ?? "");
  const [palantirModelAccess, setPalantirModelAccess] = useState<AipAccessPolicy>(
    () => aipControl?.settings.palantirModelAccess ?? { mode: "everyone", groupIds: [] }
  );
  const [registeredModelAccess, setRegisteredModelAccess] = useState<AipAccessPolicy>(
    () => aipControl?.settings.registeredModelAccess ?? { mode: "everyone", groupIds: [] }
  );
  const [registeredModels, setRegisteredModels] = useState<AipRegisteredModel[]>(
    () => aipControl?.settings.registeredModels ?? []
  );
  const [providerConnections, setProviderConnections] = useState<AipProviderConnection[]>(
    () => providerConnectionsForModels(aipControl?.settings.providerConnections, aipControl?.settings.registeredModels ?? [])
  );
  const [saving, setSaving] = useState(false);
  const [testingLlm, setTestingLlm] = useState(false);
  const [testingModelId, setTestingModelId] = useState<string | null>(null);
  const [savingCredentialModelId, setSavingCredentialModelId] = useState<string | null>(null);
  const [savingCredentialProviderId, setSavingCredentialProviderId] = useState<string | null>(null);
  const [deletingCredentialRef, setDeletingCredentialRef] = useState<string | null>(null);
  const [modelCredentials, setModelCredentials] = useState<PlatformSecretMetadata[]>([]);
  const [modelCredentialsVisibility, setModelCredentialsVisibility] = useState<AipModelCredentialsResponse["visibility"]>("visible");
  const [loadingModelCredentials, setLoadingModelCredentials] = useState(false);
  const [modelCredentialsError, setModelCredentialsError] = useState<string | null>(null);
  const [modelTestResults, setModelTestResults] = useState<Record<string, AipLlmConnectionTestResponse>>({});
  const [notice, setNotice] = useState<{ intent: Intent; text: string } | null>(null);
  const [controlPanelModules, setControlPanelModules] = useState<ControlPanelModuleDescriptor[]>([]);
  const [controlPanelModulesGeneratedAt, setControlPanelModulesGeneratedAt] = useState<string | null>(null);
  const [controlPanelModulesLoading, setControlPanelModulesLoading] = useState(false);
  const [controlPanelModulesError, setControlPanelModulesError] = useState<string | null>(null);
  const [selectedControlPanelModuleId, setSelectedControlPanelModuleId] = useState<string | null>(() => controlPanelModuleIdFromUrl());
  const canReadControlPanel = sessionHasPlatformPermission(authSession, PLATFORM_ADMIN_PERMISSION);
  const canManageAipControl = sessionHasPlatformPermission(authSession, AIP_CONTROL_MANAGE_PERMISSION);
  const projectId = projectContext?.id ?? null;

  useEffect(() => {
    if (!aipControl) return;
    setAipEnabled(aipControl.settings.aipEnabled);
    setAllowExperimentalModels(aipControl.settings.allowExperimentalModels);
    setDefaultChatModelId(aipControl.settings.defaultChatModelId);
    setDefaultEmbeddingModelId(aipControl.settings.defaultEmbeddingModelId);
    setDefaultSpeechModelId(aipControl.settings.defaultSpeechModelId);
    setPalantirModelAccess(aipControl.settings.palantirModelAccess);
    setRegisteredModelAccess(aipControl.settings.registeredModelAccess);
    setRegisteredModels(aipControl.settings.registeredModels);
    setProviderConnections(providerConnectionsForModels(aipControl.settings.providerConnections, aipControl.settings.registeredModels));
  }, [aipControl]);

  useEffect(() => {
    if (controlView !== "aipSettings" || aipControl) return;
    onAipControlRequested();
  }, [aipControl, controlView, onAipControlRequested]);

  useEffect(() => {
    if (!aipControl || controlView !== "aipSettings") return;
    const controller = new AbortController();
    void loadModelCredentials(controller.signal);
    return () => controller.abort();
  }, [aipControl, controlView]);

  useEffect(() => {
    const controller = new AbortController();
    void loadControlPanelModules(controller.signal);
    return () => controller.abort();
  }, [canReadControlPanel]);

  useEffect(() => {
    const requestedView = controlPanelViewFromUrl();
    const nextView = controlPanelViewForSession(authSession, requestedView);
    setControlView(nextView);
    if (nextView !== requestedView) syncControlPanelNavigationUrl(nextView);
  }, [authSession]);

  useEffect(() => {
    function handleControlPanelPopState() {
      const requestedView = controlPanelViewFromUrl();
      const nextView = controlPanelViewForSession(authSession, requestedView);
      setControlView(nextView);
      setSelectedControlPanelModuleId(nextView === "moduleSettings" ? controlPanelModuleIdFromUrl() : null);
      if (nextView !== requestedView) syncControlPanelNavigationUrl(nextView);
    }
    window.addEventListener("popstate", handleControlPanelPopState);
    return () => window.removeEventListener("popstate", handleControlPanelPopState);
  }, [authSession]);

  useEffect(() => {
    writeStoredControlPanelFavoriteViews(favoriteViews);
  }, [favoriteViews]);

  const models = registeredModels;
  const modelProviderConnections = useMemo(() =>
    providerConnectionsForModels(providerConnections, models),
  [models, providerConnections]);
  const {
    chatModels,
    embeddingModels,
    enabledModels,
    enabledChatModels,
    enabledEmbeddingModels,
    enabledSpeechModels,
    speechModels
  } = useMemo(() => {
    const groups = {
      chatModels: [] as AipRegisteredModel[],
      embeddingModels: [] as AipRegisteredModel[],
      enabledModels: [] as AipRegisteredModel[],
      enabledChatModels: [] as AipRegisteredModel[],
      enabledEmbeddingModels: [] as AipRegisteredModel[],
      enabledSpeechModels: [] as AipRegisteredModel[],
      speechModels: [] as AipRegisteredModel[]
    };
    for (const model of models) {
      const enabled = model.status === "enabled";
      if (enabled) groups.enabledModels.push(model);
      if (isConversationalModel(model)) {
        groups.chatModels.push(model);
        if (enabled) groups.enabledChatModels.push(model);
      } else if (model.kind === "embedding") {
        groups.embeddingModels.push(model);
        if (enabled) groups.enabledEmbeddingModels.push(model);
      } else if (model.kind === "speech") {
        groups.speechModels.push(model);
        if (enabled) groups.enabledSpeechModels.push(model);
      }
    }
    return groups;
  }, [models]);
  const selectedDefaultChatModelId = chatModels.some((model) => model.id === defaultChatModelId)
    ? defaultChatModelId
    : enabledChatModels[0]?.id ?? chatModels[0]?.id ?? "";
  const selectedDefaultEmbeddingModelId = embeddingModels.some((model) => model.id === defaultEmbeddingModelId)
    ? defaultEmbeddingModelId
    : enabledEmbeddingModels[0]?.id ?? embeddingModels[0]?.id ?? "";
  const selectedDefaultSpeechModelId = speechModels.some((model) => model.id === defaultSpeechModelId)
    ? defaultSpeechModelId
    : enabledSpeechModels[0]?.id ?? speechModels[0]?.id ?? "";
  const credentialPermissions = useMemo(() => credentialWritePermissionsFor(authSession), [authSession]);
  const contextTabs = useMemo<ControlPanelContextTab[]>(() => [
    { id: "settings", label: i18n.t("aipControl.tabSettings") },
    { id: "llmModels", label: i18n.t("aipControl.tabLlmModels") },
    { id: "embeddingModels", label: i18n.t("aipControl.tabEmbeddingModels") },
    { id: "speechModels", label: i18n.t("aipControl.tabSpeechModels") }
  ], [i18n]);

  function draftAipControlSettings(
    nextModels = models,
    nextDefaultChatModelId = selectedDefaultChatModelId,
    nextDefaultEmbeddingModelId = selectedDefaultEmbeddingModelId,
    nextProviderConnections = providerConnectionsForModels(providerConnections, nextModels),
    nextDefaultSpeechModelId = selectedDefaultSpeechModelId
  ): AipControlSettingsUpdateRequest | null {
    if (!aipControl) return null;
    return {
      aipEnabled,
      palantirModelAccess,
      registeredModelAccess,
      allowExperimentalModels,
      defaultChatModelId: nextDefaultChatModelId || aipControl.settings.defaultChatModelId,
      defaultEmbeddingModelId: nextDefaultEmbeddingModelId || aipControl.settings.defaultEmbeddingModelId,
      defaultSpeechModelId: nextDefaultSpeechModelId || aipControl.settings.defaultSpeechModelId,
      providerConnections: nextProviderConnections,
      registeredModels: nextModels
    };
  }

  async function persistSettings(
    nextModels = models,
    nextDefaultChatModelId = selectedDefaultChatModelId,
    nextDefaultEmbeddingModelId = selectedDefaultEmbeddingModelId,
    nextProviderConnections = providerConnectionsForModels(providerConnections, nextModels),
    nextDefaultSpeechModelId = selectedDefaultSpeechModelId
  ): Promise<AipControlSettingsResponse | null> {
    const request = draftAipControlSettings(nextModels, nextDefaultChatModelId, nextDefaultEmbeddingModelId, nextProviderConnections, nextDefaultSpeechModelId);
    if (!request) return null;
    const response = await apiPut<AipControlSettingsResponse>("/api/aip-control/settings", {
      ...request
    });
    onChanged(response);
    return response;
  }

  async function loadModelCredentials(signal?: AbortSignal) {
    setLoadingModelCredentials(true);
    setModelCredentialsError(null);
    try {
      const response = signal
        ? await apiGet<AipModelCredentialsResponse>("/api/aip-control/credentials", { signal })
        : await apiGet<AipModelCredentialsResponse>("/api/aip-control/credentials");
      if (signal?.aborted) return;
      setModelCredentials(response.credentials);
      setModelCredentialsVisibility(response.visibility);
    } catch (error) {
      if (!signal?.aborted) {
        setModelCredentialsError(error instanceof Error ? error.message : i18n.t("aipControl.credentialsLoadFailed"));
      }
    } finally {
      if (!signal?.aborted) setLoadingModelCredentials(false);
    }
  }

  async function loadControlPanelModules(signal?: AbortSignal) {
    if (!canReadControlPanel) {
      setControlPanelModules([]);
      setControlPanelModulesGeneratedAt(null);
      setControlPanelModulesError(null);
      setControlPanelModulesLoading(false);
      return;
    }
    setControlPanelModulesLoading(true);
    setControlPanelModulesError(null);
    try {
      const response = signal
        ? await apiGet<ControlPanelModulesResponse>("/api/control-panel/modules", { signal })
        : await apiGet<ControlPanelModulesResponse>("/api/control-panel/modules");
      if (signal?.aborted) return;
      setControlPanelModules(response.modules);
      setControlPanelModulesGeneratedAt(response.generatedAt);
      setSelectedControlPanelModuleId((current) =>
        current && response.modules.some((module) => module.moduleId === current)
          ? current
          : response.modules[0]?.moduleId ?? null
      );
    } catch (error) {
      if (!signal?.aborted) {
        setControlPanelModulesError(serviceAccountErrorMessage(error, i18n.t("aipControl.modules.loadFailed")));
      }
    } finally {
      if (!signal?.aborted) setControlPanelModulesLoading(false);
    }
  }

  async function saveSettings() {
    if (!aipControl) return;
    setSaving(true);
    setNotice(null);
    try {
      await persistSettings();
      setNotice({ intent: Intent.SUCCESS, text: i18n.t("aipControl.saved") });
    } catch {
      setNotice({ intent: Intent.DANGER, text: i18n.t("aipControl.saveFailed") });
    } finally {
      setSaving(false);
    }
  }

  async function testDefaultModelConnection() {
    if (!aipControl) return;
    setTestingLlm(true);
    setNotice(null);
    try {
      const modelId = selectedDefaultChatModelId || aipControl.settings.defaultChatModelId;
      const response = await apiPost<AipLlmConnectionTestResponse>("/api/aip-control/llm/probe", {
        modelId,
        consumer: "aip-control",
        settings: draftAipControlSettings()
      });
      if (response.modelId) {
        setModelTestResults((current) => ({ ...current, [response.modelId as string]: response }));
      }
      setNotice({
        intent: response.ok ? Intent.SUCCESS : Intent.DANGER,
        text: response.ok
          ? i18n.t("aipControl.connectionOk", { model: response.model, duration: response.durationMs })
          : i18n.t("aipControl.connectionFailed", { error: response.error ?? response.status })
      });
    } catch (error) {
      setNotice({
        intent: Intent.DANGER,
        text: i18n.t("aipControl.connectionFailed", {
          error: error instanceof Error ? error.message : "unknown error"
        })
      });
    } finally {
      setTestingLlm(false);
    }
  }

  async function testRegisteredModelConnection(index: number, model: AipRegisteredModel) {
    if (!aipControl || !model.id) return;
    setTestingModelId(model.id);
    setNotice(null);
    try {
      const modelId = model.id;
      const response = await apiPost<AipLlmConnectionTestResponse>("/api/aip-control/llm/probe", {
        modelId,
        consumer: "aip-control",
        settings: draftAipControlSettings()
      });
      setModelTestResults((current) => ({
        ...current,
        [model.id]: response,
        [modelId]: response
      }));
      setNotice({
        intent: response.ok ? Intent.SUCCESS : Intent.DANGER,
        text: response.ok
          ? i18n.t("aipControl.connectionOk", { model: response.model, duration: response.durationMs })
          : i18n.t("aipControl.connectionFailed", { error: response.error ?? response.status })
      });
    } catch (error) {
      setNotice({
        intent: Intent.DANGER,
        text: i18n.t("aipControl.connectionFailed", {
          error: error instanceof Error ? error.message : "unknown error"
        })
      });
    } finally {
      setTestingModelId(null);
    }
  }

  async function saveRegisteredModelCredential(
    index: number,
    model: AipRegisteredModel,
    apiKey: string,
    scope: PlatformSecretScope
  ) {
    if (!aipControl) return;
    if (!apiKey.trim()) {
      setNotice({ intent: Intent.WARNING, text: i18n.t("aipControl.credentialRequired") });
      return;
    }
    setSavingCredentialModelId(model.id);
    setNotice(null);
    try {
      const plan = registeredModelCredentialSavePlan(aipControl.settings, model, canManageAipControl);
      if (!plan.canSaveCredential) {
        setNotice({ intent: Intent.WARNING, text: i18n.t("aipControl.saveFailed") });
        return;
      }
      const saved = plan.persistSettings ? await persistSettings() : null;
      const savedModel = saved?.settings.registeredModels.find((item) => item.id === model.id || item.model === model.model)
        ?? saved?.settings.registeredModels[index]
        ?? plan.target;
      const modelId = savedModel.id;
      const response = await apiPut<AipModelCredentialUpdateResponse>(
        `/api/aip-control/models/${encodeURIComponent(modelId)}/credential`,
        {
          apiKey,
          scope,
          label: `${savedModel?.displayName ?? model.displayName} API key`
        }
      );
      const nextModels = response.settings.registeredModels ?? models;
      const nextProviderConnections = providerConnectionsForModels(response.settings.providerConnections, nextModels);
      const nextSettings = {
        ...response.settings,
        registeredModels: nextModels,
        providerConnections: nextProviderConnections
      };
      const settingsResponse: AipControlSettingsResponse = {
        ok: true,
        kind: "aip_control_settings",
        generatedAt: response.generatedAt,
        settings: nextSettings,
        effective: response.effective
      };
      setRegisteredModels(nextModels);
      setProviderConnections(nextProviderConnections);
      setDefaultChatModelId(response.settings.defaultChatModelId);
      setDefaultEmbeddingModelId(response.settings.defaultEmbeddingModelId);
      setDefaultSpeechModelId(response.settings.defaultSpeechModelId);
      onChanged(settingsResponse);
      setNotice({ intent: Intent.SUCCESS, text: i18n.t("aipControl.credentialSaved") });
      void loadModelCredentials();
    } catch (error) {
      setNotice({
        intent: Intent.DANGER,
        text: i18n.t("aipControl.credentialSaveFailed", {
          error: error instanceof Error ? error.message : "unknown error"
        })
      });
    } finally {
      setSavingCredentialModelId(null);
    }
  }

  async function saveProviderConnectionCredential(
    providerConnection: AipProviderConnection,
    apiKey: string,
    scope: PlatformSecretScope
  ) {
    if (!aipControl) return;
    if (!apiKey.trim()) {
      setNotice({ intent: Intent.WARNING, text: i18n.t("aipControl.credentialRequired") });
      return;
    }
    setSavingCredentialProviderId(providerConnection.id);
    setNotice(null);
    try {
      const plan = providerCredentialSavePlan(aipControl.settings, providerConnection, canManageAipControl);
      if (!plan.canSaveCredential) {
        setNotice({ intent: Intent.WARNING, text: i18n.t("aipControl.saveFailed") });
        return;
      }
      const saved = plan.persistSettings
        ? await persistSettings(models, selectedDefaultChatModelId, selectedDefaultEmbeddingModelId, modelProviderConnections)
        : null;
      const credentialSettings = saved?.settings ?? aipControl.settings;
      const savedModels = credentialSettings.registeredModels;
      const savedConnections = providerConnectionsForModels(credentialSettings.providerConnections, savedModels);
      const savedConnection = savedConnections.find((connection) => connection.id === providerConnection.id)
        ?? plan.target;
      const response = await apiPut<AipModelCredentialUpdateResponse>(
        `/api/aip-control/providers/${encodeURIComponent(savedConnection.id)}/credential`,
        {
          apiKey,
          scope,
          target: "provider",
          label: `${savedConnection.displayName} API key`
        }
      );
      const nextModels = response.settings.registeredModels ?? models;
      const nextProviderConnections = providerConnectionsForModels(response.settings.providerConnections, nextModels);
      const nextSettings = {
        ...response.settings,
        registeredModels: nextModels,
        providerConnections: nextProviderConnections
      };
      const settingsResponse: AipControlSettingsResponse = {
        ok: true,
        kind: "aip_control_settings",
        generatedAt: response.generatedAt,
        settings: nextSettings,
        effective: response.effective
      };
      setRegisteredModels(nextModels);
      setProviderConnections(nextProviderConnections);
      setDefaultChatModelId(response.settings.defaultChatModelId);
      setDefaultEmbeddingModelId(response.settings.defaultEmbeddingModelId);
      setDefaultSpeechModelId(response.settings.defaultSpeechModelId);
      onChanged(settingsResponse);
      setNotice({ intent: Intent.SUCCESS, text: i18n.t("aipControl.providerCredentialSaved") });
      void loadModelCredentials();
    } catch (error) {
      setNotice({
        intent: Intent.DANGER,
        text: i18n.t("aipControl.credentialSaveFailed", {
          error: error instanceof Error ? error.message : "unknown error"
        })
      });
    } finally {
      setSavingCredentialProviderId(null);
    }
  }

  async function deleteModelCredential(credential: PlatformSecretMetadata) {
    setDeletingCredentialRef(credential.ref);
    setNotice(null);
    try {
      const response = await apiDelete<AipModelCredentialDeleteResponse>(
        `/api/aip-control/credentials/${encodeURIComponent(credential.ref)}`
      );
      const nextModels = response.settings.registeredModels ?? models;
      const nextProviderConnections = providerConnectionsForModels(response.settings.providerConnections, nextModels);
      const nextSettings = {
        ...response.settings,
        registeredModels: nextModels,
        providerConnections: nextProviderConnections
      };
      const settingsResponse: AipControlSettingsResponse = {
        ok: true,
        kind: "aip_control_settings",
        generatedAt: response.generatedAt,
        settings: nextSettings,
        effective: response.effective
      };
      setRegisteredModels(nextModels);
      setProviderConnections(nextProviderConnections);
      setDefaultChatModelId(response.settings.defaultChatModelId);
      setDefaultEmbeddingModelId(response.settings.defaultEmbeddingModelId);
      setDefaultSpeechModelId(response.settings.defaultSpeechModelId);
      onChanged(settingsResponse);
      setNotice({ intent: Intent.SUCCESS, text: i18n.t("aipControl.credentialDeleted") });
      void loadModelCredentials();
    } catch (error) {
      setNotice({
        intent: Intent.DANGER,
        text: i18n.t("aipControl.credentialDeleteFailed", {
          error: error instanceof Error ? error.message : "unknown error"
        })
      });
    } finally {
      setDeletingCredentialRef(null);
    }
  }

  function addRegisteredModel(kind: AipRegisteredModelKind = "chat") {
    const model = newRegisteredModel(models, kind);
    setRegisteredModels((current) => [...current, model]);
    setProviderConnections((current) => ensureProviderConnectionForModel(current, model));
    if (kind === "embedding") {
      setDefaultEmbeddingModelId((current) => current || model.id);
      setActiveTab("embeddingModels");
    } else if (kind === "speech") {
      setDefaultSpeechModelId((current) => current || model.id);
      setActiveTab("speechModels");
    } else {
      setDefaultChatModelId((current) => current || model.id);
      setActiveTab("llmModels");
    }
  }

  function updateRegisteredModel(index: number, model: AipRegisteredModel) {
    const previous = models[index];
    const nextModels = models.map((item, itemIndex) => itemIndex === index ? model : item);
    setRegisteredModels(nextModels);
    setProviderConnections((current) => providerConnectionsForModels(current, nextModels));
    if (previous?.id === defaultChatModelId) {
      setDefaultChatModelId(isConversationalModel(model)
        ? model.id
        : nextModels.find((item) => item.status === "enabled" && isConversationalModel(item))?.id ?? nextModels.find(isConversationalModel)?.id ?? "");
    } else if (isConversationalModel(model) && !nextModels.some((item) => isConversationalModel(item) && item.id === defaultChatModelId)) {
      setDefaultChatModelId(model.id);
    }
    if (previous?.id === defaultEmbeddingModelId) {
      setDefaultEmbeddingModelId(model.kind === "embedding"
        ? model.id
        : nextModels.find((item) => item.status === "enabled" && item.kind === "embedding")?.id ?? nextModels.find((item) => item.kind === "embedding")?.id ?? "");
    } else if (model.kind === "embedding" && !nextModels.some((item) => item.kind === "embedding" && item.id === defaultEmbeddingModelId)) {
      setDefaultEmbeddingModelId(model.id);
    }
    if (previous?.id === defaultSpeechModelId) {
      setDefaultSpeechModelId(model.kind === "speech"
        ? model.id
        : nextModels.find((item) => item.status === "enabled" && item.kind === "speech")?.id ?? nextModels.find((item) => item.kind === "speech")?.id ?? "");
    } else if (model.kind === "speech" && !nextModels.some((item) => item.kind === "speech" && item.id === defaultSpeechModelId)) {
      setDefaultSpeechModelId(model.id);
    }
  }

  function updateProviderConnection(index: number, connection: AipProviderConnection) {
    setProviderConnections((current) => {
      const source = current.some((item) => item.id === connection.id) ? current : modelProviderConnections;
      return source.map((item, itemIndex) => itemIndex === index || item.id === connection.id ? connection : item);
    });
  }

  function addProviderConnection() {
    setProviderConnections((current) => [...current, newProviderConnection(current)]);
    setActiveTab("settings");
  }

  function removeProviderConnection(_index: number, connection: AipProviderConnection) {
    setProviderConnections((current) => {
      const source = current.some((item) => item.id === connection.id) ? current : modelProviderConnections;
      return source.filter((item) => item.id !== connection.id);
    });
  }

  function removeRegisteredModel(index: number) {
    setRegisteredModels((current) => {
      const removed = current[index];
      const next = current.filter((_, itemIndex) => itemIndex !== index);
      if (removed?.id === defaultChatModelId) {
        setDefaultChatModelId(next.find((model) => model.status === "enabled" && isConversationalModel(model))?.id ?? next.find(isConversationalModel)?.id ?? "");
      }
      if (removed?.id === defaultEmbeddingModelId) {
        setDefaultEmbeddingModelId(next.find((model) => model.status === "enabled" && model.kind === "embedding")?.id ?? next.find((model) => model.kind === "embedding")?.id ?? "");
      }
      if (removed?.id === defaultSpeechModelId) {
        setDefaultSpeechModelId(next.find((model) => model.status === "enabled" && model.kind === "speech")?.id ?? next.find((model) => model.kind === "speech")?.id ?? "");
      }
      return next;
    });
  }

  function navigateControlPanel(view: ControlPanelView, moduleId?: string | null) {
    const nextView = controlPanelViewForSession(authSession, view);
    const nextModuleId = nextView === "moduleSettings" ? moduleId ?? null : null;
    setControlView(nextView);
    setSelectedControlPanelModuleId(nextModuleId);
    syncControlPanelNavigationUrl(nextView, nextModuleId);
  }

  function toggleControlPanelFavorite(view: ControlPanelFavoriteView) {
    setFavoriteViews((current) =>
      current.includes(view)
        ? current.filter((item) => item !== view)
        : [view, ...current]
    );
  }

  function openControlPanelSearch(query = "") {
    setControlPanelSearchQuery(query);
    navigateControlPanel("search");
  }

  useEffect(() => {
    function handleSearchShortcut(event: KeyboardEvent) {
      if (canReadControlPanel && (event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "j") {
        event.preventDefault();
        openControlPanelSearch();
      }
    }
    window.addEventListener("keydown", handleSearchShortcut);
    return () => window.removeEventListener("keydown", handleSearchShortcut);
  }, [canReadControlPanel]);

  function openControlPanelModule(moduleId: string) {
    const nativeView = nativeControlPanelModuleViews[moduleId];
    if (nativeView) {
      navigateControlPanel(nativeView);
      if (nativeView === "aipSettings") setActiveTab("settings");
      return;
    }
    navigateControlPanel("moduleSettings", moduleId);
  }

  const defaultModelName =
    models.find((model) => model.id === selectedDefaultChatModelId)?.displayName || selectedDefaultChatModelId || i18n.t("status.unknown");
  const defaultEmbeddingModelName =
    models.find((model) => model.id === selectedDefaultEmbeddingModelId)?.displayName || selectedDefaultEmbeddingModelId || i18n.t("status.unknown");
  const currentAipTab: AipControlTab = activeTab === "llmModels" || activeTab === "embeddingModels" || activeTab === "speechModels" ? activeTab : "settings";

  return (
    <section className="control-panel-page">
      {controlView === "aipSettings" ? (
        <ControlPanelContextSlots
          viewLabel={i18n.t("aipControl.title")}
        />
      ) : null}
      {controlView === "home" ? <ControlPanelHomeContextSlots onOpenSearch={() => openControlPanelSearch()} /> : null}
      <div className="control-panel-frame">
        <ControlPanelNav
          activeView={controlView}
          authSession={authSession}
          favoriteViews={favoriteViews}
          onActionRegistry={() => navigateControlPanel("actionRegistry")}
          onAllSettings={() => navigateControlPanel("allSettings")}
          onApprovals={() => navigateControlPanel("approvals")}
          onAuditLog={() => navigateControlPanel("auditLog")}
          onAipSettings={() => navigateControlPanel("aipSettings")}
          onAuthentication={() => navigateControlPanel("authentication")}
          onCodeWorkbook={() => navigateControlPanel("codeWorkbook")}
          onContentSecurityPolicy={() => navigateControlPanel("contentSecurityPolicy")}
          onContactInformation={() => navigateControlPanel("contactInformation")}
          onDataConnection={() => navigateControlPanel("dataConnection")}
          onEmailSettings={() => navigateControlPanel("emailSettings")}
          onFoundrySuite={() => navigateControlPanel("foundrySuite")}
          onGovernance={() => navigateControlPanel("governance")}
          onLogicGovernance={() => navigateControlPanel("logicGovernance")}
          onLongTurnMemory={() => navigateControlPanel("longTurnMemory")}
          onHome={() => navigateControlPanel("home")}
          onModelingObjective={() => navigateControlPanel("modelingObjective")}
          onNetworkEgress={() => navigateControlPanel("networkEgress")}
          onObjectDatabases={() => navigateControlPanel("objectDatabases")}
          onOrganizationPermissions={() => navigateControlPanel("organizationPermissions")}
          onPlatformExperience={() => navigateControlPanel("platformExperience")}
          onPersistence={() => navigateControlPanel("persistence")}
          onPluginRegistry={() => navigateControlPanel("pluginRegistry")}
          onRemoteMarketplaceStores={() => navigateControlPanel("remoteMarketplaceStores")}
          onFoundryProducts={() => navigateControlPanel("foundryProducts")}
          onConnectedHubs={() => navigateControlPanel("connectedHubs")}
          onResourceManagement={() => navigateControlPanel("resourceManagement")}
          onRuntimeCapabilities={() => navigateControlPanel("runtimeCapabilities")}
          onSearch={() => openControlPanelSearch()}
          onSearchSetting={openControlPanelSearch}
          onSessionManagement={() => navigateControlPanel("sessionManagement")}
          onServiceAccounts={() => navigateControlPanel("serviceAccounts")}
          onSimulationPlanning={() => navigateControlPanel("simulationPlanning")}
          onToolboxRegistry={() => navigateControlPanel("toolboxRegistry")}
          onUserActivityMetrics={() => navigateControlPanel("userActivityMetrics")}
        />
        <main className="control-panel-main">
          <Suspense
            fallback={(
              <div aria-busy="true" className="control-panel-frame control-panel-frame--empty" role="status">
                <p className="control-panel-home-empty">{i18n.t("common.loading")}</p>
              </div>
            )}
          >
          {controlView === "home" ? (
            <ControlPanelHome
              aipEnabled={aipEnabled}
              defaultModelName={defaultModelName}
              enabledModelCount={enabledModels.length}
              modules={controlPanelModules}
              modulesGeneratedAt={controlPanelModulesGeneratedAt}
              onNavigate={onNavigate}
              onOpenActionRegistry={() => navigateControlPanel("actionRegistry")}
              onOpenAllSettings={() => navigateControlPanel("allSettings")}
              onOpenAipSettings={() => navigateControlPanel("aipSettings")}
              onOpenAuditLog={() => navigateControlPanel("auditLog")}
              onOpenAuthentication={() => navigateControlPanel("authentication")}
              onOpenSessionManagement={() => navigateControlPanel("sessionManagement")}
              onOpenCodeWorkbook={() => navigateControlPanel("codeWorkbook")}
              onOpenContentSecurityPolicy={() => navigateControlPanel("contentSecurityPolicy")}
              onOpenContactInformation={() => navigateControlPanel("contactInformation")}
              onOpenDataConnection={() => navigateControlPanel("dataConnection")}
              onOpenEmailSettings={() => navigateControlPanel("emailSettings")}
              onOpenFoundrySuite={() => navigateControlPanel("foundrySuite")}
              onOpenGovernance={() => navigateControlPanel("governance")}
              onOpenLogicGovernance={() => navigateControlPanel("logicGovernance")}
              onOpenLongTurnMemory={() => navigateControlPanel("longTurnMemory")}
              onOpenModelingObjective={() => navigateControlPanel("modelingObjective")}
              onOpenNetworkEgress={() => navigateControlPanel("networkEgress")}
              onOpenObjectDatabases={() => navigateControlPanel("objectDatabases")}
              onOpenOrganizationPermissions={() => navigateControlPanel("organizationPermissions")}
              onOpenPlatformExperience={() => navigateControlPanel("platformExperience")}
              onOpenResourceManagement={() => navigateControlPanel("resourceManagement")}
              onOpenRegisteredModels={() => {
                navigateControlPanel("aipSettings");
                setActiveTab("llmModels");
              }}
              onOpenServiceAccounts={() => navigateControlPanel("serviceAccounts")}
              onOpenSimulationPlanning={() => navigateControlPanel("simulationPlanning")}
              onOpenToolboxRegistry={() => navigateControlPanel("toolboxRegistry")}
              onOpenUserActivityMetrics={() => navigateControlPanel("userActivityMetrics")}
            />
          ) : controlView === "allSettings" ? (
            <ControlPanelAllSettings
              aipEnabled={aipEnabled}
              canReadModules={canReadControlPanel}
              defaultModelName={defaultModelName}
              enabledModelCount={enabledModels.length}
              modules={controlPanelModules}
              modulesError={controlPanelModulesError}
              modulesGeneratedAt={controlPanelModulesGeneratedAt}
              modulesLoading={controlPanelModulesLoading}
              onNavigate={onNavigate}
              onOpenActionRegistry={() => navigateControlPanel("actionRegistry")}
              onOpenAipSettings={() => navigateControlPanel("aipSettings")}
              onOpenAuditLog={() => navigateControlPanel("auditLog")}
              onOpenAuthentication={() => navigateControlPanel("authentication")}
              onOpenSessionManagement={() => navigateControlPanel("sessionManagement")}
              onOpenCodeWorkbook={() => navigateControlPanel("codeWorkbook")}
              onOpenContentSecurityPolicy={() => navigateControlPanel("contentSecurityPolicy")}
              onOpenContactInformation={() => navigateControlPanel("contactInformation")}
              onOpenDataConnection={() => navigateControlPanel("dataConnection")}
              onOpenEmailSettings={() => navigateControlPanel("emailSettings")}
              onOpenFoundrySuite={() => navigateControlPanel("foundrySuite")}
              onOpenGovernance={() => navigateControlPanel("governance")}
              onOpenLogicGovernance={() => navigateControlPanel("logicGovernance")}
              onOpenLongTurnMemory={() => navigateControlPanel("longTurnMemory")}
              onOpenModelingObjective={() => navigateControlPanel("modelingObjective")}
              onOpenNetworkEgress={() => navigateControlPanel("networkEgress")}
              onOpenModule={openControlPanelModule}
              onOpenObjectDatabases={() => navigateControlPanel("objectDatabases")}
              onOpenOrganizationPermissions={() => navigateControlPanel("organizationPermissions")}
              onOpenPlatformExperience={() => navigateControlPanel("platformExperience")}
              onOpenResourceManagement={() => navigateControlPanel("resourceManagement")}
              onOpenRegisteredModels={() => {
                navigateControlPanel("aipSettings");
                setActiveTab("llmModels");
              }}
              onRefreshModules={() => void loadControlPanelModules()}
              onOpenServiceAccounts={() => navigateControlPanel("serviceAccounts")}
              onOpenSimulationPlanning={() => navigateControlPanel("simulationPlanning")}
              onOpenToolboxRegistry={() => navigateControlPanel("toolboxRegistry")}
              onOpenUserActivityMetrics={() => navigateControlPanel("userActivityMetrics")}
            />
          ) : controlView === "search" ? (
            <ControlPanelSearch
              aipEnabled={aipEnabled}
              canReadModules={canReadControlPanel}
              defaultModelName={defaultModelName}
              enabledModelCount={enabledModels.length}
              initialQuery={controlPanelSearchQuery}
              modules={controlPanelModules}
              modulesError={controlPanelModulesError}
              modulesGeneratedAt={controlPanelModulesGeneratedAt}
              modulesLoading={controlPanelModulesLoading}
              onNavigate={onNavigate}
              onOpenActionRegistry={() => navigateControlPanel("actionRegistry")}
              onOpenAipSettings={() => navigateControlPanel("aipSettings")}
              onOpenAuditLog={() => navigateControlPanel("auditLog")}
              onOpenAuthentication={() => navigateControlPanel("authentication")}
              onOpenSessionManagement={() => navigateControlPanel("sessionManagement")}
              onOpenCodeWorkbook={() => navigateControlPanel("codeWorkbook")}
              onOpenContentSecurityPolicy={() => navigateControlPanel("contentSecurityPolicy")}
              onOpenContactInformation={() => navigateControlPanel("contactInformation")}
              onOpenDataConnection={() => navigateControlPanel("dataConnection")}
              onOpenEmailSettings={() => navigateControlPanel("emailSettings")}
              onOpenFoundrySuite={() => navigateControlPanel("foundrySuite")}
              onOpenGovernance={() => navigateControlPanel("governance")}
              onOpenLogicGovernance={() => navigateControlPanel("logicGovernance")}
              onOpenLongTurnMemory={() => navigateControlPanel("longTurnMemory")}
              onOpenModelingObjective={() => navigateControlPanel("modelingObjective")}
              onOpenNetworkEgress={() => navigateControlPanel("networkEgress")}
              onOpenModule={openControlPanelModule}
              onOpenObjectDatabases={() => navigateControlPanel("objectDatabases")}
              onOpenOrganizationPermissions={() => navigateControlPanel("organizationPermissions")}
              onOpenPlatformExperience={() => navigateControlPanel("platformExperience")}
              onOpenResourceManagement={() => navigateControlPanel("resourceManagement")}
              onOpenRegisteredModels={() => {
                navigateControlPanel("aipSettings");
                setActiveTab("llmModels");
              }}
              onRefreshModules={() => void loadControlPanelModules()}
              onOpenServiceAccounts={() => navigateControlPanel("serviceAccounts")}
              onOpenSimulationPlanning={() => navigateControlPanel("simulationPlanning")}
              onOpenToolboxRegistry={() => navigateControlPanel("toolboxRegistry")}
              onOpenUserActivityMetrics={() => navigateControlPanel("userActivityMetrics")}
            />
          ) : controlView === "actionRegistry" ? (
            <ControlPanelActionRegistry authSession={authSession} projectId={projectId} onNavigate={onNavigate} />
          ) : controlView === "approvals" ? (
            <ControlPanelApprovals key={projectId ?? "global"} authSession={authSession} projectId={projectId} />
          ) : controlView === "auditLog" ? (
            <ControlPanelAuditLog authSession={authSession} />
          ) : controlView === "codeWorkbook" ? (
            <ControlPanelCodeWorkbookProfiles authSession={authSession} onNavigate={onNavigate} />
          ) : controlView === "contentSecurityPolicy" ? (
            <ControlPanelContentSecurityPolicy authSession={authSession} projectId={projectId} onOpenDataConnection={() => navigateControlPanel("dataConnection")} />
          ) : controlView === "contactInformation" ? (
            <ControlPanelContactInformation authSession={authSession} />
          ) : controlView === "dataConnection" ? (
            <ControlPanelDataConnectionGovernance authSession={authSession} projectId={projectId} onNavigate={onNavigate} />
          ) : controlView === "emailSettings" ? (
            <ControlPanelEmailSettings authSession={authSession} />
          ) : controlView === "foundrySuite" ? (
            <ControlPanelFoundrySuite authSession={authSession} projectId={projectId} />
          ) : controlView === "governance" ? (
            <ControlPanelGovernanceOverview
              authSession={authSession}
              projectId={projectId}
              onOpenApprovals={() => navigateControlPanel("approvals")}
              onOpenAuditLog={() => navigateControlPanel("auditLog")}
              onOpenContentSecurityPolicy={() => navigateControlPanel("contentSecurityPolicy")}
              onOpenModuleRegistry={() => navigateControlPanel("allSettings")}
              onOpenNetworkEgress={() => navigateControlPanel("networkEgress")}
              onOpenOrganizationPermissions={() => navigateControlPanel("organizationPermissions")}
              onOpenPluginRegistry={() => navigateControlPanel("pluginRegistry")}
            />
          ) : controlView === "logicGovernance" ? (
            <ControlPanelLogicGovernance authSession={authSession} projectId={projectId} onNavigate={onNavigate} />
          ) : controlView === "longTurnMemory" ? (
            <ControlPanelLongTurnMemory projectId={projectId} onOpenAgentStudio={() => onNavigate("agentStudio")} />
          ) : controlView === "modelingObjective" ? (
            <ControlPanelModelingObjective
              aipEnabled={aipEnabled}
              authSession={authSession}
              defaultChatModelName={defaultModelName}
              defaultEmbeddingModelName={defaultEmbeddingModelName}
              models={models}
              projectId={projectId}
            />
          ) : controlView === "networkEgress" ? (
            <ControlPanelNetworkEgress authSession={authSession} projectId={projectId} onOpenDataConnection={() => navigateControlPanel("dataConnection")} />
          ) : controlView === "objectDatabases" ? (
            <ControlPanelObjectDatabases authSession={authSession} projectId={projectId} onNavigate={onNavigate} />
          ) : controlView === "platformExperience" ? (
            <ControlPanelPlatformExperience authSession={authSession} />
          ) : controlView === "pluginRegistry" ? (
            <ControlPanelPluginRegistry authSession={authSession} />
          ) : controlView === "resourceManagement" ? (
            <ControlPanelResourceManagement authSession={authSession} onNavigate={onNavigate} />
          ) : controlView === "remoteMarketplaceStores" ? (
            <ControlPanelRemoteMarketplaceStores authSession={authSession} />
          ) : controlView === "foundryProducts" ? (
            <ControlPanelFoundryProducts authSession={authSession} />
          ) : controlView === "connectedHubs" ? (
            <ControlPanelConnectedHubs authSession={authSession} />
          ) : controlView === "persistence" ? (
            <ControlPanelPersistence authSession={authSession} />
          ) : controlView === "runtimeCapabilities" ? (
            <ControlPanelRuntimeCapabilities authSession={authSession} projectId={projectId} />
          ) : controlView === "simulationPlanning" ? (
            <ControlPanelSimulationPlanning />
          ) : controlView === "userActivityMetrics" ? (
            <ControlPanelUserActivityMetrics authSession={authSession} />
          ) : controlView === "toolboxRegistry" ? (
            <ControlPanelToolboxRegistry authSession={authSession} projectId={projectId} onNavigate={onNavigate} />
          ) : controlView === "moduleSettings" ? (
            <ControlPanelModuleSettings
              authSession={authSession}
              moduleId={selectedControlPanelModuleId}
              modules={controlPanelModules}
              onBack={() => navigateControlPanel("allSettings")}
              onOpenControlPanelView={navigateControlPanel}
            />
          ) : controlView === "authentication" ? (
            <ControlPanelAuthentication authSession={authSession} />
          ) : controlView === "sessionManagement" ? (
            <ControlPanelSessionManagement authSession={authSession} />
          ) : controlView === "organizationPermissions" ? (
            <ControlPanelOrganizationPermissions authSession={authSession} />
          ) : controlView === "serviceAccounts" ? (
            <ControlPanelServiceAccounts authSession={authSession} />
          ) : controlPanelViewRequiresAipSettings(controlView) && !aipControl ? (
            <div className="control-panel-frame control-panel-frame--empty">
              <Callout intent={Intent.WARNING} title={i18n.t("aipControl.unavailableTitle")}>
                {i18n.t("aipControl.unavailableDescription")}
              </Callout>
            </div>
          ) : (
            <>
              <AipControlSettingsHeader
                actions={(
                  <AipControlSettingsActions
                    canManageConfiguration={canManageAipControl}
                    defaultModelName={defaultModelName}
                    isAipEnabled={aipEnabled}
                    isAipSettingsFavorite={favoriteViews.includes("aipSettings")}
                    saving={saving}
                    testingLlm={testingLlm}
                    onOpenAipLogic={() => onNavigate("aipLogic")}
                    onSaveSettings={() => { void saveSettings(); }}
                    onTestConnection={() => { void testDefaultModelConnection(); }}
                    onToggleAipSettingsFavorite={() => toggleControlPanelFavorite("aipSettings")}
                  />
                )}
                activeTab={currentAipTab}
                tabs={contextTabs}
                onTabChange={setActiveTab}
              />
              {notice ? <Callout className="aip-control-notice" intent={notice.intent}>{notice.text}</Callout> : null}

              {currentAipTab === "settings" ? (
                <div className="aip-control-settings-stack">
                  <ProviderConnectionRegistry
                    canManageConfiguration={canManageAipControl}
                    connections={modelProviderConnections}
                    credentialPermissions={credentialPermissions}
                    palantirModelAccess={palantirModelAccess}
                    registeredModelAccess={registeredModelAccess}
                    savingCredentialProviderId={savingCredentialProviderId}
                    onAddConnection={addProviderConnection}
                    onConnectionChange={updateProviderConnection}
                    onPalantirModelAccessChange={setPalantirModelAccess}
                    onRemoveConnection={removeProviderConnection}
                    onRegisteredModelAccessChange={setRegisteredModelAccess}
                    onSaveCredential={saveProviderConnectionCredential}
                  />
                  <ModelCredentialInventory
                    credentials={modelCredentials}
                    error={modelCredentialsError}
                    loading={loadingModelCredentials}
                    deletingCredentialRef={deletingCredentialRef}
                    visibility={modelCredentialsVisibility}
                    onDeleteCredential={deleteModelCredential}
                    onRefresh={loadModelCredentials}
                  />
                  <AdvancedSettings
                    aipEnabled={aipEnabled}
                    allowExperimentalModels={allowExperimentalModels}
                    canManageConfiguration={canManageAipControl}
                    geoRestriction={aipControl?.settings.geoRestriction ?? ""}
                    onAipEnabledChange={setAipEnabled}
                    onExperimentalModelsChange={setAllowExperimentalModels}
                  />
                </div>
              ) : null}

              {currentAipTab === "llmModels" ? (
                <div className="aip-control-settings-stack">
                  <ModelRegistry
                    addLabel={i18n.t("aipControl.addChatModel")}
                    additionalAddActions={[{ kind: "omni", label: i18n.t("aipControl.addOmniModel") }]}
                    canManageConfiguration={canManageAipControl}
                    credentialPermissions={credentialPermissions}
                    defaultModelId={selectedDefaultChatModelId}
                    defaultModelLabel={i18n.t("aipControl.defaultChatModel")}
                    kind="chat"
                    includedKinds={["chat", "omni"]}
                    modelTestResults={modelTestResults}
                    models={models}
                    providerConnections={modelProviderConnections}
                    savingCredentialModelId={savingCredentialModelId}
                    title={i18n.t("aipControl.modelRegistry")}
                    testingModelId={testingModelId}
                    onAddModel={addRegisteredModel}
                    onDefaultModelChange={setDefaultChatModelId}
                    onModelChange={updateRegisteredModel}
                    onRemoveModel={removeRegisteredModel}
                    onSaveCredential={saveRegisteredModelCredential}
                    onTestModel={testRegisteredModelConnection}
                  />
                </div>
              ) : null}

              {currentAipTab === "embeddingModels" ? (
                <div className="aip-control-settings-stack">
                  <ModelRegistry
                    addLabel={i18n.t("aipControl.addEmbeddingModel")}
                    canManageConfiguration={canManageAipControl}
                    credentialPermissions={credentialPermissions}
                    defaultModelId={selectedDefaultEmbeddingModelId}
                    defaultModelLabel={i18n.t("aipControl.defaultEmbeddingModel")}
                    kind="embedding"
                    modelTestResults={modelTestResults}
                    models={models}
                    providerConnections={modelProviderConnections}
                    savingCredentialModelId={savingCredentialModelId}
                    title={i18n.t("aipControl.embeddingModelRegistry")}
                    testingModelId={testingModelId}
                    onAddModel={addRegisteredModel}
                    onDefaultModelChange={setDefaultEmbeddingModelId}
                    onModelChange={updateRegisteredModel}
                    onRemoveModel={removeRegisteredModel}
                    onSaveCredential={saveRegisteredModelCredential}
                    onTestModel={testRegisteredModelConnection}
                  />
                </div>
              ) : null}

              {currentAipTab === "speechModels" ? (
                <div className="aip-control-settings-stack">
                  <ModelRegistry
                    addLabel={i18n.t("aipControl.addSpeechModel")}
                    canManageConfiguration={canManageAipControl}
                    credentialPermissions={credentialPermissions}
                    defaultModelId={selectedDefaultSpeechModelId}
                    defaultModelLabel={i18n.t("aipControl.defaultSpeechModel")}
                    kind="speech"
                    modelTestResults={modelTestResults}
                    models={models}
                    providerConnections={modelProviderConnections}
                    savingCredentialModelId={savingCredentialModelId}
                    title={i18n.t("aipControl.speechModelRegistry")}
                    testingModelId={testingModelId}
                    onAddModel={addRegisteredModel}
                    onDefaultModelChange={setDefaultSpeechModelId}
                    onModelChange={updateRegisteredModel}
                    onRemoveModel={removeRegisteredModel}
                    onSaveCredential={saveRegisteredModelCredential}
                    onTestModel={testRegisteredModelConnection}
                  />
                </div>
              ) : null}

            </>
          )}
          </Suspense>
        </main>
      </div>
    </section>
  );
}

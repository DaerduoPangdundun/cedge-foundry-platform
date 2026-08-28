import { useEffect, useMemo, useState } from "react";
import {
  WORKSHOP_WIDGET_MANIFESTS,
  validateAndCompileWorkshopModule,
  type WorkshopDraftPayload,
  type WorkshopEventBinding,
  type WorkshopLayoutNode,
  type WorkshopPublishApprovalRecord,
  type WorkshopPublishValidationResult,
  type WorkshopVariable,
  type WorkshopVariableType,
  type WorkshopWidgetInstance,
  type WorkshopWidgetManifest,
} from "#shared/workshop";
import type { PlatformApplicationSummary } from "#shared/applications";
import type { FileExplorerRecord, FoundryData, Selection } from "../../shared/types";
import { useI18n } from "../../i18n/context";
import type { WorkshopExternalObjectFocus } from "./model/externalObjectFocus";
import type {
  WorkshopExternalRuntimeObjectSet,
  WorkshopExternalRuntimeScene,
  WorkshopRuntimeSceneSpatialWindow,
} from "./model/externalRuntimeObjectSet";
import {
  loadWorkshopDraftRecords,
  loadWorkshopPublishedApp,
  loadWorkshopPublishedApps,
  loadWorkshopPublishApprovals,
  loadWorkshopSavedObjectSet,
  loadWorkshopCanonicalObjectType,
  publishWorkshopDraft,
  requestWorkshopPublishApproval,
  saveWorkshopDraftRecord,
} from "./clients/workshopClient";
import {
  createWorkshopDraftId,
  workshopPublishValidationFromError,
} from "./workshopDraftStorage";
import { workshopBindingFromRecord, type WorkshopResourceBinding } from "./model";
import type { WorkshopDraftRecord } from "./workshopTypes";
import { appendCanonicalWidget } from "./model/workshopCanonicalWidgetMutations";
import { bindMissingWorkshopSavedObjectSets } from "./workshopSavedObjectSetBinding";
import {
  WorkshopCanonicalWorkspace,
} from "./components/WorkshopCanonicalWorkspace";
import type { EditorPanel } from "./components/WorkshopCanonicalWorkspace";
import "./WorkshopCanonicalApp.css";
import "./Workshop.css";
import "../../styles/vendor/blueprint-deferred-forms.scss";
import "../../styles/workshop.css";

export interface WorkshopCanonicalAppProps {
  data: FoundryData;
  projectContext?: FileExplorerRecord | null;
  query: string;
  selection: Selection;
  onSelect: (selection: Selection) => void;
  externalObjectFocus?: WorkshopExternalObjectFocus | null;
  externalObjectFocusPreservePage?: boolean;
  externalRuntimeObjectSet?: WorkshopExternalRuntimeObjectSet;
  externalRuntimeScene?: WorkshopExternalRuntimeScene;
  onRuntimeObjectFocus?: (focus: WorkshopExternalObjectFocus) => void;
  onBackHome: () => void;
  onOpenWorkflowLineage?: (draftId: string) => void;
  onRuntimeSceneSourceOpen?: (source: NonNullable<WorkshopExternalRuntimeScene["sources"]>[number]) => void;
  onRuntimeSceneSpatialWindowChange?: (window: WorkshopRuntimeSceneSpatialWindow) => void;
}

export function WorkshopCanonicalApp(props: WorkshopCanonicalAppProps) {
  const i18n = useI18n();
  const projectId = props.projectContext?.id ?? "";
  const [module, setModule] = useState<WorkshopDraftPayload>(() => blankModule());
  const [records, setRecords] = useState<WorkshopDraftRecord[]>([]);
  const [publishedApps, setPublishedApps] = useState<PlatformApplicationSummary[]>([]);
  const [draftId, setDraftId] = useState("");
  const [isCreatingNewDraft, setIsCreatingNewDraft] = useState(false);
  const [binding, setBinding] = useState<WorkshopResourceBinding | null>(null);
  const [panel, setPanel] = useState<EditorPanel>("apps");
  const [previewMode, setPreviewMode] = useState(false);
  const [status, setStatus] = useState<"idle" | "loading" | "saving" | "saved" | "publishing" | "published" | "error">("loading");
  const [error, setError] = useState<string | null>(null);
  const [selectedVariableId, setSelectedVariableId] = useState<string | null>(null);
  const [selectedWidgetId, setSelectedWidgetId] = useState<string | null>(null);
  const [selectedPageId, setSelectedPageId] = useState(module.settings.defaultPageId);
  const [approval, setApproval] = useState<WorkshopPublishApprovalRecord | null>(null);
  const [approvalRequired, setApprovalRequired] = useState(true);
  const [approvalLoading, setApprovalLoading] = useState(false);
  const [publishValidation, setPublishValidation] = useState<WorkshopPublishValidationResult | null>(null);

  const compilation = useMemo(
    () => validateAndCompileWorkshopModule(module, WORKSHOP_WIDGET_MANIFESTS),
    [module],
  );
  const variablesById = useMemo(
    () => new Map(module.variables.map((variable) => [variable.id, variable])),
    [module.variables],
  );

  useEffect(() => {
    let cancelled = false;
    if (!projectId) {
      setRecords([]);
      setPublishedApps([]);
      setIsCreatingNewDraft(false);
      setStatus("idle");
      return;
    }
    setStatus("loading");
    void Promise.all([
      loadWorkshopDraftRecords(projectId),
      loadWorkshopPublishedApps(projectId),
    ])
      .then(([response, applications]) => {
        if (cancelled) return;
        setRecords(response.drafts);
        setPublishedApps(applications.apps);
        setStatus("idle");
      })
      .catch((cause: unknown) => {
        if (cancelled) return;
        setError(message(cause, i18n.t("workshop.operationFailed")));
        setStatus("error");
      });
    return () => { cancelled = true; };
  }, [i18n, projectId]);

  useEffect(() => {
    if (draftId || isCreatingNewDraft || !records.length || status === "loading") return;
    const selectionDraftId = props.selection?.type === "workshopDraft"
      ? props.selection.id
      : "";
    openRecord(records.find((record) => record.draftId === selectionDraftId) ?? records[0]!);
  }, [draftId, isCreatingNewDraft, records, status]);

  function update(updater: (current: WorkshopDraftPayload) => WorkshopDraftPayload): void {
    setModule((current) => updater(current));
    setStatus("idle");
    setError(null);
  }

  function createNew(): void {
    const next = blankModule();
    setModule(next);
    setDraftId("");
    setIsCreatingNewDraft(true);
    setBinding(null);
    setSelectedVariableId(null);
    setSelectedWidgetId(null);
    setSelectedPageId(next.settings.defaultPageId);
    setApproval(null);
    setApprovalRequired(true);
    setPublishValidation(null);
    setPanel("apps");
    setStatus("idle");
  }

  function openRecord(record: WorkshopDraftRecord): void {
    setModule(record.payload);
    setDraftId(record.draftId);
    setIsCreatingNewDraft(false);
    setBinding(workshopBindingFromRecord(record));
    setSelectedVariableId(record.payload.variables[0]?.id ?? null);
    setSelectedWidgetId(null);
    setSelectedPageId(record.payload.settings.defaultPageId);
    setApproval(null);
    setPublishValidation(null);
    setStatus("saved");
    props.onSelect({ type: "workshopDraft", id: record.draftId, payload: record });
    const recordBinding = workshopBindingFromRecord(record);
    if (recordBinding) void refreshApproval(record.draftId, recordBinding);
  }

  async function refreshApproval(
    targetDraftId = draftId,
    targetBinding = binding,
  ): Promise<void> {
    if (!targetDraftId || !targetBinding) {
      setApproval(null);
      return;
    }
    setApprovalLoading(true);
    try {
      const response = await loadWorkshopPublishApprovals({
        binding: targetBinding,
        draftId: targetDraftId,
      });
      setApprovalRequired(response.approvalRequired);
      setApproval(response.approvals.find((candidate) => candidate.status === "approved")
        ?? response.approvals.find((candidate) => candidate.status === "pending")
        ?? response.approvals[0]
        ?? null);
    } catch (cause) {
      setApproval(null);
      setError(message(cause, i18n.t("workshop.operationFailed")));
    } finally {
      setApprovalLoading(false);
    }
  }

  async function save(): Promise<void> {
    if (!projectId) {
      setError(i18n.t("workshop.selectProjectBeforeSave"));
      return;
    }
    if (!compilation.ok) {
      setError(i18n.t("workshop.compileBeforeSave"));
      return;
    }
    const targetDraftId = draftId || createWorkshopDraftId(module.name);
    setStatus("saving");
    setError(null);
    try {
      let response = await saveWorkshopDraftRecord({
        binding,
        draft: module,
        draftId: targetDraftId,
        projectId,
        purpose: module.description ?? "",
        title: module.name,
      });
      const createdBinding = workshopBindingFromRecord(response.draft);
      const boundPayload = createdBinding
        ? await bindMissingWorkshopSavedObjectSets(response.draft.payload, createdBinding)
        : response.draft.payload;
      if (boundPayload !== response.draft.payload) {
        response = await saveWorkshopDraftRecord({
          binding: createdBinding,
          draft: boundPayload,
          draftId: response.draft.draftId,
          projectId,
          purpose: boundPayload.description ?? "",
          title: boundPayload.name,
        });
      }
      setDraftId(response.draft.draftId);
      setIsCreatingNewDraft(false);
      setBinding(workshopBindingFromRecord(response.draft));
      setModule(response.draft.payload);
      setRecords((current) => [response.draft, ...current.filter((record) => record.draftId !== response.draft.draftId)]);
      setStatus("saved");
      const savedBinding = workshopBindingFromRecord(response.draft);
      if (savedBinding) await refreshApproval(response.draft.draftId, savedBinding);
    } catch (cause) {
      setError(message(cause, i18n.t("workshop.operationFailed")));
      setStatus("error");
    }
  }

  async function publish(): Promise<void> {
    if (!draftId || !binding) {
      setError(i18n.t("workshop.saveBeforePublish"));
      return;
    }
    setStatus("publishing");
    setError(null);
    try {
      const publishableModule = await bindMissingWorkshopSavedObjectSets(module, binding);
      if (publishableModule !== module) {
        const saved = await saveWorkshopDraftRecord({
          binding,
          draft: publishableModule,
          draftId,
          projectId,
          purpose: publishableModule.description ?? "",
          title: publishableModule.name,
        });
        setModule(saved.draft.payload);
        setRecords((current) => [saved.draft, ...current.filter((record) => record.draftId !== saved.draft.draftId)]);
      }
      const response = await publishWorkshopDraft({
        binding,
        draftId,
        notes: "Published from the canonical Workshop editor after governance approval.",
        ...(approval?.status === "approved" ? { approvalId: approval.approvalId } : {}),
      });
      setPublishValidation(response.validation);
      setStatus("published");
    } catch (cause) {
      setPublishValidation(workshopPublishValidationFromError(cause));
      setError(message(cause, i18n.t("workshop.operationFailed")));
      setStatus("error");
    }
  }

  async function selectPublishedApp(app: PlatformApplicationSummary): Promise<void> {
    setStatus("loading");
    setError(null);
    try {
      const response = await loadWorkshopPublishedApp(app);
      if (!response.app) throw new Error(i18n.t("workshop.publishedAppUnavailable"));
      setModule(response.app.payload);
      setDraftId(response.app.draftId);
      setIsCreatingNewDraft(false);
      setBinding(app.projectBinding ? {
        projectId: app.projectBinding.projectId,
        resourceId: app.projectBinding.resourceId,
        resourceType: "runtime-workshop",
        resourceName: app.title,
      } : null);
      setPublishValidation(response.app.publishValidation ?? null);
      setSelectedVariableId(response.app.payload.variables[0]?.id ?? null);
      setSelectedWidgetId(null);
      setSelectedPageId(response.app.payload.settings.defaultPageId);
      setPanel("apps");
      setStatus("published");
      props.onSelect({
        type: "platformApplication",
        id: app.applicationId,
        payload: { ...app, referenceCount: app.assetReferences.length },
      });
    } catch (cause) {
      setError(message(cause, i18n.t("workshop.operationFailed")));
      setStatus("error");
    }
  }

  async function requestApproval(): Promise<void> {
    if (!draftId || !binding) {
      setError(i18n.t("workshop.saveBeforeApproval"));
      return;
    }
    setApprovalLoading(true);
    setError(null);
    try {
      const response = await requestWorkshopPublishApproval({
        binding,
        draftId,
        notes: "Independent review requested from the canonical Workshop editor.",
      });
      setApprovalRequired(response.approvalRequired);
      setApproval(response.approval);
    } catch (cause) {
      setError(message(cause, i18n.t("workshop.operationFailed")));
    } finally {
      setApprovalLoading(false);
    }
  }

  function addVariable(kind: WorkshopVariableType["kind"]): void {
    const id = uniqueId(module.variables.map((variable) => variable.id), kind.replaceAll("_", "-"));
    const variable = variableForKind(id, kind);
    update((current) => ({ ...current, variables: [...current.variables, variable] }));
    setSelectedVariableId(id);
  }

  function replaceVariable(variable: WorkshopVariable): void {
    update((current) => ({
      ...current,
      variables: current.variables.map((candidate) => candidate.id === variable.id ? variable : candidate),
    }));
  }

  function removeVariable(variableId: string): void {
    update((current) => ({
      ...current,
      variables: current.variables.filter((variable) => variable.id !== variableId),
      widgets: current.widgets.map((widget) => ({
        ...widget,
        inputs: withoutVariableBinding(widget.inputs, variableId),
        outputs: withoutVariableBinding(widget.outputs, variableId),
      })),
      events: current.events.filter((event) => !eventUsesVariable(event, variableId)),
    }));
    setSelectedVariableId(null);
  }

  function addWidget(manifest: WorkshopWidgetManifest): void {
    const addition = appendCanonicalWidget(module, manifest, selectedPageId);
    update(() => addition.module);
    setSelectedWidgetId(addition.widgetId);
  }

  function replaceWidget(widget: WorkshopWidgetInstance): void {
    update((current) => ({
      ...current,
      widgets: current.widgets.map((candidate) => candidate.id === widget.id ? widget : candidate),
    }));
  }

  function removeWidget(widgetId: string): void {
    update((current) => ({
      ...current,
      widgets: current.widgets.filter((widget) => widget.id !== widgetId),
      variables: current.variables.filter((variable) =>
        variable.definition.kind !== "widget_output" || variable.definition.widgetId !== widgetId
      ),
      events: current.events.filter((event) => event.trigger.kind !== "widget" || event.trigger.widgetId !== widgetId),
      layout: removeWidgetFromLayout(current.layout, widgetId),
    }));
    setSelectedWidgetId(null);
  }

  function addEvent(): string {
    const id = uniqueId(module.events.map((event) => event.id), "event");
    update((current) => ({
      ...current,
      events: [...current.events, { id, trigger: { kind: "module_load" }, effects: [{ kind: "refresh_data" }] }],
    }));
    return id;
  }

  function selectPanel(nextPanel: EditorPanel): void {
    if (nextPanel !== "layers") setSelectedWidgetId(null);
    if (nextPanel === "objects") {
      const selectedVariable = module.variables.find((variable) => variable.id === selectedVariableId);
      if (selectedVariable && selectedVariable.type.kind !== "object_set") setSelectedVariableId(null);
    }
    setPanel(nextPanel);
  }

  function selectPage(pageId: string): void {
    if (selectedPageId !== pageId) setSelectedWidgetId(null);
    setSelectedPageId(pageId);
  }

  const selectedVariable = module.variables.find((variable) => variable.id === selectedVariableId) ?? null;
  const selectedWidget = module.widgets.find((widget) => widget.id === selectedWidgetId) ?? null;

  useEffect(() => {
    if (!module.layout.pages.some((page) => page.id === selectedPageId)) {
      const nextPageId = module.settings.defaultPageId || module.layout.pages[0]?.id || "";
      setSelectedPageId(nextPageId);
      setSelectedWidgetId(null);
    }
  }, [module.layout.pages, module.settings.defaultPageId, selectedPageId]);
  const topbarStatus = status === "saving"
    ? "saving"
    : status === "publishing"
      ? "publishing"
      : status === "published"
        ? "published"
        : status === "error"
          ? "failed"
          : draftId
            ? "server"
            : "local";
  return <WorkshopCanonicalWorkspace
    actionTypes={props.data.actions?.actionTypes ?? []}
    appTitle={module.name}
    approval={approval}
    approvalRequired={approvalRequired}
    binding={binding}
    compilation={compilation}
    draftId={draftId}
    error={error}
    module={module}
    objectTypes={props.data.ontology?.objectTypes ?? []}
    panel={panel}
    previewMode={previewMode}
    publishValidation={publishValidation}
    publishedApps={publishedApps}
    records={records}
    saveStatus={topbarStatus}
    selectedPageId={selectedPageId}
    selectedVariable={selectedVariable}
    selectedVariableId={selectedVariableId}
    selectedWidget={selectedWidget}
    selectedWidgetId={selectedWidgetId}
    status={status}
    variablesById={variablesById}
    projectId={projectId}
    onAddEvent={addEvent}
    onAddVariable={addVariable}
    onAddWidget={addWidget}
    onChangeVariable={replaceVariable}
    onChangeWidget={replaceWidget}
    onCreateNew={createNew}
    onOpenRecord={openRecord}
    onPanelChange={selectPanel}
    onPublishDraft={() => void publish()}
    onRemoveVariable={removeVariable}
    onRemoveWidget={removeWidget}
    onRequestPublishApproval={() => void requestApproval()}
    onSaveDraft={() => void save()}
    onSelectPage={selectPage}
    onSelectPublishedApp={(app) => void selectPublishedApp(app)}
    onSelectVariable={setSelectedVariableId}
    onSelectWidget={setSelectedWidgetId}
    onShare={() => undefined}
    onTogglePreview={() => setPreviewMode((current) => !current)}
    onUpdate={update}
  />;
}

function blankModule(): WorkshopDraftPayload {
  return {
    schemaVersion: 1,
    id: "workshop-module",
    name: "Untitled Workshop module",
    description: "",
    variables: [],
    widgets: [],
    layout: { pages: [{ id: "main", title: "Main", externalId: "main", root: { id: "main:root", kind: "container", direction: "columns", children: [] } }], overlays: [] },
    events: [],
    settings: { defaultPageId: "main", routing: { enabled: true, preservePage: true }, stateSaving: { enabled: false, preservePage: true }, theme: "system" },
  };
}

function variableForKind(id: string, kind: WorkshopVariableType["kind"]): WorkshopVariable {
  if (kind === "object_set" || kind === "object_set_filter") return { id, name: id, type: { kind, objectTypeIds: [] }, definition: kind === "object_set" ? { kind: "ontology_object_set", objectTypeIds: [] } : { kind: "object_set_filter", objectTypeIds: [] } };
  if (kind === "array") return { id, name: id, type: { kind: "array", elementType: "string" }, definition: { kind: "static", value: [] } };
  if (kind === "struct") return { id, name: id, type: { kind: "struct", fields: [] }, definition: { kind: "static", value: {} } };
  if (kind === "time_series_set") return { id, name: id, type: { kind, objectTypeId: "", propertyId: "" }, definition: { kind: "static", value: [] } };
  return { id, name: id, type: { kind }, definition: { kind: "static", value: kind === "boolean" ? false : kind === "numeric" ? 0 : "" } };
}

function removeWidgetFromLayout(layout: WorkshopDraftPayload["layout"], widgetId: string): WorkshopDraftPayload["layout"] {
  return {
    ...layout,
    header: layout.header ? removeWidgetNode(layout.header, widgetId) ?? undefined : undefined,
    pages: layout.pages.map((page) => ({ ...page, root: removeWidgetNode(page.root, widgetId) ?? { id: `${page.id}:root`, kind: "container", direction: "columns", children: [] } })),
    overlays: layout.overlays.map((overlay) => ({ ...overlay, content: removeWidgetNode(overlay.content, widgetId) ?? { id: `${overlay.id}:root`, kind: "container", direction: "columns", children: [] } })),
  };
}

function removeWidgetNode(node: WorkshopLayoutNode, widgetId: string): WorkshopLayoutNode | null {
  if (node.kind === "widget") return node.widgetId === widgetId ? null : node;
  if (node.kind === "section") { const content = removeWidgetNode(node.content, widgetId); return content ? { ...node, content } : null; }
  if (node.kind === "container") return { ...node, children: node.children.flatMap((child) => { const next = removeWidgetNode(child, widgetId); return next ? [next] : []; }) };
  if (node.kind === "tabs") return { ...node, tabs: node.tabs.map((tab) => ({ ...tab, content: removeWidgetNode(tab.content, widgetId) ?? { id: `${tab.id}:root`, kind: "container", direction: "columns", children: [] } })) };
  const content = removeWidgetNode(node.content, widgetId);
  return content ? { ...node, content, ...(node.emptyContent ? { emptyContent: removeWidgetNode(node.emptyContent, widgetId) ?? undefined } : {}) } : null;
}

function withoutVariableBinding(bindings: WorkshopWidgetInstance["inputs"], variableId: string) {
  return Object.fromEntries(Object.entries(bindings).filter(([, binding]) => binding.variableId !== variableId));
}

function eventUsesVariable(event: WorkshopEventBinding, variableId: string): boolean {
  if (event.trigger.kind === "variable_change" && event.trigger.variableId === variableId) return true;
  return event.effects.some((effect) => JSON.stringify(effect).includes(`"${variableId}"`));
}

function move<T>(values: T[], from: number, to: number): T[] {
  const next = [...values];
  const [value] = next.splice(from, 1);
  if (value !== undefined) next.splice(to, 0, value);
  return next;
}

function uniqueId(existing: string[], prefix: string): string {
  const used = new Set(existing);
  if (!used.has(prefix)) return prefix;
  let index = 2;
  while (used.has(`${prefix}-${index}`)) index += 1;
  return `${prefix}-${index}`;
}

function message(cause: unknown, fallback: string): string {
  return cause instanceof Error ? cause.message : fallback;
}

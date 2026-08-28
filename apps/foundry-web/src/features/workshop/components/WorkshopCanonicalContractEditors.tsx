import {
  Button,
  Callout,
  Card,
  FormGroup,
  HTMLSelect,
  InputGroup,
  Menu,
  MenuItem,
  Switch,
  Tag,
  TextArea,
} from "@blueprintjs/core";
import {
  WORKSHOP_WIDGET_MANIFESTS,
  workshopWidgetPortAcceptsVariableType,
  type WorkshopDraftPayload,
  type WorkshopEventBinding,
  type WorkshopEventEffect,
  type WorkshopLayoutNode,
  type WorkshopVariable,
  type WorkshopWidgetInstance,
  type WorkshopWidgetManifest,
  type WorkshopWidgetManifestPort,
} from "#shared/workshop";
import { useI18n } from "../../../i18n/context";
import type { I18nApi } from "../../../i18n/core";
import {
  MACHINERY_RESOURCE_TYPE,
  machineryProcessOutputPortId,
  machineryRootProcessInputPortId,
} from "#shared/machinery";
import type { MachineryProcessDefinition } from "#shared/machinery";
import type { PlatformProjectResourceRecord } from "#shared/projects";
import type { ActionType } from "../../../shared/types";
import { useEffect, useState, type ReactNode } from "react";
import { loadAllProjectResources } from "../../../shared/projectResourcePagination";
import { loadMachineryDefinition } from "../../machinery/services/machineryResourceClient";
import { WorkshopMapConfigurationEditor } from "./configuration/WorkshopMapConfigurationEditor";
import { WorkshopCanonicalCoreWidgetConfiguration } from "./WorkshopCanonicalCoreWidgetConfiguration";
import { WorkshopMachinerySettingsEditor } from "./WorkshopMachinerySettingsEditor";
import { workshopVariableTypeLabel, workshopWidgetLabel } from "../workshopDisplayLabels";

export function WorkshopCanonicalWidgetsEditor({
  actionTypes,
  projectId,
  variables,
  widgets,
  selected,
  onAdd,
  onSelect,
  onChange,
  onRemove,
  onOpenDataPanel,
}: {
  actionTypes: ActionType[];
  projectId: string;
  variables: WorkshopVariable[];
  widgets: WorkshopWidgetInstance[];
  selected: WorkshopWidgetInstance | null;
  onAdd: (manifest: WorkshopWidgetManifest) => void;
  onSelect: (id: string) => void;
  onChange: (widget: WorkshopWidgetInstance) => void;
  onRemove: (id: string) => void;
  onOpenDataPanel?: () => void;
}) {
  const i18n = useI18n();
  const [machineryResources, setMachineryResources] = useState<PlatformProjectResourceRecord[]>([]);
  const [machineryDefinition, setMachineryDefinition] = useState<MachineryProcessDefinition | null>(null);
  const [machineryDefinitionResourceKey, setMachineryDefinitionResourceKey] = useState<string | null>(null);
  const [resourceError, setResourceError] = useState<string | null>(null);
  useEffect(() => {
    if (!projectId) return;
    const controller = new AbortController();
    void loadAllProjectResources({
      context: "Workshop Machinery resource picker",
      filters: { resourceType: MACHINERY_RESOURCE_TYPE },
      maxItems: 500,
      projectId,
      signal: controller.signal,
    }).then((resources) => {
      if (!controller.signal.aborted) setMachineryResources(resources);
    }).catch((cause: unknown) => {
      if (!controller.signal.aborted) setResourceError(errorMessage(cause));
    });
    return () => controller.abort();
  }, [projectId]);

  const manifest = selected
    ? WORKSHOP_WIDGET_MANIFESTS.find((candidate) => candidate.kind === selected.kind)
    : undefined;
  const inputPortCount = manifest?.inputs.length ?? 0;
  const outputPortCount = manifest?.outputs.length ?? 0;
  const selectedMachineryResourceId = selected?.kind === "machineryOverview"
    && typeof selected.configuration.machineryResourceId === "string"
    ? selected.configuration.machineryResourceId
    : "";
  useEffect(() => {
    if (!selectedMachineryResourceId) {
      setMachineryDefinition(null);
      setMachineryDefinitionResourceKey(null);
      setResourceError(null);
      return;
    }
    const resourceKey = `${projectId}\u0000${selectedMachineryResourceId}`;
    if (machineryDefinition && machineryDefinitionResourceKey === resourceKey) return;
    const controller = new AbortController();
    setMachineryDefinition(null);
    void loadMachineryDefinition(projectId, selectedMachineryResourceId, controller.signal)
      .then((definition) => {
        if (controller.signal.aborted) return;
        if (!definition) throw new Error(i18n.t("workshop.machineryDefinitionMissing"));
        setMachineryDefinition(definition);
        setMachineryDefinitionResourceKey(resourceKey);
        setResourceError(null);
      })
      .catch((cause: unknown) => {
        if (!controller.signal.aborted) {
          setMachineryDefinition(null);
          setMachineryDefinitionResourceKey(null);
          setResourceError(errorMessage(cause));
        }
      });
    return () => controller.abort();
  }, [machineryDefinition, machineryDefinitionResourceKey, projectId, selectedMachineryResourceId]);
  const bindPort = (
    direction: "inputs" | "outputs",
    portId: string,
    variableId: string,
  ) => {
    if (!selected) return;
    const bindings = { ...selected[direction] };
    if (variableId) bindings[portId] = { variableId };
    else delete bindings[portId];
    onChange({ ...selected, [direction]: bindings });
  };
  const configureMachinery = async (resourceId: string) => {
    if (!selected || selected.kind !== "machineryOverview") return;
    if (!resourceId) {
      setMachineryDefinition(null);
      setMachineryDefinitionResourceKey(null);
      setResourceError(null);
      onChange({ ...selected, inputs: {}, outputs: {}, configuration: {} });
      return;
    }
    const definition = await loadMachineryDefinition(projectId, resourceId);
    if (!definition) throw new Error(i18n.t("workshop.machineryDefinitionMissing"));
    setMachineryDefinition(definition);
    setMachineryDefinitionResourceKey(`${projectId}\u0000${resourceId}`);
    setResourceError(null);
    const rootProcessObjectIds = definition.containers
      .filter((container) => !container.parentContainerId)
      .map((container) => container.processObjectId);
    const nextVariables = [...variables];
    const inputs = Object.fromEntries(rootProcessObjectIds.flatMap((processObjectId) => {
      const processObject = definition.processObjects.find((candidate) => candidate.id === processObjectId);
      const portId = machineryRootProcessInputPortId(processObjectId);
      const existingVariableId = selected.inputs[portId]?.variableId;
      const variable = nextVariables.find((candidate) => candidate.id === existingVariableId)
        ?? nextVariables.find((candidate) => candidate.type.kind === "object_set"
          && processObject
          && candidate.type.objectTypeIds.includes(processObject.objectTypeId));
      return variable ? [[portId, { variableId: variable.id }] as const] : [];
    }));
    // Official Machinery outputs are optional per process. Preserve only
    // explicit, type-valid bindings; selecting a resource must not create
    // hidden output variables or expose subprocess data by default.
    const outputs = Object.fromEntries(definition.processObjects.flatMap((processObject) => {
      const outputId = machineryProcessOutputPortId(processObject.id);
      const existingVariableId = selected.outputs[outputId]?.variableId;
      const variable = nextVariables.find((candidate) => candidate.id === existingVariableId);
      return variable?.type.kind === "object_set"
        && variable.type.objectTypeIds.includes(processObject.objectTypeId)
        ? [[outputId, { variableId: variable.id }] as const]
        : [];
    }));
    onChange({
      ...selected,
      inputs,
      outputs,
      configuration: {
        machineryResourceId: resourceId,
        machineryRootProcessObjectIds: rootProcessObjectIds,
        machinerySettings: { ...definition.analysis, analysisPanel: "paths" },
      },
    });
  };

  return <div className="workshop-canonical__editor-grid">
    <Card className="workshop-canonical__list">
      <div className="workshop-canonical__section-heading">{i18n.t("workshop.widgetGraph")}</div>
      <HTMLSelect
        fill
        value=""
        onChange={(event) => {
          const candidate = WORKSHOP_WIDGET_MANIFESTS.find((item) => item.kind === event.target.value);
          if (candidate) onAdd(candidate);
        }}
      >
        <option value="" disabled>{i18n.t("workshop.addWidget")}</option>
        {WORKSHOP_WIDGET_MANIFESTS.map((candidate) => (
          <option key={candidate.kind} value={candidate.kind}>{candidate.displayName}</option>
        ))}
      </HTMLSelect>
      <Menu>{widgets.map((widget) => (
        <MenuItem
          active={selected?.id === widget.id}
          key={widget.id}
          label={workshopWidgetLabel(widget.kind, i18n)}
          text={widget.name}
          onClick={() => onSelect(widget.id)}
        />
      ))}</Menu>
    </Card>
    <Card>
      {selected && manifest ? <>
        <div className="workshop-canonical__section-heading">{i18n.t("workshop.widgetContract")}</div>
        <FormGroup label={i18n.t("workshop.displayName")}>
          <InputGroup value={selected.name} onChange={(event) => onChange({ ...selected, name: event.target.value })} />
        </FormGroup>
        {manifest.inputs.length ? <details
          key={`inputs:${selected.id}`}
          className="workshop-canonical__port-disclosure"
          open={inputPortCount <= 4}
        >
          <summary className="workshop-canonical__port-disclosure-summary">
            <span>{i18n.t("workshop.input")}</span>
            <Tag minimal>{manifest.inputs.length}</Tag>
          </summary>
          <div className="workshop-canonical__port-disclosure-body">
          {manifest.inputs.map((port) => (
          <PortBinding
            key={`input:${port.id}`}
            label={`${i18n.t("workshop.input")} · ${port.id}${portIsRequired(port) ? " *" : ""}`}
            port={port}
            value={selected.inputs[port.id]?.variableId ?? ""}
            variables={variables}
            onChange={(variableId) => bindPort("inputs", port.id, variableId)}
          />
        ))}
          </div>
        </details> : null}
        {manifest.outputs.length ? <details
          key={`outputs:${selected.id}`}
          className="workshop-canonical__port-disclosure"
          open={outputPortCount <= 4}
        >
          <summary className="workshop-canonical__port-disclosure-summary">
            <span>{i18n.t("workshop.output")}</span>
            <Tag minimal>{manifest.outputs.length}</Tag>
          </summary>
          <div className="workshop-canonical__port-disclosure-body">
          {manifest.outputs.map((port) => (
          <PortBinding
            key={`output:${port.id}`}
            label={`${i18n.t("workshop.output")} · ${port.id}${portIsRequired(port) ? " *" : ""}`}
            port={port}
            value={selected.outputs[port.id]?.variableId ?? ""}
            variables={variables}
            onChange={(variableId) => bindPort("outputs", port.id, variableId)}
          />
        ))}
          </div>
        </details> : null}
        {selected.kind === "machineryOverview" ? <>
          <FormGroup label={i18n.t("workshop.machineryResource")}>
            <HTMLSelect
              fill
              value={typeof selected.configuration.machineryResourceId === "string"
                ? selected.configuration.machineryResourceId
                : ""}
              onChange={(event) => void configureMachinery(event.target.value).catch(
                (cause: unknown) => setResourceError(errorMessage(cause)),
              )}
            >
              <option value="">{i18n.t("workshop.selectMachineryResource")}</option>
              {machineryResources.map((resource) => (
                <option key={resource.resourceId} value={resource.resourceId}>{resource.name}</option>
              ))}
            </HTMLSelect>
          </FormGroup>
          {resourceError ? <Callout intent="danger">{resourceError}</Callout> : null}
          {machineryDefinition ? <>
            <div className="workshop-canonical__section-heading">{i18n.t("workshop.rootProcessInputs")}</div>
            {machineryDefinition.containers
              .filter((container) => !container.parentContainerId)
              .map((container) => {
                const processObject = machineryDefinition.processObjects.find(
                  (candidate) => candidate.id === container.processObjectId,
                );
                if (!processObject) return null;
                const port = {
                  id: machineryRootProcessInputPortId(processObject.id),
                  acceptedTypes: ["object_set"] as const,
                  required: true,
                };
                return <PortBinding
                  key={`machinery-root-input:${port.id}`}
                  label={`${container.label} · ${processObject.label} ObjectSet ${i18n.t("workshop.input")} *`}
                  port={port}
                  value={selected.inputs[port.id]?.variableId ?? ""}
                  variables={variables}
                  onChange={(variableId) => bindPort("inputs", port.id, variableId)}
                />;
              })}
            <div className="workshop-canonical__section-heading">{i18n.t("workshop.processOutputs")}</div>
            {machineryDefinition.processObjects.map((processObject) => {
              const port = {
                id: machineryProcessOutputPortId(processObject.id),
                acceptedTypes: ["object_set"] as const,
              };
              return <PortBinding
                key={`machinery-process-output:${port.id}`}
                label={`${processObject.label} · ObjectSet ${i18n.t("workshop.output")}`}
                port={port}
                value={selected.outputs[port.id]?.variableId ?? ""}
                variables={variables}
                onChange={(variableId) => bindPort("outputs", port.id, variableId)}
              />;
            })}
            <Callout intent="primary">
              {i18n.t("machinery.widget.configureHelp")}
            </Callout>
          </> : selectedMachineryResourceId ? (
            <Callout intent="primary">{i18n.t("workshop.loadingMachineryGraph")}</Callout>
          ) : (
            <Callout intent="primary">{i18n.t("machinery.widget.configureHelp")}</Callout>
          )}
          <WorkshopCanonicalSettingsDisclosure
            key={`machinery-settings:${selected.id}`}
            label={i18n.t("machinery.inspector.viewSettings")}
          >
            <WorkshopMachinerySettingsEditor showHeading={false} widget={selected} onChange={onChange} />
          </WorkshopCanonicalSettingsDisclosure>
        </> : null}
        {selected.kind === "map" ? (
          <WorkshopMapConfigurationEditor
            actionTypes={actionTypes}
            projectId={projectId}
            variables={variables}
            widget={selected}
            onChange={onChange}
            onOpenDataPanel={onOpenDataPanel}
          />
        ) : null}
        <WorkshopCanonicalCoreWidgetConfiguration actionTypes={actionTypes} widget={selected} onChange={onChange} />
        <Button intent="danger" icon="trash" text={i18n.t("workshop.removeWidget")} onClick={() => onRemove(selected.id)} />
      </> : <Callout icon="info-sign" role="status">{i18n.t("workshop.noWidgetSelected")}</Callout>}
    </Card>
  </div>;
}

function WorkshopCanonicalSettingsDisclosure({ children, label }: {
  children: ReactNode;
  label: string;
}) {
  const [open, setOpen] = useState(false);
  return <details
    className="workshop-canonical__widget-settings-disclosure"
    onToggle={(event) => setOpen(event.currentTarget.open)}
    open={open}
  >
    <summary
      aria-expanded={open}
      className="workshop-canonical__widget-settings-summary"
      onKeyDown={(event) => {
        if (event.key !== "Enter" && event.key !== " ") return;
        event.preventDefault();
        setOpen((current) => !current);
      }}
    >
      <strong>{label}</strong>
    </summary>
    <div className="workshop-canonical__widget-settings-body">{children}</div>
  </details>;
}

function PortBinding({ label, port, value, variables, onChange }: {
  label: string;
  port: WorkshopWidgetManifestPort;
  value: string;
  variables: WorkshopVariable[];
  onChange: (variableId: string) => void;
}) {
  const i18n = useI18n();
  const candidates = variables.filter((variable) => workshopWidgetPortAcceptsVariableType(port, variable.type));
  return <FormGroup label={label}>
    <HTMLSelect fill value={value} onChange={(event) => onChange(event.target.value)}>
      <option value="">{i18n.t("workshop.none")}</option>
      {candidates.map((variable) => (
        <option key={variable.id} value={variable.id}>{variable.name} · {workshopVariableTypeLabel(variable.type.kind, i18n)}</option>
      ))}
    </HTMLSelect>
  </FormGroup>;
}

function portIsRequired(port: WorkshopWidgetManifestPort): boolean {
  return port.required === true;
}

export function WorkshopCanonicalLayoutEditor({ module, onChange, onDefaultPageChange, onSelectPage, selectedPageId }: {
  module: WorkshopDraftPayload;
  onChange: (layout: WorkshopDraftPayload["layout"]) => void;
  onDefaultPageChange: (pageId: string) => void;
  onSelectPage: (pageId: string) => void;
  selectedPageId: string;
}) {
  const i18n = useI18n();
  const addPage = () => {
    const id = nextUniqueId(module.layout.pages.map((page) => page.id), "page");
    onChange({
      ...module.layout,
      pages: [...module.layout.pages, {
        id,
        title: i18n.t("workshop.pageNumber", { number: module.layout.pages.length + 1 }),
        externalId: id,
        root: { id: `${id}:root`, kind: "container", direction: "columns", children: [] },
      }],
    });
    onSelectPage(id);
  };

  const removePage = (pageId: string) => {
    if (module.layout.pages.length <= 1) return;
    const pages = module.layout.pages.filter((page) => page.id !== pageId);
    onChange({ ...module.layout, pages });
    if (module.settings.defaultPageId === pageId) onDefaultPageChange(pages[0]!.id);
    if (selectedPageId === pageId) onSelectPage(pages[0]!.id);
  };

  const movePage = (pageId: string, offset: -1 | 1) => {
    const index = module.layout.pages.findIndex((page) => page.id === pageId);
    const targetIndex = index + offset;
    if (index < 0 || targetIndex < 0 || targetIndex >= module.layout.pages.length) return;
    onChange({ ...module.layout, pages: move(module.layout.pages, index, targetIndex) });
  };

  const selectedPageIndex = Math.max(
    0,
    module.layout.pages.findIndex((page) => page.id === selectedPageId),
  );
  const selectedPage = module.layout.pages[selectedPageIndex];

  if (!selectedPage) {
    return <Card><Callout icon="page-layout">{i18n.t("workshop.noPages")}</Callout></Card>;
  }

  return <Card>
    <div className="workshop-canonical__section-heading">{i18n.t("workshop.pagesAndLayoutTree")}</div>
    <Button icon="add" text={i18n.t("workshop.addPage")} onClick={addPage} />
    <Card className="workshop-canonical__layout-page is-selected" compact>
      <div className="workshop-canonical__layout-page-actions">
        <Tag intent={selectedPage.id === module.settings.defaultPageId ? "primary" : "none"}>{selectedPage.id === module.settings.defaultPageId ? i18n.t("workshop.default") : i18n.t("workshop.pageNumber", { number: selectedPageIndex + 1 })}</Tag>
        <Button aria-label={i18n.t("workshop.movePageUp")} disabled={selectedPageIndex === 0} icon="arrow-up" minimal title={i18n.t("workshop.movePageUp")} onClick={() => movePage(selectedPage.id, -1)} />
        <Button aria-label={i18n.t("workshop.movePageDown")} disabled={selectedPageIndex === module.layout.pages.length - 1} icon="arrow-down" minimal title={i18n.t("workshop.movePageDown")} onClick={() => movePage(selectedPage.id, 1)} />
        <Button aria-label={i18n.t("workshop.removePage")} disabled={module.layout.pages.length <= 1} icon="trash" intent="danger" minimal title={i18n.t("workshop.removePage")} onClick={() => removePage(selectedPage.id)} />
      </div>
      <FormGroup label={i18n.t("workshop.pageTitle")}>
        <InputGroup value={selectedPage.title} onChange={(event) => onChange({
          ...module.layout,
          pages: module.layout.pages.map((candidate) => candidate.id === selectedPage.id
            ? { ...candidate, title: event.target.value }
            : candidate),
        })} />
      </FormGroup>
      <FormGroup label={i18n.t("workshop.externalId")}>
        <InputGroup value={selectedPage.externalId ?? ""} onChange={(event) => onChange({
          ...module.layout,
          pages: module.layout.pages.map((candidate) => candidate.id === selectedPage.id
            ? { ...candidate, externalId: event.target.value || undefined }
            : candidate),
        })} />
      </FormGroup>
      {selectedPage.root.kind === "container" ? <FormGroup label={i18n.t("workshop.rootLayout")}>
        <HTMLSelect fill value={selectedPage.root.direction} onChange={(event) => onChange({
          ...module.layout,
          pages: module.layout.pages.map((candidate) => candidate.id === selectedPage.id
            ? { ...candidate, root: { ...selectedPage.root, direction: event.target.value as typeof selectedPage.root.direction } }
            : candidate),
        })}>
          <option value="columns">{i18n.t("workshop.columns")}</option>
          <option value="rows">{i18n.t("workshop.rows")}</option>
          <option value="flow">{i18n.t("workshop.flow")}</option>
          <option value="toolbar">{i18n.t("workshop.toolbar")}</option>
        </HTMLSelect>
      </FormGroup> : null}
      <div className="workshop-canonical__layout-widget-tags">{layoutWidgetIds(selectedPage.root).map((widgetId) => <Tag key={widgetId}>{widgetId}</Tag>)}</div>
    </Card>
  </Card>;
}

export function WorkshopCanonicalEventsEditor({ events, onAdd, onChange, overlays, pages, selectedEventId, showAddAction = true, variables, widgets }: {
  events: WorkshopEventBinding[];
  onAdd: () => void;
  onChange: (events: WorkshopEventBinding[]) => void;
  overlays: ReadonlyArray<{ id: string; title?: string }>;
  pages: ReadonlyArray<{ id: string; title: string }>;
  selectedEventId?: string | null;
  showAddAction?: boolean;
  variables: WorkshopVariable[];
  widgets: WorkshopWidgetInstance[];
}) {
  const i18n = useI18n();
  const selectedEvent = selectedEventId
    ? events.find((event) => event.id === selectedEventId)
    : events[0];
  const visibleEvents = selectedEvent ? [selectedEvent] : [];
  const updateEvent = (eventId: string, updater: (event: WorkshopEventBinding) => WorkshopEventBinding) => {
    onChange(events.map((event) => event.id === eventId ? updater(event) : event));
  };
  const updateEffect = (eventId: string, effectIndex: number, effect: WorkshopEventEffect) => {
    updateEvent(eventId, (event) => ({
      ...event,
      effects: event.effects.map((candidate, index) => index === effectIndex ? effect : candidate),
    }));
  };
  const addEffect = (eventId: string, kind: WorkshopEventEffect["kind"]) => {
    updateEvent(eventId, (event) => ({
      ...event,
      effects: [...event.effects, defaultWorkshopEventEffect(kind, { overlays, pages, variables })],
    }));
  };
  return <Card>
    <div className="workshop-canonical__section-heading">{i18n.t("workshop.eventGraph")}</div>
    {showAddAction ? <Button icon="add" text={i18n.t("workshop.addEvent")} onClick={onAdd} /> : null}
    {visibleEvents.map((event) => {
      const eventIndex = events.findIndex((candidate) => candidate.id === event.id);
      return <Card data-event-id={event.id} key={event.id} className="workshop-canonical__event" compact>
      <div><strong>{event.id}</strong> <Tag>{eventTriggerLabel(event.trigger.kind, i18n)}</Tag></div>
      <FormGroup label={i18n.t("workshop.eventTrigger")}>
        <HTMLSelect
          fill
          value={event.trigger.kind}
          onChange={(change) => updateEvent(event.id, (current) => {
            if (change.target.value === "module_load") {
              return { ...current, trigger: { kind: "module_load" } };
            }
            if (change.target.value === "widget") {
              const currentTrigger = current.trigger;
              const widget = currentTrigger.kind === "widget"
                ? widgets.find((candidate) => candidate.id === currentTrigger.widgetId)
                : widgets[0];
              const manifest = widget
                ? WORKSHOP_WIDGET_MANIFESTS.find((candidate) => candidate.kind === widget.kind)
                : undefined;
              return {
                ...current,
                trigger: {
                  kind: "widget",
                  widgetId: widget?.id ?? "",
                  eventId: currentTrigger.kind === "widget"
                    ? currentTrigger.eventId
                    : manifest?.events[0] ?? "selection_change"
                }
              };
            }
            if (change.target.value === "variable_change") {
              const currentTrigger = current.trigger;
              return {
                ...current,
                trigger: {
                  kind: "variable_change",
                  variableId: currentTrigger.kind === "variable_change"
                    ? currentTrigger.variableId
                    : variables[0]?.id ?? ""
                }
              };
            }
            const currentTrigger = current.trigger;
            return {
              ...current,
              trigger: {
                kind: "overlay_close",
                overlayId: currentTrigger.kind === "overlay_close"
                  ? currentTrigger.overlayId
                  : overlays[0]?.id ?? ""
              }
            };
          })}
        >
          <option value="module_load">{i18n.t("workshop.eventModuleLoad")}</option>
          <option disabled={!widgets.length} value="widget">{i18n.t("workshop.eventWidget")}</option>
          <option value="variable_change">{i18n.t("workshop.eventVariableChange")}</option>
          <option value="overlay_close">{i18n.t("workshop.eventOverlayClose")}</option>
        </HTMLSelect>
      </FormGroup>
      {event.trigger.kind === "widget" ? <>
        <FormGroup label={i18n.t("workshop.eventWidgetLabel")}>
          <HTMLSelect
            fill
            value={event.trigger.widgetId}
            onChange={(change) => updateEvent(event.id, (current) => {
              if (current.trigger.kind !== "widget") return current;
              const widget = widgets.find((candidate) => candidate.id === change.target.value);
              const manifest = widget
                ? WORKSHOP_WIDGET_MANIFESTS.find((candidate) => candidate.kind === widget.kind)
                : undefined;
              const manifestEvents: readonly string[] = manifest?.events ?? [];
              return {
                ...current,
                trigger: {
                  ...current.trigger,
                  widgetId: change.target.value,
                  eventId: manifestEvents.includes(current.trigger.eventId)
                    ? current.trigger.eventId
                    : manifestEvents[0] ?? "selection_change"
                }
              };
            })}
          >
            {widgets.map((widget) => <option key={widget.id} value={widget.id}>{widget.name}</option>)}
          </HTMLSelect>
        </FormGroup>
        <FormGroup label={i18n.t("workshop.eventWidgetEvent")}>
          <HTMLSelect
            fill
            value={event.trigger.eventId}
            onChange={(change) => updateEvent(event.id, (current) => current.trigger.kind === "widget"
              ? { ...current, trigger: { ...current.trigger, eventId: change.target.value } }
              : current)}
          >
            {workshopWidgetEventIds(event.trigger.kind === "widget" ? event.trigger.widgetId : "", widgets).map((eventId) => (
              <option key={eventId} value={eventId}>{eventId}</option>
            ))}
          </HTMLSelect>
        </FormGroup>
      </> : null}
      {event.trigger.kind === "variable_change" ? (
        <FormGroup label={i18n.t("workshop.eventVariable")}>
          <HTMLSelect
            fill
            value={event.trigger.variableId}
            onChange={(change) => updateEvent(event.id, (current) => current.trigger.kind === "variable_change"
              ? { ...current, trigger: { ...current.trigger, variableId: change.target.value } }
              : current)}
          >
            {variables.map((variable) => <option key={variable.id} value={variable.id}>{variable.name}</option>)}
          </HTMLSelect>
        </FormGroup>
      ) : null}
      {event.trigger.kind === "overlay_close" ? (
        <FormGroup label={i18n.t("workshop.eventOverlay")}>
          <HTMLSelect
            fill
            value={event.trigger.overlayId}
            onChange={(change) => updateEvent(event.id, (current) => current.trigger.kind === "overlay_close"
              ? { ...current, trigger: { ...current.trigger, overlayId: change.target.value } }
              : current)}
          >
            {overlays.map((overlay) => <option key={overlay.id} value={overlay.id}>{overlay.title ?? overlay.id}</option>)}
          </HTMLSelect>
        </FormGroup>
      ) : null}
      <div className="workshop-canonical__event-effects">
        <div className="workshop-canonical__event-effects-heading">
          <strong>{i18n.t("workshop.eventEffects")}</strong>
          <HTMLSelect value="" onChange={(change) => {
            const kind = change.target.value as WorkshopEventEffect["kind"];
            if (kind) addEffect(event.id, kind);
          }}>
            <option value="">{i18n.t("workshop.addEffect")}</option>
            {WORKSHOP_EVENT_EFFECT_KINDS.map((kind) => <option key={kind} value={kind}>{eventEffectLabel(kind, i18n)}</option>)}
          </HTMLSelect>
        </div>
        {event.effects.length ? event.effects.map((effect, effectIndex) => (
          <WorkshopCanonicalEventEffectEditor
            effect={effect}
            key={`${event.id}:${effect.kind}:${effectIndex}`}
            overlays={overlays}
            pages={pages}
            variables={variables}
            defaultOpen={effectIndex === 0}
            onChange={(nextEffect) => updateEffect(event.id, effectIndex, nextEffect)}
            onMoveDown={effectIndex < event.effects.length - 1 ? () => updateEvent(event.id, (current) => ({ ...current, effects: move(current.effects, effectIndex, effectIndex + 1) })) : undefined}
            onMoveUp={effectIndex > 0 ? () => updateEvent(event.id, (current) => ({ ...current, effects: move(current.effects, effectIndex, effectIndex - 1) })) : undefined}
            onRemove={() => updateEvent(event.id, (current) => ({ ...current, effects: current.effects.filter((_, index) => index !== effectIndex) }))}
          />
        )) : <Callout icon="flows">{i18n.t("workshop.eventNoEffects")}</Callout>}
      </div>
      <Button aria-label={i18n.t("workshop.removeEvent")} minimal intent="danger" icon="trash" title={i18n.t("workshop.removeEvent")} onClick={() => onChange(events.filter((candidate) => candidate.id !== event.id))} />
      {eventIndex > 0 ? <Button aria-label={i18n.t("workshop.moveEventUp")} minimal icon="arrow-up" title={i18n.t("workshop.moveEventUp")} onClick={() => onChange(move(events, eventIndex, eventIndex - 1))} /> : null}
    </Card>;
    })}
  </Card>;
}

const WORKSHOP_EVENT_EFFECT_KINDS = [
  "set_variable",
  "reset_variable",
  "recompute_variable",
  "navigate_page",
  "set_overlay_visibility",
  "refresh_data",
  "execute_action",
  "open_resource",
  "open_workshop_module",
] as const satisfies readonly WorkshopEventEffect["kind"][];

function WorkshopCanonicalEventEffectEditor({ defaultOpen = false, effect, onChange, onMoveDown, onMoveUp, onRemove, overlays, pages, variables }: {
  defaultOpen?: boolean;
  effect: WorkshopEventEffect;
  onChange: (effect: WorkshopEventEffect) => void;
  onMoveDown?: () => void;
  onMoveUp?: () => void;
  onRemove: () => void;
  overlays: ReadonlyArray<{ id: string; title?: string }>;
  pages: ReadonlyArray<{ id: string; title: string }>;
  variables: WorkshopVariable[];
}) {
  const i18n = useI18n();
  const [open, setOpen] = useState(defaultOpen);
  return <details
    className="workshop-canonical__event-effect-disclosure"
    onToggle={(event) => setOpen(event.currentTarget.open)}
    open={open}
  >
    <summary
      aria-expanded={open}
      className="workshop-canonical__event-effect-summary"
      onKeyDown={(event) => {
        if (event.key !== "Enter" && event.key !== " ") return;
        event.preventDefault();
        setOpen((current) => !current);
      }}
    >
      <strong>{eventEffectLabel(effect.kind, i18n)}</strong>
    </summary>
    <Card className="workshop-canonical__event-effect" compact>
      <div className="workshop-canonical__event-effect-header">
        <HTMLSelect value={effect.kind} onChange={(change) => onChange(defaultWorkshopEventEffect(
          change.target.value as WorkshopEventEffect["kind"],
          { overlays, pages, variables },
        ))}>
          {WORKSHOP_EVENT_EFFECT_KINDS.map((kind) => <option key={kind} value={kind}>{eventEffectLabel(kind, i18n)}</option>)}
        </HTMLSelect>
        <div>
          <Button aria-label={i18n.t("workshop.moveEffectUp")} disabled={!onMoveUp} icon="arrow-up" minimal title={i18n.t("workshop.moveEffectUp")} onClick={onMoveUp} />
          <Button aria-label={i18n.t("workshop.moveEffectDown")} disabled={!onMoveDown} icon="arrow-down" minimal title={i18n.t("workshop.moveEffectDown")} onClick={onMoveDown} />
          <Button aria-label={i18n.t("workshop.removeEffect")} icon="trash" intent="danger" minimal title={i18n.t("workshop.removeEffect")} onClick={onRemove} />
        </div>
      </div>
      {effect.kind === "set_variable" ? <>
       <VariableSelect label={i18n.t("workshop.targetVariable")} value={effect.targetVariableId} variables={variables} onChange={(targetVariableId) => onChange({ ...effect, targetVariableId })} />
       <VariableSelect allowEmpty emptyLabel={i18n.t("workshop.useLiteralValue")} label={i18n.t("workshop.sourceVariable")} value={effect.sourceVariableId ?? ""} variables={variables} onChange={(sourceVariableId) => onChange({ ...effect, sourceVariableId: sourceVariableId || undefined })} />
       {!effect.sourceVariableId ? <FormGroup label={i18n.t("workshop.literalValueJson")}>
        <CanonicalEventJsonEditor value={effect.value} onChange={(value) => onChange({ ...effect, value })} />
      </FormGroup> : null}
    </> : null}
    {effect.kind === "reset_variable" || effect.kind === "recompute_variable" ? (
       <VariableSelect label={i18n.t("workshop.eventVariable")} value={effect.variableId} variables={variables} onChange={(variableId) => onChange({ ...effect, variableId })} />
    ) : null}
    {effect.kind === "navigate_page" ? <FormGroup label={i18n.t("workshop.page")}>
      <HTMLSelect fill value={effect.pageId} onChange={(change) => onChange({ ...effect, pageId: change.target.value })}>
        {pages.map((page) => <option key={page.id} value={page.id}>{page.title}</option>)}
      </HTMLSelect>
    </FormGroup> : null}
    {effect.kind === "set_overlay_visibility" ? <>
       <FormGroup label={i18n.t("workshop.eventOverlay")}><HTMLSelect fill value={effect.overlayId} onChange={(change) => onChange({ ...effect, overlayId: change.target.value })}>
        {overlays.map((overlay) => <option key={overlay.id} value={overlay.id}>{overlay.title ?? overlay.id}</option>)}
      </HTMLSelect></FormGroup>
       <Switch checked={effect.visible} label={effect.visible ? i18n.t("workshop.showOverlay") : i18n.t("workshop.hideOverlay")} onChange={(change) => onChange({ ...effect, visible: change.currentTarget.checked })} />
    </> : null}
    {effect.kind === "refresh_data" ? <Callout icon="refresh">{i18n.t("workshop.refreshDataHelp")}</Callout> : null}
    {effect.kind === "execute_action" ? <>
       <FormGroup label={i18n.t("workshop.actionTypeId")}><InputGroup value={effect.actionTypeId} onChange={(change) => onChange({ ...effect, actionTypeId: change.target.value })} /></FormGroup>
       <FormGroup label={i18n.t("workshop.parameterBindingsJson")} helperText={i18n.t("workshop.parameterBindingsHelp")}>
        <CanonicalEventJsonEditor stringRecord value={effect.parameterBindings} onChange={(parameterBindings) => onChange({ ...effect, parameterBindings: normalizeStringRecord(parameterBindings) })} />
      </FormGroup>
    </> : null}
    {effect.kind === "open_resource" ? <>
       <FormGroup label={i18n.t("workshop.resourceType")}><InputGroup value={effect.resourceType} onChange={(change) => onChange({ ...effect, resourceType: change.target.value })} /></FormGroup>
       <FormGroup label={i18n.t("workshop.literalResourceId")}><InputGroup value={effect.resourceId ?? ""} onChange={(change) => onChange({ ...effect, resourceId: change.target.value || undefined })} /></FormGroup>
       <VariableSelect allowEmpty emptyLabel={i18n.t("workshop.none")} label={i18n.t("workshop.resourceIdVariable")} value={effect.resourceIdVariableId ?? ""} variables={variables} onChange={(resourceIdVariableId) => onChange({ ...effect, resourceIdVariableId: resourceIdVariableId || undefined })} />
    </> : null}
      {effect.kind === "open_workshop_module" ? <>
       <FormGroup label={i18n.t("workshop.workshopModuleId")}><InputGroup value={effect.moduleId} onChange={(change) => onChange({ ...effect, moduleId: change.target.value })} /></FormGroup>
       <FormGroup label={i18n.t("workshop.variableMappingsJson")} helperText={i18n.t("workshop.variableMappingsHelp")}>
        <CanonicalEventJsonEditor stringRecord value={effect.variableMappings} onChange={(variableMappings) => onChange({ ...effect, variableMappings: normalizeStringRecord(variableMappings) })} />
      </FormGroup>
      </> : null}
    </Card>
  </details>;
}

function VariableSelect({ allowEmpty = false, emptyLabel = "Unbound", label, onChange, value, variables }: {
  allowEmpty?: boolean;
  emptyLabel?: string;
  label: string;
  onChange: (variableId: string) => void;
  value: string;
  variables: WorkshopVariable[];
}) {
  const i18n = useI18n();
  return <FormGroup label={label}><HTMLSelect fill value={value} onChange={(change) => onChange(change.target.value)}>
    {allowEmpty ? <option value="">{emptyLabel}</option> : null}
    {variables.map((variable) => <option key={variable.id} value={variable.id}>{variable.name} · {workshopVariableTypeLabel(variable.type.kind, i18n)}</option>)}
  </HTMLSelect></FormGroup>;
}

function CanonicalEventJsonEditor({ onChange, stringRecord = false, value }: {
  onChange: (value: unknown) => void;
  stringRecord?: boolean;
  value: unknown;
}) {
  const i18n = useI18n();
  const [text, setText] = useState(() => formatJson(value));
  const [invalid, setInvalid] = useState(false);
  useEffect(() => {
    setText(formatJson(value));
    setInvalid(false);
  }, [value]);
  return <>
    <TextArea fill intent={invalid ? "danger" : "none"} rows={4} value={text} onChange={(change) => setText(change.target.value)} onBlur={() => {
      try {
        const parsed: unknown = JSON.parse(text);
        if (stringRecord && (parsed == null || typeof parsed !== "object" || Array.isArray(parsed))) throw new Error("Expected an object");
        onChange(parsed);
        setInvalid(false);
      } catch {
        setInvalid(true);
      }
    }} />
     {invalid ? <small className="workshop-canonical__json-error">{stringRecord ? i18n.t("workshop.enterValidJsonObject") : i18n.t("workshop.enterValidJson")}</small> : null}
  </>;
}

function defaultWorkshopEventEffect(kind: WorkshopEventEffect["kind"], context: {
  overlays: ReadonlyArray<{ id: string }>;
  pages: ReadonlyArray<{ id: string }>;
  variables: ReadonlyArray<{ id: string }>;
}): WorkshopEventEffect {
  const variableId = context.variables[0]?.id ?? "";
  if (kind === "set_variable") return { kind, targetVariableId: variableId, value: null };
  if (kind === "reset_variable" || kind === "recompute_variable") return { kind, variableId };
  if (kind === "navigate_page") return { kind, pageId: context.pages[0]?.id ?? "" };
  if (kind === "set_overlay_visibility") return { kind, overlayId: context.overlays[0]?.id ?? "", visible: true };
  if (kind === "refresh_data") return { kind };
  if (kind === "execute_action") return { kind, actionTypeId: "", parameterBindings: {} };
  if (kind === "open_resource") return { kind, resourceType: "", resourceId: "" };
  return { kind: "open_workshop_module", moduleId: "", variableMappings: {} };
}

function eventTriggerLabel(kind: WorkshopEventBinding["trigger"]["kind"], i18n: I18nApi): string {
  if (kind === "module_load") return i18n.t("workshop.eventModuleLoad");
  if (kind === "widget") return i18n.t("workshop.eventWidget");
  if (kind === "variable_change") return i18n.t("workshop.eventVariableChange");
  return i18n.t("workshop.eventOverlayClose");
}

function eventEffectLabel(kind: WorkshopEventEffect["kind"], i18n: I18nApi): string {
  if (kind === "set_variable") return i18n.t("workshop.effectSetVariable");
  if (kind === "reset_variable") return i18n.t("workshop.effectResetVariable");
  if (kind === "recompute_variable") return i18n.t("workshop.effectRecomputeVariable");
  if (kind === "navigate_page") return i18n.t("workshop.effectNavigatePage");
  if (kind === "set_overlay_visibility") return i18n.t("workshop.effectSetOverlayVisibility");
  if (kind === "refresh_data") return i18n.t("workshop.effectRefreshData");
  if (kind === "execute_action") return i18n.t("workshop.effectExecuteAction");
  if (kind === "open_resource") return i18n.t("workshop.effectOpenResource");
  return i18n.t("workshop.effectOpenWorkshopModule");
}

function normalizeStringRecord(value: unknown): Record<string, string> {
  if (value == null || typeof value !== "object" || Array.isArray(value)) return {};
  return Object.fromEntries(Object.entries(value).map(([key, entry]) => [key, String(entry)]));
}

function formatJson(value: unknown): string {
  try {
    return JSON.stringify(value ?? null, null, 2);
  } catch {
    return "null";
  }
}

function workshopWidgetEventIds(widgetId: string, widgets: WorkshopWidgetInstance[]): readonly string[] {
  const widget = widgets.find((candidate) => candidate.id === widgetId);
  if (!widget) return [];
  return WORKSHOP_WIDGET_MANIFESTS.find((candidate) => candidate.kind === widget.kind)?.events ?? [];
}

function layoutWidgetIds(node: WorkshopLayoutNode): string[] {
  if (node.kind === "widget") return [node.widgetId];
  if (node.kind === "section") return layoutWidgetIds(node.content);
  if (node.kind === "container") return node.children.flatMap(layoutWidgetIds);
  if (node.kind === "tabs") return node.tabs.flatMap((tab) => layoutWidgetIds(tab.content));
  return [
    ...layoutWidgetIds(node.content),
    ...(node.emptyContent ? layoutWidgetIds(node.emptyContent) : []),
  ];
}

function move<T>(values: T[], from: number, to: number): T[] {
  const next = [...values];
  const [value] = next.splice(from, 1);
  if (value !== undefined) next.splice(to, 0, value);
  return next;
}

function nextUniqueId(existing: readonly string[], prefix: string): string {
  const normalized = prefix.trim().replace(/[^a-zA-Z0-9_-]+/g, "-") || "item";
  if (!existing.includes(normalized)) return normalized;
  let suffix = 2;
  while (existing.includes(`${normalized}-${suffix}`)) suffix += 1;
  return `${normalized}-${suffix}`;
}

function errorMessage(cause: unknown): string {
  return cause instanceof Error ? cause.message : String(cause);
}

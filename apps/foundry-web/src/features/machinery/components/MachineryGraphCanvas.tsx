import { Button, Icon, Menu, MenuItem, Popover } from "@blueprintjs/core";
import type {
  MachineryGraphSelection,
  MachineryMetricView,
  MachineryProcessContainer,
  MachineryProcessDefinition,
  MachineryPosition,
  MachineryProcessLogEvent,
  MachineryProcessObservation,
  MachineryRuntimeAnalysisResponse,
} from "#shared/machinery";
import {
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type PointerEvent as ReactPointerEvent,
} from "react";
import { useI18n } from "../../../i18n/context";
import {
  formatMachineryMetricValue,
  machineryMetricConditionalColor,
  machineryStateMetricMatrix,
  machineryTransitionFrequency,
  machineryTransitionMetric,
} from "../domain/MachineryAnalysisModel";
import {
  machineryStateById,
  translateMachineryContainer,
  type MachineryMiningOverlay,
} from "../domain/MachineryProcessModel";
import { MACHINERY_ELEMENT_ICONS } from "./machineryIconography";
import { machineryMetricViewLabel } from "./machineryMetricViewLabel";

export function MachineryGraphCanvas({
  definition: authoredDefinition,
  deviationMining,
  events,
  highlightedPathStates = [],
  mining,
  mode,
  onAddRootProcess,
  onAddStateToContainer,
  onAddSubprocessToContainer,
  onAddTransitionToContainer,
  onConfigureContainer,
  onFocusContainer,
  onMoveContainer,
  onMoveState,
  onMoveTransition,
  onSelect,
  onToggleMetricPin,
  pinnedMetricKeys = [],
  processObservations = [],
  runtimeAnalysis,
  selection,
  showMetricCards = true,
  zoom = 1,
}: {
  definition: MachineryProcessDefinition;
  deviationMining?: MachineryMiningOverlay;
  events: readonly MachineryProcessLogEvent[];
  highlightedPathStates?: readonly string[];
  mining: MachineryMiningOverlay;
  mode: "design" | "mine" | "analyze" | "monitor";
  onAddRootProcess?: () => void;
  onAddStateToContainer?: (containerId: string) => void;
  onAddSubprocessToContainer?: (containerId: string) => void;
  onAddTransitionToContainer?: (
    containerId: string,
    kind: "action" | "automation",
  ) => void;
  onConfigureContainer?: (containerId: string) => void;
  onFocusContainer?: (containerId: string) => void;
  onMoveContainer?: (containerId: string, delta: MachineryPosition) => void;
  onMoveState: (stateId: string, position: MachineryPosition) => void;
  onMoveTransition?: (transitionId: string, position: MachineryPosition) => void;
  onSelect: (selection: MachineryGraphSelection) => void;
  onToggleMetricPin?: (stateId: string, metricViewId: string) => void;
  pinnedMetricKeys?: readonly string[];
  processObservations?: readonly MachineryProcessObservation[];
  runtimeAnalysis?: MachineryRuntimeAnalysisResponse;
  selection: MachineryGraphSelection;
  showMetricCards?: boolean;
  /** CSS scale applied by MachineryGraphViewport to the graph canvas. */
  zoom?: number;
}) {
  const i18n = useI18n();
  const elementDragRef = useRef<{
    clientX: number;
    clientY: number;
    id: string;
    kind: "container" | "state" | "transition";
    moved: boolean;
    pointerId: number;
    preview?: MachineryElementDragPreview;
  } | null>(null);
  const [draggingElement, setDraggingElement] = useState<string | null>(null);
  const [dragPreview, setDragPreview] = useState<MachineryElementDragPreview | null>(null);
  const definition = machineryDragPreviewDefinition(authoredDefinition, dragPreview);
  const graphDimensions = machineryGraphDimensions(definition);
  const stateById = new Map(definition.states.map((state) => [state.id, state]));
  const processObjectByContainer = new Map(
    definition.containers.map((container) => [container.id, container.processObjectId]),
  );
  const stateByValue = new Map(definition.states.flatMap((state) => {
    const processObjectId = processObjectByContainer.get(state.containerId);
    return processObjectId
      ? [[scopedStateKey(processObjectId, state.value), state] as const]
      : [];
  }));
  const minedStateById = new Map(mining.states.map((state) => [state.id, state]));
  const activeMetricView = definition.analysis.metricViews.find(
    (view) => view.id === definition.analysis.activeMetricViewId,
  );
  const stateMetricMatrix = runtimeAnalysis
    ? runtimeStateMetricMatrix(definition, runtimeAnalysis)
    : machineryStateMetricMatrix(definition, events, processObservations);
  const transitionFrequencies = new Map(
    definition.transitions.map((transition) => [
      transition.id,
      runtimeAnalysis
        ? runtimeTransitionMetric(definition, runtimeAnalysis, transition.id, "transition-count") ?? 0
        : machineryTransitionFrequency(definition, events, transition.id),
    ]),
  );
  const maximumTransitionFrequency = Math.max(1, ...transitionFrequencies.values());
  const highlightedStateValues = new Set(highlightedPathStates);
  const highlightedTransitionPairs = new Set(
    highlightedPathStates.slice(0, -1).map(
      (state, index) => `${state}\u0000${highlightedPathStates[index + 1] ?? ""}`,
    ),
  );
  const discoveredTransitions = mode === "mine"
    ? mining.transitions.filter((transition) => transition.status === "discovered")
    : [];
  const showDeviationOverlay = (mode === "analyze" || mode === "monitor")
    && definition.analysis.showDeviations;
  const deviationStates = showDeviationOverlay
    ? deviationMining?.states.filter((state) => state.status === "discovered") ?? []
    : [];
  const deviationTransitions = showDeviationOverlay
    ? deviationMining?.transitions.filter((transition) => transition.status === "discovered") ?? []
    : [];
  const deviationPositions = new Map(
    deviationStates.map((state, index) => [
      scopedStateKey(state.processObjectId, state.value),
      { x: 1030 + (index % 2) * 210, y: 310 + Math.floor(index / 2) * 118 },
    ]),
  );
  const positionByValue = new Map<string, MachineryPosition>([
    ...definition.states.flatMap((state) => {
      const processObjectId = processObjectByContainer.get(state.containerId);
      return processObjectId
        ? [[scopedStateKey(processObjectId, state.value), state.position] as const]
        : [];
    }),
    ...deviationPositions,
  ]);

  function startElementDrag(
    event: ReactPointerEvent<HTMLElement>,
    kind: "container" | "state" | "transition",
    id: string,
  ) {
    if (mode !== "design" || event.button !== 0) return;
    if (kind === "container" && !onMoveContainer) return;
    if (kind === "transition" && !onMoveTransition) return;
    event.preventDefault();
    event.stopPropagation();
    elementDragRef.current = {
      clientX: event.clientX,
      clientY: event.clientY,
      id,
      kind,
      moved: false,
      pointerId: event.pointerId,
    };
    event.currentTarget.setPointerCapture?.(event.pointerId);
    setDragPreview(null);
    setDraggingElement(`${kind}:${id}`);
    onSelect({ kind, id });
  }

  function updateElementDrag(event: ReactPointerEvent<HTMLElement>) {
    const drag = elementDragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    if (!drag.moved && Math.hypot(
      event.clientX - drag.clientX,
      event.clientY - drag.clientY,
    ) >= 3) {
      drag.moved = true;
    }
    if (drag.moved) {
      event.preventDefault();
      const scale = Number.isFinite(zoom) && zoom > 0 ? zoom : 1;
      if (drag.kind === "container") {
        const delta = snapMachineryContainerDelta(authoredDefinition, drag.id, {
            x: (event.clientX - drag.clientX) / scale,
            y: (event.clientY - drag.clientY) / scale,
          });
        drag.preview = {
          delta,
          id: drag.id,
          kind: "container",
        };
      } else {
        const rect = event.currentTarget.parentElement?.getBoundingClientRect();
        if (!rect) return;
        const position = snapMachineryPosition({
            x: Math.max(120, (event.clientX - rect.left) / scale),
            y: Math.max(80, (event.clientY - rect.top) / scale),
          });
        drag.preview = {
          id: drag.id,
          kind: drag.kind,
          position,
        };
      }
      setDragPreview(drag.preview);
    }
  }

  function finishElementDrag(
    event: ReactPointerEvent<HTMLElement>,
    cancelled = false,
  ) {
    const drag = elementDragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    elementDragRef.current = null;
    setDragPreview(null);
    setDraggingElement(null);
    event.currentTarget.releasePointerCapture?.(event.pointerId);
    if (cancelled || !drag.moved || mode !== "design") return;

    const scale = Number.isFinite(zoom) && zoom > 0 ? zoom : 1;
    if (drag.kind === "container") {
      const delta = snapMachineryContainerDelta(authoredDefinition, drag.id, {
            x: (event.clientX - drag.clientX) / scale,
            y: (event.clientY - drag.clientY) / scale,
        });
      onMoveContainer?.(drag.id, delta);
      return;
    }

    const rect = event.currentTarget.parentElement?.getBoundingClientRect();
    if (!rect) return;
    const position = snapMachineryPosition({
          x: Math.max(120, (event.clientX - rect.left) / scale),
          y: Math.max(80, (event.clientY - rect.top) / scale),
      });
    if (drag.kind === "state") onMoveState(drag.id, position);
    else onMoveTransition?.(drag.id, position);
  }

  return (
    <div
      className={`machinery-canvas ${showMetricCards ? "show-metric-cards" : ""}`}
      onClick={() => onSelect(null)}
      style={{
        ...(definition.states.length
          ? { height: graphDimensions.height, width: graphDimensions.width }
          : {}),
        "--machinery-canvas-ui-scale": Math.min(
          1.25,
          Math.max(1, 1 / zoom),
        ),
      } as CSSProperties}
    >
      {definition.containers.map((container) => {
        const isEmpty = !definition.states.some((state) => state.containerId === container.id);
        return (
          <section
          className={`machinery-container ${container.parentContainerId ? "is-subprocess" : "is-root-process"} ${isEmpty ? "is-empty" : "has-content"} ${selection?.kind === "container" && selection.id === container.id ? "is-selected" : ""}`}
          key={container.id}
          onClick={(event) => {
            event.stopPropagation();
            onSelect({ kind: "container", id: container.id });
          }}
          style={{
            ...machineryContainerBounds(definition, container),
            "--machinery-container-action-scale": Math.min(
              1.25,
              Math.max(1, 1 / zoom),
            ),
          } as CSSProperties}
          >
          <header>
            <button
              className={`machinery-container-title ${mode === "design" && onMoveContainer ? "is-draggable" : ""} ${draggingElement === `container:${container.id}` ? "is-dragging" : ""}`}
              onClick={(event) => {
                event.stopPropagation();
                onSelect({ kind: "container", id: container.id });
              }}
              onPointerCancel={(event) => finishElementDrag(event, true)}
              onPointerDown={(event) => startElementDrag(event, "container", container.id)}
              onPointerMove={updateElementDrag}
              onPointerUp={finishElementDrag}
              type="button"
            >
              <Icon
                className="machinery-container-title-icon"
                icon={container.parentContainerId
                  ? MACHINERY_ELEMENT_ICONS.subprocess
                  : MACHINERY_ELEMENT_ICONS.rootProcess}
                size={16}
              />
              <span className="machinery-container-title-label">
                {container.label}
              </span>
            </button>
            <div
              className="machinery-container-actions"
              onClick={(event) => event.stopPropagation()}
            >
              <Button
                aria-label={`${i18n.t("machinery.graph.focusProcess")} ${container.label}`}
                icon="zoom-to-fit"
                minimal
                onClick={() => onFocusContainer?.(container.id)}
                small
                title={i18n.t("machinery.graph.focusProcess")}
              />
              {mode === "design" ? (
                <Popover
                  content={(
                    <Menu>
                      <MenuItem
                        icon={MACHINERY_ELEMENT_ICONS.state}
                        onClick={() => onAddStateToContainer?.(container.id)}
                        text={i18n.t("machinery.graph.addState")}
                      />
                      <MenuItem
                        icon={MACHINERY_ELEMENT_ICONS.action}
                        onClick={() => onAddTransitionToContainer?.(container.id, "action")}
                        text={i18n.t("machinery.graph.addAction")}
                      />
                      <MenuItem
                        icon={MACHINERY_ELEMENT_ICONS.automation}
                        onClick={() => onAddTransitionToContainer?.(container.id, "automation")}
                        text={i18n.t("machinery.graph.addAutomation")}
                      />
                      <MenuItem
                        icon="database"
                        onClick={() => onConfigureContainer?.(container.id)}
                        text={i18n.t("machinery.graph.connectData")}
                      />
                      <MenuItem
                        icon={MACHINERY_ELEMENT_ICONS.subprocess}
                        onClick={() => onAddSubprocessToContainer?.(container.id)}
                        text={i18n.t("machinery.graph.addSubprocess")}
                      />
                    </Menu>
                  )}
                >
                  <Button
                    aria-label={`${container.label} ${i18n.t("machinery.graph.processActions")}`}
                    icon="more"
                    minimal
                    small
                    title={i18n.t("machinery.graph.processActions")}
                  />
                </Popover>
              ) : null}
            </div>
          </header>
          {isEmpty ? (
            <div className="machinery-container-empty">
              <Icon icon={MACHINERY_ELEMENT_ICONS.state} size={24} />
              <strong>{i18n.t("machinery.canvas.addFirstState")}</strong>
              <span>{i18n.t("machinery.canvas.stateHelp")}</span>
              {mode === "design" ? (
                <Button
                  aria-label={`${i18n.t("machinery.graph.addState")}: ${container.label}`}
                  icon="plus"
                  intent="primary"
                  onClick={(event) => {
                    event.stopPropagation();
                    onAddStateToContainer?.(container.id);
                  }}
                  small
                >
                  {i18n.t("machinery.graph.addState")}
                </Button>
              ) : null}
            </div>
          ) : null}
          </section>
        );
      })}
      <svg aria-label={i18n.t("machinery.graph.connections")} className="machinery-edges" role="img">
        <defs>
          <marker id="machinery-arrow" markerHeight="8" markerWidth="8" orient="auto" refX="7" refY="4">
            <path d="M0,0 L8,4 L0,8 z" />
          </marker>
          <marker id="machinery-arrow-mined" markerHeight="8" markerWidth="8" orient="auto" refX="7" refY="4">
            <path d="M0,0 L8,4 L0,8 z" />
          </marker>
          <marker id="machinery-arrow-deviation" markerHeight="8" markerWidth="8" orient="auto" refX="7" refY="4">
            <path d="M0,0 L8,4 L0,8 z" />
          </marker>
        </defs>
        {definition.transitions.flatMap((transition) =>
          transition.inputStateIds.flatMap((inputId) =>
            transition.outputStateIds.map((outputId) => {
              const input = stateById.get(inputId);
              const output = stateById.get(outputId);
              if (!input || !output) return null;
              const unobserved = mode === "mine"
                && mining.unobservedTransitionIds.includes(transition.id);
              const highlighted = highlightedTransitionPairs.has(
                `${input.value}\u0000${output.value}`,
              );
              const selectable = mode === "analyze" || mode === "monitor";
              const selected = selection?.kind === "transition"
                && selection.id === transition.id;
              const sankeyWidth = activeMetricView?.sankeyEdges
                && (mode === "analyze" || mode === "monitor")
                ? 2 + 8 * ((transitionFrequencies.get(transition.id) ?? 0)
                    / maximumTransitionFrequency)
                : undefined;
              return (
                <path
                  aria-label={selectable
                    ? i18n.t("machinery.graph.selectTransition", { label: transition.label })
                    : undefined}
                  className={`${unobserved ? "is-unobserved" : ""} ${highlighted ? "is-path-highlighted" : ""} ${selected ? "is-selected" : ""} ${selectable ? "machinery-selectable-edge" : ""} ${transition.implicitSubprocessContainerId ? "is-implicit-subprocess" : ""}`}
                  data-transition-id={transition.id}
                  d={edgePath(input.position, output.position, transition.position)}
                  key={`${transition.id}:${inputId}:${outputId}`}
                  markerEnd="url(#machinery-arrow)"
                  onClick={selectable
                    ? (event) => {
                        event.stopPropagation();
                        onSelect({ kind: "transition", id: transition.id });
                      }
                    : undefined}
                  onKeyDown={selectable
                    ? (event) => selectTransitionFromKeyboard(event, transition.id, onSelect)
                    : undefined}
                  role={selectable ? "button" : undefined}
                  style={sankeyWidth === undefined
                    ? undefined
                    : { strokeWidth: highlighted ? Math.max(4, sankeyWidth) : sankeyWidth }}
                  tabIndex={selectable ? 0 : undefined}
                />
              );
            }),
          ),
        )}
        {discoveredTransitions.map((transition) => {
          const input = stateByValue.get(scopedStateKey(transition.processObjectId, transition.fromState));
          const output = stateByValue.get(scopedStateKey(transition.processObjectId, transition.toState));
          if (!input || !output) return null;
          return (
            <path
              className="is-discovered"
              d={edgePath(input.position, output.position)}
              key={transition.id}
              markerEnd="url(#machinery-arrow-mined)"
            />
          );
        })}
        {deviationTransitions.map((transition) => {
          const input = positionByValue.get(scopedStateKey(transition.processObjectId, transition.fromState));
          const output = positionByValue.get(scopedStateKey(transition.processObjectId, transition.toState));
          if (!input || !output) return null;
          return (
            <path
              className="is-deviation"
              d={edgePath(input, output)}
              key={`deviation:${transition.id}`}
              markerEnd="url(#machinery-arrow-deviation)"
            />
          );
        })}
      </svg>
      {(mode === "design" || mode === "mine" || definition.analysis.showTransitionNodes
        ? definition.transitions
        : []).filter((transition) => !transition.implicitSubprocessContainerId).map((transition) => {
        const mined = mining.transitions.find((item) => item.id === transition.id);
        const edgeMetric = mode === "analyze" || mode === "monitor"
          ? runtimeAnalysis
            ? runtimeTransitionMetric(
                definition,
                runtimeAnalysis,
                transition.id,
                activeMetricView?.edgeMetric,
              )
            : machineryTransitionMetric(definition, events, transition.id)
          : null;
        const highlighted = transition.inputStateIds.some((inputId) =>
          transition.outputStateIds.some((outputId) =>
            highlightedTransitionPairs.has(
              `${stateById.get(inputId)?.value ?? ""}\u0000${stateById.get(outputId)?.value ?? ""}`,
            ),
          ),
        );
        return (
          <button
            className={`machinery-transition machinery-transition--${transition.kind} ${selection?.kind === "transition" && selection.id === transition.id ? "is-selected" : ""} ${mode === "mine" && !mined ? "is-unobserved" : ""} ${highlighted ? "is-path-highlighted" : ""} ${mode === "design" && onMoveTransition ? "is-draggable" : ""} ${draggingElement === `transition:${transition.id}` ? "is-dragging" : ""}`}
            key={transition.id}
            onClick={(event) => {
              event.stopPropagation();
              onSelect({ kind: "transition", id: transition.id });
            }}
            onPointerCancel={(event) => finishElementDrag(event, true)}
            onPointerDown={(event) => startElementDrag(event, "transition", transition.id)}
            onPointerMove={updateElementDrag}
            onPointerUp={finishElementDrag}
            style={{ left: transition.position.x, top: transition.position.y }}
            type="button"
          >
            <span className="machinery-transition-icon" aria-hidden="true">
              <Icon
                icon={transition.kind === "automation"
                  ? MACHINERY_ELEMENT_ICONS.automation
                  : MACHINERY_ELEMENT_ICONS.action}
                size={12}
              />
            </span>
            <span>{transition.label}</span>
            {edgeMetric !== null && activeMetricView ? (
              <small className="machinery-transition-metric">
                {formatMachineryMetricValue(activeMetricView, edgeMetric, "edge")}
              </small>
            ) : mode !== "design" && mined ? (
              <small className="machinery-transition-metric">{mined.count}</small>
            ) : null}
          </button>
        );
      })}
      {definition.states.map((state) => {
        const mined = minedStateById.get(state.id);
        const metricValues = mode === "analyze" || mode === "monitor"
          ? definition.analysis.metricViews.map((view) => ({
              value: stateMetricMatrix.get(view.id)?.get(state.id) ?? null,
              view,
            }))
          : [];
        const activeMetric = metricValues.find(
          (candidate) => candidate.view.id === activeMetricView?.id,
        );
        const conditionalColor = activeMetric && activeMetric.value !== null
          ? machineryMetricConditionalColor(activeMetric.view, activeMetric.value)
          : undefined;
        const pinned = metricValues.some(
          (candidate) => pinnedMetricKeys.includes(metricPinKey(state.id, candidate.view.id)),
        );
        // Palantir's contextual cards keep the active metric first, then keep
        // any metrics the user pinned in view before filling the remaining
        // slots. This matters when a fourth configured view is pinned: a
        // zoomed-in card still has three slots, but the pin is not silently
        // displaced by the default view order.
        const orderedMetricValues = [
          ...metricValues.filter((candidate) => candidate.view.id === activeMetricView?.id),
          ...metricValues.filter((candidate) => candidate.view.id !== activeMetricView?.id
            && pinnedMetricKeys.includes(metricPinKey(state.id, candidate.view.id))),
          ...metricValues.filter((candidate) => candidate.view.id !== activeMetricView?.id
            && !pinnedMetricKeys.includes(metricPinKey(state.id, candidate.view.id))),
        ];
        // Keep every configured metric in the contextual card so hover/focus
        // can reveal the complete set. CSS limits the resting zoomed-in card
        // to three metrics and the zoomed-out card to explicitly pinned ones.
        const cardMetricValues = orderedMetricValues;
        return (
          <div
            aria-label={state.label}
            className={`machinery-state ${selection?.kind === "state" && selection.id === state.id ? "is-selected" : ""} ${mode === "mine" && !mined ? "is-unobserved" : ""} ${highlightedStateValues.has(state.value) ? "is-path-highlighted" : ""} ${conditionalColor ? "has-conditional-color" : ""} ${pinned ? "has-pinned-metrics" : ""} ${state.position.x >= 720 ? "metric-card-left" : ""} ${mode === "design" ? "is-draggable" : ""} ${draggingElement === `state:${state.id}` ? "is-dragging" : ""}`}
            key={state.id}
            onClick={(event) => {
              event.stopPropagation();
              onSelect({ kind: "state", id: state.id });
            }}
            onPointerCancel={(event) => finishElementDrag(event, true)}
            onPointerDown={(event) => startElementDrag(event, "state", state.id)}
            onPointerMove={updateElementDrag}
            onPointerUp={finishElementDrag}
            onKeyDown={(event) => selectStateFromKeyboard(event, state.id, onSelect)}
            role="button"
            style={stateStyle(state.position, conditionalColor)}
            tabIndex={0}
          >
            <span className="machinery-state-icon" aria-hidden="true" />
            <strong>{state.label}</strong>
            <small>{state.value}</small>
            {activeMetric ? (
              <em>{activeMetric.value === null
                ? "—"
                : formatMachineryMetricValue(activeMetric.view, activeMetric.value)}</em>
            ) : mode !== "design" && mined ? (
              <em>{Math.round(mined.percentage * 100)}%</em>
            ) : null}
            {cardMetricValues.length ? (
              <div className="machinery-state-metric-card" onClick={(event) => event.stopPropagation()}>
                {cardMetricValues.map(({ value, view }) => {
                  const color = value === null
                    ? undefined
                    : machineryMetricConditionalColor(view, value);
                  const isPinned = pinnedMetricKeys.includes(metricPinKey(state.id, view.id));
                  return (
                    <button
                      aria-label={`${i18n.t(isPinned ? "machinery.metric.unpin" : "machinery.metric.pin")} ${machineryMetricViewLabel(view, i18n)}`}
                      aria-pressed={isPinned}
                      className={isPinned ? "is-pinned" : undefined}
                      key={view.id}
                      onClick={() => onToggleMetricPin?.(state.id, view.id)}
                      title={`${i18n.t(isPinned ? "machinery.metric.unpin" : "machinery.metric.pin")} ${machineryMetricViewLabel(view, i18n)}`}
                      type="button"
                    >
                      <span className="machinery-metric-label">
                        <span>{machineryMetricViewLabel(view, i18n)}</span>
                        <Icon
                          className={`machinery-metric-pin-icon ${isPinned ? "is-pinned" : ""}`}
                          icon="pin"
                          size={12}
                        />
                      </span>
                      <strong style={color ? { color } : undefined}>
                        {value === null ? "—" : formatMachineryMetricValue(view, value)}
                      </strong>
                    </button>
                  );
                })}
              </div>
            ) : null}
          </div>
        );
      })}
      {mode === "mine" && mining.states
        .filter((state) => state.status === "discovered")
        .map((state, index) => (
          <div
            className="machinery-state is-discovered"
            key={state.id}
            style={{ left: 980, top: 360 + index * 112 }}
          >
            <span className="machinery-state-icon" aria-hidden="true" />
            <strong>{state.value}</strong>
            <small>{i18n.t("machinery.graph.discoveredState")}</small>
            <em>{state.count}</em>
          </div>
        ))}
      {deviationStates.map((state) => {
        const position = deviationPositions.get(scopedStateKey(state.processObjectId, state.value))!;
        return (
          <div
            className="machinery-state is-deviation"
            key={`deviation:${state.id}`}
            style={{ left: position.x, top: position.y }}
          >
            <span className="machinery-state-icon" aria-hidden="true" />
            <strong>{state.value}</strong>
            <small>{i18n.t("machinery.graph.deviation")}</small>
            <em>{state.count}</em>
          </div>
        );
      })}
      {!definition.containers.length ? (
        <div className="machinery-empty-canvas">
          <Icon icon="cube-add" size={24} />
          <strong>{i18n.t("machinery.canvas.createFirstProcess")}</strong>
          <span>{i18n.t("machinery.canvas.processHelp")}</span>
          {mode === "design" ? (
            <Button icon="plus" intent="primary" onClick={onAddRootProcess}>
              {i18n.t("machinery.canvas.newProcess")}
            </Button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

export function metricPinKey(stateId: string, metricViewId: string): string {
  return `${stateId}\u0000${metricViewId}`;
}

type MachineryElementDragPreview =
  | {
      delta: MachineryPosition;
      id: string;
      kind: "container";
    }
  | {
      id: string;
      kind: "state" | "transition";
      position: MachineryPosition;
    };

const MACHINERY_GRID_SIZE = 20;

function snapMachineryPosition(position: MachineryPosition): MachineryPosition {
  return {
    x: Math.round(position.x / MACHINERY_GRID_SIZE) * MACHINERY_GRID_SIZE,
    y: Math.round(position.y / MACHINERY_GRID_SIZE) * MACHINERY_GRID_SIZE,
  };
}

function snapMachineryContainerDelta(
  definition: MachineryProcessDefinition,
  containerId: string,
  delta: MachineryPosition,
): MachineryPosition {
  const movingContainerIds = machineryContainerTreeIds(definition, containerId);
  const anchor = definition.states.find((state) => movingContainerIds.has(state.containerId))?.position
    ?? definition.transitions.find((transition) =>
      movingContainerIds.has(transition.containerId)
      && !transition.implicitSubprocessContainerId
    )?.position;
  if (!anchor) return snapMachineryPosition(delta);
  const snappedAnchor = snapMachineryPosition({
    x: anchor.x + delta.x,
    y: anchor.y + delta.y,
  });
  return {
    x: snappedAnchor.x - anchor.x,
    y: snappedAnchor.y - anchor.y,
  };
}

function machineryContainerTreeIds(
  definition: MachineryProcessDefinition,
  containerId: string,
): Set<string> {
  const ids = new Set([containerId]);
  let changed = true;
  while (changed) {
    changed = false;
    for (const container of definition.containers) {
      if (
        container.parentContainerId
        && ids.has(container.parentContainerId)
        && !ids.has(container.id)
      ) {
        ids.add(container.id);
        changed = true;
      }
    }
  }
  return ids;
}

function machineryDragPreviewDefinition(
  definition: MachineryProcessDefinition,
  preview: MachineryElementDragPreview | null,
): MachineryProcessDefinition {
  if (!preview) return definition;
  if (preview.kind === "container") {
    return translateMachineryContainer(definition, preview.id, preview.delta);
  }
  if (preview.kind === "state") {
    return {
      ...definition,
      states: definition.states.map((state) => state.id === preview.id
        ? { ...state, position: preview.position }
        : state),
    };
  }
  return {
    ...definition,
    transitions: definition.transitions.map((transition) => transition.id === preview.id
      ? { ...transition, position: preview.position }
      : transition),
  };
}

function runtimeStateMetricMatrix(
  definition: MachineryProcessDefinition,
  analysis: MachineryRuntimeAnalysisResponse,
): Map<string, Map<string, number | null>> {
  const processObjectByContainer = new Map(
    definition.containers.map((container) => [container.id, container.processObjectId]),
  );
  const metricByProcessState = new Map(analysis.stateMetrics.map((metric) => [
    `${metric.processObjectId}\0${metric.state}`,
    metric,
  ]));
  return new Map(definition.analysis.metricViews.map((view) => [
    view.id,
    new Map(definition.states.flatMap((state) => {
      const processObjectId = processObjectByContainer.get(state.containerId);
      if (!processObjectId) return [];
      const metric = metricByProcessState.get(`${processObjectId}\0${state.value}`);
      const hasHistory = definition.logBindings.some(binding => binding.processObjectId === processObjectId);
      const value = view.nodeMetric === "historical-count"
        ? hasHistory ? metric?.historicalCount ?? 0 : null
        : view.nodeMetric === "current-count"
          ? metric?.currentCount ?? 0
          : view.nodeMetric === "historical-duration"
            ? metric?.historicalDurationMillis ?? null
            : metric?.currentDurationMillis ?? null;
      return [[state.id, value] as const];
    })),
  ]));
}

function runtimeTransitionMetric(
  definition: MachineryProcessDefinition,
  analysis: MachineryRuntimeAnalysisResponse,
  transitionId: string,
  metric: MachineryMetricView["edgeMetric"],
): number | null {
  if (!metric) return null;
  const transition = definition.transitions.find((candidate) => candidate.id === transitionId);
  if (!transition) return null;
  const processObjectId = definition.containers.find(
    (container) => container.id === transition.containerId,
  )?.processObjectId;
  if (!processObjectId) return null;
  if (transition.kind === "action" && transition.actionTypeRid) {
    // Action RIDs are the canonical identity for cross-container actions. Use
    // the owning process binding first, then fall back to the only matching
    // binding so an action is still measurable when its visual container is a
    // collapsed subprocess.
    const actionMetric = analysis.actionMetrics.find((candidate) =>
      candidate.processObjectId === processObjectId
      && candidate.actionTypeRid === transition.actionTypeRid
    ) ?? analysis.actionMetrics.find((candidate) =>
      candidate.actionTypeRid === transition.actionTypeRid
    );
    if (actionMetric) {
      return metric === "transition-count"
        ? actionMetric.count
        : actionMetric.medianDurationMillis;
    }
  }
  const pairs = transition.inputStateIds.flatMap((inputStateId) => {
    const oldState = definition.states.find((state) => state.id === inputStateId)?.value;
    if (!oldState) return [];
    return transition.outputStateIds.flatMap((outputStateId) => {
      const newState = definition.states.find((state) => state.id === outputStateId)?.value;
      return newState ? [{ oldState, newState }] : [];
    });
  });
  const occurrences = pairs.flatMap(({ oldState, newState }) => {
    const occurrence = analysis.transitionMetrics.find((candidate) =>
      candidate.processObjectId === processObjectId
      && candidate.oldState === oldState
      && candidate.newState === newState
    );
    return occurrence ? [occurrence] : [];
  });
  if (metric === "transition-count") {
    return occurrences.reduce((total, occurrence) => total + occurrence.count, 0);
  }
  if (pairs.length !== 1) return null;
  return occurrences[0]?.medianDurationMillis ?? null;
}

function stateStyle(
  position: MachineryPosition,
  conditionalColor: string | undefined,
): CSSProperties {
  return {
    left: position.x,
    top: position.y,
    ...(conditionalColor
      ? { "--machinery-metric-color": conditionalColor } as CSSProperties
      : {}),
  };
}

function selectStateFromKeyboard(
  event: KeyboardEvent<HTMLDivElement>,
  stateId: string,
  onSelect: (selection: MachineryGraphSelection) => void,
) {
  if (event.key !== "Enter" && event.key !== " ") return;
  event.preventDefault();
  event.stopPropagation();
  onSelect({ kind: "state", id: stateId });
}

function selectTransitionFromKeyboard(
  event: KeyboardEvent<SVGPathElement>,
  transitionId: string,
  onSelect: (selection: MachineryGraphSelection) => void,
) {
  if (event.key !== "Enter" && event.key !== " ") return;
  event.preventDefault();
  event.stopPropagation();
  onSelect({ kind: "transition", id: transitionId });
}

function edgePath(
  input: MachineryPosition,
  output: MachineryPosition,
  via?: MachineryPosition,
): string {
  const direction = output.x >= input.x ? 1 : -1;
  const startX = input.x + 92 * direction;
  const endX = output.x - 92 * direction;
  if (via) {
    const firstCurve = Math.max(34, Math.abs(via.x - startX) / 2);
    const secondCurve = Math.max(34, Math.abs(endX - via.x) / 2);
    return `M ${startX} ${input.y} C ${startX + firstCurve * direction} ${input.y}, ${via.x - firstCurve * direction} ${via.y}, ${via.x} ${via.y} C ${via.x + secondCurve * direction} ${via.y}, ${endX - secondCurve * direction} ${output.y}, ${endX} ${output.y}`;
  }
  const curve = Math.max(50, Math.abs(endX - startX) / 2);
  return `M ${startX} ${input.y} C ${startX + curve * direction} ${input.y}, ${endX - curve * direction} ${output.y}, ${endX} ${output.y}`;
}

export type MachineryGraphDimensions = { height: number; width: number };

export function machineryGraphDimensions(
  definition: MachineryProcessDefinition,
): MachineryGraphDimensions {
  if (!definition.states.length) return { height: 800, width: 2600 };
  const containerBounds = definition.containers.flatMap((container) =>
    definition.states.some((state) => state.containerId === container.id)
      ? [machineryContainerBounds(definition, container)]
      : []
  );
  const rightmostElement = Math.max(
    ...definition.states.map((state) => state.position.x + 116),
    ...definition.transitions.map((transition) => transition.position.x + 100),
    ...containerBounds.map((bounds) => Number(bounds.left) + Number(bounds.width)),
  );
  const lowestElement = Math.max(
    ...definition.states.map((state) => state.position.y + 62),
    ...definition.transitions.map((transition) => transition.position.y + 46),
    ...containerBounds.map((bounds) => Number(bounds.top) + Number(bounds.height)),
  );
  return {
    height: Math.max(800, Math.ceil(lowestElement + 36)),
    width: Math.max(2600, Math.ceil(rightmostElement + 64)),
  };
}

function machineryContainerBounds(
  definition: MachineryProcessDefinition,
  container: MachineryProcessContainer,
): CSSProperties {
  const positions = [
    ...definition.states
      .filter((state) => state.containerId === container.id)
      .map((state) => state.position),
    ...definition.transitions
      .filter((transition) =>
        transition.containerId === container.id
        && !transition.implicitSubprocessContainerId
      )
      .map((transition) => transition.position),
  ];
  if (!positions.length) return {};
  const minX = Math.min(...positions.map((position) => position.x));
  const maxX = Math.max(...positions.map((position) => position.x));
  const minY = Math.min(...positions.map((position) => position.y));
  const maxY = Math.max(...positions.map((position) => position.y));
  const isSubprocess = Boolean(container.parentContainerId);
  const left = Math.max(0, snapMachineryPosition({ x: minX - 120, y: 0 }).x);
  const top = Math.max(0, snapMachineryPosition({ x: 0, y: minY - 80 }).y);
  return {
    height: Math.max(isSubprocess ? 240 : 400, maxY - minY + 160),
    left,
    top,
    width: Math.max(isSubprocess ? 1200 : 720, maxX - minX + 240),
  };
}

function scopedStateKey(processObjectId: string, state: string): string {
  return `${processObjectId}\u0000${state}`;
}

export function selectedMachineryState(
  definition: MachineryProcessDefinition,
  selection: MachineryGraphSelection,
) {
  return selection?.kind === "state"
    ? machineryStateById(definition.states, selection.id)
    : undefined;
}

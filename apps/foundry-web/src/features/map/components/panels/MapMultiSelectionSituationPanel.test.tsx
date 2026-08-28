// @vitest-environment happy-dom

import type { ReactNode } from "react";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createI18n } from "../../../../i18n";
import { I18nProvider } from "../../../../i18n/context";
import type { MapSelection } from "../../model/shared/mapTypes";
import type { MapAnnotation } from "../../model/annotations/mapAnnotations";
import {
  MapMultiSelectionSituationPanel,
  mapSituationObjectIdentity,
  mapSituationItemSelection
} from "./MapMultiSelectionSituationPanel";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const runtime = vi.hoisted(() => ({
  current: null as any
}));

const situationItem = {
  objectSetId: "set-one",
  operationalRole: "event",
  title: "Vessel one",
  record: {
    objectTypeId: "Vessel",
    objectId: "vessel-one",
    properties: {}
  }
} as const;

vi.mock("../../runtime/hooks/useMapOperationalSituation", () => ({
  useMapOperationalSituation: () => runtime.current
}));

vi.mock("../../runtime/hooks/useMapSituationScopePreview", () => ({
  useMapSituationScopePreview: () => runtime.current.scopeRuntime
}));
vi.mock("../../runtime/hooks/useMapSituationScopeAwareness", () => ({
  useMapSituationScopeAwareness: () => runtime.current.scopeAwareness
}));

vi.mock("../../../operational-app", () => ({
  OperationalSituation: ({
    canFocusObject,
    onFocusObject
  }: {
    canFocusObject: (item: typeof situationItem) => boolean;
    onFocusObject: (item: typeof situationItem) => void;
  }) => (
    <button disabled={!canFocusObject(situationItem)} onClick={() => onFocusObject(situationItem)}>
      Situation source item
    </button>
  )
}));

vi.mock("@blueprintjs/core", () => ({
  Button: ({ active: _active, icon: _icon, text, ...props }: Record<string, unknown>) => (
    <button {...props}>{text as ReactNode}</button>
  ),
  ButtonGroup: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  Callout: ({ children, title }: { children: ReactNode; title: ReactNode }) => <div>{title}{children}</div>,
  HTMLSelect: ({ children, fill: _fill, ...props }: Record<string, unknown>) => <select {...props}>{children as ReactNode}</select>,
  Icon: ({ icon }: { icon: string }) => <span>{icon}</span>,
  Spinner: () => <span>loading</span>,
  Tag: ({ children }: { children: ReactNode }) => <span>{children}</span>,
  TextArea: ({ fill: _fill, ...props }: Record<string, unknown>) => <textarea {...props} />
}));

const containers: HTMLDivElement[] = [];

beforeEach(() => {
  runtime.current = {
    application: { applicationId: "app-one", title: "Readiness" },
    applications: [{ applicationId: "app-one", title: "Readiness" }],
    error: null,
    loading: false,
    onApplicationChange: vi.fn(),
    situation: { summary: { total: 2 } },
    scopeRuntime: {
      candidateStatus: "ready",
      error: null,
      loading: false,
      preview: {
        applicationVersion: 7,
        ontologyVersion: "ontology-v7",
        applicableActionTypeIds: [],
        resolvedScope: {
          acceptedAnchors: [],
          rejectedAnchors: [],
          objects: [],
          edges: [],
          membershipVersions: [{ objectSetId: "set-one", membershipVersion: "membership-v7", status: "available" }],
          coverage: { state: "partial", acceptedAnchors: 2, rejectedAnchors: 1, objects: 3, edges: 2 },
          diagnostics: ["Incoming coverage is partial."],
          scopeHash: "a".repeat(64),
          executionEvidenceDigest: "b".repeat(64)
        }
      }
    },
    scopeAwareness: {
      canRun: false,
      cancel: vi.fn(),
      error: null,
      run: null,
      runAssessment: vi.fn(),
      running: false
    }
  };
});

afterEach(() => {
  for (const container of containers.splice(0)) container.remove();
  vi.clearAllMocks();
});

describe("MapMultiSelectionSituationPanel", () => {
  it("defaults to the governed multi-object situation and focuses a real selected source item", () => {
    const onSelectionFocus = vi.fn();
    const selections = [selection("vessel-one"), selection("vessel-two")];
    const container = renderPanel(selections, onSelectionFocus);

    expect(container.textContent).toContain("Multi-object situation");
    expect(container.textContent).toContain("Situation source item");
    expect(container.textContent).toContain("SituationScope preview");
    expect(container.textContent).toContain("partial");
    expect(container.textContent).toContain("Accepted anchors2");
    expect(container.textContent).toContain("Rejected anchors1");
    expect(container.textContent).toContain("Objects3");
    expect(container.textContent).toContain("Edges2");
    expect(container.textContent).toContain("Actions0");
    expect(container.textContent).toContain("ontology-v7");
    expect(container.textContent).toContain("membership-v7");
    expect(container.textContent).toContain("Scope hash:");
    click(container, "Situation source item");
    expect(onSelectionFocus).toHaveBeenCalledWith(selections[0]);
  });

  it("keeps the selection list as a separate view and uses the existing focus callback", () => {
    const onSelectionFocus = vi.fn();
    const selections = [selection("vessel-one"), selection("vessel-two")];
    const container = renderPanel(selections, onSelectionFocus);

    click(container, "Selection");
    expect(container.textContent).toContain("vessel-two");
    click(container, "vessel-two");
    expect(onSelectionFocus).toHaveBeenCalledWith(selections[1]);
  });

  it("gates explicit joint assessment on ready scope and renders audited evidence", () => {
    runtime.current.scopeRuntime.preview.resolvedScope.coverage = {
      ...runtime.current.scopeRuntime.preview.resolvedScope.coverage,
      state: "ready",
      rejectedAnchors: 0
    };
    runtime.current.application = {
      ...runtime.current.application,
      producer: "agent",
      status: "published"
    };
    runtime.current.scopeAwareness = {
      ...runtime.current.scopeAwareness,
      canRun: true,
      run: {
        situationScope: runtime.current.scopeRuntime.preview,
        run: {
          answer: "Joint result",
          runId: "run-one",
          audit: {
            situationScope: {
              evidenceDigest: "d".repeat(64),
              projection: { truncated: false, propertiesOmitted: 0, propertyValuesTruncated: 0 }
            }
          }
        }
      }
    };
    const container = renderPanel([selection("one"), selection("two")], vi.fn());
    const runButton = [...container.querySelectorAll("button")].find((button) => button.textContent?.includes("Run joint assessment"));
    expect(runButton?.disabled).toBe(false);
    expect(container.textContent).toContain("Joint result");
    expect(container.textContent).toContain("run-one");
    expect(container.textContent).toContain("d".repeat(64));
  });

  it("keeps selected annotations in the Selection view and uses the existing annotation focus callback", () => {
    const annotation: MapAnnotation = {
      id: "annotation-one",
      shape: "text",
      coordinates: [[103.8, 1.3]],
      title: "Watch area",
      notes: ""
    };
    const onAnnotationFocus = vi.fn();
    const container = renderPanel(
      [selection("vessel-one"), selection("vessel-two")],
      vi.fn(),
      { annotations: [annotation], onAnnotationFocus }
    );

    click(container, "Selection");
    expect(container.textContent).toContain("Watch area");
    click(container, "Watch area");
    expect(onAnnotationFocus).toHaveBeenCalledWith(annotation);
  });

  it("reuses an identity-matched selection without inventing map geometry", () => {
    const selected = selection("vessel-one");
    expect(mapSituationItemSelection(
      situationItem as never,
      [],
      new Map([[mapSituationObjectIdentity("Vessel", "vessel-one"), selected]])
    )).toBe(selected);
    expect(mapSituationObjectIdentity("alpha\0beta", "gamma")).not.toBe(
      mapSituationObjectIdentity("alpha", "beta\0gamma")
    );
  });

  it("fails closed when no published situation application matches the selection", () => {
    runtime.current = {
      ...runtime.current,
      application: null,
      applications: [],
      situation: null
    };
    const container = renderPanel(
      [selection("vessel-one"), selection("vessel-two")],
      vi.fn()
    );
    expect(container.textContent).toContain("No published situation application");
  });

  it("shows a governed load error without falling back to fabricated situation data", () => {
    runtime.current = {
      ...runtime.current,
      error: "network unavailable",
      situation: null
    };
    const container = renderPanel(
      [selection("vessel-one"), selection("vessel-two")],
      vi.fn()
    );
    expect(container.textContent).toContain("Situation unavailable");
    expect(container.textContent).toContain("network unavailable");
    expect(container.textContent).not.toContain("Situation source item");
  });
});

function renderPanel(
  selections: MapSelection[],
  onSelectionFocus: (selection: MapSelection) => void,
  options: {
    annotations?: MapAnnotation[];
    onAnnotationFocus?: (annotation: MapAnnotation) => void;
  } = {}
) {
  const container = document.createElement("div");
  document.body.append(container);
  containers.push(container);
  const root = createRoot(container);
  act(() => root.render(
    <I18nProvider value={createI18n("en-US")}>
      <MapMultiSelectionSituationPanel
        annotations={options.annotations ?? []}
        applicationRegistry={{ apps: [] } as never}
        layers={[]}
        onAnnotationFocus={options.onAnnotationFocus ?? (() => undefined)}
        onSelectionFocus={onSelectionFocus}
        projectId="project-one"
        selections={selections}
      />
    </I18nProvider>
  ));
  return container;
}

function click(container: HTMLElement, text: string) {
  const button = [...container.querySelectorAll("button")].find((candidate) => (
    candidate.textContent?.includes(text)
  ));
  expect(button).toBeTruthy();
  act(() => button!.click());
}

function selection(objectId: string): MapSelection {
  return {
    objectTypeId: "Vessel",
    objectId,
    displayName: objectId,
    bindingId: "position",
    point: {
      id: `Vessel:${objectId}:position`,
      objectTypeId: "Vessel",
      objectId,
      displayName: objectId,
      bindingId: "position",
      longitude: 103.8,
      latitude: 1.3
    }
  };
}

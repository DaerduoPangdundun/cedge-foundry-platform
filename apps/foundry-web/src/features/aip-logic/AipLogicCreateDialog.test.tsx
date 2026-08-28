// @vitest-environment happy-dom

import { readFileSync } from "node:fs";
import { act } from "react";
import type { ButtonHTMLAttributes, FormHTMLAttributes, HTMLAttributes, InputHTMLAttributes, ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { apiGet, apiPost } from "../../shared/api";
import { createI18n } from "../../i18n";
import { I18nProvider } from "../../i18n/context";
import type { FileExplorerRecord, LogicDraftRecord, LogicRegistryResponse, PlatformProjectResourceRecord, Selection } from "../../shared/types";
import { AipLogic, CreateLogicProjectDialog } from "./AipLogic";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const officialDemoHalloweenLogicTitle = demoLocalizedText(readDemoJson<{ title: unknown }>(
  "../../../public/assets/demo-logic/official-demo-halloween-rag-logic.json"
).title);

vi.mock("../../shared/api", () => ({
  apiGet: vi.fn(async (url: string) => {
    if (url.includes("/logic/eval-runs")) return { evalRuns: [] };
    if (url.includes("/logic/runs")) return { runs: [] };
    if (url.includes("/logic")) return { drafts: [] };
    return {};
  }),
  apiPost: vi.fn()
}));

vi.mock("@blueprintjs/core", async () => {
  const React = await import("react");

  function Button({
    children,
    icon,
    loading,
    rightIcon,
    ...props
  }: ButtonHTMLAttributes<HTMLButtonElement> & {
    icon?: string;
    loading?: boolean;
    rightIcon?: string;
  }) {
    return (
      <button {...props}>
        {loading ? "loading" : null}
        {icon ? <span>{icon}</span> : null}
        {children}
        {rightIcon ? <span>{rightIcon}</span> : null}
      </button>
    );
  }

  function Icon({ icon }: { icon: string; size?: number }) {
    return <span>{icon}</span>;
  }

  function Spinner({ size }: { size?: number }) {
    return <span role="progressbar">spinner-{size ?? 0}</span>;
  }

  function InputGroup({
    leftIcon,
    rightElement: _rightElement,
    ...props
  }: InputHTMLAttributes<HTMLInputElement> & {
    intent?: string;
    leftIcon?: string;
    rightElement?: ReactNode;
  }) {
    return (
      <label>
        {leftIcon ? <span>{leftIcon}</span> : null}
        <input {...props} />
      </label>
    );
  }

  function HTMLTable(props: HTMLAttributes<HTMLTableElement>) {
    return <table {...props} />;
  }

  function Callout(props: HTMLAttributes<HTMLDivElement>) {
    return <div {...props} />;
  }

  function Tag(props: HTMLAttributes<HTMLSpanElement>) {
    return <span {...props} />;
  }

  function NonIdealState({ title, description }: { title?: ReactNode; description?: ReactNode }) {
    return (
      <div>
        {title}
        {description}
      </div>
    );
  }

  function FormGroup(props: HTMLAttributes<HTMLDivElement>) {
    return <div {...props} />;
  }

  function TextArea(props: HTMLAttributes<HTMLTextAreaElement>) {
    return <textarea {...props} />;
  }

  function Switch(props: FormHTMLAttributes<HTMLLabelElement>) {
    return <label {...props} />;
  }

  return {
    Button,
    Callout,
    FormGroup,
    HTMLTable,
    Icon,
    InputGroup,
    Intent: { DANGER: "danger", PRIMARY: "primary", SUCCESS: "success" },
    NonIdealState,
    Spinner,
    Switch,
    Tag,
    TextArea
  };
});

const mountedRoots: Array<{ root: Root; container: HTMLDivElement }> = [];

afterEach(() => {
  for (const { root, container } of mountedRoots.splice(0)) {
    act(() => root.unmount());
    container.remove();
  }
});

function readDemoJson<T>(pathFromTestFile: string): T {
  return JSON.parse(readFileSync(new URL(pathFromTestFile, import.meta.url), "utf8")) as T;
}

function demoLocalizedText(value: unknown): string {
  if (typeof value === "string" && value.trim()) return value.trim();
  if (value && typeof value === "object" && "default" in value && typeof value.default === "string" && value.default.trim()) {
    return value.default.trim();
  }
  throw new Error("official Halloween Logic demo asset is missing a title");
}

describe("CreateLogicProjectDialog", () => {
  it("shows a loading state while the Logic registry is being fetched", async () => {
    const container = await renderAipLogic({ logic: null, loading: true, selection: null });

    expect(container.querySelector('[role="status"]')).not.toBeNull();
    expect(container.textContent).toContain("Loading project Logic drafts and functions.");
    expect(container.textContent).not.toContain("AIP Logic unavailable");
  });

  it("surfaces a Logic registry load error instead of a generic unavailable state", async () => {
    const container = await renderAipLogic({
      error: "Logic registry failed to load: upstream unavailable",
      logic: null,
      selection: null
    });

    expect(container.textContent).toContain("Logic registry failed to load: upstream unavailable");
    expect(container.textContent).not.toContain("The current runtime has not exposed the Logic registry.");
  });

  it("shows project location details and submits with create semantics", () => {
    const onSubmit = vi.fn();
    const container = renderDialog({ onSubmit });

    expect(container.textContent).toContain("Create Logic in project");
    expect(container.textContent).toContain("Create");
    const locationButton = requireElement<HTMLButtonElement>(container, ".aip-logic-create-project");

    act(() => {
      locationButton.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });

    const locationMenu = requireElement<HTMLElement>(container, ".aip-logic-create-location-menu");
    expect(locationMenu.textContent).toContain("demo-manufacturing-ops");
    expect(locationMenu.textContent).toContain("Current project");
    expect(locationMenu.textContent).toContain("AIP Logic function");

    act(() => {
      requireElement<HTMLFormElement>(container, ".aip-logic-create-dialog")
        .dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    });

    expect(onSubmit).toHaveBeenCalledTimes(1);
  });

  it("shows the platform app file location copy when launched from search", () => {
    const onSubmit = vi.fn();
    const container = renderDialog({
      fileName: "Logic (Fri, Oct 24, 2025, 12:44:35 PM)",
      mode: "chooseLocation",
      onSubmit
    });

    expect(container.textContent).toContain("Choose Logic file location");
    expect(container.textContent).toContain("Save");
    expect(container.textContent).toContain("Location");
    expect(container.textContent).toContain("Browse");
    expect(requireElement<HTMLInputElement>(container, "input").value)
      .toBe("Logic (Fri, Oct 24, 2025, 12:44:35 PM)");
  });

  it("offers existing Logic file suggestions while typing a Gena file name", () => {
    const container = renderDialog({
      fileName: "[Gena]",
      fileNameSuggestions: [
        "[Gena] Reported Issues",
        "[Gena] Work Order Hub",
        "[Gena] RAG Claim Evaluation",
        "[Other] Archive"
      ],
      mode: "chooseLocation",
      onSubmit: vi.fn()
    });

    const input = requireElement<HTMLInputElement>(container, "input");
    act(() => {
      input.dispatchEvent(new FocusEvent("focus", { bubbles: true }));
    });

    const suggestions = requireElement<HTMLElement>(container, ".aip-logic-create-name-suggestions");
    expect(suggestions.textContent).toContain("[Gena] Reported Issues");
    expect(suggestions.textContent).toContain("[Gena] Work Order Hub");
    expect(suggestions.textContent).toContain("[Gena] RAG Claim Evaluation");
    expect(suggestions.textContent).not.toContain("[Other] Archive");
  });

  it("opens from a Files runtime Logic create intent without pre-created resource", async () => {
    const selection: Selection = {
      type: "projectNewResource",
      id: "runtime-logic",
      payload: {
        project,
        projectId: "project-1",
        resourceType: "runtime-logic",
        category: "application"
      }
    };
    const container = await renderAipLogic({ selection });

    expect(container.textContent).toContain("Create Logic in project");
    expect(container.textContent).toContain("Project One");
    expect(apiPost).not.toHaveBeenCalled();
  });

  it("opens from the global search AIP Logic app intent with a suggested file name", async () => {
    const selection: Selection = {
      type: "projectNewResource",
      id: "runtime-logic",
      payload: {
        project,
        projectId: "project-1",
        resourceType: "runtime-logic",
        category: "application",
        source: "globalSearchAipLogicApp",
        suggestedFileName: "Logic (Fri, Oct 24, 2025, 12:44:35 PM)"
      }
    };
    const container = await renderAipLogic({ selection });

    expect(container.textContent).toContain("Choose Logic file location");
    expect(container.textContent).toContain("Project One");
    expect(requireElement<HTMLInputElement>(container, "input").value)
      .toBe("Logic (Fri, Oct 24, 2025, 12:44:35 PM)");
    expect(apiPost).not.toHaveBeenCalled();
  });

  it("saves the selected demo Logic file and opens the initial builder canvas", async () => {
    const demoProject = {
      ...project,
      id: "demo-halloween-rag",
      name: "Retrieval-Augmented Ghouling",
      portfolio: ""
    };
    const title = officialDemoHalloweenLogicTitle;
    const selection: Selection = {
      type: "projectNewResource",
      id: "runtime-logic",
      payload: {
        project: demoProject,
        projectId: demoProject.id,
        resourceType: "runtime-logic",
        category: "application",
        source: "globalSearchAipLogicApp",
        suggestedFileName: title
      }
    };
    vi.mocked(apiPost).mockImplementation(async (_url: string, body?: unknown) => {
      const payload = body as { title?: string; definition?: LogicDraftRecord["definition"] };
      const definition = payload.definition;
      if (!definition) throw new Error("Expected draft definition.");
      return {
        ok: true,
        generatedAt: "2026-06-21T00:00:00.000Z",
        draft: {
          draftId: "draft-haunted-house-monster-assignment",
          title: payload.title ?? title,
          definition,
          status: "draft",
          createdAt: "2026-06-21T00:00:00.000Z",
          updatedAt: "2026-06-21T00:00:00.000Z",
          validationProblems: []
        } satisfies LogicDraftRecord,
        resource: {
          resourceId: "runtime-logic-haunted-house-monster-assignment",
          projectId: demoProject.id,
          resourceType: "runtime-logic",
          name: payload.title ?? title,
          createdAt: "2026-06-21T00:00:00.000Z",
          updatedAt: "2026-06-21T00:00:00.000Z"
        } as PlatformProjectResourceRecord
      };
    });
    const container = await renderAipLogic({ projectContext: demoProject, selection });

    await act(async () => {
      requireElement<HTMLFormElement>(container, ".aip-logic-create-dialog")
        .dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
      await Promise.resolve();
    });

    expect(apiPost).toHaveBeenCalledWith(`/api/projects/${encodeURIComponent(demoProject.id)}/logic`, expect.objectContaining({
      title,
      definition: expect.objectContaining({
        title,
        blocks: [],
        outputs: [],
        tags: ["aip-logic"]
      })
    }));
    await vi.waitFor(
      () => expect(container.textContent).toContain("Semantic search"),
      { timeout: 15_000 }
    );
    expect(container.textContent).not.toContain("Retrieval augmented generation (RAG)");
    expect(container.textContent).toContain("Semantic search");
    expect(container.textContent).toContain("Run preview");
    expect(container.textContent).toContain("Add function inputs");
  });

  it("adds and renames a monster input on the saved demo draft", async () => {
    const demoProject = {
      ...project,
      id: "demo-halloween-rag",
      name: "Retrieval-Augmented Ghouling",
      portfolio: ""
    };
    const title = officialDemoHalloweenLogicTitle;
    const container = await renderSavedDemoLogic({ demoProject, title });

    await act(async () => {
      findButton(container, "Add function inputs").dispatchEvent(new MouseEvent("click", { bubbles: true }));
      await Promise.resolve();
    });

    const variableName = requireElement<HTMLInputElement>(container, "input[aria-label='Variable name']");
    await act(async () => {
      setNativeInputValue(variableName, "monster");
      variableName.dispatchEvent(new Event("input", { bubbles: true }));
      await Promise.resolve();
    });

    expect(container.textContent).toContain("monster");
    expect(requireElement<HTMLInputElement>(container, ".logic-run-input input").placeholder).toBe(createI18n("en-US").t("logic.noValueSet"));
    expect(requireElement<HTMLButtonElement>(container, ".logic-builder-input-type-button").textContent)
      .toContain("String");
  });
});

function renderDialog({
  fileName = "Loop transformation",
  fileNameSuggestions,
  mode,
  onSubmit
}: {
  fileName?: string;
  fileNameSuggestions?: readonly string[];
  mode?: "create" | "chooseLocation";
  onSubmit: () => void;
}): HTMLDivElement {
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  mountedRoots.push({ root, container });
  act(() => {
    root.render(
      <I18nProvider value={createI18n("en-US")}>
        <CreateLogicProjectDialog
          fileName={fileName}
          fileNameSuggestions={fileNameSuggestions}
          mode={mode}
          projectName="demo-manufacturing-ops"
          submitting={false}
          onClose={() => undefined}
          onFileNameChange={() => undefined}
          onSubmit={onSubmit}
        />
      </I18nProvider>
    );
  });
  return container;
}

async function renderAipLogic({
  error = null,
  loading = false,
  logic = emptyLogicRegistry,
  projectContext = project,
  selection
}: {
  error?: string | null;
  loading?: boolean;
  logic?: LogicRegistryResponse | null;
  projectContext?: FileExplorerRecord;
  selection: Selection;
}): Promise<HTMLDivElement> {
  vi.mocked(apiGet).mockClear();
  vi.mocked(apiPost).mockClear();
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  mountedRoots.push({ root, container });

  await act(async () => {
    root.render(
      <I18nProvider value={createI18n("en-US")}>
        <AipLogic
          actions={null}
          aipControl={null}
          authSession={null}
          error={error}
          loading={loading}
          logic={logic}
          ontology={null}
          projectContext={projectContext}
          query=""
          selection={selection}
          onCreateActionType={() => undefined}
          onOpenAipControl={() => undefined}
          onSelect={() => undefined}
        />
      </I18nProvider>
    );
  });

  await act(async () => {
    await Promise.resolve();
  });
  return container;
}

async function renderSavedDemoLogic({
  demoProject,
  title
}: {
  demoProject: FileExplorerRecord;
  title: string;
}): Promise<HTMLDivElement> {
  const selection: Selection = {
    type: "projectNewResource",
    id: "runtime-logic",
    payload: {
      project: demoProject,
      projectId: demoProject.id,
      resourceType: "runtime-logic",
      category: "application",
      source: "globalSearchAipLogicApp",
      suggestedFileName: title
    }
  };
  vi.mocked(apiPost).mockImplementation(async (_url: string, body?: unknown) => {
    const payload = body as { title?: string; definition?: LogicDraftRecord["definition"] };
    const definition = payload.definition;
    if (!definition) throw new Error("Expected draft definition.");
    return {
      ok: true,
      generatedAt: "2026-06-21T00:00:00.000Z",
      draft: {
        draftId: "draft-haunted-house-monster-assignment",
        title: payload.title ?? title,
        definition,
        status: "draft",
        createdAt: "2026-06-21T00:00:00.000Z",
        updatedAt: "2026-06-21T00:00:00.000Z",
        validationProblems: []
      } satisfies LogicDraftRecord,
      resource: {
        resourceId: "runtime-logic-haunted-house-monster-assignment",
        projectId: demoProject.id,
        resourceType: "runtime-logic",
        name: payload.title ?? title,
        createdAt: "2026-06-21T00:00:00.000Z",
        updatedAt: "2026-06-21T00:00:00.000Z"
      } as PlatformProjectResourceRecord
    };
  });
  const container = await renderAipLogic({ projectContext: demoProject, selection });

  await act(async () => {
    requireElement<HTMLFormElement>(container, ".aip-logic-create-dialog")
      .dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    await Promise.resolve();
  });
  await vi.waitFor(
    () => expect(container.textContent).toContain("Add function inputs"),
    { timeout: 15_000 }
  );
  return container;
}

function requireElement<T extends Element>(container: ParentNode, selector: string): T {
  const element = container.querySelector<T>(selector);
  if (!element) throw new Error(`Expected element ${selector}`);
  return element;
}

function findButton(container: ParentNode, text: string): HTMLButtonElement {
  const button = Array.from(container.querySelectorAll<HTMLButtonElement>("button")).find((candidate) =>
    candidate.textContent?.includes(text)
  );
  if (!button) throw new Error(`Expected button ${text}`);
  return button;
}

function setNativeInputValue(input: HTMLInputElement, value: string): void {
  const valueSetter = Object.getOwnPropertyDescriptor(input.constructor.prototype, "value")?.set;
  valueSetter?.call(input, value);
}

const project: FileExplorerRecord = {
  id: "project-1",
  kind: "project",
  name: "Project One",
  portfolio: "Manufacturing",
  role: "owner",
  lastViewed: "2026-06-15T00:00:00.000Z",
  icon: "folder-open"
};

const emptyLogicRegistry: LogicRegistryResponse = {
  ok: true,
  generatedAt: "2026-06-15T00:00:00.000Z",
  version: "test",
  functions: [],
  evalSuites: [],
  gaps: [],
  nextActions: []
};

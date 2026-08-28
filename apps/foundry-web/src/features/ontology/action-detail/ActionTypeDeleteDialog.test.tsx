// @vitest-environment happy-dom

import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { FoundryConfigDraftRecord } from "#shared/foundry-config";
import { createI18n } from "../../../i18n";
import { I18nProvider } from "../../../i18n/context";
import { ActionTypeDeleteDialog } from "./ActionTypeDeleteDialog";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const apiMock = vi.hoisted(() => ({ apiPost: vi.fn() }));

vi.mock("../../../shared/api", async (importOriginal) => ({
  ...await importOriginal<typeof import("../../../shared/api")>(),
  apiPost: apiMock.apiPost
}));

vi.mock("@blueprintjs/core", async () => {
  const React = await import("react");
  const passthrough = ({ children, className }: { children?: ReactNode; className?: string }) =>
    React.createElement("div", { className }, children);
  return {
    Button: ({ children, disabled, loading, onClick, text }: {
      children?: ReactNode;
      disabled?: boolean;
      loading?: boolean;
      onClick?: () => void;
      text?: ReactNode;
    }) => React.createElement("button", { disabled: disabled || loading, onClick }, text ?? children),
    Callout: ({ children, title }: { children?: ReactNode; title?: ReactNode }) =>
      React.createElement("aside", null, React.createElement("strong", null, title), children),
    Dialog: ({ children, isOpen, title }: { children?: ReactNode; isOpen?: boolean; title?: ReactNode }) =>
      isOpen ? React.createElement("section", null, React.createElement("h2", null, title), children) : null,
    DialogBody: passthrough,
    DialogFooter: ({ actions }: { actions?: ReactNode }) => React.createElement("footer", null, actions),
    Icon: () => null,
    Tag: passthrough
  };
});

let root: Root | undefined;
let container: HTMLDivElement | undefined;

beforeEach(() => {
  apiMock.apiPost.mockReset();
});

afterEach(() => {
  if (root) act(() => root?.unmount());
  container?.remove();
  root = undefined;
  container = undefined;
  vi.clearAllMocks();
});

describe("ActionTypeDeleteDialog", () => {
  it("preflights one action type before creating a governed deletion proposal", async () => {
    apiMock.apiPost
      .mockResolvedValueOnce(preflight(true))
      .mockResolvedValueOnce({ draft: { draftId: "delete-draft-1" } });
    const onCreated = vi.fn<(draft: FoundryConfigDraftRecord) => void>();
    renderDialog(onCreated);

    await flushEffects();

    expect(apiMock.apiPost).toHaveBeenNthCalledWith(
      1,
      "/api/foundry-config/drafts/ontology-resources/delete/preflight",
      {
        projectId: "project-1",
        objectTypeIds: [],
        actionTypeIds: ["ontology:Incident:create"],
        linkTypeIds: []
      },
      { signal: expect.any(AbortSignal) }
    );
    expect(container?.textContent).toContain("Incident creation");
    expect(container?.textContent).toContain("ontology:Incident:create");

    const createButton = [...(container?.querySelectorAll("button") ?? [])]
      .find((button) => button.textContent === "Create deletion proposal");
    expect(createButton?.disabled).toBe(false);
    await act(async () => {
      createButton?.click();
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(apiMock.apiPost).toHaveBeenNthCalledWith(
      2,
      "/api/foundry-config/drafts/ontology-resources/delete",
      expect.objectContaining({
        projectId: "project-1",
        objectTypeIds: [],
        actionTypeIds: ["ontology:Incident:create"],
        linkTypeIds: []
      })
    );
    expect(onCreated).toHaveBeenCalledWith(expect.objectContaining({ draftId: "delete-draft-1" }));
  });

  it("keeps proposal creation disabled when dependency policy blocks deletion", async () => {
    apiMock.apiPost.mockResolvedValueOnce(preflight(false));
    renderDialog(vi.fn());

    await flushEffects();

    expect(container?.textContent).toContain("Application dependency");
    const createButton = [...(container?.querySelectorAll("button") ?? [])]
      .find((button) => button.textContent === "Create deletion proposal");
    expect(createButton?.disabled).toBe(true);
  });
});

function renderDialog(onCreated: (draft: FoundryConfigDraftRecord) => void | Promise<void>) {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => {
    root?.render(
      <I18nProvider value={createI18n("en-US")}>
        <ActionTypeDeleteDialog
          actionTypeId="ontology:Incident:create"
          displayName="Incident creation"
          isOpen
          projectId="project-1"
          onClose={vi.fn()}
          onCreated={onCreated}
        />
      </I18nProvider>
    );
  });
}

async function flushEffects() {
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });
}

function preflight(canCreateDraft: boolean) {
  return {
    ok: true,
    kind: "foundry_config_ontology_resources_delete_preflight",
    generatedAt: "2026-08-25T00:00:00.000Z",
    objectTypes: [],
    actionTypes: [{
      actionTypeId: "ontology:Incident:create",
      actionTypeLabel: "Incident creation",
      objectTypeIds: ["Incident"]
    }],
    canCreateDraft,
    deletionImpact: {
      objectTypeIds: [],
      actionTypeIds: ["ontology:Incident:create"],
      linkTypeIds: [],
      objectTypeCount: 1,
      actionTypeCount: 1,
      linkTypeCount: 0,
      resourceCount: 1,
      queryPatternCount: 0,
      deletionPolicy: {
        blockingDependencies: canCreateDraft ? [] : [{ id: "app-1", label: "Application dependency" }],
        transitionTasks: []
      }
    },
    validation: {
      ok: canCreateDraft,
      checkedAt: "2026-08-25T00:00:00.000Z",
      errors: [],
      warnings: []
    }
  };
}

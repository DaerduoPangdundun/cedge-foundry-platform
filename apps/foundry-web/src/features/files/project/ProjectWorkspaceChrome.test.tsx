// @vitest-environment happy-dom

import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";
import { ProductContextActionsProvider } from "../../../components/layout/ProductContextActions";
import type { FileExplorerRecord } from "../../../shared/types";
import { ProjectWorkspaceSidebar, ProjectWorkspaceTopbar, type ProjectWorkspaceText } from "./ProjectWorkspaceChrome";

const i18nTest = vi.hoisted(() => ({ t: (key: string) => key }));

vi.mock("@blueprintjs/core", () => ({
  Icon: ({ icon }: { icon: string }) => <span className="bp6-icon" data-icon={icon} />
}));

vi.mock("../../../i18n/context", () => ({
  useI18n: () => i18nTest
}));

afterEach(() => {
  document.body.innerHTML = "";
});

it("keeps the product crumb stable across equivalent parent renders", async () => {
  const setActions = vi.fn();
  const setCrumb = vi.fn();
  const setMenu = vi.fn();
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  const project = {
    icon: "briefcase",
    id: "project-1",
    kind: "project",
    name: "Project 1",
    portfolio: "default",
    role: "owner"
  } as FileExplorerRecord;

  function render() {
    root.render(
      <ProductContextActionsProvider
        setActions={setActions}
        setCrumb={setCrumb}
        setMenu={setMenu}
      >
        <ProjectWorkspaceTopbar
          activeProject={project}
          activeProjectDisplayName="Project 1"
          canManageActiveProject
          currentFolderPath={[]}
          inlineRenameRevision="none"
          onBackToFolder={() => undefined}
          renderInlineRenameControl={(_target, _source, value) => <span>{value}</span>}
        />
      </ProductContextActionsProvider>
    );
  }

  await act(async () => {
    render();
  });
  const callsAfterMount = setCrumb.mock.calls.length;

  await act(async () => {
    render();
  });

  expect(callsAfterMount).toBeGreaterThan(0);
  expect(setCrumb).toHaveBeenCalledTimes(callsAfterMount);

  const crumbHost = document.createElement("div");
  document.body.append(crumbHost);
  const crumbRoot = createRoot(crumbHost);
  const crumb = setCrumb.mock.calls.at(-1)?.[0];
  await act(async () => {
    crumbRoot.render(crumb);
  });

  expect(crumbHost.textContent).toBe("Project 1");
  expect(crumbHost.querySelector('[data-icon="home"]')).toBeNull();

  await act(async () => {
    crumbRoot.unmount();
    root.unmount();
  });
});

it("renders the official project navigation hierarchy with one active item", async () => {
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  const project = {
    description: "Project description",
    icon: "briefcase",
    id: "project-1",
    kind: "project",
    name: "Project 1",
    portfolio: "default",
    role: "owner"
  } as FileExplorerRecord;
  const text: ProjectWorkspaceText = {
    autosaved: "Autosaved",
    coverPage: "Cover page",
    enterDescription: "Enter description",
    externalReferences: "External references",
    fileReferences: "File references",
    files: "Files",
    preview: "Preview",
    projectWorkspace: "Project workspace",
    references: "References",
    trash: "Trash"
  };

  await act(async () => {
    root.render(
      <ProjectWorkspaceSidebar
        activeProject={project}
        activeProjectDisplayName="Project 1"
        activeView="files"
        onOpenAutosaved={() => undefined}
        onOpenCover={() => undefined}
        onOpenExternalReferences={() => undefined}
        onOpenFileReferences={() => undefined}
        onOpenFiles={() => undefined}
        onOpenTrash={() => undefined}
        text={text}
      />
    );
  });

  const nav = host.querySelector("nav");
  const sectionLabels = Array.from(host.querySelectorAll(".project-side-section-label"));
  const referencesGroup = host.querySelector(".project-side-group");
  const activeButtons = Array.from(host.querySelectorAll("button.active"));

  expect(nav?.textContent).toContain("PreviewCover pageProject workspaceFilesAutosavedReferencesFile referencesExternal referencesTrash");
  expect(sectionLabels.map((label) => label.textContent)).toEqual(["Preview", "Project workspace"]);
  expect(referencesGroup?.firstElementChild?.textContent).toBe("References");
  expect(referencesGroup?.lastElementChild?.classList.contains("bp6-icon")).toBe(true);
  expect(activeButtons).toHaveLength(1);
  expect(activeButtons[0]?.textContent).toContain("Files");

  await act(async () => {
    root.unmount();
  });
});

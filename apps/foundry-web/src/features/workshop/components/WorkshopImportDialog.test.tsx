// @ts-nocheck -- restored legacy Workshop UI baseline; migrate to canonical contracts before activation.
// @vitest-environment happy-dom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createI18n } from "../../../i18n";
import { I18nProvider } from "../../../i18n/context";
import { WorkshopImportDialog } from "./WorkshopImportDialog";

const projectId = "project-item-5d38fcb6";
const availableObjectTypeIds = [
  "SchoolFamilyProfile", "StudentSupportProfile", "AdmissionsCommunication",
  "CrmProfileUpdateProposal", "SchoolPolicyDocument", "SchoolPolicyClause",
  "InternationalSchoolApplication", "ApplicationEvidenceItem",
  "OfficialInternationalSchoolRecord", "AgentAudioReviewProposal",
  "ComplexAdmissionsCase", "ComplexCaseEvidence"
];

describe("WorkshopImportDialog", () => {
  const roots: Array<ReturnType<typeof createRoot>> = [];

  afterEach(() => {
    roots.splice(0).forEach((root) => act(() => root.unmount()));
    document.body.innerHTML = "";
  });

  it("previews and imports a validated Workshop blueprint", async () => {
    const onImport = vi.fn();
    const container = document.createElement("div");
    document.body.append(container);
    const root = createRoot(container);
    roots.push(root);
    act(() => root.render(
      <I18nProvider value={createI18n("en-US")}>
        <WorkshopImportDialog
          availableObjectTypeIds={availableObjectTypeIds}
          projectId={projectId}
          onClose={vi.fn()}
          onImport={onImport}
        />
      </I18nProvider>
    ));

    const text = readFileSync(resolve(process.cwd(), "docs/workshop/hk-school-operations-workshop-draft.json"), "utf8");
    const file = new File([text], "hk-school-workshop.json", { type: "application/json" });
    Object.defineProperty(file, "text", { value: async () => text });
    const input = document.querySelector<HTMLInputElement>('input[type="file"]');
    Object.defineProperty(input, "files", { configurable: true, value: [file] });
    await act(async () => input?.dispatchEvent(new Event("change", { bubbles: true })));

    expect(document.body.textContent).toContain("7 pages");
    expect(document.body.textContent).toContain("36 widgets");
    const importButton = [...document.querySelectorAll("button")]
      .find((button) => button.textContent === "Create imported draft");
    act(() => importButton?.click());
    expect(onImport).toHaveBeenCalledWith(expect.objectContaining({
      id: "hk-school-operations-workshop",
      layout: expect.objectContaining({ pages: expect.any(Array) })
    }), "hk-school-workshop.json");
  });

  it("rejects non-JSON files before reading", async () => {
    const container = document.createElement("div");
    document.body.append(container);
    const root = createRoot(container);
    roots.push(root);
    act(() => root.render(
      <I18nProvider value={createI18n("en-US")}>
        <WorkshopImportDialog
          availableObjectTypeIds={availableObjectTypeIds}
          projectId={projectId}
          onClose={vi.fn()}
          onImport={vi.fn()}
        />
      </I18nProvider>
    ));
    const file = new File(["not json"], "draft.txt", { type: "text/plain" });
    const input = document.querySelector<HTMLInputElement>('input[type="file"]');
    Object.defineProperty(input, "files", { configurable: true, value: [file] });
    await act(async () => input?.dispatchEvent(new Event("change", { bubbles: true })));
    expect(document.body.textContent).toContain("Choose a .json Workshop draft file.");
  });
});

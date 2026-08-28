// @vitest-environment happy-dom

import { act } from "react";
import type { ButtonHTMLAttributes, HTMLAttributes, InputHTMLAttributes, ReactNode, SelectHTMLAttributes } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createI18n } from "../../../i18n";
import { I18nProvider } from "../../../i18n/context";
import type { LinkType, ObjectType } from "../../../shared/types";
import { LinkTypeDetail } from "./LinkTypeDetail";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock("@blueprintjs/core", async () => {
  const React = await import("react");
  const Alert = ({
    cancelButtonText,
    children,
    confirmButtonText,
    isOpen,
    onCancel,
    onConfirm
  }: {
    cancelButtonText?: ReactNode;
    children?: ReactNode;
    confirmButtonText?: ReactNode;
    isOpen?: boolean;
    onCancel?: () => void;
    onConfirm?: () => void;
  }) => isOpen
    ? React.createElement(
        "div",
        { role: "alertdialog" },
        children,
        React.createElement("button", { onClick: onCancel }, cancelButtonText),
        React.createElement("button", { onClick: onConfirm }, confirmButtonText)
      )
    : null;
  const Button = ({ children, text, ...props }: ButtonHTMLAttributes<HTMLButtonElement> & { text?: ReactNode }) =>
    React.createElement("button", props, children ?? text);
  const Callout = ({ children, title }: { children?: ReactNode; title?: ReactNode }) =>
    React.createElement("div", null, title, children);
  const FileInput = ({ buttonText, inputProps, onInputChange, text }: {
    buttonText?: ReactNode;
    inputProps?: React.InputHTMLAttributes<HTMLInputElement>;
    onInputChange?: React.ChangeEventHandler<HTMLInputElement>;
    text?: ReactNode;
  }) => React.createElement("label", null,
    React.createElement("span", null, text ?? buttonText),
    React.createElement("input", { ...inputProps, onChange: onInputChange, type: "file" })
  );
  const HTMLSelect = ({ fill: _fill, options, ...props }: SelectHTMLAttributes<HTMLSelectElement> & { fill?: boolean; options?: Array<{ label: string; value: string }> }) =>
    React.createElement("select", props, options?.map((option) =>
      React.createElement("option", { key: option.value, value: option.value }, option.label)));
  const Icon = ({ icon, ...props }: HTMLAttributes<HTMLSpanElement> & { icon?: string }) =>
    React.createElement("span", { "data-icon": icon, ...props });
  const InputGroup = ({ fill: _fill, ...props }: InputHTMLAttributes<HTMLInputElement> & { fill?: boolean }) =>
    React.createElement("input", props);
  const Spinner = () => React.createElement("span", null, "loading");
  const Tag = ({ children }: { children?: ReactNode }) => React.createElement("span", null, children);
  const Menu = ({ children }: { children?: ReactNode }) => React.createElement("div", null, children);
  const MenuItem = ({ onClick, text }: { onClick?: () => void; text?: ReactNode }) =>
    React.createElement("button", { onClick }, text);
  const Popover = ({ children, content }: { children?: ReactNode; content?: ReactNode }) =>
    React.createElement("div", null, children, content);
  return {
    Alert,
    Button,
    Callout,
    FileInput,
    HTMLSelect,
    Icon,
    InputGroup,
    Intent: { DANGER: "danger", PRIMARY: "primary", SUCCESS: "success", WARNING: "warning" },
    Menu,
    MenuItem,
    Popover,
    Spinner,
    Tag
  };
});

let root: Root | undefined;
let container: HTMLDivElement | undefined;

afterEach(() => {
  if (root) act(() => root?.unmount());
  container?.remove();
  vi.unstubAllGlobals();
  root = undefined;
  container = undefined;
});

describe("LinkTypeDetail", () => {
  it("distinguishes required missing plural metadata from a non-applicable link side", () => {
    container = document.createElement("div");
    container.innerHTML = '<aside><div data-ontology-detail-navigation-slot></div></aside><div data-content></div>';
    document.body.appendChild(container);
    root = createRoot(container.querySelector<HTMLElement>("[data-content]")!);

    act(() => {
      root?.render(
        <I18nProvider value={createI18n("en-US")}>
          <LinkTypeDetail
            dataSources={[]}
            link={{
              id: "movement-vessel",
              label: "Movement vessel",
              from: "movement",
              to: "vessel",
              cardinality: "many_to_one",
              fromSide: {
                objectTypeId: "movement",
                displayName: "Movement",
                apiName: "movements",
                visibility: "normal"
              },
              toSide: {
                objectTypeId: "vessel",
                displayName: "Vessel",
                apiName: "vessel",
                visibility: "normal"
              },
              dataSources: [],
              description: "",
              resolverTools: [],
              implemented: true
            } as LinkType}
            objectTypes={[
              { id: "movement", name: "Movement", label: "Movement", description: "", category: "event", primaryKey: "id", displayField: "id", dataSources: [], tools: [], properties: [] },
              { id: "vessel", name: "Vessel", label: "Vessel", description: "", category: "asset", primaryKey: "id", displayField: "id", dataSources: [], tools: [], properties: [] }
            ] as ObjectType[]}
            saving={false}
            onBack={vi.fn()}
          />
        </I18nProvider>
      );
    });

    const pluralValues = [...container.querySelectorAll(".link-configuration-card dd")]
      .filter((value) => value.previousElementSibling?.textContent === "Plural display name")
      .map((value) => value.textContent);
    expect(pluralValues).toEqual(["Not configured · Required", "n/a"]);
    expect(container.textContent).toContain("Many-to-one");
    expect(container.textContent).not.toContain("many to one");
  });

  it("uses the Ontology Manager navigation slot instead of rendering a nested sidebar", () => {
    container = document.createElement("div");
    container.innerHTML = '<aside class="left-rail"><div data-ontology-detail-navigation-slot></div></aside><div data-content></div>';
    document.body.appendChild(container);
    root = createRoot(container.querySelector<HTMLElement>("[data-content]")!);

    const onOpenObjectType = vi.fn();
    act(() => {
      root?.render(
        <I18nProvider value={createI18n("en-US")}>
          <LinkTypeDetail
            dataSources={[{ id: "registry-source" } as never]}
            link={{
              id: "ai-model-powers-vector-index",
              label: "AI Model powers Vector Index",
              from: "ai-model",
              to: "vector-index",
              cardinality: "one_to_many",
              dataSources: ["registry-source"],
              description: "",
              resolverTools: [],
              implemented: true
            } as LinkType}
            objectTypes={[
              { id: "ai-model", name: "AI Model", label: "AI Model", description: "", category: "model", primaryKey: "id", displayField: "id", dataSources: [], tools: [], properties: [] },
              { id: "vector-index", name: "Vector Index", label: "Vector Index", description: "", category: "data", primaryKey: "id", displayField: "id", dataSources: [], tools: [], properties: [] }
            ] as ObjectType[]}
            saving={false}
            onBack={vi.fn()}
            onOpenObjectType={onOpenObjectType}
          />
        </I18nProvider>
      );
    });

    const slot = container.querySelector("[data-ontology-detail-navigation-slot]");
    expect(slot?.querySelector(".link-detail-navigation")).not.toBeNull();
    expect(slot?.textContent).toContain("AI Model ↔ Vector Index");
    expect(slot?.textContent).toContain("Overview");
    expect(slot?.textContent).toContain("Security");
    expect(container.querySelector(".link-detail-sidebar")).toBeNull();
    expect(container.querySelector(".link-detail-main")).not.toBeNull();
    expect(container.textContent).toContain("Ready");
    expect(container.textContent).toContain("Keep existing mapping");
    expect(container.textContent).toContain("The published cardinality and mapping stay unchanged.");
    expect(container.textContent).not.toContain("Use a join table datasource for a many-to-many relationship.");
    expect(container.textContent).not.toContain("Source property");
    expect(container.textContent).not.toContain("Target property");

    const endpointButtons = [...container.querySelectorAll<HTMLButtonElement>(".link-detail-header__endpoint")];
    act(() => endpointButtons[0]?.click());
    act(() => endpointButtons[1]?.click());
    expect(onOpenObjectType.mock.calls.map(([objectType]) => objectType.id)).toEqual([
      "ai-model",
      "vector-index"
    ]);
  });

  it("shows governed writeback readiness instead of an unconditional unavailable state", () => {
    container = document.createElement("div");
    container.innerHTML = '<aside><div data-ontology-detail-navigation-slot></div></aside><div data-content></div>';
    document.body.appendChild(container);
    root = createRoot(container.querySelector<HTMLElement>("[data-content]")!);

    act(() => {
      root?.render(
        <I18nProvider value={createI18n("en-US")}>
          <LinkTypeDetail
            dataSources={[]}
            link={{
              id: "asset-work-order",
              label: "Asset work order",
              from: "asset",
              to: "work-order",
              cardinality: "many_to_many",
              joinMethod: "dataset",
              datasetJoin: {
                dataSourceId: "dataset:project-one:asset-work-order",
                fromColumn: "asset_id",
                fromProperty: "asset_id",
                toColumn: "work_order_id",
                toProperty: "work_order_id",
                generatedResource: {
                  projectId: "project-one",
                  resourceId: "asset-work-order",
                  resourceName: "Asset work orders"
                }
              },
              dataSources: ["dataset:project-one:asset-work-order"],
              description: "",
              resolverTools: [],
              implemented: true
            } as LinkType}
            objectTypes={[]}
            saving={false}
            onBack={vi.fn()}
          />
        </I18nProvider>
      );
    });

    const security = [...container.querySelectorAll("button")]
      .find((button) => button.textContent?.includes("Security"));
    act(() => security?.click());

    expect(container.textContent).toContain("Writeback readiness");
    expect(container.textContent).toContain("Ready");
    expect(container.textContent).toContain("candidate, approval, and activation workflow");
    expect(container.textContent).not.toContain("Not available");
  });

  it("labels legacy arbitrary-property joins as unsupported instead of foreign keys", () => {
    container = document.createElement("div");
    container.innerHTML = '<aside><div data-ontology-detail-navigation-slot></div></aside><div data-content></div>';
    document.body.appendChild(container);
    root = createRoot(container.querySelector<HTMLElement>("[data-content]")!);

    act(() => {
      root?.render(
        <I18nProvider value={createI18n("en-US")}>
          <LinkTypeDetail
            dataSources={[]}
            link={{
              id: "asset-status-work-order",
              label: "Asset status work order",
              from: "asset",
              to: "work-order",
              cardinality: "one_to_many",
              joinMethod: "property",
              sourceProperty: "status",
              targetProperty: "status",
              dataSources: [],
              description: "",
              resolverTools: [],
              implemented: true
            } as LinkType}
            objectTypes={[]}
            saving={false}
            onBack={vi.fn()}
          />
        </I18nProvider>
      );
    });

    expect(container.textContent).toContain("legacy arbitrary-property join");
    expect(container.textContent).not.toContain("Choose the object types to link and the properties used as the governed foreign key.");
  });

  it("submits generated join rows as inactive approval candidates", async () => {
    const emptySnapshot = {
      ok: true,
      kind: "platform_generated_join_table_maintenance",
      generatedAt: "2026-07-28T12:00:00.000Z",
      resource: {
        projectId: "project-one",
        resourceId: "asset-work-order-join",
        name: "Asset work orders",
        updatedAt: "2026-07-28T12:00:00.000Z",
        updatedBy: "modeler"
      },
      contract: {
        version: 1,
        linkId: "asset-work-order",
        dataSourceId: "dataset:project-one:asset-work-order-join",
        columns: ["asset_id", "work_order_id"]
      },
      rows: [],
      quality: { status: "empty", rowCount: 0, pageRowCount: 0, issues: [] },
      relationship: {
        fromObjectTypeId: "Asset",
        fromPropertyId: "assetId",
        toObjectTypeId: "WorkOrder",
        toPropertyId: "workOrderId"
      },
      referenceValidation: {
        status: "empty",
        checkedValues: 0,
        source: "object_index_projection",
        issues: []
      },
      page: { limit: 200, truncated: false },
      revision: 0
    };
    const fetchMock = vi.fn(async (path: string, init?: RequestInit) => {
      if (path.endsWith("/candidates") && init?.method === "POST") {
        const request = JSON.parse(String(init.body)) as { baseRevision: number };
        expect(request.baseRevision).toBe(0);
        return new Response(JSON.stringify({
          ok: true,
          kind: "platform_generated_join_table_candidate_batch",
          generatedAt: "2026-07-28T12:01:00.000Z",
          candidate: {
            candidateId: "candidate-1",
            activationStatus: "draft",
            requestedAt: "2026-07-28T12:01:00.000Z",
            requestedBy: "modeler",
            baseRevision: 0,
            mutationCount: 0,
            contentDigest: "0".repeat(64)
          }
        }), { status: 201, headers: { "content-type": "application/json" } });
      }
      if (path.endsWith("/candidates/candidate-1/mutations") && init?.method === "POST") {
        const request = JSON.parse(String(init.body)) as { expectedMutationCount: number; mutations: unknown[] };
        expect(request.expectedMutationCount).toBe(0);
        expect(request.mutations).toEqual([{ operation: "upsert", fromValue: "A-1", toValue: "WO-1" }]);
        return jsonResponse({ candidate: {
          candidateId: "candidate-1", activationStatus: "draft", requestedAt: emptySnapshot.generatedAt,
          baseRevision: 0, mutationCount: 1, contentDigest: "1".repeat(64)
        }});
      }
      if (path.endsWith("/candidates/candidate-1/seal") && init?.method === "POST") {
        return jsonResponse({ candidate: {
          candidateId: "candidate-1", approvalId: "approval-1", approvalStatus: "pending",
          activationStatus: "awaiting_review", requestedAt: emptySnapshot.generatedAt,
          baseRevision: 0, mutationCount: 1, contentDigest: "1".repeat(64)
        }});
      }
      if (path.endsWith("/candidates")) {
        return new Response(JSON.stringify({
          ok: true,
          kind: "platform_generated_join_table_candidates",
          generatedAt: emptySnapshot.generatedAt,
          projectId: "project-one",
          resourceId: "asset-work-order-join",
          candidates: []
        }), { status: 200, headers: { "content-type": "application/json" } });
      }
      return new Response(JSON.stringify(emptySnapshot), {
        status: 200,
        headers: { "content-type": "application/json" }
      });
    });
    vi.stubGlobal("fetch", fetchMock);
    container = document.createElement("div");
    container.innerHTML = '<aside><div data-ontology-detail-navigation-slot></div></aside><div data-content></div>';
    document.body.appendChild(container);
    root = createRoot(container.querySelector<HTMLElement>("[data-content]")!);

    await act(async () => {
      root?.render(
        <I18nProvider value={createI18n("en-US")}>
          <LinkTypeDetail
            dataSources={[]}
            link={{
              id: "asset-work-order",
              label: "Asset work order",
              from: "asset",
              to: "work-order",
              cardinality: "many_to_many",
              joinMethod: "dataset",
              datasetJoin: {
                dataSourceId: "dataset:project-one:asset-work-order-join",
                fromColumn: "asset_id",
                fromProperty: "asset_id",
                toColumn: "work_order_id",
                toProperty: "work_order_id",
                generatedResource: {
                  projectId: "project-one",
                  resourceId: "asset-work-order-join",
                  resourceName: "Asset work orders"
                }
              },
              dataSources: ["dataset:project-one:asset-work-order-join"],
              description: "",
              resolverTools: [],
              implemented: true
            } as LinkType}
            objectTypes={[
              { id: "asset", name: "Asset", label: "Asset", description: "", category: "asset", primaryKey: "asset_id", displayField: "asset_id", dataSources: [], tools: [], properties: [] },
              { id: "work-order", name: "Work order", label: "Work order", description: "", category: "work", primaryKey: "work_order_id", displayField: "work_order_id", dataSources: [], tools: [], properties: [] }
            ] as ObjectType[]}
            saving={false}
            onBack={vi.fn()}
          />
        </I18nProvider>
      );
    });

    const datasources = [...container.querySelectorAll("button")]
      .find((button) => button.textContent?.includes("Datasources"));
    await act(async () => {
      datasources?.click();
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(container.textContent).toContain("Relationship data maintenance");
    expect(container.textContent).toContain("0 rows");
    expect(container.textContent).toContain("rev 0");

    const addRow = [...container.querySelectorAll("button")]
      .find((button) => button.textContent === "Add row");
    act(() => addRow?.click());
    const inputs = [...container.querySelectorAll<HTMLInputElement>(".generated-join-maintenance__table input")];
    act(() => {
      setInputValue(inputs[0]!, "A-1");
      setInputValue(inputs[1]!, "WO-1");
    });
    const requestApproval = [...container.querySelectorAll<HTMLButtonElement>("button")]
      .find((button) => button.textContent === "Request approval");
    expect(requestApproval?.disabled).toBe(false);
    await act(async () => {
      requestApproval?.click();
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/v1/projects/project-one/resources/asset-work-order-join/generated-join-table/candidates",
      expect.objectContaining({ method: "POST" })
    );
    expect(fetchMock.mock.calls.some((call) => call[1]?.method === "PUT")).toBe(false);
    expect(container.textContent).toContain("awaiting_review");
    expect(container.textContent).toContain("candidate-1");
    expect(container.textContent).toContain("0 rows");
  });

  it("links Link Type approval state to immutable publication evidence", async () => {
    const linkResource = { kind: "link_type", id: "decision-portcall", label: "Decision case port call" };
    const mergeChecks = {
      projectPermissioning: "passed",
      conflicts: "passed",
      validation: "passed",
      schemaMigrations: "passed",
      approvals: "passed",
      ready: true
    };
    const workingStateBase = {
      draftKind: "ontology",
      title: "Decision port call",
      projectId: "project-one",
      baseVersion: "ontology-base",
      currentVersion: "ontology-base",
      revision: 2,
      stale: false,
      rebaseRequired: false,
      affectedResources: [linkResource],
      changes: {},
      conflicts: [],
      breakingChanges: [],
      schemaMigrationIssues: [],
      protectionPolicies: [{
        policyId: "policy-one",
        resource: linkResource,
        permissionModel: "project",
        protected: true,
        requiredApprovals: 1,
        requireDistinctApprover: true
      }],
      resourceReviews: [{
        resource: linkResource,
        reviewer: "reviewer-one",
        decision: "approved",
        decidedAt: "2026-07-28T02:00:00.000Z"
      }],
      policyIssues: [],
      mergeChecks,
      canRequestReview: true,
      canPublish: true,
      createdAt: "2026-07-28T01:00:00.000Z",
      createdBy: "modeler"
    };
    const fetchMock = vi.fn(async (path: string) => {
      if (path.includes("/history?")) {
        return new Response(JSON.stringify({
          ok: true,
          kind: "ontology_working_state_history",
          generatedAt: "2026-07-28T03:00:01.000Z",
          workingStateId: "published-draft",
          events: [{
            eventId: "event-one",
            eventType: "draft.published",
            workingStateId: "published-draft",
            actor: "publisher",
            createdAt: "2026-07-28T03:00:00.000Z",
            payload: {
              ontologyVersionId: "ontology-version-one",
              publishedVersion: "foundry-config-v1"
            }
          }]
        }), { status: 200, headers: { "content-type": "application/json" } });
      }
      if (path.includes("/versions?")) {
        return new Response(JSON.stringify({
          ok: true,
          kind: "ontology_versions",
          generatedAt: "2026-07-28T03:00:01.000Z",
          activeVersion: {
            versionId: "ontology-version-one",
            activatedAt: "2026-07-28T03:00:00.000Z",
            activatedBy: "publisher"
          },
          versions: [{
            versionId: "ontology-version-one",
            state: "active",
            registryBaseVersion: "ontology-base",
            contentHash: "a".repeat(64),
            workingStateId: "published-draft",
            workingStateRevision: 2,
            publishedAt: "2026-07-28T03:00:00.000Z",
            publishedBy: "publisher",
            affectedResources: [linkResource],
            definitionCount: 1,
            sourceMappingIds: [],
            changeSet: { publishedVersion: "foundry-config-v1" }
          }]
        }), { status: 200, headers: { "content-type": "application/json" } });
      }
      return new Response(JSON.stringify({
        ok: true,
        kind: "ontology_working_states",
        generatedAt: "2026-07-28T03:00:01.000Z",
        currentVersion: "ontology-version-one",
        summary: { total: 2, draft: 0, validated: 0, inReview: 1, conflicted: 0, published: 1, rejected: 0 },
        workingStates: [{
          ...workingStateBase,
          workingStateId: "pending-draft",
          workingVersion: "pending-draft:r2",
          phase: "in_review",
          updatedAt: "2026-07-28T04:00:00.000Z"
        }, {
          ...workingStateBase,
          workingStateId: "published-draft",
          workingVersion: "published-draft:r2",
          phase: "published",
          updatedAt: "2026-07-28T03:00:00.000Z",
          publishedAt: "2026-07-28T03:00:00.000Z",
          publishedBy: "publisher",
          publishedVersion: "foundry-config-v1"
        }]
      }), { status: 200, headers: { "content-type": "application/json" } });
    });
    vi.stubGlobal("fetch", fetchMock);
    const onOpenReviewDraft = vi.fn();
    container = document.createElement("div");
    container.innerHTML = '<aside><div data-ontology-detail-navigation-slot></div></aside><div data-content></div>';
    document.body.appendChild(container);
    root = createRoot(container.querySelector<HTMLElement>("[data-content]")!);

    await act(async () => {
      root?.render(
        <I18nProvider value={createI18n("en-US")}>
          <LinkTypeDetail
            dataSources={[]}
            link={{
              id: "decision-portcall",
              label: "Decision case port call",
              from: "decision-case",
              to: "port-call",
              cardinality: "many_to_one",
              dataSources: [],
              description: "",
              resolverTools: [],
              implemented: true
            } as LinkType}
            objectTypes={[
              { id: "decision-case", name: "Decision case", label: "Decision case", description: "", category: "case", primaryKey: "id", displayField: "id", dataSources: [], tools: [], properties: [] },
              { id: "port-call", name: "Port call", label: "Port call", description: "", category: "maritime", primaryKey: "id", displayField: "id", dataSources: [], tools: [], properties: [] }
            ] as ObjectType[]}
            projectId="project-one"
            saving={false}
            onBack={vi.fn()}
            onOpenReviewDraft={onOpenReviewDraft}
          />
        </I18nProvider>
      );
    });

    const governance = [...container.querySelectorAll("button")]
      .find((button) => button.textContent === "Governance");
    await act(async () => {
      governance?.click();
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(container.textContent).toContain("Approval state");
    expect(container.textContent).toContain("1 / 1");
    expect(container.textContent).toContain("Working State, immutable Ontology Version, and publication audit identities agree.");
    const openReview = [...container.querySelectorAll<HTMLButtonElement>("button")]
      .find((button) => button.textContent === "Open governed review");
    act(() => openReview?.click());
    expect(onOpenReviewDraft).toHaveBeenCalledWith("pending-draft");
  });

  it("offers edit and governed deletion from the actions menu and confirms before creating a delete draft", async () => {
    const onEdit = vi.fn();
    const onDelete = vi.fn(async () => undefined);
    container = document.createElement("div");
    container.innerHTML = '<aside><div data-ontology-detail-navigation-slot></div></aside><div data-content></div>';
    document.body.appendChild(container);
    root = createRoot(container.querySelector<HTMLElement>("[data-content]")!);

    act(() => {
      root?.render(
        <I18nProvider value={createI18n("en-US")}>
          <LinkTypeDetail
            dataSources={[]}
            link={{
              id: "asset-work-order",
              label: "Asset work orders",
              from: "Asset",
              to: "WorkOrder",
              cardinality: "one_to_many",
              dataSources: [],
              description: "",
              resolverTools: [],
              implemented: true
            } as LinkType}
            objectTypes={[
              { id: "Asset", name: "Asset", label: "Asset", description: "", category: "asset", primaryKey: "id", displayField: "id", dataSources: [], tools: [], properties: [] },
              { id: "WorkOrder", name: "Work order", label: "Work order", description: "", category: "work", primaryKey: "id", displayField: "id", dataSources: [], tools: [], properties: [] }
            ] as ObjectType[]}
            saving={false}
            onBack={vi.fn()}
            onDelete={onDelete}
            onEdit={onEdit}
          />
        </I18nProvider>
      );
    });

    const edit = [...container.querySelectorAll<HTMLButtonElement>("button")]
      .find((button) => button.textContent === "Edit draft");
    act(() => edit?.click());
    expect(onEdit).toHaveBeenCalledTimes(1);

    const deleteDraft = [...container.querySelectorAll<HTMLButtonElement>("button")]
      .find((button) => button.textContent === "Create delete draft");
    await act(async () => deleteDraft?.click());
    expect(onDelete).not.toHaveBeenCalled();
    expect(container.querySelector('[role="alertdialog"]')?.textContent).toContain(
      "Asset work orders remains published until the draft is reviewed and published."
    );

    const cancel = [...container.querySelectorAll<HTMLButtonElement>('[role="alertdialog"] button')]
      .find((button) => button.textContent === "Cancel");
    act(() => cancel?.click());
    expect(container.querySelector('[role="alertdialog"]')).toBeNull();

    await act(async () => deleteDraft?.click());
    const confirm = [...container.querySelectorAll<HTMLButtonElement>('[role="alertdialog"] button')]
      .find((button) => button.textContent === "Create delete draft");
    await act(async () => confirm?.click());
    expect(onDelete).toHaveBeenCalledTimes(1);
    expect(container.querySelector('[role="alertdialog"]')).toBeNull();

    onDelete.mockRejectedValueOnce(new Error("delete draft was rejected"));
    await act(async () => deleteDraft?.click());
    const failedConfirm = [...container.querySelectorAll<HTMLButtonElement>('[role="alertdialog"] button')]
      .find((button) => button.textContent === "Create delete draft");
    await act(async () => failedConfirm?.click());
    expect(onDelete).toHaveBeenCalledTimes(2);
    expect(container.querySelector('[role="alertdialog"]')).not.toBeNull();
    expect(container.textContent).toContain("delete draft was rejected");
  });
});

function setInputValue(input: HTMLInputElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
  setter?.call(input, value);
  input.dispatchEvent(new Event("input", { bubbles: true }));
  input.dispatchEvent(new Event("change", { bubbles: true }));
}

function jsonResponse(body: unknown): Response {
  return new Response(JSON.stringify({ ok: true, generatedAt: "2026-07-28T12:01:00.000Z", ...(body as object) }), {
    status: 200,
    headers: { "content-type": "application/json" }
  });
}

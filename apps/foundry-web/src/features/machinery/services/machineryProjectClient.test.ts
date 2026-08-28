import { beforeEach, describe, expect, it, vi } from "vitest";

const apiGetMock = vi.hoisted(() => vi.fn());
vi.mock("../../../shared/api", () => ({ apiGet: apiGetMock }));

import { loadMachineryProjectMetadata } from "./machineryProjectClient";
import { createMachinerySampleProcess } from "../domain/MachinerySampleProcess";

describe("machineryProjectClient", () => {
  beforeEach(() => apiGetMock.mockReset());

  it("evaluates the resource-defined Ontology and Action bindings without domain hardcoding", async () => {
    const base = createMachinerySampleProcess();
    const processObject = {
      ...base.processObjects[0]!,
      label: "Invoice",
      objectTypeId: "Invoice",
      statePropertyId: "phase",
    };
    const definition = {
      ...base,
      processObjects: [processObject],
      containers: base.containers
        .filter((container) => container.processObjectId === base.processObjects[0]!.id)
        .map((container) => ({ ...container, processObjectId: processObject.id })),
      logBindings: [{
        ...base.logBindings[0]!,
        processObjectId: processObject.id,
        logObjectTypeId: "InvoiceEvent",
        fields: {
          logId: "eventId",
          processId: "invoiceId",
          oldState: "fromPhase",
          newState: "toPhase",
          timestamp: "changedAt",
        },
      }],
      transitions: [
        { ...base.transitions[0]!, kind: "action" as const, actionTypeRid: "invoice.approve" },
        { ...base.transitions[1]!, kind: "action" as const, actionTypeRid: "invoice.reject" },
        { ...base.transitions[2]!, kind: "automation" as const, actionTypeRid: "ignored.automation" },
      ],
    };
    apiGetMock
      .mockResolvedValueOnce({
        objectTypes: [
          {
            id: "Invoice",
            label: "Invoice",
            properties: [
              { id: "invoiceId", label: "Invoice ID", type: "string" },
              {
                id: "phase",
                label: "Phase",
                type: "string",
                enumValues: definition.states.map((state) => state.value),
              },
            ],
          },
          {
            id: "InvoiceEvent",
            label: "Invoice event",
            properties: ["eventId", "invoiceId", "fromPhase", "toPhase"].map((id) => ({ id, label: id, type: "string" }))
              .concat([{ id: "changedAt", label: "Changed at", type: "timestamp" }]),
          }
        ],
        links: [],
      })
      .mockResolvedValueOnce({
        actionTypes: [
          {
            id: "invoice.approve",
            title: "Approve invoice",
            objectTypes: ["Invoice"],
            description: "Approve the invoice.",
            executionMode: "proposal_only",
            approvalRequired: false,
            riskLevel: "low",
            parameters: [],
            effects: [{
              id: "approve-update",
              kind: "update",
              target: "Invoice",
              description: "Writes the approved state.",
            }, {
              id: "notify-approver",
              kind: "notify",
              target: "Invoice",
              description: "Notifies the approver.",
              notification: {
                recipients: [{ source: "current_user" }],
                subject: "Invoice approved",
                body: "The invoice was approved.",
                contentFunctionId: "invoice.approval-notification",
              },
            }],
          },
          {
            id: "unrelated.project.action",
            title: "Unrelated",
            objectTypes: [],
            description: "",
            executionMode: "blocked",
            approvalRequired: false,
            riskLevel: "low",
            parameters: [],
          },
        ],
      });

    const result = await loadMachineryProjectMetadata("project-one", definition);

    expect(result.catalog.objectTypes.map((objectType) => objectType.id)).toEqual([
      "Invoice",
      "InvoiceEvent",
    ]);
    expect(result.bindings.processBindings).toEqual([
      expect.objectContaining({ detail: "Invoice.phase", ready: true }),
    ]);
    expect(result.bindings.logBindings).toEqual([
      expect.objectContaining({ detail: "InvoiceEvent", ready: true }),
    ]);
    expect(result.bindings.actionBindings.map((binding) => binding.id)).toEqual([
      "invoice.approve",
      "invoice.reject",
    ]);
    expect(result.bindings.actionBindingsReady).toBe(false);
    expect(result.catalog.actionTypes.find((action) => action.id === "invoice.approve")?.effects).toEqual([
      expect.objectContaining({
        id: "approve-update",
        kind: "update",
        target: "Invoice",
      }),
      expect.objectContaining({
        id: "notify-approver",
        kind: "notify",
        notificationRecipientCount: 1,
        notificationContentFunctionId: "invoice.approval-notification",
      }),
    ]);
    expect(result.bindings.dataBindingsReady).toBe(true);
    expect(result.bindings.issues).toEqual([
      "Action Type 'invoice.reject' is not ready: Not published.",
    ]);
  });
});

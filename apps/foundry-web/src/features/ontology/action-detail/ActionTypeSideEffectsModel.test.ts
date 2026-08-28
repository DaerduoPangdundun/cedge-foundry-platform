import { describe, expect, it } from "vitest";
import type { ActionType } from "../../../shared/types";
import {
  actionTypeSideEffectRevisionPayload,
  removeActionTypeSideEffectRevisionPayload
} from "./ActionTypeSideEffectsModel";

const actionType: ActionType = {
  id: "update_ticket",
  version: "1",
  title: "Update ticket",
  description: "",
  operation: "update_ticket",
  objectTypes: ["Ticket"],
  ontology: {
    primaryObjectType: "Ticket",
    affectedObjectTypes: ["Ticket"],
    effectObjectTypes: ["Ticket"]
  },
  riskLevel: "medium",
  executionMode: "executor_v0",
  approvalRequired: true,
  realWriteEnvironmentFlag: "TEST_REAL_WRITE_ENABLED",
  parameters: [{ id: "priority", label: "Priority", type: "string", required: true }],
  validationRules: [],
  effects: [{
    id: "update_ticket",
    kind: "update",
    target: "Ticket",
    description: "Update Ticket"
  }],
  requiredToolboxes: [],
  guardrails: []
};

describe("ActionTypeSideEffectsModel", () => {
  it("adds a governed writeback without replacing Ontology rules", () => {
    const payload = actionTypeSideEffectRevisionPayload(actionType, {
      kind: "webhook",
      description: "Write to ERP",
      webhookId: "erp-ticket-writeback",
      mode: "writeback",
      inputMappings: [{
        inputId: "priority",
        source: "parameter",
        parameterId: "priority"
      }],
      outputSchema: [{
        id: "ticketId",
        path: "result.ticketId",
        type: "string",
        required: true
      }]
    });
    expect(payload.effects).toEqual([
      actionType.effects?.[0],
      expect.objectContaining({
        kind: "webhook",
        target: "erp-ticket-writeback",
        webhook: expect.objectContaining({
          webhookId: "erp-ticket-writeback",
          mode: "writeback",
          inputMappings: [{
            inputId: "priority",
            value: {
              source: "parameter",
              parameterId: "priority"
            }
          }],
          outputSchema: [{
            id: "ticketId",
            path: ["result", "ticketId"],
            type: "string",
            required: true
          }]
        })
      })
    ]);
    expect(payload.ontology).toEqual(actionType.ontology);
  });

  it("rejects duplicate typed webhook response paths", () => {
    expect(() => actionTypeSideEffectRevisionPayload(actionType, {
      kind: "webhook",
      description: "Write to ERP",
      webhookId: "erp-ticket-writeback",
      mode: "writeback",
      outputSchema: [
        { id: "ticketId", path: "result.id", type: "string", required: true },
        { id: "externalId", path: "result.id", type: "string", required: false }
      ]
    })).toThrow(/path 'result.id' is duplicated/);
  });

  it("rejects a second writeback webhook", () => {
    const withWriteback = {
      ...actionType,
      effects: [
        ...(actionType.effects ?? []),
        {
          id: "existing-writeback",
          kind: "webhook" as const,
          target: "existing",
          description: "Existing",
          webhook: {
            webhookId: "existing",
            mode: "writeback" as const,
            inputMappings: []
          }
        }
      ]
    };
    expect(() => actionTypeSideEffectRevisionPayload(withWriteback, {
      kind: "webhook",
      description: "Second",
      webhookId: "second",
      mode: "writeback"
    })).toThrow(/only one writeback webhook/);
  });

  it("persists an immutable input Function binding and capability declaration", () => {
    const payload = actionTypeSideEffectRevisionPayload(actionType, {
      kind: "webhook",
      description: "Write to ERP",
      webhookId: "erp-ticket-writeback",
      mode: "writeback",
      inputFunctionId: "buildErpPayload",
      inputFunctionVersion: "2.1.0",
      inputFunctionExternalCalls: false
    });
    const webhook = (payload.effects as ActionType["effects"]).find((effect) => effect.kind === "webhook")?.webhook;
    expect(webhook).toEqual(expect.objectContaining({
      inputFunctionId: "buildErpPayload",
      inputFunctionVersion: "2.1.0",
      inputFunctionExternalCalls: false
    }));
  });

  it("rejects resources outside the current project catalog and missing required inputs", () => {
    expect(() => actionTypeSideEffectRevisionPayload(actionType, {
      kind: "webhook",
      description: "Write to ERP",
      webhookId: "external-webhook",
      mode: "side_effect",
      governedWebhookIds: ["project-webhook"]
    })).toThrow("not available in the current project catalog");

    expect(() => actionTypeSideEffectRevisionPayload(actionType, {
      kind: "webhook",
      description: "Write to ERP",
      webhookId: "project-webhook",
      mode: "side_effect",
      governedWebhookIds: ["project-webhook"],
      requiredWebhookInputIds: ["priority"]
    })).toThrow("required input 'priority' must be mapped");
  });

  it("adds and removes a notification with a current-user recipient", () => {
    const payload = actionTypeSideEffectRevisionPayload(actionType, {
      kind: "notify",
      description: "Notify submitter",
      recipients: [{ source: "current_user" }],
      subject: "Ticket updated",
      body: "Your ticket was updated."
    });
    const notification = (payload.effects as ActionType["effects"])?.find((effect) => effect.kind === "notify");
    expect(notification?.notification).toEqual({
      recipients: [{ source: "current_user" }],
      subject: "Ticket updated",
      body: "Your ticket was updated."
    });
    const removed = removeActionTypeSideEffectRevisionPayload({
      ...actionType,
      effects: payload.effects as ActionType["effects"]
    }, notification?.id ?? "");
    expect(removed.effects).toEqual(actionType.effects);
  });

  it("protects rules that depend on a declared writeback output", () => {
    const withDependency: ActionType = {
      ...actionType,
      effects: [{
        id: "reserve",
        kind: "webhook",
        target: "project-webhook",
        description: "Reserve",
        webhook: {
          webhookId: "project-webhook",
          mode: "writeback",
          inputMappings: [],
          outputSchema: [{ id: "externalId", path: ["result", "id"], type: "string", required: true }]
        }
      }, {
        id: "save-external-id",
        kind: "update",
        target: "Ticket",
        description: "Save external ID",
        propertyMappings: [{
          propertyId: "externalId",
          value: {
            source: "writeback_response",
            webhookEffectId: "reserve",
            outputPath: ["result", "id"]
          }
        }]
      }]
    };

    expect(() => removeActionTypeSideEffectRevisionPayload(withDependency, "reserve"))
      .toThrow("still used by rule(s): save-external-id");
    expect(() => actionTypeSideEffectRevisionPayload(withDependency, {
      id: "reserve",
      kind: "webhook",
      description: "Reserve",
      webhookId: "project-webhook",
      mode: "side_effect"
    })).toThrow("references missing writeback side effect 'reserve'");
    expect(() => actionTypeSideEffectRevisionPayload(withDependency, {
      id: "reserve",
      kind: "webhook",
      description: "Reserve",
      webhookId: "project-webhook",
      mode: "writeback",
      outputSchema: [{ id: "other", path: "result.other", type: "string", required: true }]
    })).toThrow("references undeclared writeback output 'result.id'");
  });
});

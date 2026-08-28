import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { FoundryConfigDraftRecord } from "../../platform/foundry-config/foundry_config_types.js";
import { actionTypeDefinitionFromFoundryConfigDraft } from "./foundry_config_action_overlays.js";

describe("Foundry Config action overlays", () => {
  it("loads a saved unpublished Action only when an exact draft caller opts in", () => {
    const draft = {
      draftId: "saved-action",
      kind: "action_type",
      title: "Saved action",
      status: "validated",
      createdAt: "2026-08-23T00:00:00.000Z",
      updatedAt: "2026-08-23T00:00:00.000Z",
      createdBy: "tester",
      payload: { id: "saved-action", title: "Saved action", version: "2", executionMode: "proposal_only" },
      notes: []
    } as FoundryConfigDraftRecord;
    assert.equal(actionTypeDefinitionFromFoundryConfigDraft(draft), null);
    assert.equal(
      actionTypeDefinitionFromFoundryConfigDraft(draft, { allowSavedDraft: true })?.version,
      "2"
    );
  });

  it("projects form, parameter behavior, and submission criteria without losing governance fields", () => {
    const definition = actionTypeDefinitionFromFoundryConfigDraft({
      draftId: "change_ticket_priority",
      kind: "action_type",
      title: "Change ticket priority",
      status: "published",
      createdAt: "2026-07-25T00:00:00.000Z",
      updatedAt: "2026-07-25T00:00:00.000Z",
      createdBy: "tester",
      payload: {
        id: "change_ticket_priority",
        version: "1.0.0",
        title: "Change ticket priority",
        operation: "update",
        objectTypes: ["DemoTicket"],
        ontology: {
          primaryObjectType: "DemoTicket",
          affectedObjectTypes: ["DemoTicket"],
          effectObjectTypes: ["DemoTicket"]
        },
        riskLevel: "medium",
        executionMode: "proposal_only",
        approvalRequired: true,
        parameters: [{
          id: "priority",
          label: "Priority",
          type: "enum",
          required: true,
          enumValues: ["P0", "P1", "P2"],
          inputMode: "multiple_choice",
          visibility: "visible",
          typeClasses: [{ kind: "display", name: "priority" }],
          defaultValue: { kind: "static", value: "P2" },
          dropdown: {
            source: "object_set",
            objectTypeId: "DemoTicket",
            valuePropertyId: "priority",
            filters: [{
              id: "open-tickets",
              propertyId: "status",
              values: [{ source: "static", value: ["Open", "Escalated"] }]
            }]
          }
        }],
        form: {
          layout: "form",
          contentOrder: ["priority"],
          sections: [{
            id: "details",
            title: "Ticket details",
            description: "Update the ticket.",
            columns: 2,
            parameterIds: ["priority"],
            secondColumnParameterIds: ["priority"],
            collapsible: true,
            initiallyCollapsed: true,
            overrides: [{
              id: "show-priority",
              condition: {
                id: "show-priority-condition",
                left: { source: "parameter", parameterId: "priority" },
                operator: "is",
                right: { source: "static", value: "P0" }
              },
              visibility: "visible",
              collapsed: false
            }]
          }]
        },
        formContentOrder: ["priority"],
        submissionCriteria: {
          logic: "all",
          conditions: [{
            id: "ticket-open",
            left: { source: "parameter", parameterId: "ticket", propertyId: "status" },
            operator: "is",
            right: { source: "static", value: "Open" }
          }],
          failureMessage: "Ticket must be open.",
          scope: "organization",
          submitterMode: "everyone_in_scope",
          submittingActions: "visible_to_submitters"
        },
        branching: {
          webhooks: "enabled",
          functionsWithExternalCalls: "blocked",
          notifications: "branch_owner"
        },
        revertButtonAfterSubmission: true,
        monitoring: {
          rules: [{
            id: "duration",
            kind: "duration_p95",
            windowMinutes: 60,
            thresholdMs: 5_000,
            severity: "warning",
            enabled: true
          }, {
            id: "failures",
            kind: "failures",
            windowMinutes: 15,
            thresholdCount: 2,
            severity: "critical",
            enabled: true
          }]
        },
        executor: {
          name: "osv2-object-edits",
          supported: true,
          revertSupported: true,
          notes: []
        },
        validationRules: [],
        effects: [
          { id: "modify-ticket", kind: "update", target: "DemoTicket", description: "Modify ticket" },
          {
            id: "erp-writeback",
            kind: "webhook",
            target: "erp-ticket-webhook",
            description: "Write to ERP",
            webhook: {
              webhookId: "erp-ticket-webhook",
              mode: "writeback",
              inputFunctionId: "buildWebhookInput",
              outputSchema: [{
                id: "externalId",
                path: ["result", "externalId"],
                type: "string",
                required: true
              }],
              inputMappings: [
                {
                  inputId: "ticketId",
                  value: {
                    source: "object_parameter_property",
                    objectParameterId: "ticket",
                    objectPropertyId: "id"
                  }
                },
                {
                  inputId: "priority",
                  value: { source: "parameter", parameterId: "priority" }
                }
              ]
            }
          },
          {
            id: "notify-owner",
            kind: "notify",
            target: "foundry-notifications",
            description: "Notify owner",
            notification: {
              recipients: [{ source: "current_user" }],
              subject: "Ticket updated",
              body: "The ticket was updated."
            }
          }
        ],
        requiredToolboxes: [],
        guardrails: []
      }
    } as unknown as FoundryConfigDraftRecord);

    assert.ok(definition);
    assert.deepEqual(definition.parameters[0], {
      id: "priority",
      label: "Priority",
      type: "enum",
      required: true,
      enumValues: ["P0", "P1", "P2"],
      inputMode: "multiple_choice",
      visibility: "visible",
      typeClasses: [{ kind: "display", name: "priority" }],
      defaultValue: { kind: "static", value: "P2" },
      dropdown: {
        source: "object_set",
        objectTypeId: "DemoTicket",
        valuePropertyId: "priority",
        filters: [{
          id: "open-tickets",
          propertyId: "status",
          values: [{ source: "static", value: ["Open", "Escalated"] }]
        }]
      }
    });
    assert.deepEqual(definition.form, {
      layout: "form",
      contentOrder: ["priority"],
      sections: [{
        id: "details",
        title: "Ticket details",
        description: "Update the ticket.",
        columns: 2,
        parameterIds: ["priority"],
        secondColumnParameterIds: ["priority"],
        collapsible: true,
        initiallyCollapsed: true,
        overrides: [{
          id: "show-priority",
          condition: {
            id: "show-priority-condition",
            left: { source: "parameter", parameterId: "priority" },
            operator: "is",
            right: { source: "static", value: "P0" }
          },
          visibility: "visible",
          collapsed: false
        }]
      }]
    });
    assert.deepEqual(definition.submissionCriteria?.conditions[0], {
      id: "ticket-open",
      left: { source: "parameter", parameterId: "ticket", propertyId: "status" },
      operator: "is",
      right: { source: "static", value: "Open" }
    });
    assert.equal(definition.submissionCriteria?.failureMessage, "Ticket must be open.");
    assert.deepEqual(definition.branching, {
      webhooks: "enabled",
      functionsWithExternalCalls: "blocked",
      notifications: "branch_owner"
    });
    assert.equal(definition.revertButtonAfterSubmission, true);
    assert.equal(definition.executor?.revertSupported, true);
    assert.deepEqual(definition.monitoring?.rules, [{
      id: "duration",
      kind: "duration_p95",
      windowMinutes: 60,
      thresholdMs: 5_000,
      severity: "warning",
      enabled: true
    }, {
      id: "failures",
      kind: "failures",
      windowMinutes: 15,
      thresholdCount: 2,
      severity: "critical",
      enabled: true
    }]);
    assert.deepEqual(definition.objectTypes, ["DemoTicket"]);
    assert.equal(definition.effects[1]?.webhook?.webhookId, "erp-ticket-webhook");
    assert.equal(definition.effects[1]?.webhook?.inputFunctionId, "buildWebhookInput");
    assert.deepEqual(definition.effects[1]?.webhook?.outputSchema, [{
      id: "externalId",
      path: ["result", "externalId"],
      type: "string",
      required: true
    }]);
    assert.deepEqual(definition.effects[1]?.webhook?.inputMappings, [
      {
        inputId: "ticketId",
        value: {
          source: "object_parameter_property",
          objectParameterId: "ticket",
          objectPropertyId: "id"
        }
      },
      {
        inputId: "priority",
        value: { source: "parameter", parameterId: "priority" }
      }
    ]);
    assert.deepEqual(definition.effects[2]?.notification?.recipients, [{ source: "current_user" }]);
  });

  it("preserves a governed Function rule and its versioned input bindings", () => {
    const definition = actionTypeDefinitionFromFoundryConfigDraft({
      draftId: "function-action",
      kind: "action_type",
      title: "Resolve linked alerts",
      status: "published",
      createdAt: "2026-07-25T00:00:00.000Z",
      updatedAt: "2026-07-25T00:00:00.000Z",
      createdBy: "tester",
      payload: {
        id: "resolve_linked_alerts",
        version: "1.0.0",
        title: "Resolve linked alerts",
        operation: "function",
        objectTypes: ["Incident", "Alert"],
        ontology: {
          primaryObjectType: "Incident",
          affectedObjectTypes: ["Incident", "Alert"],
          effectObjectTypes: ["Incident", "Alert"]
        },
        parameters: [{ id: "incident", label: "Incident", type: "object_ref", required: true }],
        effects: [{
          id: "function_rule",
          kind: "function",
          target: "logic.resolve-linked-alerts",
          description: "Resolve linked alerts",
          function: {
            functionId: "logic.resolve-linked-alerts",
            version: "1.2.0",
            versionRange: "^1.2.0",
            autoUpgrade: true,
            externalCalls: true,
            inputMappings: [],
            batchExecution: {
              enabled: true,
              listInputId: "incidents",
              itemMappings: [{ fieldId: "incident", parameterId: "incident" }]
            },
            provenanceObjectTypeIds: ["Incident", "Alert"]
          }
        }],
        validationRules: [],
        requiredToolboxes: [],
        guardrails: []
      }
    } as unknown as FoundryConfigDraftRecord);

    assert.deepEqual(definition?.effects[0]?.function, {
      functionId: "logic.resolve-linked-alerts",
      version: "1.2.0",
      versionRange: "^1.2.0",
      autoUpgrade: true,
      externalCalls: true,
      inputMappings: [],
      batchExecution: {
        enabled: true,
        listInputId: "incidents",
        itemMappings: [{ fieldId: "incident", parameterId: "incident" }]
      },
      provenanceObjectTypeIds: ["Incident", "Alert"]
    });
  });

  it("preserves an explicit Data Connection ontology edit executor binding", () => {
    const definition = actionTypeDefinitionFromFoundryConfigDraft({
      draftId: "update-tracker-item",
      kind: "action_type",
      title: "Update tracker item",
      status: "published",
      createdAt: "2026-07-25T00:00:00.000Z",
      updatedAt: "2026-07-25T00:00:00.000Z",
      createdBy: "tester",
      payload: {
        id: "update-tracker-item",
        title: "Update tracker item",
        operation: "update",
        executionMode: "executor_v0",
        approvalRequired: true,
        objectTypes: ["TrackerItem"],
        ontology: {
          primaryObjectType: "TrackerItem",
          affectedObjectTypes: ["TrackerItem"],
          effectObjectTypes: ["TrackerItem"]
        },
        parameters: [
          { id: "record", type: "object_ref", objectType: "TrackerItem", required: true },
          { id: "status", type: "string", required: true },
          { id: "revision", type: "string", required: false }
        ],
        effects: [{
          id: "update-item",
          kind: "update",
          target: "TrackerItem",
          description: "Update tracker item",
          objectParameterId: "record",
          propertyMappings: [{
            propertyId: "status",
            value: { source: "parameter", parameterId: "status" }
          }]
        }],
        executor: {
          name: "data_connection_writeback",
          supported: true,
          notes: ["Explicit project source binding."],
          dataConnection: {
            sourceTypeId: "codebeamer-rest",
            sourceId: "source-one",
            objectRef: "tracker:4322",
            action: "update",
            objectStorageVersion: "osv2",
            branchWritebackSupported: true,
            recordIdParameterId: "record",
            expectedRevisionParameterId: "revision",
            expectedRevisionParameterIdsByObjectParameterId: {
              record: "revision",
              otherRecord: "otherRevision"
            },
            multiRecordWriteMode: "partial_with_reconciliation"
          }
        },
        validationRules: [],
        requiredToolboxes: [],
        guardrails: []
      }
    } as unknown as FoundryConfigDraftRecord);

    assert.deepEqual(definition?.executor?.dataConnection, {
      sourceTypeId: "codebeamer-rest",
      sourceId: "source-one",
      objectRef: "tracker:4322",
      action: "update",
      objectStorageVersion: "osv2",
      branchWritebackSupported: true,
      recordIdParameterId: "record",
      expectedRevisionParameterId: "revision",
      expectedRevisionParameterIdsByObjectParameterId: {
        record: "revision",
        otherRecord: "otherRevision"
      },
      multiRecordWriteMode: "partial_with_reconciliation"
    });
  });

  it("preserves link endpoint bindings without treating the link type as an object type", () => {
    const definition = actionTypeDefinitionFromFoundryConfigDraft({
      draftId: "assign-owner",
      kind: "action_type",
      title: "Assign owner",
      status: "published",
      createdAt: "2026-07-25T00:00:00.000Z",
      updatedAt: "2026-07-25T00:00:00.000Z",
      createdBy: "tester",
      payload: {
        id: "assign_owner",
        title: "Assign owner",
        objectTypes: ["SupportRequest", "Employee"],
        ontology: {
          primaryObjectType: "SupportRequest",
          affectedObjectTypes: ["SupportRequest", "Employee"],
          effectObjectTypes: ["SupportRequest", "Employee"]
        },
        parameters: [
          { id: "request", label: "Request", type: "object_ref", objectType: "SupportRequest", required: true },
          { id: "owner", label: "Owner", type: "object_ref", objectType: "Employee", required: true }
        ],
        effects: [{
          id: "create-owner-link",
          kind: "create_link",
          target: "support-request-owner",
          description: "Create owner link",
          link: {
            linkTypeId: "support-request-owner",
            sourceObjectTypeId: "SupportRequest",
            targetObjectTypeId: "Employee",
            sourceObjectParameterId: "request",
            targetObjectParameterId: "owner"
          }
        }],
        validationRules: [],
        requiredToolboxes: [],
        guardrails: []
      }
    } as unknown as FoundryConfigDraftRecord);

    assert.deepEqual(definition?.objectTypes, ["SupportRequest", "Employee"]);
    assert.deepEqual(definition?.effects[0]?.link, {
      linkTypeId: "support-request-owner",
      sourceObjectTypeId: "SupportRequest",
      targetObjectTypeId: "Employee",
      sourceObjectParameterId: "request",
      targetObjectParameterId: "owner"
    });
  });

  it("preserves interface references and implementing object type bindings", () => {
    const definition = actionTypeDefinitionFromFoundryConfigDraft({
      draftId: "update-ticket-interface",
      kind: "action_type",
      title: "Update ticket",
      status: "published",
      createdAt: "2026-07-25T00:00:00.000Z",
      updatedAt: "2026-07-25T00:00:00.000Z",
      createdBy: "tester",
      payload: {
        id: "update_ticket",
        title: "Update ticket",
        objectTypes: ["Bug", "FeatureRequest"],
        ontology: {
          primaryObjectType: "Bug",
          affectedObjectTypes: ["Bug", "FeatureRequest"],
          effectObjectTypes: ["Bug", "FeatureRequest"]
        },
        parameters: [{
          id: "ticket",
          label: "Ticket",
          type: "interface_ref",
          interfaceId: "Ticket",
          allowedObjectTypeIds: ["Bug", "FeatureRequest"],
          required: true
        }],
        effects: [{
          id: "update-ticket",
          kind: "update_interface",
          target: "Ticket",
          description: "Update ticket",
          interface: {
            interfaceId: "Ticket",
            operation: "update",
            implementingObjectTypeIds: ["Bug", "FeatureRequest"],
            interfaceReferenceParameterId: "ticket"
          }
        }],
        validationRules: [],
        requiredToolboxes: [],
        guardrails: []
      }
    } as unknown as FoundryConfigDraftRecord);

    assert.deepEqual(definition?.objectTypes, ["Bug", "FeatureRequest"]);
    assert.deepEqual(definition?.parameters[0], {
      id: "ticket",
      label: "Ticket",
      type: "interface_ref",
      interfaceId: "Ticket",
      allowedObjectTypeIds: ["Bug", "FeatureRequest"],
      required: true
    });
    assert.deepEqual(definition?.effects[0]?.interface, {
      interfaceId: "Ticket",
      operation: "update",
      implementingObjectTypeIds: ["Bug", "FeatureRequest"],
      interfaceReferenceParameterId: "ticket"
    });
  });

  it("preserves expression-v1 parameter override trees as the authoritative condition", () => {
    const definition = actionTypeDefinitionFromFoundryConfigDraft({
      draftId: "conditional-justification",
      kind: "action_type",
      title: "Conditional justification",
      status: "published",
      createdAt: "2026-08-24T00:00:00.000Z",
      updatedAt: "2026-08-24T00:00:00.000Z",
      createdBy: "tester",
      payload: {
        id: "conditional_justification",
        title: "Conditional justification",
        objectTypes: ["SupportRequest"],
        ontology: {
          primaryObjectType: "SupportRequest",
          affectedObjectTypes: ["SupportRequest"],
          effectObjectTypes: []
        },
        parameters: [{
          id: "status",
          label: "Status",
          type: "string",
          required: true
        }, {
          id: "justification",
          label: "Justification",
          type: "string",
          required: false,
          overrides: [{
            id: "escalated-manager",
            version: "expression-v1",
            condition: {
              id: "stale-legacy-condition",
              left: { source: "static", value: false },
              operator: "is",
              right: { source: "static", value: true }
            },
            when: {
              id: "escalated-manager-when",
              kind: "group",
              operator: "all",
              failureMessage: "",
              children: [{
                kind: "condition",
                condition: {
                  id: "status-escalated",
                  left: { source: "parameter", parameterId: "status" },
                  operator: "is",
                  right: { source: "static", value: "Escalated" }
                },
                failureMessage: ""
              }, {
                kind: "condition",
                condition: {
                  id: "manager",
                  left: { source: "current_user", userAttribute: "group_ids" },
                  operator: "includes",
                  right: { source: "static", value: "manager" }
                },
                failureMessage: ""
              }]
            },
            required: true,
            constraints: {
              minLength: 20,
              maxLength: 500,
              pattern: "review",
              allowedValues: ["reviewed"]
            }
          }, {
            id: "legacy-status",
            condition: {
              id: "legacy-status-check",
              left: { source: "parameter", parameterId: "status" },
              operator: "is",
              right: { source: "static", value: "Open" }
            },
            visibility: "hidden"
          }]
        }],
        effects: [],
        validationRules: [],
        requiredToolboxes: [],
        guardrails: []
      }
    } as unknown as FoundryConfigDraftRecord);

    const override = definition?.parameters[1]?.overrides?.[0];
    assert.equal(override?.version, "expression-v1");
    assert.equal(override?.when?.children.length, 2);
    assert.equal(override?.condition.id, "status-escalated");
    assert.deepEqual(override?.constraints, {
      minLength: 20,
      maxLength: 500,
      pattern: "review",
      allowedValues: ["reviewed"]
    });
    const migrated = definition?.parameters[1]?.overrides?.[1];
    assert.equal(migrated?.version, "expression-v1");
    assert.equal(migrated?.when?.operator, "all");
    assert.equal(migrated?.when?.children[0]?.kind, "condition");
    assert.equal(migrated?.condition.id, "legacy-status-check");
  });
});

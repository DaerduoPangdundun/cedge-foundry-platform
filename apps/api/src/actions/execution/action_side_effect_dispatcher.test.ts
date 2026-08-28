import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { DataConnectionOperationRequest } from "#shared/data-connection";
import type { PlatformActionSideEffectDispatchInput } from "../proposals/write_proposal_service.js";
import {
  createDataConnectionActionSideEffectDispatcher,
  createLogicActionSideEffectFunctionResolver,
  createPlatformInboxActionNotificationSender
} from "./action_side_effect_dispatcher.js";

describe("Action side-effect dispatcher", () => {
  it("resolves governed Action inputs and dispatches a live catalog webhook with tenant scope", async () => {
    let received: (DataConnectionOperationRequest & Record<string, unknown>) | undefined;
    const dispatcher = createDataConnectionActionSideEffectDispatcher({
      dataConnection: {
        runOperation: async (request) => {
          received = request as DataConnectionOperationRequest & Record<string, unknown>;
          return {
            ok: true,
            kind: "data_connection_operation",
            generatedAt: "2026-07-25T00:00:00.000Z",
            root: "test",
            operation: {
              operationId: "operation-one",
              operationType: "test_webhook",
              targetKind: "webhook",
              targetId: "erp-writeback",
              targetName: "ERP writeback",
              status: "completed",
              detail: "Webhook dispatched.",
              diagnostics: [],
              icon: "exchange",
              createdAt: "2026-07-25T00:00:00.000Z",
              finishedAt: "2026-07-25T00:00:01.000Z",
              provenance: {
                provider: "data_connection_operation",
                registryVersion: "test",
                configurationMode: "configured_overlay"
              }
            }
          };
        }
      },
      now: () => "2026-07-25T00:00:00.000Z"
    });

    const result = await dispatcher.dispatch(webhookInput());

    assert.equal(result.ok, true);
    assert.deepEqual(received, {
      operationType: "test_webhook",
      targetId: "erp-writeback",
      payload: {
        partNumber: "P-100",
        requestedBy: "operator-one",
        submittedAt: "2026-07-25T00:00:00.000Z"
      },
      dryRun: false,
      idempotencyKey: "outbox-one:erp-writeback",
      requestedBy: "operator-one",
      actor: "operator-one",
      projectId: "project-one",
      organizationId: "org-one",
      spaceId: "space-one",
      sourceAccessMode: "operate"
    });
  });

  it("fails closed when a configured input Function has no governed resolver", async () => {
    const input = webhookInput();
    input.effect.webhook = {
      ...input.effect.webhook!,
      inputFunctionId: "buildErpPayload",
      inputFunctionVersion: "2.1.0",
      inputFunctionExternalCalls: false
    };
    const dispatcher = createDataConnectionActionSideEffectDispatcher({
      dataConnection: {
        runOperation: async () => {
          throw new Error("must not dispatch");
        }
      },
      now: () => "2026-07-25T00:00:00.000Z"
    });

    const result = await dispatcher.dispatch(input);

    assert.equal(result.ok, false);
    assert.match(result.blockers[0] ?? "", /has no governed Function resolver/);
  });

  it("records missing notification delivery capability without fabricating delivery", async () => {
    const input = webhookInput();
    input.effect = {
      id: "notify-owner",
      kind: "notify",
      target: "foundry-notifications",
      description: "Notify owner",
      notification: {
        recipients: [{ source: "current_user" }],
        subject: "Part updated",
        body: "The part was updated."
      }
    };
    const dispatcher = createDataConnectionActionSideEffectDispatcher({
      dataConnection: {},
      now: () => "2026-07-25T00:00:00.000Z"
    });

    const result = await dispatcher.dispatch(input);

    assert.equal(result.ok, false);
    assert.equal(result.dispatcherName, "platform-action-notifications-unconfigured");
  });

  it("starts a project-scoped parameterized schedule and returns its authoritative run RID", async () => {
    const input = webhookInput();
    input.effect = {
      id: "rebuild-part",
      kind: "schedule",
      target: "ri.scheduler.main.schedule.123",
      description: "Rebuild part",
      schedule: {
        scheduleRid: "ri.scheduler.main.schedule.123",
        parameterMappings: [{
          scheduleParameterId: "part_number",
          value: { source: "parameter", parameterId: "partNumber" }
        }]
      }
    };
    const calls: unknown[] = [];
    const dispatcher = createDataConnectionActionSideEffectDispatcher({
      dataConnection: {},
      schedules: {
        providerKind: "foundry_schedule",
        get: async () => ({
          source: "foundry_schedule",
          scheduleRid: "ri.scheduler.main.schedule.123",
          projectId: "project-one",
          organizationId: "org-one",
          spaceId: "space-one",
          authorizedActorId: "operator-one",
          catalogRevision: "schedule-catalog-v1",
          scope: "project",
          parameters: [{ id: "part_number", required: true }]
        }),
        trigger: async (request) => {
          calls.push(request);
          return {
            scheduleRunRid: "ri.scheduler.main.run.456",
            startedAt: "2026-07-25T00:00:03.000Z"
          };
        }
      }
    });

    const result = await dispatcher.dispatch(input);

    assert.equal(result.ok, true);
    assert.deepEqual(calls, [{
      scheduleRid: "ri.scheduler.main.schedule.123",
      parameters: { part_number: "P-100" },
      idempotencyKey: "outbox-one:rebuild-part",
      projectId: "project-one",
      organizationId: "org-one",
      spaceId: "space-one",
      actor: "operator-one"
    }]);
    assert.deepEqual(result.outputPreview, {
      scheduleRid: "ri.scheduler.main.schedule.123",
      scheduleRunRid: "ri.scheduler.main.run.456",
      startedAt: "2026-07-25T00:00:03.000Z"
    });
  });

  it("resolves Function-based webhook inputs in read-only mode with tenant propagation", async () => {
    const requests: unknown[] = [];
    const resolver = createLogicActionSideEffectFunctionResolver({
      previewFunction: async (request) => {
        requests.push(request);
        return {
          ok: true,
          preview: true,
          generatedAt: "2026-07-25T00:00:00.000Z",
          run: {
            runId: "run-one",
            functionId: request.functionId ?? "unknown",
            status: "completed",
            mode: "read_only",
            actor: request.actor,
            startedAt: "2026-07-25T00:00:00.000Z",
            completedAt: "2026-07-25T00:00:01.000Z",
            input: request.input,
            outputs: { partNumber: "P-100", country: "CN" },
            blocks: [],
            trace: [],
            problems: [],
            proposalRequired: false,
            audit: { toolCalls: 0, actionProposals: 0, llmBlocks: 0 }
          }
        };
      }
    });

    const result = await resolver.resolve("buildErpPayload", webhookInput(), undefined, "2.1.0");

    assert.deepEqual(result, { partNumber: "P-100", country: "CN" });
    assert.deepEqual(requests, [{
      functionId: "buildErpPayload",
      version: "2.1.0",
      input: { partNumber: "P-100" },
      mode: "read_only",
      actor: "operator-one",
      dryRun: true,
      organizationId: "org-one",
      spaceId: "space-one"
    }]);
  });

  it("delivers a resolved template notification into the durable Action outbox inbox", async () => {
    const input = webhookInput();
    input.effect = {
      id: "notify-owner",
      kind: "notify",
      target: "foundry-notifications",
      description: "Notify owner",
      notification: {
        recipients: [
          { source: "current_user" },
          { source: "parameter", parameterId: "watchers" },
          { source: "static", groupIds: ["operations"] }
        ],
        subject: "Part {{partNumber}} updated",
        body: "Proposal {{proposalId}} was submitted by {{requestedBy}}."
      }
    };
    input.proposal.parameters = {
      partNumber: "P-100",
      watchers: ["watcher-one", "watcher-two"]
    };
    const sender = createPlatformInboxActionNotificationSender({
      now: () => "2026-07-25T00:00:02.000Z"
    });

    const result = await sender.send(input);

    assert.equal(result.ok, true);
    assert.deepEqual(result.outputPreview, {
      notificationId: "outbox-one:notify-owner",
      channel: "platform_inbox",
      recipientUserIds: ["operator-one", "watcher-one", "watcher-two"],
      recipientGroupIds: ["operations"],
      subject: "Part P-100 updated",
      body: "Proposal proposal-one was submitted by operator-one.",
      link: undefined,
      linkLabel: undefined,
      deliveredAt: "2026-07-25T00:00:02.000Z"
    });
  });

  it("fails notification delivery when recipient resolution is empty", async () => {
    const input = webhookInput();
    input.effect = {
      id: "notify-owner",
      kind: "notify",
      target: "foundry-notifications",
      description: "Notify owner",
      notification: {
        recipients: [{ source: "parameter", parameterId: "missing" }],
        subject: "Part updated",
        body: "The part was updated."
      }
    };

    const result = await createPlatformInboxActionNotificationSender().send(input);

    assert.equal(result.ok, false);
    assert.match(result.blockers[0] ?? "", /resolved no recipients/);
  });

  it("enforces the official notification recipient limits after dynamic resolution", async () => {
    const input = webhookInput();
    input.effect = {
      id: "notify-owners",
      kind: "notify",
      target: "foundry-notifications",
      description: "Notify owners",
      notification: {
        recipients: [{ source: "parameter", parameterId: "watchers" }],
        subject: "Part updated",
        body: "The part was updated."
      }
    };
    input.proposal.parameters = {
      watchers: Array.from({ length: 501 }, (_, index) => `user-${index}`)
    };
    const sender = createPlatformInboxActionNotificationSender();

    const standard = await sender.send(input);
    assert.equal(standard.ok, false);
    assert.match(standard.blockers[0] ?? "", /501 recipients.*500 recipient limit/);

    input.effect.notification!.contentFunctionId = "render-notification";
    input.proposal.parameters.watchers = Array.from(
      { length: 51 },
      (_, index) => `function-user-${index}`
    );
    const functionRendered = await createPlatformInboxActionNotificationSender({
      functions: {
        resolve: async () => ({ subject: "Rendered", body: "Rendered body" })
      }
    }).send(input);
    assert.equal(functionRendered.ok, false);
    assert.match(functionRendered.blockers[0] ?? "", /51 recipients.*50 recipient limit/);
  });
});

function webhookInput(): PlatformActionSideEffectDispatchInput {
  return {
    phase: "pre_object_write",
    effect: {
      id: "erp-writeback",
      kind: "webhook",
      target: "erp-writeback",
      description: "Write to ERP",
      webhook: {
        webhookId: "erp-writeback",
        mode: "writeback",
        inputMappings: [
          {
            inputId: "partNumber",
            value: { source: "parameter", parameterId: "partNumber" }
          },
          {
            inputId: "requestedBy",
            value: { source: "current_user" }
          },
          {
            inputId: "submittedAt",
            value: { source: "current_time" }
          }
        ]
      }
    },
    proposal: {
      proposalId: "proposal-one",
      projectId: "project-one",
      organizationId: "org-one",
      spaceId: "space-one",
      requestedBy: "operator-one",
      createdAt: "2026-07-25T00:00:00.000Z",
      status: "approved",
      mode: "write_proposed",
      riskLevel: "medium",
      title: "Create part",
      question: "Create part",
      operation: "create_part",
      target: "Part",
      rationale: "test",
      parameters: { partNumber: "P-100" },
      evidencePreview: [],
      actions: [],
      approvalRequired: true,
      blockedReason: ""
    },
    outbox: {
      outboxId: "outbox-one",
      proposalId: "proposal-one",
      projectId: "project-one",
      organizationId: "org-one",
      spaceId: "space-one",
      operation: "create_part",
      status: "waiting_executor",
      attempt: 1,
      maxAttempts: 3,
      createdAt: "2026-07-25T00:00:00.000Z",
      updatedAt: "2026-07-25T00:00:00.000Z",
      readinessBlockers: [],
      readinessWarnings: [],
      realWriteEnabled: true,
      executorAttached: true
    }
  };
}

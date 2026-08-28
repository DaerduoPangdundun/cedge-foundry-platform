import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { WriteExecutionOutboxRecord, WriteProposalRecord } from "#shared/actions";
import {
  createWindchillGovernedWriteExecutor,
  createWindchillWrsPreflightChecker,
  createWindchillWrsMutationSubmitter,
  WINDCHILL_MUTATION_MAX_RESPONSE_BYTES
} from "./windchill_connector_write_executor.js";

describe("Windchill governed write executor", () => {
  it("submits through an injected mutation submitter only when real writes are enabled", async () => {
    const calls: unknown[] = [];
    const executor = createWindchillGovernedWriteExecutor({
      realWriteEnabled: () => true,
      submitter: {
        submit: async (request) => {
          calls.push(request);
          return {
            ok: true,
            status: 201,
            statusText: "Created",
            retryable: false,
            responsePreview: { ID: "OR:wt.part.WTPart:1" }
          };
        }
      }
    });
    const dryRun = await executor.dryRun(proposalRecord());
    assert.equal(dryRun.realWriteEnabled, true);
    assert.equal(dryRun.method, "POST");
    assert.deepEqual(dryRun.payloadPreview, {
      "@odata.type": "#PTC.ProdMgmt.Part",
      Number: "WCAI-SUBMIT-001",
      Name: "Submit smoke part",
      "Context@odata.bind": "/Windchill/servlet/odata/DataAdmin/Containers('Demo Product')",
      EndItem: true,
      GatheringPart: false,
      PhantomManufacturingPart: false,
      AssemblyMode: { Value: "separable" },
      DefaultUnit: { Value: "ea" },
      DefaultTraceCode: { Value: "0" },
      Source: { Value: "make" }
    });

    const execution = await executor.execute?.({
      ...outboxRecord(),
      realWriteEnabled: true,
      executorDryRun: dryRun
    });
    assert.equal(calls.length, 1);
    assert.equal(execution?.ok, true);
    assert.equal(execution?.executed, true);
    assert.equal(execution?.mutationSubmitted, true);
    assert.equal(execution?.mutationAudit?.outcome, "succeeded");
    assert.equal(execution?.mutationAudit?.rollback.status, "not_required");
    assert.deepEqual(execution?.responsePreview, { ID: "OR:wt.part.WTPart:1" });
  });

  it("does not submit when real writes are disabled", async () => {
    let calls = 0;
    const executor = createWindchillGovernedWriteExecutor({
      realWriteEnabled: () => false,
      submitter: {
        submit: async () => {
          calls += 1;
          return { ok: true, retryable: false };
        }
      }
    });
    const dryRun = await executor.dryRun(proposalRecord());
    const execution = await executor.execute?.({
      ...outboxRecord(),
      realWriteEnabled: false,
      executorDryRun: dryRun
    });
    assert.equal(calls, 0);
    assert.equal(execution?.ok, false);
    assert.equal(execution?.mutationSubmitted, false);
    assert.match(execution?.blockers[0] ?? "", /WINDCHILL_REAL_WRITE_ENABLED/);
  });

  it("passes abort signals into injected preflight checkers and mutation submitters", async () => {
    const controller = new AbortController();
    const observedSignals: Array<AbortSignal | undefined> = [];
    const executor = createWindchillGovernedWriteExecutor({
      realWriteEnabled: () => true,
      preflightChecker: {
        check: async (plan, options) => {
          observedSignals.push(options?.signal);
          return {
            ...plan,
            ok: true,
            checkedAt: "2026-06-05T00:00:01.000Z",
            blockers: [],
            warnings: [],
            objectId: "OR:wt.doc.WTDocument:100956"
          };
        }
      },
      submitter: {
        submit: async (_request, options) => {
          observedSignals.push(options?.signal);
          return {
            ok: true,
            status: 200,
            retryable: false,
            responsePreview: { ID: "OR:wt.doc.WTDocument:100956" }
          };
        }
      }
    });
    const dryRun = await executor.dryRun(updateDocumentProposalRecord());

    const execution = await executor.execute?.({
      ...outboxRecord(),
      operation: "update_document",
      actionTypeId: "update_document",
      executorDryRun: dryRun
    }, {
      signal: controller.signal
    });

    assert.equal(execution?.ok, true);
    assert.deepEqual(observedSignals, [controller.signal, controller.signal]);
  });

  it("builds guarded WRS HTTP mutation requests", async () => {
    const captured: Array<{ url: string; init?: RequestInit }> = [];
    const submitter = createWindchillWrsMutationSubmitter({
      config: {
        baseUrl: "http://windchill.local/Windchill",
        apiRoot: "/Windchill/servlet/odata",
        username: "wcadmin",
        password: "manager",
        timeoutMs: 100,
        previewLimit: 25,
        domains: [],
        projectIds: [],
        healthPath: "/Windchill/servlet/odata/DataAdmin/$metadata"
      },
      fetch: async (url, init) => {
        captured.push({ url: String(url), init });
        if (captured.length === 1) {
          return new Response(JSON.stringify({ NonceKey: "CSRF_NONCE", NonceValue: "nonce-one" }), {
            status: 200,
            statusText: "OK",
            headers: { "content-type": "application/json", "set-cookie": "JSESSIONID=abc123; Path=/Windchill" }
          });
        }
        return new Response(JSON.stringify({ ID: "OR:wt.part.WTPart:2" }), {
          status: 201,
          statusText: "Created",
          headers: { "content-type": "application/json" }
        });
      }
    });

    const controller = new AbortController();
    const result = await submitter.submit({
      method: "POST",
      endpoint: "/Windchill/servlet/odata/ProdMgmt/Parts",
      payload: { Number: "WCAI-SUBMIT-002" },
      outbox: outboxRecord()
    }, {
      signal: controller.signal
    });
    assert.equal(result.ok, true);
    assert.equal(captured[0]?.url, "http://windchill.local/Windchill/servlet/odata/v3/PTC/GetCSRFToken()");
    assert.equal(captured[0]?.init?.method, "GET");
    assert.equal(captured[1]?.url, "http://windchill.local/Windchill/servlet/odata/ProdMgmt/Parts");
    assert.equal(captured[1]?.init?.method, "POST");
    assert.equal(captured.every((request) => request.init?.redirect === "manual"), true);
    assert.equal(captured[0]?.init?.signal instanceof AbortSignal, true);
    assert.equal(captured[1]?.init?.signal instanceof AbortSignal, true);
    assert.equal((captured[1]?.init?.headers as Record<string, string>).authorization, "Basic d2NhZG1pbjptYW5hZ2Vy");
    assert.equal((captured[1]?.init?.headers as Record<string, string>).CSRF_NONCE, "nonce-one");
    assert.equal((captured[1]?.init?.headers as Record<string, string>).cookie, "JSESSIONID=abc123");
    assert.equal(captured[1]?.init?.body, JSON.stringify({ Number: "WCAI-SUBMIT-002" }));
    assert.deepEqual(result.responsePreview, { ID: "OR:wt.part.WTPart:2" });
  });

  it("blocks off-origin mutation endpoints and oversized WRS responses", async () => {
    const captured: string[] = [];
    const submitter = createWindchillWrsMutationSubmitter({
      config: windchillSubmitterTestConfig(),
      fetch: async (url) => {
        captured.push(String(url));
        return new Response(JSON.stringify({ NonceKey: "CSRF_NONCE", NonceValue: "nonce-one" }), {
          status: 200,
          headers: { "content-type": "application/json" }
        });
      }
    });
    const offOrigin = await submitter.submit({
      method: "POST",
      endpoint: "https://attacker.example/collect",
      payload: { secret: true },
      outbox: outboxRecord()
    });
    assert.equal(offOrigin.ok, false);
    assert.match(offOrigin.blockers?.join("\n") ?? "", /must remain on the configured origin/);
    assert.equal(captured.some((url) => url.includes("attacker.example")), false);

    const oversized = createWindchillWrsMutationSubmitter({
      config: windchillSubmitterTestConfig(),
      fetch: async () => new Response("{}", {
        status: 200,
        headers: { "content-length": String(WINDCHILL_MUTATION_MAX_RESPONSE_BYTES + 1) }
      })
    });
    const oversizedResult = await oversized.submit({
      method: "POST",
      endpoint: "/Windchill/servlet/odata/ProdMgmt/Parts",
      payload: {},
      outbox: outboxRecord()
    });
    assert.equal(oversizedResult.ok, false);
    assert.match(oversizedResult.blockers?.join("\n") ?? "", /response exceeded/);
  });

  it("aborts guarded WRS mutation fetches when the caller signal is aborted", async () => {
    let observedAborted = false;
    const submitter = createWindchillWrsMutationSubmitter({
      config: windchillSubmitterTestConfig(),
      fetch: async (_url, init) => {
        observedAborted = init?.signal?.aborted === true;
        throw init?.signal?.reason instanceof Error ? init.signal.reason : new Error("not aborted");
      }
    });
    const controller = new AbortController();
    controller.abort(new Error("windchill mutation cancelled"));

    const result = await submitter.submit({
      method: "POST",
      endpoint: "/Windchill/servlet/odata/ProdMgmt/Parts",
      payload: { Number: "WCAI-SUBMIT-ABORT" },
      outbox: outboxRecord()
    }, {
      signal: controller.signal
    });

    assert.equal(observedAborted, true);
    assert.equal(result.ok, false);
    assert.equal(result.transportCompleted, false);
    assert.match(result.blockers?.join("\n") ?? "", /windchill mutation cancelled/);
  });

  it("submits document updates through Windchill checkout, working-copy patch, and checkin", async () => {
    const captured: Array<{ url: string; init?: RequestInit }> = [];
    const submitter = createWindchillWrsMutationSubmitter({
      config: {
        baseUrl: "http://windchill.local/Windchill",
        apiRoot: "/Windchill/servlet/odata",
        username: "wcadmin",
        password: "manager",
        timeoutMs: 100,
        previewLimit: 25,
        domains: [],
        projectIds: [],
        healthPath: "/Windchill/servlet/odata/DataAdmin/$metadata"
      },
      fetch: async (url, init) => {
        captured.push({ url: String(url), init });
        switch (captured.length) {
          case 1:
            return new Response(JSON.stringify({ NonceKey: "CSRF_NONCE", NonceValue: "nonce-one" }), {
              status: 200,
              statusText: "OK",
              headers: { "content-type": "application/json", "set-cookie": "JSESSIONID=abc123; Path=/Windchill" }
            });
          case 2:
            return new Response(JSON.stringify({ ID: "OR:wt.doc.WTDocument:2002", CheckoutState: "Working copy, checked-out to you" }), {
              status: 200,
              statusText: "OK",
              headers: { "content-type": "application/json" }
            });
          case 3:
            return new Response(JSON.stringify({ ID: "OR:wt.doc.WTDocument:2002", Description: "updated" }), {
              status: 200,
              statusText: "OK",
              headers: { "content-type": "application/json" }
            });
          default:
            return new Response(JSON.stringify({ ID: "OR:wt.doc.WTDocument:2002", CheckoutState: "Checked in", Description: "updated" }), {
              status: 200,
              statusText: "OK",
              headers: { "content-type": "application/json" }
            });
        }
      }
    });

    const result = await submitter.submit({
      method: "PATCH",
      endpoint: "/Windchill/servlet/odata/DocMgmt/Documents('OR%3Awt.doc.WTDocument%3A100956')",
      payload: { Description: "updated" },
      outbox: {
        ...outboxRecord(),
        operation: "update_document",
        actionTypeId: "update_document"
      }
    });

    assert.equal(result.ok, true);
    assert.equal(captured.length, 4);
    assert.equal(captured[1]?.url, "http://windchill.local/Windchill/servlet/odata/DocMgmt/Documents('OR%3Awt.doc.WTDocument%3A100956')/PTC.DocMgmt.CheckOut");
    assert.equal(captured[1]?.init?.method, "POST");
    assert.equal(captured[2]?.url, "http://windchill.local/Windchill/servlet/odata/DocMgmt/Documents('OR%3Awt.doc.WTDocument%3A2002')");
    assert.equal(captured[2]?.init?.method, "PATCH");
    assert.equal(captured[2]?.init?.body, JSON.stringify({ Description: "updated" }));
    assert.equal(captured[3]?.url, "http://windchill.local/Windchill/servlet/odata/DocMgmt/Documents('OR%3Awt.doc.WTDocument%3A2002')/PTC.DocMgmt.CheckIn");
    assert.equal(captured[3]?.init?.method, "POST");
    assert.deepEqual(result.responsePreview, {
      checkout: { ID: "OR:wt.doc.WTDocument:2002", CheckoutState: "Working copy, checked-out to you" },
      patch: { ID: "OR:wt.doc.WTDocument:2002", Description: "updated" },
      checkin: { ID: "OR:wt.doc.WTDocument:2002", CheckoutState: "Checked in", Description: "updated" }
    });
  });

  it("submits BOM add_use through parent checkout, working-copy Uses POST, and checkin", async () => {
    const captured: Array<{ url: string; init?: RequestInit }> = [];
    const submitter = createWindchillWrsMutationSubmitter({
      config: windchillSubmitterTestConfig(),
      fetch: async (url, init) => {
        captured.push({ url: String(url), init });
        switch (captured.length) {
          case 1:
            return csrfResponse();
          case 2:
            return jsonResponse({ ID: "OR:wt.part.WTPart:3002", CheckoutState: "Working copy, checked-out to you" });
          case 3:
            return jsonResponse({ value: [{ ID: "OR:wt.part.WTPart:4001", Number: "CHILD-1" }] });
          case 4:
            return jsonResponse({ ID: "OR:wt.part.WTPartUsageLink:5001", Quantity: 2 }, 201, "Created");
          default:
            return jsonResponse({ ID: "OR:wt.part.WTPart:3002", CheckoutState: "Checked in", Version: "A.2" });
        }
      }
    });

    const result = await submitter.submit({
      method: "PATCH",
      endpoint: "/Windchill/servlet/odata/ProdMgmt/Parts('OR%3Awt.part.WTPart%3A3001')",
      payload: {
        Action: "add_use",
        ChildNumber: "CHILD-1",
        Quantity: 2,
        Unit: "ea",
        FindNumber: "900",
        LineNumber: 900
      },
      outbox: {
        ...outboxRecord(),
        operation: "update_bom",
        actionTypeId: "update_bom"
      }
    });

    assert.equal(result.ok, true);
    assert.equal(captured[1]?.url, "http://windchill.local/Windchill/servlet/odata/ProdMgmt/Parts('OR%3Awt.part.WTPart%3A3001')/PTC.ProdMgmt.CheckOut");
    assert.equal(captured[2]?.url, "http://windchill.local/Windchill/servlet/odata/ProdMgmt/Parts?$filter=Number eq 'CHILD-1'&$top=1");
    assert.equal(captured[3]?.url, "http://windchill.local/Windchill/servlet/odata/ProdMgmt/Parts('OR%3Awt.part.WTPart%3A3002')/Uses");
    assert.equal(captured[3]?.init?.method, "POST");
    assert.equal(captured[3]?.init?.body, JSON.stringify({
      "@odata.type": "#PTC.ProdMgmt.PartUse",
      Quantity: 2,
      Unit: { Value: "ea" },
      TraceCode: { Value: "0" },
      FindNumber: "900",
      LineNumber: 900,
      "Uses@odata.bind": "/Windchill/servlet/odata/ProdMgmt/Parts('OR%3Awt.part.WTPart%3A4001')"
    }));
    assert.equal(captured[4]?.url, "http://windchill.local/Windchill/servlet/odata/ProdMgmt/Parts('OR%3Awt.part.WTPart%3A3002')/PTC.ProdMgmt.CheckIn");
  });

  it("undoes a document checkout when checkin fails", async () => {
    const captured: Array<{ url: string; init?: RequestInit }> = [];
    const submitter = createWindchillWrsMutationSubmitter({
      config: windchillSubmitterTestConfig(),
      fetch: async (url, init) => {
        captured.push({ url: String(url), init });
        switch (captured.length) {
          case 1: return csrfResponse();
          case 2: return jsonResponse({ ID: "OR:wt.doc.WTDocument:2100" });
          case 3: return jsonResponse({ ID: "OR:wt.doc.WTDocument:2100", Description: "updated" });
          case 4: return jsonResponse({ error: "checkin unavailable" }, 503, "Service Unavailable");
          default: return jsonResponse({ ID: "OR:wt.doc.WTDocument:2100", CheckoutState: "Checked in" });
        }
      }
    });

    const result = await submitter.submit({
      method: "PATCH",
      endpoint: "/Windchill/servlet/odata/DocMgmt/Documents('OR%3Awt.doc.WTDocument%3A2000')",
      payload: { Description: "updated" },
      outbox: { ...outboxRecord(), operation: "update_document", actionTypeId: "update_document" }
    });

    assert.equal(result.ok, false);
    assert.equal(result.retryable, true);
    assert.equal(captured[4]?.url, "http://windchill.local/Windchill/servlet/odata/DocMgmt/Documents('OR%3Awt.doc.WTDocument%3A2100')/PTC.DocMgmt.UndoCheckOut");
    assert.equal((result.responsePreview as { undoCheckout?: { ok?: boolean } }).undoCheckout?.ok, true);
  });

  it("undoes a BOM checkout when checkin transport fails", async () => {
    const captured: Array<{ url: string; init?: RequestInit }> = [];
    const submitter = createWindchillWrsMutationSubmitter({
      config: windchillSubmitterTestConfig(),
      fetch: async (url, init) => {
        captured.push({ url: String(url), init });
        switch (captured.length) {
          case 1: return csrfResponse();
          case 2: return jsonResponse({ ID: "OR:wt.part.WTPart:3100" });
          case 3: return jsonResponse({ value: [{ ID: "OR:wt.part.WTPart:4100", Number: "CHILD-1" }] });
          case 4: return jsonResponse({ ID: "OR:wt.part.WTPartUsageLink:5100" }, 201, "Created");
          case 5: throw new Error("checkin connection reset");
          default: return jsonResponse({ ID: "OR:wt.part.WTPart:3100", CheckoutState: "Checked in" });
        }
      }
    });

    const result = await submitter.submit({
      method: "PATCH",
      endpoint: "/Windchill/servlet/odata/ProdMgmt/Parts('OR%3Awt.part.WTPart%3A3000')",
      payload: { Action: "add_use", ChildNumber: "CHILD-1", Quantity: 1 },
      outbox: { ...outboxRecord(), operation: "update_bom", actionTypeId: "update_bom" }
    });

    assert.equal(result.ok, false);
    assert.equal(result.mutationSubmitted, true);
    assert.equal(result.transportCompleted, false);
    assert.match(result.blockers?.join("\n") ?? "", /connection reset/);
    assert.equal(captured[5]?.url, "http://windchill.local/Windchill/servlet/odata/ProdMgmt/Parts('OR%3Awt.part.WTPart%3A3100')/PTC.ProdMgmt.UndoCheckOut");
  });

  it("submits BOM remove_use through working-copy Uses lookup, delete, and checkin", async () => {
    const captured: Array<{ url: string; init?: RequestInit }> = [];
    const submitter = createWindchillWrsMutationSubmitter({
      config: windchillSubmitterTestConfig(),
      fetch: async (url, init) => {
        captured.push({ url: String(url), init });
        switch (captured.length) {
          case 1:
            return csrfResponse();
          case 2:
            return jsonResponse({ ID: "OR:wt.part.WTPart:3003", CheckoutState: "Working copy, checked-out to you" });
          case 3:
            return jsonResponse({
              value: [{
                ID: "OR:wt.part.WTPartUsageLink:5002",
                Uses: { Number: "CHILD-2" },
                Quantity: 1
              }]
            });
          case 4:
            return new Response(null, { status: 204, statusText: "No Content" });
          default:
            return jsonResponse({ ID: "OR:wt.part.WTPart:3003", CheckoutState: "Checked in", Version: "A.3" });
        }
      }
    });

    const result = await submitter.submit({
      method: "PATCH",
      endpoint: "/Windchill/servlet/odata/ProdMgmt/Parts('OR%3Awt.part.WTPart%3A3001')",
      payload: {
        Action: "remove_use",
        ChildNumber: "CHILD-2"
      },
      outbox: {
        ...outboxRecord(),
        operation: "update_bom",
        actionTypeId: "update_bom"
      }
    });

    assert.equal(result.ok, true);
    assert.equal(captured[2]?.url, "http://windchill.local/Windchill/servlet/odata/ProdMgmt/Parts('OR%3Awt.part.WTPart%3A3003')/Uses?$expand=Uses");
    assert.equal(captured[3]?.url, "http://windchill.local/Windchill/servlet/odata/ProdMgmt/Parts('OR%3Awt.part.WTPart%3A3003')/Uses('OR%3Awt.part.WTPartUsageLink%3A5002')");
    assert.equal(captured[3]?.init?.method, "DELETE");
    assert.equal(captured[4]?.url, "http://windchill.local/Windchill/servlet/odata/ProdMgmt/Parts('OR%3Awt.part.WTPart%3A3003')/PTC.ProdMgmt.CheckIn");
  });

  it("submits BOM update_quantity through working-copy Uses lookup, patch, and checkin", async () => {
    const captured: Array<{ url: string; init?: RequestInit }> = [];
    const submitter = createWindchillWrsMutationSubmitter({
      config: windchillSubmitterTestConfig(),
      fetch: async (url, init) => {
        captured.push({ url: String(url), init });
        switch (captured.length) {
          case 1:
            return csrfResponse();
          case 2:
            return jsonResponse({ ID: "OR:wt.part.WTPart:3010", CheckoutState: "Working copy, checked-out to you" });
          case 3:
            return jsonResponse({
              value: [{
                ID: "OR:wt.part.WTPartUsageLink:5010",
                Uses: { Number: "CHILD-10" },
                Quantity: 2
              }]
            });
          case 4:
            return jsonResponse({ ID: "OR:wt.part.WTPartUsageLink:5010", Quantity: 5 }, 200, "OK");
          default:
            return jsonResponse({ ID: "OR:wt.part.WTPart:3010", CheckoutState: "Checked in", Version: "A.4" });
        }
      }
    });

    const result = await submitter.submit({
      method: "PATCH",
      endpoint: "/Windchill/servlet/odata/ProdMgmt/Parts('OR%3Awt.part.WTPart%3A3001')",
      payload: {
        Action: "update_quantity",
        ChildNumber: "CHILD-10",
        Quantity: 5,
        Unit: "ea",
        FindNumber: "910"
      },
      outbox: {
        ...outboxRecord(),
        operation: "update_bom",
        actionTypeId: "update_bom"
      }
    });

    assert.equal(result.ok, true);
    assert.equal(captured[2]?.url, "http://windchill.local/Windchill/servlet/odata/ProdMgmt/Parts('OR%3Awt.part.WTPart%3A3010')/Uses?$expand=Uses");
    assert.equal(captured[3]?.url, "http://windchill.local/Windchill/servlet/odata/ProdMgmt/Parts('OR%3Awt.part.WTPart%3A3010')/Uses('OR%3Awt.part.WTPartUsageLink%3A5010')");
    assert.equal(captured[3]?.init?.method, "PATCH");
    assert.equal(captured[3]?.init?.body, JSON.stringify({
      Quantity: 5,
      Unit: { Value: "ea" },
      TraceCode: { Value: "0" },
      FindNumber: "910"
    }));
    assert.equal(captured[4]?.url, "http://windchill.local/Windchill/servlet/odata/ProdMgmt/Parts('OR%3Awt.part.WTPart%3A3010')/PTC.ProdMgmt.CheckIn");
  });

  it("undoes checkout when BOM update_quantity cannot find the usage link", async () => {
    const captured: Array<{ url: string; init?: RequestInit }> = [];
    const submitter = createWindchillWrsMutationSubmitter({
      config: windchillSubmitterTestConfig(),
      fetch: async (url, init) => {
        captured.push({ url: String(url), init });
        switch (captured.length) {
          case 1:
            return csrfResponse();
          case 2:
            return jsonResponse({ ID: "OR:wt.part.WTPart:3020", CheckoutState: "Working copy, checked-out to you" });
          case 3:
            return jsonResponse({ value: [] });
          default:
            return jsonResponse({ ID: "OR:wt.part.WTPart:3020", CheckoutState: "Checked in" });
        }
      }
    });

    const result = await submitter.submit({
      method: "PATCH",
      endpoint: "/Windchill/servlet/odata/ProdMgmt/Parts('OR%3Awt.part.WTPart%3A3001')",
      payload: {
        Action: "update_quantity",
        ChildNumber: "MISSING-CHILD",
        Quantity: 5
      },
      outbox: {
        ...outboxRecord(),
        operation: "update_bom",
        actionTypeId: "update_bom"
      }
    });

    assert.equal(result.ok, false);
    assert.equal(result.mutationSubmitted, true);
    assert.match(result.blockers?.join("\n") ?? "", /usage link/i);
    assert.equal(captured[2]?.url, "http://windchill.local/Windchill/servlet/odata/ProdMgmt/Parts('OR%3Awt.part.WTPart%3A3020')/Uses?$expand=Uses");
    assert.equal(captured[3]?.url, "http://windchill.local/Windchill/servlet/odata/ProdMgmt/Parts('OR%3Awt.part.WTPart%3A3020')/PTC.ProdMgmt.UndoCheckOut");
    assert.equal(captured[3]?.init?.method, "POST");
  });

  it("does not submit mutation when Windchill CSRF nonce cannot be obtained", async () => {
    const captured: string[] = [];
    const submitter = createWindchillWrsMutationSubmitter({
      config: {
        baseUrl: "http://windchill.local/Windchill",
        apiRoot: "/Windchill/servlet/odata",
        username: "wcadmin",
        password: "manager",
        timeoutMs: 100,
        previewLimit: 25,
        domains: [],
        projectIds: [],
        healthPath: "/Windchill/servlet/odata/DataAdmin/$metadata"
      },
      fetch: async (url) => {
        captured.push(String(url));
        return new Response(JSON.stringify({ error: "nonce unavailable" }), {
          status: 403,
          statusText: "Forbidden",
          headers: { "content-type": "application/json" }
        });
      }
    });
    const result = await submitter.submit({
      method: "POST",
      endpoint: "/Windchill/servlet/odata/ProdMgmt/Parts",
      payload: { Number: "WCAI-SUBMIT-003" },
      outbox: outboxRecord()
    });
    assert.equal(captured.length, 1);
    assert.equal(result.ok, false);
    assert.equal(result.mutationSubmitted, false);
    assert.match(result.blockers?.join("\n") ?? "", /CSRF nonce/i);
  });

  it("fails closed when a submitted Windchill mutation loses its response", async () => {
    let calls = 0;
    const submitter = createWindchillWrsMutationSubmitter({
      config: windchillSubmitterTestConfig(),
      fetch: async () => {
        calls += 1;
        if (calls === 1) {
          return new Response(JSON.stringify({ NonceKey: "CSRF_NONCE", NonceValue: "nonce-value" }), {
            status: 200,
            headers: { "content-type": "application/json" }
          });
        }
        throw new Error("socket hang up after request write");
      }
    });

    const result = await submitter.submit({
      method: "POST",
      endpoint: "/Windchill/servlet/odata/ProdMgmt/Parts",
      payload: { Number: "WCAI-SUBMIT-UNKNOWN" },
      outbox: outboxRecord()
    });

    assert.equal(calls, 2);
    assert.equal(result.ok, false);
    assert.equal(result.mutationSubmitted, true);
    assert.equal(result.transportCompleted, false);
    assert.equal(result.retryable, false);
    assert.match(result.blockers?.join("\n") ?? "", /socket hang up/);
  });

  it("blocks enabled mutation when live preflight detects a version conflict", async () => {
    let submits = 0;
    const executor = createWindchillGovernedWriteExecutor({
      realWriteEnabled: () => true,
      preflightChecker: {
        check: async (plan) => ({
          ...plan,
          ok: false,
          checkedAt: "2026-06-05T00:00:01.000Z",
          blockers: ["Windchill version conflict: expected A.1, current A.2."],
          warnings: [],
          currentVersion: "A.2",
          currentState: "In Work",
          responsePreview: { value: [{ Number: "0000000085", Version: "A.2", State: "In Work" }] }
        })
      },
      submitter: {
        submit: async () => {
          submits += 1;
          return { ok: true, retryable: false };
        }
      }
    });
    const dryRun = await executor.dryRun(updateDocumentProposalRecord());
    assert.equal(dryRun.preflight?.required, true);
    assert.equal(dryRun.preflight?.expectedVersion, "A.1");
    assert.match(dryRun.preflight?.lookupEndpoint ?? "", /Number eq '0000000085'/);

    const execution = await executor.execute?.({
      ...outboxRecord(),
      operation: "update_document",
      actionTypeId: "update_document",
      executorDryRun: dryRun
    });
    assert.equal(submits, 0);
    assert.equal(execution?.ok, false);
    assert.equal(execution?.mutationSubmitted, false);
    assert.equal(execution?.preflight?.currentVersion, "A.2");
    assert.equal(execution?.mutationAudit?.outcome, "blocked_before_submit");
    assert.equal(execution?.mutationAudit?.failureKind, "windchill_version_conflict");
    assert.deepEqual(execution?.mutationAudit?.retryGuidance?.slice(0, 2), [
      "Refresh the live Windchill object before retrying.",
      "Compare expectedVersion/expectedState with the current revision and lifecycle state."
    ]);
    assert.equal(execution?.mutationAudit?.rollback.required, false);
    assert.match(execution?.blockers.join("\n") ?? "", /version conflict/i);
  });

  it("uses saved ObjectSet target preview fields for update_document preflight when parameters omit the target", async () => {
    const executor = createWindchillGovernedWriteExecutor({
      realWriteEnabled: () => true,
      preflightChecker: {
        check: async (plan) => ({
          ...plan,
          ok: true,
          checkedAt: "2026-06-05T00:00:01.000Z",
          blockers: [],
          warnings: [],
          objectId: "OR:wt.doc.WTDocument:100956",
          currentVersion: "A.7",
          currentState: "Released",
          responsePreview: {
            value: [{
              ID: "OR:wt.doc.WTDocument:100956",
              Number: "0000000085",
              Version: "A.7",
              State: "Released"
            }]
          }
        })
      },
      submitter: {
        submit: async () => ({
          ok: true,
          status: 200,
          statusText: "OK",
          retryable: false,
          mutationSubmitted: true,
          transportCompleted: true,
          responsePreview: { ID: "OR:wt.doc.WTDocument:100956" }
        })
      }
    });

    const dryRun = await executor.dryRun(savedObjectSetUpdateDocumentProposalRecord());

    assert.equal(dryRun.preflight?.objectNumber, "0000000085");
    assert.equal(dryRun.preflight?.expectedVersion, "A.7");
    assert.equal(dryRun.preflight?.expectedState, "Released");
    assert.match(dryRun.preflight?.lookupEndpoint ?? "", /Number eq '0000000085'/);

    const execution = await executor.execute?.({
      ...outboxRecord(),
      operation: "update_document",
      actionTypeId: "update_document",
      executorDryRun: dryRun
    });

    assert.equal(execution?.ok, true);
    assert.equal(execution?.preflight?.objectId, "OR:wt.doc.WTDocument:100956");
    assert.equal(execution?.mutationAudit?.outcome, "succeeded");
  });

  it("submits update_document to the preflight-resolved Windchill entity endpoint", async () => {
    let submittedEndpoint = "";
    const executor = createWindchillGovernedWriteExecutor({
      realWriteEnabled: () => true,
      preflightChecker: {
        check: async (plan) => ({
          ...plan,
          ok: true,
          checkedAt: "2026-06-05T00:00:01.000Z",
          blockers: [],
          warnings: [],
          objectId: "OR:wt.doc.WTDocument:100956",
          currentVersion: "A.1",
          currentState: "In Work",
          responsePreview: { value: [{ ID: "OR:wt.doc.WTDocument:100956", Number: "0000000085", Version: "A.1" }] }
        })
      },
      submitter: {
        submit: async (request) => {
          submittedEndpoint = request.endpoint;
          return {
            ok: true,
            status: 200,
            statusText: "OK",
            retryable: false,
            mutationSubmitted: true,
            transportCompleted: true,
            responsePreview: { ID: "OR:wt.doc.WTDocument:100956", Comments: "updated" }
          };
        }
      }
    });
    const dryRun = await executor.dryRun(updateDocumentProposalRecord());
    const execution = await executor.execute?.({
      ...outboxRecord(),
      operation: "update_document",
      actionTypeId: "update_document",
      executorDryRun: dryRun
    });
    assert.equal(execution?.ok, true);
    assert.equal(submittedEndpoint, "/Windchill/servlet/odata/DocMgmt/Documents('OR%3Awt.doc.WTDocument%3A100956')");
    assert.equal(execution?.mutationAudit?.endpoint, submittedEndpoint);
    assert.equal(execution?.preflight?.objectId, "OR:wt.doc.WTDocument:100956");
  });

  it("records rollback guidance when a submitted mutation response fails", async () => {
    const executor = createWindchillGovernedWriteExecutor({
      realWriteEnabled: () => true,
      submitter: {
        submit: async () => ({
          ok: false,
          status: 409,
          statusText: "Conflict",
          retryable: false,
          transportCompleted: true,
          responsePreview: { error: "WTPart already exists" },
          blockers: ["Windchill WRS returned HTTP 409 Conflict."]
        })
      }
    });
    const dryRun = await executor.dryRun(proposalRecord());
    const execution = await executor.execute?.({
      ...outboxRecord(),
      realWriteEnabled: true,
      executorDryRun: dryRun
    });
    assert.equal(execution?.ok, false);
    assert.equal(execution?.mutationSubmitted, true);
    assert.equal(execution?.mutationAudit?.outcome, "failed");
    assert.equal(execution?.mutationAudit?.responseStatus, 409);
    assert.equal(execution?.mutationAudit?.failureKind, "windchill_validation_error");
    assert.equal(execution?.mutationAudit?.rollback.required, true);
    assert.equal(execution?.mutationAudit?.rollback.status, "manual_review_required");
    assert.match(execution?.mutationAudit?.rollback.reason ?? "", /partial side effects/i);
  });

  it("classifies submitted Windchill version conflicts with retry guidance", async () => {
    const executor = createWindchillGovernedWriteExecutor({
      realWriteEnabled: () => true,
      preflightChecker: {
        check: async (plan) => ({
          ...plan,
          ok: true,
          checkedAt: "2026-06-05T00:00:01.000Z",
          blockers: [],
          warnings: [],
          objectId: "OR:wt.doc.WTDocument:100956",
          currentVersion: "A.1",
          currentState: "In Work",
          responsePreview: { value: [{ ID: "OR:wt.doc.WTDocument:100956", Number: "0000000085", Version: "A.1" }] }
        })
      },
      submitter: {
        submit: async () => ({
          ok: false,
          status: 409,
          statusText: "Conflict",
          retryable: false,
          mutationSubmitted: true,
          transportCompleted: true,
          responsePreview: { error: "Version mismatch for controlled WTDocument update." },
          blockers: ["Windchill WRS returned HTTP 409 Conflict."]
        })
      }
    });
    const dryRun = await executor.dryRun(updateDocumentProposalRecord());
    const execution = await executor.execute?.({
      ...outboxRecord(),
      operation: "update_document",
      actionTypeId: "update_document",
      executorDryRun: dryRun
    });
    assert.equal(execution?.ok, false);
    assert.equal(execution?.mutationAudit?.failureKind, "windchill_version_conflict");
    assert.match(execution?.mutationAudit?.rollback.reason ?? "", /target version/i);
    assert.match(execution?.mutationAudit?.rollback.suggestedAction ?? "", /Refresh the live Windchill target/i);
    assert.ok(execution?.mutationAudit?.rollback.evidence.includes("conflict:version"));
    assert.deepEqual(execution?.mutationAudit?.retryGuidance?.slice(0, 2), [
      "Refresh the live Windchill object before retrying.",
      "Compare expectedVersion/expectedState with the current revision and lifecycle state."
    ]);
  });

  it("classifies submitted Windchill checkout conflicts separately from version conflicts", async () => {
    const executor = createWindchillGovernedWriteExecutor({
      realWriteEnabled: () => true,
      preflightChecker: {
        check: async (plan) => ({
          ...plan,
          ok: true,
          checkedAt: "2026-06-05T00:00:01.000Z",
          blockers: [],
          warnings: [],
          objectId: "OR:wt.doc.WTDocument:100956",
          currentVersion: "A.1",
          currentState: "In Work",
          responsePreview: { value: [{ ID: "OR:wt.doc.WTDocument:100956", Number: "0000000085", Version: "A.1" }] }
        })
      },
      submitter: {
        submit: async () => ({
          ok: false,
          status: 409,
          statusText: "Conflict",
          retryable: false,
          mutationSubmitted: true,
          transportCompleted: true,
          responsePreview: { checkout: { error: "Object is already checked out by another user." } },
          blockers: ["Windchill WRS returned HTTP 409 Conflict."]
        })
      }
    });
    const dryRun = await executor.dryRun(updateDocumentProposalRecord());
    const execution = await executor.execute?.({
      ...outboxRecord(),
      operation: "update_document",
      actionTypeId: "update_document",
      executorDryRun: dryRun
    });
    assert.equal(execution?.ok, false);
    assert.equal(execution?.mutationAudit?.failureKind, "windchill_checkout_conflict");
    assert.match(execution?.mutationAudit?.rollback.reason ?? "", /checkout\/checkin/i);
    assert.match(execution?.mutationAudit?.rollback.suggestedAction ?? "", /checkout owner/i);
    assert.ok(execution?.mutationAudit?.rollback.evidence.includes("conflict:checkout"));
    assert.deepEqual(execution?.mutationAudit?.retryGuidance?.slice(0, 2), [
      "Inspect the Windchill checkout owner and working-copy state.",
      "Undo stale checkout only after operator approval."
    ]);
  });

  it("classifies missing BOM usage links as manual-review failures", async () => {
    const executor = createWindchillGovernedWriteExecutor({
      realWriteEnabled: () => true,
      preflightChecker: {
        check: async (plan) => ({
          ...plan,
          ok: true,
          checkedAt: "2026-06-05T00:00:01.000Z",
          blockers: [],
          warnings: [],
          objectId: "OR:wt.part.WTPart:1001",
          currentVersion: "A.2",
          currentState: "In Work",
          responsePreview: { value: [{ ID: "OR:wt.part.WTPart:1001", Number: "PARENT-1", Version: "A.2" }] }
        })
      },
      submitter: {
        submit: async () => ({
          ok: false,
          status: 200,
          statusText: "OK",
          retryable: false,
          mutationSubmitted: true,
          transportCompleted: true,
          responsePreview: {
            checkout: { ID: "OR:wt.part.WTPart:1002" },
            updateUse: { usesLookup: { value: [] } },
            undoCheckout: { ok: true }
          },
          blockers: ["Windchill BOM usage link for child CHILD-MISSING was not found on the working copy."]
        })
      }
    });
    const dryRun = await executor.dryRun({
      ...updateBomProposalRecord(),
      parameters: {
        parentNumber: "PARENT-1",
        childNumber: "CHILD-MISSING",
        expectedVersion: "A.2",
        expectedState: "In Work",
        bomAction: "update_quantity",
        quantity: 5
      }
    });
    const execution = await executor.execute?.({
      ...outboxRecord(),
      operation: "update_bom",
      actionTypeId: "update_bom",
      executorDryRun: dryRun
    });
    assert.equal(execution?.ok, false);
    assert.equal(execution?.mutationSubmitted, true);
    assert.equal(execution?.mutationAudit?.failureKind, "windchill_bom_usage_missing");
    assert.equal(execution?.mutationAudit?.rollback.status, "manual_review_required");
    assert.match(execution?.mutationAudit?.rollback.suggestedAction ?? "", /parent BOM structure/i);
    assert.ok(execution?.mutationAudit?.rollback.evidence.includes("conflict:bom-usage-missing"));
    assert.deepEqual(execution?.mutationAudit?.retryGuidance?.slice(0, 2), [
      "Inspect the parent BOM structure and confirm whether the child usage still exists.",
      "Refresh or regenerate the governed proposal if the BOM changed intentionally."
    ]);
  });

  it("marks transport failures as requiring manual Windchill review before retry", async () => {
    const executor = createWindchillGovernedWriteExecutor({
      realWriteEnabled: () => true,
      submitter: {
        submit: async () => ({
          ok: false,
          retryable: true,
          transportCompleted: false,
          blockers: ["socket hang up"]
        })
      }
    });
    const dryRun = await executor.dryRun(proposalRecord());
    const execution = await executor.execute?.({
      ...outboxRecord(),
      realWriteEnabled: true,
      executorDryRun: dryRun
    });
    assert.equal(execution?.ok, false);
    assert.equal(execution?.mutationAudit?.outcome, "submitted");
    assert.equal(execution?.mutationAudit?.failureKind, "windchill_transport_unknown");
    assert.equal(execution?.mutationAudit?.rollback.required, true);
    assert.equal(execution?.mutationAudit?.rollback.status, "manual_review_required");
    assert.match(execution?.mutationAudit?.rollback.reason ?? "", /side effects are unknown/i);
  });

  it("checks Windchill WRS preflight through a guarded lookup request", async () => {
    let captured: { url: string; init?: RequestInit } | undefined;
    const checker = createWindchillWrsPreflightChecker({
      config: {
        baseUrl: "http://windchill.local/Windchill",
        apiRoot: "/Windchill/servlet/odata",
        username: "wcadmin",
        password: "manager",
        timeoutMs: 100,
        previewLimit: 25,
        domains: [],
        projectIds: [],
        healthPath: "/Windchill/servlet/odata/DataAdmin/$metadata"
      },
      fetch: async (url, init) => {
        captured = { url: String(url), init };
        return new Response(JSON.stringify({
          value: [{ Number: "0000000085", Version: "A.1", State: "In Work" }]
        }), {
          status: 200,
          statusText: "OK",
          headers: { "content-type": "application/json" }
        });
      }
    });

    const result = await checker.check({
      required: true,
      objectNumber: "0000000085",
      expectedVersion: "A.1",
      expectedState: "In Work",
      lookupEndpoint: "/Windchill/servlet/odata/DocMgmt/Documents?$filter=Number eq '0000000085'&$top=1",
      checks: ["Lookup current Windchill object before mutation."]
    });
    assert.equal(result.ok, true);
    assert.equal(result.currentVersion, "A.1");
    assert.equal(result.currentState, "In Work");
    assert.equal(captured?.url, "http://windchill.local/Windchill/servlet/odata/DocMgmt/Documents?$filter=Number eq '0000000085'&$top=1");
    assert.equal(captured?.init?.method, "GET");
    assert.equal((captured?.init?.headers as Record<string, string>).authorization, "Basic d2NhZG1pbjptYW5hZ2Vy");
  });
});

function proposalRecord(): WriteProposalRecord {
  return {
    proposalId: "proposal-one",
    createdAt: "2026-06-05T00:00:00.000Z",
    status: "approved",
    mode: "write_proposed",
    riskLevel: "high",
    title: "Create Windchill part",
    question: "Create part",
    operation: "create_part",
    actionTypeId: "create_part",
    target: "WindchillPart",
    rationale: "Test",
    parameters: {
      partNumber: "WCAI-SUBMIT-001",
      name: "Submit smoke part",
      contextId: "Demo Product",
      traceCode: "CHANGE-1"
    },
    evidencePreview: [],
    actions: [{
      id: "create-windchill-part",
      label: "Create Windchill part",
      permission: "write",
      target: "WindchillPart",
      endpoint: "/Windchill/servlet/odata/ProdMgmt/Parts",
      riskLevel: "high"
    }],
    approvalRequired: true,
    blockedReason: ""
  };
}

function outboxRecord(): WriteExecutionOutboxRecord {
  return {
    outboxId: "outbox-one",
    proposalId: "proposal-one",
    projectId: "demo-manufacturing-ops",
    operation: "create_part",
    actionTypeId: "create_part",
    status: "waiting_executor",
    attempt: 1,
    maxAttempts: 3,
    createdAt: "2026-06-05T00:00:00.000Z",
    updatedAt: "2026-06-05T00:00:00.000Z",
    readinessBlockers: [],
    readinessWarnings: [],
    realWriteEnabled: true,
    executorAttached: true
  };
}

function updateDocumentProposalRecord(): WriteProposalRecord {
  return {
    ...proposalRecord(),
    proposalId: "proposal-update-document",
    title: "Update Windchill document",
    question: "Update document",
    operation: "update_document",
    actionTypeId: "update_document",
    target: "WindchillDocument",
    parameters: {
      documentNumber: "0000000085",
      expectedVersion: "A.1",
      expectedState: "In Work",
      propertyName: "Title",
      value: "Updated controlled title",
      traceCode: "CHANGE-2"
    },
    actions: [{
      id: "update-windchill-document",
      label: "Update Windchill document",
      permission: "write",
      target: "WindchillDocument",
      endpoint: "/Windchill/servlet/odata/DocMgmt/Documents",
      riskLevel: "high"
    }]
  };
}

function updateBomProposalRecord(): WriteProposalRecord {
  return {
    ...proposalRecord(),
    proposalId: "proposal-update-bom",
    title: "Update Windchill BOM",
    question: "Update BOM",
    operation: "update_bom",
    actionTypeId: "update_bom",
    target: "WindchillPart PARENT-1",
    parameters: {
      parentNumber: "PARENT-1",
      childNumber: "CHILD-1",
      expectedVersion: "A.1",
      expectedState: "In Work",
      bomAction: "update_quantity",
      quantity: 5,
      traceCode: "CHANGE-BOM"
    },
    actions: [{
      id: "update-windchill-bom-usage",
      label: "Update Windchill BOM",
      permission: "write",
      target: "WindchillBomUsage",
      endpoint: "/Windchill/servlet/odata/ProdMgmt/PartUses",
      riskLevel: "high"
    }]
  };
}

function savedObjectSetUpdateDocumentProposalRecord(): WriteProposalRecord {
  const proposal = updateDocumentProposalRecord();
  const parameters = { ...proposal.parameters };
  delete parameters.documentNumber;
  delete parameters.expectedVersion;
  delete parameters.expectedState;
  return {
    ...proposal,
    proposalId: "proposal-update-document-saved-object-set",
    target: "Selected Windchill documents",
    executionTarget: {
      kind: "saved_object_set",
      savedObjectSetId: "saved-windchill-documents",
      objectTypeId: "WindchillDocument",
      name: "Selected Windchill documents",
      total: 1,
      objectIdPreview: ["0000000085"],
      objectPreview: [{
        objectTypeId: "WindchillDocument",
        objectId: "0000000085",
        displayName: "0000000085",
        properties: {
          Number: "0000000085",
          Version: "A.7",
          State: "Released",
          Title: "Bound document"
        },
        source: {
          sourceSystem: "windchill",
          dataSourceId: "platform.windchill",
          recordId: "OR:wt.doc.WTDocument:100956"
        }
      }],
      membershipVersion: "membership-v1",
      savedAt: "2026-06-05T00:00:00.000Z"
    },
    targetValidation: {
      ok: true,
      generatedAt: "2026-06-05T00:00:00.000Z",
      target: "Selected Windchill documents",
      executionTarget: {
        kind: "saved_object_set",
        savedObjectSetId: "saved-windchill-documents",
        objectTypeId: "WindchillDocument",
        name: "Selected Windchill documents",
        total: 1,
        objectIdPreview: ["0000000085"],
        membershipVersion: "membership-v1",
        savedAt: "2026-06-05T00:00:00.000Z"
      },
      summary: {
        targetKind: "saved_object_set",
        savedObjectSetBound: true,
        errors: 0,
        warnings: 0
      },
      issues: []
    },
    parameters
  };
}

function windchillSubmitterTestConfig() {
  return {
    baseUrl: "http://windchill.local/Windchill",
    apiRoot: "/Windchill/servlet/odata",
    username: "wcadmin",
    password: "manager",
    timeoutMs: 100,
    previewLimit: 25,
    domains: [],
    projectIds: [],
    healthPath: "/Windchill/servlet/odata/DataAdmin/$metadata"
  };
}

function csrfResponse(): Response {
  return jsonResponse(
    { NonceKey: "CSRF_NONCE", NonceValue: "nonce-one" },
    200,
    "OK",
    { "set-cookie": "JSESSIONID=abc123; Path=/Windchill" }
  );
}

function jsonResponse(
  payload: unknown,
  status = 200,
  statusText = "OK",
  headers: Record<string, string> = {}
): Response {
  return new Response(JSON.stringify(payload), {
    status,
    statusText,
    headers: { "content-type": "application/json", ...headers }
  });
}

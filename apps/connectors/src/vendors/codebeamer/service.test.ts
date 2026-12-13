import { CodebeamerRestClient } from "./service_core.js";
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { createConnectorServiceRuntime } from "../../service_dispatch.js";
import type { DataConnectionConnectorRunSyncStreamResult } from "../../connector_runtime.js";
import {
  CODEBEAMER_CONNECTOR_ID,
  CODEBEAMER_SOURCE_ID,
  CODEBEAMER_SYNC_ID,
  CODEBEAMER_SOURCE_TYPE_ID,
  CODEBEAMER_TRACE_SYNC_ID,
  codebeamerServiceConfigFromEnv,
  createCodebeamerConnectorServiceRuntime
} from "./service.js";

async function collectStreamRows(streamed: DataConnectionConnectorRunSyncStreamResult) {
  const rows = [];
  for (const artifact of streamed.artifacts) {
    for await (const row of artifact.rows) rows.push(row);
  }
  return rows;
}

describe("Codebeamer connector service runtime", () => {
  it("reads bounded sync pagination settings from the service environment", () => {
    const config = codebeamerServiceConfigFromEnv({
      CODEBEAMER_BASE_URL: "https://tenant.codebeamer.example.com",
      CODEBEAMER_API_ROOT: "api/v3/",
      CODEBEAMER_AUTH_MODE: "form",
      CODEBEAMER_TOKEN: "token",
      CODEBEAMER_TRACKER_IDS: "3253, 4322,3253",
      CODEBEAMER_SYNC_MODIFIED_SINCE: "2026-06-01T00:00:00.000Z",
      CODEBEAMER_ENABLE_WRITEBACK: "true",
      CODEBEAMER_SYNC_MAX_PAGES: "9"
    });

    assert.equal(config.baseUrl, "https://tenant.codebeamer.example.com");
    assert.equal(config.apiRoot, "api/v3/");
    assert.equal(config.authMode, "form");
    assert.deepEqual(config.trackerIds, ["3253", "4322"]);
    assert.equal(config.syncModifiedSince, "2026-06-01T00:00:00.000Z");
    assert.equal(config.writebackEnabled, true);
    assert.equal(config.syncMaxPages, 9);
  });

  it("validates the service manifest and tests a live REST credential path", async () => {
    const calls: string[] = [];
    const runtime = createConnectorServiceRuntime(createCodebeamerConnectorServiceRuntime({
      config: configuredService(),
      fetch: async (url) => {
        calls.push(String(url));
        return jsonResponse({ id: 1, name: "connector-user" });
      }
    }));

    assert.deepEqual(runtime.validate().gaps, []);

    const response = await runtime.dispatch(testConnectionRequest());
    assert.equal(response.operation, "testConnection");
    assert.equal(response.ok, true);
    assert.match(response.summary, /Connected to http:\/\/codebeamer.local\/cb/);
    assert.equal(calls[0], "http://codebeamer.local/cb/api/v3/users/self");
  });

  it("falls back to project discovery when users/self is not supported", async () => {
    const calls: string[] = [];
    const runtime = createConnectorServiceRuntime(createCodebeamerConnectorServiceRuntime({
      config: configuredService(),
      fetch: async (url) => {
        calls.push(String(url));
        if (String(url).endsWith("/users/self")) {
          return jsonResponse({ message: "unsupported" }, 400);
        }
        return jsonResponse([{ id: 2, name: "codebeamer DPT Project" }]);
      }
    }));

    const response = await runtime.dispatch(testConnectionRequest());
    assert.equal(response.operation, "testConnection");
    assert.equal(response.ok, true);
    assert.match(response.summary, /project discovery probe succeeded/);
    assert.deepEqual(calls, [
      "http://codebeamer.local/cb/api/v3/users/self",
      "http://codebeamer.local/cb/api/v3/projects?pageSize=1"
    ]);
  });

  it("supports cloud Codebeamer base URLs without a /cb context path", async () => {
    const calls: Array<{ url: string; authorization?: string }> = [];
    const runtime = createConnectorServiceRuntime(createCodebeamerConnectorServiceRuntime({
      config: {
        baseUrl: "https://tenant.codebeamer.example.com",
        apiRoot: "api/v3/",
        token: "cloud-token",
        writebackEnabled: false,
        timeoutMs: 1000,
        previewLimit: 2,
        syncMaxPages: 2
      },
      fetch: async (url, init) => {
        const headers = init?.headers as Record<string, string> | undefined;
        calls.push({ url: String(url), authorization: headers?.authorization });
        return jsonResponse({ id: 100, name: "cloud user" });
      }
    }));

    const response = await runtime.dispatch(testConnectionRequest());
    assert.equal(response.operation, "testConnection");
    assert.equal(response.ok, true);
    assert.deepEqual(calls, [{
      url: "https://tenant.codebeamer.example.com/api/v3/users/self",
      authorization: "Bearer cloud-token"
    }]);
  });

  it("supports Codebeamer form login sessions when basic auth is not accepted", async () => {
    const calls: Array<{ url: string; method?: string; authorization?: string; cookie?: string; body?: string }> = [];
    const runtime = createConnectorServiceRuntime(createCodebeamerConnectorServiceRuntime({
      config: configuredService({ authMode: "form" }),
      fetch: async (url, init) => {
        const headers = init?.headers as Record<string, string> | undefined;
        calls.push({
          url: String(url),
          method: init?.method,
          authorization: headers?.authorization,
          cookie: headers?.cookie,
          body: init?.body ? String(init.body) : undefined
        });
        if (String(url).endsWith("/login")) {
          return new Response('csrfToken = "csrf-123"', {
            status: 200,
            headers: { "content-type": "text/html", "set-cookie": "JSESSIONID=login; Path=/cb/" }
          });
        }
        if (String(url).endsWith("/login.spr")) {
          assert.match(String(init?.body), /user=user/);
          assert.match(String(init?.body), /password=pass/);
          assert.match(String(init?.body), /_csrf=csrf-123/);
          return new Response("<html>ok</html>", {
            status: 200,
            headers: { "content-type": "text/html", "set-cookie": "JSESSIONID=session; Path=/cb/" }
          });
        }
        return jsonResponse({ id: 100, name: "session user" });
      }
    }));

    const response = await runtime.dispatch(testConnectionRequest());

    assert.equal(response.operation, "testConnection");
    assert.equal(response.ok, true);
    assert.deepEqual(calls.map((call) => ({
      url: call.url,
      method: call.method,
      authorization: call.authorization,
      cookie: call.cookie
    })), [
      {
        url: "http://codebeamer.local/cb/login",
        method: "GET",
        authorization: undefined,
        cookie: undefined
      },
      {
        url: "http://codebeamer.local/cb/login.spr",
        method: "POST",
        authorization: undefined,
        cookie: "JSESSIONID=login"
      },
      {
        url: "http://codebeamer.local/cb/api/v3/users/self",
        method: "GET",
        authorization: undefined,
        cookie: "JSESSIONID=session"
      }
    ]);
  });

  it("discovers a configured tracker through Codebeamer REST", async () => {
    const runtime = createConnectorServiceRuntime(createCodebeamerConnectorServiceRuntime({
      config: configuredService({ trackerId: "3253" }),
      fetch: async (url) => {
        assert.equal(String(url), "http://codebeamer.local/cb/api/v3/trackers/3253");
        return jsonResponse({
          id: 3253,
          name: "DPT Item Tracker",
          project: { id: 2, name: "codebeamer DPT Project" }
        });
      }
    }));

    const response = await runtime.dispatch({
      operation: "discoverSources",
      connectorId: CODEBEAMER_CONNECTOR_ID,
      sourceTypeId: CODEBEAMER_SOURCE_TYPE_ID,
      query: "DPT",
      limit: 5
    });
    assert.equal(response.operation, "discoverSources");
    assert.equal(response.sources[0]?.objectRef, "tracker:3253");
    assert.equal(response.sources[0]?.name, "DPT Item Tracker");
    assert.equal(response.sources[0]?.metadata?.projectId, "2");
  });

  it("discovers configured tracker allowlists without project-wide discovery", async () => {
    const calls: string[] = [];
    const runtime = createConnectorServiceRuntime(createCodebeamerConnectorServiceRuntime({
      config: configuredService({ trackerIds: ["3253", "4322"] }),
      fetch: async (url) => {
        calls.push(String(url));
        if (String(url).endsWith("/trackers/3253")) {
          return jsonResponse({ id: 3253, name: "Requirements" });
        }
        return jsonResponse({ id: 4322, name: "Tasks" });
      }
    }));

    const response = await runtime.dispatch({
      operation: "discoverSources",
      connectorId: CODEBEAMER_CONNECTOR_ID,
      sourceTypeId: CODEBEAMER_SOURCE_TYPE_ID,
      limit: 10
    });

    assert.equal(response.operation, "discoverSources");
    assert.deepEqual(response.sources.map((source) => source.objectRef), ["tracker:3253", "tracker:4322"]);
    assert.deepEqual(calls, [
      "http://codebeamer.local/cb/api/v3/trackers/3253",
      "http://codebeamer.local/cb/api/v3/trackers/4322"
    ]);
  });

  it("discovers trackers under a configured Codebeamer project", async () => {
    const calls: string[] = [];
    const runtime = createConnectorServiceRuntime(createCodebeamerConnectorServiceRuntime({
      config: configuredService({ projectId: "2" }),
      fetch: async (url) => {
        calls.push(String(url));
        if (String(url).endsWith("/projects/2/trackers")) {
          return jsonResponse({
            trackers: [
              { id: 3253, name: "Requirements", project: { id: 2, name: "codebeamer DPT Project" } },
              { id: 4322, name: "Raw requirements", project: { id: 2, name: "codebeamer DPT Project" } }
            ]
          });
        }
        return jsonResponse({ id: 2, name: "codebeamer DPT Project", keyName: "DPT" });
      }
    }));

    const response = await runtime.dispatch({
      operation: "discoverSources",
      connectorId: CODEBEAMER_CONNECTOR_ID,
      sourceTypeId: CODEBEAMER_SOURCE_TYPE_ID,
      query: "requirements",
      limit: 10
    });

    assert.equal(response.operation, "discoverSources");
    assert.deepEqual(response.sources.map((source) => source.objectRef), [
      "tracker:3253",
      "tracker:4322"
    ]);
    assert.deepEqual(calls, [
      "http://codebeamer.local/cb/api/v3/projects/2",
      "http://codebeamer.local/cb/api/v3/projects/2/trackers"
    ]);
  });

  it("previews project tracker items across discovered trackers", async () => {
    const calls: string[] = [];
    const runtime = createConnectorServiceRuntime(createCodebeamerConnectorServiceRuntime({
      config: configuredService({ projectId: "2" }),
      fetch: async (url) => {
        calls.push(String(url));
        if (String(url).endsWith("/projects/2/trackers")) {
          return jsonResponse({
            trackers: [
              { id: 3253, name: "Requirements" },
              { id: 4322, name: "Tasks" }
            ]
          });
        }
        if (String(url).endsWith("/trackers/3253/fields")) return jsonResponse({ fields: [] });
        if (String(url).includes("/trackers/3253/items")) {
          return jsonResponse({
            total: 3,
            items: [{ id: 1176, name: "Requirement A", tracker: { name: "Requirements" } }]
          });
        }
        if (String(url).includes("/trackers/4322/items")) {
          return jsonResponse({
            total: 5,
            items: [{ id: 1518, name: "Task B", tracker: { name: "Tasks" } }]
          });
        }
        return jsonResponse({ fields: [] });
      }
    }));

    const response = await runtime.dispatch({
      operation: "previewRecords",
      connectorId: CODEBEAMER_CONNECTOR_ID,
      sourceTypeId: CODEBEAMER_SOURCE_TYPE_ID,
      objectRef: "project:2",
      limit: 2,
      fieldNames: ["Item ID", "Tracker", "Name"]
    });

    assert.equal(response.operation, "previewRecords");
    assert.equal(response.ok, true);
    assert.deepEqual(response.rows, [
      ["1176", "Requirements", "Requirement A"],
      ["1518", "Tasks", "Task B"]
    ]);
    assert.equal(response.rowCount, 8);
    assert.equal(calls.filter((call) => call.endsWith("/projects/2/trackers")).length, 2);
  });

  it("previews root source items across a configured tracker allowlist", async () => {
    const calls: string[] = [];
    const runtime = createConnectorServiceRuntime(createCodebeamerConnectorServiceRuntime({
      config: configuredService({ trackerIds: ["3253", "4322"] }),
      fetch: async (url) => {
        calls.push(String(url));
        if (String(url).endsWith("/trackers/3253/fields")) return jsonResponse({ fields: [] });
        if (String(url).includes("/trackers/3253/items")) {
          return jsonResponse({ total: 1, items: [{ id: 1176, name: "Requirement A" }] });
        }
        return jsonResponse({ total: 1, items: [{ id: 1518, name: "Task B" }] });
      }
    }));

    const response = await runtime.dispatch({
      operation: "previewRecords",
      connectorId: CODEBEAMER_CONNECTOR_ID,
      sourceTypeId: CODEBEAMER_SOURCE_TYPE_ID,
      objectRef: CODEBEAMER_SOURCE_ID,
      limit: 2,
      fieldNames: ["Item ID", "Tracker", "Name"]
    });

    assert.equal(response.operation, "previewRecords");
    assert.deepEqual(response.rows, [
      ["1176", "Tracker 3253", "Requirement A"],
      ["1518", "Tracker 4322", "Task B"]
    ]);
    assert.deepEqual(calls, [
      "http://codebeamer.local/cb/api/v3/trackers/3253/fields",
      "http://codebeamer.local/cb/api/v3/trackers/4322/fields",
      "http://codebeamer.local/cb/api/v3/trackers/3253/items?page=1&pageSize=2",
      "http://codebeamer.local/cb/api/v3/trackers/4322/items?page=1&pageSize=1"
    ]);
  });

  it("merges root source schema fields across a configured tracker allowlist", async () => {
    const calls: string[] = [];
    const runtime = createConnectorServiceRuntime(createCodebeamerConnectorServiceRuntime({
      config: configuredService({ trackerIds: ["3253", "4322"] }),
      fetch: async (url) => {
        calls.push(String(url));
        if (String(url).endsWith("/trackers/3253/fields")) {
          return jsonResponse({ fields: [{ id: 9001, name: "ASIL", type: "choice" }] });
        }
        return jsonResponse({ fields: [{ id: 9101, name: "Sprint", type: "text" }] });
      }
    }));

    const response = await runtime.dispatch({
      operation: "inspectSchema",
      connectorId: CODEBEAMER_CONNECTOR_ID,
      sourceTypeId: CODEBEAMER_SOURCE_TYPE_ID,
      objectRef: CODEBEAMER_SOURCE_ID
    });

    assert.equal(response.operation, "inspectSchema");
    assert.deepEqual(response.schema.slice(-2).map((field) => field.name), ["ASIL", "Sprint"]);
    assert.deepEqual(calls, [
      "http://codebeamer.local/cb/api/v3/trackers/3253/fields",
      "http://codebeamer.local/cb/api/v3/trackers/4322/fields"
    ]);
  });

  it("previews tracker item records from a configured tracker", async () => {
    const runtime = createConnectorServiceRuntime(createCodebeamerConnectorServiceRuntime({
      config: configuredService({ trackerId: "3253" }),
      fetch: async (url) => {
        if (String(url).endsWith("/trackers/3253/fields")) return jsonResponse({ fields: [] });
        assert.equal(String(url), "http://codebeamer.local/cb/api/v3/trackers/3253/items?page=1&pageSize=2");
        return jsonResponse({
          total: 2,
          items: [
            {
              id: 1176,
              name: "Brake lamp requirement",
              tracker: { name: "DPT Item Tracker" },
              status: { name: "New" },
              priority: { name: "High" },
              assignedTo: [{ name: "connector-user" }],
              modifiedAt: "2026-06-13T06:00:00.000Z"
            }
          ]
        });
      }
    }));

    const response = await runtime.dispatch({
      operation: "previewRecords",
      connectorId: CODEBEAMER_CONNECTOR_ID,
      sourceTypeId: CODEBEAMER_SOURCE_TYPE_ID,
      objectRef: "tracker:3253",
      limit: 2,
      fieldNames: ["Item ID", "Name", "Assigned To", "URL"]
    });
    assert.equal(response.operation, "previewRecords");
    assert.deepEqual(response.fields.map((field) => field.name), ["Item ID", "Name", "Assigned To", "URL"]);
    assert.deepEqual(response.rows[0], [
      "1176",
      "Brake lamp requirement",
      "connector-user",
      "http://codebeamer.local/cb/issue/1176"
    ]);
    assert.equal(response.rowCount, 2);
  });

  it("discovers tracker schema fields and previews custom Codebeamer field values", async () => {
    const calls: string[] = [];
    const runtime = createConnectorServiceRuntime(createCodebeamerConnectorServiceRuntime({
      config: configuredService({ trackerId: "4322" }),
      fetch: async (url) => {
        calls.push(String(url));
        if (String(url).endsWith("/trackers/4322/fields")) {
          return jsonResponse({
            fields: [
              { id: 9001, name: "ASIL", type: "choice" },
              { id: 9002, name: "Verification Method", type: "text" }
            ]
          });
        }
        return jsonResponse({
          total: 1,
          items: [{
            id: 1518,
            name: "Recovered requirement",
            upstreamReferences: [{ target: { id: 1100, name: "Parent requirement" }, relationType: "parent" }],
            downstreamReferences: [{ item: { id: 2221, name: "Child task" }, relation: { name: "verifies" } }],
            customFields: [
              { fieldId: 9001, name: "ASIL", values: [{ name: "ASIL-B" }] },
              { field: { id: 9002, name: "Verification Method" }, value: "Bench test" },
              { field: { id: 9100, name: "Trace Links" }, values: [{ id: 2220, name: "Linked test case" }] }
            ]
          }]
        });
      }
    }));

    const schema = await runtime.dispatch({
      operation: "inspectSchema",
      connectorId: CODEBEAMER_CONNECTOR_ID,
      sourceTypeId: CODEBEAMER_SOURCE_TYPE_ID,
      objectRef: CODEBEAMER_SOURCE_ID
    });
    assert.equal(schema.operation, "inspectSchema");
    assert.deepEqual(schema.schema.slice(-2).map((field) => field.name), ["ASIL", "Verification Method"]);

    const preview = await runtime.dispatch({
      operation: "previewRecords",
      connectorId: CODEBEAMER_CONNECTOR_ID,
      sourceTypeId: CODEBEAMER_SOURCE_TYPE_ID,
      objectRef: "tracker:4322",
      limit: 1,
      fieldNames: ["Item ID", "Name", "Trace Link", "Upstream Links", "Downstream Links", "Related Links", "Trace Relation Types", "ASIL", "Verification Method"]
    });

    assert.equal(preview.operation, "previewRecords");
    assert.deepEqual(preview.fields.map((field) => field.name), [
      "Item ID",
      "Name",
      "Trace Link",
      "Upstream Links",
      "Downstream Links",
      "Related Links",
      "Trace Relation Types",
      "ASIL",
      "Verification Method"
    ]);
    assert.deepEqual(preview.rows[0], [
      "1518",
      "Recovered requirement",
      "1100:Parent requirement, 2221:Child task, 2220:Linked test case",
      "1100:Parent requirement",
      "2221:Child task",
      "2220:Linked test case",
      "parent, verifies, Trace Links",
      "ASIL-B",
      "Bench test"
    ]);
    assert.deepEqual(calls, [
      "http://codebeamer.local/cb/api/v3/trackers/4322/fields",
      "http://codebeamer.local/cb/api/v3/trackers/4322/fields",
      "http://codebeamer.local/cb/api/v3/trackers/4322/items?page=1&pageSize=1"
    ]);
  });

  it("retries rate-limited Codebeamer requests", async () => {
    const calls: string[] = [];
    const runtime = createConnectorServiceRuntime(createCodebeamerConnectorServiceRuntime({
      config: configuredService({ trackerId: "3253" }),
      fetch: async (url) => {
        calls.push(String(url));
        if (String(url).endsWith("/trackers/3253/fields")) return jsonResponse({ fields: [] });
        if (calls.filter((call) => call.includes("/items?page=")).length === 1) {
          return jsonResponse({ message: "rate limited" }, 429, { "retry-after": "0" });
        }
        if (String(url).endsWith("/items/1518")) {
          return jsonResponse({ id: 1518, name: "Recovered requirement", status: { name: "Accepted" } });
        }
        return jsonResponse({
          total: 1,
          itemRefs: [{ id: 1518 }]
        });
      }
    }));

    const response = await runtime.dispatch({
      operation: "previewRecords",
      connectorId: CODEBEAMER_CONNECTOR_ID,
      sourceTypeId: CODEBEAMER_SOURCE_TYPE_ID,
      objectRef: "tracker:3253",
      limit: 1,
      fieldNames: ["Item ID", "Name"]
    });

    assert.deepEqual(calls, [
      "http://codebeamer.local/cb/api/v3/trackers/3253/fields",
      "http://codebeamer.local/cb/api/v3/trackers/3253/items?page=1&pageSize=1",
      "http://codebeamer.local/cb/api/v3/trackers/3253/items?page=1&pageSize=1",
      "http://codebeamer.local/cb/api/v3/items/1518"
    ]);
    assert.equal(response.operation, "previewRecords");
    assert.equal(response.ok, true);
    assert.deepEqual(response.rows[0], ["1518", "Recovered requirement"]);
  });

  it("plans read-only Codebeamer syncs through the connector service", async () => {
    const runtime = createConnectorServiceRuntime(createCodebeamerConnectorServiceRuntime({
      config: configuredService()
    }));

    const response = await runtime.dispatch({
      operation: "planSync",
      connectorId: CODEBEAMER_CONNECTOR_ID,
      sourceTypeId: CODEBEAMER_SOURCE_TYPE_ID,
      objectRefs: ["tracker:4322"],
      targetFolder: "ontology/codebeamer"
    });

    assert.equal(response.operation, "planSync");
    assert.equal(response.ok, true);
    assert.deepEqual(response.plans.map((plan) => plan.syncId), [CODEBEAMER_SYNC_ID, CODEBEAMER_TRACE_SYNC_ID]);
    assert.equal(response.plans[0]?.target, "ontology/codebeamer");
    assert.deepEqual(response.plans[0]?.blockers, []);
  });

  it("runs a targeted tracker objectRef without configured tracker defaults", async () => {
    const calls: string[] = [];
    const runtime = createConnectorServiceRuntime(createCodebeamerConnectorServiceRuntime({
      config: configuredService(),
      fetch: async (url) => {
        calls.push(String(url));
        return jsonResponse({ total: 2, items: [{ id: 2001, name: "Selected tracker item" }] });
      }
    }));

    const streamed = await runtime.dispatchRunSyncStream!({
      operation: "runSync",
      connectorId: CODEBEAMER_CONNECTOR_ID,
      sourceTypeId: CODEBEAMER_SOURCE_TYPE_ID,
      syncIds: [CODEBEAMER_SYNC_ID],
      objectRefs: ["tracker:4322"],
      dryRun: true
    });
    const response = streamed.response;
    const rows = await collectStreamRows(streamed);

    assert.equal(response.operation, "runSync");
    assert.equal(response.ok, true);
    assert.equal(response.runs[0]?.rows, undefined);
    assert.equal(rows.length, 1);
    assert.match(response.runs[0]?.detail ?? "", /tracker 4322/);
    assert.equal(response.runs[0]?.artifacts?.[0]?.entityRef, "tracker:4322");
    assert.deepEqual(calls, [
      "http://codebeamer.local/cb/api/v3/trackers/4322/items?page=1&pageSize=2"
    ]);
  });

  it("runs a read-only sync summary against a configured tracker", async () => {
    const calls: string[] = [];
    const runtime = createConnectorServiceRuntime(createCodebeamerConnectorServiceRuntime({
      config: configuredService({ trackerId: "4322" }),
      fetch: async (url) => {
        calls.push(String(url));
        if (String(url).endsWith("/items/1518")) {
          return jsonResponse({ id: 1518, name: "Recovered requirement", status: { name: "Accepted" } });
        }
        return jsonResponse({ total: 7, itemRefs: [{ id: 1518 }] });
      }
    }));

    const streamed = await runtime.dispatchRunSyncStream!({
      operation: "runSync",
      connectorId: CODEBEAMER_CONNECTOR_ID,
      sourceTypeId: CODEBEAMER_SOURCE_TYPE_ID,
      syncIds: [CODEBEAMER_SYNC_ID],
      dryRun: false,
      projectId: "project-one"
    });
    const response = streamed.response;
    const rows = await collectStreamRows(streamed);

    assert.equal(response.operation, "runSync");
    assert.equal(response.ok, true);
    assert.equal(response.runs[0]?.syncId, CODEBEAMER_SYNC_ID);
    assert.equal(response.runs[0]?.status, "completed");
    assert.equal(response.runs[0]?.rows, undefined);
    assert.equal(rows.length, 1);
    assert.equal(response.runs[0]?.projectId, "project-one");
    assert.match(response.runs[0]?.detail ?? "", /tracker 4322/);
    assert.deepEqual(rows[0]?.row?.slice(0, 5), [
      "1518",
      "",
      "Tracker 4322",
      "",
      "Recovered requirement"
    ]);
    assert.equal(response.runs[0]?.artifacts?.[0]?.rows, undefined);
    assert.deepEqual(calls, [
      "http://codebeamer.local/cb/api/v3/trackers/4322/items?page=1&pageSize=2",
      "http://codebeamer.local/cb/api/v3/items/1518"
    ]);
  });

  it("counts sync rows by paging when Codebeamer omits total", async () => {
    const calls: string[] = [];
    const runtime = createConnectorServiceRuntime(createCodebeamerConnectorServiceRuntime({
      config: configuredService({ trackerId: "4322", previewLimit: 2, syncMaxPages: 3 }),
      fetch: async (url) => {
        calls.push(String(url));
        if (String(url).includes("page=1")) {
          return jsonResponse({ items: [{ id: 1 }, { id: 2 }] });
        }
        return jsonResponse({ items: [{ id: 3 }] });
      }
    }));

    const streamed = await runtime.dispatchRunSyncStream!({
      operation: "runSync",
      connectorId: CODEBEAMER_CONNECTOR_ID,
      sourceTypeId: CODEBEAMER_SOURCE_TYPE_ID,
      syncIds: [CODEBEAMER_SYNC_ID],
      dryRun: true
    });
    const response = streamed.response;
    const rows = await collectStreamRows(streamed);

    assert.equal(response.operation, "runSync");
    assert.equal(response.ok, true);
    assert.equal(response.runs[0]?.rows, undefined);
    assert.equal(rows.length, 3);
    assert.deepEqual(calls, [
      "http://codebeamer.local/cb/api/v3/trackers/4322/items?page=1&pageSize=2",
      "http://codebeamer.local/cb/api/v3/trackers/4322/items?page=2&pageSize=2"
    ]);
  });

  it("applies a modified-since sync window to paged item scans", async () => {
    const calls: string[] = [];
    const runtime = createConnectorServiceRuntime(createCodebeamerConnectorServiceRuntime({
      config: configuredService({
        trackerId: "4322",
        previewLimit: 2,
        syncMaxPages: 2,
        syncModifiedSince: "2026-06-01T00:00:00.000Z"
      }),
      fetch: async (url) => {
        calls.push(String(url));
        return jsonResponse({ total: 4 });
      }
    }));

    const streamed = await runtime.dispatchRunSyncStream!({
      operation: "runSync",
      connectorId: CODEBEAMER_CONNECTOR_ID,
      sourceTypeId: CODEBEAMER_SOURCE_TYPE_ID,
      syncIds: [CODEBEAMER_SYNC_ID],
      dryRun: false
    });
    const response = streamed.response;
    const rows = await collectStreamRows(streamed);

    assert.equal(response.operation, "runSync");
    assert.equal(response.ok, true);
    assert.equal(response.runs[0]?.rows, undefined);
    assert.equal(rows.length, 0);
    assert.match(response.runs[0]?.detail ?? "", /modified since 2026-06-01T00:00:00.000Z/);
    assert.deepEqual(calls, [
      "http://codebeamer.local/cb/api/v3/trackers/4322/items?page=1&pageSize=2&modifiedSince=2026-06-01T00%3A00%3A00.000Z"
    ]);
  });

  it("emits diagnostics when sync pagination reaches the configured page limit", async () => {
    const runtime = createConnectorServiceRuntime(createCodebeamerConnectorServiceRuntime({
      config: configuredService({ trackerId: "4322", previewLimit: 2, syncMaxPages: 2 }),
      fetch: async (url) => String(url).includes("page=1")
        ? jsonResponse({ items: [{ id: 1 }, { id: 2 }] })
        : jsonResponse({ items: [{ id: 3 }, { id: 4 }] })
    }));

    const streamed = await runtime.dispatchRunSyncStream!({
      operation: "runSync",
      connectorId: CODEBEAMER_CONNECTOR_ID,
      sourceTypeId: CODEBEAMER_SOURCE_TYPE_ID,
      syncIds: [CODEBEAMER_SYNC_ID],
      dryRun: true
    });
    const response = streamed.response;

    assert.equal(response.operation, "runSync");
    assert.equal(response.ok, true);
    await assert.rejects(() => collectStreamRows(streamed), /incomplete snapshots are not published/);
  });

  it("runs a read-only sync summary across project trackers", async () => {
    const calls: string[] = [];
    const runtime = createConnectorServiceRuntime(createCodebeamerConnectorServiceRuntime({
      config: configuredService({ projectId: "2" }),
      fetch: async (url) => {
        calls.push(String(url));
        if (String(url).endsWith("/projects/2/trackers")) {
          return jsonResponse({
            trackers: [
              { id: 3253, name: "Requirements" },
              { id: 4322, name: "Tasks" }
            ]
          });
        }
        if (String(url).includes("/trackers/3253/items")) return jsonResponse({ total: 3, itemRefs: [{ id: 1176 }] });
        if (String(url).includes("/trackers/4322/items")) return jsonResponse({ total: 5, itemRefs: [{ id: 1518 }] });
        if (String(url).endsWith("/items/1176")) return jsonResponse({ id: 1176, name: "Root requirement" });
        if (String(url).endsWith("/items/1518")) return jsonResponse({ id: 1518, name: "Task item" });
        return jsonResponse({});
      }
    }));

    const streamed = await runtime.dispatchRunSyncStream!({
      operation: "runSync",
      connectorId: CODEBEAMER_CONNECTOR_ID,
      sourceTypeId: CODEBEAMER_SOURCE_TYPE_ID,
      syncIds: [CODEBEAMER_SYNC_ID],
      dryRun: true
    });
    const response = streamed.response;
    const rows = await collectStreamRows(streamed);

    assert.equal(response.operation, "runSync");
    assert.equal(response.ok, true);
    assert.equal(response.runs[0]?.rows, undefined);
    assert.equal(rows.length, 2);
    assert.match(response.runs[0]?.detail ?? "", /project 2/);
    assert.equal(response.runs[0]?.artifacts?.length, 2);
    assert.deepEqual(calls, [
      "http://codebeamer.local/cb/api/v3/projects/2/trackers",
      "http://codebeamer.local/cb/api/v3/trackers/3253/items?page=1&pageSize=2",
      "http://codebeamer.local/cb/api/v3/items/1176",
      "http://codebeamer.local/cb/api/v3/trackers/4322/items?page=1&pageSize=2",
      "http://codebeamer.local/cb/api/v3/items/1518"
    ]);
  });

  it("runs a read-only sync summary across configured tracker allowlists", async () => {
    const calls: string[] = [];
    const runtime = createConnectorServiceRuntime(createCodebeamerConnectorServiceRuntime({
      config: configuredService({ trackerIds: ["3253", "4322"] }),
      fetch: async (url) => {
        calls.push(String(url));
        if (String(url).includes("/trackers/3253/items")) return jsonResponse({ total: 3 });
        return jsonResponse({ total: 5 });
      }
    }));

    const streamed = await runtime.dispatchRunSyncStream!({
      operation: "runSync",
      connectorId: CODEBEAMER_CONNECTOR_ID,
      sourceTypeId: CODEBEAMER_SOURCE_TYPE_ID,
      syncIds: [CODEBEAMER_SYNC_ID],
      dryRun: true
    });
    const response = streamed.response;
    const rows = await collectStreamRows(streamed);

    assert.equal(response.operation, "runSync");
    assert.equal(response.ok, true);
    assert.equal(response.runs[0]?.rows, undefined);
    assert.equal(rows.length, 0);
    assert.match(response.runs[0]?.detail ?? "", /2 configured trackers/);
    assert.deepEqual(calls, [
      "http://codebeamer.local/cb/api/v3/trackers/3253/items?page=1&pageSize=2",
      "http://codebeamer.local/cb/api/v3/trackers/4322/items?page=1&pageSize=2"
    ]);
  });

  it("blocks unsupported Codebeamer sync ids without calling REST items", async () => {
    const calls: string[] = [];
    const runtime = createConnectorServiceRuntime(createCodebeamerConnectorServiceRuntime({
      config: configuredService({ trackerId: "4322" }),
      fetch: async (url) => {
        calls.push(String(url));
        return jsonResponse({});
      }
    }));

    const streamed = await runtime.dispatchRunSyncStream!({
      operation: "runSync",
      connectorId: CODEBEAMER_CONNECTOR_ID,
      sourceTypeId: CODEBEAMER_SOURCE_TYPE_ID,
      syncIds: ["sync-codebeamer-unknown"],
      dryRun: true
    });
    const response = streamed.response;

    assert.equal(response.operation, "runSync");
    assert.equal(response.ok, false);
    assert.equal(response.runs[0]?.status, "blocked");
    assert.deepEqual(response.runs[0]?.blockers, ["Unsupported Codebeamer sync id: sync-codebeamer-unknown"]);
    assert.deepEqual(calls, []);
  });

  it("runs a traceability sync summary from sampled item references", async () => {
    const runtime = createConnectorServiceRuntime(createCodebeamerConnectorServiceRuntime({
      config: configuredService({ trackerId: "4322", previewLimit: 2 }),
      fetch: async (url) => {
        if (String(url).includes("page=2")) return jsonResponse({ items: [] });
        assert.equal(String(url), "http://codebeamer.local/cb/api/v3/trackers/4322/items?page=1&pageSize=2");
        return jsonResponse({
          total: 2,
          items: [
            {
              id: 1518,
              downstreamReferences: [
                { item: { id: 2220, name: "Linked test case" } },
                { item: { id: 2221, name: "Linked evidence" } }
              ]
            },
            {
              id: 1519,
              upstreamReferences: [{ target: { id: 1100, name: "Parent requirement" } }],
              customFields: [
                { name: "Depends On", values: [{ id: 1200, name: "Safety prerequisite" }] }
              ]
            }
          ]
        });
      }
    }));

    const streamed = await runtime.dispatchRunSyncStream!({
      operation: "runSync",
      connectorId: CODEBEAMER_CONNECTOR_ID,
      sourceTypeId: CODEBEAMER_SOURCE_TYPE_ID,
      syncIds: [CODEBEAMER_TRACE_SYNC_ID],
      dryRun: true
    });
    const response = streamed.response;
    const rows = await collectStreamRows(streamed);

    assert.equal(response.operation, "runSync");
    assert.equal(response.ok, true);
    assert.equal(response.runs[0]?.syncId, CODEBEAMER_TRACE_SYNC_ID);
    assert.equal(response.runs[0]?.rows, undefined);
    assert.equal(rows.length, 4);
    assert.deepEqual(response.runs[0]?.artifacts?.[0]?.fields?.map((field) => field.name), [
      "Source Item ID",
      "Source Name",
      "Source Tracker",
      "Direction",
      "Relation Type",
      "Target Item ID",
      "Target Name",
      "Target Ref"
    ]);
    assert.deepEqual(rows.map((row) => row.row), [
      ["1518", "", "Tracker 4322", "downstream", "", "2220", "Linked test case", "2220:Linked test case"],
      ["1518", "", "Tracker 4322", "downstream", "", "2221", "Linked evidence", "2221:Linked evidence"],
      ["1519", "", "Tracker 4322", "upstream", "", "1100", "Parent requirement", "1100:Parent requirement"],
      ["1519", "", "Tracker 4322", "custom", "Depends On", "1200", "Safety prerequisite", "1200:Safety prerequisite"]
    ]);
  });

  it("plans governed Codebeamer writeback as dry-run without calling REST", async () => {
    const calls: string[] = [];
    const runtime = createConnectorServiceRuntime(createCodebeamerConnectorServiceRuntime({
      config: configuredService({ trackerId: "4322" }),
      fetch: async (url) => {
        calls.push(String(url));
        return jsonResponse({});
      }
    }));

    const response = await runtime.dispatch({
      operation: "writeBackRecords",
      connectorId: CODEBEAMER_CONNECTOR_ID,
      sourceTypeId: CODEBEAMER_SOURCE_TYPE_ID,
      objectRef: "tracker:4322",
      action: "update",
      dryRun: true,
      records: [{
        recordId: "1518",
        fields: {
          Name: "Updated requirement title",
          Status: "Accepted"
        }
      }],
      justification: "contract test"
    });

    assert.equal(response.operation, "writeBackRecords");
    assert.equal(response.ok, true);
    assert.equal(response.dryRun, true);
    assert.equal(response.writes[0]?.status, "completed");
    assert.match(response.writes[0]?.detail ?? "", /Dry-run Codebeamer update/);
    assert.deepEqual(calls, []);
  });

  it("blocks live Codebeamer writeback until explicitly enabled", async () => {
    const runtime = createConnectorServiceRuntime(createCodebeamerConnectorServiceRuntime({
      config: configuredService({ trackerId: "4322", writebackEnabled: false })
    }));

    const response = await runtime.dispatch({
      operation: "writeBackRecords",
      connectorId: CODEBEAMER_CONNECTOR_ID,
      sourceTypeId: CODEBEAMER_SOURCE_TYPE_ID,
      objectRef: "tracker:4322",
      action: "update",
      dryRun: false,
      records: [{
        recordId: "1518",
        fields: { Name: "Updated requirement title" }
      }]
    });

    assert.equal(response.operation, "writeBackRecords");
    assert.equal(response.ok, false);
    assert.equal(response.writes[0]?.status, "blocked");
    assert.match(response.writes[0]?.blockers[0] ?? "", /CODEBEAMER_ENABLE_WRITEBACK=true/);
  });

  it("surfaces Codebeamer writeback HTTP error bodies as blockers", async () => {
    const runtime = createConnectorServiceRuntime(createCodebeamerConnectorServiceRuntime({
      config: configuredService({ trackerId: "4322", writebackEnabled: true }),
      fetch: async () => jsonResponse({ message: "No permission to create items in tracker 4322." }, 403)
    }));

    const response = await runtime.dispatch({
      operation: "writeBackRecords",
      connectorId: CODEBEAMER_CONNECTOR_ID,
      sourceTypeId: CODEBEAMER_SOURCE_TYPE_ID,
      objectRef: "tracker:4322",
      action: "create",
      dryRun: false,
      records: [{
        fields: { Name: "New requirement" }
      }]
    });

    assert.equal(response.operation, "writeBackRecords");
    assert.equal(response.ok, false);
    assert.equal(response.writes[0]?.status, "blocked");
    assert.match(response.writes[0]?.blockers[0] ?? "", /HTTP 403: No permission/);
    assert.match(response.diagnostics[0]?.message ?? "", /No permission to create items/);
  });

  it("updates Codebeamer items when governed writeback is enabled", async () => {
    const calls: Array<{ url: string; method?: string; body?: unknown }> = [];
    const runtime = createConnectorServiceRuntime(createCodebeamerConnectorServiceRuntime({
      config: configuredService({ trackerId: "4322", writebackEnabled: true }),
      fetch: async (url, init) => {
        calls.push({
          url: String(url),
          method: init?.method,
          body: init?.body ? await new Response(init.body).json() : undefined
        });
        if (init?.method === "GET") return jsonResponse({ id: 1518, version: "7" });
        return jsonResponse({ id: 1518, name: "Updated requirement title" });
      }
    }));

    const response = await runtime.dispatch({
      operation: "writeBackRecords",
      connectorId: CODEBEAMER_CONNECTOR_ID,
      sourceTypeId: CODEBEAMER_SOURCE_TYPE_ID,
      objectRef: "tracker:4322",
      action: "update",
      dryRun: false,
      records: [{
        recordId: "1518",
        expectedRevision: "7",
        fields: {
          Name: "Updated requirement title",
          Status: "Accepted"
        }
      }]
    });

    assert.equal(response.operation, "writeBackRecords");
    assert.equal(response.ok, true);
    assert.equal(response.writes[0]?.status, "completed");
    assert.equal(response.writes[0]?.recordId, "1518");
    assert.equal(response.writes[0]?.objectRef, "item:1518");
    assert.equal(response.writes[0]?.expectedRevision, "7");
    assert.equal(response.writes[0]?.currentRevision, undefined);
    assert.deepEqual(calls, [
      {
        url: "http://codebeamer.local/cb/api/v3/items/1518",
        method: "GET",
        body: undefined
      },
      {
        url: "http://codebeamer.local/cb/api/v3/items/1518",
        method: "PUT",
        body: {
          name: "Updated requirement title",
          customFields: [{ name: "Status", value: "Accepted" }]
        }
      }
    ]);
  });

  it("blocks stale Codebeamer item updates before sending live mutation", async () => {
    const calls: Array<{ url: string; method?: string; body?: unknown }> = [];
    const runtime = createConnectorServiceRuntime(createCodebeamerConnectorServiceRuntime({
      config: configuredService({ trackerId: "4322", writebackEnabled: true }),
      fetch: async (url, init) => {
        calls.push({
          url: String(url),
          method: init?.method,
          body: init?.body ? await new Response(init.body).json() : undefined
        });
        return jsonResponse({
          id: 1518,
          name: "Current requirement title",
          version: { name: "8" },
          customFields: [{ name: "Status", value: "Open" }]
        });
      }
    }));

    const response = await runtime.dispatch({
      operation: "writeBackRecords",
      connectorId: CODEBEAMER_CONNECTOR_ID,
      sourceTypeId: CODEBEAMER_SOURCE_TYPE_ID,
      objectRef: "tracker:4322",
      action: "update",
      dryRun: false,
      records: [{
        recordId: "1518",
        expectedRevision: "7",
        currentFields: {
          Name: "Recovered requirement title",
          Status: "Draft"
        },
        fields: {
          Name: "Updated requirement title",
          Status: "Accepted"
        }
      }]
    });

    assert.equal(response.operation, "writeBackRecords");
    assert.equal(response.ok, false);
    assert.equal(response.writes[0]?.status, "blocked");
    assert.match(response.writes[0]?.blockers[0] ?? "", /Expected revision 7/);
    assert.match(response.writes[0]?.blockers[0] ?? "", /revision 8/);
    assert.equal(response.writes[0]?.expectedRevision, "7");
    assert.equal(response.writes[0]?.currentRevision, "8");
    assert.deepEqual(response.writes[0]?.fieldConflicts, [
      {
        field: "Name",
        proposedValue: "Updated requirement title",
        currentValue: "Current requirement title",
        baselineValue: "Recovered requirement title"
      },
      {
        field: "Status",
        proposedValue: "Accepted",
        currentValue: "Open",
        baselineValue: "Draft"
      }
    ]);
    assert.equal(response.diagnostics[0]?.code, "codebeamer.writeback_revision_conflict");
    assert.deepEqual(calls, [{
      url: "http://codebeamer.local/cb/api/v3/items/1518",
      method: "GET",
      body: undefined
    }]);
  });

  it("creates Codebeamer tracker items when governed writeback is enabled", async () => {
    const calls: Array<{ url: string; method?: string; body?: unknown }> = [];
    const runtime = createConnectorServiceRuntime(createCodebeamerConnectorServiceRuntime({
      config: configuredService({ writebackEnabled: true }),
      fetch: async (url, init) => {
        calls.push({
          url: String(url),
          method: init?.method,
          body: init?.body ? await new Response(init.body).json() : undefined
        });
        return jsonResponse({ id: 2001, name: "New requirement" });
      }
    }));

    const response = await runtime.dispatch({
      operation: "writeBackRecords",
      connectorId: CODEBEAMER_CONNECTOR_ID,
      sourceTypeId: CODEBEAMER_SOURCE_TYPE_ID,
      objectRef: "tracker:4322",
      action: "create",
      dryRun: false,
      records: [{
        fields: {
          Name: "New requirement",
          Description: "Created from governed writeback",
          Priority: "High"
        }
      }]
    });

    assert.equal(response.operation, "writeBackRecords");
    assert.equal(response.ok, true);
    assert.equal(response.writes[0]?.recordId, "2001");
    assert.equal(response.writes[0]?.objectRef, "item:2001");
    assert.deepEqual(calls, [{
      url: "http://codebeamer.local/cb/api/v3/trackers/4322/items",
      method: "POST",
      body: {
        name: "New requirement",
        description: "Created from governed writeback",
        customFields: [{ name: "Priority", value: "High" }]
      }
    }]);
  });
});

interface TestCodebeamerServiceConfig {
  baseUrl: string;
  apiRoot: string;
  authMode?: "basic" | "bearer" | "form";
  username: string;
  password: string;
  projectId?: string;
  trackerId?: string;
  trackerIds?: string[];
  syncModifiedSince?: string;
  writebackEnabled: boolean;
  timeoutMs: number;
  previewLimit: number;
  syncMaxPages: number;
}

function configuredService(patch: Partial<TestCodebeamerServiceConfig> = {}): TestCodebeamerServiceConfig {
  return {
    baseUrl: "http://codebeamer.local/cb",
    apiRoot: "/api/v3",
    username: "user",
    password: "pass",
    writebackEnabled: false,
    timeoutMs: 1000,
    previewLimit: 2,
    syncMaxPages: 2,
    ...patch
  };
}

function testConnectionRequest() {
  return {
    operation: "testConnection" as const,
    connectorId: CODEBEAMER_CONNECTOR_ID,
    sourceTypeId: CODEBEAMER_SOURCE_TYPE_ID
  };
}

function jsonResponse(body: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", ...headers }
  });
}

it("rejects a truncated GET page rather than treating it as an empty result", async () => {
  const client = new CodebeamerRestClient(configuredService(), async () => new Response('{"items":['));
  await assert.rejects(client.get("/projects"));
});

it("cancels an unread rate limit reply and stops before a retry", async () => {
  const controller = new AbortController();
  let calls = 0;
  let released = false;
  const client = new CodebeamerRestClient(configuredService(), async () => {
    calls++;
    const body = new ReadableStream({ cancel() { released = true; controller.abort(); } });
    return new Response(body, {status: 429, headers: {"retry-after": "0"}});
  });
  await assert.rejects(client.withSignal(controller.signal).get("/projects"), {name: "AbortError"});
  assert.equal(calls, 1);
  assert.ok(released);
});

it("aborting a stalled Codebeamer page leaves a concurrent reader available", { timeout: 5000 }, async () => {
  const stop = new AbortController();
  let released = false;
  let reading!: () => void;
  const started = new Promise<void>(resolve => { reading = resolve; });
  const client = new CodebeamerRestClient(configuredService({ timeoutMs: 4000 }), async url => {
    if (String(url).endsWith("/projects")) return Response.json({ count: 1 });
    return new Response(new ReadableStream({
      pull() { reading(); },
      cancel() { released = true; }
    }));
  });
  const pending = client.withSignal(stop.signal).get("/trackers");
  await started;
  const independent = client.withSignal(new AbortController().signal).get("/projects");
  stop.abort();
  await assert.rejects(pending, {name: "AbortError"});
  assert.equal(released, true);
  assert.deepEqual(await independent, { count: 1 });
});

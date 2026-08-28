import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { describe, it } from "node:test";
import type { DataConnectionSyncArtifact } from "#shared/data-connection";
import type {
  DataConnectionConnectorArtifactRow,
  DataConnectionConnectorArtifactStore
} from "../connector_artifact_store.js";
import {
  createRestApiRecordStreamState,
  loadBoundedRestApiRecordSample,
  streamRestApiRecords
} from "./rest_connector_client.js";
import { restApiSourceConfigFromProject } from "./rest_connector_config.js";
import { createRestApiInstanceConnectorAdapter as createRawRestApiInstanceConnectorAdapter } from "./rest_instance_adapter.js";
import { inferredFields } from "./rest_connector_snapshots.js";
import { restApiRecordsWithIdentity } from "./rest_record_identity.js";
import { boundedRestApiErrorDetail } from "./rest_response_stream.js";

const testArtifactRows = new Map<string, DataConnectionConnectorArtifactRow[]>();

async function loadRestApiRecords(
  config: Parameters<typeof streamRestApiRecords>[0],
  options: Parameters<typeof streamRestApiRecords>[1] = {}
) {
  const state = createRestApiRecordStreamState();
  const records: Array<Record<string, unknown>> = [];
  for await (const record of streamRestApiRecords(config, options, state)) records.push(record);
  return { records, ...state };
}
const testArtifactStore: DataConnectionConnectorArtifactStore = {
  writeRows: async (options) => {
    const rows: DataConnectionConnectorArtifactRow[] = [];
    for await (const row of options.rows) rows.push(structuredClone(row));
    const encoded = new TextEncoder().encode(rows.map((row) => `${JSON.stringify(row)}\n`).join(""));
    const sha256 = createHash("sha256").update(encoded).digest("hex");
    const blobRef = `test-rest-artifact:${options.artifactId}:${sha256}`;
    testArtifactRows.set(blobRef, rows);
    return {
      kind: "platform_blob_ndjson_rows",
      version: 1,
      blobRef,
      sha256,
      sizeBytes: encoded.byteLength,
      rowCount: rows.length,
      mediaType: "application/x-ndjson",
      encoding: "utf-8"
    };
  },
  readRows: async function* (reference) {
    for (const row of testArtifactRows.get(reference.blobRef) ?? []) yield structuredClone(row);
  }
};

function createRestApiInstanceConnectorAdapter(
  options: Parameters<typeof createRawRestApiInstanceConnectorAdapter>[0]
): ReturnType<typeof createRawRestApiInstanceConnectorAdapter> {
  const adapter = createRawRestApiInstanceConnectorAdapter(options);
  const run = adapter.sync?.run;
  if (run) {
    adapter.sync!.run = (request, execution) => run(request, {
      ...execution,
      artifactStore: execution?.artifactStore ?? testArtifactStore
    });
  }
  return adapter;
}

async function referencedArtifactRows(artifact: DataConnectionSyncArtifact | undefined): Promise<DataConnectionConnectorArtifactRow[]> {
  assert.ok(artifact?.rowDataReference, "expected a reference-backed connector artifact");
  const rows: DataConnectionConnectorArtifactRow[] = [];
  for await (const row of testArtifactStore.readRows(artifact.rowDataReference)) rows.push(row);
  return rows;
}

describe("REST API connector", () => {
  it("bounds error details by bytes before decoding an oversized response chunk", async () => {
    let cancelled = false;
    let emitted = false;
    const oversizedChunk = new TextEncoder().encode("é".repeat(512 * 1024));
    const response = new Response(new ReadableStream<Uint8Array>({
      pull(controller) {
        if (!emitted) {
          emitted = true;
          controller.enqueue(oversizedChunk);
        }
      },
      cancel() {
        cancelled = true;
      }
    }), { status: 500 });

    const detail = await boundedRestApiErrorDetail(response);

    assert.equal(new TextEncoder().encode(detail).byteLength, 4_096);
    assert.equal(cancelled, true);
  });

  it("rejects unbounded in-memory collection and reserves bulk reads for reference-backed streaming", async () => {
    const config = restApiSourceConfigFromProject({
      endpoint: "https://api.example.test",
      apiRoot: "/records"
    }, null, projectOptions());
    await assert.rejects(
      loadBoundedRestApiRecordSample(config, { limit: 201 }),
      /bulk reads require the reference-backed stream/u
    );
  });

  it("preserves business primary-key fields when a synthetic identity field collides", () => {
    const config = restApiSourceConfigFromProject({
      endpoint: "https://api.example.test",
      apiRoot: "/applications",
      primaryKeyPaths: "applicationId",
      recordIdentityField: "applicationId"
    }, null, projectOptions());

    assert.equal(config.recordIdentityField, undefined);
    assert.ok(config.diagnostics.some((diagnostic) => diagnostic.includes("must not overwrite")));
    assert.throws(
      () => restApiRecordsWithIdentity(
        [{ applicationId: "SYN-OA-APP-1048" }],
        ["applicationId"],
        "applicationId"
      ),
      /would overwrite a source field/u
    );
  });

  it("builds an exact-host governed request from project configuration", () => {
    const config = restApiSourceConfigFromProject({
      endpoint: "https://data.gov.sg",
      apiRoot: "/api/action/datastore_search",
      queryParameters: JSON.stringify({ resource_id: "dataset-one", limit: 100 }),
      recordsPath: "result.records",
      primaryKeyPaths: "id, metadata.sourceId",
      totalPath: "result.total",
      paginationMode: "offset"
    }, null, projectOptions());

    const requestUrl = new URL(config.requestUrl!);
    assert.equal(requestUrl.origin, "https://data.gov.sg");
    assert.equal(requestUrl.pathname, "/api/action/datastore_search");
    assert.equal(requestUrl.searchParams.get("resource_id"), "dataset-one");
    assert.equal(config.networkRoute?.destination.hostname, "data.gov.sg");
    assert.equal(config.networkRoute?.destination.port, 443);
    assert.equal(config.networkRoute?.policy.address.value, "data.gov.sg");
    assert.equal(config.networkRoute?.policy.ports.from, 443);
    assert.deepEqual(config.primaryKeyPaths, ["id", "metadata.sourceId"]);
    assert.deepEqual(config.diagnostics, []);
  });

  it("accepts exact source field names containing dots as stable primary keys", async () => {
    const config = restApiSourceConfigFromProject({
      endpoint: "https://api.example.test",
      apiRoot: "/schools",
      primaryKeyPaths: "SCHOOL NO.",
      targetObjectTypeId: "HongKongSchool"
    }, null, projectOptions());
    const adapter = createRestApiInstanceConnectorAdapter({
      sourceId: "source-hk-schools",
      sourceName: "HK schools",
      config,
      fetchImpl: (async () => jsonResponse([
        { "SCHOOL NO.": "S-1", "ENGLISH NAME": "One" },
        { "SCHOOL NO.": "S-2", "ENGLISH NAME": "Two" }
      ])) as typeof fetch
    });

    const run = await adapter.sync!.run!({
      operation: "runSync",
      connectorId: adapter.manifest.id,
      sourceTypeId: "rest-api",
      sourceId: "source-hk-schools",
      syncIds: ["source-hk-schools:sync-rest-records"],
      objectRefs: ["rest:records"],
      transactionType: "snapshot",
      dryRun: false
    });

    assert.equal(run.ok, true);
    assert.equal(run.runs[0]?.artifacts?.[0]?.metadata?.identityMode, "configured_primary_key");
    assert.equal(run.runs[0]?.artifacts?.[0]?.entityRef, "HongKongSchool");
    assert.equal((await referencedArtifactRows(run.runs[0]?.artifacts?.[0])).length, 2);
  });

  it("accepts the configured semantic target object as a sync scope", async () => {
    const config = restApiSourceConfigFromProject({
      endpoint: "https://api.example.test",
      apiRoot: "/schools",
      primaryKeyPaths: "id",
      targetObjectTypeId: "HongKongRegisteredSchoolAccommodation"
    }, null, projectOptions());
    const adapter = createRestApiInstanceConnectorAdapter({
      sourceId: "source-hk-accommodation",
      sourceName: "HK accommodation",
      config,
      fetchImpl: (async () => jsonResponse([{ id: "A-1", name: "Room A" }])) as typeof fetch
    });

    const plan = await adapter.sync!.plan!({
      operation: "planSync",
      connectorId: adapter.manifest.id,
      sourceTypeId: "rest-api",
      sourceId: "source-hk-accommodation",
      objectRefs: ["HongKongRegisteredSchoolAccommodation"],
      transactionType: "snapshot"
    });

    assert.equal(plan.ok, true);
    assert.deepEqual(plan.plans[0]?.objectRefs, ["rest:records"]);
  });

  it("parses governed CSV responses without a source-specific loader", async () => {
    const config = restApiSourceConfigFromProject({
      endpoint: "https://api.example.test",
      apiRoot: "/vacancies",
      responseFormat: "csv",
      primaryKeyPaths: "SCHOOL NO.",
      targetObjectTypeId: "HongKongKindergartenVacancy"
    }, null, projectOptions());
    const adapter = createRestApiInstanceConnectorAdapter({
      sourceId: "source-hk-vacancies",
      sourceName: "HK vacancies",
      config,
      fetchImpl: (async () => csvResponse(
        "SCHOOL NO.,ENGLISH NAME,NOTE\r\nS-1,\"Harbour, School\",\"K1, K2\"\r\nS-2,Second,Available"
      )) as typeof fetch
    });

    const run = await adapter.sync!.run!({
      operation: "runSync",
      connectorId: adapter.manifest.id,
      sourceTypeId: "rest-api",
      sourceId: "source-hk-vacancies",
      syncIds: ["source-hk-vacancies:sync-rest-records"],
      objectRefs: ["rest:records"],
      transactionType: "snapshot",
      dryRun: false
    });

    assert.equal(config.responseFormat, "csv");
    assert.deepEqual(config.diagnostics, []);
    assert.equal(run.ok, true);
    assert.equal(run.runs[0]?.rows, 2);
    assert.equal(run.runs[0]?.artifacts?.[0]?.metadata?.identityMode, "configured_primary_key");
    assert.equal(run.runs[0]?.artifacts?.[0]?.entityRef, "HongKongKindergartenVacancy");
  });

  it("projects nested record fields before identity and semantic schema inference", async () => {
    const config = restApiSourceConfigFromProject({
      endpoint: "https://portal.csdi.gov.hk",
      apiRoot: "/server/rest/services/education/MapServer/0/query",
      queryParameters: JSON.stringify({ f: "json", where: "1=1" }),
      recordsPath: "features",
      recordFieldsPath: "attributes",
      primaryKeyPaths: "OBJECTID",
      recordIdentityField: "sourceRecordId",
      targetObjectTypeId: "HongKongRegisteredSchoolAccommodation"
    }, null, projectOptions());

    const loaded = await loadRestApiRecords(config, {
      fetchImpl: (async () => jsonResponse({
        features: [
          { attributes: { OBJECTID: 17, SchoolNumber: 123456, SchoolNameEng: "Example School" } },
          { attributes: { OBJECTID: 18, SchoolNumber: 123457, SchoolNameEng: "Second School" } }
        ]
      })) as typeof fetch
    });

    assert.equal(config.recordFieldsPath, "attributes");
    assert.deepEqual(loaded.records, [
      { OBJECTID: 17, SchoolNumber: 123456, SchoolNameEng: "Example School" },
      { OBJECTID: 18, SchoolNumber: 123457, SchoolNameEng: "Second School" }
    ]);
  });

  it("auto-detects UTF-16LE CSV and a caret delimiter", async () => {
    const config = restApiSourceConfigFromProject({
      endpoint: "https://api.example.test",
      apiRoot: "/kindergartens",
      responseFormat: "csv",
      csvDelimiter: "^",
      primaryKeyPaths: "school_no",
      recordIdentityField: "sourceRecordId",
      targetObjectTypeId: "HongKongKindergartenProfile"
    }, null, projectOptions());
    const adapter = createRestApiInstanceConnectorAdapter({
      sourceId: "source-hk-kindergarten-profile",
      sourceName: "HK kindergarten profile",
      config,
      fetchImpl: (async () => encodedCsvResponse(
        "school_no^school_name\r\n131440^ST. STEPHEN'S CHURCH KINDERGARTEN",
        "utf16le"
      )) as typeof fetch
    });

    const run = await adapter.sync!.run!({
      operation: "runSync",
      connectorId: adapter.manifest.id,
      sourceTypeId: "rest-api",
      sourceId: "source-hk-kindergarten-profile",
      syncIds: ["source-hk-kindergarten-profile:sync-rest-records"],
      objectRefs: ["rest:records"],
      transactionType: "snapshot",
      dryRun: false
    });

    assert.equal(config.csvDelimiter, "^");
    assert.equal(config.csvEncoding, undefined);
    assert.equal(config.recordIdentityField, "sourceRecordId");
    assert.equal(run.ok, true);
    assert.equal(run.runs[0]?.rows, 1);
    assert.equal(run.runs[0]?.artifacts?.[0]?.entityRef, "HongKongKindergartenProfile");
    const artifact = run.runs[0]?.artifacts?.[0];
    assert.ok(artifact);
    assert.ok(artifact.fields?.some((field) => field.name === "sourceRecordId"));
    const rows = await referencedArtifactRows(artifact);
    assert.match(String(rows[0]?.payload?.sourceRecordId ?? ""), /^rest-record:key:/u);
  });

  it("parses generic XML record arrays and preserves configured identity", async () => {
    const config = restApiSourceConfigFromProject({
      endpoint: "https://api.example.test",
      apiRoot: "/registered-schools.xml",
      responseFormat: "xml",
      recordsPath: "Schools.SchoolBasicInfo",
      primaryKeyPaths: "SchoolNumber,LocationID",
      recordIdentityField: "sourceRecordId",
      targetObjectTypeId: "HongKongRegisteredSchool",
      maxResponseBytes: String(32 * 1024 * 1024),
      maxTotalResponseBytes: String(96 * 1024 * 1024),
      maxRecords: "20000"
    }, null, projectOptions());
    const loaded = await loadRestApiRecords(config, {
      fetchImpl: (async () => xmlResponse(`<?xml version="1.0" encoding="UTF-8"?><Schools><SchoolBasicInfo><SchoolNumber>112526</SchoolNumber><LocationID>0001</LocationID><SchoolNameEng>SHATIN PUBLIC SCHOOL</SchoolNameEng></SchoolBasicInfo><SchoolBasicInfo><SchoolNumber>213772</SchoolNumber><LocationID>0001</LocationID><SchoolNameEng>HONG KONG INTERNATIONAL SCHOOL</SchoolNameEng></SchoolBasicInfo></Schools>`)) as typeof fetch
    });

    assert.equal(config.responseFormat, "xml");
    assert.equal(config.maxResponseBytes, 32 * 1024 * 1024);
    assert.equal(config.maxTotalResponseBytes, 96 * 1024 * 1024);
    assert.equal(config.maxRecords, 20_000);
    assert.deepEqual(config.diagnostics, []);
    assert.equal(loaded.records.length, 2);
    assert.equal(loaded.records[1]?.SchoolNameEng, "HONG KONG INTERNATIONAL SCHOOL");
  });

  it("skips source rows missing a configured identity only when explicitly requested", async () => {
    const config = restApiSourceConfigFromProject({
      endpoint: "https://api.example.test",
      apiRoot: "/dss.csv",
      responseFormat: "csv",
      primaryKeyPaths: "Record ID",
      recordIdentityField: "sourceRecordId",
      missingIdentityPolicy: "skip",
      targetObjectTypeId: "HongKongDssSchool"
    }, null, projectOptions());
    const adapter = createRestApiInstanceConnectorAdapter({
      sourceId: "source-hk-dss-skip",
      sourceName: "HK DSS schools",
      config,
      fetchImpl: (async () => csvResponse(
        "Record ID,School Name,Scholarship Scheme Webpage\r\n1,First,first.example\r\n,,orphaned-continuation.example\r\n2,Second,second.example"
      )) as typeof fetch
    });

    const run = await adapter.sync!.run!({
      operation: "runSync",
      connectorId: adapter.manifest.id,
      sourceTypeId: "rest-api",
      sourceId: "source-hk-dss-skip",
      syncIds: ["source-hk-dss-skip:sync-rest-records"],
      objectRefs: ["rest:records"],
      transactionType: "snapshot",
      dryRun: false
    });

    assert.equal(run.ok, true);
    assert.equal(run.runs[0]?.rows, 2);
    assert.equal(run.runs[0]?.artifacts?.[0]?.metadata?.skippedRecords, "1");
    assert.match(run.diagnostics?.[0]?.message ?? "", /Skipped 1 source record/u);
  });

  it("normalizes formatting line breaks in CSV headers before identity mapping", async () => {
    const config = restApiSourceConfigFromProject({
      endpoint: "https://api.example.test",
      apiRoot: "/kindergartens.csv",
      responseFormat: "csv",
      csvDelimiter: "\\t",
      csvEncoding: "utf16le",
      primaryKeyPaths: "編號 No.",
      recordIdentityField: "sourceRecordId",
      targetObjectTypeId: "HongKongKindergartenSchemeMember"
    }, null, projectOptions());
    const adapter = createRestApiInstanceConnectorAdapter({
      sourceId: "source-hk-kg-header-normalization",
      sourceName: "HK kindergarten scheme",
      config,
      fetchImpl: (async () => encodedCsvResponse(
        "\"編號 \nNo.\"\t\"School Name\"\r\n1\tCANNAN KINDERGARTEN",
        "utf16le"
      )) as typeof fetch
    });

    const run = await adapter.sync!.run!({
      operation: "runSync",
      connectorId: adapter.manifest.id,
      sourceTypeId: "rest-api",
      sourceId: "source-hk-kg-header-normalization",
      syncIds: ["source-hk-kg-header-normalization:sync-rest-records"],
      objectRefs: ["rest:records"],
      transactionType: "snapshot",
      dryRun: false
    });

    assert.equal(run.ok, true);
    assert.equal(run.runs[0]?.rows, 1);
    assert.ok(run.runs[0]?.artifacts?.[0]?.fields?.some((field) => field.name === "編號 No."));
  });

  it("uses a configured CSV header row after a bounded preamble", async () => {
    const config = restApiSourceConfigFromProject({
      endpoint: "https://api.example.test",
      apiRoot: "/language-fund.csv",
      responseFormat: "csv",
      csvHeaderRow: "3",
      primaryKeyPaths: "No.",
      recordIdentityField: "sourceRecordId"
    }, null, projectOptions());
    assert.equal(config.csvHeaderRow, 3);
    const adapter = createRestApiInstanceConnectorAdapter({
      sourceId: "source-hk-language-fund-header-row",
      sourceName: "HK language fund",
      config,
      fetchImpl: (async () => csvResponse(
        [
          "Language Fund projects,,,,",
          ", , , ,",
          "No.,Year,Project Title,Organiser,Impact",
          "1,2024,English programme,School,Outcome"
        ].join("\n")
     )) as typeof fetch
    });

    const run = await adapter.sync!.run!({
      operation: "runSync",
      connectorId: adapter.manifest.id,
      sourceTypeId: "rest-api",
      sourceId: "source-hk-language-fund-header-row",
      syncIds: ["source-hk-language-fund-header-row:sync-rest-records"],
      objectRefs: ["rest:records"],
      transactionType: "snapshot",
      dryRun: false
    });

    assert.equal(run.ok, true);
    assert.equal(run.runs[0]?.rows, 1);
    assert.ok(run.runs[0]?.artifacts?.[0]?.fields?.some((field) => field.name === "No."));
  });

  it("unwraps explicitly configured whole-row quoted CSV before generic parsing", async () => {
    const config = restApiSourceConfigFromProject({
      endpoint: "https://api.example.test",
      apiRoot: "/whole-row-quoted.csv",
      responseFormat: "csv",
      csvWholeRowQuoted: "true",
      primaryKeyPaths: "Academic_Year",
      recordIdentityField: "sourceRecordId",
      targetObjectTypeId: "HongKongMussSubsidyStatistic"
    }, null, projectOptions());
    const adapter = createRestApiInstanceConnectorAdapter({
      sourceId: "source-hk-muss-whole-row-quoted",
      sourceName: "HK MUSSS subsidy",
      config,
      fetchImpl: (async () => csvResponse(
        "\"Academic_Year,Amount_of_Subsidies (i.e. $ million),Number_of_Recipients\"\r\n\"2014/15,3.11,263\"\r\n\"2015/16,3.22,271\""
      )) as typeof fetch
    });

    const run = await adapter.sync!.run!({
      operation: "runSync",
      connectorId: adapter.manifest.id,
      sourceTypeId: "rest-api",
      sourceId: "source-hk-muss-whole-row-quoted",
      syncIds: ["source-hk-muss-whole-row-quoted:sync-rest-records"],
      objectRefs: ["rest:records"],
      transactionType: "snapshot",
      dryRun: false
    });

    assert.equal(config.csvWholeRowQuoted, true);
    assert.equal(run.ok, true);
    assert.equal(run.runs[0]?.rows, 2);
    assert.ok(run.runs[0]?.artifacts?.[0]?.fields?.some((field) => field.name === "Academic_Year"));
    assert.ok(run.runs[0]?.artifacts?.[0]?.fields?.some((field) => field.name === "Number_of_Recipients"));
  });

  it("resolves governed dynamic path parameters in the declared time zone", () => {
    const config = restApiSourceConfigFromProject({
      endpoint: "https://api.example.test",
      apiRoot: "/api/v1/vessel/arrivals/1.0.0/date/{datetime}/hours/{hours}",
      pathParameters: JSON.stringify({
        datetime: { dynamic: "current_datetime", timeZone: "Asia/Singapore", format: "yyyy-MM-dd HH:mm:ss" },
        hours: 6
      })
    }, null, { ...projectOptions(), now: new Date("2026-07-21T05:36:12.000Z") });

    const requestUrl = new URL(config.requestUrl!);
    assert.equal(requestUrl.pathname, "/api/v1/vessel/arrivals/1.0.0/date/2026-07-21%2013%3A36%3A12/hours/6");
    assert.deepEqual(config.diagnostics, []);
  });

  it("blocks unresolved, unused, and unsupported REST path parameters", () => {
    const unresolved = restApiSourceConfigFromProject({
      endpoint: "https://api.example.test",
      apiRoot: "/records/{date}"
    }, null, projectOptions());
    assert.equal(unresolved.requestUrl, undefined);
    assert.match(unresolved.diagnostics.join(" "), /requires a path parameter/);

    const unsupported = restApiSourceConfigFromProject({
      endpoint: "https://api.example.test",
      apiRoot: "/records/{date}",
      pathParameters: JSON.stringify({ date: { dynamic: "shell_command" } })
    }, null, projectOptions());
    assert.equal(unsupported.requestUrl, undefined);
    assert.match(unsupported.diagnostics.join(" "), /unsupported dynamic value/);
  });

  it("rejects embedded credentials, cross-origin API roots, and malformed query JSON", () => {
    const credentialUrl = restApiSourceConfigFromProject({ endpoint: "https://user:password@example.com" }, null, projectOptions());
    assert.equal(credentialUrl.requestUrl, undefined);
    assert.match(credentialUrl.diagnostics.join(" "), /must not embed credentials/);

    const crossOrigin = restApiSourceConfigFromProject({
      endpoint: "https://data.gov.sg",
      apiRoot: "https://attacker.example/records",
      queryParameters: "[]"
    }, null, projectOptions());
    assert.equal(crossOrigin.requestUrl, undefined);
    assert.match(crossOrigin.diagnostics.join(" "), /must remain on the endpoint origin/);
  });

  it("loads bounded offset pages and preserves the server total", async () => {
    const config = restApiSourceConfigFromProject({
      endpoint: "https://data.gov.sg",
      apiRoot: "/api/action/datastore_search",
      queryParameters: JSON.stringify({ resource_id: "dataset-one" }),
      recordsPath: "result.records",
      totalPath: "result.total",
      paginationMode: "offset",
      pageSize: "2",
      maxPages: "5"
    }, null, projectOptions());
    const requests: URL[] = [];
    const records = [
      { id: 1, value: "a" },
      { id: 2, value: "b" },
      { id: 3, value: "c" },
      { id: 4, value: "d" },
      { id: 5, value: "e" }
    ];
    const fetchImpl = (async (input: string | URL | Request) => {
      const url = input instanceof Request ? new URL(input.url) : new URL(input.toString());
      requests.push(url);
      const offset = Number(url.searchParams.get("offset") ?? 0);
      const limit = Number(url.searchParams.get("limit") ?? 2);
      return jsonResponse({ result: { records: records.slice(offset, offset + limit), total: records.length } });
    }) as typeof fetch;

    const loaded = await loadRestApiRecords(config, { limit: 5, fetchImpl });
    assert.deepEqual(loaded.records, records);
    assert.equal(loaded.total, 5);
    assert.equal(loaded.pages, 3);
    assert.equal(loaded.truncated, false);
    assert.deepEqual(requests.map((url) => url.searchParams.get("offset")), ["0", "2", "4"]);
    assert.ok(requests.every((url) => url.searchParams.get("resource_id") === "dataset-one"));
  });

  it("enforces one cumulative response-byte budget across pagination", async () => {
    const config = restApiSourceConfigFromProject({
      endpoint: "https://data.gov.sg",
      apiRoot: "/api/action/datastore_search",
      recordsPath: "result.records",
      totalPath: "result.total",
      paginationMode: "offset",
      pageSize: "1",
      maxPages: "3",
      maxTotalResponseBytes: String(1024 * 1024)
    }, null, projectOptions());
    const padding = "x".repeat(600 * 1024);
    const fetchImpl = (async (input: string | URL | Request) => {
      const url = input instanceof Request ? new URL(input.url) : new URL(input.toString());
      const offset = Number(url.searchParams.get("offset") ?? 0);
      return jsonResponse({
        result: {
          records: [{ id: offset + 1, padding }],
          total: 3
        }
      });
    }) as typeof fetch;

    await assert.rejects(
      loadRestApiRecords(config, { limit: 3, fetchImpl }),
      /page 2.*cumulative response exceeded 1048576 bytes/u
    );
  });

  it("reads a governed record array through an explicit numeric array index", async () => {
    const config = restApiSourceConfigFromProject({
      endpoint: "https://api-open.data.gov.sg",
      apiRoot: "/v2/real-time/api/wind-speed",
      recordsPath: "data.readings.0.data",
      paginationMode: "single"
    }, null, projectOptions());
    const fetchImpl = (async () => jsonResponse({
      code: 0,
      data: {
        readings: [{
          timestamp: "2026-07-21T02:19:00+08:00",
          data: [{ stationId: "S115", value: 3.2 }, { stationId: "S117", value: 4.1 }]
        }]
      }
    })) as typeof fetch;

    const loaded = await loadRestApiRecords(config, { fetchImpl });

    assert.deepEqual(loaded.records, [
      { stationId: "S115", value: 3.2 },
      { stationId: "S117", value: 4.1 }
    ]);
    assert.equal(loaded.total, 2);
    assert.equal(loaded.pages, 1);
    assert.equal(loaded.truncated, false);
  });

  it("projects timestamped station readings with response-provided station metadata", async () => {
    const config = restApiSourceConfigFromProject({
      endpoint: "https://api-open.data.gov.sg",
      apiRoot: "/v2/real-time/api/wind-speed",
      recordProjection: "station_readings",
      paginationMode: "single"
    }, null, projectOptions());
    const fetchImpl = (async () => jsonResponse({
      code: 0,
      data: {
        stations: [{
          id: "S115",
          deviceId: "S115",
          name: "Tuas South Avenue 3",
          location: { latitude: 1.29377, longitude: 103.61843 }
        }],
        readings: [{
          timestamp: "2026-07-21T02:19:00+08:00",
          data: [{ stationId: "S115", value: 3.2 }]
        }],
        readingType: "Wind Speed",
        readingUnit: "knots"
      }
    })) as typeof fetch;

    const loaded = await loadRestApiRecords(config, { fetchImpl });

    assert.deepEqual(loaded.records, [{
      stationId: "S115",
      deviceId: "S115",
      stationName: "Tuas South Avenue 3",
      latitude: 1.29377,
      longitude: 103.61843,
      observedAt: "2026-07-21T02:19:00+08:00",
      readingType: "Wind Speed",
      readingUnit: "knots",
      value: 3.2
    }]);
  });

  it("projects GeoJSON feature properties and geometry without source-specific field rules", async () => {
    const config = restApiSourceConfigFromProject({
      endpoint: "https://geo.example.test",
      apiRoot: "/districts.geojson",
      recordProjection: "geojson_features",
      primaryKeyPaths: "District",
      paginationMode: "single"
    }, null, projectOptions());
    const fetchImpl = (async () => jsonResponse({
      type: "FeatureCollection",
      features: [{
        type: "Feature",
        id: "district-a",
        properties: { District: "Central & Western", districtCode: "A" },
        geometry: {
          type: "Polygon",
          coordinates: [[[114.1, 22.2], [114.2, 22.2], [114.2, 22.3], [114.1, 22.2]]]
        }
      }]
    })) as typeof fetch;

    const loaded = await loadRestApiRecords(config, { fetchImpl });

    assert.deepEqual(loaded.records, [{
      District: "Central & Western",
      districtCode: "A",
      featureId: "district-a",
      geometry: {
        type: "Polygon",
        coordinates: [[[114.1, 22.2], [114.2, 22.2], [114.2, 22.3], [114.1, 22.2]]]
      }
    }]);
  });

  it("fails closed when GeoJSON properties collide with governed projection fields", async () => {
    const config = restApiSourceConfigFromProject({
      endpoint: "https://geo.example.test",
      apiRoot: "/districts.geojson",
      recordProjection: "geojson_features"
    }, null, projectOptions());

    await assert.rejects(loadRestApiRecords(config, {
      fetchImpl: (async () => jsonResponse({
        type: "FeatureCollection",
        features: [{
          type: "Feature",
          properties: { District: "Central", geometry: "collision" },
          geometry: { type: "Point", coordinates: [114.1, 22.2] }
        }]
      })) as typeof fetch
    }), /reserved property name/);
  });

  it("reports a reachable station API as partial when its latest observation is stale", async () => {
    const config = restApiSourceConfigFromProject({
      endpoint: "https://api-open.data.gov.sg",
      apiRoot: "/v2/real-time/api/air-temperature",
      recordProjection: "station_readings",
      maxObservationAgeMinutes: "30",
      paginationMode: "single"
    }, null, projectOptions());
    const fetchImpl = (async () => jsonResponse({
      code: 0,
      data: {
        stations: [{ id: "S115", name: "Tuas South Avenue 3", location: { latitude: 1.2938, longitude: 103.6184 } }],
        readings: [{ timestamp: "2020-01-01T00:00:00+08:00", data: [{ stationId: "S115", value: 30.5 }] }],
        readingType: "DBT 1M F",
        readingUnit: "deg C"
      }
    })) as typeof fetch;
    const adapter = createRestApiInstanceConnectorAdapter({
      sourceId: "source-weather-stale",
      sourceName: "Stale weather",
      config,
      fetchImpl
    });

    const response = await adapter.testConnection!({
      operation: "testConnection",
      connectorId: adapter.manifest.id,
      sourceTypeId: "rest-api",
      sourceId: "source-weather-stale"
    });

    assert.equal(response.ok, true);
    assert.equal(response.status, "partial");
    assert.equal(response.diagnostics[0]?.code, "rest.instance.observation_stale");
    assert.match(response.summary, /freshness threshold/);
  });

  it("treats HTTP 204 from a successful lookup endpoint as an empty record set", async () => {
    const config = restApiSourceConfigFromProject({
      endpoint: "https://oceans-x.mpa.gov.sg",
      apiRoot: "/api/v1/vessel/positions/1.0.0/callsign/{callsign}",
      pathParameters: JSON.stringify({ callsign: "9V5460" }),
      minimumRequestIntervalMs: "0"
    }, { apiKey: "test-api-key" }, {
      ...projectOptions(),
      sourceId: "source-oceans-x-empty-position",
      credentialMode: "apiKey"
    });
    const loaded = await loadRestApiRecords(config, {
      fetchImpl: (async () => new Response(null, { status: 204 })) as typeof fetch
    });

    assert.deepEqual(loaded.records, []);
    assert.equal(loaded.total, 0);
    assert.equal(loaded.pages, 1);
    assert.equal(loaded.truncated, false);
  });

  it("honors Retry-After and retries a rate-limited page without losing pagination", async () => {
    const config = restApiSourceConfigFromProject({
      endpoint: "https://data.gov.sg",
      apiRoot: "/api/action/datastore_search",
      queryParameters: JSON.stringify({ resource_id: "dataset-one" }),
      recordsPath: "result.records",
      totalPath: "result.total",
      paginationMode: "offset",
      pageSize: "2",
      maxPages: "2"
    }, null, projectOptions());
    let calls = 0;
    const fetchImpl = (async () => {
      calls += 1;
      if (calls === 1) {
        return new Response(JSON.stringify({ errorMsg: "Rate limit exceeded" }), {
          status: 429,
          headers: { "content-type": "application/json", "retry-after": "0" }
        });
      }
      return jsonResponse({ result: { records: [{ id: 1 }], total: 1 } });
    }) as typeof fetch;

    const loaded = await loadRestApiRecords(config, { limit: 2, fetchImpl });
    assert.equal(calls, 2);
    assert.deepEqual(loaded.records, [{ id: 1 }]);
    assert.equal(loaded.total, 1);
  });

  it("automatically obtains and reuses an OAuth2 client-credentials access token", async () => {
    const config = restApiSourceConfigFromProject({
      endpoint: "https://oceans-x.mpa.gov.sg",
      apiRoot: "/api/weather/forecast/1.0.0/2hour-forecasts",
      recordsPath: "data.records",
      tokenEndpoint: "/oauth2/token",
      minimumRequestIntervalMs: "0"
    }, {
      consumerKey: "consumer-key",
      consumerSecret: "consumer-secret"
    }, {
      ...projectOptions(),
      sourceId: "source-oceans-x-oauth-test",
      credentialMode: "oauth2ClientCredentials"
    });
    const requests: Array<{ url: string; method: string; authorization: string }> = [];
    const fetchImpl = (async (input: string | URL | Request, init?: RequestInit) => {
      const url = input instanceof Request ? input.url : input.toString();
      const method = init?.method ?? (input instanceof Request ? input.method : "GET");
      const headers = new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined));
      requests.push({ url, method, authorization: headers.get("authorization") ?? "" });
      if (url.endsWith("/oauth2/token")) {
        return jsonResponse({ access_token: "short-lived-access-token", expires_in: 3600 });
      }
      return jsonResponse({ data: { records: [{ forecast: "Cloudy" }] } });
    }) as typeof fetch;

    await loadRestApiRecords(config, { fetchImpl });
    await loadRestApiRecords(config, { fetchImpl });

    assert.equal(requests.filter((request) => request.url.endsWith("/oauth2/token")).length, 1);
    assert.equal(requests.filter((request) => request.method === "GET").length, 2);
    assert.ok(requests.filter((request) => request.method === "GET")
      .every((request) => request.authorization === "Bearer short-lived-access-token"));
    assert.ok(requests[0]?.authorization.startsWith("Basic "));
  });

  it("cancels and rejects an oversized OAuth2 token response before any data request", async () => {
    const config = restApiSourceConfigFromProject({
      endpoint: "https://oceans-x.mpa.gov.sg",
      apiRoot: "/api/weather/forecast/1.0.0/2hour-forecasts",
      recordsPath: "data.records",
      tokenEndpoint: "/oauth2/token",
      minimumRequestIntervalMs: "0"
    }, {
      consumerKey: "oversized-token-consumer-key",
      consumerSecret: "oversized-token-consumer-secret"
    }, {
      ...projectOptions(),
      sourceId: "source-oceans-x-oversized-oauth-token",
      credentialMode: "oauth2ClientCredentials"
    });
    let cancelled = false;
    let dataRequests = 0;
    const fetchImpl: typeof fetch = async (input) => {
      if (String(input).endsWith("/oauth2/token")) {
        return new Response(new ReadableStream<Uint8Array>({
          start(controller) {
            controller.enqueue(new Uint8Array(1_048_576));
            controller.enqueue(new Uint8Array([1]));
          },
          cancel() {
            cancelled = true;
          }
        }), { status: 200, headers: { "content-type": "application/json" } });
      }
      dataRequests += 1;
      return jsonResponse({ data: { records: [] } });
    };

    await assert.rejects(
      loadRestApiRecords(config, { fetchImpl }),
      /OAuth2 token response exceeded 1048576 bytes/
    );
    assert.equal(cancelled, true);
    assert.equal(dataRequests, 0);
  });

  it("shares one OAuth2 token across sources using the same client credentials", async () => {
    const credential = {
      consumerKey: "shared-consumer-key",
      consumerSecret: "shared-consumer-secret"
    };
    const configuration = {
      endpoint: "https://oceans-x.mpa.gov.sg",
      apiRoot: "/api/weather/real-time/1.0.0/wind-speed-readings",
      tokenEndpoint: "/oauth2/token",
      minimumRequestIntervalMs: "0"
    };
    const first = restApiSourceConfigFromProject(configuration, credential, {
      ...projectOptions(),
      sourceId: "source-oceans-x-wind-speed",
      credentialMode: "oauth2ClientCredentials"
    });
    const second = restApiSourceConfigFromProject(configuration, credential, {
      ...projectOptions(),
      sourceId: "source-oceans-x-wind-direction",
      credentialMode: "oauth2ClientCredentials"
    });
    let tokenRequests = 0;
    const fetchImpl = (async (input: string | URL | Request) => {
      const url = input instanceof Request ? input.url : input.toString();
      if (url.endsWith("/oauth2/token")) {
        tokenRequests += 1;
        return jsonResponse({ access_token: "shared-access-token", expires_in: 3600 });
      }
      return jsonResponse([]);
    }) as typeof fetch;

    await loadRestApiRecords(first, { fetchImpl });
    await loadRestApiRecords(second, { fetchImpl });

    assert.equal(tokenRequests, 1);
  });

  it("refreshes a cached OAuth2 token once after an authenticated request returns 401", async () => {
    const config = restApiSourceConfigFromProject({
      endpoint: "https://oceans-x.mpa.gov.sg",
      apiRoot: "/api/weather/real-time/1.0.0/rainfall-readings",
      tokenEndpoint: "/oauth2/token",
      minimumRequestIntervalMs: "0"
    }, {
      consumerKey: "refresh-consumer-key",
      consumerSecret: "refresh-consumer-secret"
    }, {
      ...projectOptions(),
      sourceId: "source-oceans-x-refresh-test",
      credentialMode: "oauth2ClientCredentials"
    });
    let tokenRequests = 0;
    const dataAuthorizations: string[] = [];
    const fetchImpl = (async (input: string | URL | Request, init?: RequestInit) => {
      const url = input instanceof Request ? input.url : input.toString();
      const authorization = new Headers(init?.headers).get("authorization") ?? "";
      if (url.endsWith("/oauth2/token")) {
        tokenRequests += 1;
        return jsonResponse({ access_token: `access-token-${tokenRequests}`, expires_in: 3600 });
      }
      dataAuthorizations.push(authorization);
      if (authorization === "Bearer access-token-1") {
        return new Response(JSON.stringify({ error: "expired" }), {
          status: 401,
          headers: { "content-type": "application/json" }
        });
      }
      return jsonResponse([{ station: "S1" }]);
    }) as typeof fetch;

    const loaded = await loadRestApiRecords(config, { fetchImpl });

    assert.equal(tokenRequests, 2);
    assert.deepEqual(dataAuthorizations, ["Bearer access-token-1", "Bearer access-token-2"]);
    assert.deepEqual(loaded.records, [{ station: "S1" }]);
  });

  it("infers stable fields across nullable and numeric JSON values", () => {
    const fields = inferredFields([
      { id: 1, reading: 2, observedAt: "2026-07-20T10:00:00Z" },
      { id: 2, reading: 2.5, note: "rain" },
      { id: 3, reading: null, note: "clear" }
    ]);
    assert.deepEqual(fields.map(({ name, type, nullable }) => ({ name, type, nullable })), [
      { name: "id", type: "INTEGER", nullable: false },
      { name: "reading", type: "DOUBLE", nullable: true },
      { name: "observedAt", type: "TIMESTAMP", nullable: true },
      { name: "note", type: "STRING", nullable: true }
    ]);
  });

  it("infers safe numeric strings without converting identifiers with leading zeroes", () => {
    const fields = inferredFields([{
      vesselCount: "11729",
      grossTonnage: "278622.13",
      vesselCode: "001729",
      month: "2026-05"
    }]);
    assert.deepEqual(fields.map(({ name, type }) => ({ name, type })), [
      { name: "vesselCount", type: "INTEGER" },
      { name: "grossTonnage", type: "DOUBLE" },
      { name: "vesselCode", type: "STRING" },
      { name: "month", type: "STRING" }
    ]);
  });

  it("tests, discovers, previews, plans, and runs a read-only snapshot through the instance adapter", async () => {
    const config = restApiSourceConfigFromProject({
      endpoint: "https://api.example.test",
      apiRoot: "/records",
      recordsPath: "data.rows",
      totalPath: "data.total"
    }, null, projectOptions());
    const fetchImpl = (async () => jsonResponse({
      data: { rows: [{ id: 1, status: "ready" }, { id: 2, status: "waiting" }], total: 2 }
    })) as typeof fetch;
    const adapter = createRestApiInstanceConnectorAdapter({
      sourceId: "source-rest-one",
      sourceName: "Government arrivals",
      config,
      fetchImpl
    });
    const connectorId = adapter.manifest.id;

    const testResponse = await adapter.testConnection!({
      operation: "testConnection",
      connectorId,
      sourceTypeId: "rest-api",
      sourceId: "source-rest-one"
    });
    assert.equal(testResponse.ok, true);
    assert.equal(testResponse.status, "ready");

    const discovery = await adapter.discoverSources!({
      operation: "discoverSources",
      connectorId,
      sourceTypeId: "rest-api",
      sourceId: "source-rest-one"
    });
    assert.deepEqual(discovery.sources.map((source) => source.objectRef), ["rest:records"]);

    const preview = await adapter.previewRecords!({
      operation: "previewRecords",
      connectorId,
      sourceTypeId: "rest-api",
      objectRef: "rest:records",
      limit: 1
    });
    assert.equal(preview.ok, true);
    assert.deepEqual(preview.rows, [["1", "ready"]]);
    assert.equal(preview.rowCount, 2);

    const plan = await adapter.sync!.plan!({
      operation: "planSync",
      connectorId,
      sourceTypeId: "rest-api",
      sourceId: "source-rest-one",
      objectRefs: ["rest:records"],
      transactionType: "snapshot"
    });
    assert.equal(plan.ok, true);
    assert.equal(plan.plans[0]?.syncId, "source-rest-one:sync-rest-records");
    assert.equal(plan.diagnostics.some((diagnostic) =>
      diagnostic.code === "rest.instance.content_addressed_identity" && diagnostic.severity === "warning"
    ), true);

    const run = await adapter.sync!.run!({
      operation: "runSync",
      connectorId,
      sourceTypeId: "rest-api",
      sourceId: "source-rest-one",
      syncIds: ["source-rest-one:sync-rest-records"],
      objectRefs: ["rest:records"],
      transactionType: "snapshot",
      dryRun: false
    });
    assert.equal(run.ok, true);
    assert.equal(run.runs[0]?.rows, 2);
    assert.equal(run.runs[0]?.artifacts?.[0]?.rowCount, 2);
    assert.match(run.runs[0]?.artifacts?.[0]?.artifactId ?? "", /^source-rest-one:rest-records:/u);
    assert.equal(run.runs[0]?.artifacts?.[0]?.metadata?.identityMode, "content_addressed");
    assert.equal(run.runs[0]?.artifacts?.[0]?.metadata?.semanticIdentity, "raw_snapshot_only");
    assert.equal(run.diagnostics.some((diagnostic) => diagnostic.code === "rest.instance.content_addressed_identity"), true);
    assert.equal((await referencedArtifactRows(run.runs[0]?.artifacts?.[0])).length, 2);
  });

  it("keeps configured REST record identities stable when non-key content changes", async () => {
    const config = restApiSourceConfigFromProject({
      endpoint: "https://api.example.test",
      apiRoot: "/records",
      recordsPath: "data.rows",
      primaryKeyPaths: "tenant.id,id"
    }, null, projectOptions());
    let status = "ready";
    const fetchImpl = (async () => jsonResponse({
      data: {
        rows: [
          { tenant: { id: "tenant-a" }, id: 1, status },
          { tenant: { id: "tenant-a" }, id: 2, status }
        ]
      }
    })) as typeof fetch;
    const adapter = createRestApiInstanceConnectorAdapter({
      sourceId: "source-rest-stable",
      sourceName: "Stable records",
      config,
      fetchImpl
    });
    const request = {
      operation: "runSync" as const,
      connectorId: adapter.manifest.id,
      sourceTypeId: "rest-api",
      sourceId: "source-rest-stable",
      syncIds: ["source-rest-stable:sync-rest-records"],
      objectRefs: ["rest:records"],
      transactionType: "snapshot" as const,
      dryRun: false
    };

    const first = await adapter.sync!.run!(request);
    status = "updated";
    const second = await adapter.sync!.run!(request);
    const firstArtifact = first.runs[0]?.artifacts?.[0];
    const secondArtifact = second.runs[0]?.artifacts?.[0];

    assert.equal(first.ok, true);
    assert.equal(second.ok, true);
    const firstRows = await referencedArtifactRows(firstArtifact);
    const secondRows = await referencedArtifactRows(secondArtifact);
    assert.deepEqual(firstRows.map((row) => row.rowKey), secondRows.map((row) => row.rowKey));
    assert.equal(firstArtifact?.metadata?.identityMode, "configured_primary_key");
    assert.equal(firstArtifact?.metadata?.semanticIdentity, "stable");
    assert.equal(firstArtifact?.metadata?.primaryKeyPaths, "tenant.id,id");
  });

  it("blocks a truncated REST sample instead of publishing it as a complete snapshot", async () => {
    const config = restApiSourceConfigFromProject({
      endpoint: "https://api.example.test",
      apiRoot: "/records",
      recordsPath: "rows",
      totalPath: "total",
      maxRecords: "2"
    }, null, projectOptions());
    const adapter = createRestApiInstanceConnectorAdapter({
      sourceId: "source-rest-truncated",
      sourceName: "Truncated records",
      config,
      fetchImpl: (async () => jsonResponse({
        rows: [{ id: 1 }, { id: 2 }, { id: 3 }],
        total: 3
      })) as typeof fetch
    });

    const run = await adapter.sync!.run!({
      operation: "runSync",
      connectorId: adapter.manifest.id,
      sourceTypeId: "rest-api",
      sourceId: "source-rest-truncated",
      syncIds: ["source-rest-truncated:sync-rest-records"],
      objectRefs: ["rest:records"],
      transactionType: "snapshot",
      dryRun: false
    });

    assert.equal(run.ok, false);
    assert.equal(run.runs[0]?.status, "blocked");
    assert.equal(run.runs[0]?.artifacts?.[0]?.kind, "sample_table");
    assert.equal(run.runs[0]?.artifacts?.[0]?.truncated, true);
    assert.equal(run.runs[0]?.artifacts?.[0]?.metadata?.completeArtifactWritten, "false");
    assert.equal(run.diagnostics.some((diagnostic) => diagnostic.code === "rest.instance.snapshot_truncated"), true);
  });

  it("applies governed allowlist filters before preview identity and materialization", async () => {
    const config = restApiSourceConfigFromProject({
      endpoint: "https://api.example.test",
      apiRoot: "/schools",
      primaryKeyPaths: "SCHOOL NO.",
      recordIdentityField: "sourceRecordIdentity",
      recordFiltersJson: JSON.stringify([{
        path: "ENGLISH CATEGORY",
        operator: "in",
        values: ["International Schools (Primary)", "International Schools (Secondary)"]
      }])
    }, null, projectOptions());
    const fetchImpl = (async () => jsonResponse([
      { "SCHOOL NO.": 1, "ENGLISH CATEGORY": "Kindergartens", "ENGLISH NAME": "Local KG" },
      { "SCHOOL NO.": 2, "ENGLISH CATEGORY": "International Schools (Primary)", "ENGLISH NAME": "Primary IS" },
      { "SCHOOL NO.": 3, "ENGLISH CATEGORY": "Aided Secondary Schools", "ENGLISH NAME": "Local SS" },
      { "SCHOOL NO.": 4, "ENGLISH CATEGORY": "international schools (secondary)", "ENGLISH NAME": "Secondary IS" }
    ])) as typeof fetch;
    const loaded = await loadRestApiRecords(config, { limit: 10, fetchImpl });

    assert.deepEqual(config.diagnostics, []);
    assert.equal(config.recordFilters.length, 1);
    assert.equal(loaded.total, 2);
    assert.deepEqual(loaded.records.map((record) => record["ENGLISH NAME"]), ["Primary IS", "Secondary IS"]);
    assert.match(loaded.diagnostics.join(" "), /Applied 1 governed client-side record filter/u);

    const adapter = createRestApiInstanceConnectorAdapter({
      sourceId: "source-international-schools",
      sourceName: "International schools",
      config,
      fetchImpl
    });
    const run = await adapter.sync!.run!({
      operation: "runSync",
      connectorId: adapter.manifest.id,
      sourceTypeId: "rest-api",
      sourceId: "source-international-schools",
      syncIds: ["source-international-schools:sync-rest-records"],
      objectRefs: ["rest:records"],
      transactionType: "snapshot",
      dryRun: false
    });
    assert.equal(run.ok, true);
    assert.equal(run.runs[0]?.rows, 2);
    assert.equal(run.runs[0]?.artifacts?.[0]?.metadata?.governedRecordFilterCount, "1");
  });

  it("fails closed on malformed governed record filters", () => {
    const config = restApiSourceConfigFromProject({
      endpoint: "https://api.example.test",
      apiRoot: "/schools",
      recordFiltersJson: JSON.stringify([{ path: "category", operator: "contains", values: ["international"] }])
    }, null, projectOptions());

    assert.equal(config.recordFilters.length, 0);
    assert.match(config.diagnostics.join(" "), /requires path, equals\/in operator/u);
  });

  it("truncates nested JSON only in UI previews and preserves lossless Sync artifacts", async () => {
    const config = restApiSourceConfigFromProject({
      endpoint: "https://api.example.test",
      apiRoot: "/forecast",
      recordsPath: "data.rows"
    }, null, projectOptions());
    const forecast = Array.from({ length: 80 }, (_, index) => ({
      area: `Area ${index + 1}`,
      forecast: index % 2 ? "Cloudy" : "Light Showers"
    }));
    const fetchImpl = (async () => jsonResponse({
      data: { rows: [{ timestamp: "2026-07-23T08:00:00.000Z", forecast }] }
    })) as typeof fetch;
    const adapter = createRestApiInstanceConnectorAdapter({
      sourceId: "source-rest-one",
      sourceName: "Government forecast",
      config,
      fetchImpl
    });
    const connectorId = adapter.manifest.id;
    const preview = await adapter.previewRecords!({
      operation: "previewRecords",
      connectorId,
      sourceTypeId: "rest-api",
      objectRef: "rest:records",
      limit: 1
    });
    const forecastFieldIndex = preview.fields.findIndex((field) => field.name === "forecast");
    assert.equal(preview.rows[0]?.[forecastFieldIndex]?.length, 500);
    assert.match(preview.rows[0]?.[forecastFieldIndex] ?? "", /\.\.\.$/u);

    const run = await adapter.sync!.run!({
      operation: "runSync",
      connectorId,
      sourceTypeId: "rest-api",
      sourceId: "source-rest-one",
      syncIds: ["source-rest-one:sync-rest-records"],
      objectRefs: ["rest:records"],
      transactionType: "snapshot",
      dryRun: false
    });
    const artifact = run.runs[0]?.artifacts?.[0];
    assert.ok(artifact?.fields && artifact.rowDataReference);
    const rows = await referencedArtifactRows(artifact);
    assert.deepEqual(rows[0]?.payload?.forecast, forecast);
  });

  it("streams a large chunked JSON array with producer backpressure and no body-wide reader", async () => {
    const recordCount = 10_000;
    const config = restApiSourceConfigFromProject({
      endpoint: "https://api.example.test",
      apiRoot: "/stream",
      recordsPath: "rows",
      totalPath: "total",
      maxRecords: String(recordCount),
      maxResponseBytes: String(16 * 1024 * 1024),
      maxTotalResponseBytes: String(16 * 1024 * 1024)
    }, null, projectOptions());
    let sourceIndex = -1;
    let producedRecords = 0;
    let consumedRecords = 0;
    let maximumAhead = 0;
    const encoder = new TextEncoder();
    const body = new ReadableStream<Uint8Array>({
      pull(controller) {
        if (sourceIndex === -1) {
          sourceIndex = 0;
          controller.enqueue(encoder.encode('{"rows":['));
          return;
        }
        if (sourceIndex < recordCount) {
          const prefix = sourceIndex ? "," : "";
          controller.enqueue(encoder.encode(`${prefix}{"id":${sourceIndex},"value":"row-${sourceIndex}"}`));
          sourceIndex += 1;
          producedRecords += 1;
          maximumAhead = Math.max(maximumAhead, producedRecords - consumedRecords);
          return;
        }
        if (sourceIndex === recordCount) {
          sourceIndex += 1;
          controller.enqueue(encoder.encode(`],"total":${recordCount}}`));
          return;
        }
        controller.close();
      }
    }, { highWaterMark: 0 });
    const response = new Response(body, { headers: { "content-type": "application/json" } });
    Object.defineProperty(response, "arrayBuffer", {
      value: () => Promise.reject(new Error("body-wide arrayBuffer must not be called"))
    });
    const fetchImpl = (async () => response) as typeof fetch;

    for await (const record of streamRestApiRecords(config, { fetchImpl })) {
      assert.equal(record.id, consumedRecords);
      consumedRecords += 1;
    }

    assert.equal(consumedRecords, recordCount);
    assert.ok(maximumAhead <= 2, `producer advanced ${maximumAhead} records ahead of the consumer`);
  });

  it("fails one oversized JSON record without lowering the total streaming budget", async () => {
    const config = restApiSourceConfigFromProject({
      endpoint: "https://api.example.test",
      apiRoot: "/oversized-record",
      recordsPath: "rows",
      maxRecordBytes: String(64 * 1024),
      maxResponseBytes: String(8 * 1024 * 1024),
      maxTotalResponseBytes: String(64 * 1024 * 1024)
    }, null, projectOptions());

    await assert.rejects(
      loadRestApiRecords(config, {
        fetchImpl: (async () => jsonResponse({ rows: [{ id: 1, payload: "x".repeat(70 * 1024) }] })) as typeof fetch
      }),
      /JSON scalar exceeded the configured 65536-byte record limit/u
    );
  });
});

function projectOptions() {
  return {
    sourceId: "source-rest-one",
    sourceName: "Government API",
    credentialMode: "none",
    egressPolicyId: "rest-api-egress-policy",
    connectionMode: "direct" as const,
    attachedBy: "test"
  };
}

function jsonResponse(value: unknown): Response {
  return new Response(JSON.stringify(value), {
    status: 200,
    headers: { "content-type": "application/json" }
  });
}

function csvResponse(value: string): Response {
  return new Response(value, {
    status: 200,
    headers: { "content-type": "text/csv; charset=utf-8" }
  });
}

function encodedCsvResponse(value: string, encoding: "utf16le" | "utf16be"): Response {
  const bytes = new Uint8Array(2 + value.length * 2);
  bytes[0] = encoding === "utf16le" ? 0xff : 0xfe;
  bytes[1] = encoding === "utf16le" ? 0xfe : 0xff;
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index);
    if (encoding === "utf16le") {
      bytes[2 + index * 2] = code & 0xff;
      bytes[3 + index * 2] = code >> 8;
    } else {
      bytes[2 + index * 2] = code >> 8;
      bytes[3 + index * 2] = code & 0xff;
    }
  }
  return new Response(bytes, {
    status: 200,
    headers: { "content-type": "application/octet-stream" }
  });
}

function xmlResponse(value: string): Response {
  return new Response(value, {
    status: 200,
    headers: { "content-type": "application/xml; charset=utf-8" }
  });
}

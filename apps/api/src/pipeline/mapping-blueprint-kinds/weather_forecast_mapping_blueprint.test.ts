import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { createWeatherForecastMappingBlueprintKindHandler } from "./weather_forecast_mapping_blueprint.js";

const sourceJson = readFileSync(
  new URL("./test-fixtures/sg-oceansx-weather-forecast-mapping-blueprint.json", import.meta.url),
  "utf8"
);
const blueprint = JSON.parse(sourceJson) as {
  projectId: string;
  pipelineId: string;
  inputs: Array<{ sourceId: string }>;
};

function materializationError(message: string, status = 422): Error & { status?: number } {
  return Object.assign(new Error(message), { status });
}
function record(value: unknown, label: string): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw materializationError(`${label} must be an object`);
  return value as Record<string, unknown>;
}
function array(value: unknown, label: string): unknown[] {
  if (!Array.isArray(value) || !value.length) throw materializationError(`${label} must be a non-empty array`);
  return value;
}
function string(value: unknown, label: string): string {
  if (typeof value !== "string" || !value.trim()) throw materializationError(`${label} must be a non-empty string`);
  return value.trim();
}
function finiteNumber(value: unknown, label: string): number {
  if (typeof value !== "number" || !Number.isFinite(value)) throw materializationError(`${label} must be finite`);
  return value;
}

const handler = createWeatherForecastMappingBlueprintKindHandler({
  materializationError,
  record,
  array,
  string,
  finiteNumber,
  safeId: (value) => value.toLowerCase().replace(/[^a-z0-9]+/g, "-")
});
const workspace = {
  version: 1 as const,
  projectBinding: { projectId: blueprint.projectId, resourceId: blueprint.pipelineId, resourceType: "data-pipeline" as const },
  layout: {},
  localUploads: [],
  localTransforms: [],
  localJoins: [],
  localOutputs: []
};
const draft = {
  id: "forecast-blueprint",
  name: "Forecast",
  importedAt: "2026-07-23T05:30:00.000Z",
  sourceJson,
  inputSourceIds: blueprint.inputs.map((input) => input.sourceId),
  outputNames: [],
  targetObjectTypeId: "WeatherForecast",
  maxObservationAgeMinutes: 720,
  status: "prepared" as const
};
const contract = handler.parse(JSON.parse(sourceJson), draft, workspace);

function preview(sourceId: string, payload: Record<string, unknown>) {
  const fields = Object.keys(payload);
  return {
    ok: true as const,
    kind: "data_connection_source_preview" as const,
    generatedAt: "2026-07-23T05:20:00.000Z",
    sourceId,
    sourceName: sourceId,
    sampledAt: "2026-07-23T05:20:00.000Z",
    fields: fields.map((name) => ({ name, type: "string" as const, origin: "connector_snapshot" as const, linked: 0 })),
    rows: [fields.map((field) => typeof payload[field] === "string" ? payload[field] as string : JSON.stringify(payload[field]))],
    rowCount: 1,
    masked: false,
    provenance: {
      provider: "connector_snapshot" as const,
      actionable: true,
      actionability: "actionable_snapshot" as const,
      snapshotId: `snapshot-${sourceId}`,
      syncIds: [`sync-${sourceId}`],
      ontologyDataSources: [],
      security: { policyId: "oceans-x-licensed-source", markings: ["licensed", "oceans-x"] }
    }
  };
}

const payloads = [
  {
    forecasts: Array.from({ length: 47 }, (_, index) => ({
      area: `Area ${index + 1}`,
      forecast: "Cloudy"
    })),
    timestamp: "2026-07-23T05:00:00.000Z",
    valid_period: { start: "2026-07-23T08:30:00.000+08:00", end: "2026-07-23T10:30:00.000+08:00" },
    update_timestamp: "2026-07-23T05:10:00.000Z"
  },
  {
    date: "2026-07-23",
    timestamp: "2026-07-23T05:00:00.000Z",
    updatedTimestamp: "2026-07-23T05:10:00.000Z",
    general: {
      validPeriod: { start: "2026-07-23T12:00:00.000+08:00", end: "2026-07-24T12:00:00.000+08:00" },
      forecast: { code: "CL", text: "Cloudy" },
      temperature: { low: 25, high: 32, unit: "Degrees Celsius" },
      relativeHumidity: { low: 65, high: 95, unit: "Percentage" },
      wind: { direction: "S", speed: { low: 10, high: 20 } }
    },
    periods: Array.from({ length: 3 }, (_, index) => ({
      timePeriod: {
        start: new Date(Date.parse("2026-07-23T04:00:00.000Z") + index * 6 * 3_600_000).toISOString(),
        end: new Date(Date.parse("2026-07-23T10:00:00.000Z") + index * 6 * 3_600_000).toISOString()
      },
      regions: Object.fromEntries(["west", "south", "east", "central", "north"]
        .map((region) => [region, { code: "CL", text: "Cloudy" }]))
    }))
  },
  {
    date: "2026-07-23",
    timestamp: "2026-07-23T05:00:00.000Z",
    updatedTimestamp: "2026-07-23T05:10:00.000Z",
    forecasts: Array.from({ length: 4 }, (_, index) => ({
      timestamp: `2026-07-${24 + index}T00:00:00.000+08:00`,
      forecast: { code: "TS", text: "Thundery Showers", summary: "Showers over several areas" },
      temperature: { low: 25, high: 33, unit: "Degrees Celsius" },
      relativeHumidity: { low: 65, high: 95, unit: "Percentage" },
      wind: { direction: "SSW", speed: { low: 10, high: 25 } }
    }))
  }
];

test("expands the three declared provider response shapes into 67 governed forecast rows", () => {
  const expectedObjectTypeIds = [
    "OceansXTwoHourForecastSnapshotLicensed",
    "OceansX24HourForecastSnapshotLicensed",
    "OceansXFourDayForecastSnapshotLicensed"
  ];
  const counts = contract.inputs.map((input, index) => {
    const sourcePreview = preview(input.sourceId, payloads[index]!);
    const [output] = handler.materialize(input, {
      preview: sourcePreview,
      syncId: `sync-${input.sourceId}`,
      workspace,
      maxAgeMinutes: contract.maxAgeMinutes,
      now: "2026-07-23T05:30:00.000Z",
      materialization: {
        preview: sourcePreview,
        snapshotIds: [`snapshot-${input.sourceId}`],
        activeViewTransactionIds: [`transaction-${input.sourceId}`]
      }
    });
    const unitIndex = output.preview.columns.findIndex((column) => column.key === "windSpeedUnit");
    assert.ok(output.preview.rows.every((row) => row[unitIndex] === ""));
    assert.equal(output.ontologyOutput?.objectTypeId, expectedObjectTypeIds[index]);
    assert.deepEqual(output.materializationProvenance?.security?.markings, ["licensed", "oceans-x"]);
    return output.preview.rowCount;
  });
  assert.deepEqual(counts, [47, 16, 4]);
  assert.equal(counts.reduce((sum, count) => sum + count, 0), 67);
});

test("accepts the provider's four-period 24-hour forecast without weakening region validation", () => {
  const input = contract.inputs[1]!;
  const fourPeriodPayload = {
    ...payloads[1]!,
    periods: [
      ...(payloads[1]!.periods as Array<Record<string, unknown>>),
      {
        timePeriod: {
          start: "2026-07-23T22:00:00.000Z",
          end: "2026-07-24T04:00:00.000Z"
        },
        regions: Object.fromEntries(["west", "south", "east", "central", "north"]
          .map((region) => [region, { code: "CL", text: "Cloudy" }]))
      }
    ]
  };
  const sourcePreview = preview(input.sourceId, fourPeriodPayload);
  const [output] = handler.materialize(input, {
    preview: sourcePreview,
    syncId: `sync-${input.sourceId}`,
    workspace,
    maxAgeMinutes: contract.maxAgeMinutes,
    now: "2026-07-23T10:30:00.000Z",
    materialization: {
      preview: sourcePreview,
      snapshotIds: ["snapshot"],
      activeViewTransactionIds: ["transaction"]
    }
  });
  assert.equal(output.preview.rowCount, 21);
  assert.equal(output.governance?.freshness?.maxAgeMinutes, 420);
});

test("fails closed when a governed nested JSON cell is truncated", () => {
  const input = contract.inputs[0]!;
  const sourcePreview = preview(input.sourceId, payloads[0]!);
  const forecastsIndex = sourcePreview.fields.findIndex((field) => field.name === "forecasts");
  sourcePreview.rows[0]![forecastsIndex] = `${sourcePreview.rows[0]![forecastsIndex]!.slice(0, 200)}...`;
  assert.throws(() => handler.materialize(input, {
    preview: sourcePreview,
    syncId: `sync-${input.sourceId}`,
    workspace,
    maxAgeMinutes: contract.maxAgeMinutes,
    now: "2026-07-23T05:30:00.000Z",
    materialization: { preview: sourcePreview, snapshotIds: ["snapshot"], activeViewTransactionIds: ["transaction"] }
  }), /invalid or truncated JSON/);
});

import { mkdir, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";

const OUT_DIR = resolve(process.cwd(), ".platform", "public-device-cases");
const BASE = "https://api.fda.gov";

const QUERIES = [
  {
    id: "device-enforcement-catheter",
    type: "enforcement",
    url: `${BASE}/device/enforcement.json?search=product_description:%22catheter%22&limit=5`
  },
  {
    id: "device-enforcement-catheter-page2",
    type: "enforcement",
    url: `${BASE}/device/enforcement.json?search=product_description:%22catheter%22&limit=5&skip=5`
  },
  {
    id: "device-enforcement-stent",
    type: "enforcement",
    url: `${BASE}/device/enforcement.json?search=product_description:%22stent%22&limit=5`
  },
  {
    id: "device-enforcement-implant",
    type: "enforcement",
    url: `${BASE}/device/enforcement.json?search=product_description:%22implant%22&limit=5`
  },
  {
    id: "device-enforcement-lot",
    type: "enforcement",
    url: `${BASE}/device/enforcement.json?search=reason_for_recall:%22lot%22&limit=5`
  },
  {
    id: "device-enforcement-manufacturing-defect",
    type: "enforcement",
    url: `${BASE}/device/enforcement.json?search=reason_for_recall:%22manufacturing%20defect%22&limit=5`
  },
  {
    id: "device-enforcement-software",
    type: "enforcement",
    url: `${BASE}/device/enforcement.json?search=reason_for_recall:%22software%22&limit=5`
  },
  {
    id: "device-enforcement-labeling",
    type: "enforcement",
    url: `${BASE}/device/enforcement.json?search=reason_for_recall:%22labeling%22&limit=5`
  },
  {
    id: "device-enforcement-sterility",
    type: "enforcement",
    url: `${BASE}/device/enforcement.json?search=reason_for_recall:%22sterility%22&limit=5`
  },
  {
    id: "device-event-catheter",
    type: "event",
    url: `${BASE}/device/event.json?search=device.generic_name:%22CATHETER%22&limit=5`
  },
  {
    id: "device-event-catheter-page2",
    type: "event",
    url: `${BASE}/device/event.json?search=device.generic_name:%22CATHETER%22&limit=5&skip=5`
  },
  {
    id: "device-event-stent",
    type: "event",
    url: `${BASE}/device/event.json?search=device.generic_name:%22STENT%22&limit=5`
  },
  {
    id: "device-event-pump",
    type: "event",
    url: `${BASE}/device/event.json?search=device.generic_name:%22PUMP%22&limit=5`
  },
  {
    id: "device-event-implant",
    type: "event",
    url: `${BASE}/device/event.json?search=device.generic_name:%22IMPLANT%22&limit=5`
  }
];

function yyyymmddToDisplay(value) {
  if (!/^\d{8}$/.test(String(value ?? ""))) {
    return String(value ?? "");
  }
  const text = String(value);
  return `${text.slice(0, 4)}/${text.slice(4, 6)}/${text.slice(6, 8)} 00:00 CST`;
}

function shortText(value, limit = 160) {
  const text = String(value ?? "").replace(/\s+/g, " ").trim();
  return text.length > limit ? `${text.slice(0, limit - 3)}...` : text;
}

function normalizeEnforcementCase(record, sourceId) {
  const product = shortText(record.product_description, 120) || "Public medical device recall sample";
  const reason = shortText(record.reason_for_recall, 180);
  const lotText = shortText(record.code_info || record.more_code_info || "Lot or code information not listed", 120);
  return {
    sourceId,
    source: "openFDA device enforcement",
    eventId: record.event_id ?? "",
    recallNumber: record.recall_number ?? "",
    classification: record.classification ?? "",
    status: record.status ?? "",
    raw: record,
    capaPayload: {
      formUrl: "https://plm.ptc.com/Windchill/netmarkets/jsp/ext/ai/createCapa.jsp",
      actionTitle: "Create CAPA request",
      controllingAuthority: "FDA/CDRH",
      qualityContext: "质量管理_公开监管测试",
      type: "CAPA请求",
      requester: "Public openFDA sample",
      name: `${product} - ${reason || "recall enforcement review"}`,
      subjectType: "产品",
      company: record.recalling_firm ?? "",
      openedAt: yyyymmddToDisplay(record.report_date || record.recall_initiation_date),
      number: "(generated)",
      problemSource: "FDA Recall Enforcement Report",
      description: [
        `Recall number: ${record.recall_number ?? ""}`,
        `Classification: ${record.classification ?? ""}`,
        `Status: ${record.status ?? ""}`,
        `Reason: ${record.reason_for_recall ?? ""}`,
        `Code/Lot: ${lotText}`
      ].filter(Boolean).join("\n"),
      attachments: [
        "FDA recall enforcement record",
        "recall classification and reason",
        "lot or product code information",
        "distribution pattern",
        "firm notification evidence"
      ],
      associations: [
        product,
        record.recalling_firm ?? "",
        record.recall_number ?? "",
        lotText
      ].filter(Boolean)
    }
  };
}

function firstText(record) {
  const rows = Array.isArray(record.mdr_text) ? record.mdr_text : [];
  const event = rows.find((row) => String(row.text_type_code ?? "").toLowerCase().includes("description"));
  return shortText(event?.text || rows[0]?.text || "", 220);
}

function normalizeEventCase(record, sourceId) {
  const device = Array.isArray(record.device) ? record.device[0] ?? {} : {};
  const brand = shortText(device.brand_name || device.generic_name || device.openfda?.device_name, 120) || "Medical device adverse event";
  const problem = shortText([
    record.event_type,
    ...(Array.isArray(record.product_problems) ? record.product_problems : []),
    firstText(record)
  ].filter(Boolean).join(" - "), 180);
  const manufacturer = device.manufacturer_d_name || record.manufacturer_name || "";
  const lotText = shortText(device.lot_number || device.model_number || device.catalog_number || "Lot or model information not listed", 120);
  return {
    sourceId,
    source: "openFDA device adverse event MAUDE",
    eventId: record.mdr_report_key ?? record.report_number ?? "",
    recallNumber: record.report_number ?? record.mdr_report_key ?? "",
    classification: record.event_type ?? "",
    status: record.adverse_event_flag === "Y" ? "Adverse event" : "Device event",
    raw: record,
    capaPayload: {
      formUrl: "https://plm.ptc.com/Windchill/netmarkets/jsp/ext/ai/createCapa.jsp",
      actionTitle: "Create CAPA request",
      controllingAuthority: "FDA/CDRH",
      qualityContext: "质量管理_公开监管测试",
      type: "CAPA请求",
      requester: "Public openFDA MAUDE sample",
      name: `${brand} - ${problem || "adverse event review"}`,
      subjectType: "产品",
      company: manufacturer,
      openedAt: yyyymmddToDisplay(record.date_received || record.date_report || record.date_of_event),
      number: "(generated)",
      problemSource: "FDA MAUDE Adverse Event Report",
      description: [
        `Report number: ${record.report_number ?? ""}`,
        `Event type: ${record.event_type ?? ""}`,
        `Product problem: ${Array.isArray(record.product_problems) ? record.product_problems.join("; ") : ""}`,
        `Narrative: ${firstText(record)}`,
        `Device: ${brand}`,
        `Model/Catalog/Lot: ${lotText}`
      ].filter(Boolean).join("\n"),
      attachments: [
        "MAUDE public report",
        "event narrative",
        "device problem codes",
        "device model/catalog/lot information",
        "manufacturer evaluation or follow-up narrative if available"
      ],
      associations: [
        brand,
        manufacturer,
        record.report_number ?? "",
        lotText
      ].filter(Boolean)
    }
  };
}

function normalizeCase(record, query) {
  return query.type === "event"
    ? normalizeEventCase(record, query.id)
    : normalizeEnforcementCase(record, query.id);
}

async function getJson(query) {
  const response = await fetch(query.url, {
    headers: {
      accept: "application/json",
      "user-agent": "foundry-platform-public-device-case-tester/0.1"
    }
  });
  const text = await response.text();
  if (!response.ok) {
    if (response.status === 404) {
      return {
        meta: {
          warning: `${query.id}: no public records matched this query`
        },
        results: []
      };
    }
    throw new Error(`${query.id}: ${response.status} ${response.statusText}: ${text.slice(0, 300)}`);
  }
  return JSON.parse(text);
}

await mkdir(OUT_DIR, { recursive: true });
const stamp = new Date().toISOString().replace(/[:.]/g, "-");
const downloads = [];

for (const query of QUERIES) {
  const payload = await getJson(query);
  downloads.push({ query, payload });
  await writeFile(
    join(OUT_DIR, `${stamp}-${query.id}.json`),
    JSON.stringify(payload, null, 2),
    "utf8"
  );
}

const seen = new Set();
const cases = downloads.flatMap(({ query, payload }) =>
  (payload.results ?? []).map((record) => normalizeCase(record, query))
).filter((item) => {
  const key = item.recallNumber || item.eventId || item.capaPayload.name;
  if (seen.has(key)) return false;
  seen.add(key);
  return true;
});

const normalized = {
  generatedAt: new Date().toISOString(),
  source: "openFDA public medical device data",
  disclaimer: "Public regulatory samples for CAPA intake testing only; not medical advice and not a substitute for verified quality records.",
  queries: QUERIES,
  count: cases.length,
  cases
};

const normalizedPath = join(OUT_DIR, `${stamp}-normalized-capa-cases.json`);
await writeFile(normalizedPath, JSON.stringify(normalized, null, 2), "utf8");

console.log(JSON.stringify({
  ok: true,
  outputDir: OUT_DIR,
  normalizedPath,
  downloadedQueries: downloads.length,
  cases: cases.length,
  firstCase: cases[0] ? {
    recallNumber: cases[0].recallNumber,
    classification: cases[0].classification,
    company: cases[0].capaPayload.company,
    title: shortText(cases[0].capaPayload.name, 100)
  } : null
}, null, 2));

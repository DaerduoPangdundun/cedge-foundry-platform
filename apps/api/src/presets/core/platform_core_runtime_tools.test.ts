import assert from "node:assert/strict";
import { describe, it } from "node:test";
import ExcelJS from "exceljs";
import type {
  PlatformObjectQueryRequest,
  PlatformObjectRecord,
  PlatformObjectSetAccessRequest
} from "#shared/objects";
import type { PlatformAgentDraftRecord } from "#shared/agents";
import type { ActionTypeDefinition } from "#shared/actions";
import type { AnalysisWorkspaceResponse } from "#shared/analysis";
import type { SqlStudioWorkspaceResponse } from "#shared/sql-studio";
import type { ModelStudioWorkspaceResponse } from "#shared/models";
import {
  normalizeWorkshopDraftPayload,
  WORKSHOP_DRAFT_SCHEMA_VERSION,
  type WorkshopDraftPayload,
  type WorkshopDraftRecord,
  type WorkshopPublishedAppRecord
} from "#shared/workshop";
import type {
  PlatformAssetGraphQueryResponse,
  PlatformAssetGraphResponse
} from "#shared/asset-graph";
import type { DataConnectionRegistryResponse } from "#shared/data-connection";
import type { PlatformApplicationsResponse } from "#shared/applications";
import type { LogicFunctionDefinition } from "#shared/logic";
import type { McpToolSurfaceResponse } from "#shared/mcp";
import type { PlatformModelResourceRegistryResponse } from "#shared/model-resources";
import type {
  PipelineGraphResponse,
  PipelineWorkspaceResponse
} from "#shared/pipeline";
import type {
  FoundryConfigDraftRecord,
  FoundryConfigOntologyOverlayApprovalRecord,
  FoundryConfigWorkspaceResponse
} from "#shared/foundry-config";
import type {
  CodeBranch,
  CodeBuildRecord,
  CodeChangeSummary,
  CodeCheck,
  CodeLineage,
  CodeProjectContext,
  CodeRepository
} from "#shared/code";
import { createMemoryPlatformPersistence } from "../../core/persistence/platform_persistence_memory.test_support.js";
import type {
  PlatformActionService,
  PlatformAnalysisService,
  PlatformApplicationRegistryService,
  PlatformAssetGraphService,
  PlatformDataConnectionService,
  PlatformFoundryConfigService,
  PlatformFoundryCodeService,
  PlatformLogicService,
  PlatformMemoryService,
  PlatformMcpService,
  PlatformModelStudioService,
  PlatformModelResourceRegistryService,
  PlatformObjectService,
  PlatformPipelineService,
  PlatformSqlStudioService,
  PlatformSystemService,
  PlatformWorkshopService,
  PlatformWorkflowLineageService
} from "../../core/runtime/platform_runtime_services.js";
import type {
  PlatformProjectAccessOptions,
  PlatformProjectRecord,
  PlatformProjectResourceFileRecord,
  PlatformProjectResourceRecord,
  PlatformProjectService
} from "../../platform/projects/platform_project_contract.js";
import type { PlatformAgentStudioService } from "../../platform/agents/platform_agent_contract.js";
import {
  bindVerifiedAgentObjectAccess,
  verifiedAgentObjectAccess
} from "../../platform/agents/platform_agent_object_access.js";
import type { PlatformResourceManagementService } from "../../platform/resource-management/platform_resource_management.js";
import { createStaticObjectService } from "../../platform/objects/platform_object_service.js";
import { DEFAULT_PLATFORM_CORE_SERVICE_OPTIONS } from "./platform_core_runtime_model.js";
import { createStructuredDocumentTextExtraction } from "./platform_core_runtime_project_resource_tools.js";
import {
  compactAgentDataConnectionRecordsResult,
  createPlatformCoreToolService as createPlatformCoreToolServiceImplementation
} from "./platform_core_runtime_tools.js";

function verifiedAgentToolInput<T extends Record<string, unknown>>(input: T): T {
  const credential = input.credentialActor && typeof input.credentialActor === "object"
    ? input.credentialActor as Record<string, unknown>
    : {};
  const suppliedActor = [input.actor, input.userId, credential.userId, credential.username]
    .find((value): value is string => typeof value === "string" && Boolean(value.trim()))?.trim();
  const actor = suppliedActor ?? "test-agent-user";
  const organizationId = [input.organizationId, credential.organizationId]
    .find((value): value is string => typeof value === "string" && Boolean(value.trim()))?.trim()
    ?? "platform";
  const spaceId = [input.spaceId, credential.spaceId]
    .find((value): value is string => typeof value === "string" && Boolean(value.trim()))?.trim()
    ?? "platform-default";
  const groups = Array.isArray(credential.teamIds)
    ? credential.teamIds.filter((value): value is string => typeof value === "string" && Boolean(value.trim()))
    : [];
  return bindVerifiedAgentObjectAccess(input, {
    organizationId,
    spaceId,
    mode: "read",
    principal: {
      id: actor,
      displayName: typeof credential.displayName === "string" && credential.displayName.trim()
        ? credential.displayName.trim()
        : actor,
      roles: [],
      groups,
      permissions: suppliedActor ? [] : ["platform.admin"],
      source: "verified_session"
    }
  });
}

function createPlatformCoreToolService(
  ...args: Parameters<typeof createPlatformCoreToolServiceImplementation>
): ReturnType<typeof createPlatformCoreToolServiceImplementation> {
  const service = createPlatformCoreToolServiceImplementation(...args);
  const authorize = (input: unknown): unknown => {
    if (!input || typeof input !== "object" || Array.isArray(input) || verifiedAgentObjectAccess(input)) return input;
    return verifiedAgentToolInput(input as Record<string, unknown>);
  };
  return {
    ...service,
    run: (toolName, input) => service.run(toolName, authorize(input)),
    runAndStore: (toolName, input, options) => service.runAndStore(toolName, authorize(input), options)
  };
}

describe("agent-facing Data Connection previews", () => {
  it("keeps governed rows visible while removing repeated transport metadata and bounding long text", () => {
    const preview = compactAgentDataConnectionRecordsResult({
      ok: true,
      kind: "agent_governed_data_connection_records",
      projectId: "project-hk",
      connectionId: "schools",
      sourceId: "edb-schools",
      targetDatasetId: "dataset-schools",
      resourceId: "resource-schools",
      mode: "search",
      query: "international school",
      matched: 2,
      previewFields: ["name", "address"],
      rows: ["One", "Two"].map((name, index) => ({
        rowId: `row-${index}`,
        sourcePrimaryKey: `school-${index}`,
        payload: { name, address: "A".repeat(2_000) },
        updatedAt: "2026-08-10T00:00:00.000Z",
        sourceId: "repeated-source",
        targetDatasetId: "repeated-target",
        security: { markings: ["governed"], policyId: "policy" },
        provenance: { provider: "provider", sourceSystem: "system" }
      })),
      governance: { health: { status: "healthy", staleAfterSeconds: 300, reasons: [] } }
    });

    assert.equal(preview.connectionId, "schools");
    assert.equal(preview.returnedRows, 2);
    assert.equal(preview.modelContextTruncated, true);
    assert.equal(preview.rawResultStored, true);
    const rendered = JSON.stringify(preview);
    assert.equal(rendered.includes("repeated-source"), false);
    assert.equal(rendered.includes("field truncated"), true);
    assert.ok(rendered.length < 5_000);
  });
});

function makeStoredZip(entries: Record<string, string>): Buffer {
  const localParts: Buffer[] = [];
  const centralParts: Buffer[] = [];
  let localOffset = 0;
  for (const [name, value] of Object.entries(entries)) {
    const nameBuffer = Buffer.from(name, "utf8");
    const content = Buffer.from(value, "utf8");
    const localHeader = Buffer.alloc(30);
    localHeader.writeUInt32LE(0x04034b50, 0);
    localHeader.writeUInt16LE(20, 4);
    localHeader.writeUInt16LE(0, 6);
    localHeader.writeUInt16LE(0, 8);
    localHeader.writeUInt32LE(0, 10);
    localHeader.writeUInt32LE(0, 14);
    localHeader.writeUInt32LE(content.length, 18);
    localHeader.writeUInt32LE(content.length, 22);
    localHeader.writeUInt16LE(nameBuffer.length, 26);
    localHeader.writeUInt16LE(0, 28);
    localParts.push(localHeader, nameBuffer, content);

    const centralHeader = Buffer.alloc(46);
    centralHeader.writeUInt32LE(0x02014b50, 0);
    centralHeader.writeUInt16LE(20, 4);
    centralHeader.writeUInt16LE(20, 6);
    centralHeader.writeUInt16LE(0, 8);
    centralHeader.writeUInt16LE(0, 10);
    centralHeader.writeUInt32LE(0, 12);
    centralHeader.writeUInt32LE(0, 16);
    centralHeader.writeUInt32LE(content.length, 20);
    centralHeader.writeUInt32LE(content.length, 24);
    centralHeader.writeUInt16LE(nameBuffer.length, 28);
    centralHeader.writeUInt16LE(0, 30);
    centralHeader.writeUInt16LE(0, 32);
    centralHeader.writeUInt16LE(0, 34);
    centralHeader.writeUInt16LE(0, 36);
    centralHeader.writeUInt32LE(0, 38);
    centralHeader.writeUInt32LE(localOffset, 42);
    centralParts.push(centralHeader, nameBuffer);
    localOffset += localHeader.length + nameBuffer.length + content.length;
  }
  const centralDirectoryOffset = localOffset;
  const centralDirectory = Buffer.concat(centralParts);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(0, 4);
  end.writeUInt16LE(0, 6);
  end.writeUInt16LE(Object.keys(entries).length, 8);
  end.writeUInt16LE(Object.keys(entries).length, 10);
  end.writeUInt32LE(centralDirectory.length, 12);
  end.writeUInt32LE(centralDirectoryOffset, 16);
  end.writeUInt16LE(0, 20);
  return Buffer.concat([...localParts, centralDirectory, end]);
}

function makeWorkbookFixture(): Buffer {
  return makeStoredZip({
    "xl/workbook.xml": `<workbook xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Invoice" sheetId="1" r:id="rId1"/></sheets></workbook>`,
    "xl/_rels/workbook.xml.rels": `<Relationships><Relationship Id="rId1" Type="worksheet" Target="worksheets/sheet1.xml"/></Relationships>`,
    "xl/sharedStrings.xml": `<sst><si><t>Type</t></si><si><t>QTY(PCS)</t></si><si><t>Amount (USD)</t></si><si><t>ULTIMATE S 11.4</t></si><si><t>12</t></si><si><t>240.50</t></si></sst>`,
    "xl/worksheets/sheet1.xml": `<worksheet><sheetData><row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c><c r="C1" t="s"><v>2</v></c></row><row r="2"><c r="A2" t="s"><v>3</v></c><c r="B2" t="s"><v>4</v></c><c r="C2" t="s"><v>5</v></c></row></sheetData></worksheet>`
  });
}

function makeNamespacedWorkbookFixture(): Buffer {
  return makeStoredZip({
    "xl/workbook.xml": `<x:workbook xmlns:x="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><x:sheets><x:sheet name="Medical devices" sheetId="1" r:id="rId1" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"/></x:sheets></x:workbook>`,
    "xl/_rels/workbook.xml.rels": `<Relationships><Relationship Id="rId1" Type="worksheet" Target="/xl/worksheets/sheet1.xml"/></Relationships>`,
    "xl/sharedStrings.xml": `<x:sst xmlns:x="http://schemas.openxmlformats.org/spreadsheetml/2006/main"/>`,
    "xl/worksheets/sheet1.xml": `<x:worksheet xmlns:x="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><x:sheetData><x:row r="1"><x:c r="A1" t="str"><x:v>Medical device demo (1 row)</x:v></x:c></x:row><x:row r="2"><x:c r="A2" t="str"><x:v>Demo data for parser validation only.</x:v></x:c></x:row><x:row r="3"><x:c r="A3" t="str"><x:v>Category</x:v></x:c><x:c r="B3" t="str"><x:v>Monthly sales</x:v></x:c></x:row><x:row r="4"><x:c r="A4" t="str"><x:v>Interventional device</x:v></x:c><x:c r="B4" t="n"><x:v>1520</x:v></x:c></x:row></x:sheetData></x:worksheet>`
  });
}

async function makeMergedCustomsWorkbookFixture(): Promise<Buffer> {
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet("机器人");
  sheet.getCell("A15").value = "项号";
  sheet.getCell("B15").value = "商品编号";
  sheet.getCell("C15").value = "商品名称及规格型号";
  sheet.getCell("D15").value = "数量及单位";
  sheet.mergeCells("D15:F15");
  sheet.getCell("G15").value = "单价/总价/币制";
  sheet.mergeCells("G15:I15");
  sheet.getCell("J15").value = "原产国（地区）";
  sheet.getCell("K15").value = "最终目的国(地区)";
  sheet.getCell("L15").value = "境内货源地";
  sheet.getCell("M15").value = "征免";

  sheet.getCell("A16").value = 1;
  sheet.getCell("B16").value = 7326209000;
  sheet.getCell("C16").value = "器械消毒盒";
  sheet.mergeCells("C16:D16");
  sheet.getCell("E16").value = "4.6千克\n3个";
  sheet.getCell("G16").value = "123.00\n234.00\n美元";
  sheet.getCell("H16").value = ".";
  sheet.getCell("J16").value = "中国";
  sheet.getCell("K16").value = "菲律宾";
  sheet.getCell("L16").value = "上海浦东新区";
  sheet.getCell("M16").value = "照章";

  const buffer = await workbook.xlsx.writeBuffer();
  return Buffer.from(buffer);
}

function pdfLiteral(value: string): string {
  return value
    .replace(/\\/g, "\\\\")
    .replace(/\(/g, "\\(")
    .replace(/\)/g, "\\)")
    .replace(/\r/g, "")
    .replace(/\n/g, "\\n");
}

function makeTextPdfFixture(lines: string[]): Buffer {
  const content = [
    "BT",
    "/F1 12 Tf",
    "72 720 Td",
    ...lines.map((line, index) => `${index === 0 ? "" : "0 -16 Td "}${`(${pdfLiteral(line)}) Tj`}`),
    "ET"
  ].join("\n");
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    `<< /Length ${Buffer.byteLength(content, "latin1")} >>\nstream\n${content}\nendstream`
  ];
  let pdf = "%PDF-1.4\n";
  const offsets: number[] = [0];
  for (const [index, object] of objects.entries()) {
    offsets[index + 1] = Buffer.byteLength(pdf, "latin1");
    pdf += `${index + 1} 0 obj\n${object}\nendobj\n`;
  }
  const xrefOffset = Buffer.byteLength(pdf, "latin1");
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const offset of offsets.slice(1)) {
    pdf += `${String(offset).padStart(10, "0")} 00000 n \n`;
  }
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;
  return Buffer.from(pdf, "latin1");
}

function makePositionedTextPdfFixture(items: Array<{ text: string; x: number; y: number }>): Buffer {
  const content = items
    .map((item) => `BT /F1 10 Tf 1 0 0 1 ${item.x} ${item.y} Tm (${pdfLiteral(item.text)}) Tj ET`)
    .join("\n");
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 820 600] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    `<< /Length ${Buffer.byteLength(content, "latin1")} >>\nstream\n${content}\nendstream`
  ];
  let pdf = "%PDF-1.4\n";
  const offsets: number[] = [0];
  for (const [index, object] of objects.entries()) {
    offsets[index + 1] = Buffer.byteLength(pdf, "latin1");
    pdf += `${index + 1} 0 obj\n${object}\nendobj\n`;
  }
  const xrefOffset = Buffer.byteLength(pdf, "latin1");
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const offset of offsets.slice(1)) {
    pdf += `${String(offset).padStart(10, "0")} 00000 n \n`;
  }
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;
  return Buffer.from(pdf, "latin1");
}

function makePdfFixture(): Buffer {
  return makeTextPdfFixture([
    "Declaration invoice total Amount USD 1000",
    "HS code 9018908000"
  ]);
}

function projectResourceFixture(overrides: Partial<PlatformProjectResourceRecord> = {}): PlatformProjectResourceRecord {
  return {
    projectId: "project-one",
    resourceId: "resource-one",
    name: "Resource",
    resourceType: "upload-files",
    section: "files",
    kind: "file",
    status: "active",
    icon: "document",
    createdAt: "2026-07-03T00:00:00.000Z",
    createdBy: "tester",
    updatedAt: "2026-07-03T00:00:00.000Z",
    updatedBy: "tester",
    tags: [],
    ...overrides
  };
}

function projectFileFixture(overrides: Partial<PlatformProjectResourceFileRecord> = {}): PlatformProjectResourceFileRecord {
  return {
    projectId: "project-one",
    resourceId: "resource-one",
    fileId: "file-one",
    fileName: "file-one.txt",
    mimeType: "text/plain",
    sizeBytes: 0,
    sha256: "sha-file-one",
    createdAt: "2026-07-03T00:00:00.000Z",
    createdBy: "tester",
    ...overrides
  };
}

function makeCorruptEncodedPdfFixture(): Buffer {
  return makeTextPdfFixture([
    "FEÃ §=0 ú8Z!Q",
    "µ0ÕK { _3+5",
    "9018908000",
    "EXW",
    "CNY 1000"
  ]);
}

describe("platform core tool service", () => {
  it("registers Agent Studio tools alongside core tools", () => {
    const service = createPlatformCoreToolService(
      process.cwd(),
      DEFAULT_PLATFORM_CORE_SERVICE_OPTIONS,
      { namespace: "platform-core-tools-test" }
    );

    const toolboxes = service.listToolboxes();
    const agentToolbox = service.listByToolbox("platform.agent-studio");

    assert.ok(toolboxes.some((toolbox) => toolbox.id === "platform.agent-studio"));
    assert.ok(agentToolbox);
    assert.ok(agentToolbox.toolbox);
    assert.ok(agentToolbox.toolbox.toolNames.includes("agent.read_resource_file"));
    assert.ok(agentToolbox.toolbox.toolNames.includes("agent.list_asset_graph"));
    assert.equal(agentToolbox.toolbox.toolCount, agentToolbox.tools.length);
    assert.ok(agentToolbox.tools.some((tool) => tool.name === "agent.list_object_providers"));
    assert.ok(agentToolbox.tools.some((tool) => tool.name === "agent.list_asset_graph"));
    assert.ok(agentToolbox.tools.some((tool) => tool.name === "agent.list_agents"));
    assert.ok(agentToolbox.tools.some((tool) => tool.name === "agent.list_applications"));
    assert.ok(agentToolbox.tools.some((tool) => tool.name === "agent.list_workshop"));
    assert.ok(agentToolbox.tools.some((tool) => tool.name === "agent.list_analysis"));
    assert.ok(agentToolbox.tools.some((tool) => tool.name === "agent.list_sql_studio"));
    assert.ok(agentToolbox.tools.some((tool) => tool.name === "agent.list_model_studio"));
    assert.ok(agentToolbox.tools.some((tool) => tool.name === "agent.list_logic_functions"));
    assert.ok(agentToolbox.tools.some((tool) => tool.name === "agent.list_mcp_tools"));
    assert.ok(agentToolbox.tools.some((tool) => tool.name === "agent.list_model_resources"));
    assert.ok(agentToolbox.tools.some((tool) => tool.name === "agent.list_action_types"));
    assert.ok(agentToolbox.tools.some((tool) => tool.name === "agent.list_project_resources"));
    assert.ok(agentToolbox.tools.some((tool) => tool.name === "agent.list_pipelines"));
    assert.ok(agentToolbox.tools.some((tool) => tool.name === "agent.list_foundry_config"));
    assert.ok(agentToolbox.tools.some((tool) => tool.name === "agent.list_code"));
    assert.ok(agentToolbox.tools.some((tool) => tool.name === "agent.list_resource_management"));
    assert.ok(agentToolbox.tools.some((tool) => tool.name === "agent.list_runtime_state"));
    assert.ok(agentToolbox.tools.some((tool) => tool.name === "agent.list_workflow_lineage"));
    assert.ok(agentToolbox.tools.some((tool) => tool.name === "agent.query_objects"));
    assert.ok(agentToolbox.tools.some((tool) => tool.name === "agent.search_platform_context"));
    assert.ok(agentToolbox.tools.some((tool) => tool.name === "agent.search_long_turn_memory"));
    assert.ok(agentToolbox.tools.some((tool) => tool.name === "agent.read_resource_file"));
    assert.ok(agentToolbox.tools.some((tool) => tool.name === "agent.inspect_excel"));
    assert.ok(agentToolbox.tools.some((tool) => tool.name === "agent.inspect_pdf"));
    assert.ok(agentToolbox.tools.some((tool) => tool.name === "agent.call_function"));
  });

  it("runs resident document inspection tools without project file access", async () => {
    const service = createPlatformCoreToolService(
      process.cwd(),
      DEFAULT_PLATFORM_CORE_SERVICE_OPTIONS,
      { namespace: "platform-core-tools-test" }
    );

    const excelRun = await service.run("agent.inspect_excel", {
      workbookName: "invoice.xlsx",
      csvText: "Type\tQTY(PCS)\tUnit Price(USD)\nTFSNO8537\t90\t2.50",
      focusFields: ["Type", "QTY(PCS)", "Amount(USD)"]
    });
    const pdfRun = await service.run("agent.inspect_pdf", {
      fileName: "declaration.pdf",
      text: "Type TFSNO8537 QTY(PCS) 90 Unit Price(USD) 2.50",
      focusFields: ["Type", "Amount(USD)"]
    });

    assert.equal(excelRun?.tool.name, "agent.inspect_excel");
    assert.equal((excelRun?.result as { kind?: string }).kind, "excel_inspection");
    assert.match(JSON.stringify(excelRun?.result), /Amount\(USD\)/);
    assert.match(JSON.stringify(excelRun?.result), /does not read project files/);
    assert.equal(pdfRun?.tool.name, "agent.inspect_pdf");
    assert.equal((pdfRun?.result as { kind?: string }).kind, "pdf_inspection");
    assert.match(JSON.stringify(pdfRun?.result), /does not read project files/);
  });

  it("supports deterministic row windows in resident spreadsheet inspection", async () => {
    const service = createPlatformCoreToolService(
      process.cwd(),
      DEFAULT_PLATFORM_CORE_SERVICE_OPTIONS,
      { namespace: "platform-core-tools-row-window-test" }
    );

    const excelRun = await service.run("agent.inspect_excel", {
      workbookName: "invoice.xlsx",
      sheetName: "Invoice",
      text: [
        "File: invoice.xlsx",
        "Extraction: format=xlsx quality=readable",
        "[Sheet: Invoice]",
        "Shanghai MicroPort MedBot (Group) Co., Ltd.",
        "Invoice No.\t3202026043002",
        "Shipper :",
        "No.\tDescription\tType\tQTY(PCS)\tN.W.(KGS)\tUint Price (USD)\tAmount (USD)",
        "1\tItem 1\tT-1\t1\t10\t100\t100",
        "2\tItem 2\tT-2\t2\t20\t200\t400",
        "3\tItem 3\tT-3\t3\t30\t300\t900",
        "4\tItem 4\tT-4\t4\t40\t400\t1600",
        "5\tItem 5\tT-5\t5\t50\t500\t2500",
        "6\tItem 6\tT-6\t6\t60\t600\t3600"
      ].join("\n"),
      mode: "tail",
      rowCount: 2,
      columns: ["Description", "Type", "QTY", "N.W.", "Unit Price", "Amount"]
    });

    const result = excelRun?.result as {
      sheets?: Array<{
        rowWindow?: {
          mode?: string;
          startRow?: number;
          totalRows?: number;
          rows?: Array<Record<string, unknown>>;
        };
      }>;
    };
    const rowWindow = result.sheets?.[0]?.rowWindow;
    assert.equal(rowWindow?.mode, "tail");
    assert.equal(rowWindow?.startRow, 5);
    assert.equal(rowWindow?.totalRows, 6);
    assert.deepEqual(rowWindow?.rows?.map((row) => row.rowNumber), [5, 6]);
    assert.equal(rowWindow?.rows?.[0]?.Description, "Item 5");
    assert.equal(rowWindow?.rows?.[0]?.["Unit Price"], "500");
    assert.equal(rowWindow?.rows?.[1]?.Amount, "3600");

    const rangeRun = await service.run("agent.inspect_excel", {
      workbookName: "invoice.xlsx",
      text: [
        "No.\tDescription\tType",
        "1\tItem 1\tT-1",
        "2\tItem 2\tT-2",
        "3\tItem 3\tT-3"
      ].join("\n"),
      mode: "range",
      startRow: 2,
      rowCount: 1,
      columns: ["Description", "Type"]
    });
    const rangeResult = rangeRun?.result as {
      sheets?: Array<{ rowWindow?: { rows?: Array<Record<string, unknown>> } }>;
    };
    assert.deepEqual(rangeResult.sheets?.[0]?.rowWindow?.rows, [{
      rowNumber: 2,
      Description: "Item 2",
      Type: "T-2"
    }]);
  });

  it("keeps spreadsheet summary rows and values under merged header spans", async () => {
    const service = createPlatformCoreToolService(
      process.cwd(),
      DEFAULT_PLATFORM_CORE_SERVICE_OPTIONS,
      { namespace: "platform-core-tools-spanned-columns-test" }
    );

    const invoiceRun = await service.run("agent.inspect_excel", {
      workbookName: "invoice.xlsx",
      sheetName: "Invoice",
      text: [
        "[Sheet: Invoice]",
        "No.\tDescription\tType\tQTY(PCS)\tN.W.(KGS)\tSN/LOT#\tUint Price (USD)\tAmount (USD)",
        "8\tBipolar HF Instrument Cord\tEID841C\t3\t0.39\tF260410002\t58.92\t176.76",
        "9\tMonopolar HF Instrument Cord\tEIS841B\t2\t0.58\tF260328007\t5630\t11260",
        "\tTotal:\t\t176\t1570.535\t\t\t266450.83"
      ].join("\n"),
      mode: "tail",
      rowCount: 2,
      columns: ["Description", "Type", "QTY", "N.W.", "Unit Price", "Amount"]
    });
    const invoiceResult = invoiceRun?.result as {
      sheets?: Array<{ rowWindow?: { rows?: Array<Record<string, unknown>> } }>;
    };
    assert.equal(invoiceResult.sheets?.[0]?.rowWindow?.rows?.[0]?.Description, "Monopolar HF Instrument Cord");
    assert.equal(invoiceResult.sheets?.[0]?.rowWindow?.rows?.[0]?.Type, "EIS841B");
    assert.equal(invoiceResult.sheets?.[0]?.rowWindow?.rows?.[0]?.["Unit Price"], "5630");
    assert.equal(invoiceResult.sheets?.[0]?.rowWindow?.rows?.[0]?.Amount, "11260");
    assert.equal(invoiceResult.sheets?.[0]?.rowWindow?.rows?.[1]?.Description, "Total:");
    assert.equal(invoiceResult.sheets?.[0]?.rowWindow?.rows?.[1]?.Amount, "266450.83");

    const customsRun = await service.run("agent.inspect_excel", {
      workbookName: "出口报关单-菲律宾.xlsx",
      sheetName: "机器人",
      text: [
        "[Sheet: 机器人]",
        "项号\t商品编号\t商品名称及规格型号\t数量及单位\t\t\t单价/总价/币制\t\t\t原产国（地区）\t最终目的国(地区)\t境内货源地\t征免",
        "1\t7326209000\t器械消毒盒\t\t4.6千克 3个\t\t123.00 234.00 美元\t.\t\t中国\t菲律宾\t上海浦东新区\t照章"
      ].join("\n"),
      mode: "head",
      rowCount: 1,
      columns: ["商品编号", "商品名称及规格型号", "数量及单位", "单价/总价/币制", "最终目的国(地区)", "境内货源地"]
    });
    const customsResult = customsRun?.result as {
      sheets?: Array<{ rowWindow?: { rows?: Array<Record<string, unknown>> } }>;
    };
    const customsRow = customsResult.sheets?.[0]?.rowWindow?.rows?.[0];
    assert.equal(customsRow?.["商品编号"], "7326209000");
    assert.equal(customsRow?.["商品名称及规格型号"], "器械消毒盒");
    assert.equal(customsRow?.["数量及单位"], "4.6千克 3个");
    assert.equal(customsRow?.["单价/总价/币制"], "123.00 234.00 美元");
    assert.equal(customsRow?.["最终目的国(地区)"], "菲律宾");
    assert.equal(customsRow?.["境内货源地"], "上海浦东新区");
  });

  it("extracts real xlsx workbooks through exceljs without merge-slave duplication", async () => {
    const workbook = await makeMergedCustomsWorkbookFixture();
    const extraction = await createStructuredDocumentTextExtraction(
      workbook,
      {
        fileName: "出口报关单-菲律宾.xlsx",
        mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
      },
      4096
    );

    assert.equal(extraction?.format, "xlsx");
    assert.equal(extraction?.parser, "exceljs/xlsx");
    assert.match(extraction?.textPreview ?? "", /\[Sheet: 机器人\]/);
    assert.match(extraction?.textPreview ?? "", /数量及单位\t\t\t单价\/总价\/币制/);
    assert.match(extraction?.textPreview ?? "", /器械消毒盒\t\t4\.6千克 3个\t\t123\.00 234\.00 美元/);
    assert.doesNotMatch(extraction?.textPreview ?? "", /数量及单位\t数量及单位/);
  });

  it("falls back to the resilient OOXML parser for namespace-prefixed xlsx workbooks", async () => {
    const extraction = await createStructuredDocumentTextExtraction(
      makeNamespacedWorkbookFixture(),
      {
        fileName: "medical-devices.xlsx",
        mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
      },
      4096
    );

    assert.equal(extraction?.format, "xlsx");
    assert.equal(extraction?.parser, "ooxml/xlsx-resilient");
    assert.equal(extraction?.notes, undefined);
    assert.match(extraction?.textPreview ?? "", /\[Sheet: Medical devices\]/);
    assert.match(extraction?.textPreview ?? "", /Category\tMonthly sales/);
    assert.match(extraction?.textPreview ?? "", /Interventional device\t1520/);

    const service = createPlatformCoreToolService(
      process.cwd(),
      DEFAULT_PLATFORM_CORE_SERVICE_OPTIONS,
      { namespace: "platform-core-tools-test-prefixed-workbook-inspection" }
    );
    const inspection = await service.run("agent.inspect_excel", {
      workbookName: "medical-devices.xlsx",
      text: extraction?.textPreview,
      rowCount: 10
    });
    const inspectionResult = inspection?.result as {
      sheetCount?: number;
      sheets?: Array<{
        headers?: string[];
        rowWindow?: { rows?: Array<Record<string, unknown>> };
      }>;
    };

    assert.equal(inspectionResult.sheetCount, 1);
    assert.deepEqual(inspectionResult.sheets?.[0]?.headers, ["Category", "Monthly sales"]);
    assert.equal(inspectionResult.sheets?.[0]?.rowWindow?.rows?.length, 1);
    assert.equal(inspectionResult.sheets?.[0]?.rowWindow?.rows?.[0]?.Category, "Interventional device");
    assert.equal(inspectionResult.sheets?.[0]?.rowWindow?.rows?.[0]?.["Monthly sales"], "1520");
  });

  it("rejects archive entries whose declared expansion exceeds the extraction limit", async () => {
    const workbook = Buffer.from(makeWorkbookFixture());
    const centralDirectoryOffset = workbook.indexOf(Buffer.from([0x50, 0x4b, 0x01, 0x02]));
    assert.ok(centralDirectoryOffset >= 0);
    workbook.writeUInt32LE(16 * 1024 * 1024 + 1, centralDirectoryOffset + 24);

    const extraction = await createStructuredDocumentTextExtraction(
      workbook,
      {
        fileName: "archive-bomb.xlsx",
        mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
      },
      4096
    );

    assert.equal(extraction?.quality, "unreadable");
    assert.equal(extraction?.parser, "input-safety-guard");
    assert.match(extraction?.notes?.[0] ?? "", /entry exceeds the extraction limit/i);
  });

  it("extracts compact key-value facts alongside Chinese customs detail rows", async () => {
    const service = createPlatformCoreToolService(
      process.cwd(),
      DEFAULT_PLATFORM_CORE_SERVICE_OPTIONS,
      { namespace: "platform-core-tools-customs-form-test" }
    );

    const excelRun = await service.run("agent.inspect_excel", {
      workbookName: "出口报关单-菲律宾.xlsx",
      text: [
        "[Sheet: 机器人]",
        "字段\t内容",
        "境内发货人\t上海微创医疗机器人（集团）股份有限公司",
        "成交方式\tEXW",
        "最终目的国（地区）\t菲律宾",
        "项号\t商品编号\t商品名称\t境内货源地\t征免",
        "1\t7326209000\t器械消毒盒\t上海浦东新区\t照章",
        "2\t7616999000\t附件消毒盒\t上海浦东新区\t照章"
      ].join("\n"),
      mode: "head",
      rowCount: 2,
      columns: ["商品编号", "商品名称", "境内货源地", "征免"]
    });

    const result = excelRun?.result as {
      keyValuePairs?: Array<{ key?: string; value?: unknown }>;
      sheets?: Array<{
        headers?: string[];
        keyValuePairs?: Array<{ key?: string; value?: unknown }>;
        rowWindow?: { rows?: Array<Record<string, unknown>> };
      }>;
    };

    assert.equal(result.keyValuePairs?.find((pair) => pair.key === "成交方式")?.value, "EXW");
    assert.equal(result.keyValuePairs?.find((pair) => pair.key === "最终目的国（地区）")?.value, "菲律宾");
    assert.deepEqual(result.sheets?.[0]?.headers, ["项号", "商品编号", "商品名称", "境内货源地", "征免"]);
    assert.equal(result.sheets?.[0]?.rowWindow?.rows?.[0]?.["商品名称"], "器械消毒盒");
    assert.equal(result.sheets?.[0]?.rowWindow?.rows?.[1]?.["境内货源地"], "上海浦东新区");
    assert.equal(result.sheets?.[0]?.keyValuePairs?.find((pair) => pair.key === "字段"), undefined);
  });

  it("backs Agent Studio visible project resource inventory with the project service", async () => {
    let observedProjectListAccess: PlatformProjectAccessOptions | undefined;
    const observedResourceQueries: Array<{
      access?: PlatformProjectAccessOptions & { limit?: number; projectIds?: readonly string[]; resourceType?: string; status?: string | null };
    }> = [];
    const observedFileQueries: Array<{ projectId: string; resourceId: string; access?: PlatformProjectAccessOptions & { limit?: number } }> = [];
    const projects = {
      listProjects: async (options?: { limit?: number; status?: string | null } & PlatformProjectAccessOptions) => {
        observedProjectListAccess = options;
        return {
          ok: true,
          kind: "platform_projects",
          generatedAt: "2026-06-19T00:00:00.000Z",
          total: 2,
          items: [{
            projectId: "project-one",
            name: "Project One",
            portfolio: "Core",
            icon: "folder",
            role: "member",
            status: "active",
            createdAt: "2026-06-19T00:00:00.000Z",
            createdBy: "operator-1",
            updatedAt: "2026-06-19T00:00:00.000Z",
            updatedBy: "operator-1",
            tags: [],
            members: []
          }, {
            projectId: "project-two",
            name: "Project Two",
            portfolio: "Core",
            icon: "folder",
            role: "member",
            status: "active",
            createdAt: "2026-06-19T00:00:00.000Z",
            createdBy: "operator-1",
            updatedAt: "2026-06-19T00:00:00.000Z",
            updatedBy: "operator-1",
            tags: [],
            members: []
          }],
          page: { limit: 100, nextCursor: null }};
      },
      searchResources: async (options?: { limit?: number; projectIds?: readonly string[]; resourceType?: string; status?: string | null } & PlatformProjectAccessOptions) => {
        observedResourceQueries.push({ access: options });
        const resources = (options?.projectIds ?? []).flatMap((projectId) => projectId === "project-one"
          ? [{
              projectId,
              resourceId: "resource-one",
              name: "Route aware agent",
              kind: "workspace",
              resourceType: "runtime-agent",
              section: "agentStudio",
              status: "active",
              icon: "robot",
              createdAt: "2026-06-19T00:00:00.000Z",
              createdBy: "operator-1",
              updatedAt: "2026-06-19T00:00:00.000Z",
              updatedBy: "operator-1",
              tags: ["runtime-agent"]
            }, {
              projectId,
              resourceId: "dataset-one",
              name: "Dataset One",
              kind: "workspace",
              resourceType: "upload-files",
              section: "analysis",
              status: "active",
              icon: "database",
              createdAt: "2026-06-19T00:00:00.000Z",
              createdBy: "operator-1",
              updatedAt: "2026-06-19T00:00:00.000Z",
              updatedBy: "operator-1",
              tags: ["upload-files"]
            }]
          : []);
        return {
          ok: true,
          kind: "platform_project_resources",
          generatedAt: "2026-06-19T00:00:00.000Z",
          total: resources.length,
          items: options?.resourceType
            ? resources.filter((resource) => resource.resourceType === options.resourceType)
            : resources,
          page: { limit: 100, nextCursor: null }};
      },
      listResources: async () => {
        throw new Error("account-scoped project resource tools must use batched projection search");
      },
      listResourceFiles: async (projectId: string, resourceId: string, options?: { limit?: number } & PlatformProjectAccessOptions) => {
        observedFileQueries.push({ projectId, resourceId, access: options });
        return {
    ok: true,
    kind: "platform_project_resource_files",
    generatedAt: "2026-06-19T00:00:00.000Z",
    total: 1,
    items: [{
            projectId,
            resourceId,
            fileId: "route-agent-doc",
            fileName: "route-agent-doc.md",
            mimeType: "text/markdown",
            sizeBytes: 512,
            sha256: "sha-route-agent-doc",
            createdAt: "2026-06-19T00:00:00.000Z",
            createdBy: "operator-1"
        }],
    page: { limit: options?.limit ?? 100, nextCursor: null }
};
      }
    } as Partial<PlatformProjectService> as PlatformProjectService;
    const service = createPlatformCoreToolService(
      process.cwd(),
      DEFAULT_PLATFORM_CORE_SERVICE_OPTIONS,
      { namespace: "platform-core-tools-test-project-resource-list" },
      undefined,
      { projects: () => projects }
    );

    const run = await service.run("agent.list_project_resources", {
      scope: "account",
      filterResourceType: "runtime-agent",
      includeFiles: true,
      projectLimit: 2,
      resourceLimit: 5,
      fileLimit: 2,
      credentialActor: {
        userId: "operator-1",
        organizationId: "org-route",
        spaceId: "space-route",
        teamIds: ["ops-team", "planning-team"]
      }
    });
    const result = run?.result as {
      ok?: boolean;
      scope?: string;
      projectCount?: number;
      resourceCount?: number;
      filePreviewCount?: number;
      projects?: Array<{ projectId?: string; resourceCount?: number; resources?: Array<{ resourceId?: string; files?: Array<{ fileId?: string }> }> }>;
    };

    assert.equal(run?.tool.name, "agent.list_project_resources");
    assert.equal(observedProjectListAccess?.actor, "operator-1");
    assert.equal(observedProjectListAccess?.organizationId, "org-route");
    assert.equal(observedProjectListAccess?.spaceId, "space-route");
    assert.deepEqual(observedProjectListAccess?.actorGroups, ["ops-team", "planning-team"]);
    assert.equal(observedResourceQueries.length, 1);
    assert.deepEqual(observedResourceQueries[0]?.access?.projectIds, ["project-one", "project-two"]);
    assert.equal(observedResourceQueries[0]?.access?.resourceType, "runtime-agent");
    assert.equal(observedResourceQueries[0]?.access?.status, null);
    assert.equal(observedFileQueries.length, 1);
    assert.equal(observedFileQueries[0]?.resourceId, "resource-one");
    assert.equal(result.ok, true);
    assert.equal(result.scope, "account");
    assert.equal(result.projectCount, 2);
    assert.equal(result.resourceCount, 1);
    assert.equal(result.filePreviewCount, 1);
    assert.equal(result.projects?.[0]?.resources?.[0]?.files?.[0]?.fileId, "route-agent-doc");
    assert.match(run?.call.resultSummary ?? "", /Listed 1 visible resource/);
  });

  it("does not fan out project resource inventory after projection search errors", async () => {
    let listResourcesCalls = 0;
    const projects = {
      listProjects: async () => ({
        ok: true,
        kind: "platform_projects",
        generatedAt: "2026-06-19T00:00:00.000Z",
        total: 2,
        items: [projectRecord("project-one", "Project One"), projectRecord("project-two", "Project Two")],
        page: { limit: 100, nextCursor: null }}),
      searchResources: async () => {
        throw new Error("project resource projection search failed");
      },
      listResources: async () => {
        listResourcesCalls += 1;
        throw new Error("projection search errors must not list project resources");
      }
    } as Partial<PlatformProjectService> as PlatformProjectService;
    const service = createPlatformCoreToolService(
      process.cwd(),
      DEFAULT_PLATFORM_CORE_SERVICE_OPTIONS,
      { namespace: "platform-core-tools-test-project-resource-projection-error" },
      undefined,
      { projects: () => projects }
    );

    const run = await service.run("agent.list_project_resources", {
      scope: "account",
      projectLimit: 2,
      resourceLimit: 5
    });
    const result = run?.result as { ok?: boolean; error?: string };

    assert.equal(run?.tool.name, "agent.list_project_resources");
    assert.equal(listResourcesCalls, 0);
    assert.equal(result.ok, false);
    assert.equal(result.error, "project resource projection search failed");
    assert.match(run?.call.resultSummary ?? "", /Project resource inventory failed/);
  });

  it("does not fan out project resource inventory when projection search is not attached", async () => {
    let listResourcesCalls = 0;
    const projects = {
      listProjects: async () => ({
        ok: true,
        kind: "platform_projects",
        generatedAt: "2026-06-19T00:00:00.000Z",
        total: 2,
        items: [projectRecord("project-one", "Project One"), projectRecord("project-two", "Project Two")],
        page: { limit: 100, nextCursor: null }}),
      listResources: async () => {
        listResourcesCalls += 1;
        throw new Error("missing projection search must not list project resources");
      }
    } as Partial<PlatformProjectService> as PlatformProjectService;
    const service = createPlatformCoreToolService(
      process.cwd(),
      DEFAULT_PLATFORM_CORE_SERVICE_OPTIONS,
      { namespace: "platform-core-tools-test-project-resource-missing-projection" },
      undefined,
      { projects: () => projects }
    );

    const run = await service.run("agent.list_project_resources", {
      scope: "account",
      projectLimit: 2,
      resourceLimit: 5
    });
    const result = run?.result as { ok?: boolean; notes?: string[]; projectCount?: number; resourceCount?: number };

    assert.equal(run?.tool.name, "agent.list_project_resources");
    assert.equal(listResourcesCalls, 0);
    assert.equal(result.ok, true);
    assert.equal(result.projectCount, 2);
    assert.equal(result.resourceCount, 0);
    assert.ok(result.notes?.some((note) => note.includes("project-resource projection search is not attached")));
  });

  it("backs Agent Studio agent catalog with visible project-scoped agent reads", async () => {
    let observedProjectListAccess: PlatformProjectAccessOptions | undefined;
    const observedAgentListCalls: Array<{ limit: number; filters?: Record<string, unknown> }> = [];
    const projects = {
      listProjects: async (options?: { limit?: number; status?: string | null } & PlatformProjectAccessOptions) => {
        observedProjectListAccess = options;
        return {
          ok: true,
          kind: "platform_projects",
          generatedAt: "2026-06-19T00:00:00.000Z",
          total: 2,
          items: [{
            projectId: "project-one",
            name: "Project One",
            portfolio: "Core",
            icon: "folder",
            role: "member",
            status: "active",
            createdAt: "2026-06-19T00:00:00.000Z",
            createdBy: "operator-1",
            updatedAt: "2026-06-19T00:00:00.000Z",
            updatedBy: "operator-1",
            tags: [],
            members: []
          }, {
            projectId: "project-two",
            name: "Project Two",
            portfolio: "Core",
            icon: "folder",
            role: "member",
            status: "active",
            createdAt: "2026-06-19T00:00:00.000Z",
            createdBy: "operator-1",
            updatedAt: "2026-06-19T00:00:00.000Z",
            updatedBy: "operator-1",
            tags: [],
            members: []
          }],
          page: { limit: 100, nextCursor: null }};
      }
    } as Partial<PlatformProjectService> as PlatformProjectService;
    const agentDraft = (projectId: string, agentId: string, status: "draft" | "published", updatedAt: string): PlatformAgentDraftRecord => ({
      agentId,
      name: projectId === "project-one" ? "Published Ops Agent" : "Draft Supply Agent",
      description: "Visible account agent.",
      agentType: "standard",
      status,
      projectId,
      resourceId: agentId,
      resourceType: "runtime-agent",
      projectBinding: {
        projectId,
        resourceId: agentId,
        resourceType: "runtime-agent"
      },
      locationPath: `/agents/${agentId}`,
      createdAt: "2026-06-18T00:00:00.000Z",
      createdBy: "operator-1",
      updatedAt,
      updatedBy: "operator-1",
      version: status === "published" ? 2 : 1,
      model: "gpt-ops",
      temperature: 0.2,
      instructions: "Help operators.",
      variables: [],
      toolNames: ["agent.search_platform_context", "agent.list_agents"],
      toolBindings: [{ toolName: "agent.search_platform_context" }],
      objectSetIds: [],
      governance: {
        citationsRequired: true,
        approvalRequiredForWrites: true,
        feedbackEnabled: true
      },
      publishSettings: {
        function: { enabled: status === "published" },
        knowledgeSources: status === "published"
          ? [{
              sourceType: "notepad",
              sourceId: "ops-notepad",
              title: "Ops notepad",
              projectId,
              resourceId: agentId,
              resourceType: "runtime-agent"
            }]
          : []
      },
      ...(status === "published" ? {
        publishedAt: "2026-06-19T00:00:00.000Z",
        publishedBy: "operator-1"
      } : {})
    });
    const agents = {
      list: async (limit: number, filters?: Record<string, unknown>) => {
        observedAgentListCalls.push({ limit, filters });
        const projectId = String(filters?.projectId ?? "project-one");
        const rows = projectId === "project-two"
          ? [agentDraft("project-two", "agent-two", "draft", "2026-06-18T12:00:00.000Z")]
          : [agentDraft("project-one", "agent-one", "published", "2026-06-19T00:00:00.000Z")];
        return {
          ok: true,
          kind: "agent_registry",
          generatedAt: "2026-06-19T00:00:00.000Z",
          total: rows.length,
          projectId,
          items: rows.slice(0, limit),
          page: { limit, nextCursor: null }
        };
      }
    } as unknown as PlatformAgentStudioService;
    const service = createPlatformCoreToolService(
      process.cwd(),
      DEFAULT_PLATFORM_CORE_SERVICE_OPTIONS,
      { namespace: "platform-core-tools-test-agent-catalog" },
      undefined,
      { agents: () => agents, projects: () => projects }
    );

    const run = await service.run("agent.list_agents", {
      scope: "account",
      projectLimit: 2,
      limit: 5,
      credentialActor: {
        userId: "operator-1",
        organizationId: "org-route",
        spaceId: "space-route",
        teamIds: ["ops-team"]
      }
    });
    const result = run?.result as {
      ok?: boolean;
      scope?: string;
      projectIds?: string[];
      agentCount?: number;
      publishedCount?: number;
      draftCount?: number;
      agents?: Array<{ agentId?: string; status?: string; knowledgeSourceCount?: number }>;
    };

    assert.equal(run?.tool.name, "agent.list_agents");
    assert.equal(observedProjectListAccess?.actor, "operator-1");
    assert.equal(observedProjectListAccess?.organizationId, "org-route");
    assert.equal(observedProjectListAccess?.spaceId, "space-route");
    assert.deepEqual(observedProjectListAccess?.actorGroups, ["ops-team"]);
    assert.deepEqual(observedAgentListCalls.map((call) => call.filters), [
      {
        actor: "operator-1",
        actorGroups: ["ops-team"],
        organizationId: "org-route",
        projectId: "project-one",
        spaceId: "space-route"
      },
      {
        actor: "operator-1",
        actorGroups: ["ops-team"],
        organizationId: "org-route",
        projectId: "project-two",
        spaceId: "space-route"
      }
    ]);
    assert.equal(result.ok, true);
    assert.equal(result.scope, "account");
    assert.deepEqual(result.projectIds, ["project-one", "project-two"]);
    assert.equal(result.agentCount, 2);
    assert.equal(result.publishedCount, 1);
    assert.equal(result.draftCount, 1);
    assert.deepEqual(result.agents?.map((agent) => [agent.agentId, agent.status, agent.knowledgeSourceCount]), [
      ["agent-one", "published", 1],
      ["agent-two", "draft", 0]
    ]);
    assert.match(run?.call.resultSummary ?? "", /Listed 2 visible Agent Studio agent/);
  });

  it("backs Agent Studio application discovery with the application registry", async () => {
    let observedProjectListAccess: PlatformProjectAccessOptions | undefined;
    const observedApplicationListOptions: Array<Parameters<PlatformApplicationRegistryService["list"]>[0]> = [];
    const projects = {
      listProjects: async (options?: { limit?: number; status?: string | null } & PlatformProjectAccessOptions) => {
        observedProjectListAccess = options;
        return {
          ok: true,
          kind: "platform_projects",
          generatedAt: "2026-06-19T00:00:00.000Z",
          total: 2,
          items: [projectRecord("project-one", "Project One"), projectRecord("project-two", "Project Two")],
          page: { limit: 100, nextCursor: null }};
      }
    } as Partial<PlatformProjectService> as PlatformProjectService;
    const applications = {
      list: async (options) => {
        observedApplicationListOptions.push(options);
        return applicationRegistryResponse(String(options?.projectId ?? "project-one"));
      }
    } satisfies Pick<PlatformApplicationRegistryService, "list">;
    const service = createPlatformCoreToolService(
      process.cwd(),
      DEFAULT_PLATFORM_CORE_SERVICE_OPTIONS,
      { namespace: "platform-core-tools-test-application-catalog" },
      undefined,
      { applications: () => applications, projects: () => projects }
    );

    const run = await service.run("agent.list_applications", {
      scope: "account",
      projectLimit: 2,
      limit: 5,
      credentialActor: {
        userId: "operator-1",
        organizationId: "org-route",
        spaceId: "space-route",
        teamIds: ["ops-team"]
      }
    });
    const result = run?.result as {
      ok?: boolean;
      kind?: string;
      scope?: string;
      projectIds?: string[];
      applicationCount?: number;
      summary?: {
        workshop?: number;
        agents?: number;
        objectTypes?: number;
        tools?: number;
        variables?: number;
        widgets?: number;
      };
      provenance?: { producers?: string[]; diagnostics?: string[] };
      applications?: Array<{
        applicationId?: string;
        producer?: string;
        projectId?: string;
        references?: { tools?: string[] };
        counts?: { variables?: number; widgets?: number };
      }>;
    };

    assert.equal(run?.tool.name, "agent.list_applications");
    assert.equal(observedProjectListAccess?.actor, "operator-1");
    assert.equal(observedProjectListAccess?.organizationId, "org-route");
    assert.equal(observedProjectListAccess?.spaceId, "space-route");
    assert.deepEqual(observedProjectListAccess?.actorGroups, ["ops-team"]);
    assert.deepEqual(observedApplicationListOptions, [
      { limit: 5, organizationId: "org-route", projectId: "project-one", spaceId: "space-route" },
      { limit: 5, organizationId: "org-route", projectId: "project-two", spaceId: "space-route" }
    ]);
    assert.equal(result.ok, true);
    assert.equal(result.kind, "application_catalog");
    assert.equal(result.scope, "account");
    assert.deepEqual(result.projectIds, ["project-one", "project-two"]);
    assert.equal(result.applicationCount, 4);
    assert.equal(result.summary?.workshop, 2);
    assert.equal(result.summary?.agents, 2);
    assert.equal(result.summary?.objectTypes, 1);
    assert.equal(result.summary?.tools, 1);
    assert.equal(result.summary?.variables, 6);
    assert.equal(result.summary?.widgets, 4);
    assert.deepEqual(result.provenance?.producers, ["workshop", "agent"]);
    assert.deepEqual(result.provenance?.diagnostics, [
      "project-one app registry diagnostic",
      "project-two app registry diagnostic"
    ]);
    assert.deepEqual(result.applications?.map((app) => [app.applicationId, app.producer, app.projectId]), [
      ["agent:project-two-agent", "agent", "project-two"],
      ["workshop:project-two-ops", "workshop", "project-two"],
      ["agent:project-one-agent", "agent", "project-one"],
      ["workshop:project-one-ops", "workshop", "project-one"]
    ]);
    assert.match(run?.call.resultSummary ?? "", /Listed 4 visible platform application/);
  });

  it("backs Agent Studio Workshop discovery with drafts, published apps, widgets, and share state", async () => {
    let observedProjectListAccess: PlatformProjectAccessOptions | undefined;
    const observedDraftOptions: Array<Parameters<PlatformWorkshopService["listDrafts"]>[0]> = [];
    const observedPublishedOptions: Array<Parameters<PlatformWorkshopService["listPublishedApps"]>[0]> = [];
    const projects = {
      listProjects: async (options?: { limit?: number; status?: string | null } & PlatformProjectAccessOptions) => {
        observedProjectListAccess = options;
        return {
          ok: true,
          kind: "platform_projects",
          generatedAt: "2026-06-19T00:00:00.000Z",
          total: 2,
          items: [projectRecord("project-one", "Project One"), projectRecord("project-two", "Project Two")],
          page: { limit: 100, nextCursor: null }};
      }
    } as Partial<PlatformProjectService> as PlatformProjectService;
    const workshop = {
      listDrafts: async (options) => {
        observedDraftOptions.push(options);
        return [workshopDraftRecord(String(options?.projectId ?? "project-one"))];
      },
      listPublishedApps: async (options) => {
        observedPublishedOptions.push(options);
        return [workshopPublishedRecord(String(options?.projectId ?? "project-one"))];
      }
    } satisfies Pick<PlatformWorkshopService, "listDrafts" | "listPublishedApps">;
    const service = createPlatformCoreToolService(
      process.cwd(),
      DEFAULT_PLATFORM_CORE_SERVICE_OPTIONS,
      { namespace: "platform-core-tools-test-workshop-catalog" },
      undefined,
      { projects: () => projects, workshop: () => workshop }
    );

    const run = await service.run("agent.list_workshop", {
      scope: "account",
      projectLimit: 2,
      limit: 10,
      credentialActor: {
        userId: "operator-1",
        organizationId: "org-route",
        spaceId: "space-route",
        teamIds: ["ops-team"]
      }
    });
    const result = run?.result as {
      ok?: boolean;
      kind?: string;
      scope?: string;
      projectIds?: string[];
      draftCount?: number;
      publishedCount?: number;
      appCount?: number;
      widgetCount?: number;
      objectVariableCount?: number;
      dataSourceCount?: number;
      actionCount?: number;
      savedObjectSetCount?: number;
      validationErrorCount?: number;
      validationWarningCount?: number;
      widgetKinds?: Record<string, number>;
      drafts?: Array<{ draftId?: string; projectId?: string; version?: number; widgetCount?: number; actionIds?: string[] }>;
      published?: Array<{
        appId?: string;
        projectId?: string;
        version?: number;
        sharePolicy?: { mode?: string; memberCount?: number };
        auditEventCount?: number;
        versionHistoryCount?: number;
      }>;
    };

    assert.equal(run?.tool.name, "agent.list_workshop");
    assert.equal(observedProjectListAccess?.actor, "operator-1");
    assert.equal(observedProjectListAccess?.organizationId, "org-route");
    assert.equal(observedProjectListAccess?.spaceId, "space-route");
    assert.deepEqual(observedProjectListAccess?.actorGroups, ["ops-team"]);
    assert.deepEqual(observedDraftOptions, [
      { actor: "operator-1", actorGroups: ["ops-team"], organizationId: "org-route", spaceId: "space-route", projectId: "project-one" },
      { actor: "operator-1", actorGroups: ["ops-team"], organizationId: "org-route", spaceId: "space-route", projectId: "project-two" }
    ]);
    assert.deepEqual(observedPublishedOptions, observedDraftOptions);
    assert.equal(result.ok, true);
    assert.equal(result.kind, "workshop_catalog");
    assert.equal(result.scope, "account");
    assert.deepEqual(result.projectIds, ["project-one", "project-two"]);
    assert.equal(result.draftCount, 2);
    assert.equal(result.publishedCount, 2);
    assert.equal(result.appCount, 4);
    assert.equal(result.widgetCount, 8);
    assert.equal(result.objectVariableCount, 4);
    assert.equal(result.dataSourceCount, 0);
    assert.equal(result.actionCount, 2);
    assert.equal(result.savedObjectSetCount, 2);
    assert.equal(result.validationErrorCount, 0);
    assert.equal(result.validationWarningCount, 0);
    assert.deepEqual(result.widgetKinds, { objectTable: 4, actionForm: 4 });
    assert.deepEqual(result.drafts?.map((draft) => [draft.draftId, draft.projectId, draft.version, draft.widgetCount, draft.actionIds]), [
      ["project-two-workshop-draft", "project-two", 4, 2, ["project-two-action"]],
      ["project-one-workshop-draft", "project-one", 3, 2, ["project-one-action"]]
    ]);
    assert.deepEqual(result.published?.map((app) => [app.appId, app.projectId, app.version, app.sharePolicy?.mode, app.sharePolicy?.memberCount, app.auditEventCount, app.versionHistoryCount]), [
      ["project-two-ops-workshop", "project-two", 7, "project_members", 0, 1, 1],
      ["project-one-ops-workshop", "project-one", 6, "project_members", 0, 1, 1]
    ]);
    assert.match(run?.call.resultSummary ?? "", /Listed 2 Workshop draft/);
  });

  it("backs Agent Studio Analysis workspace discovery with object, relationship, scenario, and ObjectSet metrics", async () => {
    let observedProjectListAccess: PlatformProjectAccessOptions | undefined;
    const observedAnalysisOptions: Array<Parameters<PlatformAnalysisService["workspace"]>[0]> = [];
    const projects = {
      listProjects: async (options?: { limit?: number; status?: string | null } & PlatformProjectAccessOptions) => {
        observedProjectListAccess = options;
        return {
          ok: true,
          kind: "platform_projects",
          generatedAt: "2026-06-19T00:00:00.000Z",
          total: 2,
          items: [projectRecord("project-one", "Project One"), projectRecord("project-two", "Project Two")],
          page: { limit: 100, nextCursor: null }};
      }
    } as Partial<PlatformProjectService> as PlatformProjectService;
    const analysis = {
      workspace: async (options) => {
        observedAnalysisOptions.push(options);
        return analysisWorkspaceResponse(String(options?.projectId ?? "project-one"));
      }
    } satisfies Pick<PlatformAnalysisService, "workspace">;
    const service = createPlatformCoreToolService(
      process.cwd(),
      DEFAULT_PLATFORM_CORE_SERVICE_OPTIONS,
      { namespace: "platform-core-tools-test-analysis-catalog" },
      undefined,
      { analysis: () => analysis, projects: () => projects }
    );

    const run = await service.run("agent.list_analysis", verifiedAgentToolInput({
      scope: "account",
      projectLimit: 2,
      limit: 5,
      objectSetLimit: 25,
      credentialActor: {
        userId: "operator-1",
        organizationId: "org-route",
        spaceId: "space-route",
        teamIds: ["ops-team"]
      }
    }));
    const result = run?.result as {
      ok?: boolean;
      kind?: string;
      scope?: string;
      projectIds?: string[];
      workspaceCount?: number;
      objectMetricCount?: number;
      relationshipMetricCount?: number;
      scenarioMetricCount?: number;
      savedObjectSetCount?: number;
      totalSamples?: number;
      summary?: {
        objectTypes?: number;
        links?: number;
        scenarios?: number;
        savedObjectSets?: number;
        warnings?: number;
      };
      objects?: Array<{ objectTypeId?: string; projectId?: string; sampleCount?: number; objectSet?: { savedObjectSetId?: string } }>;
      relationships?: Array<{ linkTypeId?: string; projectId?: string; implemented?: boolean }>;
      scenarios?: Array<{ scenarioId?: string; projectId?: string; writeCapable?: boolean; actionTypeIds?: string[] }>;
      warnings?: string[];
    };

    assert.equal(run?.tool.name, "agent.list_analysis");
    assert.equal(observedProjectListAccess?.actor, "operator-1");
    assert.equal(observedProjectListAccess?.organizationId, "org-route");
    assert.equal(observedProjectListAccess?.spaceId, "space-route");
    assert.deepEqual(observedProjectListAccess?.actorGroups, ["ops-team"]);
    assert.deepEqual(observedAnalysisOptions, [
      {
        locale: "en-US",
        mode: "read",
        objectSetLimit: 25,
        organizationId: "org-route",
        persistObjectSets: false,
        principal: {
          displayName: "operator-1",
          groups: ["ops-team"],
          id: "operator-1",
          permissions: [],
          roles: [],
          source: "verified_session"
        },
        projectId: "project-one",
        scope: "project",
        spaceId: "space-route"
      },
      {
        locale: "en-US",
        mode: "read",
        objectSetLimit: 25,
        organizationId: "org-route",
        persistObjectSets: false,
        principal: {
          displayName: "operator-1",
          groups: ["ops-team"],
          id: "operator-1",
          permissions: [],
          roles: [],
          source: "verified_session"
        },
        projectId: "project-two",
        scope: "project",
        spaceId: "space-route"
      }
    ]);
    assert.equal(result.ok, true);
    assert.equal(result.kind, "analysis_catalog");
    assert.equal(result.scope, "account");
    assert.deepEqual(result.projectIds, ["project-one", "project-two"]);
    assert.equal(result.workspaceCount, 2);
    assert.equal(result.objectMetricCount, 4);
    assert.equal(result.relationshipMetricCount, 2);
    assert.equal(result.scenarioMetricCount, 2);
    assert.equal(result.savedObjectSetCount, 2);
    assert.equal(result.totalSamples, 130);
    assert.equal(result.summary?.objectTypes, 4);
    assert.equal(result.summary?.links, 2);
    assert.equal(result.summary?.scenarios, 2);
    assert.equal(result.summary?.warnings, 2);
    assert.deepEqual(result.objects?.map((object) => [object.objectTypeId, object.projectId, object.sampleCount, object.objectSet?.savedObjectSetId]), [
      ["Supplier", "project-one", 42, "analysis-object-set:project-one:Supplier"],
      ["Supplier", "project-two", 42, "analysis-object-set:project-two:Supplier"],
      ["Part", "project-one", 23, undefined],
      ["Part", "project-two", 23, undefined]
    ]);
    assert.deepEqual(result.relationships?.map((relationship) => [relationship.linkTypeId, relationship.projectId, relationship.implemented]), [
      ["supplier_supplies_part", "project-one", true],
      ["supplier_supplies_part", "project-two", true]
    ]);
    assert.deepEqual(result.scenarios?.map((scenario) => [scenario.scenarioId, scenario.projectId, scenario.writeCapable, scenario.actionTypeIds]), [
      ["scenario.project-one.supplier-risk", "project-one", true, ["route.action.update-supplier-risk"]],
      ["scenario.project-two.supplier-risk", "project-two", true, ["route.action.update-supplier-risk"]]
    ]);
    assert.deepEqual(result.warnings, [
      "project-one analysis warning",
      "project-two analysis warning"
    ]);
    assert.match(run?.call.resultSummary ?? "", /Listed 2 Analysis workspace/);
  });

  it("backs Agent Studio SQL Studio workspace discovery with tables, worksheets, builds, and lineage", async () => {
    let observedProjectListAccess: PlatformProjectAccessOptions | undefined;
    const observedSqlStudioOptions: Array<Parameters<PlatformSqlStudioService["workspace"]>[0]> = [];
    const projects = {
      listProjects: async (options?: { limit?: number; status?: string | null } & PlatformProjectAccessOptions) => {
        observedProjectListAccess = options;
        return {
          ok: true,
          kind: "platform_projects",
          generatedAt: "2026-06-19T00:00:00.000Z",
          total: 2,
          items: [projectRecord("project-one", "Project One"), projectRecord("project-two", "Project Two")],
          page: { limit: 100, nextCursor: null }};
      }
    } as Partial<PlatformProjectService> as PlatformProjectService;
    const sqlStudio = {
      workspace: async (options) => {
        observedSqlStudioOptions.push(options);
        return sqlStudioWorkspaceResponse(String(options?.projectId ?? "project-one"));
      }
    } satisfies Pick<PlatformSqlStudioService, "workspace">;
    const service = createPlatformCoreToolService(
      process.cwd(),
      DEFAULT_PLATFORM_CORE_SERVICE_OPTIONS,
      { namespace: "platform-core-tools-test-sql-studio-catalog" },
      undefined,
      { projects: () => projects, sqlStudio: () => sqlStudio }
    );

    const run = await service.run("agent.list_sql_studio", {
      scope: "account",
      projectLimit: 2,
      limit: 5,
      includeSampleRows: true,
      sampleRowLimit: 1,
      credentialActor: {
        userId: "operator-1",
        organizationId: "org-route",
        spaceId: "space-route",
        teamIds: ["ops-team"]
      }
    });
    const result = run?.result as {
      ok?: boolean;
      kind?: string;
      scope?: string;
      projectIds?: string[];
      workspaceCount?: number;
      tableCount?: number;
      rawTableCount?: number;
      analyticsTableCount?: number;
      worksheetCount?: number;
      historyCount?: number;
      buildCount?: number;
      lineageNodeCount?: number;
      lineageEdgeCount?: number;
      tables?: Array<{ tableId?: string; projectId?: string; folder?: string; rowCount?: number; sampleRows?: unknown[] }>;
      worksheets?: Array<{ worksheetId?: string; projectId?: string; sqlPreview?: string }>;
      history?: Array<{ historyId?: string; resultTableId?: string }>;
      builds?: Array<{ buildId?: string; datasetId?: string }>;
      lineage?: { edges?: Array<{ id?: string; from?: string; to?: string }> };
    };

    assert.equal(run?.tool.name, "agent.list_sql_studio");
    assert.equal(observedProjectListAccess?.actor, "operator-1");
    assert.equal(observedProjectListAccess?.organizationId, "org-route");
    assert.equal(observedProjectListAccess?.spaceId, "space-route");
    assert.deepEqual(observedProjectListAccess?.actorGroups, ["ops-team"]);
    assert.deepEqual(observedSqlStudioOptions, [
      { actor: "operator-1", actorGroups: ["ops-team"], organizationId: "org-route", spaceId: "space-route", projectId: "project-one" },
      { actor: "operator-1", actorGroups: ["ops-team"], organizationId: "org-route", spaceId: "space-route", projectId: "project-two" }
    ]);
    assert.equal(result.ok, true);
    assert.equal(result.kind, "sql_studio_catalog");
    assert.equal(result.scope, "account");
    assert.deepEqual(result.projectIds, ["project-one", "project-two"]);
    assert.equal(result.workspaceCount, 2);
    assert.equal(result.tableCount, 4);
    assert.equal(result.rawTableCount, 2);
    assert.equal(result.analyticsTableCount, 2);
    assert.equal(result.worksheetCount, 2);
    assert.equal(result.historyCount, 2);
    assert.equal(result.buildCount, 2);
    assert.equal(result.lineageNodeCount, 4);
    assert.equal(result.lineageEdgeCount, 2);
    assert.deepEqual(result.tables?.map((table) => [table.tableId, table.projectId, table.folder, table.rowCount, table.sampleRows?.length]), [
      ["project-one-monthly_visits_summary", "project-one", "analytics_tables", 24, 1],
      ["project-two-monthly_visits_summary", "project-two", "analytics_tables", 24, 1],
      ["project-one-service_visits", "project-one", "raw_data", 1000, 1],
      ["project-two-service_visits", "project-two", "raw_data", 1000, 1]
    ]);
    assert.deepEqual(result.worksheets?.map((worksheet) => [worksheet.worksheetId, worksheet.projectId, worksheet.sqlPreview?.includes("CREATE OR REPLACE TABLE")]), [
      ["project-one-worksheet-monthly-visits", "project-one", true],
      ["project-two-worksheet-monthly-visits", "project-two", true]
    ]);
    assert.deepEqual(result.history?.map((history) => [history.historyId, history.resultTableId]), [
      ["project-one-history-1", "project-one-monthly_visits_summary"],
      ["project-two-history-1", "project-two-monthly_visits_summary"]
    ]);
    assert.deepEqual(result.builds?.map((build) => [build.buildId, build.datasetId]), [
      ["project-one-build-monthly-visits", "project-one-monthly_visits_summary"],
      ["project-two-build-monthly-visits", "project-two-monthly_visits_summary"]
    ]);
    assert.deepEqual(result.lineage?.edges?.map((edge) => [edge.id, edge.from, edge.to]), [
      ["project-one-service-visits-to-monthly", "project-one-service_visits", "project-one-monthly_visits_summary"],
      ["project-two-service-visits-to-monthly", "project-two-service_visits", "project-two-monthly_visits_summary"]
    ]);
    assert.match(run?.call.resultSummary ?? "", /Listed 2 SQL Studio workspace/);
  });

  it("backs Agent Studio Model Studio workspace discovery with models, versions, training jobs, and runtime state", async () => {
    let observedProjectListAccess: PlatformProjectAccessOptions | undefined;
    const observedModelStudioOptions: Array<Parameters<PlatformModelStudioService["workspace"]>[0]> = [];
    const projects = {
      listProjects: async (options?: { limit?: number; status?: string | null } & PlatformProjectAccessOptions) => {
        observedProjectListAccess = options;
        return {
          ok: true,
          kind: "platform_projects",
          generatedAt: "2026-06-19T00:00:00.000Z",
          total: 2,
          items: [projectRecord("project-one", "Project One"), projectRecord("project-two", "Project Two")],
          page: { limit: 100, nextCursor: null }};
      }
    } as Partial<PlatformProjectService> as PlatformProjectService;
    const modelStudio = {
      workspace: async (options) => {
        observedModelStudioOptions.push(options);
        return modelStudioWorkspaceResponse(String(options?.projectId ?? "project-one"));
      }
    } satisfies Pick<PlatformModelStudioService, "workspace">;
    const service = createPlatformCoreToolService(
      process.cwd(),
      DEFAULT_PLATFORM_CORE_SERVICE_OPTIONS,
      { namespace: "platform-core-tools-test-model-studio-catalog" },
      undefined,
      { projects: () => projects, modelStudio: () => modelStudio }
    );

    const run = await service.run("agent.list_model_studio", {
      scope: "account",
      projectLimit: 2,
      limit: 5,
      credentialActor: {
        userId: "operator-1",
        organizationId: "org-route",
        spaceId: "space-route",
        teamIds: ["ops-team"]
      }
    });
    const result = run?.result as {
      ok?: boolean;
      kind?: string;
      scope?: string;
      projectIds?: string[];
      workspaceCount?: number;
      modelCount?: number;
      publishedModelCount?: number;
      versionCount?: number;
      trainingJobCount?: number;
      runningJobCount?: number;
      failedJobCount?: number;
      runtimeStatusCounts?: Record<string, number>;
      models?: Array<{ modelId?: string; projectId?: string; latestVersionId?: string; consumerCount?: number }>;
      versions?: Array<{ versionId?: string; modelId?: string; projectId?: string; framework?: string }>;
      trainingJobs?: Array<{ jobId?: string; projectId?: string; status?: string; inputDataset?: { datasetId?: string }; outputModelId?: string }>;
      nextActions?: string[];
    };

    assert.equal(run?.tool.name, "agent.list_model_studio");
    assert.equal(observedProjectListAccess?.actor, "operator-1");
    assert.equal(observedProjectListAccess?.organizationId, "org-route");
    assert.equal(observedProjectListAccess?.spaceId, "space-route");
    assert.deepEqual(observedProjectListAccess?.actorGroups, ["ops-team"]);
    assert.deepEqual(observedModelStudioOptions, [
      { actor: "operator-1", actorGroups: ["ops-team"], organizationId: "org-route", spaceId: "space-route", projectId: "project-one" },
      { actor: "operator-1", actorGroups: ["ops-team"], organizationId: "org-route", spaceId: "space-route", projectId: "project-two" }
    ]);
    assert.equal(result.ok, true);
    assert.equal(result.kind, "model_studio_catalog");
    assert.equal(result.scope, "account");
    assert.deepEqual(result.projectIds, ["project-one", "project-two"]);
    assert.equal(result.workspaceCount, 2);
    assert.equal(result.modelCount, 2);
    assert.equal(result.publishedModelCount, 2);
    assert.equal(result.versionCount, 2);
    assert.equal(result.trainingJobCount, 2);
    assert.equal(result.runningJobCount, 0);
    assert.equal(result.failedJobCount, 0);
    assert.deepEqual(result.runtimeStatusCounts, { configured: 2 });
    assert.deepEqual(result.models?.map((model) => [model.modelId, model.projectId, model.latestVersionId, model.consumerCount]), [
      ["project-two-demand-forecast", "project-two", "project-two-demand-forecast-v1", 2],
      ["project-one-demand-forecast", "project-one", "project-one-demand-forecast-v1", 2]
    ]);
    assert.deepEqual(result.versions?.map((version) => [version.versionId, version.modelId, version.projectId, version.framework]), [
      ["project-two-demand-forecast-v1", "project-two-demand-forecast", "project-two", "xgboost"],
      ["project-one-demand-forecast-v1", "project-one-demand-forecast", "project-one", "xgboost"]
    ]);
    assert.deepEqual(result.trainingJobs?.map((job) => [job.jobId, job.projectId, job.status, job.inputDataset?.datasetId, job.outputModelId]), [
      ["project-two-training-demand-forecast", "project-two", "succeeded", "project-two-demand-training", "project-two-demand-forecast"],
      ["project-one-training-demand-forecast", "project-one", "succeeded", "project-one-demand-training", "project-one-demand-forecast"]
    ]);
    assert.deepEqual(result.nextActions, [
      "project-one: monitor model drift",
      "project-two: monitor model drift"
    ]);
    assert.match(run?.call.resultSummary ?? "", /Listed 2 Model Studio workspace/);
  });

  it("backs Agent Studio model resource discovery with the model resource registry", async () => {
    let registryCalls = 0;
    let observedTenant: unknown;
    const modelResources = {
      registry: async (tenant) => {
        registryCalls += 1;
        observedTenant = tenant;
        return modelResourceRegistry();
      }
    } satisfies Pick<PlatformModelResourceRegistryService, "registry">;
    const service = createPlatformCoreToolService(
      process.cwd(),
      DEFAULT_PLATFORM_CORE_SERVICE_OPTIONS,
      { namespace: "platform-core-tools-test-model-resources" },
      undefined,
      { modelResources: () => modelResources }
    );

    const run = await service.run("agent.list_model_resources", {
      kind: "all",
      includeEndpoints: true,
      includeVectorIndexes: true,
      limit: 10,
      organizationId: "org-tools",
      spaceId: "space-tools",
      credentialActor: {
        userId: "tool-user",
        teamIds: ["tool-team"]
      }
    });
    const result = run?.result as {
      ok?: boolean;
      kind?: string;
      scope?: string;
      summary?: {
        assets?: number;
        endpoints?: number;
        bindings?: number;
        vectorIndexes?: number;
        objectProjectionRecords?: number;
        chatModels?: number;
        embeddingModels?: number;
        enabledModels?: number;
        defaultBindings?: number;
      };
      assets?: Array<{ assetId?: string; kind?: string; endpointIds?: string[]; bindingIds?: string[]; vectorIndexIds?: string[] }>;
      endpoints?: Array<{ endpointId?: string; authMode?: string; credentialRefCount?: number }>;
      bindings?: Array<{ bindingId?: string; capability?: string; default?: boolean; assetId?: string }>;
      vectorIndexes?: Array<{ indexId?: string; embeddingAssetId?: string; collectionName?: string; dimension?: number }>;
    };

    assert.equal(registryCalls, 1);
    assert.deepEqual(observedTenant, {
      actor: "tool-user",
      organizationId: "org-tools",
      spaceId: "space-tools",
      actorGroups: ["tool-team"]
    });
    assert.equal(run?.tool.name, "agent.list_model_resources");
    assert.equal(result.ok, true);
    assert.equal(result.kind, "model_resource_catalog");
    assert.equal(result.scope, "platform");
    assert.equal(result.summary?.assets, 2);
    assert.equal(result.summary?.endpoints, 2);
    assert.equal(result.summary?.bindings, 2);
    assert.equal(result.summary?.vectorIndexes, 1);
    assert.equal(result.summary?.objectProjectionRecords, 7);
    assert.equal(result.summary?.chatModels, 1);
    assert.equal(result.summary?.embeddingModels, 1);
    assert.equal(result.summary?.enabledModels, 2);
    assert.equal(result.summary?.defaultBindings, 2);
    assert.deepEqual(result.assets?.map((asset) => [asset.assetId, asset.kind, asset.endpointIds, asset.bindingIds, asset.vectorIndexIds]), [
      ["gpt-route", "chat", ["gpt-route:primary"], ["aip_logic_chat:platform-default"], []],
      ["embed-route", "embedding", ["embed-route:primary"], ["semantic_embedding:platform-default"], ["vector-index:embed-route:default"]]
    ]);
    assert.deepEqual(result.endpoints?.map((endpoint) => [endpoint.endpointId, endpoint.authMode, endpoint.credentialRefCount]), [
      ["gpt-route:primary", "bearer_secret_ref", 1],
      ["embed-route:primary", "none", 0]
    ]);
    assert.deepEqual(result.bindings?.map((binding) => [binding.bindingId, binding.capability, binding.default, binding.assetId]), [
      ["aip_logic_chat:platform-default", "aip_logic_chat", true, "gpt-route"],
      ["semantic_embedding:platform-default", "semantic_embedding", true, "embed-route"]
    ]);
    assert.deepEqual(result.vectorIndexes?.map((index) => [index.indexId, index.embeddingAssetId, index.collectionName, index.dimension]), [
      ["vector-index:embed-route:default", "embed-route", "platform_embeddings_embed_route", 768]
    ]);
    assert.match(run?.call.resultSummary ?? "", /Listed 2 visible model resource/);
  });

  it("backs Agent Studio runtime state inventory with the agent service", async () => {
    const observedCalls: Array<{
      method: string;
      agentId: string;
      limit?: number;
      filters?: Record<string, unknown>;
      actor?: Record<string, unknown>;
    }> = [];
    const agents = {
      listRuns: async (agentId: string, limit: number, filters?: Record<string, unknown>) => {
        observedCalls.push({ method: "listRuns", agentId, limit, filters });
        return {
          ok: true,
          kind: "agent_runs",
          generatedAt: "2026-06-19T00:00:00.000Z",
          agentId,
          total: 1,
          runs: [{
            ok: true,
            kind: "agent_run",
            generatedAt: "2026-06-19T00:00:00.000Z",
            runId: "run-one",
            agentId,
            projectId: "project-one",
            resourceId: "resource-one",
            resourceType: "runtime-agent",
            projectBinding: {
              projectId: "project-one",
              resourceId: "resource-one",
              resourceType: "runtime-agent"
            },
            status: "completed",
            input: "Check account context.",
            answer: "Done.",
            createdAt: "2026-06-19T00:00:00.000Z",
            toolCalls: [],
            trace: [],
            validation: { ok: true, issues: [] },
            llm: { used: true, dryRun: false, model: "gpt-ops" },
            audit: {
              actor: "operator-1",
              persisted: true,
              variables: 0,
              objectSets: 0,
              toolCalls: 0,
              resultRefs: []
            }
          }]
        };
      },
      listJobs: async (agentId: string, limit: number, filters?: Record<string, unknown>) => {
        observedCalls.push({ method: "listJobs", agentId, limit, filters });
        return {
          ok: true,
          kind: "agent_jobs",
          generatedAt: "2026-06-19T00:00:00.000Z",
          agentId,
          total: 1,
          jobs: [{
            jobId: "job-one",
            agentId,
            jobType: "agent_run",
            status: "queued",
            projectId: "project-one",
            resourceId: "resource-one",
            resourceType: "runtime-agent",
            projectBinding: {
              projectId: "project-one",
              resourceId: "resource-one",
              resourceType: "runtime-agent"
            },
            trigger: "manual",
            createdAt: "2026-06-19T00:00:00.000Z",
            updatedAt: "2026-06-19T00:00:00.000Z",
            queuedAt: "2026-06-19T00:00:00.000Z",
            createdBy: "operator-1",
            updatedBy: "operator-1",
            priority: 50,
            attempts: 0,
            maxAttempts: 1,
            request: { actor: "operator-1" },
            progress: {
              stage: "queued",
              message: "Queued agent run.",
              updatedAt: "2026-06-19T00:00:00.000Z",
              totalSteps: 1,
              completedSteps: 0,
              failedSteps: 0,
              steps: [],
              events: []
            }
          }]
        };
      },
      listHarnessRuns: async (agentId: string, limit: number, filters?: Record<string, unknown>) => {
        observedCalls.push({ method: "listHarnessRuns", agentId, limit, filters });
        return {
          ok: true,
          kind: "agent_harness_runs",
          generatedAt: "2026-06-19T00:00:00.000Z",
          agentId,
          total: 1,
          runs: [{
            ok: true,
            kind: "agent_harness_run",
            generatedAt: "2026-06-19T00:00:00.000Z",
            harnessRunId: "harness-run-one",
            agentId,
            actor: "operator-1",
            projectId: "project-one",
            resourceId: "resource-one",
            resourceType: "runtime-agent",
            projectBinding: {
              projectId: "project-one",
              resourceId: "resource-one",
              resourceType: "runtime-agent"
            },
            status: "passed",
            createdAt: "2026-06-19T00:00:00.000Z",
            total: 1,
            passed: 1,
            failed: 0,
            cases: []
          }]
        };
      },
      listHarnessSuites: async (agentId: string, limit: number, filters?: Record<string, unknown>) => {
        observedCalls.push({ method: "listHarnessSuites", agentId, limit, filters });
        return {
          ok: true,
          kind: "agent_harness_suites",
          generatedAt: "2026-06-19T00:00:00.000Z",
          agentId,
          total: 1,
          suites: [{
            suiteId: "suite-one",
            agentId,
            name: "Runtime regression",
            description: "Runtime checks",
            projectId: "project-one",
            resourceId: "resource-one",
            resourceType: "runtime-agent",
            projectBinding: {
              projectId: "project-one",
              resourceId: "resource-one",
              resourceType: "runtime-agent"
            },
            status: "active",
            createdAt: "2026-06-19T00:00:00.000Z",
            updatedAt: "2026-06-19T00:00:00.000Z",
            createdBy: "operator-1",
            updatedBy: "operator-1",
            version: 1,
            cases: []
          }]
        };
      },
      getProviderUsageSnapshot: async (agentId: string, filters?: Record<string, unknown>, actor?: Record<string, unknown>) => {
        observedCalls.push({ method: "getProviderUsageSnapshot", agentId, filters, actor });
        return {
          ok: true,
          kind: "agent_provider_usage_snapshot",
          generatedAt: "2026-06-19T00:00:00.000Z",
          agentId,
          provider: "openai-compatible",
          model: "gpt-ops",
          windows: [],
          pressure: { status: "warning", maxUsageRatio: 0.8, limitingReason: "requests_per_minute" }
        };
      },
      getRuntimeBudgetPolicy: async (agentId: string, filters?: Record<string, unknown>) => {
        observedCalls.push({ method: "getRuntimeBudgetPolicy", agentId, filters });
        return {
          ok: true,
          kind: "agent_runtime_budget_policy",
          generatedAt: "2026-06-19T00:00:00.000Z",
          agentId,
          projectId: "project-one",
          resourceId: "resource-one",
          resourceType: "runtime-agent",
          policy: { defaultBudget: { maxToolCalls: 5 } },
          record: {
            agentId,
            projectId: "project-one",
            resourceId: "resource-one",
            resourceType: "runtime-agent",
            createdAt: "2026-06-19T00:00:00.000Z",
            updatedAt: "2026-06-19T00:00:00.000Z",
            updatedBy: "operator-1",
            policy: { defaultBudget: { maxToolCalls: 5 } }
          }
        };
      }
    } as unknown as PlatformAgentStudioService;
    const service = createPlatformCoreToolService(
      process.cwd(),
      DEFAULT_PLATFORM_CORE_SERVICE_OPTIONS,
      { namespace: "platform-core-tools-test-runtime-state" },
      undefined,
      { agents: () => agents }
    );

    const run = await service.run("agent.list_runtime_state", {
      agentId: "agent-one",
      projectId: "project-one",
      resourceId: "resource-one",
      resourceType: "runtime-agent",
      limit: 3,
      credentialActor: {
        userId: "operator-1",
        organizationId: "org-route",
        teamIds: ["ops-team", "planning-team"]
      }
    });
    const result = run?.result as {
      ok?: boolean;
      agentId?: string;
      jobs?: { statusCounts?: Record<string, number> };
      harness?: { suiteTotal?: number; runTotal?: number };
      providerUsage?: { pressure?: { status?: string; maxUsageRatio?: number } };
      runtimeBudgetPolicy?: { configured?: boolean; policy?: { defaultBudget?: { maxToolCalls?: number } } };
    };

    assert.equal(run?.tool.name, "agent.list_runtime_state");
    assert.deepEqual(observedCalls.map((call) => call.method), [
      "listRuns",
      "listJobs",
      "listHarnessRuns",
      "listHarnessSuites",
      "getProviderUsageSnapshot",
      "getRuntimeBudgetPolicy"
    ]);
    assert.deepEqual(observedCalls[0]?.filters, {
      projectId: "project-one",
      resourceId: "resource-one",
      resourceType: "runtime-agent"
    });
    assert.deepEqual(observedCalls[4]?.actor, {
      userId: "operator-1",
      organizationId: "org-route",
      teamId: "ops-team"
    });
    assert.equal(result.ok, true);
    assert.equal(result.agentId, "agent-one");
    assert.equal(result.jobs?.statusCounts?.queued, 1);
    assert.equal(result.harness?.suiteTotal, 1);
    assert.equal(result.harness?.runTotal, 1);
    assert.equal(result.providerUsage?.pressure?.status, "warning");
    assert.equal(result.runtimeBudgetPolicy?.configured, true);
    assert.equal(result.runtimeBudgetPolicy?.policy?.defaultBudget?.maxToolCalls, 5);
    assert.match(run?.call.resultSummary ?? "", /Listed runtime state for agent agent-one/);
  });

  it("backs Agent Studio Resource Management telemetry with the resource management service", async () => {
    const observedUsageQueries: Array<NonNullable<Parameters<PlatformResourceManagementService["listAipUsage"]>[0]>> = [];
    const observedQueueQueries: Array<NonNullable<Parameters<PlatformResourceManagementService["listResourceQueues"]>[0]>> = [];
    const observedCostQueries: unknown[] = [];
    const resourceManagement = {
      listAipUsage: async (query = {}) => {
        observedUsageQueries.push(query);
        const projectId = query.projectId ?? "tenant";
        return {
          status: "connected",
          generatedAt: "2026-06-19T00:00:00.000Z",
          totals: {
            requests: projectId === "project-one" ? 3 : 2,
            promptTokens: 100,
            completionTokens: 50,
            totalTokens: 150,
            rateLimitHits: projectId === "project-one" ? 1 : 0,
            projectCount: 1,
            resourceCount: 1,
            userCount: 1,
            modelCount: 1
          },
          byModel: [{
            id: `model-${projectId}`,
            label: `Model ${projectId}`,
            requests: projectId === "project-one" ? 3 : 2,
            totalTokens: 150,
            rateLimitHits: projectId === "project-one" ? 1 : 0
          }],
          byProject: [{
            id: projectId,
            label: projectId,
            requests: projectId === "project-one" ? 3 : 2,
            totalTokens: 150,
            rateLimitHits: projectId === "project-one" ? 1 : 0
          }],
          records: [{
            usageId: `usage-${projectId}`,
            recordedAt: "2026-06-19T00:00:00.000Z",
            projectId,
            resourceId: query.resourceId,
            resourceType: "runtime-agent",
            userId: query.userId,
            modelId: `model-${projectId}`,
            requestCount: projectId === "project-one" ? 3 : 2,
            promptTokens: 100,
            completionTokens: 50,
            totalTokens: 150,
            rateLimitHits: projectId === "project-one" ? 1 : 0
          }]
        };
      },
      listResourceQueues: async (query = {}) => {
        observedQueueQueries.push(query);
        return {
          status: "connected",
          queues: [{
            queueId: "queue-one",
            name: "Default vCPU",
            type: "vcpu",
            limit: 100,
            used: 70,
            queued: 5,
            utilization: 0.7,
            projectIds: [],
            defaultQueue: true,
            updatedAt: "2026-06-19T00:00:00.000Z"
          }]
        };
      },
      listUsageCost: async (query = {}) => {
        observedCostQueries.push(query);
        return {
          status: "connected",
          generatedAt: "2026-06-19T00:00:00.000Z",
          totals: {
            computeSeconds: 120,
            storageGbMonths: 4,
            ontologyGbMonths: 1,
            spendUsd: 8.5,
            recordCount: 1,
            projectCount: 1,
            usageAccountCount: 1,
            resourceCount: 1
          },
          byMetric: [],
          byProject: [],
          byUsageAccount: [],
          records: []
        };
      },
      listBudgets: async () => ({
        status: "connected",
        generatedAt: "2026-06-19T00:00:00.000Z",
        totalAmount: 100,
        currentSpend: 80,
        budgetsAtRisk: 1,
        budgets: []
      }),
      listAnomalyDetectors: async () => ({
        status: "connected",
        generatedAt: "2026-06-19T00:00:00.000Z",
        activeDetectorCount: 1,
        recentAnomalyCount: 2,
        detectors: []
      })
    } as Partial<PlatformResourceManagementService> as PlatformResourceManagementService;
    const service = createPlatformCoreToolService(
      process.cwd(),
      DEFAULT_PLATFORM_CORE_SERVICE_OPTIONS,
      { namespace: "platform-core-tools-test-resource-management" },
      undefined,
      { resourceManagement: () => resourceManagement }
    );

    const run = await service.run("agent.list_resource_management", {
      scope: "account",
      projectIds: ["project-one", "project-two"],
      resourceId: "resource-one",
      resourceType: "runtime-agent",
      userId: "operator-1",
      includeUsageCost: true,
      includeBudgets: true,
      includeAnomalyDetectors: true,
      credentialActor: {
        organizationId: "org-route",
        spaceId: "space-route"
      }
    });
    const result = run?.result as {
      ok?: boolean;
      tenantScope?: { organizationId?: string; spaceId?: string };
      projectIds?: string[];
      aipUsage?: { totals?: { requests?: number; rateLimitHits?: number; projectCount?: number }; records?: unknown[] };
      resourceQueues?: { queues?: unknown[] };
      usageCost?: { totals?: { spendUsd?: number } };
      budgets?: { budgetsAtRisk?: number };
      anomalyDetection?: { recentAnomalyCount?: number };
    };

    assert.equal(run?.tool.name, "agent.list_resource_management");
    assert.deepEqual(observedUsageQueries.map((query) => query.projectId), ["project-one", "project-two"]);
    assert.deepEqual(observedUsageQueries[0], {
      organizationId: "org-route",
      spaceId: "space-route",
      projectId: "project-one",
      resourceId: "resource-one",
      userId: "operator-1",
      limit: 100
    });
    assert.deepEqual(observedQueueQueries, [{ organizationId: "org-route", spaceId: "space-route" }]);
    assert.deepEqual(observedCostQueries, [{
      organizationId: "org-route",
      spaceId: "space-route",
      resourceId: "resource-one",
      resourceType: "runtime-agent",
      userId: "operator-1",
      limit: 100
    }]);
    assert.equal(result.ok, true);
    assert.deepEqual(result.tenantScope, { organizationId: "org-route", spaceId: "space-route" });
    assert.deepEqual(result.projectIds, ["project-one", "project-two"]);
    assert.equal(result.aipUsage?.totals?.requests, 5);
    assert.equal(result.aipUsage?.totals?.rateLimitHits, 1);
    assert.equal(result.aipUsage?.totals?.projectCount, 2);
    assert.equal(result.aipUsage?.records?.length, 2);
    assert.equal(result.resourceQueues?.queues?.length, 1);
    assert.equal(result.usageCost?.totals?.spendUsd, 8.5);
    assert.equal(result.budgets?.budgetsAtRisk, 1);
    assert.equal(result.anomalyDetection?.recentAnomalyCount, 2);
    assert.match(run?.call.resultSummary ?? "", /5 AIP request/);
  });

  it("backs Agent Studio resource file reads with the project file service", async () => {
    const fileContent = Buffer.from("Route agent docs: inspect Supplier risk dashboard before escalation. ".repeat(8), "utf8");
    let observedProjectId = "";
    let observedResourceId = "";
    let observedFileId = "";
    let observedAccess: PlatformProjectAccessOptions | undefined;
    const projects = {
      readResourceFile: async (
        projectId: string,
        resourceId: string,
        fileId: string,
        options?: PlatformProjectAccessOptions
      ) => {
        observedProjectId = projectId;
        observedResourceId = resourceId;
        observedFileId = fileId;
        observedAccess = options;
        return {
          file: {
            projectId,
            resourceId,
            fileId,
            fileName: "route-agent-doc.md",
            mimeType: "text/markdown",
            sizeBytes: fileContent.length,
            sha256: "sha-route-agent-doc",
            createdAt: "2026-06-19T00:00:00.000Z",
            createdBy: "user_session"
          },
          content: fileContent
        };
      }
    } as Partial<PlatformProjectService> as PlatformProjectService;
    const service = createPlatformCoreToolService(
      process.cwd(),
      DEFAULT_PLATFORM_CORE_SERVICE_OPTIONS,
      { namespace: "platform-core-tools-test-resource-file" },
      undefined,
      { projects: () => projects }
    );

    const run = await service.run("agent.read_resource_file", {
      projectId: "project-one",
      resourceId: "resource-one",
      resourceType: "runtime-agent",
      fileId: "route-agent-doc",
      maxBytes: 256,
      credentialActor: {
        userId: "operator-1",
        organizationId: "org-route",
        spaceId: "space-route",
        teamIds: ["ops-team", "planning-team"]
      }
    });
    const result = run?.result as {
      ok?: boolean;
      file?: { fileName?: string };
      encoding?: string;
      previewBytes?: number;
      textPreview?: string;
      truncated?: boolean;
      sha256?: string;
    };

    assert.equal(run?.tool.name, "agent.read_resource_file");
    assert.equal(observedProjectId, "project-one");
    assert.equal(observedResourceId, "resource-one");
    assert.equal(observedFileId, "route-agent-doc");
    assert.deepEqual(observedAccess, {
      actor: "operator-1",
      organizationId: "org-route",
      spaceId: "space-route",
      actorGroups: ["ops-team", "planning-team"]
    });
    assert.match(run?.call.resultSummary ?? "", /Read route-agent-doc\.md/);
    assert.equal(result.ok, true);
    assert.equal(result.file?.fileName, "route-agent-doc.md");
    assert.equal(result.sha256, "sha-route-agent-doc");
    assert.equal(result.encoding, "text");
    assert.equal(result.previewBytes, 256);
    assert.equal(result.textPreview, fileContent.subarray(0, 256).toString("utf8"));
    assert.equal(result.truncated, true);
  });

  it("uses a complete-by-default Agent Studio resource file preview for normal sized files", async () => {
    const fileText = "Full resource evidence includes invoice fields, customs rows, and declaration notes.\n".repeat(600);
    const fileContent = Buffer.from(fileText, "utf8");
    const projects = {
      readResourceFile: async (projectId: string, resourceId: string, fileId: string) => ({
        file: {
          projectId,
          resourceId,
          fileId,
          fileName: "full-resource-doc.txt",
          mimeType: "text/plain",
          sizeBytes: fileContent.length,
          sha256: "sha-full-resource-doc",
          createdAt: "2026-07-01T00:00:00.000Z",
          createdBy: "tester"
        },
        content: fileContent
      })
    } as Partial<PlatformProjectService> as PlatformProjectService;
    const service = createPlatformCoreToolService(
      process.cwd(),
      DEFAULT_PLATFORM_CORE_SERVICE_OPTIONS,
      { namespace: "platform-core-tools-test-resource-file-default-budget" },
      undefined,
      { projects: () => projects }
    );

    const run = await service.run("agent.read_resource_file", {
      projectId: "project-one",
      resourceId: "resource-one",
      resourceType: "upload-files",
      fileId: "full-resource-doc"
    });
    const result = run?.result as {
      ok?: boolean;
      previewBytes?: number;
      textPreview?: string;
      truncated?: boolean;
    };

    assert.equal(result.ok, true);
    assert.equal(result.previewBytes, fileContent.length);
    assert.equal(result.textPreview, fileText);
    assert.equal(result.truncated, false);
  });

  it("returns bounded Agent-facing previews for resource file reads while storing the raw result", async () => {
    const fileText = "Invoice line item evidence with model and price columns.\n".repeat(2_000);
    const fileContent = Buffer.from(fileText, "utf8");
    const projects = {
      readResourceFile: async (projectId: string, resourceId: string, fileId: string) => ({
        file: {
          projectId,
          resourceId,
          fileId,
          fileName: "invoice.txt",
          mimeType: "text/plain",
          sizeBytes: fileContent.length,
          sha256: "sha-agent-facing-file-preview",
          createdAt: "2026-07-01T00:00:00.000Z",
          createdBy: "tester"
        },
        content: fileContent
      })
    } as Partial<PlatformProjectService> as PlatformProjectService;
    const service = createPlatformCoreToolService(
      process.cwd(),
      DEFAULT_PLATFORM_CORE_SERVICE_OPTIONS,
      { namespace: "platform-core-tools-test-resource-file-compact-preview" },
      createMemoryPlatformPersistence(),
      { projects: () => projects }
    );

    const response = await service.runAndStore("agent.read_resource_file", {
      projectId: "project-one",
      resourceId: "resource-one",
      resourceType: "upload-files",
      fileId: "invoice-file"
    }, {
      scope: {
        projectId: "project-one",
        resourceId: "resource-one",
        resourceType: "upload-files"
      }
    });

    assert.equal(response.ok, true);
    assert.equal((response.resultPreview as { agentFacingPreview?: boolean }).agentFacingPreview, true);
    const renderedPreview = JSON.stringify(response.resultPreview);
    assert.equal(renderedPreview.includes(fileText), false);
    assert.match(renderedPreview, /Bounded file evidence preview/);
    assert.match(renderedPreview, /rawResultStored/);
    assert.ok(renderedPreview.length < 8_000);

    assert.ok(response.resultRef?.resultId);
    const stored = await service.getResult(response.resultRef.resultId, {
      projectId: "project-one",
      resourceId: "resource-one",
      resourceType: "upload-files"
    });
    assert.match(JSON.stringify(stored?.result), /Invoice line item evidence with model and price columns/);
  });

  it("resolves file-only Agent Studio reads and returns workbook text evidence", async () => {
    const workbook = makeWorkbookFixture();
    let observedResourceId = "";
    const projects = {
      searchResources: async () => ({
        ok: true,
        kind: "platform_project_resources",
        generatedAt: "2026-07-01T00:00:00.000Z",
        items: [{
          projectId: "project-one",
          resourceId: "uploaded-invoice-resource",
          name: "invoice.xlsx",
          resourceType: "uploaded-file",
          section: "files",
          kind: "file",
          status: "active",
          icon: "document",
          createdAt: "2026-07-01T00:00:00.000Z",
          createdBy: "tester",
          updatedAt: "2026-07-01T00:00:00.000Z",
          updatedBy: "tester",
          tags: ["demo"]
        }],
        total: 1,
        page: { limit: 100, nextCursor: null }}),
      listResourceFiles: async () => ({
    ok: true,
    kind: "platform_project_resource_files",
    generatedAt: "2026-07-01T00:00:00.000Z",
    items: [{
            projectId: "project-one",
            resourceId: "uploaded-invoice-resource",
            fileId: "file-invoice-xlsx",
            fileName: "invoice.xlsx",
            mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
            sizeBytes: workbook.length,
            sha256: "sha-invoice",
            createdAt: "2026-07-01T00:00:00.000Z",
            createdBy: "tester"
        }],
    total: 1,
    page: { limit: 100, nextCursor: null }
}),
      readResourceFile: async (projectId: string, resourceId: string, fileId: string) => {
        observedResourceId = resourceId;
        return {
          file: {
            projectId,
            resourceId,
            fileId,
            fileName: "invoice.xlsx",
            mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
            sizeBytes: workbook.length,
            sha256: "sha-invoice",
            createdAt: "2026-07-01T00:00:00.000Z",
            createdBy: "tester"
          },
          content: workbook
        };
      }
    } as Partial<PlatformProjectService> as PlatformProjectService;
    const service = createPlatformCoreToolService(
      process.cwd(),
      DEFAULT_PLATFORM_CORE_SERVICE_OPTIONS,
      { namespace: "platform-core-tools-test-workbook-file" },
      undefined,
      { projects: () => projects }
    );

    const run = await service.run("agent.read_resource_file", {
      projectId: "project-one",
      resourceId: "runtime-agent-resource",
      resourceType: "runtime-agent",
      fileId: "file-invoice-xlsx",
      maxBytes: 2048,
      projectBinding: {
        resourceId: "runtime-agent-resource"
      }
    });
    const result = run?.result as {
      ok?: boolean;
      resourceId?: string;
      resourceType?: string;
      encoding?: string;
      textPreview?: string;
      extraction?: { format?: string; sourceEncoding?: string };
      notes?: string[];
      base64Preview?: string;
    };

    assert.equal(run?.tool.name, "agent.read_resource_file");
    assert.equal(observedResourceId, "uploaded-invoice-resource");
    assert.equal(result.ok, true);
    assert.equal(result.resourceId, "uploaded-invoice-resource");
    assert.equal(result.resourceType, "uploaded-file");
    assert.equal(result.encoding, "text");
    assert.equal(result.extraction?.format, "xlsx");
    assert.equal(result.extraction?.sourceEncoding, "base64");
    assert.match(result.textPreview ?? "", /\[Sheet: Invoice\]/);
    assert.match(result.textPreview ?? "", /Type\tQTY\(PCS\)\tAmount \(USD\)/);
    assert.match(result.textPreview ?? "", /ULTIMATE S 11\.4\t12\t240\.50/);
    assert.equal(result.base64Preview, undefined);
    assert.ok(result.notes?.some((note) => note.includes("Resolved fileId file-invoice-xlsx to resource uploaded-invoice-resource")));
  });

  it("hydrates Excel inspection from the preceding stored resource read instead of the truncated model preview", async () => {
    const sourceWorkbook = new ExcelJS.Workbook();
    const sourceSheet = sourceWorkbook.addWorksheet("Medical devices");
    sourceSheet.addRow(["Category", "Purchase amount", "Notes"]);
    for (let index = 1; index <= 15; index += 1) {
      sourceSheet.addRow([
        `Device category ${index}`,
        index * 100,
        `Procurement evidence row ${index} ${"detail ".repeat(20)}`
      ]);
    }
    const workbook = Buffer.from(await sourceWorkbook.xlsx.writeBuffer());
    const persistence = createMemoryPlatformPersistence();
    const projects = {
      readResourceFile: async (projectId: string, resourceId: string, fileId: string) => ({
        file: {
          projectId,
          resourceId,
          fileId,
          fileName: "medical-devices.xlsx",
          mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
          sizeBytes: workbook.length,
          sha256: "sha-medical-devices",
          createdAt: "2026-07-01T00:00:00.000Z",
          createdBy: "tester"
        },
        content: workbook
      })
    } as Partial<PlatformProjectService> as PlatformProjectService;
    const service = createPlatformCoreToolService(
      process.cwd(),
      DEFAULT_PLATFORM_CORE_SERVICE_OPTIONS,
      { namespace: "platform-core-tools-test-inspect-stored-workbook" },
      persistence,
      { projects: () => projects }
    );
    const agentScope = {
      projectId: "project-one",
      resourceId: "runtime-agent-one",
      resourceType: "runtime-agent"
    };
    const readResponse = await service.runAndStore("agent.read_resource_file", {
      projectId: "project-one",
      resourceId: "uploaded-medical-devices",
      resourceType: "upload-files",
      fileId: "file-medical-devices"
    }, { scope: agentScope });

    assert.equal(readResponse.ok, true);
    assert.ok(readResponse.resultRef?.resultId);
    const boundedText = (readResponse.resultPreview as { textPreview?: string }).textPreview ?? "";
    assert.equal(boundedText.includes("Device category 15"), false);

    const inspectRun = await service.run("agent.inspect_excel", {
      ...agentScope,
      rowCount: 15,
      sheets: [{
        name: "Stale model copy",
        headers: ["Category", "Purchase amount"],
        rows: [{ Category: "Hallucinated category", "Purchase amount": 999999 }]
      }],
      previousToolCalls: [{
        name: "agent.read_resource_file",
        ok: true,
        resultPreview: readResponse.resultPreview,
        resultRef: readResponse.resultRef
      }]
    });
    const inspectResult = inspectRun?.result as {
      sheetCount?: number;
      sheets?: Array<{ rowWindow?: { rows?: Array<Record<string, unknown>> } }>;
    };
    const rows = inspectResult.sheets?.[0]?.rowWindow?.rows ?? [];

    assert.equal(inspectRun?.call.resultSummary, "Inspected 1 spreadsheet/table snippet(s).");
    assert.equal(inspectResult.sheetCount, 1);
    assert.equal(rows.length, 15);
    assert.equal(rows.some((row) => row.Category === "Hallucinated category"), false);
    assert.equal(rows[14]?.Category, "Device category 15");
    assert.equal(rows[14]?.["Purchase amount"], "1500");
  });

  it("resolves file-only Agent Studio reads across resource and file cursor pages", async () => {
    const fileContent = Buffer.from("Paged resource file evidence for late project uploads.", "utf8");
    const resourceRequests: Array<{ cursor?: string | null; limit?: number }> = [];
    const fileRequests: Array<{ resourceId: string; cursor?: string }> = [];
    const decoyResource = projectResourceFixture({
      resourceId: "decoy-resource",
      name: "Decoy resource"
    });
    const targetResource = projectResourceFixture({
      resourceId: "late-upload-resource",
      name: "Late upload"
    });
    const targetFile = projectFileFixture({
      resourceId: "late-upload-resource",
      fileId: "late-file",
      fileName: "late-file.txt",
      sizeBytes: fileContent.length,
      sha256: "sha-late-file"
    });
    const projects = {
      searchResources: async (options?: { cursor?: string | null; limit?: number }) => {
        resourceRequests.push({ cursor: options?.cursor, limit: options?.limit });
        return {
          ok: true,
          kind: "platform_project_resources",
          generatedAt: "2026-07-03T00:00:00.000Z",
          items: options?.cursor === "resource-cursor-two" ? [targetResource] : [decoyResource],
          total: 2,
          page: {
            limit: 100,
            nextCursor: options?.cursor === "resource-cursor-two" ? null : "resource-cursor-two",
          },
        };
      },
      listResourceFiles: async (_projectId: string, resourceId: string, options?: { cursor?: string }) => {
        fileRequests.push({ resourceId, cursor: options?.cursor });
        if (resourceId === "late-upload-resource" && options?.cursor === "file-cursor-two") {
          return {
    ok: true,
    kind: "platform_project_resource_files",
    generatedAt: "2026-07-03T00:00:00.000Z",
    items: [targetFile],
    total: 2,
    page: { limit: 100, nextCursor: null }
};
        }
        return {
    ok: true,
    kind: "platform_project_resource_files",
    generatedAt: "2026-07-03T00:00:00.000Z",
    items: resourceId === "late-upload-resource"
        ? [projectFileFixture({ resourceId, fileId: "decoy-file" })]
        : [],
    total: resourceId === "late-upload-resource" ? 2 : 0,
    page: {
        limit: 100,
        nextCursor: resourceId === "late-upload-resource" ? "file-cursor-two" : null,
    }
};
      },
      readResourceFile: async (projectId: string, resourceId: string, fileId: string) => ({
        file: {
          ...targetFile,
          projectId,
          resourceId,
          fileId
        },
        content: fileContent
      })
    } as Partial<PlatformProjectService> as PlatformProjectService;
    const service = createPlatformCoreToolService(
      process.cwd(),
      DEFAULT_PLATFORM_CORE_SERVICE_OPTIONS,
      { namespace: "platform-core-tools-test-file-resolution-pages" },
      undefined,
      { projects: () => projects }
    );

    const run = await service.run("agent.read_resource_file", {
      projectId: "project-one",
      resourceId: "runtime-agent-resource",
      resourceType: "runtime-agent",
      fileId: "late-file",
      projectBinding: {
        resourceId: "runtime-agent-resource"
      }
    });
    const result = run?.result as {
      ok?: boolean;
      resourceId?: string;
      resourceType?: string;
      textPreview?: string;
      notes?: string[];
    };

    assert.equal(result.ok, true);
    assert.equal(result.resourceId, "late-upload-resource");
    assert.equal(result.resourceType, "upload-files");
    assert.equal(result.textPreview, fileContent.toString("utf8"));
    assert.deepEqual(resourceRequests, [
      { cursor: undefined, limit: 100 },
      { cursor: "resource-cursor-two", limit: 100 }
    ]);
    assert.deepEqual(fileRequests, [
      { resourceId: "decoy-resource", cursor: undefined },
      { resourceId: "late-upload-resource", cursor: undefined },
      { resourceId: "late-upload-resource", cursor: "file-cursor-two" }
    ]);
    assert.ok(result.notes?.some((note) => note.includes("Resolved fileId late-file to resource late-upload-resource")));
  });

  it("does not report ambient project files as missing when resolution fails or stalls", async () => {
    const input = {
      projectId: "project-one",
      resourceId: "runtime-agent-resource",
      resourceType: "runtime-agent",
      fileId: "unresolved-file",
      projectBinding: { resourceId: "runtime-agent-resource" }
    };
    const failingProjects = {
      searchResources: async () => { throw new Error("project resource search unavailable"); }
    } as Partial<PlatformProjectService> as PlatformProjectService;
    const failingService = createPlatformCoreToolService(
      process.cwd(),
      DEFAULT_PLATFORM_CORE_SERVICE_OPTIONS,
      { namespace: "platform-core-tools-test-file-resolution-error" },
      undefined,
      { projects: () => failingProjects }
    );

    await assert.rejects(
      failingService.run("agent.read_resource_file", input),
      /project resource search unavailable/
    );

    const resource = projectResourceFixture({ resourceId: "resource-stalled" });
    const stalledProjects = {
      searchResources: async () => ({
        ok: true,
        kind: "platform_project_resources",
        generatedAt: "2026-07-03T00:00:00.000Z",
        items: [resource],
        total: 1,
        page: { limit: 100, nextCursor: "stalled-resource-cursor" }
      }),
      listResourceFiles: async () => ({
    ok: true,
    kind: "platform_project_resource_files",
    generatedAt: "2026-07-03T00:00:00.000Z",
    items: [],
    total: 0,
    page: { limit: 100, nextCursor: null }
})
    } as Partial<PlatformProjectService> as PlatformProjectService;
    const stalledService = createPlatformCoreToolService(
      process.cwd(),
      DEFAULT_PLATFORM_CORE_SERVICE_OPTIONS,
      { namespace: "platform-core-tools-test-file-resolution-stall" },
      undefined,
      { projects: () => stalledProjects }
    );

    await assert.rejects(
      stalledService.run("agent.read_resource_file", input),
      /pagination cursor did not advance/
    );
  });

  it("filters PDF stream noise from Agent Studio resource file previews", async () => {
    const pdf = makePdfFixture();
    const projects = {
      readResourceFile: async (projectId: string, resourceId: string, fileId: string) => ({
        file: {
          projectId,
          resourceId,
          fileId,
          fileName: "declaration.pdf",
          mimeType: "application/pdf",
          sizeBytes: pdf.length,
          sha256: "sha-declaration",
          createdAt: "2026-07-01T00:00:00.000Z",
          createdBy: "tester"
        },
        content: pdf
      })
    } as Partial<PlatformProjectService> as PlatformProjectService;
    const service = createPlatformCoreToolService(
      process.cwd(),
      DEFAULT_PLATFORM_CORE_SERVICE_OPTIONS,
      { namespace: "platform-core-tools-test-pdf-file" },
      undefined,
      { projects: () => projects }
    );

    const run = await service.run("agent.read_resource_file", {
      projectId: "project-one",
      resourceId: "declaration-resource",
      resourceType: "upload-files",
      fileId: "file-declaration-pdf",
      maxBytes: 2048
    });
    const result = run?.result as {
      ok?: boolean;
      encoding?: string;
      textPreview?: string;
      extraction?: { format?: string; sourceEncoding?: string };
      base64Preview?: string;
    };

    assert.equal(result.ok, true);
    assert.equal(result.encoding, "text");
    assert.equal(result.extraction?.format, "pdf");
    assert.match(result.textPreview ?? "", /\[PDF Page 1\]/);
    assert.match(result.textPreview ?? "", /Declaration invoice total Amount USD 1000/);
    assert.match(result.textPreview ?? "", /HS code 9018908000/);
    assert.doesNotMatch(result.textPreview ?? "", /endstream|FlateDecode|\bobj\b/);
    assert.equal(result.base64Preview, undefined);
  });

  it("reconstructs positioned PDF customs tables before raw text", async () => {
    const columns = [
      ["No", 52],
      ["HS Code", 81],
      ["Description", 156],
      ["Qty Unit", 291],
      ["Price/Total/Currency", 416],
      ["Origin", 580],
      ["Destination", 638],
      ["Source Area", 708],
      ["Duty", 763]
    ] as const;
    const row = (y: number, values: string[]) => values.map((text, index) => ({ text, x: columns[index]![1], y }));
    const pdf = makePositionedTextPdfFixture([
      ...columns.map(([text, x]) => ({ text, x, y: 520 })),
      ...row(500, [
        "1",
        "9018908000",
        "Endoscope system",
        "1 pcs/1396.4 kg/1 carton",
        "77930/77930",
        "CN",
        "",
        "Shanghai Pudong",
        "Normal"
      ]).filter((item) => item.text),
      { text: "/USD", x: 456, y: 500 },
      ...row(480, [
        "2",
        "9018903090",
        "Image processor MVS828",
        "1 pcs/9 kg/1 carton",
        "250/250",
        "CN",
        "",
        "Shanghai Pudong",
        "Normal"
      ]).filter((item) => item.text),
      { text: "/USD", x: 456, y: 480 },
      ...row(460, [
        "3",
        "9405429000",
        "Cold light source",
        "9 kg/1 carton",
        "580/580",
        "CN",
        "",
        "Shanghai Pudong",
        "Normal"
      ]).filter((item) => item.text),
      { text: "/USD", x: 456, y: 460 }
    ]);
    const projects = {
      readResourceFile: async (projectId: string, resourceId: string, fileId: string) => ({
        file: {
          projectId,
          resourceId,
          fileId,
          fileName: "customs-table.pdf",
          mimeType: "application/pdf",
          sizeBytes: pdf.length,
          sha256: "sha-customs-table",
          createdAt: "2026-07-01T00:00:00.000Z",
          createdBy: "tester"
        },
        content: pdf
      })
    } as Partial<PlatformProjectService> as PlatformProjectService;
    const service = createPlatformCoreToolService(
      process.cwd(),
      DEFAULT_PLATFORM_CORE_SERVICE_OPTIONS,
      { namespace: "platform-core-tools-test-pdf-table-file" },
      undefined,
      { projects: () => projects }
    );

    const run = await service.run("agent.read_resource_file", {
      projectId: "project-one",
      resourceId: "customs-table-resource",
      resourceType: "upload-files",
      fileId: "file-customs-table-pdf",
      maxBytes: 8192
    });
    const result = run?.result as {
      ok?: boolean;
      encoding?: string;
      textPreview?: string;
      extraction?: {
        format?: string;
        quality?: string;
        tableCount?: number;
        tableRowCount?: number;
        derivedTableCount?: number;
        derivedColumnCount?: number;
      };
      base64Preview?: string;
    };

    assert.equal(result.ok, true);
    assert.equal(result.encoding, "text");
    assert.equal(result.extraction?.format, "pdf");
    assert.equal(result.extraction?.quality, "readable");
    assert.equal(result.extraction?.tableCount, 1);
    assert.equal(result.extraction?.tableRowCount, 3);
    assert.equal(result.extraction?.derivedTableCount, 1);
    assert.equal(result.extraction?.derivedColumnCount, 9);
    assert.match(result.textPreview ?? "", /^\[Derived PDF table fields: inferred structured values\]/u);
    assert.match(result.textPreview ?? "", /\| 1 \| 1 \| pcs \| 1396\.4 \| kg \| 1 \| carton \| 77930 \| 77930 \| USD \|  \|/u);
    assert.match(result.textPreview ?? "", /\| 3 \|  \|  \| 9 \| kg \| 1 \| carton \| 580 \| 580 \| USD \| primaryQuantityMissing \|/u);
    assert.match(result.textPreview ?? "", /\[Inferred PDF table: customs line items\]/u);
    assert.match(result.textPreview ?? "", /\| 1 \| 9018908000 \| Endoscope system \| 1 pcs\/1396\.4 kg\/1 carton \| 77930\/77930 \/USD \| CN \|  \| Shanghai Pudong \| Normal \|/u);
    assert.match(result.textPreview ?? "", /\[Raw PDF text by page\]/u);
    assert.match(result.textPreview ?? "", /\[PDF Page 1\]/u);
    assert.equal(result.base64Preview, undefined);
  });

  it("marks corrupt PDF text layers as limited instead of returning mojibake", async () => {
    const pdf = makeCorruptEncodedPdfFixture();
    const projects = {
      readResourceFile: async (projectId: string, resourceId: string, fileId: string) => ({
        file: {
          projectId,
          resourceId,
          fileId,
          fileName: "declaration-corrupt.pdf",
          mimeType: "application/pdf",
          sizeBytes: pdf.length,
          sha256: "sha-declaration-corrupt",
          createdAt: "2026-07-01T00:00:00.000Z",
          createdBy: "tester"
        },
        content: pdf
      })
    } as Partial<PlatformProjectService> as PlatformProjectService;
    const service = createPlatformCoreToolService(
      process.cwd(),
      DEFAULT_PLATFORM_CORE_SERVICE_OPTIONS,
      { namespace: "platform-core-tools-test-corrupt-pdf-file" },
      undefined,
      { projects: () => projects }
    );

    const run = await service.run("agent.read_resource_file", {
      projectId: "project-one",
      resourceId: "declaration-resource",
      resourceType: "upload-files",
      fileId: "file-declaration-corrupt-pdf",
      maxBytes: 2048
    });
    const result = run?.result as {
      ok?: boolean;
      encoding?: string;
      textPreview?: string;
      extraction?: { format?: string; quality?: string; notes?: string[] };
      notes?: string[];
      base64Preview?: string;
    };

    assert.equal(result.ok, true);
    assert.equal(result.encoding, "text");
    assert.equal(result.extraction?.format, "pdf");
    assert.equal(result.extraction?.quality, "limited");
    assert.match(result.textPreview ?? "", /Only limited machine-readable tokens/);
    assert.match(result.textPreview ?? "", /9018908000/);
    assert.match(result.textPreview ?? "", /EXW/);
    assert.match(result.textPreview ?? "", /CNY/);
    assert.doesNotMatch(result.textPreview ?? "", /FEÃ|ú8Z|µ0|ÕK/);
    assert.ok(result.notes?.some((note) => note.includes("custom-font encoded")));
    assert.equal(result.base64Preview, undefined);
  });

  it("backs Agent Studio object provider discovery with the object service", async () => {
    const observedScopes: unknown[] = [];
    const observedAccess: Array<PlatformObjectSetAccessRequest | undefined> = [];
    const objects = {
      providers: async (scope: unknown, access?: PlatformObjectSetAccessRequest) => {
        const record = scope as { projectId?: string };
        observedScopes.push(scope);
        observedAccess.push(access);
        const projectId = record.projectId ?? "global";
        const provider = {
          id: `provider-${projectId}`,
          objectTypeId: projectId === "project-two" ? "Supplier" : "Part",
          dataSourceId: `ontology:dataset:${projectId}`,
          mode: "dataset" as const,
          primaryKey: "id",
          displayField: "name",
          links: [{ linkTypeId: "depends_on" }]
        };
        return {
          ok: true,
          kind: "object_provider_registry" as const,
          generatedAt: "2026-06-19T00:00:00.000Z",
          summary: {
            providers: 1,
            objectTypes: 1,
            dataSources: 1,
            links: 1,
            modes: { dataset: 1 }
          },
          providers: [provider]
        };
      }
    } as unknown as PlatformObjectService;
    const service = createPlatformCoreToolService(
      process.cwd(),
      DEFAULT_PLATFORM_CORE_SERVICE_OPTIONS,
      { namespace: "platform-core-tools-test-object-providers" },
      undefined,
      { objects }
    );

    const run = await service.run("agent.list_object_providers", verifiedAgentToolInput({
      scope: "account",
      projectIds: ["project-one", "project-two"],
      actor: "operator-1",
      credentialActor: {
        userId: "operator-1",
        username: "operator.one",
        displayName: "Operator One"
      },
      limit: 10
    }));
    const result = run?.result as {
      ok?: boolean;
      scope?: string;
      projectIds?: string[];
      summary?: { providers?: number; objectTypes?: number; dataSources?: number; links?: number };
      providers?: Array<{ objectTypeId?: string }>;
    };

    assert.equal(run?.tool.name, "agent.list_object_providers");
    assert.deepEqual(observedScopes, [
      { scope: "project", projectId: "project-one" },
      { scope: "project", projectId: "project-two" }
    ]);
    assert.deepEqual(observedAccess[0], {
      organizationId: "platform",
      spaceId: "platform-default",
      mode: "read",
      principal: {
        id: "operator-1",
        displayName: "Operator One",
        roles: [],
        groups: [],
        permissions: [],
        source: "verified_session"
      },
      projectId: "project-one",
      scope: "project"
    });
    assert.equal(result.ok, true);
    assert.equal(result.scope, "account");
    assert.deepEqual(result.projectIds, ["project-one", "project-two"]);
    assert.equal(result.summary?.providers, 2);
    assert.equal(result.summary?.objectTypes, 2);
    assert.equal(result.summary?.dataSources, 2);
    assert.equal(result.summary?.links, 2);
    assert.deepEqual(result.providers?.map((provider) => provider.objectTypeId), ["Part", "Supplier"]);
    assert.match(run?.call.resultSummary ?? "", /2 object provider/);
  });

  it("queries ontology objects across visible project ids for Agent Studio", async () => {
    const observedRequests: PlatformObjectQueryRequest[] = [];
    const observedAccess: Array<PlatformObjectSetAccessRequest | undefined> = [];
    const objects = {
      query: async (request: PlatformObjectQueryRequest, access?: PlatformObjectSetAccessRequest) => {
        observedRequests.push(request);
        observedAccess.push(access);
        return {
          ok: true,
          kind: "object_query" as const,
          generatedAt: "2026-06-19T00:00:00.000Z",
          objectTypeId: request.objectTypeId,
          query: request.query,
          queryMode: "search" as const,
          total: 1,
          items: [{
            objectTypeId: request.objectTypeId ?? "Supplier",
            objectId: `supplier-${request.projectId}`,
            title: `Supplier ${request.projectId}`,
            properties: {
              projectId: request.projectId,
              risk: request.projectId === "project-two" ? "high" : "medium"
            },
            source: {
              dataSourceId: `ontology:dataset:${request.projectId}`,
              providerId: `provider-${request.projectId}`
            }
          }], page: { limit: 100, nextCursor: null }
        };
      }
    } as unknown as PlatformObjectService;
    const service = createPlatformCoreToolService(
      process.cwd(),
      DEFAULT_PLATFORM_CORE_SERVICE_OPTIONS,
      { namespace: "platform-core-tools-test-account-object-query" },
      undefined,
      { objects }
    );

    const run = await service.run("agent.query_objects", verifiedAgentToolInput({
      scope: "account",
      projectIds: ["project-one", "project-two"],
      objectTypeId: "Supplier",
      searchText: "risk",
      limit: 10,
      actor: "operator-1",
      credentialActor: {
        userId: "operator-1",
        displayName: "Operator One"
      }
    }));
    const result = run?.result as {
      ok?: boolean;
      scope?: string;
      projectIds?: string[];
      total?: number;
      items?: Array<{ objectId?: string }>;
    };

    assert.equal(run?.tool.name, "agent.query_objects");
    assert.deepEqual(observedRequests.map((request) => request.projectId), ["project-one", "project-two"]);
    assert.deepEqual(observedAccess[0], {
      organizationId: "platform",
      spaceId: "platform-default",
      mode: "read",
      principal: {
        id: "operator-1",
        displayName: "Operator One",
        roles: [],
        groups: [],
        permissions: [],
        source: "verified_session"
      },
      projectId: "project-one",
      scope: "project"
    });
    assert.equal(result.ok, true);
    assert.equal(result.scope, "account");
    assert.deepEqual(result.projectIds, ["project-one", "project-two"]);
    assert.equal(result.total, 2);
    assert.deepEqual(result.items?.map((record) => record.objectId), ["supplier-project-one", "supplier-project-two"]);
    assert.match(run?.call.resultSummary ?? "", /Queried 2 Supplier object/);
  });

  it("backs Agent Studio platform context search with the system search service", async () => {
    let observedQuery = "";
    let observedLimit = 0;
    let observedScope: unknown;
    const system: PlatformSystemService = {
      health: () => ({ ok: true, runtime: "test", llmConfigured: false }),
      summary: () => ({ ok: true, kind: "platform_system_summary" }),
      search: async (query, limit, _kind, scope) => {
        observedQuery = query;
        observedLimit = limit;
        observedScope = scope;
        return {
          ok: true,
          query,
          limit,
          results: [{
            score: 1.4,
            kind: "project_resource",
            id: "dataset-sales",
            title: "Sales dataset",
            context: "Demo Manufacturing Ops",
            text: "upload-files active resource",
            raw: { id: "dataset-sales" }
          }]
        };
      },
      searchDiagnostics: async () => ({ ok: true, query: "", diagnostics: [] }),
      listSessions: async () => []
    };
    const service = createPlatformCoreToolService(
      process.cwd(),
      DEFAULT_PLATFORM_CORE_SERVICE_OPTIONS,
      { namespace: "platform-core-tools-test-platform-context" },
      undefined,
      { system: () => system }
    );

    const run = await service.run("agent.search_platform_context", {
      projectId: "demo-manufacturing-ops",
      resourceId: "runtime-agent-1",
      resourceType: "runtime-agent",
      credentialActor: {
        userId: "operator-1",
        organizationId: "org-ops",
        spaceId: "space-ops",
        teamIds: ["ops-team"]
      },
      query: "sales dataset",
      limit: 3
    });

    assert.equal(run?.tool.name, "agent.search_platform_context");
    assert.equal(observedQuery, "sales dataset");
    assert.equal(observedLimit, 3);
    assert.deepEqual(observedScope, {
      projectId: "demo-manufacturing-ops",
      resourceId: "runtime-agent-1",
      resourceType: "runtime-agent",
      actor: "operator-1",
      organizationId: "org-ops",
      spaceId: "space-ops",
      actorGroups: ["ops-team"]
    });
    assert.match(run?.call.resultSummary ?? "", /Found 1 platform context item/);
    assert.equal((run?.result as { rows?: Array<Record<string, unknown>> }).rows?.[0]?.title, "Sales dataset");

    const accountRun = await service.run("agent.search_platform_context", {
      projectId: "demo-manufacturing-ops",
      resourceId: "runtime-agent-1",
      resourceType: "runtime-agent",
      credentialActor: {
        userId: "operator-1",
        organizationId: "org-ops",
        spaceId: "space-ops",
        teamIds: ["ops-team"]
      },
      query: "all projects",
      scope: "account",
      limit: 5
    });

    assert.deepEqual(observedScope, {
      actor: "operator-1",
      organizationId: "org-ops",
      spaceId: "space-ops",
      actorGroups: ["ops-team"]
    });
    assert.equal((accountRun?.result as { scope?: string }).scope, "account");
  });

  it("backs Agent Studio long-turn memory search with the memory service", async () => {
    let observedQuery = "";
    let observedDatasetId: string | undefined;
    let observedLimit: number | undefined;
    let observedScope: unknown;
    const memory = {
      searchLongTurn: async (query, datasetId, limit, scope, options) => {
        observedQuery = query;
        observedDatasetId = datasetId;
        observedLimit = limit;
        observedScope = scope;
        assert.equal(options?.signal, undefined);
        return {
          ok: true,
          query,
          datasetId,
          projectId: scope.projectId,
          indexId: scope.indexId,
          retrieval: "vector",
          results: [{
            chunkId: "video-frame-groups:video-frame-groups:1220-1229:1",
            datasetId: datasetId ?? "video-frame-groups",
            organizationId: scope.organizationId,
            spaceId: scope.spaceId,
            projectId: scope.projectId,
            indexId: scope.indexId,
            documentId: "video-frame-groups:1220-1229",
            documentTitle: "Long-turn memory tutorial frame group 20:20-20:29",
            chunkIndex: 0,
            title: "Long-turn memory tutorial frame group 20:20-20:29 #1",
            text: "Published Agent Studio run frame evidence.",
            tags: ["video", "frame-group"],
            embedding: { status: "embedded", modelId: "tourgpt-siglip2", dim: 768 },
            memoryId: "memory-one",
            updatedAt: "2026-06-14T19:14:39.986Z",
            score: 0.88
          }]
        };
      }
    } as Partial<PlatformMemoryService> as PlatformMemoryService;
    const service = createPlatformCoreToolService(
      process.cwd(),
      DEFAULT_PLATFORM_CORE_SERVICE_OPTIONS,
      { namespace: "platform-core-tools-test-memory" },
      undefined,
      { memory: () => memory }
    );

    const run = await service.run("agent.search_long_turn_memory", {
      projectId: "demo-manufacturing-ops",
      resourceId: "runtime-agent-ddf823e1",
      resourceType: "agent-runtime",
      indexId: "platform_long_turn_memory",
      datasetId: "video-frame-groups",
      query: "publish share",
      limit: 3
    });

    assert.equal(run?.tool.name, "agent.search_long_turn_memory");
    assert.equal(observedQuery, "publish share");
    assert.equal(observedDatasetId, "video-frame-groups");
    assert.equal(observedLimit, 3);
    assert.deepEqual(observedScope, {
      organizationId: "platform",
      spaceId: "platform-default",
      projectId: "demo-manufacturing-ops",
      indexId: "platform_long_turn_memory"
    });
    assert.match(run?.call.resultSummary ?? "", /Retrieved 1 long-turn memory chunk/);
    assert.equal((run?.result as { retrieval?: string }).retrieval, "vector");
    assert.equal((run?.result as { rows?: Array<Record<string, unknown>> }).rows?.[0]?.documentId, "video-frame-groups:1220-1229");
  });

  it("searches visible current-project long-turn memory when no dataset is specified", async () => {
    let observedDatasetId: string | undefined = "not-observed";
    let observedScope: unknown;
    const memory = {
      searchLongTurn: async (
        query: string,
        datasetId: string | undefined,
        _limit: number | undefined,
        scope: Parameters<PlatformMemoryService["searchLongTurn"]>[3]
      ) => {
        observedDatasetId = datasetId;
        observedScope = scope;
        return {
          ok: true,
          query,
          projectId: scope.projectId,
          indexId: scope.indexId,
          retrieval: "keyword",
          results: [{
            chunkId: "ops-runbook-memory:runbook:1",
            datasetId: "ops-runbook-memory",
            organizationId: scope.organizationId,
            spaceId: scope.spaceId,
            projectId: scope.projectId,
            indexId: scope.indexId,
            documentId: "ops-runbook",
            documentTitle: "Operations runbook",
            chunkIndex: 0,
            title: "Operations runbook #1",
            text: "Escalate open maintenance work orders before the Friday shift.",
            tags: ["ops"],
            embedding: { status: "not_requested" },
            memoryId: "memory-visible-project",
            updatedAt: "2026-06-18T12:00:00.000Z",
            score: 0.72
          }]
        };
      }
    } as Partial<PlatformMemoryService> as PlatformMemoryService;
    const service = createPlatformCoreToolService(
      process.cwd(),
      DEFAULT_PLATFORM_CORE_SERVICE_OPTIONS,
      { namespace: "platform-core-tools-test-memory-all-datasets" },
      undefined,
      { memory: () => memory }
    );

    const run = await service.run("agent.search_long_turn_memory", {
      organizationId: "org-ops",
      spaceId: "space-ops",
      projectId: "demo-manufacturing-ops",
      indexId: "platform_long_turn_memory",
      query: "open maintenance work orders",
      limit: 4
    });

    assert.equal(observedDatasetId, undefined);
    assert.deepEqual(observedScope, {
      organizationId: "org-ops",
      spaceId: "space-ops",
      projectId: "demo-manufacturing-ops",
      indexId: "platform_long_turn_memory"
    });
    assert.match(run?.call.resultSummary ?? "", /visible current-project datasets/);
    assert.equal((run?.result as { datasetId?: string }).datasetId, undefined);
    assert.equal((run?.result as { rows?: Array<Record<string, unknown>> }).rows?.[0]?.datasetId, "ops-runbook-memory");
  });

  it("searches account-visible long-turn memory across visible projects", async () => {
    let observedProjectListAccess: PlatformProjectAccessOptions | undefined;
    const observedMemoryScopes: Array<Parameters<PlatformMemoryService["searchLongTurn"]>[3]> = [];
    const projects = {
      listProjects: async (options?: { limit?: number; status?: string | null } & PlatformProjectAccessOptions) => {
        observedProjectListAccess = options;
        return {
          ok: true,
          kind: "platform_projects",
          generatedAt: "2026-06-19T00:00:00.000Z",
          total: 2,
          items: [{
            projectId: "project-one",
            name: "Project One",
            portfolio: "Core",
            icon: "folder",
            role: "member",
            status: "active",
            createdAt: "2026-06-19T00:00:00.000Z",
            createdBy: "operator-1",
            updatedAt: "2026-06-19T00:00:00.000Z",
            updatedBy: "operator-1",
            tags: [],
            members: []
          }, {
            projectId: "project-two",
            name: "Project Two",
            portfolio: "Core",
            icon: "folder",
            role: "member",
            status: "active",
            createdAt: "2026-06-19T00:00:00.000Z",
            createdBy: "operator-1",
            updatedAt: "2026-06-19T00:00:00.000Z",
            updatedBy: "operator-1",
            tags: [],
            members: []
          }],
          page: { limit: 100, nextCursor: null }};
      }
    } as Partial<PlatformProjectService> as PlatformProjectService;
    const memory = {
      searchLongTurn: async (
        query: string,
        datasetId: string | undefined,
        _limit: number | undefined,
        scope: Parameters<PlatformMemoryService["searchLongTurn"]>[3]
      ) => {
        observedMemoryScopes.push(scope);
        const projectId = scope.projectId;
        const score = projectId === "project-two" ? 0.91 : 0.73;
        return {
          ok: true,
          query,
          datasetId,
          organizationId: scope.organizationId,
          spaceId: scope.spaceId,
          projectId,
          indexId: scope.indexId,
          retrieval: "keyword",
          results: [{
            chunkId: `${projectId}:memory:1`,
            datasetId: `${projectId}-memory`,
            organizationId: scope.organizationId,
            spaceId: scope.spaceId,
            projectId,
            indexId: scope.indexId,
            documentId: `${projectId}-doc`,
            documentTitle: `${projectId} runbook`,
            chunkIndex: 0,
            title: `${projectId} runbook #1`,
            text: `${projectId} account memory result.`,
            tags: ["ops"],
            embedding: { status: "not_requested" },
            memoryId: `${projectId}-memory-id`,
            updatedAt: projectId === "project-two" ? "2026-06-19T00:00:00.000Z" : "2026-06-18T00:00:00.000Z",
            score
          }]
        };
      }
    } as Partial<PlatformMemoryService> as PlatformMemoryService;
    const service = createPlatformCoreToolService(
      process.cwd(),
      DEFAULT_PLATFORM_CORE_SERVICE_OPTIONS,
      { namespace: "platform-core-tools-test-account-memory-search" },
      undefined,
      { memory: () => memory, projects: () => projects }
    );

    const run = await service.run("agent.search_long_turn_memory", {
      scope: "account",
      organizationId: "org-ops",
      spaceId: "space-ops",
      query: "supplier runbook",
      projectLimit: 2,
      limit: 5,
      credentialActor: {
        userId: "operator-1",
        teamIds: ["ops-team"]
      }
    });
    const result = run?.result as {
      ok?: boolean;
      scope?: string;
      projectIds?: string[];
      rows?: Array<Record<string, unknown>>;
      results?: Array<{ projectId?: string; score?: number }>;
    };

    assert.equal(observedProjectListAccess?.actor, "operator-1");
    assert.equal(observedProjectListAccess?.organizationId, "org-ops");
    assert.equal(observedProjectListAccess?.spaceId, "space-ops");
    assert.deepEqual(observedProjectListAccess?.actorGroups, ["ops-team"]);
    assert.deepEqual(observedMemoryScopes.map((scope) => scope.projectId), ["project-one", "project-two"]);
    assert.equal(result.ok, true);
    assert.equal(result.scope, "account");
    assert.deepEqual(result.projectIds, ["project-one", "project-two"]);
    assert.deepEqual(result.rows?.map((row) => row.projectId), ["project-two", "project-one"]);
    assert.deepEqual(result.results?.map((row) => row.projectId), ["project-two", "project-one"]);
    assert.match(run?.call.resultSummary ?? "", /visible account datasets/);
  });

  it("derives long-turn memory tenant scope from the verified credential actor", async () => {
    let observedScope: unknown;
    const memory = {
      searchLongTurn: async (
        query: string,
        datasetId: string | undefined,
        _limit: number | undefined,
        scope: Parameters<PlatformMemoryService["searchLongTurn"]>[3]
      ) => {
        observedScope = scope;
        return {
          ok: true,
          query,
          datasetId,
          projectId: scope.projectId,
          indexId: scope.indexId,
          retrieval: "keyword",
          results: []
        };
      }
    } as Partial<PlatformMemoryService> as PlatformMemoryService;
    const service = createPlatformCoreToolService(
      process.cwd(),
      DEFAULT_PLATFORM_CORE_SERVICE_OPTIONS,
      { namespace: "platform-core-tools-test-memory-credential-actor" },
      undefined,
      { memory: () => memory }
    );

    await service.run("agent.search_long_turn_memory", {
      credentialActor: {
        userId: "operator-1",
        organizationId: "org-verified",
        spaceId: "space-verified"
      },
      projectId: "demo-manufacturing-ops",
      query: "handoff notes"
    });

    assert.deepEqual(observedScope, {
      organizationId: "org-verified",
      spaceId: "space-verified",
      projectId: "demo-manufacturing-ops",
      indexId: "platform_long_turn_memory"
    });
  });

  it("passes abort signals into Agent Studio long-turn memory tool execution", async () => {
    const abort = new AbortController();
    let observedSignal: AbortSignal | undefined;
    const memory = {
      searchLongTurn: async (_query, datasetId, _limit, scope, options) => {
        observedSignal = options?.signal;
        return {
          ok: true,
          query: "publish share",
          datasetId,
          projectId: scope.projectId,
          indexId: scope.indexId,
          retrieval: "keyword",
          results: []
        };
      }
    } as Partial<PlatformMemoryService> as PlatformMemoryService;
    const service = createPlatformCoreToolService(
      process.cwd(),
      DEFAULT_PLATFORM_CORE_SERVICE_OPTIONS,
      { namespace: "platform-core-tools-test-memory-signal" },
      createMemoryPlatformPersistence(),
      { memory: () => memory }
    );

    await service.runAndStore("agent.search_long_turn_memory", {
      projectId: "demo-manufacturing-ops",
      indexId: "platform_long_turn_memory",
      datasetId: "video-frame-groups",
      query: "publish share"
    }, { signal: abort.signal });

    assert.equal(observedSignal, abort.signal);
  });

  it("does not execute or store Agent Studio tool results after an abort signal", async () => {
    let objectQueryCount = 0;
    const objects = {
      async query() {
        objectQueryCount += 1;
        return {
          ok: true,
          kind: "object_query",
          generatedAt: new Date().toISOString(),
          queryMode: "search",
          objectTypeId: "Equipment",
          total: 0,
          rows: [],
          items: [], page: { limit: Math.max(1, [].length), nextCursor: null }
        };
      }
    } as Partial<PlatformObjectService> as PlatformObjectService;
    const service = createPlatformCoreToolService(
      process.cwd(),
      DEFAULT_PLATFORM_CORE_SERVICE_OPTIONS,
      { namespace: "platform-core-tools-test-aborted" },
      undefined,
      { objects }
    );
    const abort = new AbortController();
    abort.abort(new Error("test abort"));

    await assert.rejects(
      () => service.runAndStore("agent.query_objects", {
        projectId: "demo-manufacturing-ops",
        objectTypeId: "Equipment",
        searchText: "pump"
      }, { signal: abort.signal }),
      /test abort/
    );
    assert.equal(objectQueryCount, 0);
  });

  it("applies explicit memory resource scope without inheriting the Agent Studio resource", async () => {
    let observedScope: unknown;
    const memory = {
      searchLongTurn: async (_query, _datasetId, _limit, scope) => {
        observedScope = scope;
        return {
          ok: true,
          query: "publish share",
          datasetId: "video-frame-groups",
          projectId: scope.projectId,
          indexId: scope.indexId,
          retrieval: "vector",
          results: []
        };
      }
    } as Partial<PlatformMemoryService> as PlatformMemoryService;
    const service = createPlatformCoreToolService(
      process.cwd(),
      DEFAULT_PLATFORM_CORE_SERVICE_OPTIONS,
      { namespace: "platform-core-tools-test-memory-explicit-scope" },
      undefined,
      { memory: () => memory }
    );

    await service.run("agent.search_long_turn_memory", {
      projectId: "demo-manufacturing-ops",
      resourceId: "runtime-agent-ddf823e1",
      resourceType: "agent-runtime",
      memoryResourceId: "frame-group-import",
      memoryResourceType: "video-frame-groups",
      indexId: "platform_long_turn_memory",
      datasetId: "video-frame-groups",
      query: "publish share",
      limit: 3
    });

    assert.deepEqual(observedScope, {
      organizationId: "platform",
      spaceId: "platform-default",
      projectId: "demo-manufacturing-ops",
      resourceId: "frame-group-import",
      resourceType: "video-frame-groups",
      indexId: "platform_long_turn_memory"
    });
  });

  it("backs query objects with the object service", async () => {
    const records: PlatformObjectRecord[] = [
      {
        objectTypeId: "Equipment",
        objectId: "pump-1",
        displayName: "Pump 1",
        properties: {
          status: "ready"
        }
      },
      {
        objectTypeId: "Equipment",
        objectId: "valve-1",
        displayName: "Valve 1",
        properties: {
          status: "blocked"
        }
      }
    ];
    const service = createPlatformCoreToolService(
      process.cwd(),
      DEFAULT_PLATFORM_CORE_SERVICE_OPTIONS,
      { namespace: "platform-core-tools-test" },
      undefined,
      { objects: createStaticObjectService(records) }
    );

    const run = await service.run("agent.query_objects", verifiedAgentToolInput({
      objectTypeId: "Equipment",
      searchText: "pump",
      limit: 10
    }));

    assert.equal(run?.tool.name, "agent.query_objects");
    assert.match(run?.call.resultSummary ?? "", /Queried 1 Equipment object/);
    assert.equal((run?.result as { total?: number }).total, 1);
  });

  it("seals one bounded evidence pack across multiple configured object types", async () => {
    const records: PlatformObjectRecord[] = [
      { objectTypeId: "Vessel", objectId: "vessel-1", displayName: "Vessel 1", properties: {} },
      { objectTypeId: "PortCall", objectId: "call-1", displayName: "Port call 1", properties: {} },
      { objectTypeId: "PortCallProcessLog", objectId: "log-1", displayName: "Log 1", properties: {} }
    ];
    const service = createPlatformCoreToolService(
      process.cwd(),
      DEFAULT_PLATFORM_CORE_SERVICE_OPTIONS,
      { namespace: "platform-core-tools-test-multi-object-evidence" },
      undefined,
      { objects: createStaticObjectService(records) }
    );

    const run = await service.run("agent.query_objects", verifiedAgentToolInput({
      objectTypeIds: ["Vessel", "PortCall", "PortCallProcessLog"],
      allowedObjectTypeIds: ["Vessel", "PortCall", "PortCallProcessLog"],
      limit: 10
    }));
    const result = run?.result as {
      ok?: boolean;
      total?: number;
      items?: PlatformObjectRecord[];
      objectTypeIds?: string[];
      objectTypeSummaries?: Array<{ objectTypeId: string; total: number }>;
      scope?: string;
    };

    assert.equal(result.ok, true);
    assert.equal(result.total, 3);
    assert.deepEqual(result.objectTypeIds, ["Vessel", "PortCall", "PortCallProcessLog"]);
    assert.deepEqual(result.items?.map((record) => record.objectTypeId), ["Vessel", "PortCall", "PortCallProcessLog"]);
    assert.deepEqual(result.objectTypeSummaries, [
      { objectTypeId: "Vessel", total: 1 },
      { objectTypeId: "PortCall", total: 1 },
      { objectTypeId: "PortCallProcessLog", total: 1 }
    ]);
    assert.equal(result.scope, "current_project");
  });

  it("scopes agent object queries to the configured object data resource", async () => {
    const records: PlatformObjectRecord[] = [
      scopedSalesRecord("SO-1", "project-one", "resource-sales"),
      scopedSalesRecord("SO-2", "project-one", "resource-other"),
      scopedSalesRecord("SO-3", "project-two", "resource-sales"),
      {
        objectTypeId: "Sales",
        objectId: "SO-4",
        displayName: "Unbound Sale",
        properties: { order_id: "SO-4" }
      }
    ];
    const service = createPlatformCoreToolService(
      process.cwd(),
      DEFAULT_PLATFORM_CORE_SERVICE_OPTIONS,
      { namespace: "platform-core-tools-test-object-scope" },
      undefined,
      { objects: createStaticObjectService(records) }
    );

    const run = await service.run("agent.query_objects", verifiedAgentToolInput({
      projectId: "project-one",
      resourceId: "agent-resource-one",
      resourceType: "runtime-agent",
      objectResourceId: "resource-sales",
      objectResourceType: "dataset",
      objectTypeId: "Sales",
      filters: {
        order_id: "SO-1"
      },
      limit: 10
    }));

    assert.equal((run?.result as { total?: number }).total, 1);
    assert.equal(
      (run?.result as { items?: Array<{ objectId?: string }> }).items?.[0]?.objectId,
      "SO-1"
    );
  });

  it("passes verified agent actor access into object queries", async () => {
    let observedRequest: PlatformObjectQueryRequest | undefined;
    let observedAccess: PlatformObjectSetAccessRequest | undefined;
    const objectService = {
      query: async (request: PlatformObjectQueryRequest, access?: PlatformObjectSetAccessRequest) => {
        observedRequest = request;
        observedAccess = access;
        return {
          ok: true,
          kind: "object_query",
          generatedAt: "2026-06-08T00:00:00.000Z",
          objectTypeId: request.objectTypeId,
          query: request.query,
          queryMode: "sql",
          total: 0,
          items: [], page: { limit: Math.max(1, [].length), nextCursor: null },
          columns: [],
          rows: []
        } as const;
      }
    } as unknown as PlatformObjectService;
    const service = createPlatformCoreToolService(
      process.cwd(),
      DEFAULT_PLATFORM_CORE_SERVICE_OPTIONS,
      { namespace: "platform-core-tools-test-object-access" },
      undefined,
      { objects: objectService }
    );

    await service.run("agent.query_objects", verifiedAgentToolInput({
      actor: "user-one",
      credentialActor: {
        userId: "user-one",
        username: "user.one",
        displayName: "User One"
      },
      objectProjectId: "project-one",
      objectResourceId: "resource-sales",
      objectResourceType: "dataset",
      objectTypeId: "Sales",
      filters: {
        status: "ready"
      }
    }));

    assert.equal(observedRequest?.projectId, "project-one");
    assert.equal(observedRequest?.resourceId, "resource-sales");
    assert.equal(observedRequest?.resourceType, "dataset");
    assert.deepEqual(observedRequest?.filters, { status: "ready" });
    assert.deepEqual(observedAccess, {
      organizationId: "platform",
      spaceId: "platform-default",
      mode: "read",
      principal: {
        id: "user-one",
        displayName: "User One",
        roles: [],
        groups: [],
        permissions: [],
        source: "verified_session"
      },
      projectId: "project-one",
      scope: "project",
      resourceId: "resource-sales",
      resourceType: "dataset"
    });
  });

  it("rejects SQL, mixed query modes, and object types outside the agent binding", async () => {
    let objectQueryCount = 0;
    const objects = {
      query: async () => {
        objectQueryCount += 1;
        throw new Error("object service must not run for invalid agent input");
      }
    } as unknown as PlatformObjectService;
    const service = createPlatformCoreToolService(
      process.cwd(),
      DEFAULT_PLATFORM_CORE_SERVICE_OPTIONS,
      { namespace: "platform-core-tools-test-object-contract" },
      undefined,
      { objects }
    );

    const sql = await service.run("agent.query_objects", {
      objectTypeId: "PortCall",
      objectTypeIds: ["PortCall"],
      searchText: "SELECT * FROM PortCall"
    });
    const mixed = await service.run("agent.query_objects", {
      objectTypeId: "PortCall",
      objectTypeIds: ["PortCall"],
      searchText: "ready",
      filters: { status: "ready" }
    });
    const outsideBinding = await service.run("agent.query_objects", {
      objectTypeId: "Vessel",
      objectTypeIds: ["PortCall"],
      searchText: "JOLLY ROVER"
    });

    assert.equal(objectQueryCount, 0);
    assert.equal((sql?.result as { code?: string }).code, "invalid_object_query_contract");
    assert.match((sql?.result as { error?: string }).error ?? "", /SQL is not accepted/);
    assert.match((mixed?.result as { error?: string }).error ?? "", /exactly one query mode/);
    assert.match((outsideBinding?.result as { error?: string }).error ?? "", /not bound/);
  });

  it("prepares application variable patches from bound variable context", async () => {
    const service = createPlatformCoreToolService(
      process.cwd(),
      DEFAULT_PLATFORM_CORE_SERVICE_OPTIONS,
      { namespace: "platform-core-tools-test" }
    );

    const run = await service.run("agent.update_application_variable", {
      variableId: "agent-var-demo",
      name: "Selected object",
      value: "Sale",
      applicationVariables: [
        {
          variableId: "agent-var-demo",
          name: "Selected object",
          kind: "string",
          accessMode: "READ_WRITE"
        }
      ]
    });

    const result = run?.result as {
      ok?: boolean;
      patch?: { variableId?: string; name?: string; value?: unknown };
      selectedVariable?: { variableId?: string; name?: string } | null;
    };
    assert.equal(result.ok, true);
    assert.deepEqual(result.patch, {
      variableId: "agent-var-demo",
      name: "Selected object",
      value: "Sale"
    });
    assert.equal(result.selectedVariable?.variableId, "agent-var-demo");
  });

  it("rejects application variable patches for variables without explicit write access", async () => {
    const service = createPlatformCoreToolService(
      process.cwd(),
      DEFAULT_PLATFORM_CORE_SERVICE_OPTIONS,
      { namespace: "platform-core-tools-test-read-only" }
    );

    const run = await service.run("agent.update_application_variable", {
      variableId: "agent-var-read-only",
      value: "blocked",
      applicationVariables: [{
        variableId: "agent-var-read-only",
        name: "Read-only value",
        kind: "string",
        accessMode: "READ_ONLY"
      }]
    });

    const result = run?.result as { ok?: boolean; patch?: unknown; note?: string };
    assert.equal(result.ok, false);
    assert.equal(result.patch, undefined);
    assert.match(result.note ?? "", /READ_WRITE/);
  });

  it("reports missing host bridges instead of pretending unsupported tools ran", async () => {
    const service = createPlatformCoreToolService(
      process.cwd(),
      DEFAULT_PLATFORM_CORE_SERVICE_OPTIONS,
      { namespace: "platform-core-tools-test" }
    );

    const commands = await service.run("agent.commands", { command: "open-order" });
    const geotemporal = await service.run("agent.query_geotemporal_series", { seriesId: "asset-location" });

    assert.equal((commands?.result as { ok?: boolean }).ok, false);
    assert.equal((commands?.result as { requiredCapability?: string }).requiredCapability, "host_command_bridge");
    assert.equal((geotemporal?.result as { ok?: boolean }).ok, false);
    assert.equal((geotemporal?.result as { requiredProvider?: string }).requiredProvider, "geotemporal_series");
  });

  it("creates Vega chart artifacts from configured Agent Studio command inputs", async () => {
    const service = createPlatformCoreToolService(
      process.cwd(),
      DEFAULT_PLATFORM_CORE_SERVICE_OPTIONS,
      { namespace: "platform-core-tools-test" }
    );

    const run = await service.run("agent.commands", {
      commandId: "visualize_with_vega",
      title: "Units sold by category",
      rows: [
        { order_date: "2023-12-01", product_category: "Furniture", units_sold: 12 },
        { order_date: "2023-12-01", product_category: "Technology", units_sold: 8 },
        { order_date: "2023-12-02", product_category: "Furniture", units_sold: 10 }
      ],
      toolConfig: {
        commands: [
          { commandId: "visualize_with_vega", title: "Visualize with Vega" }
        ]
      }
    });

    const result = run?.result as {
      ok?: boolean;
      commandId?: string;
      artifact?: {
        kind?: string;
        title?: string;
        xField?: string;
        yField?: string;
        colorField?: string;
        data?: unknown[];
        spec?: { mark?: string | { type?: string } };
      };
    };
    assert.equal(result.ok, true);
    assert.equal(result.commandId, "visualize_with_vega");
    assert.equal(result.artifact?.kind, "vega_chart");
    assert.equal(result.artifact?.title, "Units sold by category");
    assert.equal(result.artifact?.xField, "order_date");
    assert.equal(result.artifact?.yField, "units_sold");
    assert.equal(result.artifact?.colorField, "product_category");
    assert.deepEqual(result.artifact?.spec?.mark, { type: "bar", tooltip: true });
    assert.equal(result.artifact?.data?.length, 3);
  });

  it("creates Vega chart artifacts from previous SQL tool results", async () => {
    const service = createPlatformCoreToolService(
      process.cwd(),
      DEFAULT_PLATFORM_CORE_SERVICE_OPTIONS,
      { namespace: "platform-core-tools-test" }
    );

    const run = await service.run("agent.commands", {
      commandId: "visualize_with_vega",
      previousToolCalls: [
        {
          name: "agent.query_objects",
          permission: "read",
          ok: true,
          resultPreview: {
            columns: ["order_date", "units_sold"],
            rows: [
              { order_date: "2023-12-01", units_sold: 12 },
              { order_date: "2023-12-02", units_sold: 18 }
            ]
          }
        }
      ],
      toolConfig: {
        activeCommandId: "visualize_with_vega",
        commands: [
          { commandId: "visualize_with_vega", title: "Visualize with Vega" }
        ]
      }
    });

    const result = run?.result as {
      ok?: boolean;
      artifact?: {
        kind?: string;
        source?: string;
        data?: unknown[];
        spec?: { data?: { values?: unknown[] } };
      };
    };
    assert.equal(result.ok, true);
    assert.equal(result.artifact?.kind, "vega_chart");
    assert.equal(result.artifact?.source, "previous_tool");
    assert.equal(result.artifact?.data?.length, 2);
    assert.equal(result.artifact?.spec?.data?.values?.length, 2);
  });

  it("creates Vega chart artifacts from previous Excel inspection results", async () => {
    const service = createPlatformCoreToolService(
      process.cwd(),
      DEFAULT_PLATFORM_CORE_SERVICE_OPTIONS,
      { namespace: "platform-core-tools-test" }
    );

    const run = await service.run("agent.commands", {
      commandId: "visualize_with_vega",
      previousToolCalls: [{
        name: "agent.inspect_excel",
        permission: "read",
        ok: true,
        resultPreview: {
          sheets: [{
            rowWindow: {
              rows: [
                { rowNumber: 1, 器械类别: "骨科植入类", "采购金额(万元)": "980" },
                { rowNumber: 2, 器械类别: "心血管介入类", "采购金额(万元)": "1250" },
                { rowNumber: 3, 器械类别: "骨科植入类", "采购金额(万元)": "870" }
              ]
            }
          }]
        }
      }],
      toolConfig: {
        activeCommandId: "visualize_with_vega",
        commands: [
          { commandId: "visualize_with_vega", title: "Visualize with Vega" }
        ]
      }
    });

    const result = run?.result as {
      ok?: boolean;
      artifact?: {
        kind?: string;
        source?: string;
        data?: unknown[];
        xField?: string;
        yField?: string;
        spec?: { encoding?: { x?: { aggregate?: string } } };
      };
    };
    assert.equal(result.ok, true);
    assert.equal(result.artifact?.kind, "vega_chart");
    assert.equal(result.artifact?.source, "previous_tool");
    assert.equal(result.artifact?.data?.length, 3);
    assert.equal(result.artifact?.xField, "器械类别");
    assert.equal(result.artifact?.yField, "采购金额(万元)");
    assert.equal(result.artifact?.spec?.encoding?.x?.aggregate, "sum");
  });

  it("prefers readable multi-row SQL results over final one-row aggregate results for Vega", async () => {
    const service = createPlatformCoreToolService(
      process.cwd(),
      DEFAULT_PLATFORM_CORE_SERVICE_OPTIONS,
      { namespace: "platform-core-tools-test" }
    );

    const run = await service.run("agent.commands", {
      commandId: "visualize_with_vega",
      previousToolCalls: [
        {
          name: "agent.query_objects",
          permission: "read",
          ok: true,
          resultPreview: {
            columns: ["product_name", "revenue_usd"],
            rows: [
              { product_name: "Mechanical Pencils", revenue_usd: 849.5 },
              { product_name: "Gel Pens", revenue_usd: 824.45 }
            ]
          }
        },
        {
          name: "agent.query_objects",
          permission: "read",
          ok: true,
          resultPreview: {
            columns: ["TotalSales"],
            rows: [
              { TotalSales: 6953.98 }
            ]
          }
        }
      ],
      toolConfig: {
        activeCommandId: "visualize_with_vega",
        commands: [
          { commandId: "visualize_with_vega", title: "Visualize with Vega" }
        ]
      }
    });

    const result = run?.result as {
      ok?: boolean;
      artifact?: {
        xField?: string;
        yField?: string;
        data?: unknown[];
        spec?: {
          encoding?: {
            x?: { field?: string };
            y?: { field?: string };
          };
        };
      };
    };
    assert.equal(result.ok, true);
    assert.equal(result.artifact?.xField, "product_name");
    assert.equal(result.artifact?.yField, "revenue_usd");
    assert.equal(result.artifact?.data?.length, 2);
    assert.equal(result.artifact?.spec?.encoding?.y?.field, "product_name");
    assert.equal(result.artifact?.spec?.encoding?.x?.field, "revenue_usd");
  });

  it("stores registered tool failures as failed tool runs", async () => {
    const persistence = createMemoryPlatformPersistence();
    const service = createPlatformCoreToolService(
      process.cwd(),
      DEFAULT_PLATFORM_CORE_SERVICE_OPTIONS,
      { namespace: "platform-core-tools-test" },
      persistence
    );

    const run = await service.runAndStore("agent.commands", {
      projectId: "project-one",
      resourceId: "agent-resource-one",
      resourceType: "runtime-agent"
    });

    assert.equal(run.ok, false);
    assert.equal(run.error, "host command bridge unavailable");
  });

  it("stores first-class project resource scope on tool results", async () => {
    const persistence = createMemoryPlatformPersistence();
    const service = createPlatformCoreToolService(
      process.cwd(),
      DEFAULT_PLATFORM_CORE_SERVICE_OPTIONS,
      { namespace: "platform-core-tools-test" },
      persistence
    );

    const run = await service.runAndStore("agent.commands", {
      commandId: "missing_bridge"
    }, {
      scope: {
        projectId: "project-one",
        resourceId: "agent-resource-one",
        resourceType: "runtime-agent"
      }
    });
    assert.ok(run.resultRef?.resultId);

    const record = await service.getResult(run.resultRef.resultId);
    assert.equal(record?.projectId, "project-one");
    assert.equal(record?.resourceId, "agent-resource-one");
    assert.equal(record?.resourceType, "runtime-agent");
    assert.deepEqual(record?.projectBinding, {
      projectId: "project-one",
      resourceId: "agent-resource-one",
      resourceType: "runtime-agent"
    });
  });

  it("inherits Agent tool-result tenants and lets verified scope override input", async () => {
    const persistence = createMemoryPlatformPersistence();
    const service = createPlatformCoreToolService(
      process.cwd(),
      DEFAULT_PLATFORM_CORE_SERVICE_OPTIONS,
      { namespace: "platform-core-tools-tenant-test" },
      persistence
    );
    const projectScope = {
      projectId: "project-one",
      resourceId: "agent-resource-one",
      resourceType: "runtime-agent"
    };

    const inherited = await service.runAndStore("agent.commands", {
      commandId: "missing_bridge",
      credentialActor: {
        organizationId: "org-agent",
        spaceId: "space-agent"
      }
    }, { scope: projectScope });
    assert.ok(inherited.resultRef?.resultId);
    assert.ok(await service.getResult(inherited.resultRef.resultId, {
      ...projectScope,
      organizationId: "org-agent",
      spaceId: "space-agent"
    }));
    assert.equal(await service.getResult(inherited.resultRef.resultId, {
      ...projectScope,
      organizationId: "org-other",
      spaceId: "space-other"
    }), null);

    const verified = await service.runAndStore("agent.commands", {
      commandId: "missing_bridge",
      organizationId: "org-spoofed",
      spaceId: "space-spoofed"
    }, {
      scope: {
        ...projectScope,
        organizationId: "org-verified",
        spaceId: "space-verified"
      }
    });
    assert.ok(verified.resultRef?.resultId);
    assert.ok(await service.getResult(verified.resultRef.resultId, {
      ...projectScope,
      organizationId: "org-verified",
      spaceId: "space-verified"
    }));
    assert.equal(await service.getResult(verified.resultRef.resultId, {
      ...projectScope,
      organizationId: "org-spoofed",
      spaceId: "space-spoofed"
    }), null);
  });

  it("requires explicit same-project Logic function bindings", async () => {
    const service = createPlatformCoreToolService(
      process.cwd(),
      DEFAULT_PLATFORM_CORE_SERVICE_OPTIONS,
      { namespace: "platform-core-tools-test" },
      undefined,
      { logic: () => logicService([logicFunction("logic.other", "project-two")]) }
    );

    const missing = await service.run("agent.call_function", { projectId: "project-one" });
    assert.equal((missing?.result as { ok?: boolean }).ok, false);
    assert.equal((missing?.result as { error?: string }).error, "logic functionId required");
    assert.deepEqual((missing?.result as { functions?: Array<{ id: string }> }).functions?.map((item) => item.id), []);

    const mismatched = await service.run("agent.call_function", {
      projectId: "project-one",
      functionId: "logic.other"
    });
    assert.equal((mismatched?.result as { ok?: boolean }).ok, false);
    assert.equal((mismatched?.result as { error?: string }).error, "logic function outside project scope");

    const resourceScopedService = createPlatformCoreToolService(
      process.cwd(),
      DEFAULT_PLATFORM_CORE_SERVICE_OPTIONS,
      { namespace: "platform-core-tools-test-resource-scope" },
      undefined,
      {
        logic: () => logicService([
          logicFunction("logic.resource-one", "project-one", "logic-resource-one"),
          logicFunction("logic.resource-two", "project-one", "logic-resource-two")
        ])
      }
    );
    const scopedMissing = await resourceScopedService.run("agent.call_function", {
      projectId: "project-one",
      logicResourceId: "logic-resource-one"
    });
    assert.deepEqual((scopedMissing?.result as { functions?: Array<{ id: string }> }).functions?.map((item) => item.id), [
      "logic.resource-one"
    ]);
    const resourceMismatched = await resourceScopedService.run("agent.call_function", {
      projectId: "project-one",
      logicResourceId: "logic-resource-one",
      functionId: "logic.resource-two"
    });
    assert.equal((resourceMismatched?.result as { ok?: boolean }).ok, false);
    assert.equal((resourceMismatched?.result as { error?: string }).error, "logic function outside project scope");
  });

  it("passes Agent Studio variables into matching Logic function inputs", async () => {
    let observedInput: Record<string, unknown> | undefined;
    let observedCredentialActor: unknown;
    const microportFunction: LogicFunctionDefinition = {
      ...logicFunction("logic.microport-compare", "project-one", "logic-resource-one"),
      inputs: [
        {
          id: "documentbundle",
          label: { default: "document_bundle" },
          type: "string",
          required: true
        },
        {
          id: "invoiceXlsx",
          label: { default: "invoice_xlsx" },
          type: "string",
          required: true
        }
      ]
    };
    const logic = {
      ...logicService([microportFunction]),
      previewFunction: async (request) => {
        observedInput = request.input;
        observedCredentialActor = request.credentialActor;
        return {
          ok: true,
          kind: "logic_preview",
          generatedAt: "2026-05-31T00:00:00.000Z",
          functionId: request.functionId,
          status: "completed",
          output: {},
          trace: [],
          problems: [],
          metrics: { durationMs: 0, tokens: { prompt: 0, completion: 0, total: 0 } }
        } as never;
      }
    } satisfies PlatformLogicService;
    const service = createPlatformCoreToolService(
      process.cwd(),
      DEFAULT_PLATFORM_CORE_SERVICE_OPTIONS,
      { namespace: "platform-core-tools-test-logic-inputs" },
      undefined,
      { logic: () => logic }
    );

    const run = await service.run("agent.call_function", {
      projectId: "project-one",
      logicResourceId: "logic-resource-one",
      functionId: "logic.microport-compare",
      actor: "runner",
      credentialActor: {
        userId: "platform-admin",
        username: "platform.admin@example.com",
        displayName: "Platform Admin"
      },
      query: "compare customs documents",
      invoice_xlsx: "invoice.xlsx evidence",
      variables: {
        documentBundle: "invoice.xlsx evidence\n报关单.pdf evidence"
      }
    });

    assert.equal((run?.result as { ok?: boolean }).ok, true);
    assert.deepEqual(observedCredentialActor, {
      userId: "platform-admin",
      username: "platform.admin@example.com",
      displayName: "Platform Admin"
    });
    assert.equal(observedInput?.query, "compare customs documents");
    assert.equal(observedInput?.invoiceXlsx, "invoice.xlsx evidence");
    assert.equal(observedInput?.documentbundle, "invoice.xlsx evidence\n报关单.pdf evidence");
    assert.deepEqual(observedInput?.variables, {
      documentBundle: "invoice.xlsx evidence\n报关单.pdf evidence"
    });
  });

  it("maps configured previous file evidence into missing Logic function inputs", async () => {
    let observedInput: Record<string, unknown> | undefined;
    const microportFunction: LogicFunctionDefinition = {
      ...logicFunction("logic.microport-compare", "project-one", "logic-resource-one"),
      inputs: [
        {
          id: "invoiceXlsx",
          label: { default: "invoice_xlsx" },
          type: "string",
          required: true
        },
        {
          id: "customsDeclarationPdf",
          label: { default: "customs_declaration_pdf" },
          type: "string",
          required: true
        }
      ]
    };
    const logic = {
      ...logicService([microportFunction]),
      previewFunction: async (request) => {
        observedInput = request.input;
        return {
          ok: true,
          kind: "logic_preview",
          generatedAt: "2026-05-31T00:00:00.000Z",
          functionId: request.functionId,
          status: "completed",
          output: {},
          trace: [],
          problems: [],
          metrics: { durationMs: 0, tokens: { prompt: 0, completion: 0, total: 0 } }
        } as never;
      }
    } satisfies PlatformLogicService;
    const service = createPlatformCoreToolService(
      process.cwd(),
      DEFAULT_PLATFORM_CORE_SERVICE_OPTIONS,
      { namespace: "platform-core-tools-test-logic-file-evidence" },
      undefined,
      { logic: () => logic }
    );

    const run = await service.run("agent.call_function", {
      projectId: "project-one",
      logicResourceId: "logic-resource-one",
      functionId: "logic.microport-compare",
      actor: "runner",
      query: "compare customs documents",
      invoice_xlsx: "explicit invoice evidence",
      toolConfig: {
        inputBindings: {
          invoiceXlsx: "invoice.xlsx",
          customsDeclarationPdf: "\u62a5\u5173\u5355.pdf"
        }
      },
      previousToolCalls: [
        {
          name: "agent.read_resource_file",
          permission: "read",
          ok: true,
          resultSummary: "Read invoice.xlsx.",
          resultPreview: {
            file: { fileName: "invoice.xlsx", mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" },
            extraction: { format: "xlsx" },
            textPreview: "[Sheet: Invoice]\nQTY(PCS)\tAmount (USD)"
          }
        },
        {
          name: "agent.read_resource_file",
          permission: "read",
          ok: true,
          resultSummary: "Read \u62a5\u5173\u5355.pdf.",
          resultPreview: {
            file: { fileName: "\u62a5\u5173\u5355.pdf", mimeType: "application/pdf" },
            extraction: { format: "pdf" },
            textPreview: "9018908000\nEXW\n77930/77930"
          }
        }
      ]
    });

    assert.equal((run?.result as { ok?: boolean }).ok, true);
    assert.equal(observedInput?.invoiceXlsx, "explicit invoice evidence");
    assert.match(String(observedInput?.customsDeclarationPdf ?? ""), /fileName: \u62a5\u5173\u5355\.pdf/);
    assert.match(String(observedInput?.customsDeclarationPdf ?? ""), /textPreview:\n9018908000\nEXW/);
    assert.doesNotMatch(String(observedInput?.customsDeclarationPdf ?? ""), /\[Sheet: Invoice\]/);
  });

  it("maps explicit Agent inputBindings into Logic inputs and serializes structured string evidence", async () => {
    let observedInput: Record<string, unknown> | undefined;
    const policyFunction: LogicFunctionDefinition = {
      ...logicFunction("logic.school-policy", "project-one", "logic-resource-one"),
      inputs: [
        { id: "question", label: { default: "question" }, type: "string", required: true },
        { id: "audiencerole", label: { default: "audienceRole" }, type: "string", required: true },
        { id: "retrievedpolicyclauses", label: { default: "retrievedPolicyClauses" }, type: "string", required: true },
        { id: "retrievalmetadata", label: { default: "retrievalMetadata" }, type: "string", required: true }
      ]
    };
    const logic = {
      ...logicService([policyFunction]),
      previewFunction: async (request) => {
        observedInput = request.input;
        return {
          ok: true,
          kind: "logic_preview",
          generatedAt: "2026-08-08T00:00:00.000Z",
          functionId: request.functionId,
          status: "completed",
          output: {},
          trace: [],
          problems: [],
          metrics: { durationMs: 0, tokens: { prompt: 0, completion: 0, total: 0 } }
        } as never;
      }
    } satisfies PlatformLogicService;
    const service = createPlatformCoreToolService(
      process.cwd(),
      DEFAULT_PLATFORM_CORE_SERVICE_OPTIONS,
      { namespace: "platform-core-tools-test-logic-input-bindings" },
      undefined,
      { logic: () => logic }
    );

    const run = await service.run("agent.call_function", {
      projectId: "project-one",
      logicResourceId: "logic-resource-one",
      functionId: "logic.school-policy",
      actor: "runner",
      query: "Can this be written to CRM?",
      variables: { audienceRole: "admissions" },
      inputBindings: {
        question: "Can this be written to CRM?",
        retrievedPolicyClauses: [{ clauseId: "DATA-4.1", content: "Approval required." }],
        retrievalMetadata: { datasetId: "dataset-policy", synthetic: true }
      }
    });

    assert.equal((run?.result as { ok?: boolean }).ok, true);
    assert.equal(observedInput?.question, "Can this be written to CRM?");
    assert.equal(observedInput?.audiencerole, "admissions");
    assert.equal(observedInput?.retrievedpolicyclauses, JSON.stringify([{ clauseId: "DATA-4.1", content: "Approval required." }]));
    assert.equal(observedInput?.retrievalmetadata, JSON.stringify({ datasetId: "dataset-policy", synthetic: true }));
  });

  it("returns bounded Agent-facing previews for Logic function calls while storing the raw result", async () => {
    const rawReport = "raw customs declaration row with price 93.2900 and model TFSNO8537\n".repeat(600);
    const logic = {
      ...logicService([logicFunction("logic.microport-compare", "project-one", "logic-resource-one")]),
      previewFunction: async (request) => ({
        ok: true,
        preview: true,
        generatedAt: "2026-05-31T00:00:00.000Z",
        run: {
          runId: "logic-run-compact-preview",
          functionId: request.functionId,
          projectId: "project-one",
          resourceId: "logic-resource-one",
          status: "completed",
          mode: "read_only",
          actor: request.actor,
          startedAt: "2026-05-31T00:00:00.000Z",
          completedAt: "2026-05-31T00:00:00.025Z",
          input: request.input,
          outputs: {
            report: rawReport
          },
          blocks: [{
            blockId: "compare-block",
            kind: "use_llm",
            status: "completed",
            outputKey: "report",
            outputPreview: rawReport,
            durationMs: 25,
            tokenUsage: { inputTokens: 120, outputTokens: 80, totalTokens: 200 }
          }],
          trace: [],
          problems: [],
          proposalRequired: false,
          audit: { toolCalls: 0, actionProposals: 0, llmBlocks: 1 }
        }
      } as never)
    } satisfies PlatformLogicService;
    const service = createPlatformCoreToolService(
      process.cwd(),
      DEFAULT_PLATFORM_CORE_SERVICE_OPTIONS,
      { namespace: "platform-core-tools-test-logic-compact-preview" },
      createMemoryPlatformPersistence(),
      { logic: () => logic }
    );

    const response = await service.runAndStore("agent.call_function", {
      projectId: "project-one",
      logicResourceId: "logic-resource-one",
      functionId: "logic.microport-compare",
      actor: "runner",
      query: "compare files"
    }, {
      scope: {
        projectId: "project-one",
        resourceId: "logic-resource-one",
        resourceType: "logic-function"
      }
    });

    assert.equal(response.ok, true);
    assert.equal((response.resultPreview as { agentFacingPreview?: boolean }).agentFacingPreview, true);
    const renderedPreview = JSON.stringify(response.resultPreview);
    assert.equal(renderedPreview.includes(rawReport), false);
    assert.match(renderedPreview, /Bounded Logic output preview/);
    assert.match(renderedPreview, /rawResultStored/);
    assert.ok(renderedPreview.length < 8_000);

    assert.ok(response.resultRef?.resultId);
    const stored = await service.getResult(response.resultRef.resultId, {
      projectId: "project-one",
      resourceId: "logic-resource-one",
      resourceType: "logic-function"
    });
    assert.match(JSON.stringify(stored?.result), /raw customs declaration row with price/);
  });

  it("backs Agent Studio Data Connection discovery with the Data Connection registry", async () => {
    let observedProjectListAccess: PlatformProjectAccessOptions | undefined;
    const observedRegistryScopes: unknown[] = [];
    const projects = {
      listProjects: async (options?: { limit?: number; status?: string | null } & PlatformProjectAccessOptions) => {
        observedProjectListAccess = options;
        return {
          ok: true,
          kind: "platform_projects",
          generatedAt: "2026-06-19T00:00:00.000Z",
          total: 2,
          items: [{
            projectId: "project-one",
            name: "Project One",
            portfolio: "Core",
            icon: "folder",
            role: "member",
            status: "active",
            createdAt: "2026-06-19T00:00:00.000Z",
            createdBy: "operator-1",
            updatedAt: "2026-06-19T00:00:00.000Z",
            updatedBy: "operator-1",
            tags: [],
            members: []
          }, {
            projectId: "project-two",
            name: "Project Two",
            portfolio: "Core",
            icon: "folder",
            role: "member",
            status: "active",
            createdAt: "2026-06-19T00:00:00.000Z",
            createdBy: "operator-1",
            updatedAt: "2026-06-19T00:00:00.000Z",
            updatedBy: "operator-1",
            tags: [],
            members: []
          }],
          page: { limit: 100, nextCursor: null }};
      }
    } as Partial<PlatformProjectService> as PlatformProjectService;
    const dataConnection = {
      registry: async (scope) => {
        observedRegistryScopes.push(scope);
        return dataConnectionRegistry(scope?.projectId ?? "global");
      }
    } satisfies Pick<PlatformDataConnectionService, "registry">;
    const service = createPlatformCoreToolService(
      process.cwd(),
      DEFAULT_PLATFORM_CORE_SERVICE_OPTIONS,
      { namespace: "platform-core-tools-test-data-connection-list" },
      undefined,
      {
        dataConnection: () => dataConnection,
        projects: () => projects
      }
    );

    const run = await service.run("agent.list_data_connections", {
      scope: "account",
      limit: 5,
      credentialActor: {
        userId: "operator-1",
        organizationId: "org-route",
        spaceId: "space-route",
        teamIds: ["ops-team"]
      }
    });
    const result = run?.result as {
      ok?: boolean;
      scope?: string;
      projectIds?: string[];
      summary?: {
        sourceInstances?: number;
        syncs?: number;
        agents?: number;
        webhooks?: number;
        blocked?: number;
      };
      sourceInstances?: Array<{ instanceId?: string; credentialBoundary?: { configured?: boolean; status?: string } }>;
      syncs?: Array<{ id?: string; status?: string }>;
      webhooks?: Array<{ id?: string; execution?: { authMode?: string } }>;
      governance?: { credentialStorage?: string; writebackPolicy?: string };
      gaps?: string[];
      nextActions?: string[];
    };

    assert.equal(run?.tool.name, "agent.list_data_connections");
    assert.equal(observedProjectListAccess?.actor, "operator-1");
    assert.deepEqual(observedProjectListAccess?.actorGroups, ["ops-team"]);
    assert.equal(observedProjectListAccess?.organizationId, "org-route");
    assert.equal(observedProjectListAccess?.spaceId, "space-route");
    assert.deepEqual(observedRegistryScopes, [{
      actor: "operator-1",
      actorGroups: ["ops-team"],
      organizationId: "org-route",
      spaceId: "space-route",
      projectId: "project-one"
    }, {
      actor: "operator-1",
      actorGroups: ["ops-team"],
      organizationId: "org-route",
      spaceId: "space-route",
      projectId: "project-two"
    }]);
    assert.equal(result.ok, true);
    assert.equal(result.scope, "account");
    assert.deepEqual(result.projectIds, ["project-one", "project-two"]);
    assert.equal(result.summary?.sourceInstances, 2);
    assert.equal(result.summary?.syncs, 2);
    assert.equal(result.summary?.agents, 2);
    assert.equal(result.summary?.webhooks, 2);
    assert.equal(result.summary?.blocked, 0);
    assert.deepEqual(result.sourceInstances?.map((source) => [source.instanceId, source.credentialBoundary?.configured, source.credentialBoundary?.status]), [
      ["project-one-source-instance", true, "configured"],
      ["project-two-source-instance", true, "configured"]
    ]);
    assert.deepEqual(result.syncs?.map((sync) => [sync.id, sync.status]), [
      ["project-one-sync", "ready"],
      ["project-two-sync", "ready"]
    ]);
    assert.deepEqual(result.webhooks?.map((webhook) => [webhook.id, webhook.execution?.authMode]), [
      ["project-one-webhook", "source_credential_ref"],
      ["project-two-webhook", "source_credential_ref"]
    ]);
    assert.match(result.governance?.credentialStorage ?? "", /platform secret store/);
    assert.deepEqual(result.gaps, []);
    assert.deepEqual(result.nextActions, ["Monitor project-one sync freshness.", "Monitor project-two sync freshness."]);
    assert.match(run?.call.resultSummary ?? "", /Listed 2 visible Data Connection source instance/);
  });

  it("backs Agent Studio Pipeline discovery with graph and workspace services", async () => {
    let observedProjectListAccess: PlatformProjectAccessOptions | undefined;
    const observedResourceSearches: unknown[] = [];
    const observedGraphRequests: Array<{ request: unknown; filters: unknown }> = [];
    const observedWorkspaceFilters: unknown[] = [];
    const projects = {
      listProjects: async (options?: { limit?: number; status?: string | null } & PlatformProjectAccessOptions) => {
        observedProjectListAccess = options;
        return {
          ok: true,
          kind: "platform_projects",
          generatedAt: "2026-06-19T00:00:00.000Z",
          total: 2,
          items: [projectRecord("project-one", "Project One"), projectRecord("project-two", "Project Two")],
          page: { limit: 100, nextCursor: null }};
      },
      searchResources: async (options?: {
        limit?: number;
        projectIds?: readonly string[];
        resourceType?: string | null;
        status?: string | null;
      } & PlatformProjectAccessOptions) => {
        observedResourceSearches.push(options);
        return {
          ok: true,
          kind: "platform_project_resources",
          generatedAt: "2026-06-19T00:00:00.000Z",
          total: 2,
          items: (options?.projectIds ?? []).map((projectId) => ({
            projectId,
            resourceId: `${projectId}-pipeline`,
            name: `${projectId} Pipeline`,
            kind: "workspace",
            resourceType: "data-pipeline",
            section: "pipeline",
            status: "active",
            icon: "pipeline",
            createdAt: "2026-06-19T00:00:00.000Z",
            createdBy: "operator-1",
            updatedAt: "2026-06-19T00:00:00.000Z",
            updatedBy: "operator-1",
            tags: ["pipeline"]
          })),
          page: { limit: 100, nextCursor: null }};
      },
      listResources: async () => {
        throw new Error("pipeline discovery should use batched project-resource projection search");
      }
    } as Partial<PlatformProjectService> as PlatformProjectService;
    const pipelineGraph = (projectId: string): PipelineGraphResponse => ({
      ok: true,
      kind: "pipeline_graph",
      generatedAt: "2026-06-19T00:00:00.000Z",
      query: "supplier",
      nodes: [{
        id: `source:${projectId}-source`,
        kind: "source",
        label: `${projectId} source`,
        subtitle: "database",
        status: "ready",
        x: 0,
        y: 0,
        sourceId: `${projectId}-source`,
        payload: {} as PipelineGraphResponse["nodes"][number]["payload"],
        provenance: { sourceContract: "test.source", confidence: "declared" }
      }, {
        id: `sync:${projectId}-sync`,
        kind: "sync",
        label: `${projectId} sync`,
        subtitle: "incremental",
        status: "ready",
        x: 1,
        y: 0,
        sourceId: `${projectId}-source`,
        syncId: `${projectId}-sync`,
        payload: {} as PipelineGraphResponse["nodes"][number]["payload"],
        provenance: { sourceContract: "test.sync", confidence: "declared" }
      }, {
        id: `output:${projectId}-ontology`,
        kind: "output",
        label: `${projectId} ontology`,
        subtitle: "1 sync contract",
        status: "ready",
        x: 2,
        y: 0,
        target: `${projectId}-ontology`,
        payload: { target: `${projectId}-ontology`, syncs: [] },
        provenance: { sourceContract: "test.output", confidence: "derived" }
      }],
      edges: [{
        id: `edge:${projectId}-source-sync`,
        from: `source:${projectId}-source`,
        to: `sync:${projectId}-sync`,
        status: "ready",
        relationType: "source_syncs_to_output",
        provenance: { sourceContract: "test.sourceId", confidence: "declared" }
      }, {
        id: `edge:${projectId}-sync-output`,
        from: `sync:${projectId}-sync`,
        to: `output:${projectId}-ontology`,
        status: "ready",
        relationType: "sync_materializes_output",
        provenance: { sourceContract: "test.target", confidence: "declared" }
      }],
      outputs: [{ target: `${projectId}-ontology`, syncs: [] }],
      summary: { sources: 1, syncs: 1, outputs: 1, joins: 0, trainedModels: 0 },
      provenance: { providers: ["test-pipeline"], diagnostics: [`${projectId} graph diagnostic`] }
    });
    const pipelineWorkspace = (projectId: string): PipelineWorkspaceResponse => ({
      ok: true,
      kind: "pipeline_workspace",
      generatedAt: "2026-06-19T00:00:00.000Z",
      persisted: true,
      projectBinding: {
        projectId,
        resourceId: `${projectId}-pipeline`,
        resourceType: "data-pipeline",
        resourceName: `${projectId} Pipeline`
      },
      resource: {
        projectId,
        resourceId: `${projectId}-pipeline`,
        resourceType: "data-pipeline",
        name: `${projectId} Pipeline`,
        status: "active",
        updatedAt: "2026-06-19T00:00:00.000Z"
      },
      workspace: {
        version: 1,
        projectBinding: {
          projectId,
          resourceId: `${projectId}-pipeline`,
          resourceType: "data-pipeline",
          resourceName: `${projectId} Pipeline`
        },
        layout: { pipelineStarted: true, localDeploymentStatus: "dirty", activeNodeId: `source:${projectId}-source` },
        localUploads: [],
        localTransforms: [{
          id: `${projectId}-clean`,
          sourceNodeId: `source:${projectId}-source`,
          label: "Clean supplier rows",
          createdAt: "2026-06-19T00:00:00.000Z",
          steps: [{ id: "trim", kind: "trimWhitespace", columnKey: "name" }],
          preview: {
            kind: "tabular",
            fileName: "supplier.csv",
            sizeBytes: 100,
            columns: [],
            rows: [],
            rowCount: 0,
            datasetName: "supplier"
          }
        }],
        localJoins: [],
        localOutputs: [],
        deployment: { status: "dirty" }
      }
    });
    const pipeline = {
      graph: async (request, filters) => {
        observedGraphRequests.push({ request, filters });
        return pipelineGraph(filters?.projectId ?? "global");
      },
      workspace: async (filters) => {
        observedWorkspaceFilters.push(filters);
        return pipelineWorkspace(filters?.projectId ?? "global");
      }
    } satisfies Pick<PlatformPipelineService, "graph" | "workspace">;
    const service = createPlatformCoreToolService(
      process.cwd(),
      DEFAULT_PLATFORM_CORE_SERVICE_OPTIONS,
      { namespace: "platform-core-tools-test-pipelines" },
      undefined,
      {
        pipeline: () => pipeline,
        projects: () => projects
      }
    );

    const run = await service.run("agent.list_pipelines", {
      scope: "account",
      query: "supplier",
      includeWorkspace: true,
      limit: 5,
      credentialActor: {
        userId: "operator-1",
        organizationId: "org-route",
        spaceId: "space-route",
        teamIds: ["ops-team"]
      }
    });
    const result = run?.result as {
      ok?: boolean;
      scope?: string;
      projectIds?: string[];
      pipelineResourceCount?: number;
      graphCount?: number;
      workspaceCount?: number;
      summary?: { sources?: number; syncs?: number; outputs?: number; nodes?: number; edges?: number };
      pipelineResources?: Array<{ resourceId?: string; name?: string }>;
      graphs?: Array<{ nodeCount?: number; edgeCount?: number; outputs?: Array<{ target?: string }> }>;
      workspaces?: Array<{ localTransformCount?: number; deployment?: { status?: string } }>;
    };

    assert.equal(run?.tool.name, "agent.list_pipelines");
    assert.equal(observedProjectListAccess?.actor, "operator-1");
    assert.deepEqual(observedProjectListAccess?.actorGroups, ["ops-team"]);
    assert.equal(observedProjectListAccess?.organizationId, "org-route");
    assert.equal(observedProjectListAccess?.spaceId, "space-route");
    assert.deepEqual(observedResourceSearches, [{
      limit: 200,
      projectIds: ["project-one", "project-two"],
      resourceType: "data-pipeline",
      status: null,
      actor: "operator-1",
      actorGroups: ["ops-team"],
      organizationId: "org-route",
      spaceId: "space-route"
    }]);
    assert.deepEqual(observedGraphRequests.map((query) => query.filters), [{
      actor: "operator-1",
      actorGroups: ["ops-team"],
      organizationId: "org-route",
      spaceId: "space-route",
      projectId: "project-one"
    }, {
      actor: "operator-1",
      actorGroups: ["ops-team"],
      organizationId: "org-route",
      spaceId: "space-route",
      projectId: "project-two"
    }]);
    assert.deepEqual(observedGraphRequests.map((query) => query.request), [
      { query: "supplier", limit: 5 },
      { query: "supplier", limit: 5 }
    ]);
    assert.deepEqual(observedWorkspaceFilters, [{
      actor: "operator-1",
      actorGroups: ["ops-team"],
      organizationId: "org-route",
      spaceId: "space-route",
      projectId: "project-one",
      resourceId: "project-one-pipeline",
      resourceType: "data-pipeline"
    }, {
      actor: "operator-1",
      actorGroups: ["ops-team"],
      organizationId: "org-route",
      spaceId: "space-route",
      projectId: "project-two",
      resourceId: "project-two-pipeline",
      resourceType: "data-pipeline"
    }]);
    assert.equal(result.ok, true);
    assert.equal(result.scope, "account");
    assert.deepEqual(result.projectIds, ["project-one", "project-two"]);
    assert.equal(result.pipelineResourceCount, 2);
    assert.equal(result.graphCount, 2);
    assert.equal(result.workspaceCount, 2);
    assert.equal(result.summary?.sources, 2);
    assert.equal(result.summary?.syncs, 2);
    assert.equal(result.summary?.outputs, 2);
    assert.equal(result.summary?.nodes, 6);
    assert.equal(result.summary?.edges, 4);
    assert.deepEqual(result.pipelineResources?.map((resource) => [resource.resourceId, resource.name]), [
      ["project-one-pipeline", "project-one Pipeline"],
      ["project-two-pipeline", "project-two Pipeline"]
    ]);
    assert.deepEqual(result.graphs?.map((graph) => [graph.nodeCount, graph.edgeCount, graph.outputs?.[0]?.target]), [
      [3, 2, "project-one-ontology"],
      [3, 2, "project-two-ontology"]
    ]);
    assert.deepEqual(result.workspaces?.map((workspace) => [workspace.localTransformCount, workspace.deployment?.status]), [
      [1, "dirty"],
      [1, "dirty"]
    ]);
    assert.match(run?.call.resultSummary ?? "", /Listed 2 data-pipeline resource/);
  });

  it("does not fan out Pipeline discovery after projection search errors", async () => {
    let listResourcesCalls = 0;
    const projects = {
      listProjects: async () => ({
        ok: true,
        kind: "platform_projects",
        generatedAt: "2026-06-19T00:00:00.000Z",
        total: 2,
        items: [projectRecord("project-one", "Project One"), projectRecord("project-two", "Project Two")],
        page: { limit: 100, nextCursor: null }}),
      searchResources: async () => {
        throw new Error("pipeline projection search failed");
      },
      listResources: async () => {
        listResourcesCalls += 1;
        throw new Error("pipeline projection errors must not list project resources");
      }
    } as Partial<PlatformProjectService> as PlatformProjectService;
    const service = createPlatformCoreToolService(
      process.cwd(),
      DEFAULT_PLATFORM_CORE_SERVICE_OPTIONS,
      { namespace: "platform-core-tools-test-pipeline-projection-error" },
      undefined,
      {
        projects: () => projects,
        pipeline: () => ({
          graph: async () => {
            throw new Error("pipeline graph should not run when resource projection fails");
          }
        } as never)
      }
    );

    const run = await service.run("agent.list_pipelines", {
      scope: "account",
      projectLimit: 2,
      resourceLimit: 5
    });
    const result = run?.result as { ok?: boolean; error?: string };

    assert.equal(run?.tool.name, "agent.list_pipelines");
    assert.equal(listResourcesCalls, 0);
    assert.equal(result.ok, false);
    assert.equal(result.error, "pipeline projection search failed");
    assert.match(run?.call.resultSummary ?? "", /Pipeline catalog failed/);
  });

  it("does not fan out Pipeline discovery when projection search is not attached", async () => {
    let listResourcesCalls = 0;
    const projects = {
      listProjects: async () => ({
        ok: true,
        kind: "platform_projects",
        generatedAt: "2026-06-19T00:00:00.000Z",
        total: 2,
        items: [projectRecord("project-one", "Project One"), projectRecord("project-two", "Project Two")],
        page: { limit: 100, nextCursor: null }}),
      listResources: async () => {
        listResourcesCalls += 1;
        throw new Error("missing pipeline projection search must not list project resources");
      }
    } as Partial<PlatformProjectService> as PlatformProjectService;
    const service = createPlatformCoreToolService(
      process.cwd(),
      DEFAULT_PLATFORM_CORE_SERVICE_OPTIONS,
      { namespace: "platform-core-tools-test-pipeline-missing-projection" },
      undefined,
      {
        projects: () => projects,
        pipeline: () => ({
          graph: async () => {
            throw new Error("pipeline graph should not run for this missing-projection test");
          }
        } as never)
      }
    );

    const run = await service.run("agent.list_pipelines", {
      scope: "account",
      includeGraph: false,
      includeWorkspace: false,
      projectLimit: 2,
      resourceLimit: 5
    });
    const result = run?.result as { ok?: boolean; pipelineResourceCount?: number; graphCount?: number; workspaceCount?: number };

    assert.equal(run?.tool.name, "agent.list_pipelines");
    assert.equal(listResourcesCalls, 0);
    assert.equal(result.ok, true);
    assert.equal(result.pipelineResourceCount, 0);
    assert.equal(result.graphCount, 0);
    assert.equal(result.workspaceCount, 0);
  });

  it("backs Agent Studio Foundry Config discovery with draft, workspace, and overlay approval services", async () => {
    let observedProjectListAccess: PlatformProjectAccessOptions | undefined;
    const observedDraftOptions: unknown[] = [];
    const observedWorkspaceOptions: unknown[] = [];
    const observedApprovalOptions: unknown[] = [];
    const projects = {
      listProjects: async (options?: { limit?: number; status?: string | null } & PlatformProjectAccessOptions) => {
        observedProjectListAccess = options;
        return {
          ok: true,
          kind: "platform_projects",
          generatedAt: "2026-06-19T00:00:00.000Z",
          total: 2,
          items: ["project-one", "project-two"].map((projectId) => ({
            projectId,
            name: projectId,
            portfolio: "Core",
            icon: "folder",
            role: "member" as const,
            status: "active" as const,
            createdAt: "2026-06-19T00:00:00.000Z",
            createdBy: "operator-1",
            updatedAt: "2026-06-19T00:00:00.000Z",
            updatedBy: "operator-1",
            tags: [],
            members: []
          })),
          page: { limit: 100, nextCursor: null }};
      }
    } as Partial<PlatformProjectService> as PlatformProjectService;
    const draft = (projectId: string, status: FoundryConfigDraftRecord["status"]): FoundryConfigDraftRecord => ({
      draftId: `${projectId}-ontology-${status}`,
      kind: projectId === "project-one" ? "ontology_object_type" : "governance",
      title: `${projectId} ontology change`,
      status,
      revision: 2,
      createdAt: "2026-06-19T00:00:00.000Z",
      updatedAt: projectId === "project-one" ? "2026-06-19T02:00:00.000Z" : "2026-06-19T01:00:00.000Z",
      createdBy: "operator-1",
      projectId,
      resourceId: `${projectId}-ontology`,
      resourceType: "ontology",
      resourceName: `${projectId} ontology`,
      projectBinding: {
        projectId,
        resourceId: `${projectId}-ontology`,
        resourceType: "ontology",
        resourceName: `${projectId} ontology`
      },
      payload: { objectTypeId: `${projectId}.Supplier` },
      notes: ["route-visible config draft"],
      validation: {
        ok: status !== "in_review",
        checkedAt: "2026-06-19T00:30:00.000Z",
        errors: status === "in_review" ? ["missing ownership policy"] : [],
        warnings: ["review writeback policy"],
        promotion: {
          ok: status !== "in_review",
          generatedAt: "2026-06-19T00:30:00.000Z",
          draftId: `${projectId}-ontology-${status}`,
          draftKind: "ontology_object_type",
          summary: {
            objectTypes: 1,
            links: 0,
            dataSources: 0,
            sourceMappings: 0,
            queryPatterns: 0,
            sharedProperties: 0,
            groups: 0,
            interfaces: 0,
            valueTypes: 0,
            ontologyCodeRepositories: 0,
            errors: status === "in_review" ? 1 : 0,
            warnings: 1
          },
          promoted: {
            objectTypeIds: [`${projectId}.Supplier`],
            linkIds: [],
            dataSourceIds: [],
            sourceMappingIds: [],
            queryPatternIds: [],
            sharedPropertyIds: [],
            groupIds: [],
            interfaceIds: [],
            valueTypeIds: [],
            ontologyCodeRepositoryIds: []
          },
          issues: []
        }
      },
      ...(status === "in_review"
        ? {
            review: {
              requestedBy: "operator-1",
              requestedAt: "2026-06-19T00:45:00.000Z",
              reviewer: "architect-1",
              changeTicket: "CFG-123"
            }
          }
        : {}),
      ...(status === "published"
        ? {
            publishedAt: "2026-06-19T01:30:00.000Z",
            publishedBy: "architect-1",
            publishedVersion: "cfg-v2"
          }
        : {})
    });
    const workspace = (projectId: string): FoundryConfigWorkspaceResponse => {
      const drafts = [projectId === "project-one" ? draft(projectId, "in_review") : draft(projectId, "published")];
      return {
        ok: true,
        kind: "foundry_config_workspace",
        generatedAt: "2026-06-19T03:00:00.000Z",
        root: "foundry-config-test",
        summary: {
          total: drafts.length,
          draft: 0,
          validated: 0,
          in_review: drafts.filter((item) => item.status === "in_review").length,
          published: drafts.filter((item) => item.status === "published").length,
          rejected: 0
        },
        latestPublished: {
          version: projectId === "project-two" ? "cfg-v2" : "cfg-v1",
          publishedAt: "2026-06-19T01:30:00.000Z"
        },
        drafts,
        capabilities: ["ontology-overlays", "review-workflow"],
        nextActions: [`Review ${projectId} config drift`]
      };
    };
    const approval: FoundryConfigOntologyOverlayApprovalRecord = {
      approvalId: "approval-1",
      kind: "foundry_config_ontology_overlay_approval",
      status: "approved",
      createdAt: "2026-06-19T00:00:00.000Z",
      updatedAt: "2026-06-19T00:00:00.000Z",
      approvedAt: "2026-06-19T00:00:00.000Z",
      approvedBy: "architect-1",
      changeTicket: "CFG-456",
      notes: ["approved import"],
      artifact: {
        artifactId: "artifact-1",
        digestAlgorithm: "sha256",
        digest: "abc123",
        digestVerified: true,
        signaturePolicy: "optional",
        signatureConfigured: true,
        signatureProvided: true,
        signatureVerified: true
      },
      preview: {
        generatedAt: "2026-06-19T00:00:00.000Z",
        overlays: 2,
        promoted: {
          objectTypeIds: ["Supplier"],
          linkIds: [],
          dataSourceIds: [],
          sourceMappingIds: [],
          queryPatternIds: [],
          sharedPropertyIds: [],
          groupIds: [],
          interfaceIds: [],
          valueTypeIds: [],
          ontologyCodeRepositoryIds: []
        },
        diff: { added: 1, updated: 1, deleted: 0, unchanged: 0, total: 2 },
        warnings: []
      }
    };
    const foundryConfig = {
      workspace: async (options) => {
        observedWorkspaceOptions.push(options);
        return workspace(options?.projectId ?? "global");
      },
      listDrafts: async (options) => {
        observedDraftOptions.push(options);
        return [options.projectId === "project-one" ? draft("project-one", "in_review") : draft("project-two", "published")];
      },
      listOntologyOverlayApprovals: async (options) => {
        observedApprovalOptions.push(options);
        return [approval];
      }
    } satisfies Pick<PlatformFoundryConfigService, "workspace" | "listDrafts" | "listOntologyOverlayApprovals">;
    const service = createPlatformCoreToolService(
      process.cwd(),
      DEFAULT_PLATFORM_CORE_SERVICE_OPTIONS,
      { namespace: "platform-core-tools-test-foundry-config" },
      undefined,
      {
        foundryConfig: () => foundryConfig,
        projects: () => projects
      }
    );

    const run = await service.run("agent.list_foundry_config", {
      scope: "account",
      limit: 5,
      credentialActor: {
        userId: "operator-1",
        organizationId: "org-route",
        spaceId: "space-route",
        teamIds: ["ops-team"]
      }
    });
    const result = run?.result as {
      ok?: boolean;
      scope?: string;
      projectIds?: string[];
      draftCount?: number;
      workspaceCount?: number;
      approvalCount?: number;
      summary?: {
        total?: number;
        inReview?: number;
        published?: number;
        validationErrors?: number;
        validationWarnings?: number;
        approvalCount?: number;
      };
      drafts?: Array<{ draftId?: string; status?: string; review?: { changeTicket?: string } }>;
      workspaces?: Array<{ draftCount?: number; latestPublished?: Record<string, unknown> }>;
      approvals?: Array<{ approvalId?: string; artifactId?: string; signatureVerified?: boolean }>;
    };

    assert.equal(run?.tool.name, "agent.list_foundry_config");
    assert.equal(observedProjectListAccess?.actor, "operator-1");
    assert.deepEqual(observedProjectListAccess?.actorGroups, ["ops-team"]);
    assert.deepEqual(observedDraftOptions, [
      { limit: 5, organizationId: "org-route", projectId: "project-one", spaceId: "space-route" },
      { limit: 5, organizationId: "org-route", projectId: "project-two", spaceId: "space-route" }
    ]);
    assert.deepEqual(observedWorkspaceOptions, [
      { organizationId: "org-route", projectId: "project-one", spaceId: "space-route" },
      { organizationId: "org-route", projectId: "project-two", spaceId: "space-route" }
    ]);
    assert.deepEqual(observedApprovalOptions, [{ limit: 5, organizationId: "org-route", spaceId: "space-route" }]);
    assert.equal(result.ok, true);
    assert.equal(result.scope, "account");
    assert.deepEqual(result.projectIds, ["project-one", "project-two"]);
    assert.equal(result.draftCount, 2);
    assert.equal(result.workspaceCount, 2);
    assert.equal(result.approvalCount, 1);
    assert.equal(result.summary?.inReview, 1);
    assert.equal(result.summary?.published, 1);
    assert.equal(result.summary?.validationErrors, 1);
    assert.equal(result.summary?.validationWarnings, 2);
    assert.equal(result.summary?.approvalCount, 1);
    assert.deepEqual(result.drafts?.map((item) => [item.draftId, item.status, item.review?.changeTicket]), [
      ["project-one-ontology-in_review", "in_review", "CFG-123"],
      ["project-two-ontology-published", "published", undefined]
    ]);
    assert.deepEqual(result.workspaces?.map((item) => item.draftCount), [1, 1]);
    assert.deepEqual(result.approvals?.map((item) => [item.approvalId, item.artifactId, item.signatureVerified]), [
      ["approval-1", "artifact-1", true]
    ]);
    assert.match(run?.call.resultSummary ?? "", /Listed 2 Foundry Config draft/);
  });

  it("backs Agent Studio Code discovery with repositories, checks, builds, changes, and lineage", async () => {
    let observedProjectListAccess: PlatformProjectAccessOptions | undefined;
    let observedCodeTenant: { organizationId?: string; spaceId?: string } | undefined;
    const observedRepositoryContexts: Array<CodeProjectContext | undefined> = [];
    const observedBranchRequests: Array<{ repoId: string; projectContext?: CodeProjectContext }> = [];
    const observedCheckRepoIds: string[] = [];
    const observedBuildOptions: Array<{ repoId?: string; limit: number }> = [];
    const observedChangeRequests: Array<{ repoId: string; projectContext?: CodeProjectContext }> = [];
    const observedLineageRepoIds: string[] = [];
    const projects = {
      listProjects: async (options?: { limit?: number; status?: string | null } & PlatformProjectAccessOptions) => {
        observedProjectListAccess = options;
        return {
          ok: true,
          kind: "platform_projects",
          generatedAt: "2026-06-19T00:00:00.000Z",
          total: 2,
          items: ["project-one", "project-two"].map((projectId) => ({
            projectId,
            name: projectId === "project-one" ? "Project One" : "Project Two",
            portfolio: "Core",
            icon: "folder",
            role: "member" as const,
            status: "active" as const,
            createdAt: "2026-06-19T00:00:00.000Z",
            createdBy: "operator-1",
            updatedAt: "2026-06-19T00:00:00.000Z",
            updatedBy: "operator-1",
            tags: [],
            members: []
          })),
          page: { limit: 100, nextCursor: null }};
      }
    } as Partial<PlatformProjectService> as PlatformProjectService;
    const repository = (projectContext: CodeProjectContext): CodeRepository => ({
      repoId: `${projectContext.projectId}-code`,
      name: `${projectContext.name} Code`,
      description: `${projectContext.name} transform code`,
      branch: "main",
      root: `/code/${projectContext.projectId}`,
      managed: true,
      kind: "pipeline",
      status: "active",
      entrypoint: "transforms/main.py",
      languages: ["python", "sql"],
      updatedAt: projectContext.projectId === "project-one" ? "2026-06-19T02:00:00.000Z" : "2026-06-19T01:00:00.000Z",
      capabilities: ["checks", "lineage"],
      tags: ["supply"],
      projectContext,
      projectId: projectContext.projectId,
      resourceId: `${projectContext.projectId}-code-resource`,
      resourceType: "code-repository",
      projectBinding: {
        projectId: projectContext.projectId,
        resourceId: `${projectContext.projectId}-code-resource`,
        resourceType: "code-repository"
      }
    });
    const branches = (repoId: string): CodeBranch[] => [{
      name: "main",
      current: true,
      protected: true,
      lastCommitAt: "2026-06-19T02:00:00.000Z",
      lastCommitBy: "operator-1",
      ahead: repoId.includes("project-one") ? 1 : 0,
      behind: 0,
      description: "Main branch"
    }, {
      name: "feature/supplier-risk",
      current: false,
      protected: false,
      ahead: 2,
      behind: 1,
      description: "Supplier risk changes"
    }];
    const checks = (repoId: string): CodeCheck[] => [{
      checkId: `${repoId}-unit`,
      name: "Unit checks",
      status: repoId.includes("project-one") ? "failed" : "passing",
      category: "repository",
      description: "Repository unit checks",
      target: "main",
      updatedAt: "2026-06-19T02:00:00.000Z",
      diagnostics: repoId.includes("project-one")
        ? [{ severity: "error", message: "supplier risk transform failed", path: "transforms/main.py", line: 12 }]
        : []
    }];
    const lineage = (repoId: string): CodeLineage => ({
      repoId,
      generatedAt: "2026-06-19T02:00:00.000Z",
      transforms: [{
        transformId: `${repoId}-transform`,
        name: `${repoId} transform`,
        path: "transforms/main.py",
        language: "python",
        functionName: "compute",
        inputs: [`${repoId}-input`],
        outputs: [`${repoId}-output`],
        diagnostics: []
      }],
      nodes: [{
        id: `${repoId}-input`,
        kind: "dataset",
        label: `${repoId} input`
      }, {
        id: `${repoId}-output`,
        kind: "dataset",
        label: `${repoId} output`
      }],
      edges: [{
        id: `${repoId}-edge`,
        from: `${repoId}-input`,
        to: `${repoId}-output`,
        label: "materializes"
      }],
      diagnostics: repoId.includes("project-one")
        ? [{ severity: "warning", message: "lineage warning" }]
        : []
    });
    const build = (repoId: string): CodeBuildRecord => ({
      buildId: `${repoId}-build`,
      repoId,
      branch: "main",
      status: repoId.includes("project-one") ? "failed" : "succeeded",
      requestedAt: "2026-06-19T01:00:00.000Z",
      completedAt: "2026-06-19T01:01:00.000Z",
      requestedBy: "operator-1",
      durationMs: 60000,
      summary: {
        filesChecked: 3,
        transforms: 1,
        inputs: 1,
        outputs: 1,
        diagnostics: repoId.includes("project-one") ? 1 : 0,
        errors: repoId.includes("project-one") ? 1 : 0,
        warnings: 0
      },
      diagnostics: repoId.includes("project-one")
        ? [{ severity: "error", message: "build failed" }]
        : [],
      transforms: lineage(repoId).transforms,
      lineage: lineage(repoId),
      logs: ["build log"]
    });
    const changes = (repoId: string): CodeChangeSummary => ({
      repoId,
      branch: "main",
      dirty: repoId.includes("project-one"),
      generatedAt: "2026-06-19T02:00:00.000Z",
      files: repoId.includes("project-one")
        ? [{
            path: "transforms/main.py",
            status: "modified",
            language: "python",
            modifiedAt: "2026-06-19T02:00:00.000Z"
          }, {
            path: "README.md",
            status: "added",
            language: "markdown",
            modifiedAt: "2026-06-19T02:00:00.000Z"
          }]
        : [{
            path: "transforms/supplier.sql",
            status: "modified",
            language: "sql",
            modifiedAt: "2026-06-19T01:00:00.000Z"
          }],
      summary: {
        changedFiles: repoId.includes("project-one") ? 2 : 1,
        checksFailed: repoId.includes("project-one") ? 1 : 0
      }
    });
    const code = {
      listRepositories: async (projectContext?: CodeProjectContext) => {
        observedRepositoryContexts.push(projectContext);
        return projectContext ? [repository(projectContext)] : [];
      },
      listBranches: async (repoId: string, projectContext?: CodeProjectContext) => {
        observedBranchRequests.push({ repoId, projectContext });
        return branches(repoId);
      },
      listChecks: async (repoId: string) => {
        observedCheckRepoIds.push(repoId);
        return checks(repoId);
      },
      listBuilds: async (options: { repoId?: string; limit: number }) => {
        observedBuildOptions.push(options);
        return options.repoId ? [build(options.repoId)] : [];
      },
      getChanges: async (repoId: string, projectContext?: CodeProjectContext) => {
        observedChangeRequests.push({ repoId, projectContext });
        return changes(repoId);
      },
      getLineage: async (repoId: string) => {
        observedLineageRepoIds.push(repoId);
        return lineage(repoId);
      }
    } satisfies Pick<PlatformFoundryCodeService, "listRepositories" | "listBranches" | "listChecks" | "listBuilds" | "getChanges" | "getLineage">;
    const service = createPlatformCoreToolService(
      process.cwd(),
      DEFAULT_PLATFORM_CORE_SERVICE_OPTIONS,
      { namespace: "platform-core-tools-test-code" },
      undefined,
      {
        code: (tenant) => {
          observedCodeTenant = tenant;
          return code;
        },
        projects: () => projects
      }
    );

    const run = await service.run("agent.list_code", {
      scope: "account",
      limit: 5,
      credentialActor: {
        userId: "operator-1",
        organizationId: "org-route",
        spaceId: "space-route",
        teamIds: ["ops-team"]
      }
    });
    const result = run?.result as {
      ok?: boolean;
      scope?: string;
      projectIds?: string[];
      repositoryCount?: number;
      branchCount?: number;
      checkCount?: number;
      failingCheckCount?: number;
      buildCount?: number;
      failedBuildCount?: number;
      changedFileCount?: number;
      lineageNodeCount?: number;
      lineageEdgeCount?: number;
      transformCount?: number;
      summary?: { failedBuilds?: number; dirtyRepositories?: number; diagnostics?: number };
      repositories?: Array<{
        repoId?: string;
        projectId?: string;
        failingCheckCount?: number;
        failedBuildCount?: number;
        changedFileCount?: number;
        branches?: Array<{ name?: string }>;
        checks?: Array<{ status?: string; errorCount?: number }>;
        builds?: Array<{ status?: string }>;
        changes?: { files?: Array<{ path?: string }> };
        lineage?: { nodeCount?: number; edgeCount?: number; transformCount?: number };
      }>;
    };

    assert.equal(run?.tool.name, "agent.list_code");
    assert.deepEqual(observedCodeTenant, { organizationId: "org-route", spaceId: "space-route" });
    assert.equal(observedProjectListAccess?.actor, "operator-1");
    assert.deepEqual(observedProjectListAccess?.actorGroups, ["ops-team"]);
    assert.deepEqual(observedRepositoryContexts.map((context) => context?.projectId), ["project-one", "project-two"]);
    assert.deepEqual(observedBranchRequests.map((request) => [request.repoId, request.projectContext?.projectId]), [
      ["project-one-code", "project-one"],
      ["project-two-code", "project-two"]
    ]);
    assert.deepEqual(observedCheckRepoIds, ["project-one-code", "project-two-code"]);
    assert.deepEqual(observedBuildOptions, [
      { repoId: "project-one-code", limit: 5 },
      { repoId: "project-two-code", limit: 5 }
    ]);
    assert.deepEqual(observedChangeRequests.map((request) => [request.repoId, request.projectContext?.projectId]), [
      ["project-one-code", "project-one"],
      ["project-two-code", "project-two"]
    ]);
    assert.deepEqual(observedLineageRepoIds, ["project-one-code", "project-two-code"]);
    assert.equal(result.ok, true);
    assert.equal(result.scope, "account");
    assert.deepEqual(result.projectIds, ["project-one", "project-two"]);
    assert.equal(result.repositoryCount, 2);
    assert.equal(result.branchCount, 4);
    assert.equal(result.checkCount, 2);
    assert.equal(result.failingCheckCount, 1);
    assert.equal(result.buildCount, 2);
    assert.equal(result.failedBuildCount, 1);
    assert.equal(result.changedFileCount, 3);
    assert.equal(result.lineageNodeCount, 4);
    assert.equal(result.lineageEdgeCount, 2);
    assert.equal(result.transformCount, 2);
    assert.equal(result.summary?.failedBuilds, 1);
    assert.equal(result.summary?.dirtyRepositories, 1);
    assert.equal(result.summary?.diagnostics, 3);
    assert.deepEqual(result.repositories?.map((repo) => [repo.repoId, repo.projectId, repo.failingCheckCount, repo.failedBuildCount, repo.changedFileCount]), [
      ["project-one-code", "project-one", 1, 1, 2],
      ["project-two-code", "project-two", 0, 0, 1]
    ]);
    assert.deepEqual(result.repositories?.[0]?.branches?.map((branch) => branch.name), ["main", "feature/supplier-risk"]);
    assert.deepEqual(result.repositories?.[0]?.checks?.map((check) => [check.status, check.errorCount]), [["failed", 1]]);
    assert.deepEqual(result.repositories?.[0]?.builds?.map((item) => item.status), ["failed"]);
    assert.deepEqual(result.repositories?.[0]?.changes?.files?.map((file) => file.path), ["transforms/main.py", "README.md"]);
    assert.deepEqual(result.repositories?.[0]?.lineage, {
      repoId: "project-one-code",
      generatedAt: "2026-06-19T02:00:00.000Z",
      transformCount: 1,
      nodeCount: 2,
      edgeCount: 1,
      diagnosticCount: 1,
      transforms: [{
        transformId: "project-one-code-transform",
        name: "project-one-code transform",
        path: "transforms/main.py",
        language: "python",
        inputs: ["project-one-code-input"],
        outputs: ["project-one-code-output"],
        diagnosticCount: 0
      }],
      nodes: [{
        id: "project-one-code-input",
        kind: "dataset",
        label: "project-one-code input"
      }, {
        id: "project-one-code-output",
        kind: "dataset",
        label: "project-one-code output"
      }],
      edges: [{
        id: "project-one-code-edge",
        from: "project-one-code-input",
        to: "project-one-code-output",
        label: "materializes"
      }]
    });
    assert.match(run?.call.resultSummary ?? "", /Listed 2 Code repository/);
  });

  it("backs Agent Studio Logic function discovery with the Logic registry", async () => {
    let observedProjectListAccess: PlatformProjectAccessOptions | undefined;
    const projects = {
      listProjects: async (options?: { limit?: number; status?: string | null } & PlatformProjectAccessOptions) => {
        observedProjectListAccess = options;
        return {
          ok: true,
          kind: "platform_projects",
          generatedAt: "2026-06-19T00:00:00.000Z",
          total: 2,
          items: [{
            projectId: "project-one",
            name: "Project One",
            portfolio: "Core",
            icon: "folder",
            role: "member",
            status: "active",
            createdAt: "2026-06-19T00:00:00.000Z",
            createdBy: "operator-1",
            updatedAt: "2026-06-19T00:00:00.000Z",
            updatedBy: "operator-1",
            tags: [],
            members: []
          }, {
            projectId: "project-two",
            name: "Project Two",
            portfolio: "Core",
            icon: "folder",
            role: "member",
            status: "active",
            createdAt: "2026-06-19T00:00:00.000Z",
            createdBy: "operator-1",
            updatedAt: "2026-06-19T00:00:00.000Z",
            updatedBy: "operator-1",
            tags: [],
            members: []
          }],
          page: { limit: 100, nextCursor: null }};
      }
    } as Partial<PlatformProjectService> as PlatformProjectService;
    const firstFunction = {
      ...logicFunction("logic.supplier-risk", "project-two", "logic-supplier-risk"),
      title: { default: "Supplier risk scoring" },
      description: { default: "Scores supplier risk for route-aware agents." },
      inputs: [{
        id: "supplierId",
        label: { default: "Supplier ID" },
        type: "string",
        required: true
      }],
      outputs: [{
        id: "risk",
        label: { default: "Risk" },
        type: "object",
        required: true
      }],
      ontologyBinding: { objectTypeIds: ["Supplier"], readPolicy: "current_user" },
      publication: {
        ontologySpaceId: "ops",
        objectTypeIds: ["Supplier"],
        surfaces: ["agent_tool", "api"]
      },
      toolBindings: [{
        toolName: "agent.query_objects",
        toolboxId: "platform.agent-studio",
        permission: "read",
        reason: { default: "Read supplier objects." }
      }],
      tags: ["supplier"],
      updatedAt: "2026-06-19T00:00:00.000Z"
    } satisfies LogicFunctionDefinition;
    const hiddenFunction = logicFunction("logic.hidden", "hidden-project", "logic-hidden");
    const service = createPlatformCoreToolService(
      process.cwd(),
      DEFAULT_PLATFORM_CORE_SERVICE_OPTIONS,
      { namespace: "platform-core-tools-test-logic-function-list" },
      undefined,
      {
        logic: () => logicService([firstFunction, hiddenFunction]),
        projects: () => projects
      }
    );

    const run = await service.run("agent.list_logic_functions", {
      scope: "account",
      limit: 5,
      projectLimit: 2,
      credentialActor: {
        userId: "operator-1",
        organizationId: "org-route",
        spaceId: "space-route",
        teamIds: ["ops-team"]
      }
    });
    const result = run?.result as {
      ok?: boolean;
      scope?: string;
      projectIds?: string[];
      functionCount?: number;
      functions?: Array<{
        functionId?: string;
        title?: string;
        objectTypeIds?: string[];
        publicationSurfaces?: string[];
        inputs?: Array<{ id?: string; required?: boolean }>;
      }>;
    };

    assert.equal(run?.tool.name, "agent.list_logic_functions");
    assert.equal(observedProjectListAccess?.actor, "operator-1");
    assert.equal(observedProjectListAccess?.organizationId, "org-route");
    assert.equal(observedProjectListAccess?.spaceId, "space-route");
    assert.deepEqual(observedProjectListAccess?.actorGroups, ["ops-team"]);
    assert.equal(result.ok, true);
    assert.equal(result.scope, "account");
    assert.deepEqual(result.projectIds, ["project-one", "project-two"]);
    assert.equal(result.functionCount, 1);
    assert.equal(result.functions?.[0]?.functionId, "logic.supplier-risk");
    assert.equal(result.functions?.[0]?.title, "Supplier risk scoring");
    assert.deepEqual(result.functions?.[0]?.objectTypeIds, ["Supplier"]);
    assert.deepEqual(result.functions?.[0]?.publicationSurfaces, ["agent_tool", "api"]);
    assert.deepEqual(result.functions?.[0]?.inputs, [{ id: "supplierId", label: "Supplier ID", type: "string", required: true }]);
    assert.match(run?.call.resultSummary ?? "", /Listed 1 visible Logic function/);
  });

  it("backs Agent Studio asset graph discovery with the asset graph service", async () => {
    const graph: PlatformAssetGraphResponse = {
      ok: true,
      kind: "platform_asset_graph",
      generatedAt: "2026-06-19T00:00:00.000Z",
      nodes: [{
        id: "platform_application:supplier-risk-app",
        kind: "platform_application",
        sourceId: "supplier-risk-app",
        label: "Supplier Risk App",
        status: "published",
        route: "/api/workshop/apps/supplier-risk-app",
        source: "applications.registry",
        visibility: "public",
        metadata: { producer: "workshop" }
      }, {
        id: "data_connection_source:supplier-db",
        kind: "data_connection_source",
        sourceId: "supplier-db",
        label: "Supplier DB",
        status: "ready",
        source: "data-connection.registry",
        visibility: "internal",
        metadata: { authMode: "platform_persistence" }
      }],
      edges: [{
        id: "platform_application:supplier-risk-app->data_connection_source:supplier-db",
        from: "platform_application:supplier-risk-app",
        to: "data_connection_source:supplier-db",
        kind: "uses",
        label: "reads",
        required: true,
        source: "platform.asset-graph"
      }],
      summary: {
        nodes: 2,
        edges: 1,
        byKind: {
          platform_application: 1,
          data_connection_source: 1
        } as PlatformAssetGraphResponse["summary"]["byKind"],
        byEdgeKind: {
          uses: 1
        } as PlatformAssetGraphResponse["summary"]["byEdgeKind"]
      },
      validation: {
        ok: true,
        generatedAt: "2026-06-19T00:00:00.000Z",
        summary: { nodes: 2, edges: 1, errors: 0, warnings: 0 },
        issues: []
      },
      provenance: {
        source: "platform.asset-graph",
        runtimeId: "test-runtime",
        diagnostics: ["asset graph diagnostic"],
        visibility: {
          mode: "internal",
          nodes: 2,
          edges: 1,
          hiddenNodes: 0,
          hiddenEdges: 0,
          hiddenByLevel: { public: 0, internal: 0, restricted: 0 },
          hiddenReasons: {}
        }
      }
    };
    const observedMaterializeRequests: unknown[] = [];
    const observedQueryRequests: Array<{ request: unknown; locale?: string }> = [];
    const assetGraph = {
      hasPersistedAssetGraph: () => false,
      materialize: async (request) => {
        observedMaterializeRequests.push(request);
        return graph;
      },
      query: async (request, locale) => {
        observedQueryRequests.push({ request, locale });
        return {
          ...graph,
          kind: "platform_asset_graph_query",
          query: request,
          validation: graph.validation!,
          provenance: {
            ...graph.provenance,
            scope: request.scope ?? "live"
          }
        } satisfies PlatformAssetGraphQueryResponse;
      }
    } satisfies Pick<PlatformAssetGraphService, "hasPersistedAssetGraph" | "materialize" | "query">;
    const service = createPlatformCoreToolService(
      process.cwd(),
      DEFAULT_PLATFORM_CORE_SERVICE_OPTIONS,
      { namespace: "platform-core-tools-test-asset-graph" },
      undefined,
      { assetGraph: () => assetGraph }
    );

    const overviewRun = await service.run("agent.list_asset_graph", {
      scope: "account",
      limit: 5,
      actor: "operator-1",
      organizationId: "org-route",
      spaceId: "space-route",
      visibilityMode: "full",
      permissions: ["asset-graph:*"],
      credentialActor: {
        permissions: ["asset-graph:read:restricted"]
      }
    });
    const overview = overviewRun?.result as {
      ok?: boolean;
      kind?: string;
      scope?: string;
      graphScope?: string;
      nodeCount?: number;
      edgeCount?: number;
      validationOk?: boolean;
      nodes?: Array<{ id?: string; kind?: string; source?: string }>;
      edges?: Array<{ from?: string; to?: string; kind?: string }>;
      diagnostics?: string[];
    };

    assert.equal(overviewRun?.tool.name, "agent.list_asset_graph");
    assert.equal(overview.ok, true);
    assert.equal(overview.kind, "platform_asset_graph_catalog");
    assert.equal(overview.scope, "account");
    assert.equal(overview.graphScope, "live");
    assert.equal(overview.nodeCount, 2);
    assert.equal(overview.edgeCount, 1);
    assert.equal(overview.validationOk, true);
    assert.deepEqual(overview.nodes?.map((node) => [node.id, node.kind, node.source]), [
      ["platform_application:supplier-risk-app", "platform_application", "applications.registry"],
      ["data_connection_source:supplier-db", "data_connection_source", "data-connection.registry"]
    ]);
    assert.deepEqual(overview.edges?.map((edge) => [edge.from, edge.to, edge.kind]), [
      ["platform_application:supplier-risk-app", "data_connection_source:supplier-db", "uses"]
    ]);
    assert.deepEqual(overview.diagnostics, ["asset graph diagnostic"]);
    assert.deepEqual(observedMaterializeRequests, [{
      locale: "en-US",
      limit: 5,
      projectScope: {
        actor: "operator-1",
        organizationId: "org-route",
        spaceId: "space-route"
      },
      visibility: {
        mode: "internal",
        principal: {
          id: "operator-1",
          displayName: "operator-1",
          source: "verified_session"
        }
      }
    }]);

    const queryRun = await service.run("agent.list_asset_graph", {
      projectId: "project-one",
      query: "supplier",
      nodeKind: "platform_application",
      graphScope: "latest_persisted",
      locale: "zh-CN",
      limit: 3
    });
    assert.equal((queryRun?.result as { sourceKind?: string }).sourceKind, "platform_asset_graph_query");
    assert.deepEqual(observedQueryRequests, [{
      locale: "zh-CN",
      request: {
        scope: "latest_persisted",
        q: "supplier",
        nodeKinds: ["platform_application"],
        includeNeighbors: true,
        visibility: {
          mode: "internal",
          principal: {
            id: "test-agent-user",
            displayName: "test-agent-user",
            permissions: ["platform.admin"],
            source: "verified_session"
          }
        },
        projectScope: {
          projectId: "project-one",
          actor: "test-agent-user",
          organizationId: "platform",
          spaceId: "platform-default"
        },
        limit: 3
      }
    }]);
    assert.match(overviewRun?.call.resultSummary ?? "", /Listed 2 asset graph node/);
  });

  it("backs Agent Studio workflow lineage discovery with the workflow lineage service", async () => {
    let observedLocale = "";
    let observedScope: unknown;
    const workflowLineage = {
      lineage: async (locale, scope) => {
        observedLocale = locale;
        observedScope = scope;
        return {
          ok: true,
          kind: "workflow_lineage",
          generatedAt: "2026-06-19T00:00:00.000Z",
          runtimeId: "foundry-platform",
          workflowName: "Supplier workflow",
          settings: {
            workflowName: "Supplier workflow",
            updatedAt: "2026-06-18T00:00:00.000Z"
          },
          workspaceLabel: "Supply workspace",
          workspaceDescription: "Supply chain workflow lineage.",
          branchName: "main",
          nodes: [{
            id: "supplier-source",
            kind: "source",
            label: "Supplier source",
            subtitle: "Dataset",
            status: "ready",
            x: 0,
            y: 0,
            icon: "database",
            branchState: "live",
            resourceId: "supplier-source",
            provenance: {
              sourceContract: "test",
              confidence: "declared",
              diagnostics: []
            }
          }, {
            id: "risk-agent",
            kind: "aip",
            label: "Risk Agent",
            subtitle: "Agent",
            status: "partial",
            x: 1,
            y: 0,
            icon: "robot",
            branchState: "changed",
            resourceId: "risk-agent",
            provenance: {
              sourceContract: "test",
              confidence: "derived",
              diagnostics: []
            }
          }],
          edges: [{
            id: "supplier-to-agent",
            from: "supplier-source",
            to: "risk-agent",
            label: "feeds",
            relationType: "feeds",
            branchState: "changed",
            provenance: {
              sourceContract: "test",
              confidence: "declared"
            }
          }],
          branchResources: [{
            id: "risk-agent",
            nodeId: "risk-agent",
            name: "Risk Agent",
            kind: "agent",
            status: "partial",
            change: "changed",
            owner: "operator-1",
            updatedAt: "2026-06-19T00:00:00.000Z",
            summary: "Agent changed on branch."
          }],
          history: [{
            id: "history-1",
            title: "Relationship overlay",
            detail: "One declared relationship.",
            status: "ready",
            createdAt: "2026-06-19T00:00:00.000Z"
          }],
          relationships: {
            relationships: [{
              id: "relationship-1",
              from: "supplier-source",
              to: "risk-agent",
              label: "declared feed",
              relationType: "feeds",
              branchState: "changed",
              updatedAt: "2026-06-19T00:00:00.000Z",
              updatedBy: "operator-1"
            }],
            removedEdgeIds: ["legacy-edge"],
            updatedAt: "2026-06-19T00:00:00.000Z",
            updatedBy: "operator-1"
          },
          stats: {
            resources: 1,
            changed: 1,
            blocked: 0,
            partial: 1
          },
          provenance: {
            providers: ["test-provider"],
            diagnostics: ["lineage diagnostic"]
          }
        };
      }
    } satisfies Pick<PlatformWorkflowLineageService, "lineage">;
    const service = createPlatformCoreToolService(
      process.cwd(),
      DEFAULT_PLATFORM_CORE_SERVICE_OPTIONS,
      { namespace: "platform-core-tools-test-workflow-lineage" },
      undefined,
      { workflowLineage: () => workflowLineage }
    );

    const run = await service.run("agent.list_workflow_lineage", {
      projectId: "project-one",
      resourceId: "risk-agent",
      resourceType: "runtime-agent",
      locale: "zh-CN",
      limit: 5,
      credentialActor: {
        organizationId: "org-route",
        spaceId: "space-route"
      }
    });
    const result = run?.result as {
      ok?: boolean;
      scope?: string;
      projectId?: string;
      resourceId?: string;
      resourceType?: string;
      organizationId?: string;
      spaceId?: string;
      workflowName?: string;
      nodeCount?: number;
      edgeCount?: number;
      relationshipCount?: number;
      removedEdgeCount?: number;
      nodes?: Array<{ id?: string; kind?: string; confidence?: string }>;
      edges?: Array<{ id?: string; from?: string; to?: string }>;
      branchResources?: Array<{ id?: string; status?: string }>;
      relationships?: Array<{ id?: string; label?: string }>;
      diagnostics?: string[];
    };

    assert.equal(run?.tool.name, "agent.list_workflow_lineage");
    assert.equal(observedLocale, "zh-CN");
    assert.deepEqual(observedScope, {
      organizationId: "org-route",
      spaceId: "space-route",
      projectId: "project-one",
      resourceId: "risk-agent",
      resourceType: "runtime-agent"
    });
    assert.equal(result.ok, true);
    assert.equal(result.scope, "current_project");
    assert.equal(result.projectId, "project-one");
    assert.equal(result.resourceId, "risk-agent");
    assert.equal(result.resourceType, "runtime-agent");
    assert.equal(result.organizationId, "org-route");
    assert.equal(result.spaceId, "space-route");
    assert.equal(result.workflowName, "Supplier workflow");
    assert.equal(result.nodeCount, 2);
    assert.equal(result.edgeCount, 1);
    assert.equal(result.relationshipCount, 1);
    assert.equal(result.removedEdgeCount, 1);
    assert.deepEqual(result.nodes?.map((node) => [node.id, node.kind, node.confidence]), [
      ["supplier-source", "source", "declared"],
      ["risk-agent", "aip", "derived"]
    ]);
    assert.deepEqual(result.edges?.map((edge) => [edge.id, edge.from, edge.to]), [
      ["supplier-to-agent", "supplier-source", "risk-agent"]
    ]);
    assert.deepEqual(result.branchResources?.map((resource) => [resource.id, resource.status]), [
      ["risk-agent", "partial"]
    ]);
    assert.deepEqual(result.relationships?.map((relationship) => [relationship.id, relationship.label]), [
      ["relationship-1", "declared feed"]
    ]);
    assert.deepEqual(result.diagnostics, ["lineage diagnostic"]);
    assert.match(run?.call.resultSummary ?? "", /Listed workflow lineage Supplier workflow with 2 node/);
  });

  it("passes abort signals into Agent Studio Logic function previews and rethrows aborts", async () => {
    const controller = new AbortController();
    const abortError = new Error("logic preview cancelled");
    let observedSignal: AbortSignal | undefined;
    const logic = {
      ...logicService([logicFunction("logic.resource-one", "project-one", "logic-resource-one")]),
      previewFunction: async (_request, options) => {
        observedSignal = options?.signal;
        controller.abort(abortError);
        throw abortError;
      }
    } satisfies PlatformLogicService;
    const service = createPlatformCoreToolService(
      process.cwd(),
      DEFAULT_PLATFORM_CORE_SERVICE_OPTIONS,
      { namespace: "platform-core-tools-test-logic-signal" },
      undefined,
      { logic: () => logic }
    );

    await assert.rejects(
      () => service.runAndStore("agent.call_function", {
        projectId: "project-one",
        logicResourceId: "logic-resource-one",
        functionId: "logic.resource-one",
        actor: "runner",
        query: "inspect"
      }, {
        signal: controller.signal
      }),
      abortError
    );
    assert.equal(observedSignal, controller.signal);
  });

  it("blocks Agent Studio action proposals when the target object type is outside the action ontology", async () => {
    const service = createPlatformCoreToolService(
      process.cwd(),
      DEFAULT_PLATFORM_CORE_SERVICE_OPTIONS,
      { namespace: "platform-core-tools-test-action-ontology" },
      undefined,
      {
        actions: () => actionService([
          actionType("action.update-order", "Order"),
          actionType("action.close-case", "Case")
        ])
      }
    );

    const mismatched = await service.run("agent.apply_action", verifiedAgentToolInput({
      projectId: "project-one",
      actionTypeId: "action.update-order",
      objectTypeId: "Invoice",
      parameters: { status: "ready" }
    }));

    assert.equal((mismatched?.result as { ok?: boolean }).ok, false);
    assert.equal((mismatched?.result as { proposal?: unknown }).proposal, null);
    assert.match(
      (mismatched?.result as { error?: string }).error ?? "",
      /does not accept ontology object type Invoice/
    );

    const compatible = await service.run("agent.apply_action", verifiedAgentToolInput({
      projectId: "project-one",
      actionTypeId: "action.update-order",
      objectTypeId: "Order",
      parameters: { status: "ready" }
    }));

    assert.equal((compatible?.result as { ok?: boolean }).ok, true);
    assert.equal(
      (compatible?.result as { proposal?: { actionTypeId?: string; objectTypeId?: string } }).proposal?.actionTypeId,
      "action.update-order"
    );
    assert.equal(
      (compatible?.result as { proposal?: { actionTypeId?: string; objectTypeId?: string } }).proposal?.objectTypeId,
      "Order"
    );
  });

  it("backs Agent Studio Action Type discovery with the action registry", async () => {
    const service = createPlatformCoreToolService(
      process.cwd(),
      DEFAULT_PLATFORM_CORE_SERVICE_OPTIONS,
      { namespace: "platform-core-tools-test-action-catalog" },
      undefined,
      {
        actions: () => actionService([
          actionType("action.update-order", "Order"),
          actionType("action.close-case", "Case")
        ])
      }
    );

    const run = await service.run("agent.list_action_types", verifiedAgentToolInput({
      projectId: "project-one",
      objectTypeId: "Order",
      operation: "action.update-order",
      limit: 5
    }));

    assert.equal(run?.tool.name, "agent.list_action_types");
    assert.equal((run?.result as { ok?: boolean }).ok, true);
    assert.equal((run?.result as { kind?: string }).kind, "action_type_catalog");
    assert.equal((run?.result as { actionCount?: number }).actionCount, 1);
    assert.deepEqual((run?.result as { projectIds?: string[] }).projectIds, ["project-one"]);
    assert.deepEqual(
      (run?.result as { actionTypes?: Array<{ id?: string; objectTypes?: string[]; requiredParameters?: string[] }> }).actionTypes,
      [{
        id: "action.update-order",
        title: "action.update-order",
        description: "action.update-order",
        projectId: "project-one",
        operation: "action.update-order",
        objectTypes: ["Order"],
        parameters: [{ id: "status", label: "Status", type: "string", required: true }],
        requiredParameters: ["status"],
        effectKinds: [],
        executionMode: "proposal_only",
        executorSupported: false,
        approvalRequired: true,
        roleProtected: false,
        markingProtected: false,
        riskLevel: "medium"
      }]
    );
  });

  it("backs Agent Studio MCP tool-surface discovery with the MCP service", async () => {
    const observedOptions: unknown[] = [];
    const mcp: PlatformMcpService = {
      toolSurface: async (options = {}) => {
        observedOptions.push(options);
        return mcpToolSurfaceResponse(String(options.projectId ?? "global"), options.includeRuntimeTools === true);
      }
    };
    const service = createPlatformCoreToolService(
      process.cwd(),
      DEFAULT_PLATFORM_CORE_SERVICE_OPTIONS,
      { namespace: "platform-core-tools-test-mcp-catalog" },
      undefined,
      {
        mcp: () => mcp
      }
    );

    const run = await service.run("agent.list_mcp_tools", {
      scope: "account",
      projectIds: ["project-one", "project-two"],
      kind: "agent_function",
      limit: 10
    });

    assert.equal(run?.tool.name, "agent.list_mcp_tools");
    assert.equal((run?.result as { ok?: boolean }).ok, true);
    assert.equal((run?.result as { kind?: string }).kind, "mcp_tool_catalog");
    assert.deepEqual(observedOptions, [
      { scope: "project", projectId: "project-one", includeRuntimeTools: false },
      { scope: "project", projectId: "project-two", includeRuntimeTools: false }
    ]);
    assert.equal((run?.result as { toolCount?: number }).toolCount, 2);
    assert.deepEqual(
      (run?.result as { tools?: Array<{ name?: string; kind?: string; projectId?: string }> }).tools?.map((tool) => [tool.name, tool.kind, tool.projectId]),
      [
        ["agent.run_project-one_mcp_agent", "agent_function", "project-one"],
        ["agent.run_project-two_mcp_agent", "agent_function", "project-two"]
      ]
    );
  });

  it("advertises application variable context in Agent Studio tool schemas", () => {
    const service = createPlatformCoreToolService(
      process.cwd(),
      DEFAULT_PLATFORM_CORE_SERVICE_OPTIONS,
      { namespace: "platform-core-tools-test" }
    );

    for (const toolName of ["agent.query_objects", "agent.call_function", "agent.update_application_variable"]) {
      const schema = service.describe(toolName)?.inputSchema as {
        properties?: Record<string, { type?: string }>;
      } | undefined;
      assert.equal(schema?.properties?.applicationVariables?.type, "array");
    }
  });
});

function projectRecord(projectId: string, name: string): PlatformProjectRecord {
  return {
    projectId,
    name,
    portfolio: "Core",
    icon: "folder",
    role: "member",
    status: "active",
    createdAt: "2026-06-19T00:00:00.000Z",
    createdBy: "operator-1",
    updatedAt: "2026-06-19T00:00:00.000Z",
    updatedBy: "operator-1",
    tags: [],
    members: []
  };
}

function analysisWorkspaceResponse(projectId: string): AnalysisWorkspaceResponse {
  return {
    ok: true,
    kind: "analysis_workspace",
    generatedAt: "2026-06-19T00:00:00.000Z",
    ontologyVersion: `${projectId}-ontology-v1`,
    summary: {
      objectTypes: 2,
      links: 1,
      dataSources: 2,
      queryPatterns: 2,
      scenarios: 1,
      savedObjectSets: 1,
      totalSamples: 65
    },
    objectMetrics: [{
      objectTypeId: "Supplier",
      label: { default: "Supplier" },
      category: "Supply Chain",
      propertyCount: 8,
      linkCount: 1,
      implementedLinkCount: 1,
      sourceCount: 1,
      sampleCount: 42,
      dataSourceIds: [`${projectId}-suppliers`],
      queryPatternIds: ["supplier-risk-query"],
      scenarioIds: [`scenario.${projectId}.supplier-risk`],
      linkTypeIds: ["supplier_supplies_part"],
      objectSet: {
        savedObjectSetId: `analysis-object-set:${projectId}:Supplier`,
        sourceObjectSetId: `source-object-set:${projectId}:Supplier`,
        objectTypeId: "Supplier",
        total: 42,
        membershipVersion: `${projectId}:supplier:v1`,
        securityPolicyId: "analysis-default"
      }
    }, {
      objectTypeId: "Part",
      label: { default: "Part" },
      category: "Supply Chain",
      propertyCount: 5,
      linkCount: 1,
      implementedLinkCount: 1,
      sourceCount: 1,
      sampleCount: 23,
      dataSourceIds: [`${projectId}-parts`],
      queryPatternIds: ["part-risk-query"],
      scenarioIds: [],
      linkTypeIds: ["supplier_supplies_part"]
    }],
    relationshipMetrics: [{
      linkTypeId: "supplier_supplies_part",
      label: { default: "Supplier supplies part" },
      fromObjectTypeId: "Supplier",
      toObjectTypeId: "Part",
      cardinality: "many_to_many",
      implemented: true,
      sampleCount: 58,
      dataSourceIds: [`${projectId}-supplier-parts`],
      queryPatternIds: ["supplier-risk-query"],
      scenarioIds: [`scenario.${projectId}.supplier-risk`]
    }],
    scenarioMetrics: [{
      scenarioId: `scenario.${projectId}.supplier-risk`,
      title: `${projectId} Supplier risk`,
      status: "active",
      riskLevel: "high",
      writeCapable: true,
      primaryObjectTypeId: "Supplier",
      objectTypeIds: ["Supplier", "Part"],
      linkTypeIds: ["supplier_supplies_part"],
      actionTypeIds: ["route.action.update-supplier-risk"]
    }],
    objects: [],
    relationships: [],
    scenarios: [],
    warnings: [`${projectId} analysis warning`]
  };
}

function sqlStudioWorkspaceResponse(projectId: string): SqlStudioWorkspaceResponse {
  const analyticsTableId = `${projectId}-monthly_visits_summary`;
  return {
    ok: true,
    kind: "sql_studio_workspace",
    generatedAt: "2026-06-19T00:00:00.000Z",
    project: {
      id: projectId,
      name: projectId,
      path: `/Ops/${projectId}`,
      owner: "operator-1"
    },
    folders: [{
      id: "raw_data",
      name: "raw_data",
      path: `/Ops/${projectId}/raw_data`,
      tables: [{
        id: `${projectId}-service_visits`,
        name: "service_visits",
        path: `/Ops/${projectId}/raw_data/service_visits`,
        folder: "raw_data",
        rid: `ri.foundry.main.dataset.${projectId}.service_visits`,
        columns: [
          { id: "id", label: "id", type: "string" },
          { id: "status", label: "status", type: "string" },
          { id: "scheduled_at", label: "scheduled_at", type: "long" }
        ],
        rows: [{ id: "visit-1", status: "completed", scheduled_at: 1745779620000000 }],
        createdAt: "2026-06-18T00:00:00.000Z",
        updatedAt: "2026-06-19T00:00:00.000Z",
        rowCount: 1000,
        sizeLabel: "96 KB"
      }]
    }, {
      id: "analytics_tables",
      name: "analytics_tables",
      path: `/Ops/${projectId}/analytics_tables`,
      tables: [{
        id: analyticsTableId,
        name: "Monthly Visits Summary",
        path: `/Ops/${projectId}/analytics_tables/Monthly Visits Summary`,
        folder: "analytics_tables",
        rid: `ri.foundry.main.dataset.${projectId}.monthly_visits_summary`,
        columns: [
          { id: "visit_month", label: "visit_month", type: "string" },
          { id: "scheduled_visits", label: "scheduled_visits", type: "long" }
        ],
        rows: [{ visit_month: "2026-06", scheduled_visits: 42 }],
        createdAt: "2026-06-19T00:30:00.000Z",
        updatedAt: "2026-06-19T01:00:00.000Z",
        rowCount: 24,
        sizeLabel: "5 KB",
        inputs: [`${projectId}-service_visits`],
        updatedVia: "SQL query"
      }]
    }],
    worksheets: [{
      id: `${projectId}-worksheet-monthly-visits`,
      name: "Monthly Visits",
      scope: "project",
      location: "analytics_tables",
      sql: "CREATE OR REPLACE TABLE monthly_visits AS SELECT * FROM service_visits",
      version: 2,
      savedAt: "2026-06-19T01:05:00.000Z",
      versions: [{
        version: 2,
        sql: "CREATE OR REPLACE TABLE monthly_visits AS SELECT * FROM service_visits",
        savedAt: "2026-06-19T01:05:00.000Z"
      }]
    }],
    history: [{
      id: `${projectId}-history-1`,
      label: "Snapshot created",
      status: "succeeded",
      durationMs: 7250,
      startedAt: "2026-06-19T01:00:00.000Z",
      completedAt: "2026-06-19T01:00:07.250Z",
      worksheetId: `${projectId}-worksheet-monthly-visits`,
      resultTableId: analyticsTableId
    }],
    builds: [{
      id: `${projectId}-build-monthly-visits`,
      datasetId: analyticsTableId,
      datasetName: "Monthly Visits Summary",
      status: "succeeded",
      startedAt: "2026-06-19T01:00:00.000Z",
      completedAt: "2026-06-19T01:00:07.250Z",
      durationMs: 7250,
      stages: [{ id: "run", label: "Ran transform", status: "succeeded", durationMs: 7250 }]
    }],
    lineage: {
      nodes: [{
        id: `${projectId}-service_visits`,
        label: "service_visits",
        kind: "uploaded-dataset"
      }, {
        id: analyticsTableId,
        label: "Monthly Visits Summary",
        kind: "transform"
      }],
      edges: [{
        id: `${projectId}-service-visits-to-monthly`,
        from: `${projectId}-service_visits`,
        to: analyticsTableId
      }]
    }
  };
}

function modelStudioWorkspaceResponse(projectId: string): ModelStudioWorkspaceResponse {
  const newer = projectId === "project-two";
  const updatedAt = newer ? "2026-06-19T02:00:00.000Z" : "2026-06-19T01:00:00.000Z";
  const modelId = `${projectId}-demand-forecast`;
  const versionId = `${modelId}-v1`;
  const jobId = `${projectId}-training-demand-forecast`;
  const datasetId = `${projectId}-demand-training`;
  return {
    ok: true,
    kind: "model_studio_workspace",
    generatedAt: "2026-06-19T00:00:00.000Z",
    runtime: {
      status: "configured",
      endpoint: `http://127.0.0.1:82${newer ? "02" : "01"}`,
      isolation: "external_worker",
      executionMode: "training_worker",
      trainingExecutionSupported: true,
      defaultFrameworks: ["sklearn", "xgboost"],
      artifactRoot: `/tmp/model-studio/${projectId}`,
      diagnostics: []
    },
    summary: {
      models: 1,
      publishedModels: 1,
      trainingJobs: 1,
      runningJobs: 0,
      failedJobs: 0
    },
    models: [{
      modelId,
      name: newer ? "Project Two Demand Forecast" : "Project One Demand Forecast",
      description: "Forecasts monthly operations demand.",
      status: "published",
      taskType: "forecasting",
      createdAt: "2026-06-18T00:00:00.000Z",
      updatedAt,
      createdBy: "operator-1",
      projectBinding: {
        projectId,
        resourceId: modelId,
        resourceType: "model",
        resourceName: newer ? "Project Two Demand Forecast" : "Project One Demand Forecast"
      },
      latestVersionId: versionId,
      versions: [{
        versionId,
        modelId,
        status: "published",
        framework: "xgboost",
        createdAt: updatedAt,
        createdBy: "operator-1",
        artifactUri: `s3://model-artifacts/${projectId}/${versionId}`,
        adapter: {
          kind: "python",
          entrypoint: "predict.py"
        },
        inputSchema: [
          { id: "month", label: "month", type: "timestamp", required: true },
          { id: "region", label: "region", type: "string", required: true }
        ],
        outputSchema: [
          { id: "forecast", label: "forecast", type: "double", required: true }
        ],
        metrics: [
          { id: "rmse", label: "RMSE", value: newer ? 0.18 : 0.21, direction: "lower_is_better" }
        ],
        trainingJobId: jobId
      }],
      consumers: [{
        kind: "pipeline-builder",
        name: `${projectId} demand pipeline`,
        resourceId: `${projectId}-pipeline`
      }, {
        kind: "live-inference",
        name: `${projectId} forecast endpoint`
      }]
    }],
    trainingJobs: [{
      jobId,
      name: newer ? "Project Two demand forecast training" : "Project One demand forecast training",
      status: "succeeded",
      taskType: "forecasting",
      framework: "xgboost",
      createdAt: "2026-06-18T00:00:00.000Z",
      updatedAt,
      createdBy: "operator-1",
      projectBinding: {
        projectId,
        resourceId: jobId,
        resourceType: "model-training-job",
        resourceName: newer ? "Project Two demand forecast training" : "Project One demand forecast training"
      },
      inputDataset: {
        datasetId,
        projectId,
        resourceId: `${projectId}-demand-dataset`,
        resourceType: "upload-files",
        name: `${projectId} demand training`,
        path: `/Ops/${projectId}/demand_training`,
        rowCount: newer ? 2200 : 1800,
        schema: [
          { id: "month", label: "month", type: "timestamp", required: true },
          { id: "region", label: "region", type: "string", required: true },
          { id: "demand", label: "demand", type: "double", required: true }
        ]
      },
      targetColumn: "demand",
      featureColumns: ["month", "region"],
      trainSplit: 0.8,
      validationSplit: 0.2,
      metrics: [
        { id: "rmse", label: "RMSE", value: newer ? 0.18 : 0.21, direction: "lower_is_better" }
      ],
      outputModelId: modelId,
      outputVersionId: versionId,
      runtimeJobRef: `runtime-${jobId}`,
      runtimeArtifactUri: `s3://model-artifacts/${projectId}/${versionId}`,
      diagnostics: []
    }],
    nextActions: [`${projectId}: monitor model drift`]
  };
}

function applicationRegistryResponse(projectId: string): PlatformApplicationsResponse {
  const newer = projectId === "project-two";
  const publishedAt = newer ? "2026-06-19T12:00:00.000Z" : "2026-06-18T12:00:00.000Z";
  return {
    ok: true,
    kind: "platform_applications",
    generatedAt: "2026-06-19T00:00:00.000Z",
    total: 2,
    apps: [{
      applicationId: `workshop:${projectId}-ops`,
      producer: "workshop",
      producerAppId: `${projectId}-ops`,
      selectionType: "platformApplication",
      title: `${projectId} Operations App`,
      description: "Published workshop operations surface.",
      projectId,
      resourceId: `${projectId}-workshop`,
      resourceType: "runtime-workshop",
      projectBinding: {
        projectId,
        resourceId: `${projectId}-workshop`,
        resourceType: "runtime-workshop"
      },
      status: "published",
      publishedAt,
      publishedBy: "operator-1",
      version: 3,
      access: {
        mode: "project_members",
        inheritedProjectAccess: true,
        members: [],
        updatedAt: publishedAt,
        updatedBy: "operator-1"
      },
      audit: {
        events: 2,
        lastEventType: "published",
        lastEventAt: publishedAt,
        lastActor: "operator-1"
      },
      references: {
        ontologyObjectTypes: ["Order"],
        savedObjectSets: [`${projectId}-late-orders`],
        actionTypes: ["action.update-order"],
        tools: []
      },
      assetReferences: [{
        kind: "ontology_object_type",
        id: "Order",
        label: "Order",
        source: "workshop.published",
        sourceId: `${projectId}-ops`
      }],
      counts: {
        objectTypes: 1,
        savedObjectSets: 1,
        actionTypes: 1,
        tools: 0,
        variables: 2,
        widgets: 2
      },
      source: {
        kind: "workshop_published_app",
        route: `/api/workshop/apps/${projectId}-ops`,
        capabilityId: "core.workshop"
      }
    }, {
      applicationId: `agent:${projectId}-agent`,
      producer: "agent",
      producerAppId: `${projectId}-agent`,
      selectionType: "platformApplication",
      title: `${projectId} Agent App`,
      description: "Published Agent Studio surface.",
      projectId,
      resourceId: `${projectId}-agent`,
      resourceType: "runtime-agent",
      projectBinding: {
        projectId,
        resourceId: `${projectId}-agent`,
        resourceType: "runtime-agent"
      },
      status: "published",
      publishedAt,
      publishedBy: "operator-1",
      version: 2,
      updatedAt: publishedAt,
      updatedBy: "operator-1",
      references: {
        ontologyObjectTypes: ["Order"],
        savedObjectSets: [],
        actionTypes: [],
        tools: ["agent.query_objects"]
      },
      assetReferences: [{
        kind: "tool",
        id: "agent.query_objects",
        label: "Query objects",
        source: "agent.published",
        sourceId: `${projectId}-agent`
      }],
      counts: {
        objectTypes: 1,
        savedObjectSets: 0,
        actionTypes: 0,
        tools: 1,
        variables: 1,
        widgets: 0
      },
      source: {
        kind: "agent_published_app",
        route: `/api/agents/apps/${projectId}-agent`,
        capabilityId: "core.agents"
      }
    }],
    summary: {
      apps: 2,
      workshop: 1,
      agents: 1,
      workbench: 0,
      objectTypes: 1,
      savedObjectSets: 1,
      actionTypes: 1,
      tools: 1
    },
    provenance: {
      source: "platform.application-registry",
      producers: ["workshop", "agent"],
      diagnostics: [`${projectId} app registry diagnostic`]
    }
  };
}

function workshopPayload(projectId: string): WorkshopDraftPayload {
  const newer = projectId === "project-two";
  const objectTypeId = newer ? "Supplier" : "Order";
  return normalizeWorkshopDraftPayload({
    schemaVersion: WORKSHOP_DRAFT_SCHEMA_VERSION,
    id: `${projectId}-ops-workshop`,
    name: newer ? "Project Two Workshop" : "Project One Workshop",
    description: "Coordinate operations.",
    variables: [{
      id: `${projectId}-object-set`,
      name: `${objectTypeId} set`,
      type: { kind: "object_set", objectTypeIds: [objectTypeId] },
      definition: {
        kind: "ontology_object_set",
        objectTypeIds: [objectTypeId],
        savedObjectSetId: `${projectId}-saved-set`
      }
    }],
    widgets: [{
      id: `${projectId}-object-table`,
      kind: "objectTable",
      name: "Objects",
      inputs: { objects: { variableId: `${projectId}-object-set` } },
      outputs: {},
      configuration: {}
    }, {
      id: `${projectId}-action-form`,
      kind: "actionForm",
      name: "Action",
      inputs: { objects: { variableId: `${projectId}-object-set` } },
      outputs: {},
      configuration: { actionTypeId: `${projectId}-action` }
    }],
    layout: {
      pages: [{
        id: "main",
        title: "Main",
        root: {
          id: "main:root",
          kind: "container",
          direction: "columns",
          children: [
            { id: `${projectId}-object-table:slot`, kind: "widget", widgetId: `${projectId}-object-table` },
            { id: `${projectId}-action-form:slot`, kind: "widget", widgetId: `${projectId}-action-form` }
          ]
        }
      }],
      overlays: []
    },
    events: [],
    settings: {
      defaultPageId: "main",
      routing: { enabled: true, preservePage: true },
      stateSaving: { enabled: false, preservePage: true },
      theme: "system"
    }
  });
}

function workshopValidation() {
  return {
    ok: true,
    generatedAt: "2026-06-19T00:00:00.000Z",
    summary: {
      variables: 1,
      savedObjectSets: 1,
      widgets: 2,
      objectTypes: 1,
      actions: 1,
      toolboxes: 0,
      tools: 0,
      errors: 0,
      warnings: 0
    },
    issues: []
  };
}

function workshopDraftRecord(projectId: string): WorkshopDraftRecord {
  const newer = projectId === "project-two";
  return {
    draftId: `${projectId}-workshop-draft`,
    appId: `${projectId}-ops-workshop`,
    projectId,
    resourceId: `${projectId}-workshop`,
    resourceType: "runtime-workshop",
    projectBinding: {
      projectId,
      resourceId: `${projectId}-workshop`,
      resourceType: "runtime-workshop"
    },
    title: newer ? "Project Two Workshop" : "Project One Workshop",
    purpose: "Coordinate operations.",
    payload: workshopPayload(projectId),
    createdAt: "2026-06-18T00:00:00.000Z",
    updatedAt: newer ? "2026-06-19T02:00:00.000Z" : "2026-06-19T01:00:00.000Z",
    savedBy: "operator-1",
    version: newer ? 4 : 3
  };
}

function workshopPublishedRecord(projectId: string): WorkshopPublishedAppRecord {
  const draft = workshopDraftRecord(projectId);
  const newer = projectId === "project-two";
  const publishedAt = newer ? "2026-06-19T03:00:00.000Z" : "2026-06-19T02:00:00.000Z";
  return {
    ...draft,
    publishedAt,
    publishedBy: "operator-1",
    draftVersion: draft.version,
    version: newer ? 7 : 6,
    notes: "Published operations surface.",
    approvalId: `${projectId}-workshop-approval`,
    sharePolicy: {
      mode: "project_members",
      inheritedProjectAccess: true,
      members: [],
      updatedAt: publishedAt,
      updatedBy: "operator-1"
    },
    auditTrail: [{
      eventId: `${projectId}-workshop-published`,
      eventType: "published",
      at: publishedAt,
      actor: "operator-1",
      version: newer ? 7 : 6,
      draftVersion: draft.version,
      message: "Published operations surface."
    }],
    versionHistory: [{
      version: newer ? 7 : 6,
      draftVersion: draft.version,
      title: draft.title,
      purpose: draft.purpose,
      payload: draft.payload,
      publishedAt,
      publishedBy: "operator-1",
      notes: "Published operations surface.",
      validation: workshopValidation()
    }],
    validation: workshopValidation()
  };
}

function modelResourceRegistry(): PlatformModelResourceRegistryResponse {
  return {
    ok: true,
    kind: "model_resource_registry",
    generatedAt: "2026-06-19T00:00:00.000Z",
    assets: [{
      assetId: "gpt-route",
      displayName: "GPT Route",
      kind: "chat",
      provider: "openai",
      providerModel: "registered-chat-model",
      capabilities: ["chat", "tools"],
      status: "enabled",
      scope: { type: "platform" },
      source: { kind: "aip_control", id: "gpt-route" },
      updatedAt: "2026-06-19T00:00:00.000Z",
      updatedBy: "operator-1"
    }, {
      assetId: "embed-route",
      displayName: "Route Embeddings",
      kind: "embedding",
      provider: "local",
      providerModel: "google/siglip2-base-patch16-224",
      capabilities: ["embeddings"],
      status: "enabled",
      scope: { type: "platform" },
      source: { kind: "aip_control", id: "embed-route" },
      updatedAt: "2026-06-19T00:00:00.000Z"
    }],
    endpoints: [{
      endpointId: "gpt-route:primary",
      assetId: "gpt-route",
      displayName: "GPT Route endpoint",
      protocol: "openai_chat",
      provider: "openai",
      apiBase: "https://api.openai.com/v1",
      authMode: "bearer_secret_ref",
      credentialRefs: [{
        kind: "platform_secret_ref",
        scope: "platform",
        purpose: "aip_model_api_key",
        ref: "openai-api-key",
        label: "OpenAI API key",
        status: "configured"
      }],
      status: "enabled",
      source: { kind: "aip_control", id: "gpt-route" },
      updatedAt: "2026-06-19T00:00:00.000Z"
    }, {
      endpointId: "embed-route:primary",
      assetId: "embed-route",
      displayName: "Route Embeddings endpoint",
      protocol: "input_only_embeddings",
      provider: "local",
      apiBase: "http://127.0.0.1:8200",
      apiPath: "/v1/embeddings/text",
      requestFormat: "input_only",
      authMode: "none",
      status: "enabled",
      source: { kind: "aip_control", id: "embed-route" },
      updatedAt: "2026-06-19T00:00:00.000Z"
    }],
    bindings: [{
      bindingId: "aip_logic_chat:platform-default",
      capability: "aip_logic_chat",
      scope: { type: "platform" },
      assetId: "gpt-route",
      endpointId: "gpt-route:primary",
      default: true,
      source: { kind: "aip_control", id: "gpt-route" },
      updatedAt: "2026-06-19T00:00:00.000Z"
    }, {
      bindingId: "semantic_embedding:platform-default",
      capability: "semantic_embedding",
      scope: { type: "platform" },
      assetId: "embed-route",
      endpointId: "embed-route:primary",
      default: true,
      source: { kind: "aip_control", id: "embed-route" },
      updatedAt: "2026-06-19T00:00:00.000Z"
    }],
    vectorIndexes: [{
      indexId: "vector-index:embed-route:default",
      displayName: "Route Embeddings default vector index",
      embeddingAssetId: "embed-route",
      embeddingEndpointId: "embed-route:primary",
      vectorStore: "milvus",
      collectionName: "platform_embeddings_embed_route",
      dimension: 768,
      distanceMetric: "COSINE",
      scope: { type: "platform" },
      source: { kind: "aip_control", id: "embed-route" },
      updatedAt: "2026-06-19T00:00:00.000Z"
    }],
    objectProjection: {
      generatedAt: "2026-06-19T00:00:00.000Z",
      records: Array.from({ length: 7 }, (_, index) => ({
        objectTypeId: index < 2 ? "platform.AIModel" : index < 4 ? "platform.ModelEndpoint" : index < 6 ? "platform.ModelBinding" : "platform.VectorIndex",
        objectId: `model-resource-record-${index}`,
        displayName: `Model resource record ${index}`,
        properties: {},
        links: {},
        source: {
          sourceSystem: "model-resources",
          dataSourceId: "platform-model-registry",
          recordId: `model-resource-record-${index}`,
          providerId: "platform-model-registry"
        },
        updatedAt: "2026-06-19T00:00:00.000Z"
      }))
    }
  };
}

function logicService(functions: LogicFunctionDefinition[]): PlatformLogicService {
  return {
    registry: async () => ({
      ok: true,
      generatedAt: "2026-05-31T00:00:00.000Z",
      version: "test",
      functions,
      evalSuites: [],
      gaps: [],
      nextActions: []
    }),
    getFunction: async (functionId) => functions.find((definition) => definition.id === functionId) ?? null,
    updateFunctionPublicationSurfaces: async () => { throw new Error("not used"); },
    updateFunctionRuntimeConfiguration: async () => { throw new Error("not used"); },
    previewFunction: async () => ({
      ok: true,
      kind: "logic_preview",
      generatedAt: "2026-05-31T00:00:00.000Z",
      functionId: "logic.test",
      status: "completed",
      output: {},
      trace: [],
      problems: [],
      metrics: { durationMs: 0, tokens: { prompt: 0, completion: 0, total: 0 } }
    } as never),
    listDrafts: async () => [],
    getDraft: async () => null,
    upsertDraft: async () => { throw new Error("not used"); },
    deleteDraft: async () => { throw new Error("not used"); },
    listRuns: async () => [],
    getRun: async () => null,
    listEvalRuns: async () => [],
    getEvalRun: async () => null,
    compareEvalRuns: async () => { throw new Error("not used"); },
    runFunction: async () => { throw new Error("not used"); },
    runEvalSuite: async () => { throw new Error("not used"); }
  };
}

function actionService(actionTypes: ActionTypeDefinition[]): PlatformActionService {
  const registry = () => ({
    ok: true as const,
    kind: "action_type_registry" as const,
    generatedAt: "2026-06-15T00:00:00.000Z",
    version: "test",
    summary: {
      actionTypes: actionTypes.length,
      executorV0Supported: 0,
      blocked: 0,
      approvalRequired: actionTypes.length,
      roleProtected: 0,
      markingProtected: 0
    },
    actionTypes,
    configuration: {
      configured: true,
      root: "test",
      mode: "configured_overlay" as const,
      files: [],
      validation: { ok: true, errors: [], warnings: [] }
    },
    governance: {
      configurable: true,
      versionedDefinitions: true,
      approvalRequiredForChanges: true,
      roleBasedAuthorization: false,
      markingBasedAuthorization: false,
      notes: []
    },
    gaps: [],
    nextActions: []
  });
  const validation = () => ({
    ok: true,
    generatedAt: "2026-06-15T00:00:00.000Z",
    summary: {
      actionTypes: actionTypes.length,
      errors: 0,
      warnings: 0
    },
    issues: []
  });
  return {
    registry,
    validateRegistry: validation,
    get: (actionTypeId) => {
      const action = actionTypes.find((candidate) => candidate.id === actionTypeId);
      if (!action) throw new Error(`missing action ${actionTypeId}`);
      return action;
    },
    listValidations: async () => [],
    getValidation: async () => { throw new Error("not used"); },
    validate: async () => { throw new Error("not used"); },
    registryForScope: registry,
    validateRegistryForScope: validation,
    getForScope: (actionTypeId) => actionTypes.find((candidate) => candidate.id === actionTypeId) ?? null,
    validateRequest: async () => { throw new Error("not used"); }
  };
}

function dataConnectionRegistry(projectId: string): DataConnectionRegistryResponse {
  return {
    ok: true,
    kind: "data_connection_registry",
    generatedAt: "2026-06-19T00:00:00.000Z",
    version: `registry-${projectId}`,
    summary: {
      sources: 1,
      syncs: 1,
      agents: 1,
      webhooks: 1,
      ready: 4,
      partial: 0,
      blocked: 0,
      planned: 0
    },
    sources: [{
      id: `${projectId}-source`,
      name: `${projectId} source`,
      kind: "database",
      status: "ready",
      runtime: "postgres_client",
      system: "PostgreSQL",
      description: "Project source.",
      owner: "operator-1",
      authMode: "platform_persistence",
      ontologyDataSources: [`ontology:${projectId}:supplier`],
      capabilities: ["discover_schema", "preview_records"],
      syncIds: [`${projectId}-sync`],
      agentIds: [`${projectId}-agent`],
      webhookIds: [`${projectId}-webhook`],
      projectBindings: [{
        projectId,
        resourceId: `${projectId}-resource`,
        resourceType: "data-connection",
        origin: "configured_source"
      }],
      health: {
        configured: true,
        lastCheckedAt: "2026-06-19T00:00:00.000Z",
        summary: "Ready",
        diagnostics: []
      }
    }],
    sourceInstances: [{
      instanceId: `${projectId}-source-instance`,
      sourceId: `${projectId}-source`,
      sourceName: `${projectId} source`,
      kind: "database",
      status: "ready",
      runtime: "postgres_client",
      system: "PostgreSQL",
      owner: "operator-1",
      authMode: "platform_persistence",
      ontologyDataSources: [`ontology:${projectId}:supplier`],
      capabilityIds: ["discover_schema", "preview_records"],
      syncIds: [`${projectId}-sync`],
      agentIds: [`${projectId}-agent`],
      webhookIds: [`${projectId}-webhook`],
      projectBindings: [{
        projectId,
        resourceId: `${projectId}-resource`,
        resourceType: "data-connection",
        origin: "configured_source"
      }],
      health: {
        configured: true,
        lastCheckedAt: "2026-06-19T00:00:00.000Z",
        summary: "Ready",
        diagnostics: []
      },
      createdAt: "2026-06-18T00:00:00.000Z",
      updatedAt: "2026-06-19T00:00:00.000Z",
      credentialBoundary: {
        mode: "platform_persistence",
        configured: true,
        reference: `data-connection:${projectId}:credential`,
        status: "configured",
        nextRotationAt: "2026-07-19T00:00:00.000Z"
      },
      provenance: {
        provider: "registry_projection",
        registryVersion: `registry-${projectId}`,
        configurationMode: "configured_overlay"
      }
    }],
    sourceTypes: [{
      id: "postgres",
      name: "PostgreSQL",
      family: "database",
      protocol: "jdbc",
      status: "generally_available",
      description: "PostgreSQL source",
      icon: "database",
      capabilities: ["discover_schema", "preview_records"],
      workerSupport: ["foundry_worker"],
      setupRequirements: ["Database credentials"],
      recommended: true
    }],
    syncs: [{
      id: `${projectId}-sync`,
      sourceId: `${projectId}-source`,
      name: `${projectId} sync`,
      mode: "incremental",
      status: "ready",
      target: "Supplier",
      description: "Sync suppliers.",
      schedule: "0 * * * *",
      rows: 128,
      tools: ["schema", "preview"],
      blockers: [],
      objectRefs: ["Supplier"]
    }],
    agents: [{
      id: `${projectId}-agent`,
      sourceId: `${projectId}-source`,
      name: `${projectId} connector agent`,
      runtime: "node_api",
      status: "ready",
      host: "connector.local",
      capabilities: ["sync"],
      diagnostics: []
    }],
    webhooks: [{
      id: `${projectId}-webhook`,
      sourceId: `${projectId}-source`,
      name: `${projectId} webhook`,
      direction: "outbound",
      status: "ready",
      endpointPolicy: "dry_run",
      execution: {
        dispatchMode: "dry_run",
        method: "POST",
        url: "https://example.invalid/webhook",
        timeoutMs: 1000,
        auth: {
          mode: "source_credential_ref",
          credentialRef: {
            kind: "platform_secret_ref",
            scope: "platform",
            purpose: "data_connection_credential",
            ref: `data-connection:${projectId}:credential`
          }
        }
      },
      actionTypes: ["notify"],
      guardrails: ["dry_run_only"],
      description: "Webhook."
    }],
    configuration: {
      configured: true,
      root: "test",
      mode: "configured_overlay",
      files: [],
      validation: {
        ok: true,
        errors: [],
        warnings: []
      }
    },
    governance: {
      credentialStorage: "platform secret store",
      writebackPolicy: "proposal_required",
      audit: ["no secret values exposed"]
    },
    gaps: [],
    nextActions: [`Monitor ${projectId} sync freshness.`]
  };
}

function actionType(id: string, objectTypeId: string): ActionTypeDefinition {
  return {
    id,
    version: "1",
    title: id,
    description: id,
    projectId: "project-one",
    operation: id,
    objectTypes: [objectTypeId],
    ontology: {
      primaryObjectType: objectTypeId,
      affectedObjectTypes: [objectTypeId],
      effectObjectTypes: [objectTypeId]
    },
    riskLevel: "medium",
    executionMode: "proposal_only",
    approvalRequired: true,
    realWriteEnvironmentFlag: "PLATFORM_ENABLE_REAL_WRITES",
    parameters: [{
      id: "status",
      label: "Status",
      type: "string",
      required: true
    }],
    validationRules: [],
    effects: [],
    requiredToolboxes: [],
    guardrails: []
  };
}

function mcpToolSurfaceResponse(projectId: string, includeRuntimeTools: boolean): McpToolSurfaceResponse {
  const tools: McpToolSurfaceResponse["tools"] = [{
    id: `mcp.ontology.object-query.${projectId}.Supplier`,
    name: `ontology.query_${projectId}_supplier`,
    title: { default: `${projectId} Supplier Query` },
    description: { default: "Query supplier objects." },
    kind: "ontology_object_query",
    source: { kind: "ontology_registry", id: "Supplier", objectTypeId: "Supplier" },
    schema: { inputs: [], outputs: [] },
    governance: {
      permission: "read",
      executionMode: "read_only",
      approvalRequired: false,
      destructive: false
    },
    ontology: { objectTypeIds: ["Supplier"] },
    projectBinding: { projectId, resourceId: `${projectId}-ontology`, resourceType: "ontology" },
    endpoints: [{ method: "POST", path: "/api/objects/query" }],
    tags: ["ontology"]
  }, {
    id: `mcp.ontology.action.${projectId}.update-supplier`,
    name: `ontology.action_${projectId}_update_supplier`,
    title: { default: `${projectId} Update Supplier` },
    description: { default: "Update supplier through a proposal." },
    kind: "ontology_action",
    source: { kind: "action_registry", id: `${projectId}.update-supplier`, actionTypeId: `${projectId}.update-supplier` },
    schema: { inputs: [{ id: "status", label: { default: "Status" }, type: "string", required: true }], outputs: [] },
    governance: {
      permission: "write",
      executionMode: "proposal_only",
      approvalRequired: true,
      destructive: false
    },
    ontology: { objectTypeIds: ["Supplier"] },
    projectBinding: { projectId, resourceId: `${projectId}-action`, resourceType: "runtime-action" },
    endpoints: [{ method: "POST", path: `/api/action-types/${projectId}.update-supplier/validate` }],
    tags: ["action"]
  }, {
    id: `mcp.agent.function.${projectId}.mcp-agent`,
    name: `agent.run_${projectId}_mcp_agent`,
    title: { default: `${projectId} MCP Agent` },
    description: { default: "Run a published agent function through MCP." },
    kind: "agent_function",
    source: { kind: "agent_studio", id: `${projectId}.mcp-agent`, functionId: `${projectId}.mcp-agent` },
    schema: { inputs: [{ id: "query", label: { default: "Query" }, type: "string", required: true }], outputs: [] },
    governance: {
      permission: "read",
      executionMode: "read_only",
      approvalRequired: false,
      destructive: false
    },
    ontology: { objectTypeIds: ["Supplier"] },
    publicationSurfaces: ["mcp_server"],
    projectBinding: { projectId, resourceId: `${projectId}-agent`, resourceType: "runtime-agent" },
    endpoints: [{ method: "POST", path: "/api/logic/runs" }],
    tags: ["agent-studio"],
    updatedAt: "2026-06-19T00:00:00.000Z"
  }];
  if (includeRuntimeTools) {
    tools.push({
      id: `mcp.runtime-tool.${projectId}.echo`,
      name: `platform.echo_${projectId}`,
      title: { default: `${projectId} Echo` },
      description: { default: "Internal runtime echo tool." },
      kind: "runtime_tool",
      source: { kind: "runtime_toolbox", id: "platform.echo", toolboxId: "platform.core" },
      schema: { inputs: [], outputs: [] },
      governance: {
        permission: "read",
        executionMode: "read_only",
        approvalRequired: false,
        destructive: false
      },
      endpoints: [{ method: "POST", path: "/api/tools/run" }],
      tags: ["runtime-tool"]
    });
  }
  return {
    ok: true,
    kind: "mcp_tool_surface",
    generatedAt: "2026-06-19T00:00:00.000Z",
    version: "mcp-test-v1",
    projectId,
    summary: {
      total: tools.length,
      ontologyObjectQueries: 1,
      ontologyActions: 1,
      logicFunctions: 0,
      agentFunctions: 1,
      runtimeTools: includeRuntimeTools ? 1 : 0,
      readOnly: includeRuntimeTools ? 3 : 2,
      writeCapable: 1
    },
    tools,
    gaps: [],
    nextActions: ["Use MCP surface for tool discovery."]
  };
}

function scopedSalesRecord(objectId: string, projectId: string, resourceId: string): PlatformObjectRecord {
  return {
    objectTypeId: "Sales",
    objectId,
    displayName: objectId,
    properties: {
      order_id: objectId
    },
    source: {
      sourceSystem: "foundry-project-files",
      dataSourceId: `dataset:${projectId}:${resourceId}`,
      recordId: objectId
    }
  };
}

function logicFunction(id: string, projectId: string, resourceId = `logic-resource-${projectId}`): LogicFunctionDefinition {
  return {
    id,
    title: { default: id },
    description: { default: id },
    version: "1",
    status: "stable",
    inputs: [],
    outputs: [],
    blocks: [],
    toolBindings: [],
    actionBindings: [],
    ontologyBinding: { objectTypeIds: [], readPolicy: "current_user" },
    execution: {
      defaultMode: "read_only",
      allowedModes: ["read_only"],
      reviewPolicy: "none",
      auditLevel: "summary"
    },
    evalSuiteIds: [],
    tags: [],
    projectBinding: {
      projectId,
      resourceId,
      resourceType: "runtime-logic"
    },
    updatedAt: "2026-05-31T00:00:00.000Z"
  };
}

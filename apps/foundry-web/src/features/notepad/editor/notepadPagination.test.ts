import { describe, expect, it } from "vitest";
import { createEmptyNotepadDocumentContent } from "#shared/notepad";
import {
  canSplitNotepadTableRowsInternally,
  canSplitNotepadTableRowContent,
  correctedNotepadPageStartSpacer,
  NOTEPAD_PX_PER_MM,
  estimateNotepadFootnoteHeight,
  pageIndexForPosition,
  planNotepadPagination,
  planNotepadPaginationWithFootnotes,
  resolveNotepadTablePaginationPolicy
} from "./notepadPagination";

describe("Notepad pagination projection", () => {
  it("restarts a whole bilingual block below every physical page top margin like Word", () => {
    const pageContentTopPx = 1_222.1;
    const naturalHeadingTopPx = 928.2;
    const spacer = correctedNotepadPageStartSpacer(
      pageContentTopPx,
      naturalHeadingTopPx
    );
    expect(spacer).toBeCloseTo(293.9, 1);
    expect(naturalHeadingTopPx + spacer).toBeCloseTo(pageContentTopPx, 5);
  });

  it("creates a second visual page for an explicit page break", () => {
    const content = createEmptyNotepadDocumentContent();
    const plan = planNotepadPagination(content, [
      { nodeType: "paragraph", heightPx: 40 },
      { nodeType: "pageBreak", heightPx: 20 },
      { nodeType: "paragraph", heightPx: 40 }
    ]);

    expect(plan.pages).toHaveLength(2);
    expect(plan.placements.map((placement) => placement.pageIndex)).toEqual([0, 0, 1]);
    expect(plan.pages[1]!.topPx).toBeGreaterThan(plan.pages[0]!.heightPx);
  });

  it("mirrors bilingual duplex content margins and keeps the gutter on the binding edge", () => {
    const content = createEmptyNotepadDocumentContent();
    const bilingual = "双面治理报告 Duplex Governance Report aligns 中文条款 Chinese clauses, English evidence, 责任签署 owner signatures, and audit notes 审计说明。".repeat(4);
    expect(bilingual.length).toBeGreaterThanOrEqual(300);
    content.pageSetup.marginLeftMm = 20;
    content.pageSetup.marginRightMm = 15;
    content.pageSetup.mirrorMargins = true;
    content.pageSetup.gutterMm = 10;
    content.document.content = [{ type: "paragraph", attrs: { nodeId: "duplex" }, content: [{ type: "text", text: bilingual }] }];
    const plan = planNotepadPagination(content, [
      { nodeType: "paragraph", heightPx: 40 },
      { nodeType: "pageBreak", heightPx: 20 },
      { nodeType: "paragraph", heightPx: 40 }
    ]);
    expect(plan.pages).toHaveLength(2);
    expect(plan.pages[0]!.contentLeftPx).toBeCloseTo(30 * NOTEPAD_PX_PER_MM);
    expect(plan.pages[1]!.contentLeftPx).toBeCloseTo(15 * NOTEPAD_PX_PER_MM);
    expect(plan.pages[0]!.contentWidthPx).toBeCloseTo(plan.pages[1]!.contentWidthPx);
    expect(plan.pages[0]!.columns[0]!.leftPx).toBeCloseTo(plan.pages[0]!.contentLeftPx);
    expect(plan.pages[1]!.columns[0]!.leftPx).toBeCloseTo(plan.pages[1]!.contentLeftPx);
  });

  it("uses the following section page geometry after a next-page boundary", () => {
    const content = createEmptyNotepadDocumentContent();
    content.document.content = [
      { type: "paragraph", attrs: { nodeId: "first" } },
      { type: "sectionBreak", attrs: { nodeId: "break", breakType: "nextPage", sectionId: "landscape" } },
      { type: "paragraph", attrs: { nodeId: "second" } }
    ];
    content.sectionOverrides = [{
      sectionId: "landscape",
      pageSetup: { ...content.pageSetup, orientation: "landscape" }
    }];
    const plan = planNotepadPagination(content, [
      { nodeType: "paragraph", heightPx: 40 },
      { nodeType: "sectionBreak", heightPx: 20, sectionId: "landscape", sectionBreakType: "nextPage" },
      { nodeType: "paragraph", heightPx: 40 }
    ]);

    expect(plan.pages).toHaveLength(2);
    expect(plan.pages[1]!.sectionId).toBe("landscape");
    expect(plan.pages[1]!.widthPx).toBeGreaterThan(plan.pages[1]!.heightPx);
    expect(plan.placements[2]!.widthPx).toBe(plan.pages[1]!.contentWidthPx);
  });

  it("starts an odd-page section on physical page three and keeps the alignment page in the previous section", () => {
    const content = createEmptyNotepadDocumentContent();
    const bilingual = "奇数页分节 Odd-page section keeps 中文条款 Chinese clauses, English evidence, 责任人 owners, 金额 amounts, and review notes 审阅说明 aligned for duplex publication. ".repeat(4);
    expect(bilingual.length).toBeGreaterThanOrEqual(300);
    content.document.content = [
      { type: "paragraph", attrs: { nodeId: "root-body" }, content: [{ type: "text", text: "前置正文 Root body" }] },
      { type: "sectionBreak", attrs: { nodeId: "odd-break", breakType: "oddPage", sectionId: "odd-section" } },
      { type: "paragraph", attrs: { nodeId: "odd-body" }, content: [{ type: "text", text: bilingual }] }
    ];
    const plan = planNotepadPagination(content, [
      { nodeType: "paragraph", heightPx: 80 },
      { nodeType: "sectionBreak", heightPx: 20, sectionId: "odd-section", sectionBreakType: "oddPage" },
      { nodeType: "paragraph", heightPx: 120 }
    ]);

    expect(plan.pages).toHaveLength(3);
    expect(plan.placements.map((placement) => placement.pageIndex)).toEqual([0, 0, 2]);
    expect(plan.pages[1]!.sectionId).toBe(plan.pages[0]!.sectionId);
    expect(plan.pages[1]!.endBlockIndex).toBeLessThan(plan.pages[1]!.startBlockIndex);
    expect(plan.pages[2]!.sectionId).toBe("odd-section");
    expect((plan.pages[2]!.index + 1) % 2).toBe(1);
  });

  it("starts an even-page section on physical page two without an unnecessary filler page", () => {
    const content = createEmptyNotepadDocumentContent();
    content.document.content = [
      { type: "paragraph", attrs: { nodeId: "even-root" } },
      { type: "sectionBreak", attrs: { nodeId: "even-break", breakType: "evenPage", sectionId: "even-section" } },
      { type: "paragraph", attrs: { nodeId: "even-body" } }
    ];
    const plan = planNotepadPagination(content, [
      { nodeType: "paragraph", heightPx: 80 },
      { nodeType: "sectionBreak", heightPx: 20, sectionId: "even-section", sectionBreakType: "evenPage" },
      { nodeType: "paragraph", heightPx: 80 }
    ]);

    expect(plan.pages).toHaveLength(2);
    expect(plan.placements.map((placement) => placement.pageIndex)).toEqual([0, 0, 1]);
    expect(plan.pages[1]!.sectionId).toBe("even-section");
    expect((plan.pages[1]!.index + 1) % 2).toBe(0);
  });

  it("adds a previous-section filler when an even-page section follows physical page two", () => {
    const content = createEmptyNotepadDocumentContent();
    content.document.content = [
      { type: "paragraph", attrs: { nodeId: "page-one" } },
      { type: "pageBreak", attrs: { nodeId: "to-page-two" } },
      { type: "paragraph", attrs: { nodeId: "page-two" } },
      { type: "sectionBreak", attrs: { nodeId: "even-after-two-break", breakType: "evenPage", sectionId: "even-after-two" } },
      { type: "paragraph", attrs: { nodeId: "page-four" } }
    ];
    const plan = planNotepadPagination(content, [
      { nodeType: "paragraph", heightPx: 80 },
      { nodeType: "pageBreak", heightPx: 20 },
      { nodeType: "paragraph", heightPx: 80 },
      { nodeType: "sectionBreak", heightPx: 20, sectionId: "even-after-two", sectionBreakType: "evenPage" },
      { nodeType: "paragraph", heightPx: 80 }
    ]);

    expect(plan.pages).toHaveLength(4);
    expect(plan.placements.map((placement) => placement.pageIndex)).toEqual([0, 0, 1, 1, 3]);
    expect(plan.pages[2]!.sectionId).toBe(plan.pages[1]!.sectionId);
    expect(plan.pages[2]!.endBlockIndex).toBeLessThan(plan.pages[2]!.startBlockIndex);
    expect(plan.pages[3]!.sectionId).toBe("even-after-two");
    expect((plan.pages[3]!.index + 1) % 2).toBe(0);
  });

  it("uses canonical A5 and landscape Legal geometry for bilingual sections", () => {
    const content = createEmptyNotepadDocumentContent();
    const bilingual = "标准纸张 Standard paper sizes keep 中文合同 Chinese contracts, English appendices, signatures 签署, and print geometry consistent. ".repeat(4);
    expect(bilingual.length).toBeGreaterThanOrEqual(300);
    content.pageSetup.pageSize = "A5";
    content.document.content = [
      { type: "paragraph", attrs: { nodeId: "a5-text" }, content: [{ type: "text", text: bilingual }] },
      { type: "sectionBreak", attrs: { nodeId: "legal-break", breakType: "nextPage", sectionId: "legal" } },
      { type: "paragraph", attrs: { nodeId: "legal-text" }, content: [{ type: "text", text: "Legal appendix 法律附录" }] }
    ];
    content.sectionOverrides = [{
      sectionId: "legal",
      pageSetup: { ...content.pageSetup, pageSize: "Legal", orientation: "landscape" }
    }];
    const plan = planNotepadPagination(content, [
      { nodeType: "paragraph", heightPx: 40 },
      { nodeType: "sectionBreak", heightPx: 20, sectionId: "legal", sectionBreakType: "nextPage" },
      { nodeType: "paragraph", heightPx: 40 }
    ]);
    expect(plan.pages[0]!.widthPx).toBeCloseTo(148 * NOTEPAD_PX_PER_MM);
    expect(plan.pages[0]!.heightPx).toBeCloseTo(210 * NOTEPAD_PX_PER_MM);
    expect(plan.pages[1]!.widthPx).toBeCloseTo(355.6 * NOTEPAD_PX_PER_MM);
    expect(plan.pages[1]!.heightPx).toBeCloseTo(215.9 * NOTEPAD_PX_PER_MM);
  });

  it("uses bounded custom millimetre dimensions as authoritative page geometry", () => {
    const content = createEmptyNotepadDocumentContent();
    const bilingual = "自定义版面 Custom paper supports specialized Chinese forms 中文表单, English certificates, signatures 签署, and archival print workflows. ".repeat(4);
    expect(bilingual.length).toBeGreaterThanOrEqual(300);
    content.pageSetup.pageSize = "Custom";
    content.pageSetup.customWidthMm = 180.5;
    content.pageSetup.customHeightMm = 260.7;
    content.document.content![0]!.content = [{ type: "text", text: bilingual }];
    const plan = planNotepadPagination(content, [{ nodeType: "paragraph", heightPx: 80 }]);
    expect(plan.pages[0]!.widthPx).toBeCloseTo(180.5 * NOTEPAD_PX_PER_MM);
    expect(plan.pages[0]!.heightPx).toBeCloseTo(260.7 * NOTEPAD_PX_PER_MM);
    expect(plan.pages[0]!.contentWidthPx).toBeLessThan(plan.pages[0]!.widthPx);
  });

  it("uses Word-compatible JIS B5 and landscape Executive geometry", () => {
    const content = createEmptyNotepadDocumentContent();
    const bilingual = "JIS 纸张与 Executive paper keep 中文报告, English appendices, signatures 签署, and governed print geometry consistent. ".repeat(4);
    expect(bilingual.length).toBeGreaterThanOrEqual(300);
    content.pageSetup.pageSize = "B5Jis";
    content.document.content = [
      { type: "paragraph", attrs: { nodeId: "b5-text" }, content: [{ type: "text", text: bilingual }] },
      { type: "sectionBreak", attrs: { nodeId: "executive-break", breakType: "nextPage", sectionId: "executive" } },
      { type: "paragraph", attrs: { nodeId: "executive-text" }, content: [{ type: "text", text: "Executive appendix 管理附录" }] }
    ];
    content.sectionOverrides = [{
      sectionId: "executive",
      pageSetup: { ...content.pageSetup, pageSize: "Executive", orientation: "landscape" }
    }];
    const plan = planNotepadPagination(content, [
      { nodeType: "paragraph", heightPx: 40 },
      { nodeType: "sectionBreak", heightPx: 20, sectionId: "executive", sectionBreakType: "nextPage" },
      { nodeType: "paragraph", heightPx: 40 }
    ]);
    expect(plan.pages[0]!.widthPx).toBeCloseTo(182 * NOTEPAD_PX_PER_MM);
    expect(plan.pages[0]!.heightPx).toBeCloseTo(257 * NOTEPAD_PX_PER_MM);
    expect(plan.pages[1]!.widthPx).toBeCloseTo(266.7 * NOTEPAD_PX_PER_MM);
    expect(plan.pages[1]!.heightPx).toBeCloseTo(184.15 * NOTEPAD_PX_PER_MM);
  });

  it("computes exact bilingual page column geometry without changing document blocks", () => {
    const content = createEmptyNotepadDocumentContent();
    content.pageSetup.columnLayout = { count: 3, gapMm: 10, separator: true };
    content.document.content = [{
      type: "paragraph",
      attrs: { nodeId: "bilingual-columns" },
      content: [{ type: "text", text: "运营摘要 Operations summary 中英混排 column geometry" }]
    }];
    const plan = planNotepadPagination(content, [{ nodeType: "paragraph", heightPx: 80 }]);
    const page = plan.pages[0]!;
    expect(page.columns).toHaveLength(3);
    expect(page.columns.map((column) => column.index)).toEqual([0, 1, 2]);
    expect(page.columns[0]!.separator).toBe(false);
    expect(page.columns[1]!.separator).toBe(true);
    expect(page.columns[2]!.leftPx).toBeGreaterThan(page.columns[1]!.leftPx);
    const occupiedWidth = page.columns.reduce((total, column) => total + column.widthPx, 0);
    expect(occupiedWidth).toBeLessThan(page.contentWidthPx);
    expect(content.document.content).toHaveLength(1);
  });

  it("allocates asymmetric bilingual columns from governed percentages", () => {
    const content = createEmptyNotepadDocumentContent();
    const bilingual = "非等宽分栏 Unequal columns support Chinese executive summaries 中文摘要, detailed English analysis, evidence tables 证据表, and publication notes. ".repeat(4);
    expect(bilingual.length).toBeGreaterThanOrEqual(300);
    content.pageSetup.columnLayout = { count: 3, gapMm: 10, separator: true, widthsPct: [20, 40, 40] };
    content.document.content![0]!.content = [{ type: "text", text: bilingual }];
    const plan = planNotepadPagination(content, [{ nodeType: "paragraph", heightPx: 80 }]);
    const [left, middle, right] = plan.pages[0]!.columns;
    expect(middle!.widthPx / left!.widthPx).toBeCloseTo(2);
    expect(right!.widthPx).toBeCloseTo(middle!.widthPx);
    expect(middle!.leftPx).toBeGreaterThan(left!.leftPx + left!.widthPx);
    expect(right!.separator).toBe(true);
  });

  it("flows whole bilingual blocks across columns before creating a physical page", () => {
    const content = createEmptyNotepadDocumentContent();
    content.pageSetup.columnLayout = { count: 3, gapMm: 10, separator: false };
    const contentHeight = planNotepadPagination(content, []).pages[0]!.contentHeightPx;
    const plan = planNotepadPagination(content, [
      { nodeType: "paragraph", heightPx: contentHeight * 0.6 },
      { nodeType: "paragraph", heightPx: contentHeight * 0.6 },
      { nodeType: "paragraph", heightPx: contentHeight * 0.6 }
    ]);
    expect(plan.pages).toHaveLength(1);
    expect(plan.placements.map((placement) => placement.columnIndex)).toEqual([0, 1, 2]);
    expect(plan.placements[1]!.spacerBeforePx).toBeLessThan(0);
    expect(plan.placements[0]!.widthPx).toBe(plan.pages[0]!.columns[0]!.widthPx);
  });

  it("moves bilingual content to the next governed column after a semantic column break", () => {
    const content = createEmptyNotepadDocumentContent();
    const bilingual = "分栏编排 Column composition keeps 中文条款 Chinese clauses, English evidence, 责任人 owners, 审核状态 review status, and publication notes together. ".repeat(4);
    expect(bilingual.length).toBeGreaterThanOrEqual(300);
    content.pageSetup.columnLayout = { count: 2, gapMm: 10, separator: true };
    content.document.content = [
      { type: "paragraph", attrs: { nodeId: "column-one" }, content: [{ type: "text", text: bilingual }] },
      { type: "columnBreak", attrs: { nodeId: "column-break-one" } },
      { type: "paragraph", attrs: { nodeId: "column-two" }, content: [{ type: "text", text: "第二栏 Second governed column" }] }
    ];

    const plan = planNotepadPagination(content, [
      { nodeType: "paragraph", heightPx: 120 },
      { nodeType: "columnBreak", heightPx: 20 },
      { nodeType: "paragraph", heightPx: 80 }
    ]);

    expect(plan.pages).toHaveLength(1);
    expect(plan.placements.map((placement) => placement.columnIndex)).toEqual([0, 0, 1]);
    expect(plan.placements[2]!.pageIndex).toBe(0);
    expect(plan.placements[2]!.spacerBeforePx).toBeLessThan(0);
    expect(plan.placements[2]!.leftPx).toBe(plan.pages[0]!.columns[1]!.leftPx);
  });

  it("advances a final-column break to the first column of the next physical page", () => {
    const content = createEmptyNotepadDocumentContent();
    content.pageSetup.columnLayout = { count: 2, gapMm: 10, separator: false };
    const plan = planNotepadPagination(content, [
      { nodeType: "paragraph", heightPx: 80 },
      { nodeType: "columnBreak", heightPx: 20 },
      { nodeType: "paragraph", heightPx: 80 },
      { nodeType: "columnBreak", heightPx: 20 },
      { nodeType: "paragraph", heightPx: 80 }
    ]);

    expect(plan.pages).toHaveLength(2);
    expect(plan.placements.map((placement) => [placement.pageIndex, placement.columnIndex])).toEqual([
      [0, 0], [0, 0], [0, 1], [0, 1], [1, 0]
    ]);
  });

  it("treats a column break in a single-column section as a physical page boundary", () => {
    const content = createEmptyNotepadDocumentContent();
    const plan = planNotepadPagination(content, [
      { nodeType: "paragraph", heightPx: 80 },
      { nodeType: "columnBreak", heightPx: 20 },
      { nodeType: "paragraph", heightPx: 80 }
    ]);

    expect(plan.pages).toHaveLength(2);
    expect(plan.placements.map((placement) => [placement.pageIndex, placement.columnIndex])).toEqual([
      [0, 0], [0, 0], [1, 0]
    ]);
  });

  it("pushes whole top-level blocks to the next page on overflow", () => {
    const content = createEmptyNotepadDocumentContent();
    const plan = planNotepadPagination(content, [
      { nodeType: "paragraph", heightPx: 800 },
      { nodeType: "paragraph", heightPx: 200 }
    ]);

    expect(plan.pages).toHaveLength(2);
    expect(plan.placements[1]!.pageIndex).toBe(1);
    expect(plan.placements[1]!.spacerBeforePx).toBeGreaterThan(0);
  });

  it("keeps continuous sections on the page unless page geometry changes", () => {
    const content = createEmptyNotepadDocumentContent();
    content.document.content = [
      { type: "paragraph", attrs: { nodeId: "first" } },
      { type: "sectionBreak", attrs: { nodeId: "break-1", breakType: "continuous", sectionId: "same" } },
      { type: "paragraph", attrs: { nodeId: "middle" } },
      { type: "sectionBreak", attrs: { nodeId: "break-2", breakType: "continuous", sectionId: "wide" } },
      { type: "paragraph", attrs: { nodeId: "last" } }
    ];
    content.sectionOverrides = [{
      sectionId: "wide",
      pageSetup: { ...content.pageSetup, orientation: "landscape" }
    }];
    const plan = planNotepadPagination(content, [
      { nodeType: "paragraph", heightPx: 40 },
      { nodeType: "sectionBreak", heightPx: 20, sectionId: "same", sectionBreakType: "continuous" },
      { nodeType: "paragraph", heightPx: 40 },
      { nodeType: "sectionBreak", heightPx: 20, sectionId: "wide", sectionBreakType: "continuous" },
      { nodeType: "paragraph", heightPx: 40 }
    ]);

    expect(plan.pages).toHaveLength(2);
    expect(plan.placements[2]!.pageIndex).toBe(0);
    expect(plan.placements[4]!.pageIndex).toBe(1);
  });

  it("splits a long paragraph between measured lines without persisting page nodes", () => {
    const content = createEmptyNotepadDocumentContent();
    const contentHeightPx = planNotepadPagination(content, []).pages[0]!.contentHeightPx;
    const lineHeightPx = contentHeightPx / 4;
    const plan = planNotepadPagination(content, [{
      nodeType: "paragraph",
      heightPx: lineHeightPx * 6,
      segments: measuredSegments(6, lineHeightPx)
    }]);

    expect(plan.pages).toHaveLength(2);
    expect(plan.splits).toEqual([expect.objectContaining({
      blockIndex: 0,
      offset: 40,
      fromPageIndex: 0,
      pageIndex: 1
    })]);
    expect(plan.splits[0]!.spacerBeforePx).toBeGreaterThan(0);
    expect(plan.pages[0]!.endBlockIndex).toBe(0);
    expect(plan.pages[1]!.startBlockIndex).toBe(0);
  });

  it("moves a paragraph to a fresh page when fewer than two lines fit", () => {
    const content = createEmptyNotepadDocumentContent();
    const contentHeightPx = planNotepadPagination(content, []).pages[0]!.contentHeightPx;
    const lineHeightPx = 40;
    const plan = planNotepadPagination(content, [
      { nodeType: "paragraph", heightPx: contentHeightPx - lineHeightPx * 1.5 },
      {
        nodeType: "paragraph",
        heightPx: lineHeightPx * 4,
        segments: measuredSegments(4, lineHeightPx)
      }
    ]);

    expect(plan.pages).toHaveLength(2);
    expect(plan.placements[1]!.pageIndex).toBe(1);
    expect(plan.splits).toHaveLength(0);
  });

  it("keeps at least two paragraph lines on the following page", () => {
    const content = createEmptyNotepadDocumentContent();
    const contentHeightPx = planNotepadPagination(content, []).pages[0]!.contentHeightPx;
    const lineHeightPx = contentHeightPx / 4;
    const plan = planNotepadPagination(content, [{
      nodeType: "paragraph",
      heightPx: lineHeightPx * 5,
      segments: measuredSegments(5, lineHeightPx)
    }]);

    expect(plan.splits[0]).toEqual(expect.objectContaining({ offset: 30, pageIndex: 1 }));
    expect(pageIndexForPosition(plan, 0, 29)).toBe(0);
    expect(pageIndexForPosition(plan, 0, 30)).toBe(1);
  });

  it("moves a keep-lines-together paragraph intact when it fits on a fresh page", () => {
    const content = createEmptyNotepadDocumentContent();
    const contentHeightPx = planNotepadPagination(content, []).pages[0]!.contentHeightPx;
    const plan = planNotepadPagination(content, [
      { nodeType: "paragraph", heightPx: contentHeightPx - 100 },
      {
        nodeType: "paragraph",
        heightPx: 200,
        keepLinesTogether: true,
        segments: measuredSegments(4, 50)
      }
    ]);

    expect(plan.pages).toHaveLength(2);
    expect(plan.placements[1]!.pageIndex).toBe(1);
    expect(plan.splits).toHaveLength(0);
  });

  it("allows an oversized keep-lines-together paragraph to split as a required fallback", () => {
    const content = createEmptyNotepadDocumentContent();
    const contentHeightPx = planNotepadPagination(content, []).pages[0]!.contentHeightPx;
    const lineHeightPx = contentHeightPx / 4;
    const plan = planNotepadPagination(content, [{
      nodeType: "paragraph",
      heightPx: lineHeightPx * 6,
      keepLinesTogether: true,
      segments: measuredSegments(6, lineHeightPx)
    }]);

    expect(plan.pages).toHaveLength(2);
    expect(plan.splits).toHaveLength(1);
  });

  it("permits a one-line boundary when widow-orphan control is disabled", () => {
    const content = createEmptyNotepadDocumentContent();
    const contentHeightPx = planNotepadPagination(content, []).pages[0]!.contentHeightPx;
    const plan = planNotepadPagination(content, [
      { nodeType: "paragraph", heightPx: contentHeightPx - 40 },
      {
        nodeType: "paragraph",
        heightPx: 90,
        minimumSegmentsPerPage: 1,
        segments: measuredSegments(3, 30)
      }
    ]);

    expect(plan.placements[1]!.pageIndex).toBe(0);
    expect(plan.splits[0]).toEqual(expect.objectContaining({ offset: 10, pageIndex: 1 }));
  });

  it("splits tables on row segments and reserves repeated-header height", () => {
    const content = createEmptyNotepadDocumentContent();
    const plan = planNotepadPagination(content, [{
      nodeType: "table",
      heightPx: 20 * 60,
      segments: measuredSegments(20, 60),
      minimumSegmentsPerPage: 1,
      continuationOverheadPx: 42,
      splitKind: "tableRow"
    }]);

    expect(plan.pages).toHaveLength(2);
    expect(plan.splits).toEqual([expect.objectContaining({
      blockIndex: 0,
      kind: "tableRow",
      continuationOverheadPx: 42,
      pageIndex: 1
    })]);
    expect(pageIndexForPosition(plan, 0, plan.splits[0]!.offset)).toBe(1);
  });

  it("splits an oversized ordinary table row at synchronized cell anchors", () => {
    const content = createEmptyNotepadDocumentContent();
    const segments = measuredSegments(6, 200).map((segment, index) => index === 3 ? {
      ...segment,
      anchors: [
        { offset: 40, fromOffset: 1, toOffset: 60, bottomPx: 800 },
        { offset: 100, fromOffset: 70, toOffset: 120, bottomPx: 790 }
      ],
      continuationOverheadPx: 0,
      rowEndOffset: 130,
      splitKind: "tableRowContent" as const
    } : segment);
    const plan = planNotepadPagination(content, [{
      nodeType: "table",
      heightPx: 1_200,
      segments,
      minimumSegmentsPerPage: 1,
      continuationOverheadPx: 48,
      splitKind: "tableRow"
    }]);

    expect(plan.pages).toHaveLength(2);
    expect(plan.splits[0]).toEqual(expect.objectContaining({
      anchors: expect.arrayContaining([expect.objectContaining({ offset: 100 })]),
      continuationOverheadPx: 0,
      kind: "tableRowContent",
      rowEndOffset: 130
    }));
    expect(pageIndexForPosition(plan, 0, 45)).toBe(1);
    expect(pageIndexForPosition(plan, 0, 80)).toBe(0);
    expect(pageIndexForPosition(plan, 0, 110)).toBe(1);
    expect(pageIndexForPosition(plan, 0, 130)).toBe(1);
  });

  it("keeps merged table rows atomic until a merged-cell continuation model exists", () => {
    expect(canSplitNotepadTableRowsInternally([
      { colspan: 1, rowspan: 1 },
      { colspan: 1, rowspan: 1 }
    ])).toBe(true);
    expect(canSplitNotepadTableRowsInternally([
      { colspan: 2, rowspan: 1 },
      { colspan: 1, rowspan: 1 }
    ])).toBe(false);
    expect(canSplitNotepadTableRowsInternally([
      { colspan: 1, rowspan: 2 }
    ])).toBe(false);
    expect(resolveNotepadTablePaginationPolicy({
      repeatHeaderRows: true,
      allowRowBreakAcrossPages: true
    }, false)).toEqual({ repeatHeaderRows: true, allowRowBreakAcrossPages: true });
    expect(resolveNotepadTablePaginationPolicy({
      repeatHeaderRows: false,
      allowRowBreakAcrossPages: false
    }, false)).toEqual({ repeatHeaderRows: false, allowRowBreakAcrossPages: false });
    expect(resolveNotepadTablePaginationPolicy({ allowRowBreakAcrossPages: true }, true))
      .toEqual({ repeatHeaderRows: true, allowRowBreakAcrossPages: false });
  });

  it("keeps vertical bilingual table rows atomic while horizontal rows remain splittable", () => {
    expect(canSplitNotepadTableRowContent(["horizontal", null])).toBe(true);
    expect(canSplitNotepadTableRowContent(["horizontal", "verticalRl"])).toBe(false);
    expect(canSplitNotepadTableRowContent(["verticalLr", "horizontal"])).toBe(false);
  });

  it("moves a heading with the start of its following block instead of orphaning it", () => {
    const content = createEmptyNotepadDocumentContent();
    const contentHeightPx = planNotepadPagination(content, []).pages[0]!.contentHeightPx;
    const plan = planNotepadPagination(content, [
      { nodeType: "paragraph", heightPx: contentHeightPx - 90 },
      { nodeType: "heading", heightPx: 50, keepWithNext: true },
      {
        nodeType: "paragraph",
        heightPx: 120,
        segments: measuredSegments(4, 30),
        minimumSegmentsPerPage: 2,
        splitKind: "paragraph"
      }
    ]);

    expect(plan.pages).toHaveLength(2);
    expect(plan.placements[1]!.pageIndex).toBe(1);
    expect(plan.placements[2]!.pageIndex).toBe(1);
  });

  it("forces a governed paragraph onto the next physical page instead of the next column", () => {
    const content = createEmptyNotepadDocumentContent();
    const bilingual = "段前分页 Page break before keeps 中文审批 Chinese approvals, English evidence, 责任人 owners, 金额 amounts, and review notes 审阅说明 together. ".repeat(4);
    expect(bilingual.length).toBeGreaterThanOrEqual(300);
    content.pageSetup.columnLayout = { count: 2, gapMm: 10, separator: true };
    content.document.content = [
      { type: "paragraph", attrs: { nodeId: "preceding" }, content: [{ type: "text", text: "前置正文 Preceding body" }] },
      { type: "paragraph", attrs: { nodeId: "forced", pageBreakBefore: true }, content: [{ type: "text", text: bilingual }] }
    ];
    const plan = planNotepadPagination(content, [
      { nodeType: "paragraph", heightPx: 80 },
      { nodeType: "paragraph", heightPx: 120, pageBreakBefore: true }
    ]);

    expect(plan.pages).toHaveLength(2);
    expect(plan.placements.map((placement) => [placement.pageIndex, placement.columnIndex])).toEqual([
      [0, 0], [1, 0]
    ]);
    expect(plan.placements[1]!.leftPx).toBe(plan.pages[1]!.columns[0]!.leftPx);
  });

  it("does not create an empty page when page-break-before is already at a fresh page top", () => {
    const content = createEmptyNotepadDocumentContent();
    const plan = planNotepadPagination(content, [
      { nodeType: "paragraph", heightPx: 80, pageBreakBefore: true }
    ]);

    expect(plan.pages).toHaveLength(1);
    expect(plan.placements[0]).toEqual(expect.objectContaining({ pageIndex: 0, columnIndex: 0 }));
  });

  it("uses the same segment contract for nested list text lines", () => {
    const content = createEmptyNotepadDocumentContent();
    const contentHeightPx = planNotepadPagination(content, []).pages[0]!.contentHeightPx;
    const lineHeightPx = contentHeightPx / 4;
    const plan = planNotepadPagination(content, [{
      nodeType: "orderedList",
      heightPx: lineHeightPx * 6,
      segments: measuredSegments(6, lineHeightPx),
      minimumSegmentsPerPage: 2,
      splitKind: "list"
    }]);

    expect(plan.splits[0]).toEqual(expect.objectContaining({ kind: "list", pageIndex: 1 }));
  });

  it("reserves real page-bottom space for mixed-language footnotes and repaginates body content", () => {
    const content = createEmptyNotepadDocumentContent();
    const base = planNotepadPagination(content, []);
    const contentHeight = base.pages[0]!.contentHeightPx;
    const blocks = [
      { nodeType: "paragraph", heightPx: contentHeight - 50 },
      { nodeType: "paragraph", heightPx: 40 }
    ];
    const withoutFootnotes = planNotepadPagination(content, blocks);
    expect(withoutFootnotes.pages).toHaveLength(1);

    const noteText = "依据董事会纪要与审计证据。Source: Board minutes and audit evidence 2026.";
    const withFootnotes = planNotepadPaginationWithFootnotes(content, blocks, [{
      blockIndex: 0,
      offset: 5,
      noteId: "board-source",
      number: 1,
      noteText,
      estimatedHeightPx: estimateNotepadFootnoteHeight(noteText)
    }]);
    expect(withFootnotes.pages).toHaveLength(2);
    expect(withFootnotes.placements[1]!.pageIndex).toBe(1);
    expect(withFootnotes.pages[0]!.contentHeightPx).toBeLessThan(contentHeight);
    expect(withFootnotes.footnotes).toEqual([expect.objectContaining({
      pageIndex: 0,
      overflow: false,
      entries: [expect.objectContaining({ noteId: "board-source", number: 1, noteText })]
    })]);
  });

  it("continues an oversized bilingual footnote across real continuation pages without losing text", () => {
    const content = createEmptyNotepadDocumentContent();
    const noteText = Array.from({ length: 120 }, (_, index) => (
      `第 ${index + 1} 项治理证据 Governance evidence ${index + 1}; `
    )).join("");
    const plan = planNotepadPaginationWithFootnotes(
      content,
      [{ nodeType: "paragraph", heightPx: 80 }],
      [{
        blockIndex: 0,
        offset: 3,
        noteId: "long-governance-source",
        number: 1,
        noteText,
        estimatedHeightPx: estimateNotepadFootnoteHeight(noteText)
      }]
    );

    expect(plan.footnotes.length).toBeGreaterThan(1);
    expect(plan.pages.length).toBeGreaterThanOrEqual(plan.footnotes.length);
    expect(plan.footnotes[0]!.entries[0]).toEqual(expect.objectContaining({
      continuedFromPrevious: false,
      continuesOnNext: true,
      fragmentIndex: 0
    }));
    expect(plan.footnotes[1]!.entries[0]).toEqual(expect.objectContaining({
      continuedFromPrevious: true,
      fragmentIndex: 1
    }));
    expect(plan.footnotes.flatMap((group) => group.entries).map((entry) => entry.noteText).join(""))
      .toBe(noteText);
    expect(plan.footnotes.at(-1)!.entries.at(-1)!.continuesOnNext).toBe(false);
  });
});

function measuredSegments(count: number, heightPx: number) {
  return Array.from({ length: count }, (_, index) => ({
    endOffset: (index + 1) * 10,
    heightPx
  }));
}

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  NOTEPAD_DOCUMENT_CONTENT_VERSION,
  createEmptyNotepadDocumentContent,
  formatNotepadPageNumber,
  isSafeNotepadLink,
  isNotepadImageAttributes,
  isNotepadDocumentContentEnvelope,
  parseNotepadDocumentContentEnvelope,
  notepadCollaborationRoomName,
  notepadContentPlainText,
  notepadPageDimensionsMm,
  notepadDocumentPlainText,
  resolveNotepadSectionPageSetup,
  resolveNotepadSectionPageRegionOptions,
  resolveNotepadEffectiveHorizontalMargins,
  resolveNotepadColumnWidthsPercent,
  resolveNotepadSectionRegion,
  selectNotepadPageRegionVariant
} from "./notepad.js";

describe("Notepad editor contract", () => {
  it("accepts only bounded project-resource picture identities", () => {
    const picture = {
      src: "/api/projects/project-a/resources/document-a/files/picture-a",
      assetResourceId: "document-a",
      assetFileId: "picture-a",
      fileName: "harbor.png",
      mimeType: "image/png",
      alt: "Harbor plan",
      title: null,
      widthMm: 80,
      wrapStyle: "square",
      alignment: "right"
    };
    assert.equal(isNotepadImageAttributes(picture), true);
    assert.equal(isNotepadImageAttributes({ ...picture, src: "data:image/png;base64,AAAA" }), false);
    assert.equal(isNotepadImageAttributes({ ...picture, src: "https://external.example/harbor.png" }), false);
    assert.equal(isNotepadImageAttributes({ ...picture, widthMm: 200 }), false);
  });

  it("accepts only governed link protocols and bounded document-relative targets", () => {
    assert.equal(isSafeNotepadLink("https://example.com/治理/policy?q=2026"), true);
    assert.equal(isSafeNotepadLink("mailto:support@example.com"), true);
    assert.equal(isSafeNotepadLink("tel:+86-400-123-4567"), true);
    assert.equal(isSafeNotepadLink("#退款政策"), true);
    assert.equal(isSafeNotepadLink("../policies/refund"), true);
    assert.equal(isSafeNotepadLink("javascript:alert(1)"), false);
    assert.equal(isSafeNotepadLink("data:text/html,unsafe"), false);
    assert.equal(isSafeNotepadLink(`https://example.com/${"x".repeat(2_048)}`), false);
  });

  it("creates a valid ProseMirror-compatible document envelope", () => {
    const content = createEmptyNotepadDocumentContent();

    assert.equal(content.version, NOTEPAD_DOCUMENT_CONTENT_VERSION);
    assert.equal(content.document.type, "doc");
    assert.equal(content.header.type, "doc");
    assert.equal(content.footer.type, "doc");
    assert.deepEqual(content.sectionOverrides, []);
    assert.equal(isNotepadDocumentContentEnvelope(content), true);
  });

  it("rejects content missing current named page regions", () => {
    const content = createEmptyNotepadDocumentContent();
    const bodyOnly = structuredClone(content) as unknown as Record<string, unknown>;
    delete bodyOnly.header;
    delete bodyOnly.footer;

    const normalized = parseNotepadDocumentContentEnvelope(bodyOnly);
    assert.equal(isNotepadDocumentContentEnvelope(bodyOnly), false);
    assert.equal(normalized, null);
  });

  it("rejects an older content envelope instead of upgrading it", () => {
    const previous = structuredClone(createEmptyNotepadDocumentContent()) as unknown as Record<string, unknown>;
    previous.version = 2;
    delete previous.pageRegionOptions;
    delete previous.firstPageHeader;
    delete previous.evenPageHeader;
    delete previous.firstPageFooter;
    delete previous.evenPageFooter;

    const normalized = parseNotepadDocumentContentEnvelope(previous);
    assert.equal(normalized, null);
  });

  it("resolves section page-region options and selects first/even/default variants", () => {
    const content = createEmptyNotepadDocumentContent();
    content.pageRegionOptions = { differentFirstPage: true, differentOddEven: true };
    content.document.content = [
      { type: "paragraph", attrs: { nodeId: "root-p" } },
      { type: "sectionBreak", attrs: { nodeId: "break-1", breakType: "nextPage", sectionId: "section-2" } },
      { type: "paragraph", attrs: { nodeId: "section-p" } }
    ];
    content.sectionOverrides = [{
      sectionId: "section-2",
      pageRegionOptions: { differentFirstPage: false, differentOddEven: true }
    }];

    assert.deepEqual(resolveNotepadSectionPageRegionOptions(content, "section-2"), {
      differentFirstPage: false,
      differentOddEven: true
    });
    assert.equal(selectNotepadPageRegionVariant(content.pageRegionOptions, 0, 0), "first");
    assert.equal(selectNotepadPageRegionVariant(content.pageRegionOptions, 1, 1), "even");
    assert.equal(selectNotepadPageRegionVariant(content.pageRegionOptions, 2, 2), "default");
  });

  it("rejects documents missing current section identities", () => {
    const content = createEmptyNotepadDocumentContent();
    const previousSchema = structuredClone(content) as unknown as Record<string, unknown>;
    previousSchema.editorSchemaVersion = 1;
    delete previousSchema.sectionOverrides;
    previousSchema.document = {
      type: "doc",
      content: [
        { type: "paragraph", attrs: { nodeId: "before" } },
        { type: "sectionBreak", attrs: { nodeId: "break-1", breakType: "nextPage" } },
        { type: "paragraph", attrs: { nodeId: "after" } }
      ]
    };

    const normalized = parseNotepadDocumentContentEnvelope(previousSchema);
    assert.equal(normalized, null);
  });

  it("rejects an older editor schema instead of upgrading it", () => {
    const previousSchema = structuredClone(createEmptyNotepadDocumentContent()) as unknown as Record<string, unknown>;
    previousSchema.editorSchemaVersion = 2;

    const normalized = parseNotepadDocumentContentEnvelope(previousSchema);

    assert.equal(normalized, null);
  });

  it("scopes stable node ids to their named document region", () => {
    const content = createEmptyNotepadDocumentContent();
    content.header.content![0]!.attrs!.nodeId = "paragraph-1";

    assert.equal(isNotepadDocumentContentEnvelope(content), true);
    content.header.content!.push({ type: "paragraph", attrs: { nodeId: "paragraph-1" } });
    assert.equal(isNotepadDocumentContentEnvelope(content), false);
  });

  it("projects header, body and footer text in document order", () => {
    const content = createEmptyNotepadDocumentContent();
    content.header.content![0]!.content = [{ type: "text", text: "Header" }];
    content.document.content![0]!.content = [{ type: "text", text: "Body" }];
    content.footer.content![0]!.content = [{ type: "text", text: "Footer" }];

    assert.equal(notepadContentPlainText(content), "Header\nBody\nFooter");
  });

  it("rejects the removed block-array document shape", () => {
    assert.equal(isNotepadDocumentContentEnvelope({
      kind: "foundry.notepad.document",
      version: 1,
      pageSetup: {},
      blocks: []
    }), false);
  });

  it("rejects editor nodes outside the platform schema", () => {
    const content = createEmptyNotepadDocumentContent();
    content.document.content = [{ type: "vendorPrivateNode" }];

    assert.equal(isNotepadDocumentContentEnvelope(content), false);
  });

  it("rejects structurally invalid ProseMirror trees", () => {
    const content = createEmptyNotepadDocumentContent();
    content.document.content = [{
      type: "tableRow",
      attrs: { nodeId: "row-at-document-root" },
      content: [{ type: "paragraph", attrs: { nodeId: "paragraph-in-row" } }]
    }];

    assert.equal(isNotepadDocumentContentEnvelope(content), false);
  });

  it("rejects unknown attributes and duplicate stable node ids", () => {
    const content = createEmptyNotepadDocumentContent();
    content.document.content = [
      { type: "paragraph", attrs: { nodeId: "duplicate", vendorPrivate: true } },
      { type: "paragraph", attrs: { nodeId: "duplicate" } }
    ];

    assert.equal(isNotepadDocumentContentEnvelope(content), false);
    delete content.document.content[0]?.attrs?.vendorPrivate;
    assert.equal(isNotepadDocumentContentEnvelope(content), false);
  });

  it("owns paragraph pagination rules as boolean schema attributes", () => {
    const content = createEmptyNotepadDocumentContent();
    Object.assign(content.document.content![0]!.attrs!, {
      keepLinesTogether: true,
      keepWithNext: true,
      widowOrphanControl: false,
      pageBreakBefore: true
    });

    assert.equal(isNotepadDocumentContentEnvelope(content), true);
    content.document.content![0]!.attrs!.pageBreakBefore = "true";
    assert.equal(isNotepadDocumentContentEnvelope(content), false);
  });

  it("owns bounded paragraph layout values for Chinese and English content", () => {
    const content = createEmptyNotepadDocumentContent();
    content.document.content = [{
      type: "paragraph",
      attrs: {
        nodeId: "mixed-layout",
        lineSpacing: 1.5,
        spaceBeforePt: 6,
        spaceAfterPt: 8,
        leftIndentMm: 7.4,
        rightIndentMm: 0,
        firstLineIndentMm: -7.4
      },
      content: [{ type: "text", text: "中英混排 Layout 2026：数据治理 Data Governance。" }]
    }];

    assert.equal(isNotepadDocumentContentEnvelope(content), true);
    const invalidSpacing = structuredClone(content);
    const exactSpacing = structuredClone(content);
    exactSpacing.document.content![0]!.attrs!.lineSpacing = null;
    exactSpacing.document.content![0]!.attrs!.lineSpacingMode = "exact";
    exactSpacing.document.content![0]!.attrs!.exactLineSpacingPt = 20;
    assert.equal(isNotepadDocumentContentEnvelope(exactSpacing), true);
    const orphanExactValue = structuredClone(content);
    orphanExactValue.document.content![0]!.attrs!.exactLineSpacingPt = 20;
    assert.equal(isNotepadDocumentContentEnvelope(orphanExactValue), false);
    invalidSpacing.document.content![0]!.attrs!.lineSpacing = 3.05;
    assert.equal(isNotepadDocumentContentEnvelope(invalidSpacing), false);
    const invalidPointStep = structuredClone(content);
    invalidPointStep.document.content![0]!.attrs!.spaceAfterPt = 8.25;
    assert.equal(isNotepadDocumentContentEnvelope(invalidPointStep), false);
    const invalidIndentStep = structuredClone(content);
    invalidIndentStep.document.content![0]!.attrs!.leftIndentMm = 7.45;
    assert.equal(isNotepadDocumentContentEnvelope(invalidIndentStep), false);
  });

  it("owns bilingual drop caps without rewriting a 300-character paragraph", () => {
    const content = createEmptyNotepadDocumentContent();
    const bilingual = "治理 Governance starts with accountable ownership, 清晰边界 clear boundaries, 可验证证据 verifiable evidence, and reversible decisions. ".repeat(4);
    assert.ok(bilingual.length >= 300);
    content.document.content = [{
      type: "paragraph",
      attrs: { nodeId: "bilingual-drop-cap", dropCapMode: "dropped", dropCapLines: 3 },
      content: [{ type: "text", text: bilingual }]
    }];

    assert.equal(isNotepadDocumentContentEnvelope(content), true);
    assert.equal(content.document.content[0]!.content![0]!.text, bilingual);
    const invalidLines = structuredClone(content);
    invalidLines.document.content![0]!.attrs!.dropCapLines = 6;
    assert.equal(isNotepadDocumentContentEnvelope(invalidLines), false);
    const orphanLines = structuredClone(content);
    orphanLines.document.content![0]!.attrs!.dropCapMode = null;
    assert.equal(isNotepadDocumentContentEnvelope(orphanLines), false);
  });

  it("owns a bounded default tab interval for long bilingual aligned text", () => {
    const content = createEmptyNotepadDocumentContent();
    const bilingual = "项目 Project\t负责人 Owner\t状态 Status；治理 Governance\t平台 Platform\t已验证 Verified。".repeat(7);
    assert.ok(bilingual.length >= 300);
    content.document.content = [{
      type: "paragraph",
      attrs: {
        nodeId: "bilingual-tabs",
        tabIntervalMm: 12.5,
        tabStops: [
          { positionMm: 35, alignment: "center", leader: "dots" },
          { positionMm: 82.5, alignment: "right", leader: "dashes" },
          { positionMm: 120, alignment: "decimal", leader: "line" }
        ]
      },
      content: [{ type: "text", text: bilingual }]
    }];
    assert.equal(isNotepadDocumentContentEnvelope(content), true);
    assert.equal(content.document.content[0]!.content![0]!.text, bilingual);
    const invalid = structuredClone(content);
    invalid.document.content![0]!.attrs!.tabIntervalMm = 12.25;
    assert.equal(isNotepadDocumentContentEnvelope(invalid), false);
    const unsorted = structuredClone(content);
    unsorted.document.content![0]!.attrs!.tabStops = [
      { positionMm: 82.5, alignment: "left", leader: "none" },
      { positionMm: 35, alignment: "left", leader: "none" }
    ];
    assert.equal(isNotepadDocumentContentEnvelope(unsorted), false);
    const arbitraryAlignment = structuredClone(content);
    (arbitraryAlignment.document.content![0]!.attrs!.tabStops as Array<Record<string, unknown>>)[0]!.alignment = "bar";
    assert.equal(isNotepadDocumentContentEnvelope(arbitraryAlignment), false);
    const arbitraryLeader = structuredClone(content);
    (arbitraryLeader.document.content![0]!.attrs!.tabStops as Array<Record<string, unknown>>)[0]!.leader = "stars";
    assert.equal(isNotepadDocumentContentEnvelope(arbitraryLeader), false);
  });

  it("owns semantic page-number fields beside a 300-character bilingual body", () => {
    const content = createEmptyNotepadDocumentContent();
    const bilingual = "年度治理报告 Annual Governance Report records decisions, 责任 owners, evidence 证据, and review status 复核状态。".repeat(5);
    assert.ok(bilingual.length >= 300);
    content.document.content![0]!.content = [{ type: "text", text: bilingual }];
    content.footer.content![0]!.content = [
      { type: "text", text: "第 " },
      { type: "pageField", attrs: { nodeId: "footer-page", fieldKind: "pageNumber" } },
      { type: "text", text: " / " },
      { type: "pageField", attrs: { nodeId: "footer-pages", fieldKind: "pageCount" } },
      { type: "text", text: " 页 Page" }
    ];
    assert.equal(isNotepadDocumentContentEnvelope(content), true);
    assert.match(notepadContentPlainText(content), /第 \{PAGE\} \/ \{NUMPAGES\} 页 Page/u);
    const invalid = structuredClone(content);
    invalid.footer.content![0]!.content![1]!.attrs!.fieldKind = "sectionPages";
    assert.equal(isNotepadDocumentContentEnvelope(invalid), false);
  });

  it("owns bounded Arabic, Roman and CJK section page numbering", () => {
    const content = createEmptyNotepadDocumentContent();
    content.pageSetup.pageNumbering = { format: "lowerRoman", startAt: 3, restart: false };
    assert.equal(isNotepadDocumentContentEnvelope(content), true);
    assert.equal(formatNotepadPageNumber(3, "lowerRoman"), "iii");
    assert.equal(formatNotepadPageNumber(14, "upperRoman"), "XIV");
    assert.equal(formatNotepadPageNumber(11, "cjk"), "十一");
    assert.equal(formatNotepadPageNumber(105, "cjk"), "一百零五");
    const invalidStart = structuredClone(content);
    invalidStart.pageSetup.pageNumbering!.startAt = 0;
    assert.equal(isNotepadDocumentContentEnvelope(invalidStart), false);
    const invalidFormat = structuredClone(content);
    invalidFormat.pageSetup.pageNumbering!.format = "alphabetic" as "decimal";
    assert.equal(isNotepadDocumentContentEnvelope(invalidFormat), false);
  });

  it("owns a governed bilingual watermark outside document plain text", () => {
    const content = createEmptyNotepadDocumentContent();
    const bilingual = "机密项目报告 Confidential Project Report records governance decisions, 责任人 owners, evidence 证据, and review status 复核状态。".repeat(4);
    assert.ok(bilingual.length >= 300);
    content.document.content![0]!.content = [{ type: "text", text: bilingual }];
    content.pageSetup.watermark = {
      text: "内部审阅 INTERNAL REVIEW",
      layout: "diagonal",
      color: "#b83232",
      fontSizePt: 48,
      opacity: 0.15
    };
    assert.equal(isNotepadDocumentContentEnvelope(content), true);
    assert.equal(notepadContentPlainText(content).includes("INTERNAL REVIEW"), false);
    const invalidOpacity = structuredClone(content);
    invalidOpacity.pageSetup.watermark!.opacity = 0.17;
    assert.equal(isNotepadDocumentContentEnvelope(invalidOpacity), false);
    const invalidText = structuredClone(content);
    invalidText.pageSetup.watermark!.text = "X".repeat(81);
    assert.equal(isNotepadDocumentContentEnvelope(invalidText), false);
  });

  it("owns mirrored inside/outside margins and a bounded binding gutter", () => {
    const content = createEmptyNotepadDocumentContent();
    const bilingual = "双面治理报告 Duplex Governance Report aligns 中文条款 Chinese clauses, English evidence, 责任签署 owner signatures, and audit notes 审计说明。".repeat(4);
    assert.ok(bilingual.length >= 300);
    content.document.content![0]!.content = [{ type: "text", text: bilingual }];
    Object.assign(content.pageSetup, {
      marginLeftMm: 20,
      marginRightMm: 15,
      mirrorMargins: true,
      gutterMm: 10
    });
    assert.equal(isNotepadDocumentContentEnvelope(content), true);
    assert.deepEqual(resolveNotepadEffectiveHorizontalMargins(content.pageSetup, 0), {
      leftMm: 30, rightMm: 15, insideMm: 30, outsideMm: 15, gutterMm: 10
    });
    assert.deepEqual(resolveNotepadEffectiveHorizontalMargins(content.pageSetup, 1), {
      leftMm: 15, rightMm: 30, insideMm: 30, outsideMm: 15, gutterMm: 10
    });
    const invalid = structuredClone(content);
    invalid.pageSetup.gutterMm = 30.5;
    assert.equal(isNotepadDocumentContentEnvelope(invalid), false);
  });

  it("owns bilingual line-breaking and English hyphenation strategies", () => {
    const content = createEmptyNotepadDocumentContent();
    const bilingual = "跨语言排版 Cross-language typography must preserve 中文治理条款, English accountability, and extraordinarilylongunbrokenidentifiers without rewriting source content. ".repeat(4);
    assert.ok(bilingual.length >= 300);
    content.document.content = [{
      type: "paragraph",
      attrs: {
        nodeId: "bilingual-flow", lineBreakMode: "breakAnywhere", hyphenation: "auto",
        cjkPunctuationSpacing: "trimStart", cjkTextAutospace: "normal", cjkLineBreakRule: "strict"
      },
      content: [{ type: "text", text: bilingual }]
    }];
    assert.equal(isNotepadDocumentContentEnvelope(content), true);
    assert.equal(content.document.content[0]!.content![0]!.text, bilingual);
    const invalid = structuredClone(content);
    invalid.document.content![0]!.attrs!.lineBreakMode = "word-break: break-all";
    assert.equal(isNotepadDocumentContentEnvelope(invalid), false);
    const invalidPunctuation = structuredClone(content);
    invalidPunctuation.document.content![0]!.attrs!.cjkPunctuationSpacing = "text-spacing-trim: trim-all";
    assert.equal(isNotepadDocumentContentEnvelope(invalidPunctuation), false);
    const invalidAutospace = structuredClone(content);
    invalidAutospace.document.content![0]!.attrs!.cjkTextAutospace = "calc(1em)";
    assert.equal(isNotepadDocumentContentEnvelope(invalidAutospace), false);
    const invalidCjkLineBreak = structuredClone(content);
    invalidCjkLineBreak.document.content![0]!.attrs!.cjkLineBreakRule = "line-break: anywhere";
    assert.equal(isNotepadDocumentContentEnvelope(invalidCjkLineBreak), false);
  });

  it("owns safe paragraph borders and shading for bilingual callouts", () => {
    const content = createEmptyNotepadDocumentContent();
    content.document.content = [{
      type: "paragraph",
      attrs: {
        nodeId: "governance-callout",
        paragraphBackgroundColor: "#fff3cd",
        paragraphBorderStyle: "solid",
        paragraphBorderColor: "#d9822b",
        paragraphBorderWidthPt: 1.5,
        paragraphPaddingPt: 8
      },
      content: [{ type: "text", text: "重要提示 Important: verify approval evidence before publishing." }]
    }];
    assert.equal(isNotepadDocumentContentEnvelope(content), true);
    const unsafeColor = structuredClone(content);
    unsafeColor.document.content![0]!.attrs!.paragraphBackgroundColor = "url(javascript:alert(1))";
    assert.equal(isNotepadDocumentContentEnvelope(unsafeColor), false);
    const unsafeWidth = structuredClone(content);
    unsafeWidth.document.content![0]!.attrs!.paragraphBorderWidthPt = 3.5;
    assert.equal(isNotepadDocumentContentEnvelope(unsafeWidth), false);
  });

  it("owns compatible named paragraph styles without accepting level drift", () => {
    const content = createEmptyNotepadDocumentContent();
    content.document.content = [
      {
        type: "paragraph",
        attrs: { nodeId: "document-title", paragraphStyle: "title" },
        content: [{ type: "text", text: "客户支持政策 Company Support Policy" }]
      },
      {
        type: "heading",
        attrs: { nodeId: "scope-heading", level: 2, paragraphStyle: "heading2" },
        content: [{ type: "text", text: "服务范围 Service scope" }]
      },
      {
        type: "paragraph",
        attrs: { nodeId: "policy-quote", paragraphStyle: "bodyFirstLine" },
        content: [{ type: "text", text: "先确认事实，再给出 next action。" }]
      }
    ];

    assert.equal(isNotepadDocumentContentEnvelope(content), true);
    const mismatchedHeading = structuredClone(content);
    mismatchedHeading.document.content![1]!.attrs!.paragraphStyle = "heading1";
    assert.equal(isNotepadDocumentContentEnvelope(mismatchedHeading), false);
    const paragraphHeadingStyle = structuredClone(content);
    paragraphHeadingStyle.document.content![2]!.attrs!.paragraphStyle = "heading3";
    assert.equal(isNotepadDocumentContentEnvelope(paragraphHeadingStyle), false);
    const vendorStyle = structuredClone(content);
    vendorStyle.document.content![0]!.attrs!.paragraphStyle = "vendorPrivateStyle";
    assert.equal(isNotepadDocumentContentEnvelope(vendorStyle), false);
  });

  it("owns interoperable bullet and numbering styles for mixed-language lists", () => {
    const content = createEmptyNotepadDocumentContent();
    content.document.content = [
      {
        type: "bulletList",
        attrs: { nodeId: "scope-list", bulletStyle: "square" },
        content: [{
          type: "listItem",
          attrs: { nodeId: "scope-item" },
          content: [{
            type: "paragraph",
            attrs: { nodeId: "scope-text" },
            content: [{ type: "text", text: "服务范围 Service scope" }]
          }]
        }]
      },
      {
        type: "orderedList",
        attrs: { nodeId: "workflow-list", start: 3, type: "A", numberingStyle: "upperAlpha", multilevel: true },
        content: [{
          type: "listItem",
          attrs: { nodeId: "workflow-item" },
          content: [{
            type: "paragraph",
            attrs: { nodeId: "workflow-text" },
            content: [{ type: "text", text: "确认事实 Confirm facts" }]
          }]
        }]
      }
    ];

    assert.equal(isNotepadDocumentContentEnvelope(content), true);
    const mismatchedType = structuredClone(content);
    mismatchedType.document.content![1]!.attrs!.type = "i";
    assert.equal(isNotepadDocumentContentEnvelope(mismatchedType), false);
    const invalidStart = structuredClone(content);
    invalidStart.document.content![1]!.attrs!.start = 10_000;
    assert.equal(isNotepadDocumentContentEnvelope(invalidStart), false);
    const invalidMultilevel = structuredClone(content);
    invalidMultilevel.document.content![1]!.attrs!.multilevel = "true";
    assert.equal(isNotepadDocumentContentEnvelope(invalidMultilevel), false);
    const vendorBullet = structuredClone(content);
    vendorBullet.document.content![0]!.attrs!.bulletStyle = "vendor-marker";
    assert.equal(isNotepadDocumentContentEnvelope(vendorBullet), false);
    const cjk = structuredClone(content);
    cjk.document.content![1]!.attrs!.numberingStyle = "cjkIdeographic";
    cjk.document.content![1]!.attrs!.type = null;
    assert.equal(isNotepadDocumentContentEnvelope(cjk), true);
  });

  it("owns table style, layout and cell presentation without accepting arbitrary CSS", () => {
    const content = createEmptyNotepadDocumentContent();
    content.document.content = [{
      type: "table",
      attrs: {
        nodeId: "service-table",
        tableStyle: "headerAccent",
        layoutMode: "fixed",
        widthPct: 90,
        alignment: "left",
        leftIndentMm: 12.5,
        cellSpacingPt: 4,
        repeatHeaderRows: true,
        allowRowBreakAcrossPages: false
      },
      content: [{
        type: "tableRow",
        attrs: { nodeId: "service-row" },
        content: [{
          type: "tableHeader",
          attrs: {
            nodeId: "service-header",
            colspan: 1,
            rowspan: 1,
            align: "justify",
            verticalAlign: "middle",
            textDirection: "verticalRl",
            backgroundColor: "#d9ecff",
            borderStyle: "double",
            borderColor: "#1f4b7a",
            borderWidthPt: 1.5,
            borderSides: ["top", "bottom"],
            paddingTopPt: 4,
            paddingRightPt: 8,
            paddingBottomPt: 6,
            paddingLeftPt: 8
          },
          content: [{
            type: "paragraph",
            attrs: { nodeId: "service-header-text" },
            content: [{ type: "text", text: "服务等级 Service level" }]
          }]
        }]
      }]
    }];

    assert.equal(isNotepadDocumentContentEnvelope(content), true);
    const invalidWidth = structuredClone(content);
    invalidWidth.document.content![0]!.attrs!.widthPct = 24;
    assert.equal(isNotepadDocumentContentEnvelope(invalidWidth), false);
    const vendorStyle = structuredClone(content);
    vendorStyle.document.content![0]!.attrs!.tableStyle = "vendor-table";
    assert.equal(isNotepadDocumentContentEnvelope(vendorStyle), false);
    const invalidTableAlignment = structuredClone(content);
    invalidTableAlignment.document.content![0]!.attrs!.alignment = "justify";
    assert.equal(isNotepadDocumentContentEnvelope(invalidTableAlignment), false);
    const invalidTableIndent = structuredClone(content);
    invalidTableIndent.document.content![0]!.attrs!.leftIndentMm = 12.25;
    assert.equal(isNotepadDocumentContentEnvelope(invalidTableIndent), false);
    const invalidCellSpacing = structuredClone(content);
    invalidCellSpacing.document.content![0]!.attrs!.cellSpacingPt = 12.5;
    assert.equal(isNotepadDocumentContentEnvelope(invalidCellSpacing), false);
    const invalidAlignment = structuredClone(content);
    invalidAlignment.document.content![0]!.content![0]!.content![0]!.attrs!.verticalAlign = "baseline";
    assert.equal(isNotepadDocumentContentEnvelope(invalidAlignment), false);
    const invalidHorizontalAlignment = structuredClone(content);
    invalidHorizontalAlignment.document.content![0]!.content![0]!.content![0]!.attrs!.align = "start";
    assert.equal(isNotepadDocumentContentEnvelope(invalidHorizontalAlignment), false);
    const invalidTextDirection = structuredClone(content);
    invalidTextDirection.document.content![0]!.content![0]!.content![0]!.attrs!.textDirection = "rotate-45";
    assert.equal(isNotepadDocumentContentEnvelope(invalidTextDirection), false);
    const orphanBorderColor = structuredClone(content);
    orphanBorderColor.document.content![0]!.content![0]!.content![0]!.attrs!.borderStyle = null;
    assert.equal(isNotepadDocumentContentEnvelope(orphanBorderColor), false);
    const invalidBorderWidth = structuredClone(content);
    invalidBorderWidth.document.content![0]!.content![0]!.content![0]!.attrs!.borderWidthPt = 3.5;
    assert.equal(isNotepadDocumentContentEnvelope(invalidBorderWidth), false);
    const nonCanonicalBorderSides = structuredClone(content);
    nonCanonicalBorderSides.document.content![0]!.content![0]!.content![0]!.attrs!.borderSides = ["bottom", "top"];
    assert.equal(isNotepadDocumentContentEnvelope(nonCanonicalBorderSides), false);
    const invalidWrapText = structuredClone(content);
    invalidWrapText.document.content![0]!.content![0]!.content![0]!.attrs!.wrapText = "no";
    assert.equal(isNotepadDocumentContentEnvelope(invalidWrapText), false);
    const unsafeFill = structuredClone(content);
    unsafeFill.document.content![0]!.content![0]!.content![0]!.attrs!.backgroundColor = "url(javascript:alert(1))";
    assert.equal(isNotepadDocumentContentEnvelope(unsafeFill), false);
    const invalidPadding = structuredClone(content);
    invalidPadding.document.content![0]!.content![0]!.content![0]!.attrs!.paddingLeftPt = 25;
    assert.equal(isNotepadDocumentContentEnvelope(invalidPadding), false);
    const invalidPaginationPolicy = structuredClone(content);
    invalidPaginationPolicy.document.content![0]!.attrs!.repeatHeaderRows = "yes";
    assert.equal(isNotepadDocumentContentEnvelope(invalidPaginationPolicy), false);
  });

  it("owns four-sided cell padding around 300-character bilingual table content", () => {
    const content = createEmptyNotepadDocumentContent();
    const bilingual = "表格治理 Table governance records Chinese requirements 中文要求, English evidence, responsible owners 责任人, and review decisions. ".repeat(4);
    assert.ok(bilingual.length >= 300);
    content.document.content = [{
      type: "table",
      attrs: { nodeId: "padded-table", widthPct: 75, alignment: "right", leftIndentMm: 15, cellSpacingPt: 4 },
      content: [{
        type: "tableRow",
        attrs: { nodeId: "padded-row", minimumHeightPt: 36 },
        content: [{
          type: "tableCell",
          attrs: {
            nodeId: "padded-cell", colspan: 1, rowspan: 1,
            align: "justify", wrapText: false,
            textDirection: "verticalRl",
            borderStyle: "dashed", borderColor: "#1f4b7a", borderWidthPt: 2,
            borderSides: ["bottom"],
            paddingTopPt: 4, paddingRightPt: 8, paddingBottomPt: 12, paddingLeftPt: 16
          },
          content: [{
            type: "paragraph",
            attrs: { nodeId: "padded-text" },
            content: [{ type: "text", text: bilingual }]
          }]
        }]
      }]
    }];
    assert.equal(isNotepadDocumentContentEnvelope(content), true);
    assert.equal(content.document.content[0]!.content![0]!.content![0]!.content![0]!.content![0]!.text, bilingual);
    const invalidHeight = structuredClone(content);
    invalidHeight.document.content![0]!.content![0]!.attrs!.minimumHeightPt = 9.5;
    assert.equal(isNotepadDocumentContentEnvelope(invalidHeight), false);
  });

  it("owns a semantic bilingual table of contents with stable heading targets", () => {
    const content = createEmptyNotepadDocumentContent();
    content.document.content = [
      {
        type: "tableOfContents",
        attrs: {
          nodeId: "toc-1",
          title: "目录 Contents",
          maxLevel: 2,
          includePageNumbers: true,
          entries: [
            { targetNodeId: "heading-cn-en", title: "项目概览 Project overview", level: 1, pageNumber: 1 },
            { targetNodeId: "heading-policy", title: "治理策略 Governance policy", level: 2, pageNumber: 2 }
          ]
        }
      },
      {
        type: "heading",
        attrs: { nodeId: "heading-cn-en", level: 1 },
        content: [{ type: "text", text: "项目概览 Project overview" }]
      },
      {
        type: "heading",
        attrs: { nodeId: "heading-policy", level: 2 },
        content: [{ type: "text", text: "治理策略 Governance policy" }]
      }
    ];
    assert.equal(isNotepadDocumentContentEnvelope(content), true);
    const duplicateTarget = structuredClone(content);
    const entries = duplicateTarget.document.content![0]!.attrs!.entries as Array<Record<string, unknown>>;
    entries.push({ ...entries[0] });
    assert.equal(isNotepadDocumentContentEnvelope(duplicateTarget), false);
    const unsafeLevel = structuredClone(content);
    (unsafeLevel.document.content![0]!.attrs!.entries as Array<Record<string, unknown>>)[1]!.level = 3;
    assert.equal(isNotepadDocumentContentEnvelope(unsafeLevel), false);
  });

  it("owns named bookmarks and diagnostic cross references as inline document semantics", () => {
    const content = createEmptyNotepadDocumentContent();
    content.document.content = [{
      type: "paragraph",
      attrs: { nodeId: "reference-paragraph" },
      content: [
        { type: "text", text: "请参阅 See " },
        { type: "bookmark", attrs: { nodeId: "bookmark-policy", name: "退款政策_RefundPolicy" } },
        { type: "text", text: "the policy at " },
        {
          type: "crossReference",
          attrs: {
            nodeId: "reference-policy",
            targetNodeId: "bookmark-policy",
            displayMode: "titleAndPage",
            resolvedText: "退款政策_RefundPolicy（第 2 页 / Page 2）",
            fallbackText: "[退款政策引用失效 / Missing refund policy]",
            targetStatus: "resolved"
          }
        }
      ]
    }];
    assert.equal(isNotepadDocumentContentEnvelope(content), true);
    const duplicateBookmark = structuredClone(content);
    duplicateBookmark.document.content![0]!.content!.push({
      type: "bookmark",
      attrs: { nodeId: "bookmark-policy-copy", name: "退款政策_RefundPolicy" }
    });
    assert.equal(isNotepadDocumentContentEnvelope(duplicateBookmark), false);
    const invalidResolvedReference = structuredClone(content);
    invalidResolvedReference.document.content![0]!.content![3]!.attrs!.resolvedText = "";
    assert.equal(isNotepadDocumentContentEnvelope(invalidResolvedReference), false);
    const missingReference = structuredClone(content);
    Object.assign(missingReference.document.content![0]!.content![3]!.attrs!, {
      targetStatus: "missing",
      resolvedText: ""
    });
    assert.equal(isNotepadDocumentContentEnvelope(missingReference), true);
  });

  it("owns bilingual footnote and endnote references with bounded text", () => {
    const content = createEmptyNotepadDocumentContent();
    content.document.content = [{
      type: "paragraph",
      attrs: { nodeId: "notes-paragraph" },
      content: [
        { type: "text", text: "本政策生效于 2026 年 Policy effective date" },
        {
          type: "noteReference",
          attrs: {
            nodeId: "note-reference-1",
            noteId: "policy-effective-date",
            noteKind: "footnote",
            number: 1,
            noteText: "日期以董事会批准日为准。The effective date follows board approval."
          }
        },
        { type: "text", text: "，更多背景见附注" },
        {
          type: "noteReference",
          attrs: {
            nodeId: "note-reference-2",
            noteId: "policy-background",
            noteKind: "endnote",
            number: 1,
            noteText: "背景材料 Background material: Governance Review 2026."
          }
        }
      ]
    }];
    assert.equal(isNotepadDocumentContentEnvelope(content), true);
    const duplicateNoteId = structuredClone(content);
    duplicateNoteId.document.content![0]!.content![3]!.attrs!.noteId = "policy-effective-date";
    assert.equal(isNotepadDocumentContentEnvelope(duplicateNoteId), false);
    const controlCharacter = structuredClone(content);
    controlCharacter.document.content![0]!.content![1]!.attrs!.noteText = "unsafe\u0000text";
    assert.equal(isNotepadDocumentContentEnvelope(controlCharacter), false);
  });

  it("owns independently numbered figure, table and equation captions", () => {
    const content = createEmptyNotepadDocumentContent();
    content.document.content = [
      {
        type: "caption",
        attrs: { nodeId: "figure-caption", captionKind: "figure", number: 1 },
        content: [{ type: "text", text: "系统总体架构 System architecture" }]
      },
      {
        type: "caption",
        attrs: { nodeId: "table-caption", captionKind: "table", number: 1 },
        content: [{ type: "text", text: "服务等级指标 Service-level metrics" }]
      },
      {
        type: "caption",
        attrs: { nodeId: "equation-caption", captionKind: "equation", number: 1 },
        content: [{ type: "text", text: "风险评分函数 Risk scoring function" }]
      }
    ];
    assert.equal(isNotepadDocumentContentEnvelope(content), true);
    const invalidKind = structuredClone(content);
    invalidKind.document.content![0]!.attrs!.captionKind = "photo";
    assert.equal(isNotepadDocumentContentEnvelope(invalidKind), false);
    const invalidNumber = structuredClone(content);
    invalidNumber.document.content![1]!.attrs!.number = 0;
    assert.equal(isNotepadDocumentContentEnvelope(invalidNumber), false);
  });

  it("owns semantic figure and table indexes with stable targets and page numbers", () => {
    const content = createEmptyNotepadDocumentContent();
    content.document.content = [{
      type: "captionIndex",
      attrs: {
        nodeId: "figure-index",
        captionKind: "figure",
        title: "插图目录 List of Figures",
        entries: [
          { targetNodeId: "figure-architecture", number: 1, title: "系统总体架构 System architecture", pageNumber: 2 },
          { targetNodeId: "figure-workflow", number: 2, title: "审批流程 Approval workflow", pageNumber: 4 }
        ]
      }
    }];
    assert.equal(isNotepadDocumentContentEnvelope(content), true);
    const duplicateTarget = structuredClone(content);
    const entries = duplicateTarget.document.content![0]!.attrs!.entries as Array<Record<string, unknown>>;
    entries.push({ ...entries[0] });
    assert.equal(isNotepadDocumentContentEnvelope(duplicateTarget), false);
    const invalidPage = structuredClone(content);
    (invalidPage.document.content![0]!.attrs!.entries as Array<Record<string, unknown>>)[0]!.pageNumber = 0;
    assert.equal(isNotepadDocumentContentEnvelope(invalidPage), false);
  });

  it("owns normalized citation sources, inline citations and a bibliography", () => {
    const content = createEmptyNotepadDocumentContent();
    content.document.attrs = {
      citationSources: [{
        sourceId: "governance-review-2026",
        title: "平台治理年度评审 Platform Governance Review",
        authors: ["张伟 Zhang Wei", "Alice Chen"],
        year: 2026,
        publisher: "Foundry Research",
        url: "https://example.com/governance-review"
      }]
    };
    content.document.content = [
      {
        type: "paragraph",
        attrs: { nodeId: "citation-paragraph" },
        content: [
          { type: "text", text: "治理结论参见 See " },
          {
            type: "citation",
            attrs: {
              nodeId: "citation-1",
              sourceId: "governance-review-2026",
              citationStyle: "authorYear",
              locator: "p. 18",
              resolvedText: "(张伟 Zhang Wei & Alice Chen, 2026, p. 18)",
              sourceStatus: "resolved"
            }
          }
        ]
      },
      {
        type: "bibliography",
        attrs: {
          nodeId: "bibliography-1",
          title: "参考文献 References",
          citationStyle: "authorYear",
          entries: [{
            sourceId: "governance-review-2026",
            formattedText: "张伟 Zhang Wei, Alice Chen (2026). 平台治理年度评审 Platform Governance Review."
          }]
        }
      }
    ];
    assert.equal(isNotepadDocumentContentEnvelope(content), true);
    const duplicateSource = structuredClone(content);
    (duplicateSource.document.attrs!.citationSources as unknown[]).push(
      structuredClone((duplicateSource.document.attrs!.citationSources as unknown[])[0])
    );
    assert.equal(isNotepadDocumentContentEnvelope(duplicateSource), false);
    const unsafeUrl = structuredClone(content);
    (unsafeUrl.document.attrs!.citationSources as Array<Record<string, unknown>>)[0]!.url = "javascript:alert(1)";
    assert.equal(isNotepadDocumentContentEnvelope(unsafeUrl), false);
  });

  it("owns bilingual review threads separately from their text anchors", () => {
    const content = createEmptyNotepadDocumentContent();
    content.document.attrs = {
      citationSources: [],
      commentThreads: [{
        threadId: "review-policy-1",
        authorId: "user-zhang",
        authorName: "张伟 Zhang Wei",
        body: "请确认此处的审批时限。Please confirm the approval timeline.",
        createdAt: "2026-07-12T03:00:00.000Z",
        status: "open",
        resolvedAt: null,
        replies: [{
          replyId: "reply-policy-1",
          authorId: "user-alice",
          authorName: "Alice Chen",
          body: "已与治理委员会核对，时限为五个工作日。Confirmed: five business days.",
          createdAt: "2026-07-12T03:05:00.000Z"
        }]
      }]
    };
    content.document.content = [{
      type: "paragraph",
      attrs: { nodeId: "review-paragraph" },
      content: [{
        type: "text",
        text: "审批时限 approval timeline",
        marks: [{ type: "commentAnchor", attrs: { threadId: "review-policy-1" } }]
      }]
    }];
    assert.equal(isNotepadDocumentContentEnvelope(content), true);
    const duplicateThread = structuredClone(content);
    (duplicateThread.document.attrs!.commentThreads as unknown[]).push(
      structuredClone((duplicateThread.document.attrs!.commentThreads as unknown[])[0])
    );
    assert.equal(isNotepadDocumentContentEnvelope(duplicateThread), false);
    const unresolvedWithTimestamp = structuredClone(content);
    (unresolvedWithTimestamp.document.attrs!.commentThreads as Array<Record<string, unknown>>)[0]!.resolvedAt = "2026-07-12T04:00:00.000Z";
    assert.equal(isNotepadDocumentContentEnvelope(unresolvedWithTimestamp), false);
    const controlCharacter = structuredClone(content);
    ((controlCharacter.document.attrs!.commentThreads as Array<Record<string, unknown>>)[0]!.replies as Array<Record<string, unknown>>)[0]!.body = "unsafe\u0000reply";
    assert.equal(isNotepadDocumentContentEnvelope(controlCharacter), false);
  });

  it("owns pending bilingual tracked replacements and their decision audit", () => {
    const content = createEmptyNotepadDocumentContent();
    content.document.attrs = {
      citationSources: [],
      commentThreads: [],
      trackedChanges: [{
        changeId: "change-sla-1",
        kind: "replacement",
        authorId: "user-zhang",
        authorName: "张伟 Zhang Wei",
        createdAt: "2026-07-12T04:00:00.000Z",
        status: "pending",
        decidedAt: null,
        originalText: "二十四小时 24 hours",
        replacementText: "四小时 4 hours"
      }]
    };
    content.document.content = [{
      type: "paragraph",
      attrs: { nodeId: "tracked-paragraph" },
      content: [
        { type: "text", text: "恢复目标：Recovery objective: " },
        { type: "text", text: "二十四小时 24 hours", marks: [{ type: "trackedDeletion", attrs: { changeId: "change-sla-1" } }] },
        { type: "text", text: "四小时 4 hours", marks: [{ type: "trackedInsertion", attrs: { changeId: "change-sla-1" } }] }
      ]
    }];
    assert.equal(isNotepadDocumentContentEnvelope(content), true);
    const invalidDecision = structuredClone(content);
    const change = (invalidDecision.document.attrs!.trackedChanges as Array<Record<string, unknown>>)[0]!;
    change.status = "accepted";
    change.decidedAt = null;
    assert.equal(isNotepadDocumentContentEnvelope(invalidDecision), false);
    const wrongReplacementKind = structuredClone(content);
    (wrongReplacementKind.document.attrs!.trackedChanges as Array<Record<string, unknown>>)[0]!.replacementText = "";
    assert.equal(isNotepadDocumentContentEnvelope(wrongReplacementKind), false);
  });

  it("owns semantic multilevel heading numbers without writing them into bilingual titles", () => {
    const content = createEmptyNotepadDocumentContent();
    content.document.attrs = {
      citationSources: [],
      commentThreads: [],
      trackedChanges: [],
      headingNumbering: { enabled: true, style: "decimal", maxLevel: 3 }
    };
    content.document.content = [
      {
        type: "heading",
        attrs: { nodeId: "heading-overview", level: 1, outlineNumber: "1" },
        content: [{ type: "text", text: "项目概览 Project overview" }]
      },
      {
        type: "heading",
        attrs: { nodeId: "heading-scope", level: 2, outlineNumber: "1.1" },
        content: [{ type: "text", text: "治理范围 Governance scope" }]
      }
    ];
    assert.equal(isNotepadDocumentContentEnvelope(content), true);
    assert.equal(content.document.content[0]?.content?.[0]?.text, "项目概览 Project overview");
    const invalidLevel = structuredClone(content);
    (invalidLevel.document.attrs!.headingNumbering as Record<string, unknown>).maxLevel = 4;
    assert.equal(isNotepadDocumentContentEnvelope(invalidLevel), false);
    const oversizedNumber = structuredClone(content);
    oversizedNumber.document.content![1]!.attrs!.outlineNumber = "1".repeat(51);
    assert.equal(isNotepadDocumentContentEnvelope(oversizedNumber), false);
  });

  it("owns bounded mixed-language character typography without accepting CSS or invalid metrics", () => {
    const content = createEmptyNotepadDocumentContent();
    content.document.content = [{
      type: "paragraph",
      attrs: { nodeId: "styled-paragraph" },
      content: [{
        type: "text",
        text: "中英混排 Typography 2026：数据治理 Data Governance",
        marks: [{
          type: "textStyle",
          attrs: {
            fontFamily: "microsoftYaHei",
            fontSizePt: 14,
            color: "#1f5f99",
            letterSpacingPt: 0.5,
            horizontalScalePercent: 110,
            baselinePosition: "superscript",
            characterCase: "smallCaps",
            language: "zh-CN",
            emphasisStyle: "sesame",
            emphasisPosition: "over",
            fontKerning: "normal",
            fontLigatures: "common",
            numericSpacing: "tabular",
            numericFigure: "lining",
            numericFraction: "diagonal",
            slashedZero: true
          }
        }, {
          type: "underline",
          attrs: { underlineStyle: "wavy", underlineColor: "#c23030" }
        }, {
          type: "strike",
          attrs: { strikeStyle: "double", strikeColor: "#1f5f99" }
        }, {
          type: "highlight",
          attrs: { color: "#fff2a8" }
        }]
      }]
    }];

    assert.equal(isNotepadDocumentContentEnvelope(content), true);
    const invalidFont = structuredClone(content);
    invalidFont.document.content![0]!.content![0]!.marks![0]!.attrs!.fontFamily = "url(evil)";
    assert.equal(isNotepadDocumentContentEnvelope(invalidFont), false);
    const invalidSize = structuredClone(content);
    invalidSize.document.content![0]!.content![0]!.marks![0]!.attrs!.fontSizePt = 14.25;
    assert.equal(isNotepadDocumentContentEnvelope(invalidSize), false);
    const invalidColor = structuredClone(content);
    invalidColor.document.content![0]!.content![0]!.marks![0]!.attrs!.color = "var(--private-token)";
    assert.equal(isNotepadDocumentContentEnvelope(invalidColor), false);
    const invalidSpacing = structuredClone(content);
    invalidSpacing.document.content![0]!.content![0]!.marks![0]!.attrs!.letterSpacingPt = 0.25;
    assert.equal(isNotepadDocumentContentEnvelope(invalidSpacing), false);
    const invalidScale = structuredClone(content);
    invalidScale.document.content![0]!.content![0]!.marks![0]!.attrs!.horizontalScalePercent = 107;
    assert.equal(isNotepadDocumentContentEnvelope(invalidScale), false);
    const invalidBaseline = structuredClone(content);
    invalidBaseline.document.content![0]!.content![0]!.marks![0]!.attrs!.baselinePosition = "floating";
    assert.equal(isNotepadDocumentContentEnvelope(invalidBaseline), false);
    const invalidCase = structuredClone(content);
    invalidCase.document.content![0]!.content![0]!.marks![0]!.attrs!.characterCase = "capitalize";
    assert.equal(isNotepadDocumentContentEnvelope(invalidCase), false);
    const invalidLanguage = structuredClone(content);
    invalidLanguage.document.content![0]!.content![0]!.marks![0]!.attrs!.language = "javascript:alert(1)";
    assert.equal(isNotepadDocumentContentEnvelope(invalidLanguage), false);
    const orphanEmphasisPosition = structuredClone(content);
    orphanEmphasisPosition.document.content![0]!.content![0]!.marks![0]!.attrs!.emphasisStyle = null;
    assert.equal(isNotepadDocumentContentEnvelope(orphanEmphasisPosition), false);
    const invalidEmphasis = structuredClone(content);
    invalidEmphasis.document.content![0]!.content![0]!.marks![0]!.attrs!.emphasisStyle = "triangle";
    assert.equal(isNotepadDocumentContentEnvelope(invalidEmphasis), false);
    const invalidUnderline = structuredClone(content);
    invalidUnderline.document.content![0]!.content![0]!.marks![1]!.attrs!.underlineStyle = "zigzag";
    assert.equal(isNotepadDocumentContentEnvelope(invalidUnderline), false);
    const orphanUnderlineColor = structuredClone(content);
    orphanUnderlineColor.document.content![0]!.content![0]!.marks![1]!.attrs!.underlineStyle = null;
    assert.equal(isNotepadDocumentContentEnvelope(orphanUnderlineColor), false);
    const invalidStrike = structuredClone(content);
    invalidStrike.document.content![0]!.content![0]!.marks![2]!.attrs!.strikeStyle = "triple";
    assert.equal(isNotepadDocumentContentEnvelope(invalidStrike), false);
    const orphanStrikeColor = structuredClone(content);
    orphanStrikeColor.document.content![0]!.content![0]!.marks![2]!.attrs!.strikeStyle = null;
    assert.equal(isNotepadDocumentContentEnvelope(orphanStrikeColor), false);
    const invalidKerning = structuredClone(content);
    invalidKerning.document.content![0]!.content![0]!.marks![0]!.attrs!.fontKerning = "force";
    assert.equal(isNotepadDocumentContentEnvelope(invalidKerning), false);
    const invalidLigatures = structuredClone(content);
    invalidLigatures.document.content![0]!.content![0]!.marks![0]!.attrs!.fontLigatures = "historical";
    assert.equal(isNotepadDocumentContentEnvelope(invalidLigatures), false);
    const invalidNumericSpacing = structuredClone(content);
    invalidNumericSpacing.document.content![0]!.content![0]!.marks![0]!.attrs!.numericSpacing = "monospace";
    assert.equal(isNotepadDocumentContentEnvelope(invalidNumericSpacing), false);
    const invalidNumericFigure = structuredClone(content);
    invalidNumericFigure.document.content![0]!.content![0]!.marks![0]!.attrs!.numericFigure = "smallcaps";
    assert.equal(isNotepadDocumentContentEnvelope(invalidNumericFigure), false);
    const invalidNumericFraction = structuredClone(content);
    invalidNumericFraction.document.content![0]!.content![0]!.marks![0]!.attrs!.numericFraction = "horizontal";
    assert.equal(isNotepadDocumentContentEnvelope(invalidNumericFraction), false);
    const invalidSlashedZero = structuredClone(content);
    invalidSlashedZero.document.content![0]!.content![0]!.marks![0]!.attrs!.slashedZero = false;
    assert.equal(isNotepadDocumentContentEnvelope(invalidSlashedZero), false);
    const invalidHighlight = structuredClone(content);
    invalidHighlight.document.content![0]!.content![0]!.marks![3]!.attrs!.color = "linear-gradient(red, blue)";
    assert.equal(isNotepadDocumentContentEnvelope(invalidHighlight), false);
  });

  it("owns explicit Chinese and English language marks across a 300-character paragraph", () => {
    const content = createEmptyNotepadDocumentContent();
    const chinese = "平台治理要求所有审批决定具备责任人、证据链和复核状态。".repeat(8);
    const english = " Platform governance requires accountable owners, traceable evidence, and an explicit review status.".repeat(4);
    assert.ok(chinese.length + english.length >= 300);
    content.document.content = [{
      type: "paragraph",
      attrs: {
        nodeId: "language-segments", lineBreakMode: "standard", hyphenation: "auto", textWrapStyle: "pretty",
        lineSpacingMode: "exact", exactLineSpacingPt: 20, paragraphDirection: "rtl",
        justificationMode: "interCharacter", lastLineAlignment: "center",
        compactSpacing: true, spaceBeforePt: 12, spaceAfterPt: 18
      },
      content: [
        { type: "text", text: chinese, marks: [
          { type: "underline", attrs: { underlineStyle: "double", underlineColor: "#1f5f99" } },
          { type: "textStyle", attrs: {
            language: "zh-CN", emphasisStyle: "dot", emphasisPosition: "over",
            fontKerning: "normal", fontLigatures: "none",
            numericSpacing: "tabular", numericFigure: "lining",
            numericFraction: "diagonal", slashedZero: true
          } }
        ] },
        { type: "text", text: english, marks: [
          { type: "strike", attrs: { strikeStyle: "double", strikeColor: "#c23030" } },
          { type: "textStyle", attrs: { language: "en-US" } }
        ] }
      ]
    }];
    assert.equal(isNotepadDocumentContentEnvelope(content), true);
    const invalidDirection = structuredClone(content);
    invalidDirection.document.content![0]!.attrs!.paragraphDirection = "vertical";
    assert.equal(isNotepadDocumentContentEnvelope(invalidDirection), false);
    const invalidCompactSpacing = structuredClone(content);
    invalidCompactSpacing.document.content![0]!.attrs!.compactSpacing = "yes";
    assert.equal(isNotepadDocumentContentEnvelope(invalidCompactSpacing), false);
    const invalidLastLine = structuredClone(content);
    invalidLastLine.document.content![0]!.attrs!.lastLineAlignment = "start";
    assert.equal(isNotepadDocumentContentEnvelope(invalidLastLine), false);
    const invalidJustification = structuredClone(content);
    invalidJustification.document.content![0]!.attrs!.justificationMode = "distribute";
    assert.equal(isNotepadDocumentContentEnvelope(invalidJustification), false);
    const invalidWrapStyle = structuredClone(content);
    invalidWrapStyle.document.content![0]!.attrs!.textWrapStyle = "optimal";
    assert.equal(isNotepadDocumentContentEnvelope(invalidWrapStyle), false);
    assert.equal(content.document.content[0]!.content!.map((node) => node.text).join(""), chinese + english);
  });

  it("owns phonetic ruby separately from a 300-character bilingual source projection", () => {
    const content = createEmptyNotepadDocumentContent();
    const remainder = "治理 Governance requires accountable owners, traceable evidence, and explicit review status. ".repeat(5);
    assert.ok(4 + remainder.length >= 300);
    content.document.content = [{
      type: "paragraph",
      attrs: { nodeId: "ruby-report" },
      content: [
        {
          type: "ruby",
          attrs: { nodeId: "ruby-governance", annotation: "zhì lǐ" },
          content: [{ type: "text", text: "治理", marks: [{ type: "textStyle", attrs: { language: "zh-CN" } }] }]
        },
        { type: "text", text: remainder, marks: [{ type: "textStyle", attrs: { language: "en-US" } }] }
      ]
    }];
    assert.equal(isNotepadDocumentContentEnvelope(content), true);
    assert.equal(notepadContentPlainText(content), `治理${remainder}`.trim());
    assert.equal(notepadContentPlainText(content).includes("zhì lǐ"), false);
    const invalid = structuredClone(content);
    invalid.document.content![0]!.content![0]!.attrs!.annotation = "x".repeat(101);
    assert.equal(isNotepadDocumentContentEnvelope(invalid), false);
  });

  it("rejects unsafe link marks", () => {
    const content = createEmptyNotepadDocumentContent();
    content.document.content = [{
      type: "paragraph",
      attrs: { nodeId: "paragraph-link" },
      content: [{
        type: "text",
        text: "unsafe",
        marks: [{ type: "link", attrs: { href: "javascript:alert(1)" } }]
      }]
    }];

    assert.equal(isNotepadDocumentContentEnvelope(content), false);
    content.document.content[0]!.content![0]!.marks![0]!.attrs!.href = "https://example.com/policy";
    assert.equal(isNotepadDocumentContentEnvelope(content), true);
  });

  it("rejects page margins that eliminate the printable area", () => {
    const content = createEmptyNotepadDocumentContent();
    content.pageSetup.marginLeftMm = 100;
    content.pageSetup.marginRightMm = 100;

    assert.equal(isNotepadDocumentContentEnvelope(content), false);
  });

  it("owns bounded Word header and footer distances from the page edge", () => {
    const content = createEmptyNotepadDocumentContent();
    content.pageSetup.headerDistanceMm = 8.5;
    content.pageSetup.footerDistanceMm = 16.2;
    assert.equal(isNotepadDocumentContentEnvelope(content), true);

    const invalidRange = structuredClone(content);
    invalidRange.pageSetup.headerDistanceMm = 50.1;
    assert.equal(isNotepadDocumentContentEnvelope(invalidRange), false);

    const invalidStep = structuredClone(content);
    invalidStep.pageSetup.footerDistanceMm = 12.75;
    assert.equal(isNotepadDocumentContentEnvelope(invalidStep), false);
  });

  it("owns canonical ISO, JIS and North American paper dimensions", () => {
    const content = createEmptyNotepadDocumentContent();
    const bilingual = "标准纸张 Standard paper sizes keep 中文合同 Chinese contracts, English appendices, signatures 签署, and print geometry consistent. ".repeat(4);
    assert.ok(bilingual.length >= 300);
    content.document.content![0]!.content = [{ type: "text", text: bilingual }];
    content.pageSetup.pageSize = "A5";
    assert.equal(isNotepadDocumentContentEnvelope(content), true);
    assert.deepEqual(notepadPageDimensionsMm(content.pageSetup), { widthMm: 148, heightMm: 210 });
    content.pageSetup.pageSize = "Legal";
    content.pageSetup.orientation = "landscape";
    assert.deepEqual(notepadPageDimensionsMm(content.pageSetup), { widthMm: 355.6, heightMm: 215.9 });
    content.pageSetup.pageSize = "B5Jis";
    content.pageSetup.orientation = "portrait";
    assert.deepEqual(notepadPageDimensionsMm(content.pageSetup), { widthMm: 182, heightMm: 257 });
    content.pageSetup.pageSize = "B4Jis";
    content.pageSetup.orientation = "landscape";
    assert.deepEqual(notepadPageDimensionsMm(content.pageSetup), { widthMm: 364, heightMm: 257 });
    content.pageSetup.pageSize = "Executive";
    content.pageSetup.orientation = "portrait";
    assert.deepEqual(notepadPageDimensionsMm(content.pageSetup), { widthMm: 184.15, heightMm: 266.7 });
    const invalid = structuredClone(content);
    invalid.pageSetup.pageSize = "Tabloid" as "A4";
    assert.equal(isNotepadDocumentContentEnvelope(invalid), false);
  });

  it("owns mutually exclusive bounded custom paper dimensions", () => {
    const content = createEmptyNotepadDocumentContent();
    const bilingual = "自定义版面 Custom paper supports specialized Chinese forms 中文表单, English certificates, signatures 签署, and archival print workflows. ".repeat(4);
    assert.ok(bilingual.length >= 300);
    content.document.content![0]!.content = [{ type: "text", text: bilingual }];
    Object.assign(content.pageSetup, { pageSize: "Custom", customWidthMm: 180.5, customHeightMm: 260.7 });
    assert.equal(isNotepadDocumentContentEnvelope(content), true);
    assert.deepEqual(notepadPageDimensionsMm(content.pageSetup), { widthMm: 180.5, heightMm: 260.7 });
    content.pageSetup.orientation = "landscape";
    assert.deepEqual(notepadPageDimensionsMm(content.pageSetup), { widthMm: 260.7, heightMm: 180.5 });
    const invalidStep = structuredClone(content);
    invalidStep.pageSetup.customWidthMm = 180.55;
    assert.equal(isNotepadDocumentContentEnvelope(invalidStep), false);
    const staleStandard = structuredClone(content);
    staleStandard.pageSetup.pageSize = "A4";
    assert.equal(isNotepadDocumentContentEnvelope(staleStandard), false);
  });

  it("owns bounded single, double and triple column page layouts", () => {
    const content = createEmptyNotepadDocumentContent();
    content.pageSetup.columnLayout = { count: 2, gapMm: 12, separator: true, widthsPct: [35, 65] };
    assert.equal(isNotepadDocumentContentEnvelope(content), true);
    assert.deepEqual(resolveNotepadColumnWidthsPercent(content.pageSetup.columnLayout!), [35, 65]);
    content.document.content = [{
      type: "paragraph",
      attrs: { nodeId: "columns-bilingual" },
      content: [{ type: "text", text: "双栏治理报告 Bilingual governance report with mixed Chinese and English text." }]
    }];
    assert.equal(isNotepadDocumentContentEnvelope(content), true);
    const tooManyColumns = structuredClone(content);
    tooManyColumns.pageSetup.columnLayout!.count = 4 as 3;
    assert.equal(isNotepadDocumentContentEnvelope(tooManyColumns), false);
    const unsafeGap = structuredClone(content);
    unsafeGap.pageSetup.columnLayout!.gapMm = 2;
    assert.equal(isNotepadDocumentContentEnvelope(unsafeGap), false);
    const invalidWidths = structuredClone(content);
    invalidWidths.pageSetup.columnLayout!.widthsPct = [40, 40];
    assert.equal(isNotepadDocumentContentEnvelope(invalidWidths), false);
    const invalidCount = structuredClone(content);
    invalidCount.pageSetup.columnLayout = { count: 3, gapMm: 10, separator: false, widthsPct: [35, 65] };
    assert.equal(isNotepadDocumentContentEnvelope(invalidCount), false);
  });

  it("preserves 300-character bilingual text with asymmetric column ratios", () => {
    const content = createEmptyNotepadDocumentContent();
    const bilingual = "非等宽分栏 Unequal columns support Chinese executive summaries 中文摘要, detailed English analysis, evidence tables 证据表, and publication notes. ".repeat(4);
    assert.ok(bilingual.length >= 300);
    content.pageSetup.columnLayout = { count: 3, gapMm: 10, separator: true, widthsPct: [20, 40, 40] };
    content.document.content![0]!.content = [{ type: "text", text: bilingual }];
    assert.equal(isNotepadDocumentContentEnvelope(content), true);
    assert.equal(content.document.content![0]!.content![0]!.text, bilingual);
  });

  it("owns governed page backgrounds and inset borders for bilingual reports", () => {
    const content = createEmptyNotepadDocumentContent();
    content.document.content = [{
      type: "paragraph",
      attrs: { nodeId: "page-decoration-bilingual" },
      content: [{ type: "text", text: "年度治理报告 Annual Governance Report 2026" }]
    }];
    content.pageSetup.pageDecoration = {
      backgroundColor: "#fffdf3",
      borderStyle: "double",
      borderColor: "#1f5f99",
      borderWidthPt: 1.5,
      borderOffsetMm: 10
    };
    assert.equal(isNotepadDocumentContentEnvelope(content), true);
    const unsafeBackground = structuredClone(content);
    unsafeBackground.pageSetup.pageDecoration!.backgroundColor = "url(evil)" as "#ffffff";
    assert.equal(isNotepadDocumentContentEnvelope(unsafeBackground), false);
    const unsafeWidth = structuredClone(content);
    unsafeWidth.pageSetup.pageDecoration!.borderWidthPt = 1.25;
    assert.equal(isNotepadDocumentContentEnvelope(unsafeWidth), false);
    const incompleteBorder = structuredClone(content);
    incompleteBorder.pageSetup.pageDecoration!.borderColor = null;
    assert.equal(isNotepadDocumentContentEnvelope(incompleteBorder), false);
  });

  it("owns page breaks as addressable leaf nodes", () => {
    const content = createEmptyNotepadDocumentContent();
    content.document.content = [
      { type: "paragraph", attrs: { nodeId: "page-one" } },
      { type: "pageBreak", attrs: { nodeId: "page-break-1" } },
      { type: "paragraph", attrs: { nodeId: "page-two" } }
    ];

    assert.equal(isNotepadDocumentContentEnvelope(content), true);
    content.document.content[0]!.content = [{ type: "text", text: "First page" }];
    content.document.content[2]!.content = [{ type: "text", text: "Second page" }];
    assert.equal(notepadDocumentPlainText(content.document), "First page\nSecond page");
    content.document.content[1]!.content = [{ type: "paragraph", attrs: { nodeId: "invalid-child" } }];
    assert.equal(isNotepadDocumentContentEnvelope(content), false);
  });

  it("owns semantic column breaks as addressable leaf nodes without flattening bilingual text", () => {
    const content = createEmptyNotepadDocumentContent();
    const bilingual = "分栏编排 Column composition preserves 中文条款 Chinese clauses, English evidence, 责任人 owners, audit notes 审计说明, and publication review 发布复核。".repeat(4);
    assert.ok(bilingual.length >= 300);
    content.pageSetup.columnLayout = { count: 2, gapMm: 10, separator: true };
    content.document.content = [
      { type: "paragraph", attrs: { nodeId: "column-one" }, content: [{ type: "text", text: bilingual }] },
      { type: "columnBreak", attrs: { nodeId: "column-break-1" } },
      { type: "paragraph", attrs: { nodeId: "column-two" }, content: [{ type: "text", text: "第二栏 Second column" }] }
    ];

    assert.equal(isNotepadDocumentContentEnvelope(content), true);
    assert.equal(notepadDocumentPlainText(content.document), `${bilingual}\n第二栏 Second column`);
    content.document.content[1]!.attrs!.vendorMode = "visual-only";
    assert.equal(isNotepadDocumentContentEnvelope(content), false);
  });

  it("owns next-page, continuous, odd-page and even-page section boundaries", () => {
    const content = createEmptyNotepadDocumentContent();
    content.document.content = [
      { type: "paragraph", attrs: { nodeId: "section-one" } },
      { type: "sectionBreak", attrs: { nodeId: "section-break-1", breakType: "nextPage", sectionId: "section-2" } },
      { type: "paragraph", attrs: { nodeId: "section-two" } },
      { type: "sectionBreak", attrs: { nodeId: "section-break-2", breakType: "continuous", sectionId: "section-3" } },
      { type: "paragraph", attrs: { nodeId: "section-three" } },
      { type: "sectionBreak", attrs: { nodeId: "section-break-3", breakType: "oddPage", sectionId: "section-4" } },
      { type: "paragraph", attrs: { nodeId: "section-four" } },
      { type: "sectionBreak", attrs: { nodeId: "section-break-4", breakType: "evenPage", sectionId: "section-5" } },
      { type: "paragraph", attrs: { nodeId: "section-five" } }
    ];

    assert.equal(isNotepadDocumentContentEnvelope(content), true);
    content.document.content[1]!.attrs!.breakType = "vendorBreak";
    assert.equal(isNotepadDocumentContentEnvelope(content), false);
  });

  it("resolves cascading page setup and page regions by section", () => {
    const content = createEmptyNotepadDocumentContent();
    content.header.content![0]!.content = [{ type: "text", text: "Root header" }];
    content.document.content = [
      { type: "paragraph", attrs: { nodeId: "section-one" } },
      { type: "sectionBreak", attrs: { nodeId: "break-1", breakType: "nextPage", sectionId: "section-2" } },
      { type: "paragraph", attrs: { nodeId: "section-two" } },
      { type: "sectionBreak", attrs: { nodeId: "break-2", breakType: "continuous", sectionId: "section-3" } },
      { type: "paragraph", attrs: { nodeId: "section-three" } }
    ];
    content.sectionOverrides = [{
      sectionId: "section-2",
      pageSetup: { ...content.pageSetup, orientation: "landscape" },
      header: {
        type: "doc",
        content: [{
          type: "paragraph",
          attrs: { nodeId: "section-header" },
          content: [{ type: "text", text: "Section header" }]
        }]
      }
    }];

    assert.equal(isNotepadDocumentContentEnvelope(content), true);
    assert.equal(resolveNotepadSectionPageSetup(content, "section-3").orientation, "landscape");
    assert.equal(resolveNotepadSectionRegion(content, "section-3", "header").sourceSectionId, "section-2");
    assert.equal(
      resolveNotepadSectionRegion(content, "section-3", "header").document.content?.[0]?.content?.[0]?.text,
      "Section header"
    );
  });

  it("creates a tenant-scoped collaboration room name", () => {
    assert.equal(notepadCollaborationRoomName({
      organizationId: "org 1",
      spaceId: "main",
      projectId: "project/alpha",
      documentId: "policy"
    }), "org%201/main/project%2Falpha/policy");
  });
});

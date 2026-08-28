import assert from "node:assert/strict";
import test from "node:test";
import { createEmptyNotepadDocumentContent } from "#shared/notepad";
import {
  notepadContentFromYDoc,
  notepadContentFromYjsUpdate,
  notepadContentToYDoc,
  notepadContentToYjsUpdate,
  notepadDocumentFromYDoc,
  notepadDocumentToYDoc,
  notepadSectionOverrideStatesFromYDoc,
  setNotepadPageRegionOptionsInYDoc,
  setNotepadPageSetupInYDoc,
  setNotepadSectionPageLayoutInYDoc,
  setNotepadSectionPageSetupInYDoc,
  setNotepadSectionRegionInYDoc
} from "./transformer.js";

test("Notepad collaboration crosses runtime boundaries as binary updates only", () => {
  const content = createEmptyNotepadDocumentContent();
  content.document.content![0]!.content = [{
    type: "text",
    text: "平台编排 contract boundary keeps 中文与 English source text intact."
  }];

  const update = notepadContentToYjsUpdate(content);
  const projected = notepadContentFromYjsUpdate(update, content);

  assert.ok(update.byteLength > 0);
  assert.deepEqual(projected, content);
});

test("Notepad collaboration preserves Word nonbreaking spaces and hyphens as authored text", () => {
  const content = createEmptyNotepadDocumentContent();
  const text = "治理术语\u00a0Governance Policy 与 end-to-end\u2011review 必须跨协作客户端保持不换行字符和中英正文。".repeat(6);
  assert.ok(text.length >= 300);
  content.document.content![0]!.attrs = { nodeId: "protected-character-yjs" };
  content.document.content![0]!.content = [{ type: "text", text, marks: [{ type: "bold" }] }];

  const update = notepadContentToYjsUpdate(content);
  const projected = notepadContentFromYjsUpdate(update, content);

  assert.equal(projected.document.content?.[0]?.content?.[0]?.text, text);
  assert.equal(projected.document.content?.[0]?.content?.[0]?.marks?.[0]?.type, "bold");
  assert.equal(projected.document.content?.[0]?.attrs?.nodeId, "protected-character-yjs");
  assert.equal(projected.document.content?.[0]?.content?.[0]?.text?.includes("\u00a0"), true);
  assert.equal(projected.document.content?.[0]?.content?.[0]?.text?.includes("\u2011"), true);
});

test("Notepad Tiptap transformer round trips the platform document tree through Yjs", () => {
  const content = createEmptyNotepadDocumentContent();
  content.document.content = [{
    type: "heading",
    attrs: { level: 1, nodeId: "heading-1", paragraphStyle: "heading1" },
    content: [{
      type: "text",
      text: "协作排版 Collaborative policy 2026",
      marks: [{
        type: "textStyle",
        attrs: { fontFamily: "arial", fontSizePt: 14, color: "#1f5f99" }
      }]
    }]
  }, {
    type: "pageBreak",
    attrs: { nodeId: "page-break-1" }
  }, {
    type: "columnBreak",
    attrs: { nodeId: "column-break-1" }
  }, {
    type: "sectionBreak",
    attrs: { nodeId: "section-break-1", breakType: "continuous", sectionId: "section-2" }
  }, {
    type: "paragraph",
    attrs: {
      nodeId: "paragraph-2",
      paragraphStyle: "quote",
        lineSpacing: 1.5,
        pageBreakBefore: true,
        spaceBeforePt: 6,
      spaceAfterPt: 8,
      leftIndentMm: 7.4,
      rightIndentMm: 0,
      firstLineIndentMm: -7.4
    },
    content: [{ type: "text", text: "第二页 Second page：治理建议 Governance proposal" }]
  }, {
    type: "sectionBreak",
    attrs: { nodeId: "section-break-odd", breakType: "oddPage", sectionId: "section-3" }
  }, {
    type: "paragraph",
    attrs: { nodeId: "paragraph-odd" },
    content: [{ type: "text", text: "奇数页章节 Odd-page section" }]
  }, {
    type: "sectionBreak",
    attrs: { nodeId: "section-break-even", breakType: "evenPage", sectionId: "section-4" }
  }, {
    type: "paragraph",
    attrs: { nodeId: "paragraph-even" },
    content: [{ type: "text", text: "偶数页章节 Even-page section" }]
  }, {
    type: "bulletList",
    attrs: { nodeId: "bullet-list-1", bulletStyle: "dash" },
    content: [{
      type: "listItem",
      attrs: { nodeId: "bullet-item-1" },
      content: [{
        type: "paragraph",
        attrs: { nodeId: "bullet-paragraph-1" },
        content: [{ type: "text", text: "服务范围 Service scope" }]
      }]
    }]
  }, {
    type: "orderedList",
    attrs: { nodeId: "ordered-list-1", start: 2, numberingStyle: "cjkIdeographic", multilevel: false },
    content: [{
      type: "listItem",
      attrs: { nodeId: "ordered-item-1" },
      content: [{
        type: "paragraph",
        attrs: { nodeId: "ordered-paragraph-1" },
        content: [{ type: "text", text: "确认事实 Confirm facts" }]
      }]
    }]
  }];

  const ydoc = notepadDocumentToYDoc(content.document);
  try {
    assert.deepEqual(notepadDocumentFromYDoc(ydoc), content.document);
  } finally {
    ydoc.destroy();
  }
});

test("Notepad governed bilingual hyperlinks round trip through Yjs without changing source text", () => {
  const text = "平台治理政策 Platform governance policy 2026 需要保留完整的中英混排正文，并通过受治理的 HTTPS 链接连接到可审计证据。The hyperlink remains a semantic mark while collaboration preserves every authored character. ".repeat(3);
  assert.ok(text.length >= 300);
  const document = {
    type: "doc",
    content: [{
      type: "paragraph",
      attrs: { nodeId: "governed-link-paragraph" },
      content: [{
        type: "text",
        text,
        marks: [{
          type: "link",
          attrs: {
            href: "https://example.com/治理/policy?year=2026",
            target: "_blank",
            rel: "noopener noreferrer",
            class: null,
            title: "治理政策 Governance policy"
          }
        }]
      }]
    }]
  };
  const ydoc = notepadDocumentToYDoc(document);
  try {
    assert.deepEqual(notepadDocumentFromYDoc(ydoc), document);
  } finally {
    ydoc.destroy();
  }
});

test("Notepad root governance metadata round trips beside the bilingual Yjs body", () => {
  const content = createEmptyNotepadDocumentContent();
  content.document.attrs = {
    citationSources: [{
      sourceId: "policy-2026",
      title: "平台治理政策 Platform Governance Policy",
      authors: ["张伟 Zhang Wei", "Alice Chen"],
      year: 2026,
      publisher: "Foundry Research",
      url: "https://example.com/policy-2026"
    }],
    commentThreads: [{
      threadId: "review-1",
      authorId: "user-zhang",
      authorName: "张伟 Zhang Wei",
      body: "请核对审批范围。Please verify the approval scope.",
      createdAt: "2026-07-12T03:00:00.000Z",
      status: "open",
      resolvedAt: null,
      replies: []
    }],
    trackedChanges: [{
      changeId: "change-1",
      kind: "replacement",
      authorId: "user-alice",
      authorName: "Alice Chen",
      createdAt: "2026-07-12T04:00:00.000Z",
      status: "pending",
      decidedAt: null,
      originalText: "十日 10 days",
      replacementText: "五日 5 days"
    }],
    headingNumbering: { enabled: true, style: "cjk", maxLevel: 3 }
  };
  content.document.content = [{
    type: "paragraph",
    attrs: { nodeId: "governance-metadata-body" },
    content: [{ type: "text", text: "审批范围 Approval scope：十日 10 days → 五日 5 days" }]
  }];
  const ydoc = notepadDocumentToYDoc(content.document);
  try {
    assert.deepEqual(notepadDocumentFromYDoc(ydoc), content.document);
  } finally {
    ydoc.destroy();
  }
});

test("Notepad bilingual tab intervals, custom stops and real tab characters round trip through Yjs", () => {
  const bilingual = "项目 Project\t负责人 Owner\t状态 Status；治理 Governance\t平台 Platform\t已验证 Verified。".repeat(7);
  assert.ok(bilingual.length >= 300);
  const document = {
    type: "doc",
    content: [{
      type: "paragraph",
      attrs: {
        nodeId: "yjs-tabbed-register",
        tabIntervalMm: 12.5,
        tabStops: [
          { positionMm: 35, alignment: "center", leader: "dots" },
          { positionMm: 82.5, alignment: "right", leader: "dashes" },
          { positionMm: 120, alignment: "decimal", leader: "line" }
        ],
        lineBreakMode: "keepWords",
        hyphenation: "none"
      },
      content: [{ type: "text", text: bilingual }]
    }]
  };
  const ydoc = notepadDocumentToYDoc(document);
  try {
    assert.deepEqual(notepadDocumentFromYDoc(ydoc), document);
  } finally {
    ydoc.destroy();
  }
});

test("Notepad explicit Chinese and English language marks round trip through Yjs", () => {
  const chinese = "平台治理要求所有审批决定具备责任人、证据链和复核状态。".repeat(8);
  const english = " Platform governance requires accountable owners, traceable evidence, and an explicit review status.".repeat(4);
  assert.ok(chinese.length + english.length >= 300);
  const document = {
    type: "doc",
    content: [{
      type: "paragraph",
      attrs: {
        nodeId: "language-yjs", paragraphStyle: "bodyFirstLine", lineBreakMode: "standard", hyphenation: "auto", textWrapStyle: "pretty",
        cjkPunctuationSpacing: "trimStart", cjkTextAutospace: "normal", cjkLineBreakRule: "strict",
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
          } },
          { type: "highlight", attrs: { color: "#fff2a8" } }
        ] },
        { type: "text", text: english, marks: [
          { type: "strike", attrs: { strikeStyle: "double", strikeColor: "#c23030" } },
          { type: "textStyle", attrs: { language: "en-US" } }
        ] }
      ]
    }]
  };
  const ydoc = notepadDocumentToYDoc(document);
  try {
    assert.deepEqual(notepadDocumentFromYDoc(ydoc), document);
  } finally {
    ydoc.destroy();
  }
});

test("Notepad bilingual phonetic ruby round trips through Yjs without flattening source text", () => {
  const remainder = " Governance requires accountable owners, traceable evidence, and explicit review status.".repeat(5);
  const document = {
    type: "doc",
    content: [{
      type: "paragraph",
      attrs: { nodeId: "ruby-yjs" },
      content: [
        {
          type: "ruby",
          attrs: { nodeId: "ruby-yjs-governance", annotation: "zhì lǐ" },
          content: [{ type: "text", text: "治理", marks: [{ type: "textStyle", attrs: { language: "zh-CN" } }] }]
        },
        { type: "text", text: remainder, marks: [{ type: "textStyle", attrs: { language: "en-US" } }] }
      ]
    }]
  };
  const ydoc = notepadDocumentToYDoc(document);
  try {
    assert.deepEqual(notepadDocumentFromYDoc(ydoc), document);
  } finally {
    ydoc.destroy();
  }
});

test("Notepad semantic page fields round trip in a bilingual footer region", () => {
  const content = createEmptyNotepadDocumentContent();
  content.pageSetup.pageSize = "A5";
  content.pageSetup.columnLayout = { count: 3, gapMm: 10, separator: true, widthsPct: [20, 40, 40] };
  content.pageSetup.pageNumbering = { format: "lowerRoman", startAt: 3, restart: false };
  content.pageSetup.mirrorMargins = true;
  content.pageSetup.gutterMm = 10;
  content.pageSetup.watermark = {
    text: "内部审阅 INTERNAL REVIEW",
    layout: "diagonal",
    color: "#b83232",
    fontSizePt: 48,
    opacity: 0.15
  };
  content.document.content![0]!.content = [{
    type: "text",
    text: "年度治理报告 Annual Governance Report records decisions, 责任 owners, evidence 证据, and review status 复核状态。".repeat(5)
  }];
  content.footer.content![0]!.content = [
    { type: "text", text: "第 " },
    { type: "pageField", attrs: { nodeId: "footer-page-yjs", fieldKind: "pageNumber" } },
    { type: "text", text: " / " },
    { type: "pageField", attrs: { nodeId: "footer-pages-yjs", fieldKind: "pageCount" } },
    { type: "text", text: " 页 Page" }
  ];
  content.document.content!.push(
    { type: "sectionBreak", attrs: { nodeId: "numbering-break", breakType: "nextPage", sectionId: "main-body" } },
    { type: "paragraph", attrs: { nodeId: "main-body-text" }, content: [{ type: "text", text: "正文 Main Body" }] }
  );
  content.sectionOverrides = [{
    sectionId: "main-body",
    pageSetup: {
      ...content.pageSetup,
      pageSize: "Custom",
      customWidthMm: 180.5,
      customHeightMm: 260.7,
      pageNumbering: { format: "decimal", startAt: 10, restart: true },
      watermark: {
        text: "正式发布 FINAL",
        layout: "horizontal",
        color: "#1f5f99",
        fontSizePt: 36,
        opacity: 0.1
      }
    }
  }];
  const ydoc = notepadContentToYDoc(content);
  try {
    assert.deepEqual(notepadContentFromYDoc(ydoc, content), content);
  } finally {
    ydoc.destroy();
  }
});

test("Notepad four-sided cell padding round trips with 300-character bilingual table text", () => {
  const bilingual = "表格治理 Table governance records Chinese requirements 中文要求, English evidence, responsible owners 责任人, and review decisions. ".repeat(4);
  assert.ok(bilingual.length >= 300);
  const document = {
    type: "doc",
    content: [{
      type: "table",
      attrs: {
        nodeId: "padded-yjs-table",
        tableStyle: "plainGrid",
        layoutMode: "fixed",
        widthPct: 100,
        alignment: "center",
        leftIndentMm: 15,
        cellSpacingPt: 4,
        repeatHeaderRows: true,
        allowRowBreakAcrossPages: true
      },
      content: [{
        type: "tableRow",
        attrs: { nodeId: "padded-yjs-row", minimumHeightPt: 36 },
        content: [{
          type: "tableCell",
          attrs: {
            nodeId: "padded-yjs-cell", colspan: 1, rowspan: 1, verticalAlign: "top",
            align: "right", wrapText: false,
            textDirection: "verticalLr",
            borderStyle: "dotted", borderColor: "#b83232", borderWidthPt: 2,
            borderSides: ["right"],
            paddingTopPt: 4, paddingRightPt: 8, paddingBottomPt: 12, paddingLeftPt: 16
          },
          content: [{
            type: "paragraph",
            attrs: { nodeId: "padded-yjs-text" },
            content: [{ type: "text", text: bilingual }]
          }]
        }]
      }]
    }]
  };
  const ydoc = notepadDocumentToYDoc(document);
  try {
    assert.deepEqual(notepadDocumentFromYDoc(ydoc), document);
  } finally {
    ydoc.destroy();
  }
});

test("Notepad section overrides round trip through named Yjs fragments and metadata", () => {
  const content = createEmptyNotepadDocumentContent();
  content.document.content = [
    { type: "paragraph", attrs: { nodeId: "first" } },
    { type: "sectionBreak", attrs: { nodeId: "break-1", breakType: "nextPage", sectionId: "section-2" } },
    { type: "paragraph", attrs: { nodeId: "second" } }
  ];
  const sectionHeader = {
    type: "doc",
    content: [{
      type: "paragraph",
      attrs: { nodeId: "section-header" },
      content: [{ type: "text", text: "Section two" }]
    }]
  };
  content.sectionOverrides = [{
    sectionId: "section-2",
    pageSetup: { ...content.pageSetup, orientation: "landscape" },
    header: sectionHeader
  }];

  const ydoc = notepadContentToYDoc(content);
  try {
    assert.deepEqual(notepadSectionOverrideStatesFromYDoc(ydoc), [{
      sectionId: "section-2",
      pageSetup: { ...content.pageSetup, orientation: "landscape" },
      header: true,
      firstPageHeader: false,
      evenPageHeader: false,
      footer: false,
      firstPageFooter: false,
      evenPageFooter: false
    }]);
    assert.deepEqual(notepadContentFromYDoc(ydoc, content).sectionOverrides, content.sectionOverrides);

    setNotepadSectionPageSetupInYDoc(ydoc, "section-2", null);
    setNotepadSectionRegionInYDoc(ydoc, "section-2", "header", null);
    assert.deepEqual(notepadContentFromYDoc(ydoc, content).sectionOverrides, []);
  } finally {
    ydoc.destroy();
  }
});

test("Notepad first and even page regions round trip through distinct Yjs fragments", () => {
  const content = createEmptyNotepadDocumentContent();
  content.pageRegionOptions = { differentFirstPage: true, differentOddEven: true };
  content.firstPageHeader.content![0]!.content = [{ type: "text", text: "First page" }];
  content.evenPageFooter.content![0]!.content = [{ type: "text", text: "Even page" }];
  content.document.content = [
    { type: "paragraph", attrs: { nodeId: "root" } },
    { type: "sectionBreak", attrs: { nodeId: "break-2", breakType: "nextPage", sectionId: "section-variant" } },
    { type: "paragraph", attrs: { nodeId: "variant" } }
  ];
  content.sectionOverrides = [{
    sectionId: "section-variant",
    pageRegionOptions: { differentFirstPage: true, differentOddEven: false },
    firstPageHeader: {
      type: "doc",
      content: [{
        type: "paragraph",
        attrs: { nodeId: "section-first-header" },
        content: [{ type: "text", text: "Section first page" }]
      }]
    }
  }];
  const ydoc = notepadContentToYDoc(content);
  try {
    assert.equal(notepadDocumentFromYDoc(ydoc, "first:header").content?.[0]?.content?.[0]?.text, "First page");
    assert.equal(notepadDocumentFromYDoc(ydoc, "even:footer").content?.[0]?.content?.[0]?.text, "Even page");
    assert.equal(
      notepadDocumentFromYDoc(ydoc, "section:section-variant:first:header").content?.[0]?.content?.[0]?.text,
      "Section first page"
    );
    assert.deepEqual(notepadSectionOverrideStatesFromYDoc(ydoc), [{
      sectionId: "section-variant",
      pageRegionOptions: { differentFirstPage: true, differentOddEven: false },
      header: false,
      firstPageHeader: true,
      evenPageHeader: false,
      footer: false,
      firstPageFooter: false,
      evenPageFooter: false
    }]);
    setNotepadPageRegionOptionsInYDoc(ydoc, { differentFirstPage: false, differentOddEven: true });
    const projected = notepadContentFromYDoc(ydoc, content);
    assert.deepEqual(projected.pageRegionOptions, { differentFirstPage: false, differentOddEven: true });
    assert.deepEqual(projected.firstPageHeader, content.firstPageHeader);
    assert.deepEqual(projected.evenPageFooter, content.evenPageFooter);
    assert.deepEqual(projected.sectionOverrides, content.sectionOverrides);
  } finally {
    ydoc.destroy();
  }
});

test("Notepad page setup and header-footer layout commit in one Yjs transaction", () => {
  const content = createEmptyNotepadDocumentContent();
  content.document.content = [
    { type: "paragraph", attrs: { nodeId: "root-layout" } },
    { type: "sectionBreak", attrs: { nodeId: "layout-break", breakType: "nextPage", sectionId: "layout-section" } },
    { type: "paragraph", attrs: { nodeId: "section-layout" } }
  ];
  const ydoc = notepadContentToYDoc(content);
  let transactions = 0;
  const countTransaction = () => { transactions += 1; };
  ydoc.on("afterTransaction", countTransaction);
  try {
    setNotepadSectionPageLayoutInYDoc(
      ydoc,
      "layout-section",
      { ...content.pageSetup, orientation: "landscape", pageSize: "Letter" },
      { differentFirstPage: true, differentOddEven: true }
    );
    assert.equal(transactions, 1);
    assert.deepEqual(notepadSectionOverrideStatesFromYDoc(ydoc), [{
      sectionId: "layout-section",
      pageSetup: { ...content.pageSetup, orientation: "landscape", pageSize: "Letter" },
      pageRegionOptions: { differentFirstPage: true, differentOddEven: true },
      header: false,
      firstPageHeader: false,
      evenPageHeader: false,
      footer: false,
      firstPageFooter: false,
      evenPageFooter: false
    }]);
  } finally {
    ydoc.off("afterTransaction", countTransaction);
    ydoc.destroy();
  }
});

test("creating an independent section region cannot mutate the body or root region", () => {
  const content = createEmptyNotepadDocumentContent();
  content.document.content = [
    { type: "paragraph", attrs: { nodeId: "first" } },
    { type: "sectionBreak", attrs: { nodeId: "break-1", breakType: "nextPage", sectionId: "section-2" } },
    { type: "paragraph", attrs: { nodeId: "second" } }
  ];
  const ydoc = notepadContentToYDoc(content);
  try {
    const bodyBefore = notepadDocumentFromYDoc(ydoc);
    const rootHeaderBefore = notepadDocumentFromYDoc(ydoc, "header");
    setNotepadSectionRegionInYDoc(ydoc, "section-2", "header", rootHeaderBefore);

    assert.deepEqual(notepadDocumentFromYDoc(ydoc), bodyBefore);
    assert.deepEqual(notepadDocumentFromYDoc(ydoc, "header"), rootHeaderBefore);
    assert.deepEqual(notepadDocumentFromYDoc(ydoc, "section:section-2:header"), rootHeaderBefore);
  } finally {
    ydoc.destroy();
  }
});

test("Notepad content metadata shares page setup through the authoritative Y.Doc", () => {
  const content = createEmptyNotepadDocumentContent();
  content.header.content![0]!.content = [{ type: "text", text: "Policy header" }];
  content.footer.content![0]!.content = [{ type: "text", text: "Confidential" }];
  const ydoc = notepadContentToYDoc(content);
  try {
    setNotepadPageSetupInYDoc(ydoc, {
      ...content.pageSetup,
      orientation: "landscape",
      marginLeftMm: 12
    });
    const projected = notepadContentFromYDoc(ydoc, content);
    assert.equal(projected.pageSetup.orientation, "landscape");
    assert.equal(projected.pageSetup.marginLeftMm, 12);
    assert.deepEqual(projected.header, content.header);
    assert.deepEqual(projected.document, content.document);
    assert.deepEqual(projected.footer, content.footer);
  } finally {
    ydoc.destroy();
  }
});

test("Notepad content projection rejects YDocs missing the current named regions", () => {
  const content = createEmptyNotepadDocumentContent();
  const ydoc = notepadDocumentToYDoc(content.document);
  try {
    assert.throws(
      () => notepadContentFromYDoc(ydoc, content),
      /current Notepad metadata contract/
    );
  } finally {
    ydoc.destroy();
  }
});

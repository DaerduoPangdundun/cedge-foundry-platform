import assert from "node:assert/strict";
import test from "node:test";
import { getSchema } from "@tiptap/core";
import { EditorState, TextSelection } from "@tiptap/pm/state";
import { isNotepadDocumentTree } from "#shared/notepad";
import {
  findNotepadTextMatches,
  notepadAddCommentTransaction,
  notepadCommentDiagnostics,
  notepadCommentThreads,
  notepadDecideTrackedChangeTransaction,
  notepadCitationTransaction,
  notepadCaptionEntries,
  notepadCrossReferenceTransaction,
  notepadDocumentOutline,
  notepadHeadingNumberingTransaction,
  notepadNoteEntries,
  notepadReferenceTargets,
  notepadRenumberCaptionsTransaction,
  notepadReplyCommentTransaction,
  notepadResolveCommentTransaction,
  notepadTrackReplacementTransaction,
  notepadTrackedChangeDiagnostics,
  notepadTrackedChanges,
  notepadSetCitationSourcesTransaction,
  notepadRenumberNotesTransaction,
  notepadReplaceTextTransaction
} from "./navigation.js";
import { createNotepadSchemaExtensions } from "./schema.js";

function bilingualDocument() {
  const schema = getSchema(createNotepadSchemaExtensions());
  return schema.nodeFromJSON({
    type: "doc",
    content: [
      {
        type: "heading",
        attrs: { nodeId: "policy-heading", level: 1 },
        content: [{ type: "text", text: "客户支持 Customer Support Policy" }]
      },
      {
        type: "paragraph",
        attrs: { nodeId: "policy-summary" },
        content: [
          { type: "text", text: "Our customer ", marks: [{ type: "bold" }] },
          { type: "text", text: "support", marks: [{ type: "italic" }] },
          { type: "text", text: " team 提供 24/7 support；Supportive tools are excluded." }
        ]
      },
      {
        type: "heading",
        attrs: { nodeId: "sla-heading", level: 2 },
        content: [{ type: "text", text: "服务等级 SLA 与响应目标" }]
      },
      {
        type: "paragraph",
        attrs: { nodeId: "sla-body" },
        content: [{ type: "text", text: "SLA requires first response within 30 minutes." }]
      }
    ]
  });
}

test("Notepad finds Chinese and English text across adjacent formatting marks", () => {
  const document = bilingualDocument();
  const support = findNotepadTextMatches(document, "support", { caseSensitive: false });
  assert.equal(support.length, 4);
  assert.equal(support[1]?.text, "support");
  assert.match(support[1]?.preview ?? "", /customer support team 提供/u);

  const wholeWord = findNotepadTextMatches(document, "support", {
    caseSensitive: false,
    wholeWord: true
  });
  assert.equal(wholeWord.length, 3);
  assert.equal(wholeWord.some((match) => match.preview.includes("Supportive")), true);
  assert.equal(findNotepadTextMatches(document, "客户支持").length, 1);
  assert.equal(findNotepadTextMatches(document, "SUPPORT", { caseSensitive: true }).length, 0);
});

test("Notepad outline preserves heading level, title and stable node identity", () => {
  assert.deepEqual(notepadDocumentOutline(bilingualDocument()), [
    {
      position: 1,
      level: 1,
      nodeId: "policy-heading",
      title: "客户支持 Customer Support Policy"
    },
    {
      position: 105,
      level: 2,
      nodeId: "sla-heading",
      title: "服务等级 SLA 与响应目标"
    }
  ]);
});

test("Notepad replaces all bounded mixed-language matches in one transaction", () => {
  const document = bilingualDocument();
  const state = EditorState.create({ schema: document.type.schema, doc: document });
  const matches = findNotepadTextMatches(document, "SLA", { caseSensitive: true });
  assert.equal(matches.length, 2);
  const transaction = notepadReplaceTextTransaction(state, matches, "服务等级 Service Level");
  assert.ok(transaction);
  const next = state.apply(transaction).doc;
  assert.equal(next.textContent.includes("SLA"), false);
  assert.equal(next.textContent.match(/服务等级 Service Level/gu)?.length, 2);
  assert.equal(isNotepadDocumentTree(next.toJSON()), true);
  assert.equal(next.child(2).attrs.nodeId, "sla-heading");
  assert.equal(notepadReplaceTextTransaction(state, matches, "SLA"), null);
  assert.equal(notepadReplaceTextTransaction(state, matches, "bad\u0000value"), null);
});

test("Notepad refreshes bilingual cross references and diagnoses missing bookmark targets", () => {
  const schema = getSchema(createNotepadSchemaExtensions());
  const document = schema.nodeFromJSON({
    type: "doc",
    content: [
      {
        type: "heading",
        attrs: { nodeId: "governance-heading", level: 1 },
        content: [{ type: "text", text: "治理策略 Governance policy" }]
      },
      {
        type: "paragraph",
        attrs: { nodeId: "reference-paragraph" },
        content: [
          { type: "text", text: "请参阅 See " },
          {
            type: "crossReference",
            attrs: {
              nodeId: "governance-reference",
              targetNodeId: "governance-heading",
              displayMode: "titleAndPage",
              resolvedText: "stale",
              fallbackText: "[治理策略引用失效 / Missing governance policy]",
              targetStatus: "resolved"
            }
          },
          { type: "text", text: "；以及 " },
          { type: "bookmark", attrs: { nodeId: "refund-bookmark", name: "退款政策_RefundPolicy" } },
          {
            type: "crossReference",
            attrs: {
              nodeId: "missing-reference",
              targetNodeId: "deleted-bookmark",
              displayMode: "pageNumber",
              resolvedText: "Page 9",
              fallbackText: "[书签已删除 / Bookmark removed]",
              targetStatus: "resolved"
            }
          }
        ]
      }
    ]
  });
  const targets = notepadReferenceTargets(document, (position) => position < 30 ? 1 : 2);
  assert.deepEqual(targets.map(({ kind, title, pageNumber }) => ({ kind, title, pageNumber })), [
    { kind: "heading", title: "治理策略 Governance policy", pageNumber: 1 },
    { kind: "bookmark", title: "退款政策_RefundPolicy", pageNumber: 2 }
  ]);
  const state = EditorState.create({ schema, doc: document });
  const refreshed = notepadCrossReferenceTransaction(state, targets);
  assert.deepEqual(refreshed.diagnostics.map(({ status, targetNodeId }) => ({ status, targetNodeId })), [
    { status: "resolved", targetNodeId: "governance-heading" },
    { status: "missing", targetNodeId: "deleted-bookmark" }
  ]);
  assert.ok(refreshed.transaction);
  const next = state.apply(refreshed.transaction).doc;
  const paragraph = next.child(1);
  assert.equal(paragraph.child(1).attrs.resolvedText, "治理策略 Governance policy（第 1 页 / Page 1）");
  assert.equal(paragraph.child(4).attrs.targetStatus, "missing");
  assert.equal(paragraph.child(4).attrs.resolvedText, "");
  assert.equal(isNotepadDocumentTree(next.toJSON()), true);
});

test("Notepad renumbers bilingual footnotes and endnotes independently in document order", () => {
  const schema = getSchema(createNotepadSchemaExtensions());
  const note = (nodeId: string, noteId: string, noteKind: "footnote" | "endnote", number: number, noteText: string) => ({
    type: "noteReference",
    attrs: { nodeId, noteId, noteKind, number, noteText }
  });
  const document = schema.nodeFromJSON({
    type: "doc",
    content: [
      {
        type: "paragraph",
        attrs: { nodeId: "note-p-1" },
        content: [
          { type: "text", text: "第一条 First statement" },
          note("note-1", "source-one", "footnote", 7, "来源 Source one：董事会纪要 Board minutes。"),
          { type: "text", text: " 第二条 Second statement" },
          note("note-2", "source-two", "footnote", 9, "来源 Source two：审计报告 Audit report。")
        ]
      },
      {
        type: "paragraph",
        attrs: { nodeId: "note-p-2" },
        content: [
          { type: "text", text: "补充说明 Additional context" },
          note("note-3", "context-one", "endnote", 4, "背景 Background：Governance Review 2026。")
        ]
      }
    ]
  });
  const state = EditorState.create({ schema, doc: document });
  const transaction = notepadRenumberNotesTransaction(state);
  assert.ok(transaction);
  const next = state.apply(transaction).doc;
  assert.deepEqual(notepadNoteEntries(next).map(({ noteKind, number, noteText }) => ({ noteKind, number, noteText })), [
    { noteKind: "footnote", number: 1, noteText: "来源 Source one：董事会纪要 Board minutes。" },
    { noteKind: "footnote", number: 2, noteText: "来源 Source two：审计报告 Audit report。" },
    { noteKind: "endnote", number: 1, noteText: "背景 Background：Governance Review 2026。" }
  ]);
  assert.equal(isNotepadDocumentTree(next.toJSON()), true);
});

test("Notepad renumbers bilingual captions independently and exposes them as reference targets", () => {
  const schema = getSchema(createNotepadSchemaExtensions());
  const caption = (nodeId: string, captionKind: "figure" | "table" | "equation", number: number, text: string) => ({
    type: "caption",
    attrs: { nodeId, captionKind, number },
    content: [{ type: "text", text }]
  });
  const document = schema.nodeFromJSON({
    type: "doc",
    content: [
      caption("figure-architecture", "figure", 7, "系统总体架构 System architecture"),
      caption("table-sla", "table", 4, "服务等级指标 Service-level metrics"),
      caption("figure-flow", "figure", 9, "审批流程 Approval workflow"),
      caption("equation-risk", "equation", 3, "风险评分函数 Risk scoring function")
    ]
  });
  const state = EditorState.create({ schema, doc: document });
  const transaction = notepadRenumberCaptionsTransaction(state);
  assert.ok(transaction);
  const next = state.apply(transaction).doc;
  assert.deepEqual(notepadCaptionEntries(next).map(({ captionKind, number, title }) => ({ captionKind, number, title })), [
    { captionKind: "figure", number: 1, title: "系统总体架构 System architecture" },
    { captionKind: "table", number: 1, title: "服务等级指标 Service-level metrics" },
    { captionKind: "figure", number: 2, title: "审批流程 Approval workflow" },
    { captionKind: "equation", number: 1, title: "风险评分函数 Risk scoring function" }
  ]);
  assert.deepEqual(notepadReferenceTargets(next).map(({ kind, title }) => ({ kind, title })), [
    { kind: "caption", title: "图 1 / Figure 1：系统总体架构 System architecture" },
    { kind: "caption", title: "表 1 / Table 1：服务等级指标 Service-level metrics" },
    { kind: "caption", title: "图 2 / Figure 2：审批流程 Approval workflow" },
    { kind: "caption", title: "公式 1 / Equation 1：风险评分函数 Risk scoring function" }
  ]);
  assert.equal(isNotepadDocumentTree(next.toJSON()), true);
});

test("Notepad resolves bilingual citations, refreshes bibliography and diagnoses removed sources", () => {
  const schema = getSchema(createNotepadSchemaExtensions());
  const source = {
    sourceId: "governance-review-2026",
    title: "平台治理年度评审 Platform Governance Review",
    authors: ["张伟 Zhang Wei", "Alice Chen"],
    year: 2026,
    publisher: "Foundry Research"
  };
  const document = schema.nodeFromJSON({
    type: "doc",
    attrs: { citationSources: [source] },
    content: [
      {
        type: "paragraph",
        attrs: { nodeId: "citation-paragraph" },
        content: [
          { type: "text", text: "参见 See " },
          {
            type: "citation",
            attrs: {
              nodeId: "citation-1",
              sourceId: source.sourceId,
              citationStyle: "authorYear",
              locator: "p. 18",
              resolvedText: "stale",
              sourceStatus: "resolved"
            }
          }
        ]
      },
      {
        type: "bibliography",
        attrs: { nodeId: "bibliography-1", title: "参考文献 References", citationStyle: "authorYear", entries: [] }
      }
    ]
  });
  let state = EditorState.create({ schema, doc: document });
  const refreshed = notepadCitationTransaction(state);
  assert.ok(refreshed.transaction);
  state = state.apply(refreshed.transaction);
  assert.equal(state.doc.child(0).child(1).attrs.resolvedText, "(张伟 Zhang Wei & Alice Chen, 2026, p. 18)");
  assert.match(state.doc.child(1).attrs.entries[0].formattedText, /平台治理年度评审 Platform Governance Review/u);
  const removeSources = notepadSetCitationSourcesTransaction(state, []);
  assert.ok(removeSources);
  state = state.apply(removeSources);
  const missing = notepadCitationTransaction(state);
  assert.deepEqual(missing.diagnostics.map(({ sourceId, status }) => ({ sourceId, status })), [
    { sourceId: source.sourceId, status: "missing" }
  ]);
  assert.ok(missing.transaction);
  state = state.apply(missing.transaction);
  assert.equal(state.doc.child(0).child(1).attrs.sourceStatus, "missing");
  assert.deepEqual(state.doc.child(1).attrs.entries, []);
  assert.equal(isNotepadDocumentTree(state.doc.toJSON()), true);
});

test("Notepad anchors, replies to and resolves bilingual review threads without rewriting text", () => {
  const schema = getSchema(createNotepadSchemaExtensions());
  const document = schema.nodeFromJSON({
    type: "doc",
    attrs: { citationSources: [], commentThreads: [] },
    content: [{
      type: "paragraph",
      attrs: { nodeId: "review-paragraph" },
      content: [{ type: "text", text: "请确认审批时限 Please confirm the approval timeline." }]
    }]
  });
  let state = EditorState.create({ schema, doc: document });
  state = state.apply(state.tr.setSelection(TextSelection.create(state.doc, 1, 7)));
  const thread = {
    threadId: "review-1",
    authorId: "user-zhang",
    authorName: "张伟 Zhang Wei",
    body: "这里应写明五个工作日。Please state five business days.",
    createdAt: "2026-07-12T03:00:00.000Z",
    status: "open" as const,
    resolvedAt: null,
    replies: []
  };
  const added = notepadAddCommentTransaction(state, thread);
  assert.ok(added);
  state = state.apply(added);
  assert.equal(state.doc.textContent, document.textContent);
  assert.equal(notepadCommentThreads(state.doc)[0]?.body, thread.body);
  assert.deepEqual(notepadCommentDiagnostics(state.doc), [{
    threadId: "review-1", status: "anchored", from: 1, to: 7
  }]);
  const reply = notepadReplyCommentTransaction(state, "review-1", {
    replyId: "reply-1",
    authorId: "user-alice",
    authorName: "Alice Chen",
    body: "已确认 Confirmed.",
    createdAt: "2026-07-12T03:05:00.000Z"
  });
  assert.ok(reply);
  state = state.apply(reply);
  assert.equal(notepadCommentThreads(state.doc)[0]?.replies.length, 1);
  const resolved = notepadResolveCommentTransaction(state, "review-1", true, "2026-07-12T03:10:00.000Z");
  assert.ok(resolved);
  state = state.apply(resolved);
  assert.equal(notepadCommentThreads(state.doc)[0]?.status, "resolved");
  assert.equal(isNotepadDocumentTree(state.doc.toJSON()), true);
});

test("Notepad accepts and rejects bilingual tracked replacements deterministically", () => {
  const schema = getSchema(createNotepadSchemaExtensions());
  const createState = () => {
    const document = schema.nodeFromJSON({
      type: "doc",
      attrs: { citationSources: [], commentThreads: [], trackedChanges: [] },
      content: [{
        type: "paragraph",
        attrs: { nodeId: "sla-paragraph" },
        content: [{ type: "text", text: "恢复目标是二十四小时 The recovery objective is 24 hours." }]
      }]
    });
    let state = EditorState.create({ schema, doc: document });
    const start = state.doc.textContent.indexOf("二十四小时") + 1;
    const end = start + "二十四小时".length;
    return state.apply(state.tr.setSelection(TextSelection.create(state.doc, start, end)));
  };
  const record = {
    changeId: "change-rto-1",
    kind: "replacement" as const,
    authorId: "user-zhang",
    authorName: "张伟 Zhang Wei",
    createdAt: "2026-07-12T04:00:00.000Z",
    status: "pending" as const,
    decidedAt: null,
    originalText: "二十四小时",
    replacementText: "四小时"
  };

  let acceptedState = createState();
  const tracked = notepadTrackReplacementTransaction(acceptedState, "四小时", record);
  assert.ok(tracked);
  acceptedState = acceptedState.apply(tracked);
  assert.match(acceptedState.doc.textContent, /二十四小时四小时/u);
  assert.deepEqual(notepadTrackedChangeDiagnostics(acceptedState.doc), [{
    changeId: "change-rto-1", status: "tracked", from: 6, to: 14
  }]);
  const accepted = notepadDecideTrackedChangeTransaction(
    acceptedState, "change-rto-1", "accepted", "2026-07-12T04:05:00.000Z"
  );
  assert.ok(accepted);
  acceptedState = acceptedState.apply(accepted);
  assert.doesNotMatch(acceptedState.doc.textContent, /二十四小时/u);
  assert.match(acceptedState.doc.textContent, /四小时/u);
  assert.equal(notepadTrackedChanges(acceptedState.doc)[0]?.status, "accepted");

  let rejectedState = createState();
  const rejectedTracked = notepadTrackReplacementTransaction(rejectedState, "四小时", record);
  assert.ok(rejectedTracked);
  rejectedState = rejectedState.apply(rejectedTracked);
  const rejected = notepadDecideTrackedChangeTransaction(
    rejectedState, "change-rto-1", "rejected", "2026-07-12T04:06:00.000Z"
  );
  assert.ok(rejected);
  rejectedState = rejectedState.apply(rejected);
  assert.equal(rejectedState.doc.textContent, "恢复目标是二十四小时 The recovery objective is 24 hours.");
  assert.equal(notepadTrackedChanges(rejectedState.doc)[0]?.status, "rejected");
  assert.equal(isNotepadDocumentTree(rejectedState.doc.toJSON()), true);
});

test("Notepad refreshes decimal and CJK multilevel heading numbers without mutating titles", () => {
  const schema = getSchema(createNotepadSchemaExtensions());
  const document = schema.nodeFromJSON({
    type: "doc",
    attrs: {
      citationSources: [], commentThreads: [], trackedChanges: [],
      headingNumbering: { enabled: false, style: "decimal", maxLevel: 3 }
    },
    content: [
      { type: "heading", attrs: { nodeId: "h1-a", level: 1 }, content: [{ type: "text", text: "项目概览 Project overview" }] },
      { type: "heading", attrs: { nodeId: "h2-a", level: 2 }, content: [{ type: "text", text: "治理范围 Governance scope" }] },
      { type: "heading", attrs: { nodeId: "h3-a", level: 3 }, content: [{ type: "text", text: "角色职责 Roles and responsibilities" }] },
      { type: "heading", attrs: { nodeId: "h2-b", level: 2 }, content: [{ type: "text", text: "审批流程 Approval workflow" }] },
      { type: "heading", attrs: { nodeId: "h1-b", level: 1 }, content: [{ type: "text", text: "运行保障 Operations assurance" }] }
    ]
  });
  let state = EditorState.create({ schema, doc: document });
  const originalTitles = notepadDocumentOutline(state.doc).map((item) => item.title);
  const decimal = notepadHeadingNumberingTransaction(state, { enabled: true, style: "decimal", maxLevel: 3 });
  assert.ok(decimal);
  state = state.apply(decimal);
  assert.deepEqual(state.doc.content.content.map((node) => node.attrs.outlineNumber), ["1", "1.1", "1.1.1", "1.2", "2"]);
  assert.deepEqual(notepadDocumentOutline(state.doc).map((item) => item.title), originalTitles);
  assert.equal(notepadReferenceTargets(state.doc)[1]?.title, "1.1 治理范围 Governance scope");
  const cjk = notepadHeadingNumberingTransaction(state, { enabled: true, style: "cjk", maxLevel: 2 });
  assert.ok(cjk);
  state = state.apply(cjk);
  assert.deepEqual(state.doc.content.content.map((node) => node.attrs.outlineNumber), ["一", "一、一", null, "一、二", "二"]);
  assert.equal(isNotepadDocumentTree(state.doc.toJSON()), true);
});

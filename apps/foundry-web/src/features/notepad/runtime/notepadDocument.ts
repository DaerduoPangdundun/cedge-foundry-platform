import {
  NOTEPAD_COLLABORATION_PROTOCOL_VERSION,
  NOTEPAD_DOCUMENT_CONTENT_KIND,
  NOTEPAD_DOCUMENT_CONTENT_VERSION,
  NOTEPAD_EDITOR_SCHEMA_VERSION,
  createEmptyNotepadDocumentContent,
  parseNotepadDocumentContentEnvelope,
  notepadContentPlainText,
  type NotepadBulletListStyle,
  type NotepadDocumentContentEnvelope,
  type NotepadDocumentNode
} from "#shared/notepad";

export type NotepadDocumentContent = NotepadDocumentContentEnvelope;

const emptyPageRegions = createEmptyNotepadDocumentContent();

export const demoDocumentContent: NotepadDocumentContent = {
  kind: NOTEPAD_DOCUMENT_CONTENT_KIND,
  version: NOTEPAD_DOCUMENT_CONTENT_VERSION,
  editorSchemaVersion: NOTEPAD_EDITOR_SCHEMA_VERSION,
  collaborationProtocolVersion: NOTEPAD_COLLABORATION_PROTOCOL_VERSION,
  pageSetup: {
    pageSize: "A4",
    orientation: "portrait",
    marginTopMm: 20,
    marginRightMm: 20,
    marginBottomMm: 20,
    marginLeftMm: 20
  },
  pageRegionOptions: emptyPageRegions.pageRegionOptions,
  header: emptyPageRegions.header,
  firstPageHeader: emptyPageRegions.firstPageHeader,
  evenPageHeader: emptyPageRegions.evenPageHeader,
  document: {
    type: "doc",
    content: [
      heading("heading-support", 1, "Company Support Policy"),
      paragraph(
        "paragraph-overview",
        "本客户支持政策用于统一产品咨询、退款申请、账户安全与服务升级的处理标准。Our support policy provides a consistent operating model for product inquiries, refund requests, account security, and service escalation. 客服人员应先确认客户目标和上下文，再给出清晰、可执行且能够被追踪的下一步建议。"
      ),
      heading("heading-scope", 2, "服务范围 Service scope"),
      bulletList("list-scope", [
        "工作日服务时间为 09:00–18:00 China Standard Time；紧急账户安全事件支持 24/7 escalation。",
        "每个工单必须记录 customer impact、复现步骤、期望结果和实际结果，避免只写“无法使用”等模糊描述。",
        "涉及个人信息或商业机密时，只收集解决问题所必需的数据，并遵循 least-privilege principle。"
      ], "square"),
      heading("heading-refunds", 2, "退款政策 Refund policy"),
      paragraph(
        "paragraph-refunds",
        "客户可在购买后 30 天内提交 refund request。审核人员需要核对订单状态、产品使用情况和合同约定；若材料不完整，应一次性说明缺失信息，而不是让客户多轮补交。符合条件的退款通常在批准后 5–10 个工作日原路退回，银行或支付平台的到账时间可能不同。"
      ),
      bulletList("list-refunds", [
        "未使用的标准产品可以直接进入退款审核；used products 或定制服务需由业务负责人确认可退范围。",
        "退款金额超过 ¥3,500 或存在多次重复申请时，系统应保留 audit trail 并自动进入二级审批。"
      ], "dash"),
      heading("heading-tone", 2, "沟通语气 Tone and voice"),
      paragraph(
        "paragraph-tone",
        "回复应保持友好、专业和简洁，但不能为了简短而省略关键条件。Use plain language, acknowledge the customer’s frustration, and explain the reason before presenting the next action. 对尚未确认的结论使用“正在核实”或“预计”，不要把推测写成承诺；对时间、金额和责任人则应给出明确值。"
      ),
      bulletList("list-tone", [
        "推荐表达：我们已收到您的问题，并将在今天 17:00 前完成 first response。",
        "避免表达：这不是我们的问题。应改为说明当前证据、责任边界以及可以继续推进的解决路径。"
      ], "circle"),
      heading("heading-escalation", 2, "升级规则 Escalation rules"),
      paragraph(
        "paragraph-escalation",
        "当事件涉及法律行动、数据泄露、重大财务影响，或连续两次回复后仍未解决时，必须创建 escalation record。记录中应包含 owner、priority、decision log 和 next checkpoint；升级不等于转交后结束，原客服仍负责向客户同步进展，直到工单正式关闭。"
      ),
      bulletList("list-escalation", [
        "P0：账户被接管、敏感数据泄露或核心服务全面中断，15 分钟内通知 on-call lead。",
        "P1：退款超过 ¥3,500、关键流程受阻或客户明确提及 legal action，1 小时内完成升级。",
        "P2：一般功能异常或体验问题，在当前 SLA 内处理，并在每个 checkpoint 更新可验证证据。"
      ], "square")
    ]
  },
  footer: emptyPageRegions.footer,
  firstPageFooter: emptyPageRegions.firstPageFooter,
  evenPageFooter: emptyPageRegions.evenPageFooter,
  sectionOverrides: []
};

export function requireNotepadContent(value: unknown, context: string): NotepadDocumentContent {
  const normalized = parseNotepadDocumentContentEnvelope(value);
  if (!normalized) {
    throw new Error(`${context} must use the current Notepad document contract`);
  }
  return normalized;
}

export function notepadContentToPlainText(content: NotepadDocumentContent): string {
  return notepadContentPlainText(content);
}

export function notepadContentFirstHeading(content: NotepadDocumentContent): string | null {
  const headingNode = findNode(content.document, (node) => node.type === "heading");
  return headingNode ? nodeText(headingNode).trim() || null : null;
}

export function notepadContentPreview(content: NotepadDocumentContent): string | null {
  const heading = notepadContentFirstHeading(content);
  const candidates = topLevelText(content.document).filter((line) => line && line !== heading);
  return candidates[0] ?? heading;
}

function heading(nodeId: string, level: 1 | 2 | 3, text: string): NotepadDocumentNode {
  return {
    type: "heading",
    attrs: { nodeId, level, paragraphStyle: `heading${String(level)}` },
    content: [{ type: "text", text }]
  };
}

function paragraph(nodeId: string, text: string): NotepadDocumentNode {
  return {
    type: "paragraph",
    attrs: {
      nodeId,
      paragraphStyle: "normal",
      lineSpacing: 1.5,
      spaceAfterPt: 8,
      firstLineIndentMm: 7.4
    },
    content: [{ type: "text", text }]
  };
}

function bulletList(
  nodeId: string,
  items: string[],
  bulletStyle: NotepadBulletListStyle = "disc"
): NotepadDocumentNode {
  return {
    type: "bulletList",
    attrs: { nodeId, bulletStyle },
    content: items.map((text, index) => ({
      type: "listItem",
      attrs: { nodeId: `${nodeId}-item-${index + 1}` },
      content: [{
        type: "paragraph",
        attrs: { nodeId: `${nodeId}-paragraph-${index + 1}` },
        content: [{ type: "text", text }]
      }]
    }))
  };
}

function topLevelText(document: NotepadDocumentNode): string[] {
  return (document.content ?? []).map((node) => nodeText(node).trim()).filter(Boolean);
}

function nodeText(node: NotepadDocumentNode): string {
  if (node.type === "text") return node.text ?? "";
  if (node.type === "foundryWidget") return typeof node.attrs?.title === "string" ? node.attrs.title : "";
  return (node.content ?? []).map(nodeText).join(node.type === "listItem" ? " " : "");
}

function findNode(
  node: NotepadDocumentNode,
  predicate: (candidate: NotepadDocumentNode) => boolean
): NotepadDocumentNode | null {
  if (predicate(node)) return node;
  for (const child of node.content ?? []) {
    const found = findNode(child, predicate);
    if (found) return found;
  }
  return null;
}

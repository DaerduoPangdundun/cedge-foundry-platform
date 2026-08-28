import {
  parseNotepadDocumentContentEnvelope,
  type NotepadDocumentContentEnvelope,
  type NotepadDocumentNode
} from "#shared/notepad";
import type { NotepadAiEvidence, NotepadAiRequest } from "#shared/notepad-ai";

export interface PlatformNotepadAiDocumentReviewPort {
  review(request: NotepadAiRequest): Promise<{ evidence: NotepadAiEvidence[]; diagnosticCount: number }>;
}

interface TerminologyRule {
  id: string;
  canonical: string;
  english: RegExp;
  chinese: RegExp;
  nonCanonical?: RegExp;
}

const TERMINOLOGY_RULES: TerminologyRule[] = [
  { id: "sla", canonical: "服务级别协议 SLA", english: /\bSLA\b|service[- ]level agreement/giu, chinese: /服务级别协议/gu, nonCanonical: /服务等级协议/gu },
  { id: "owner", canonical: "责任人 owner", english: /\bowner\b/giu, chinese: /责任人/gu, nonCanonical: /负责人/gu },
  { id: "audit-trail", canonical: "审计追踪 audit trail", english: /\baudit trail\b/giu, chinese: /审计追踪/gu, nonCanonical: /审计轨迹|审计链路/gu },
  { id: "dual-verification", canonical: "双重验证 dual verification", english: /\bdual verification\b/giu, chinese: /双重验证/gu, nonCanonical: /双人验证|双因子验证/gu },
  { id: "refund-request", canonical: "退款申请 refund request", english: /\brefund request\b/giu, chinese: /退款申请/gu, nonCanonical: /退货退款申请/gu }
];

export function createPlatformNotepadAiDocumentReview(contentValue: unknown): PlatformNotepadAiDocumentReviewPort {
  const content = parseNotepadDocumentContentEnvelope(contentValue);
  if (!content) throw new Error("Notepad AI document review requires the current Notepad document contract");
  return {
    async review(request) {
      const diagnostics = documentDiagnostics(content);
      return {
        diagnosticCount: diagnostics.length,
        evidence: diagnostics.slice(0, 50).map((diagnostic, index) => ({
          evidenceId: `notepad-review-${request.requestId}-${String(index + 1)}`,
          sourceType: "toolResult" as const,
          title: diagnostic.title,
          sourceRef: `notepad://${request.projectId}/${request.documentId}#${diagnostic.nodeId}`,
          excerpt: diagnostic.excerpt
        }))
      };
    }
  };
}

function documentDiagnostics(content: NotepadDocumentContentEnvelope): Array<{ title: string; nodeId: string; excerpt: string }> {
  const nodes = textBlocks(content.document);
  const diagnostics: Array<{ title: string; nodeId: string; excerpt: string }> = [];
  for (const { nodeId, type, text } of nodes) {
    if ((type === "paragraph" || type === "heading") && text.length > 600) {
      diagnostics.push({
        title: "Long bilingual block",
        nodeId,
        excerpt: `该文本块包含 ${String(text.length)} 个字符，建议审阅可读性、分段和信息层级。 ${preview(text)}`
      });
    }
    for (const rule of TERMINOLOGY_RULES) {
      const englishCount = matchCount(text, rule.english);
      const chineseCount = matchCount(text, rule.chinese);
      const nonCanonicalCount = rule.nonCanonical ? matchCount(text, rule.nonCanonical) : 0;
      if (englishCount > 0 && chineseCount === 0) {
        diagnostics.push({
          title: `Missing bilingual terminology: ${rule.canonical}`,
          nodeId,
          excerpt: `检测到 English term，但同一文本块缺少规范中文术语。建议使用“${rule.canonical}”。 ${preview(text)}`
        });
      }
      if (nonCanonicalCount > 0) {
        diagnostics.push({
          title: `Non-canonical terminology: ${rule.canonical}`,
          nodeId,
          excerpt: `检测到 ${String(nonCanonicalCount)} 处非规范同义表达；平台术语建议为“${rule.canonical}”。 ${preview(text)}`
        });
      }
    }
  }
  return diagnostics;
}

function textBlocks(root: NotepadDocumentNode): Array<{ nodeId: string; type: string; text: string }> {
  const result: Array<{ nodeId: string; type: string; text: string }> = [];
  const visit = (node: NotepadDocumentNode): string => {
    const text = node.type === "text" ? node.text ?? "" : (node.content ?? []).map(visit).join("");
    if ((node.type === "paragraph" || node.type === "heading")
      && typeof node.attrs?.nodeId === "string" && text.trim()) {
      result.push({ nodeId: node.attrs.nodeId, type: node.type, text: text.trim() });
    }
    return text;
  };
  visit(root);
  return result;
}

function matchCount(value: string, expression: RegExp): number {
  return [...value.matchAll(new RegExp(expression.source, expression.flags))].length;
}

function preview(value: string): string {
  const normalized = value.replace(/\s+/gu, " ").trim();
  return normalized.length <= 220 ? normalized : `${normalized.slice(0, 219)}…`;
}

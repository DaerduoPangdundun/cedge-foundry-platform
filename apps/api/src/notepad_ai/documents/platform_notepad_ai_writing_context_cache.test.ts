import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import {
  MAX_CACHED_NOTEPAD_AI_SECTIONS_PER_DOCUMENT,
  NOTEPAD_AI_CONTINUATION_CONTEXT_CHARACTER_LIMIT,
  cachedPlatformNotepadAiWritingContext,
  clearPlatformNotepadAiWritingContextCache,
  type PlatformNotepadAiWritingBlock
} from "./platform_notepad_ai_writing_context_cache.js";

beforeEach(() => clearPlatformNotepadAiWritingContextCache());

test("Notepad continuation writing context stays within 1200 characters", () => {
  const blocks: PlatformNotepadAiWritingBlock[] = [
    { nodeId: "heading-1", type: "heading", level: 1, text: "新加坡航运协调方案" },
    ...Array.from({ length: 40 }, (_, index) => ({
      nodeId: `paragraph-${String(index)}`,
      type: "paragraph" as const,
      text: `第 ${String(index + 1)} 段说明港口泊位、拖轮资源、天气约束与协调检查点。${"值班人员需要核对当前信息。".repeat(20)}`
    }))
  ];
  const context = cachedPlatformNotepadAiWritingContext({
    cacheScope: "test-scope",
    resourceId: "notepad-long",
    title: "新加坡航运协调方案｜AI 续写与润色",
    revision: "revision-1",
    blocks,
    targetNodeIds: ["paragraph-20"]
  });
  assert.ok(context.documentSummary.includes("文档主题"));
  assert.ok(context.sectionSummary.includes("当前章节"));
  assert.ok(context.nearbyText.includes("第 21 段"));
  assert.ok(
    context.title.length
      + context.documentSummary.length
      + context.sectionSummary.length
      + context.nearbyText.length
      <= NOTEPAD_AI_CONTINUATION_CONTEXT_CHARACTER_LIMIT
  );
});

test("Notepad continuation writing context reuses stable summaries and updates the affected section", () => {
  const blocks: PlatformNotepadAiWritingBlock[] = [
    { nodeId: "heading-1", type: "heading", level: 1, text: "航运协调" },
    { nodeId: "paragraph-1", type: "paragraph", text: "值班人员核对泊位信息。" },
    { nodeId: "paragraph-2", type: "paragraph", text: "拖轮资源按照检查点确认。" }
  ];
  const first = cachedPlatformNotepadAiWritingContext({
    cacheScope: "test-scope",
    resourceId: "notepad-cache",
    title: "航运协调方案",
    revision: "revision-1",
    blocks,
    targetNodeIds: ["paragraph-2"]
  });
  const reused = cachedPlatformNotepadAiWritingContext({
    cacheScope: "test-scope",
    resourceId: "notepad-cache",
    title: "航运协调方案",
    revision: "revision-2",
    blocks,
    targetNodeIds: ["paragraph-2"]
  });
  const updated = cachedPlatformNotepadAiWritingContext({
    cacheScope: "test-scope",
    resourceId: "notepad-cache",
    title: "航运协调方案",
    revision: "revision-3",
    blocks: blocks.map((block) => block.nodeId === "paragraph-2"
      ? { ...block, text: "拖轮资源改为按照每日 18:00 检查点确认。" }
      : block),
    targetNodeIds: ["paragraph-2"]
  });
  assert.equal(first.cacheStatus, "refreshed");
  assert.equal(reused.cacheStatus, "hit");
  assert.equal(reused.revision, "revision-2");
  assert.equal(updated.cacheStatus, "updated");
  assert.match(updated.sectionSummary, /每日 18:00/u);
});

test("Notepad continuation writing context isolates identical resource ids across tenant project scopes", () => {
  const blocks: PlatformNotepadAiWritingBlock[] = [
    { nodeId: "heading-1", type: "heading", level: 1, text: "共享资源编号" },
    { nodeId: "paragraph-1", type: "paragraph", text: "每个租户都必须生成自己的摘要。" }
  ];
  const first = cachedPlatformNotepadAiWritingContext({
    cacheScope: "org-a\u0000space-a\u0000project-a",
    resourceId: "notepad-shared-id",
    title: "共享编号文档",
    revision: "revision-1",
    blocks,
    targetNodeIds: ["paragraph-1"]
  });
  const second = cachedPlatformNotepadAiWritingContext({
    cacheScope: "org-b\u0000space-a\u0000project-a",
    resourceId: "notepad-shared-id",
    title: "共享编号文档",
    revision: "revision-1",
    blocks,
    targetNodeIds: ["paragraph-1"]
  });

  assert.equal(first.cacheStatus, "refreshed");
  assert.equal(second.cacheStatus, "refreshed");
});

test("Notepad continuation writing context bounds section summaries per document", () => {
  const blocks = Array.from({ length: MAX_CACHED_NOTEPAD_AI_SECTIONS_PER_DOCUMENT + 1 }, (_, index) => ([
    { nodeId: `heading-${index}`, type: "heading" as const, level: 1 as const, text: `Section ${index}` },
    { nodeId: `paragraph-${index}`, type: "paragraph" as const, text: `Section ${index} details.` }
  ])).flat();
  const context = (targetNodeId: string) => cachedPlatformNotepadAiWritingContext({
    cacheScope: "bounded-section-scope",
    resourceId: "bounded-section-document",
    title: "Bounded sections",
    revision: "revision-1",
    blocks,
    targetNodeIds: [targetNodeId]
  });

  assert.equal(context("paragraph-0").cacheStatus, "refreshed");
  for (let index = 1; index <= MAX_CACHED_NOTEPAD_AI_SECTIONS_PER_DOCUMENT; index += 1) {
    context(`paragraph-${index}`);
  }

  assert.equal(context("paragraph-0").cacheStatus, "updated");
  assert.equal(context("paragraph-0").cacheStatus, "hit");
});

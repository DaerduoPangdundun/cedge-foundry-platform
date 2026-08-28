import { describe, expect, it } from "vitest";
import {
  documentationKnowledgeSourceBinding,
  documentationKnowledgeSourceReference,
  documentationTestPrompt,
  mergeKnowledgeSourceBindings,
  sameKnowledgeSource
} from "./agentKnowledgeSources";

describe("agentKnowledgeSources", () => {
  it("maps Notepad resources into runtime knowledge source bindings", () => {
    expect(documentationKnowledgeSourceBinding({
      id: "notepad:project-a:doc-1",
      sourceType: "notepad",
      datasetId: "notepad:project-a:doc-1",
      title: "Acme Co. Support Guidelines",
      subtitle: "Notepad documentation",
      projectId: "project-a",
      resourceId: "doc-1",
      resourceType: "runtime-notepad",
      description: "Refund, tone, and escalation guidance",
      body: "# Policy"
    })).toEqual({
      sourceType: "notepad",
      sourceId: "notepad:project-a:doc-1",
      title: "Acme Co. Support Guidelines",
      projectId: "project-a",
      resourceId: "doc-1",
      resourceType: "runtime-notepad",
      description: "Refund, tone, and escalation guidance",
      content: "# Policy"
    });
  });

  it("maps non-Notepad project documentation resources into dataset bindings", () => {
    expect(documentationKnowledgeSourceBinding({
      id: "dataset:project-a:equipment",
      sourceType: "dataset",
      datasetId: "dataset:project-a:equipment",
      title: "Equipment Dataset Guidance",
      subtitle: "Dataset documentation",
      projectId: "project-a",
      resourceId: "equipment",
      resourceType: "upload-files",
      description: "Operational thresholds",
      body: "Pressure must stay below 75 PSI."
    })).toEqual({
      sourceType: "dataset",
      sourceId: "dataset:project-a:equipment",
      title: "Equipment Dataset Guidance",
      projectId: "project-a",
      resourceId: "equipment",
      resourceType: "upload-files",
      description: "Operational thresholds",
      content: "Pressure must stay below 75 PSI."
    });
  });

  it("identifies and merges knowledge source bindings by type and source id", () => {
    expect(sameKnowledgeSource(
      { sourceType: "notepad", sourceId: "doc-1" },
      { sourceType: "notepad", sourceId: "doc-1" }
    )).toBe(true);
    expect(mergeKnowledgeSourceBindings(
      [{
        sourceType: "notepad",
        sourceId: "doc-1",
        title: "Old title",
        content: "Old body"
      }, {
        sourceType: "dataset",
        sourceId: "dataset-1",
        title: "Dataset"
      }],
      [{
        sourceType: "notepad",
        sourceId: "doc-1",
        title: "New title",
        description: "Updated"
      }]
    )).toEqual([{
      sourceType: "notepad",
      sourceId: "doc-1",
      title: "New title",
      content: "Old body",
      description: "Updated"
    }, {
      sourceType: "dataset",
      sourceId: "dataset-1",
      title: "Dataset"
    }]);
  });

  it("formats Notepad sources as instruction references", () => {
    expect(documentationKnowledgeSourceReference({
      id: "notepad:project-a:doc-1",
      sourceType: "notepad",
      datasetId: "notepad:project-a:doc-1",
      title: "Acme Co. Support Guidelines",
      subtitle: "Notepad documentation",
      projectId: "project-a",
      resourceId: "doc-1",
      resourceType: "runtime-notepad",
      description: "Refund, tone, and escalation guidance",
      body: "# Policy"
    })).toBe("Use Notepad documentation \"Acme Co. Support Guidelines\" as reference knowledge. Project resource: project-a/doc-1. Description: Refund, tone, and escalation guidance.");
  });

  it("formats non-Notepad project documentation as instruction references", () => {
    expect(documentationKnowledgeSourceReference({
      id: "dataset:project-a:equipment",
      sourceType: "dataset",
      datasetId: "dataset:project-a:equipment",
      title: "Equipment Dataset Guidance",
      subtitle: "Dataset documentation",
      projectId: "project-a",
      resourceId: "equipment",
      resourceType: "upload-files",
      body: "Pressure must stay below 75 PSI."
    })).toBe("Use project documentation \"Equipment Dataset Guidance\" as reference knowledge. Project resource: project-a/equipment.");
  });

  it("formats documentation instruction references with localized copy", () => {
    expect(documentationKnowledgeSourceReference({
      id: "notepad:project-a:doc-1",
      sourceType: "notepad",
      datasetId: "notepad:project-a:doc-1",
      title: "Acme Co. Support Guidelines",
      subtitle: "Notepad documentation",
      projectId: "project-a",
      resourceId: "doc-1",
      resourceType: "runtime-notepad",
      description: "返金とエスカレーションの方針",
      body: "# Policy"
    }, {
      descriptionTemplate: "説明：{description}。",
      notepadLabel: "業務文書",
      projectLabel: "案件文書",
      projectResourceTemplate: "案件資産：{projectId}/{resourceId}。",
      referenceTemplate: "{label}「{title}」を参照知識として使用します。"
    })).toBe("業務文書「Acme Co. Support Guidelines」を参照知識として使用します。 案件資産：project-a/doc-1。 説明：返金とエスカレーションの方針。");
  });

  it("creates a documentation test prompt from the first bound Notepad source", () => {
    expect(documentationTestPrompt({
      function: { enabled: false },
      knowledgeSources: [{
        sourceType: "notepad",
        sourceId: "notepad:project-a:doc-1",
        title: "Acme Co. Support Guidelines",
        description: "Refund, tone, and escalation guidance"
      }]
    })).toBe("Using Acme Co. Support Guidelines, draft a customer support response that follows Refund, tone, and escalation guidance. Mention the relevant refund, tone, and escalation guidance if it applies.");
  });

  it("creates a documentation test prompt from non-Notepad sources", () => {
    expect(documentationTestPrompt({
      function: { enabled: false },
      knowledgeSources: [{
        sourceType: "dataset",
        sourceId: "dataset:project-a:equipment",
        title: "Equipment Dataset Guidance",
        description: "pressure and maintenance thresholds"
      }]
    })).toBe("Using Equipment Dataset Guidance, answer a user question that follows pressure and maintenance thresholds. Mention the relevant documented constraints, thresholds, or procedures if they apply.");
  });

  it("creates localized documentation test prompts", () => {
    expect(documentationTestPrompt({
      function: { enabled: false },
      knowledgeSources: [{
        sourceType: "notepad",
        sourceId: "notepad:project-a:doc-1",
        title: "返金対応手順",
        description: "返金と上位対応の方針"
      }]
    }, {
      datasetDefaultTopic: "文書に記載された指針",
      datasetDefaultTitle: "接続済みの案件文書",
      datasetTemplate: "「{title}」を参考に、{topic}に沿って利用者の質問に回答してください。",
      notepadDefaultTopic: "支援方針",
      notepadDefaultTitle: "接続済みの業務文書",
      notepadTemplate: "「{title}」を参考に、{topic}に沿った顧客対応の回答案を作成してください。"
    })).toBe("「返金対応手順」を参考に、返金と上位対応の方針に沿った顧客対応の回答案を作成してください。");
  });
});

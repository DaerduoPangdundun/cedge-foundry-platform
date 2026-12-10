import { createHash } from "node:crypto";
import { gzipSync } from "node:zlib";
import type {
  MarketplaceFunctionPackage,
  MarketplaceProduct,
  MarketplaceProductResource,
} from "#shared/marketplace";
import { normalizeWorkshopDraftPayload } from "#shared/workshop";
import { marketplaceProductResourceManifest } from "../../marketplace/packages/marketplace_resource_manifest.js";
import { PLATFORM_MARKETPLACE_UPDATED_AT } from "../core/platform_core_runtime_seed.js";
import {
  AGENT_REFERENCE_VIDEO_BASE64,
  AGENT_REFERENCE_VIDEO_BYTES,
  AGENT_REFERENCE_VIDEO_SHA256,
  AGENT_REFERENCE_VIDEO_SOURCE_SHA256,
  AGENT_REFERENCE_VIDEO_SOURCE_URL,
} from "./agent_reference_video_asset.js";

const QWEN_MULTIMODAL_MODEL = "Qwen3.8-27B-AEON-ULTIMATE-UNCENSORED-NVFP4";

const videoAgent = agentResource({
  resourceId: "qwen-multimodal-video-assistant",
  displayName: "Qwen3.8 Multimodal Video Assistant",
  description: "Answers questions about an installed demonstration video with explicit temporal evidence.",
  instructions: "You are a multimodal video analyst. Inspect the attached or project-bound video before answering. Distinguish visible frames, audible speech, and inference. Cite timestamps for material observations, state when the video does not support a claim, and never invent a transcript. The bundled 12-second Big Buck Bunny clip is demonstration media licensed CC BY 3.0 by Blender Foundation.",
  variables: [{
    variableId: "video-reference",
    kind: "string",
    name: "videoReference",
    description: "Installed video file name or a target-project video reference.",
    defaultValue: "qwen-multimodal-demo.mp4",
    llmVisible: true,
    accessMode: "READ_ONLY",
  }],
  tools: [{
    toolName: "agent.read_resource_file",
    mode: "native",
    description: "Read the target-project video resource selected after installation.",
  }],
});

const workshopPayload = normalizeWorkshopDraftPayload({
  schemaVersion: 1,
  id: "reference-workshop-copilot-app",
  name: "Workshop Copilot Reference",
  description: "A compact operator workspace that passes the active case to an Agent copilot.",
  variables: [{
    id: "active-case-id",
    name: "Active case ID",
    type: { kind: "string" },
    definition: { kind: "widget_output", widgetId: "case-id-input", outputId: "value" },
  }],
  widgets: [{
    id: "case-id-input",
    kind: "textInput",
    name: "Active case",
    inputs: {},
    outputs: { value: { variableId: "active-case-id" } },
    configuration: { placeholder: "CASE-001" },
  }],
  layout: {
    pages: [{
      id: "operations",
      title: "Operations",
      externalId: "operations",
      root: {
        id: "operations-root",
        kind: "container",
        direction: "columns",
        children: [{ id: "case-id-slot", kind: "widget", widgetId: "case-id-input" }],
      },
    }],
    overlays: [],
  },
  events: [],
  settings: {
    defaultPageId: "operations",
    routing: { enabled: true, preservePage: true },
    stateSaving: { enabled: false, preservePage: true },
    theme: "system",
  },
});

const workshopAgent = agentResource({
  resourceId: "workshop-operations-copilot",
  displayName: "Workshop Operations Copilot",
  description: "Explains the active Workshop case while keeping operator decisions human-controlled.",
  instructions: "You are an operations copilot embedded beside a Workshop application. Use the activeCaseId application variable only as a selector, retrieve governed project context before making factual claims, and separate evidence from recommendations. Never change a record, approve a case, or imply that a recommendation was executed.",
  variables: [{
    variableId: "active-case-id",
    kind: "string",
    name: "activeCaseId",
    description: "Case selected in the Workshop application.",
    defaultValue: "CASE-001",
    llmVisible: true,
    accessMode: "READ_ONLY",
  }],
  tools: [{
    toolName: "agent.search_platform_context",
    mode: "native",
    description: "Retrieve governed context for the active Workshop case.",
  }],
});

const ragFunction = buildRagFunctionPackage();
const ragAgent = agentResource({
  resourceId: "function-rag-assistant",
  displayName: "Function RAG Assistant",
  description: "Uses a deterministic AIP Logic function to retrieve a compact reference corpus before answering.",
  instructions: "You are a function-backed retrieval assistant. Call the bound referenceRagSearch function once with the user's query, answer only from its returned answer and citation fields, and clearly state when no matching reference exists. Do not treat model memory as retrieved evidence. The installed Function remains read-only and must be explicitly bound in Agent Studio before publication.",
  variables: [],
  tools: [{
    toolName: "agent.call_function",
    mode: "native",
    description: "Call the installed read-only referenceRagSearch AIP Logic function.",
  }],
}, ["function:referenceRagSearch"]);

export const PLATFORM_AGENT_REFERENCE_MARKETPLACE_PRODUCTS: MarketplaceProduct[] = [
  withCanonicalManifest({
    productId: "reference-qwen-multimodal-video",
    storeId: "foundry-platform-store",
    name: "Qwen3.8 Multimodal Video Assistant",
    summary: "Install a Qwen3.8 video-question-answering Agent together with a small governed demonstration clip.",
    description: `A clear multimodal starter: one Agent draft, one 12-second H.264/AAC MP4 (${AGENT_REFERENCE_VIDEO_BYTES} bytes), timestamp-first instructions, and no fabricated transcript. The clip is derived from Big Buck Bunny; source SHA-256 ${AGENT_REFERENCE_VIDEO_SOURCE_SHA256}, packaged SHA-256 ${AGENT_REFERENCE_VIDEO_SHA256}.`,
    category: "AI & Agents",
    version: "1.0.0",
    releaseChannel: "stable",
    installationMode: "production",
    icon: "video",
    tags: ["Reference", "Qwen3.8", "Multimodal", "Video", "Agent Studio"],
    updatedAt: PLATFORM_MARKETPLACE_UPDATED_AT,
    builder: "CedgeCo. Foundry",
    content: emptyContent({
      mediaPackages: [{
        mediaId: "qwen-multimodal-demo-video",
        name: "Qwen multimodal demonstration video",
        fileName: "qwen-multimodal-demo.mp4",
        mimeType: "video/mp4",
        mediaKind: "video",
        contentBase64: AGENT_REFERENCE_VIDEO_BASE64,
        description: `12-second 640x360 reference clip derived from ${AGENT_REFERENCE_VIDEO_SOURCE_URL}. Big Buck Bunny is CC BY 3.0, Blender Foundation.`,
      }],
    }),
    resourceManifest: { schemaVersion: 1, resources: [videoAgent] },
    inputs: [],
    changelog: ["Initial reference release with Qwen3.8 Agent metadata and a digest-bound demonstration MP4."],
  }),
  withCanonicalManifest({
    productId: "reference-workshop-copilot",
    storeId: "foundry-platform-store",
    name: "Workshop Operations Copilot",
    summary: "Install a compact Workshop application and an Agent draft that share an operator-controlled case context.",
    description: "A legible Workshop-plus-Agent reference. The application emits one active-case variable; the Agent retrieves governed context and produces recommendations without executing actions. Installation creates drafts so the target project can review local bindings before publication.",
    category: "Workshop",
    version: "1.0.0",
    releaseChannel: "stable",
    installationMode: "production",
    icon: "application",
    tags: ["Reference", "Workshop", "Copilot", "Application variables", "Human review"],
    updatedAt: PLATFORM_MARKETPLACE_UPDATED_AT,
    builder: "CedgeCo. Foundry",
    content: emptyContent({
      workshopModules: ["reference-workshop-copilot-app"],
      workshopModulePackages: [{
        moduleId: "reference-workshop-copilot-app",
        appId: "reference-workshop-copilot-app",
        title: "Workshop Copilot Reference",
        purpose: "Pass an operator-selected case into a governed Agent copilot.",
        version: 1,
        payload: workshopPayload,
      }],
    }),
    resourceManifest: { schemaVersion: 1, resources: [workshopAgent] },
    inputs: [],
    changelog: ["Initial portable Workshop and Agent reference release."],
  }),
  withCanonicalManifest({
    productId: "reference-function-rag",
    storeId: "foundry-platform-store",
    name: "Function-backed RAG Assistant",
    summary: "Install a deterministic read-only retrieval Function and an Agent draft designed to cite only returned evidence.",
    description: "A small, inspectable RAG reference without hidden infrastructure: the portable AIP Logic Function searches a bundled three-record corpus, returns answer plus citation, and the Agent is instructed to call it once. Target-project publication remains a governed review step.",
    category: "AIP Logic",
    version: "1.0.0",
    releaseChannel: "stable",
    installationMode: "production",
    icon: "function",
    tags: ["Reference", "RAG", "AIP Logic", "Function", "Citations"],
    updatedAt: PLATFORM_MARKETPLACE_UPDATED_AT,
    builder: "CedgeCo. Foundry",
    content: emptyContent({ functions: [ragFunction] }),
    resourceManifest: { schemaVersion: 1, resources: [ragAgent] },
    inputs: [],
    changelog: ["Initial digest-bound Function artifact and Agent reference release."],
  }),
];

function emptyContent(overrides: Partial<MarketplaceProduct["content"]> = {}): MarketplaceProduct["content"] {
  return {
    ontologyObjects: [],
    actionTypes: [],
    toolboxes: [],
    scenarios: [],
    codeTemplates: [],
    dataSources: [],
    ...overrides,
  };
}

function withCanonicalManifest(product: MarketplaceProduct): MarketplaceProduct {
  return { ...product, resourceManifest: marketplaceProductResourceManifest(product) };
}

function agentResource(
  definition: Omit<NonNullable<MarketplaceProductResource["agent"]>, "id" | "agentType" | "model" | "temperature"> & {
    resourceId: string;
  },
  dependencies: string[] = [],
): MarketplaceProductResource {
  const { resourceId, ...portable } = definition;
  return {
    kind: "agent",
    resourceId,
    label: portable.displayName,
    required: true,
    strategy: "agent_draft_registry",
    dependencies,
    agent: {
      id: resourceId,
      agentType: "standard",
      model: QWEN_MULTIMODAL_MODEL,
      temperature: 0.1,
      ...portable,
    },
  };
}

function buildRagFunctionPackage(): MarketplaceFunctionPackage {
  const source = [
    "const corpus = [",
    "  { id: 'REF-AGENT-001', text: 'Agent Studio creates governed Agent drafts; publication remains a separate review step.' },",
    "  { id: 'REF-WORKSHOP-001', text: 'Workshop application variables pass operator-controlled context into embedded copilots.' },",
    "  { id: 'REF-MARKETPLACE-001', text: 'Marketplace products are organization-level catalog entries installed into a writable target project.' },",
    "];",
    "export default async function main(input = {}) {",
    "  const query = String(input.query ?? '').trim().toLowerCase();",
    "  const tokens = query.split(/\\s+/).filter(Boolean);",
    "  const ranked = corpus.map((item) => ({ item, score: tokens.filter((token) => item.text.toLowerCase().includes(token)).length }))",
    "    .sort((left, right) => right.score - left.score || left.item.id.localeCompare(right.item.id));",
    "  const best = ranked[0];",
    "  if (!best || best.score === 0) return { answer: 'No matching reference was found.', citation: '' };",
    "  return { answer: best.item.text, citation: best.item.id };",
    "}",
    "",
  ].join("\n");
  const sourceSha256 = sha256(source);
  const sourceDigest = sha256(JSON.stringify([{ path: "main.js", sourceSha256 }]));
  const bundle = {
    formatVersion: 1,
    repoId: "reference-function-rag-repository",
    sourceDigest,
    files: [{ path: "main.js", language: "javascript", content: source, sourceSha256 }],
    entrypoints: ["main.js"],
  };
  const bytes = gzipSync(JSON.stringify(bundle));
  const artifactSha256 = sha256(bytes);
  return {
    definition: {
      id: "referenceRagSearch",
      familyId: "referenceRagSearch",
      apiName: "referenceRagSearch",
      title: { default: "Reference RAG search" },
      description: { default: "Searches a small bundled reference corpus and returns one cited answer." },
      version: "1.0.0",
      status: "stable",
      source: {
        kind: "code_repository",
        repositoryId: "reference-function-rag-repository",
        language: "typescript",
        artifact: {
          buildId: "reference-function-rag-build-1",
          artifactSha256,
          entrypoint: "main.js",
          functionName: "default",
        },
      },
      inputs: [{ id: "query", label: { default: "Query" }, type: "string", required: true }],
      outputs: [
        { id: "answer", label: { default: "Answer" }, type: "string", required: true },
        { id: "citation", label: { default: "Citation" }, type: "string", required: true },
      ],
      blocks: [],
      toolBindings: [],
      actionBindings: [],
      ontologyBinding: { objectTypeIds: [], readPolicy: "current_user" },
      execution: {
        defaultMode: "read_only",
        allowedModes: ["read_only"],
        reviewPolicy: "none",
        auditLevel: "full",
      },
      runtime: {
        kind: "typescript_v2",
        deployment: "serverless",
        language: "typescript",
        supportsConfiguration: true,
        configurableResources: ["timeout"],
        isolated: true,
      },
      evalSuiteIds: [],
      tags: ["reference", "rag", "read-only"],
      updatedAt: PLATFORM_MARKETPLACE_UPDATED_AT,
    },
    versionMode: "stable",
    includeSourceCode: true,
    artifact: {
      metadata: {
        formatVersion: 1,
        artifactRef: "package://reference-function-rag/main.js",
        sha256: artifactSha256,
        sourceDigest,
        sizeBytes: bytes.length,
        mediaType: "application/vnd.foundry.code-build.v1+json+gzip",
        files: 1,
        compiledFiles: 1,
        entrypoints: ["main.js"],
        languages: ["javascript"],
        publishedAt: PLATFORM_MARKETPLACE_UPDATED_AT,
      },
      contentBase64: bytes.toString("base64"),
    },
  };
}

function sha256(value: string | Buffer): string {
  return createHash("sha256").update(value).digest("hex");
}

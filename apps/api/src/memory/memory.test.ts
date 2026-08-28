import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { existsSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import { createMemoryPlatformPersistence } from "../core/persistence/platform_persistence_memory.test_support.js";
import type { PlatformPersistenceService } from "../core/persistence/platform_persistence_service.js";
import { PlatformPersistenceConflictError } from "../core/persistence/platform_persistence_helpers.js";
import { createPlatformProjectionWorkerService } from "../core/persistence/platform_projection_workers.js";
import type { PlatformVectorStoreService } from "../platform/vector-store/platform_vector_store.js";
import { defaultAipControlSettings } from "../aip_control/aip_control.js";
import { createPlatformModelResourceRegistryService } from "../platform/model-resources/platform_model_resource_registry.js";
import {
  createMemoryProposal,
  createLongTurnMemoryIngestProjectionWorker,
  ensureMemorySeeds,
  getMemorySkill,
  getLongTurnMemoryIngestJobMetrics,
  getMemoryProposal,
  getMemorySnapshot,
  hasLongTurnMemorySourceUri,
  ingestLongTurnMemory,
  deleteLongTurnMemoryDataset,
  listLongTurnMemory,
  listMemoryProposals,
  listMemorySkills,
  getLongTurnMemoryIngestJob,
  listLongTurnMemoryIngestJobs,
  readLongTurnMemoryDataset,
  replayLongTurnMemoryIngestJob,
  runQueuedLongTurnMemoryIngestJobs,
  searchLongTurnMemory,
  searchMemory,
  startLongTurnMemoryIngestJob
} from "./memory.js";

let appRoot = "";
let persistence: PlatformPersistenceService;
let embeddingServer: Server | undefined;
let previousEmbeddingEnv: Record<string, string | undefined>;
let previousFetch: typeof globalThis.fetch;
const EMBEDDING_ENV_KEYS = [
  "LONG_TURN_MEMORY_EMBEDDING_ENDPOINT",
  "AIP_EMBEDDING_API_BASE",
  "AIP_EMBEDDING_API_PATH",
  "AIP_EMBEDDING_MODEL",
  "AIP_EMBEDDING_MODEL_ID",
  "AIP_EMBEDDING_PROVIDER",
  "ALLOW_LEGACY_EMBEDDING_ENV_FALLBACK"
];

describe("platform memory persistence", () => {
  beforeEach(async () => {
    appRoot = await mkdtemp(join(tmpdir(), "foundry-platform-memory-"));
    persistence = createMemoryPlatformPersistence();
    previousEmbeddingEnv = Object.fromEntries(EMBEDDING_ENV_KEYS.map((key) => [key, process.env[key]]));
    for (const key of EMBEDDING_ENV_KEYS) delete process.env[key];
    previousFetch = globalThis.fetch;
  });

  afterEach(async () => {
    if (embeddingServer) {
      await new Promise<void>((resolve) => embeddingServer?.close(() => resolve()));
      embeddingServer = undefined;
    }
    if (appRoot) await rm(appRoot, { recursive: true, force: true });
    appRoot = "";
    for (const key of EMBEDDING_ENV_KEYS) {
      const value = previousEmbeddingEnv[key];
      if (value === undefined) {
        delete process.env[key];
      } else {
        process.env[key] = value;
      }
    }
    globalThis.fetch = previousFetch;
  });

  it("requires PostgreSQL persistence for pinned memory and proposals", async () => {
    await assert.rejects(
      () => getMemorySnapshot(appRoot),
      /PostgreSQL persistence is required for platform memory/
    );
    await assert.rejects(
      () => createMemoryProposal(appRoot, {
        scope: "runtime",
        title: "Runtime rule",
        content: "Use verified sessions."
      }),
      /PostgreSQL persistence is required for platform memory/
    );
  });

  it("seeds pinned memory and persists proposals through PostgreSQL persistence", async () => {
    await ensureMemorySeeds(appRoot, [{
      scope: "runtime",
      title: "Verified session identity",
      content: "Only verified session identity should be trusted.",
      tags: ["identity"]
    }], [{
      name: "runtime-session",
      content: [
        "title: Runtime Session",
        "tags: [identity, runtime]",
        "",
        "## When To Use",
        "Use this skill when checking verified session behavior."
      ].join("\n")
    }], {}, persistence);

    const proposalResponse = await createMemoryProposal(appRoot, {
      scope: "runtime",
      title: "PostgreSQL memory",
      content: "Store memory proposals in PostgreSQL persistence.",
      tags: ["postgres"]
    }, {}, persistence);

    const snapshot = await getMemorySnapshot(appRoot, {}, persistence);
    assert.equal(snapshot.store.entries.some((entry) => entry.title === "Verified session identity"), true);
    assert.equal(snapshot.proposals.draft, 1);
    assert.equal(snapshot.skills.some((skill) => skill.name === "runtime-session"), true);

    const proposal = await getMemoryProposal(appRoot, proposalResponse.proposal.proposalId, {}, persistence);
    assert.equal(proposal.proposedEntry.title, "PostgreSQL memory");
    const skill = await getMemorySkill(appRoot, "runtime-session", {}, persistence);
    assert.equal(skill.title, "Runtime Session");
    assert.equal(skill.path, "platform://default/memory/skill/runtime-session");
    assert.equal(existsSync(join(appRoot, ".platform", "memory", "skills")), false);

    const search = await searchMemory(appRoot, "postgres", {}, persistence);
    assert.equal(search.results.some((result) => result.kind === "proposal"), true);
  });

  it("isolates pinned memory, skills, and proposals by tenant", async () => {
    const tenantA = { organizationId: "org-a", spaceId: "space-a" };
    const tenantB = { organizationId: "org-b", spaceId: "space-b" };
    await ensureMemorySeeds(appRoot, [{
      scope: "runtime",
      title: "Tenant A rule",
      content: "Only tenant A can read this rule.",
      tags: []
    }], [{
      name: "shared-skill",
      content: "title: Tenant A Skill\n\n## When To Use\nUse only in tenant A."
    }], {}, persistence, tenantA);
    await ensureMemorySeeds(appRoot, [{
      scope: "runtime",
      title: "Tenant B rule",
      content: "Only tenant B can read this rule.",
      tags: []
    }], [{
      name: "shared-skill",
      content: "title: Tenant B Skill\n\n## When To Use\nUse only in tenant B."
    }], {}, persistence, tenantB);

    const proposalA = await createMemoryProposal(appRoot, {
      scope: "runtime",
      title: "Tenant A proposal",
      content: "Proposal scoped to tenant A."
    }, {}, persistence, tenantA);
    await createMemoryProposal(appRoot, {
      scope: "runtime",
      title: "Tenant B proposal",
      content: "Proposal scoped to tenant B."
    }, {}, persistence, tenantB);

    const [snapshotA, snapshotB] = await Promise.all([
      getMemorySnapshot(appRoot, {}, persistence, tenantA),
      getMemorySnapshot(appRoot, {}, persistence, tenantB)
    ]);
    assert.equal(snapshotA.store.entries.some((entry) => entry.title === "Tenant A rule"), true);
    assert.equal(snapshotA.store.entries.some((entry) => entry.title === "Tenant B rule"), false);
    assert.equal(snapshotB.store.entries.some((entry) => entry.title === "Tenant B rule"), true);
    assert.equal(snapshotB.store.entries.some((entry) => entry.title === "Tenant A rule"), false);
    assert.equal(snapshotA.skills.find((skill) => skill.name === "shared-skill")?.title, "Tenant A Skill");
    assert.equal(snapshotB.skills.find((skill) => skill.name === "shared-skill")?.title, "Tenant B Skill");
    assert.equal(snapshotA.proposals.draft, 1);
    assert.equal(snapshotB.proposals.draft, 1);
    await assert.rejects(
      getMemoryProposal(appRoot, proposalA.proposal.proposalId, {}, persistence, tenantB),
      /memory proposal not found/
    );
  });

  it("lists memory skills beyond the persistence page size", async () => {
    await ensureMemorySeeds(
      appRoot,
      [],
      Array.from({ length: 620 }, (_, index) => {
        const name = `runtime-skill-${String(index).padStart(3, "0")}`;
        return {
          name,
          content: [
            `title: Runtime Skill ${index}`,
            "tags: [runtime, paging]",
            "",
            "## When To Use",
            `Use ${name} to verify paged memory skill listing.`
          ].join("\n")
        };
      }),
      {},
      persistence
    );

    const skills = await listMemorySkills(appRoot, {}, persistence);
    assert.equal(skills.length, 620);
    assert.equal(skills[0]?.name, "runtime-skill-000");
    assert.equal(skills.at(-1)?.name, "runtime-skill-619");
  });

  it("fails closed when the memory skill cursor does not advance", async () => {
    const memory = persistence.memory;
    assert.ok(memory);
    const repeatedCursor = { name: "skill-stalled" };
    memory.listSkillsPage = async () => ({
      skills: [],
      nextCursor: repeatedCursor
    });

    await assert.rejects(
      listMemorySkills(appRoot, {}, persistence),
      /memory skill pagination cursor did not advance/
    );
  });

  it("fails closed when a complete memory skill scan exceeds its safety budget", async () => {
    const memory = persistence.memory;
    assert.ok(memory);
    const skills = Array.from({ length: 5_001 }, (_, index) => ({
      name: `bounded-skill-${String(index).padStart(4, "0")}`,
      title: `Bounded skill ${index}`,
      summary: "Safety budget fixture",
      tags: [],
      path: `platform://memory/skill/${index}`,
      bytes: 1,
      updatedAt: "2026-07-23T00:00:00.000Z",
      content: "x"
    }));
    memory.listSkillsPage = async (_namespace, options = {}) => {
      const start = options.cursor
        ? skills.findIndex((skill) => skill.name === options.cursor?.name) + 1
        : 0;
      const page = skills.slice(start, start + (options.limit ?? 500));
      const next = start + page.length < skills.length ? page.at(-1) : undefined;
      return {
        skills: page,
        ...(next ? { nextCursor: { name: next.name } } : {})
      };
    };

    await assert.rejects(
      listMemorySkills(appRoot, {}, persistence),
      /memory skill full scan exceeds the 5000-record safety limit/
    );
  });

  it("counts memory proposals beyond the persistence page size in snapshots", async () => {
    let oldestProposalId = "";
    for (let index = 0; index < 620; index += 1) {
      const proposal = await createMemoryProposal(appRoot, {
        scope: "runtime",
        title: `Paged proposal ${index}`,
        content: `Proposal ${index} verifies memory proposal paging.`
      }, {}, persistence);
      oldestProposalId ||= proposal.proposal.proposalId;
    }

    const snapshot = await getMemorySnapshot(appRoot, {}, persistence);
    const proposals = await listMemoryProposals(appRoot, 620, {}, persistence);
    const search = await searchMemory(appRoot, "Paged proposal 0", {}, persistence);

    assert.equal(snapshot.proposals.draft, 620);
    assert.equal(snapshot.proposals.approved, 0);
    assert.equal(snapshot.proposals.rejected, 0);
    assert.equal(proposals.length, 620);
    assert.equal(search.results.some((result) => result.kind === "proposal" && result.id === oldestProposalId), true);
  });

  it("fails closed when the memory proposal cursor does not advance", async () => {
    const memory = persistence.memory;
    assert.ok(memory);
    const repeatedCursor = {
      createdAt: "2026-07-22T00:00:00.000Z",
      proposalId: "proposal-stalled"
    };
    memory.listProposalsPage = async () => ({
      proposals: [],
      nextCursor: repeatedCursor
    });

    await assert.rejects(
      listMemoryProposals(appRoot, 100, {}, persistence),
      /memory proposal pagination cursor did not advance/
    );
  });

  it("fails closed when an exact proposal snapshot exceeds its safety budget", async () => {
    const memory = persistence.memory;
    assert.ok(memory);
    const proposals = Array.from({ length: 5_001 }, (_, index) => ({
      proposalId: `00000000-0000-4000-8000-${String(index).padStart(12, "0")}`,
      createdAt: new Date(Date.UTC(2026, 6, 23, 0, 0, index)).toISOString(),
      updatedAt: "2026-07-23T00:00:00.000Z",
      status: "draft" as const,
      proposedEntry: {
        scope: "runtime",
        title: `Bounded proposal ${index}`,
        content: "Safety budget fixture",
        tags: [],
        source: { type: "operator" as const }
      },
      rationale: "Safety budget fixture",
      approvalRequired: true as const
    })).sort((left, right) =>
      right.createdAt.localeCompare(left.createdAt) || right.proposalId.localeCompare(left.proposalId)
    );
    memory.listProposalsPage = async (_namespace, options = {}) => {
      const start = options.cursor
        ? proposals.findIndex((proposal) =>
            proposal.createdAt === options.cursor?.createdAt
            && proposal.proposalId === options.cursor?.proposalId
          ) + 1
        : 0;
      const page = proposals.slice(start, start + (options.limit ?? 500));
      const next = start + page.length < proposals.length ? page.at(-1) : undefined;
      return {
        proposals: page,
        ...(next ? {
          nextCursor: {
            createdAt: next.createdAt,
            proposalId: next.proposalId
          }
        } : {})
      };
    };

    await assert.rejects(
      getMemorySnapshot(appRoot, {}, persistence),
      /memory proposal full scan exceeds the 5000-record safety limit/
    );
  });

  it("fails closed when the long-turn ingest job cursor does not advance", async () => {
    const memory = persistence.memory;
    assert.ok(memory);
    const repeatedCursor = {
      updatedAt: "2026-07-22T00:00:00.000Z",
      jobId: "job-stalled"
    };
    memory.listLongTurnIngestJobsPage = async () => ({
      jobs: [],
      nextCursor: repeatedCursor
    });

    await assert.rejects(
      listLongTurnMemoryIngestJobs({}, persistence, {
        organizationId: "org-a",
        spaceId: "space-a",
        projectId: "project-a",
        resourceId: "resource-a",
        resourceType: "long-turn-memory"
      }),
      /long-turn memory ingest job pagination cursor did not advance/
    );
  });

  it("ingests long-turn document chunks and searches them as memory", async () => {
    const embeddingEndpoint = await startEmbeddingEndpoint();
    process.env.LONG_TURN_MEMORY_EMBEDDING_ENDPOINT = embeddingEndpoint;
    process.env.ALLOW_LEGACY_EMBEDDING_ENV_FALLBACK = "true";
    const vectorStore = fakeVectorStore();

    const ingest = await ingestLongTurnMemory(appRoot, {
      datasetId: "supplier-quality-long-turn",
      organizationId: "org-a",
      spaceId: "space-a",
      projectId: "project-a",
      resourceId: "resource-a",
      resourceType: "long-turn-memory",
      documents: [{
        documentId: "supplier-audit",
        title: "Supplier audit notes",
        text: [
          "The supplier audit found repeated torque drift in actuator assembly.",
          "The corrective action asks manufacturing engineering to update calibration checks.",
          "Long running customer conversations should keep the torque drift finding available.",
          "Operators also noted that warranty triage loses context when the conversation passes ten turns.",
          "The long-turn memory dataset should retrieve calibration evidence after the immediate chat window has moved on.",
          "A later follow-up asks whether the supplier promised a new gauge repeatability study."
        ].join("\n\n"),
        tags: ["supplier", "quality"]
      }],
      chunkChars: 120,
      overlapChars: 20,
      embed: true,
      embeddingEndpoint,
      embeddingModel: "siglip2-test",
      embeddingModelId: "model-resource:siglip2-test",
      embeddingProvider: "local"
    }, {}, persistence, vectorStore);

    assert.equal(ingest.datasetId, "supplier-quality-long-turn");
    assert.equal(ingest.documents, 1);
    assert.equal(ingest.chunks > 1, true);
    assert.equal(ingest.embedded, ingest.chunks);
    assert.equal(ingest.vectorStore?.status, "indexed");
    assert.equal(ingest.vectorStore?.upserted, ingest.chunks);
    assert.equal(ingest.chunksPreview[0]?.embedding?.dim, 3);
    assert.equal(ingest.chunksPreview[0]?.embedding?.endpointSource, "request");
    assert.equal(ingest.chunksPreview[0]?.embedding?.model, "siglip2-test");
    assert.equal(ingest.chunksPreview[0]?.embedding?.modelId, "model-resource:siglip2-test");
    assert.equal(ingest.chunksPreview[0]?.embedding?.provider, "local");
    assert.equal(ingest.chunksPreview[0]?.projectId, "project-a");

    const projectScope = {
      organizationId: "org-a",
      spaceId: "space-a",
      projectId: "project-a",
      resourceId: "resource-a",
      resourceType: "long-turn-memory"
    };
    const index = await listLongTurnMemory(appRoot, {}, persistence, projectScope);
    assert.equal(index.datasets[0]?.datasetId, "supplier-quality-long-turn");
    assert.equal(index.datasets[0]?.documents, 1);
    assert.equal(index.datasets[0]?.embedded, ingest.chunks);
    const fullDataset = await readLongTurnMemoryDataset(
      appRoot,
      "supplier-quality-long-turn",
      {},
      persistence,
      projectScope
    );
    assert.equal(fullDataset.chunks.length, ingest.chunks);
    assert.deepEqual(
      fullDataset.chunks.map((chunk) => chunk.chunkIndex),
      [...fullDataset.chunks.map((chunk) => chunk.chunkIndex)].sort((left, right) => left - right)
    );
    const snapshot = await getMemorySnapshot(appRoot, {}, persistence);
    assert.equal(snapshot.frozenSnapshot.includes("torque drift"), false);

    const search = await searchLongTurnMemory(appRoot, "torque drift", "supplier-quality-long-turn", 5, {}, persistence, vectorStore, undefined, projectScope);
    assert.equal(search.retrieval, "vector");
    assert.equal(search.results.length > 0, true);
    assert.equal(search.results[0]?.datasetId, "supplier-quality-long-turn");
    assert.match(search.results[0]?.text ?? "", /torque|drift/i);

    const otherProject = await searchLongTurnMemory(appRoot, "torque drift", "supplier-quality-long-turn", 5, {}, persistence, vectorStore, undefined, {
      organizationId: "org-a",
      spaceId: "space-a",
      projectId: "project-b",
      resourceId: "resource-a",
      resourceType: "long-turn-memory"
    });
    assert.equal(otherProject.retrieval, "vector");
    assert.equal(otherProject.embedding?.status, "embedded");
    assert.equal(otherProject.results.length, 0);
    const otherProjectFullDataset = await readLongTurnMemoryDataset(
      appRoot,
      "supplier-quality-long-turn",
      {},
      persistence,
      {
        organizationId: "org-a",
        spaceId: "space-a",
        projectId: "project-b",
        resourceId: "resource-a",
        resourceType: "long-turn-memory"
      }
    );
    assert.equal(otherProjectFullDataset.chunks.length, 0);
  });

  it("deletes long-turn dataset entries and scoped vector records", async () => {
    const embeddingEndpoint = await startEmbeddingEndpoint();
    process.env.LONG_TURN_MEMORY_EMBEDDING_ENDPOINT = embeddingEndpoint;
    process.env.ALLOW_LEGACY_EMBEDDING_ENV_FALLBACK = "true";
    const deleteRequests: Array<Parameters<NonNullable<PlatformVectorStoreService["delete"]>>[0]> = [];
    const vectorStore = fakeVectorStore({ deleteRequests });
    const projectScope = {
      organizationId: "org-delete",
      spaceId: "space-delete",
      projectId: "project-delete",
      resourceId: "agent-delete",
      resourceType: "runtime-agent",
      indexId: "platform_long_turn_memory"
    };

    await ingestLongTurnMemory(appRoot, {
      datasetId: "customs-declaration-delete",
      ...projectScope,
      documents: [{
        documentId: "customs-alpha",
        title: "Customs alpha",
        text: "Alpha customs declaration comparison evidence for a deleted dataset.",
        tags: ["customs", "alpha"]
      }],
      chunkChars: 600,
      overlapChars: 0,
      embed: true,
      embeddingEndpoint
    }, {}, persistence, vectorStore);

    await ingestLongTurnMemory(appRoot, {
      datasetId: "customs-declaration-keep",
      ...projectScope,
      documents: [{
        documentId: "customs-beta",
        title: "Customs beta",
        text: "Beta customs declaration comparison evidence that should remain searchable.",
        tags: ["customs", "beta"]
      }],
      chunkChars: 600,
      overlapChars: 0,
      embed: true,
      embeddingEndpoint
    }, {}, persistence, vectorStore);

    const deleted = await deleteLongTurnMemoryDataset(
      appRoot,
      "customs-declaration-delete",
      {},
      persistence,
      vectorStore,
      projectScope
    );

    assert.equal(deleted.kind, "long_turn_memory_delete");
    assert.equal(deleted.entriesDeleted, 1);
    assert.equal(deleted.chunksDeleted, 1);
    assert.equal(deleted.vectorStore?.status, "deleted");
    assert.equal(deleted.vectorStore?.deleted, 1);
    assert.equal(deleteRequests.length, 1);
    assert.equal(deleteRequests[0]?.datasetId, "customs-declaration-delete");
    assert.equal(deleteRequests[0]?.projectId, "project-delete");
    assert.equal(deleteRequests[0]?.resourceId, "agent-delete");
    assert.equal(deleteRequests[0]?.indexId, "platform_long_turn_memory");

    const index = await listLongTurnMemory(appRoot, {}, persistence, projectScope);
    assert.equal(index.datasets.some((dataset) => dataset.datasetId === "customs-declaration-delete"), false);
    assert.equal(index.datasets.some((dataset) => dataset.datasetId === "customs-declaration-keep"), true);

    const deletedSearch = await searchLongTurnMemory(
      appRoot,
      "Alpha customs",
      "customs-declaration-delete",
      5,
      {},
      persistence,
      vectorStore,
      undefined,
      projectScope
    );
    assert.equal(deletedSearch.results.length, 0);

    const keptSearch = await searchLongTurnMemory(
      appRoot,
      "Beta customs",
      "customs-declaration-keep",
      5,
      {},
      persistence,
      vectorStore,
      undefined,
      projectScope
    );
    assert.equal(keptSearch.results.length, 1);
  });

  it("passes long-turn vector collection through ingest, search, and delete", async () => {
    const embeddingEndpoint = await startEmbeddingEndpoint();
    process.env.LONG_TURN_MEMORY_EMBEDDING_ENDPOINT = embeddingEndpoint;
    process.env.ALLOW_LEGACY_EMBEDDING_ENV_FALLBACK = "true";
    const upsertRequests: Array<Parameters<PlatformVectorStoreService["upsert"]>[0]> = [];
    const searchRequests: Array<Parameters<PlatformVectorStoreService["search"]>[0]> = [];
    const deleteRequests: Array<Parameters<NonNullable<PlatformVectorStoreService["delete"]>>[0]> = [];
    const vectorStore = fakeVectorStore({ upsertRequests, searchRequests, deleteRequests });
    const projectScope = {
      organizationId: "org-vector-namespace",
      spaceId: "space-vector-namespace",
      projectId: "project-vector-namespace",
      resourceId: "agent-session:agent-one:session-one",
      resourceType: "runtime-agent-session",
      indexId: "platform_long_turn_memory"
    };

    const ingest = await ingestLongTurnMemory(appRoot, {
      datasetId: "agent-session:project-vector-namespace:agent-one:session-one",
      collectionName: "agent_ephemeral_kb",
      vectorNamespace: "agent_ephemeral_kb",
      ...projectScope,
      documents: [{
        documentId: "invoice-one",
        title: "Invoice one",
        text: "Session invoice evidence says the declared customs value is 1200 USD.",
        tags: ["invoice"]
      }],
      chunkChars: 600,
      overlapChars: 0,
      embed: true,
      embeddingEndpoint
    }, {}, persistence, vectorStore);

    assert.equal(ingest.vectorStore?.collectionName, "agent_ephemeral_kb");
    assert.equal(upsertRequests.length, 1);
    assert.equal(upsertRequests[0]?.collectionName, "agent_ephemeral_kb");

    const search = await searchLongTurnMemory(
      appRoot,
      "declared customs value",
      "agent-session:project-vector-namespace:agent-one:session-one",
      5,
      {},
      persistence,
      vectorStore,
      undefined,
      projectScope,
      { collectionName: "agent_ephemeral_kb" }
    );
    assert.equal(search.retrieval, "vector");
    assert.equal(search.results.length, 1);
    assert.equal(searchRequests.length, 1);
    assert.equal(searchRequests[0]?.collectionName, "agent_ephemeral_kb");

    const deleted = await deleteLongTurnMemoryDataset(
      appRoot,
      "agent-session:project-vector-namespace:agent-one:session-one",
      {},
      persistence,
      vectorStore,
      projectScope,
      { vectorNamespace: "agent_ephemeral_kb" }
    );

    assert.equal(deleted.vectorStore?.collectionName, "agent_ephemeral_kb");
    assert.equal(deleteRequests.length, 1);
    assert.equal(deleteRequests[0]?.collectionName, "agent_ephemeral_kb");
  });

  it("preserves video frame contact sheets as searchable source URIs", async () => {
    const embeddingEndpoint = await startEmbeddingEndpoint();
    process.env.LONG_TURN_MEMORY_EMBEDDING_ENDPOINT = embeddingEndpoint;
    process.env.ALLOW_LEGACY_EMBEDDING_ENV_FALLBACK = "true";
    const vectorStore = fakeVectorStore();
    const projectScope = {
      organizationId: "org-video",
      spaceId: "space-video",
      projectId: "project-video",
      resourceId: "resource-video",
      resourceType: "long-turn-memory",
      indexId: "platform_long_turn_memory"
    };

    const ingest = await ingestLongTurnMemory(appRoot, {
      datasetId: "video-frame-groups",
      ...projectScope,
      documents: [{
        documentId: "video-frame-groups:0000-0009",
        title: "Video frame group 00:00-00:09",
        text: [
          "Video frame group 00:00-00:09.",
          "Frame coverage: 10 one-second frames.",
          "Contact sheet: movie/howtoaddlongturnmemory_frame_sheets/howtoaddlongturnmemory_group_000_0000-0009s.jpg.",
          "The group describes the generated workflow summary."
        ].join("\n"),
        tags: ["video", "frame-group"]
      }],
      chunkChars: 600,
      overlapChars: 0,
      embed: true,
      embeddingEndpoint
    }, {}, persistence, vectorStore);

    assert.equal(
      ingest.chunksPreview[0]?.sourceUri,
      "movie/howtoaddlongturnmemory_frame_sheets/howtoaddlongturnmemory_group_000_0000-0009s.jpg"
    );
    assert.equal(await hasLongTurnMemorySourceUri(
      appRoot,
      "movie/howtoaddlongturnmemory_frame_sheets/howtoaddlongturnmemory_group_000_0000-0009s.jpg",
      {},
      persistence,
      projectScope
    ), true);
    assert.equal(await hasLongTurnMemorySourceUri(
      appRoot,
      "movie/howtoaddlongturnmemory_frame_sheets/howtoaddlongturnmemory_group_000_0000-0009s.jpg",
      {},
      persistence,
      { ...projectScope, organizationId: "org-other" }
    ), false);

    const search = await searchLongTurnMemory(appRoot, "generated workflow summary", "video-frame-groups", 5, {}, persistence, vectorStore, undefined, projectScope);
    assert.equal(search.retrieval, "vector");
    assert.equal(
      search.results[0]?.sourceUri,
      "movie/howtoaddlongturnmemory_frame_sheets/howtoaddlongturnmemory_group_000_0000-0009s.jpg"
    );
  });

  it("replaces existing long-turn chunks when reingesting the same scoped document", async () => {
    const embeddingEndpoint = await startEmbeddingEndpoint();
    process.env.LONG_TURN_MEMORY_EMBEDDING_ENDPOINT = embeddingEndpoint;
    process.env.ALLOW_LEGACY_EMBEDDING_ENV_FALLBACK = "true";
    const vectorStore = fakeVectorStore();
    const projectScope = {
      organizationId: "org-reindex",
      spaceId: "space-reindex",
      projectId: "project-reindex",
      resourceId: "resource-reindex",
      resourceType: "long-turn-memory"
    };
    const baseRequest = {
      datasetId: "data-connection-frame-groups",
      ...projectScope,
      documents: [{
        documentId: "data-connection-frame-groups:0530-0539",
        title: "Data Connection frame group 08:50-08:59",
        text: "S3 source page lists dc_demo_inventory and an empty Sync pane.",
        tags: ["data-connection", "source-page"]
      }],
      chunkChars: 600,
      overlapChars: 0,
      embed: true,
      embeddingEndpoint
    };

    await ingestLongTurnMemory(appRoot, baseRequest, {}, persistence, vectorStore);
    await ingestLongTurnMemory(appRoot, {
      ...baseRequest,
      documents: [{
        ...baseRequest.documents[0],
        text: "S3 source page lists plant_downtime_new.csv and plant_downtime_streaming.csv before Create a Sync."
      }]
    }, {}, persistence, vectorStore);

    const index = await listLongTurnMemory(appRoot, {}, persistence, projectScope);
    assert.equal(index.datasets[0]?.chunks, 1);

    const search = await searchLongTurnMemory(
      appRoot,
      "plant_downtime_new.csv Create a Sync",
      "data-connection-frame-groups",
      5,
      {},
      persistence,
      vectorStore,
      undefined,
      projectScope
    );
    assert.equal(search.retrieval, "vector");
    assert.equal(search.results.length, 1);
    assert.match(search.results[0]?.text ?? "", /plant_downtime_new\.csv/);
    assert.equal(search.results[0]?.text.includes("dc_demo_inventory"), false);
  });

  it("boosts exact long-turn UI terms into vector search results", async () => {
    const embeddingEndpoint = await startEmbeddingEndpoint();
    process.env.LONG_TURN_MEMORY_EMBEDDING_ENDPOINT = embeddingEndpoint;
    process.env.ALLOW_LEGACY_EMBEDDING_ENV_FALLBACK = "true";
    const vectorStore = fakeVectorStore();
    const projectScope = {
      organizationId: "org-chart",
      spaceId: "space-chart",
      projectId: "project-chart",
      indexId: "platform_long_turn_memory"
    };

    await ingestLongTurnMemory(appRoot, {
      datasetId: "contour-frame-groups",
      ...projectScope,
      documents: [
        {
          documentId: "contour-frame-groups:1490-1499",
          title: "Contour frame group 24:50-24:59",
          text: "The filter board opens a Plant parameter value candidate menu for downstream filtering.",
          tags: ["contour", "filter-parameter-value"]
        },
        {
          documentId: "contour-frame-groups:1840-1849",
          title: "Configure Chart Y-axis Series 1 row count",
          text: "The Chart configuration opens the Y-Axis Series 1 menu with Row count selected after avg_purity is chosen for the X-axis.",
          tags: ["contour", "chart-y-axis", "series-1", "row-count", "avg_purity"]
        }
      ],
      chunkChars: 600,
      overlapChars: 0,
      embed: true,
      embeddingEndpoint
    }, {}, persistence, vectorStore);

    const search = await searchLongTurnMemory(
      appRoot,
      "Y-Axis Series 1 Row count avg_purity Chart configuration",
      "contour-frame-groups",
      1,
      {},
      persistence,
      vectorStore,
      undefined,
      projectScope
    );

    assert.equal(search.retrieval, "vector");
    assert.equal(search.results[0]?.documentId, "contour-frame-groups:1840-1849");
    assert.match(search.results[0]?.text ?? "", /Y-Axis Series 1/);
  });

  it("keeps required long-turn tags when documents provide many generated tags", async () => {
    const embeddingEndpoint = await startEmbeddingEndpoint();
    process.env.LONG_TURN_MEMORY_EMBEDDING_ENDPOINT = embeddingEndpoint;
    process.env.ALLOW_LEGACY_EMBEDDING_ENV_FALLBACK = "true";
    const vectorStore = fakeVectorStore();
    const projectScope = {
      organizationId: "org-many-tags",
      spaceId: "space-many-tags",
      projectId: "project-many-tags",
      indexId: "platform_long_turn_memory"
    };

    await ingestLongTurnMemory(appRoot, {
      datasetId: "data-connection-frame-groups",
      ...projectScope,
      documents: [{
        documentId: "data-connection-frame-groups:0750-0759",
        title: "Data Connection frame group 12:30-12:39",
        text: "PostgreSQL Source Setup shows hostname, database name, username/password, SSL mode, and JDBC properties.",
        tags: [
          "video",
          "frame-group",
          "semantic-slice",
          "data-connection",
          "postgresql",
          "name-and-project",
          "source-setup",
          "hostname",
          "database-name",
          "username-password",
          "ssl-mode",
          "jdbc-properties",
          "previewing-source"
        ]
      }],
      chunkChars: 600,
      overlapChars: 0,
      embed: true,
      embeddingEndpoint
    }, {}, persistence, vectorStore);

    const index = await listLongTurnMemory(appRoot, {}, persistence, projectScope);
    assert.equal(index.datasets.some((dataset) => dataset.datasetId === "data-connection-frame-groups"), true);

    const search = await searchLongTurnMemory(
      appRoot,
      "PostgreSQL Source Setup hostname database-name ssl-mode jdbc-properties",
      "data-connection-frame-groups",
      1,
      {},
      persistence,
      vectorStore,
      undefined,
      projectScope
    );

    assert.equal(search.retrieval, "vector");
    assert.equal(search.results[0]?.documentId, "data-connection-frame-groups:0750-0759");
    assert.equal(search.results[0]?.tags.includes("data-connection-frame-groups"), true);
    assert.equal(search.results[0]?.tags.includes("postgresql"), true);
    assert.equal(search.results[0]?.tags.includes("source-setup"), true);
  });

  it("uses a direct HTTP client for long-turn embedding endpoints", async () => {
    const embeddingEndpoint = await startEmbeddingEndpoint();
    globalThis.fetch = async () => {
      throw new Error("global fetch should not be used for long-turn embeddings");
    };

    const ingest = await ingestLongTurnMemory(appRoot, {
      datasetId: "direct-http-long-turn",
      organizationId: "org-proxy",
      spaceId: "space-proxy",
      projectId: "project-proxy",
      documents: [{
        documentId: "direct-http-doc",
        title: "Direct HTTP embedding document",
        text: "Embedding requests to the configured model endpoint should bypass global fetch proxy behavior."
      }],
      chunkChars: 300,
      overlapChars: 0,
      embed: true,
      embeddingEndpoint
    }, {}, persistence);

    assert.equal(ingest.embedded, 1);
    assert.equal(ingest.chunksPreview[0]?.embedding?.dim, 3);
  });

  it("does not use legacy embedding environment variables unless explicitly enabled", async () => {
    const embeddingEndpoint = await startEmbeddingEndpoint();
    process.env.LONG_TURN_MEMORY_EMBEDDING_ENDPOINT = embeddingEndpoint;
    const projectScope = {
      organizationId: "org-strict-env",
      spaceId: "space-strict-env",
      projectId: "project-strict-env",
      resourceId: "resource-strict-env",
      resourceType: "long-turn-memory"
    };

    const strict = await ingestLongTurnMemory(appRoot, {
      datasetId: "strict-env-dataset",
      ...projectScope,
      documents: [{
        documentId: "strict-env-doc",
        title: "Strict env document",
        text: "This document should not embed through legacy environment fallback."
      }],
      chunkChars: 300,
      overlapChars: 0,
      embed: true
    }, {}, persistence, fakeVectorStore());

    assert.equal(strict.embedded, 0);
    assert.equal(strict.vectorStore?.status, "not_configured");
    assert.equal(strict.chunksPreview[0]?.embedding?.status, "not_requested");

    process.env.ALLOW_LEGACY_EMBEDDING_ENV_FALLBACK = "true";
    const legacy = await ingestLongTurnMemory(appRoot, {
      datasetId: "legacy-env-dataset",
      ...projectScope,
      documents: [{
        documentId: "legacy-env-doc",
        title: "Legacy env document",
        text: "This document embeds only after the legacy fallback is explicitly enabled."
      }],
      chunkChars: 300,
      overlapChars: 0,
      embed: true
    }, {}, persistence, fakeVectorStore());

    assert.equal(legacy.embedded, 1);
    assert.equal(legacy.chunksPreview[0]?.embedding?.endpointSource, "long_turn_env");
  });

  it("retries transient vector search failures before falling back to keyword", async () => {
    const embeddingEndpoint = await startEmbeddingEndpoint();
    process.env.LONG_TURN_MEMORY_EMBEDDING_ENDPOINT = embeddingEndpoint;
    process.env.ALLOW_LEGACY_EMBEDDING_ENV_FALLBACK = "true";
    const vectorStore = fakeVectorStore({ failSearches: 1 });
    const projectScope = {
      organizationId: "org-retry",
      spaceId: "space-retry",
      projectId: "project-retry",
      resourceId: "resource-retry",
      resourceType: "long-turn-memory"
    };

    await ingestLongTurnMemory(appRoot, {
      datasetId: "retry-long-turn",
      ...projectScope,
      documents: [{
        documentId: "retry-doc",
        title: "Retry vector document",
        text: "The vector search should recover after one transient Milvus failure.",
        tags: ["retry", "vector"]
      }],
      chunkChars: 400,
      overlapChars: 0,
      embed: true,
      embeddingEndpoint
    }, {}, persistence, vectorStore);

    const search = await searchLongTurnMemory(appRoot, "transient Milvus failure", "retry-long-turn", 5, {}, persistence, vectorStore, undefined, projectScope);
    assert.equal(search.retrieval, "vector");
    assert.equal(search.results.length, 1);
    assert.match(search.results[0]?.text ?? "", /transient Milvus failure/);
  });

  it("resolves long-turn embeddings from AIP model resources when no endpoint is supplied", async () => {
    const embeddingEndpoint = await startEmbeddingEndpoint();
    const endpointUrl = new URL(embeddingEndpoint);
    const vectorStore = fakeVectorStore();
    const modelResources = createPlatformModelResourceRegistryService({
      appRoot,
      storage: {},
      persistence,
      seedSettings: () => ({
        ...defaultAipControlSettings("memory-test"),
        defaultEmbeddingModelId: "local-memory-embedding",
        registeredModels: [
          ...defaultAipControlSettings("memory-test").registeredModels.filter((model) => model.kind !== "embedding"),
          {
            id: "local-memory-embedding",
            kind: "embedding",
            displayName: "Local Memory Embedding",
            provider: "local",
            model: "local-memory-embedding",
            status: "enabled",
            apiBase: `${endpointUrl.protocol}//${endpointUrl.host}`,
            apiPath: endpointUrl.pathname,
            requestFormat: "input_only",
            capabilities: ["embeddings"],
            contextWindow: 3,
            updatedAt: "2026-06-15T00:00:00.000Z",
            updatedBy: "memory-test"
          }
        ]
      })
    });

    const scope = {
      organizationId: "org-aip-control",
      spaceId: "space-aip-control",
      projectId: "project-aip-control",
      resourceId: "resource-aip-control",
      resourceType: "long-turn-memory"
    };
    const previousAipEndpoint = process.env.AIP_CONTROL_EMBEDDING_ENDPOINT;
    const previousLongTurnEndpoint = process.env.LONG_TURN_MEMORY_EMBEDDING_ENDPOINT;
    process.env.AIP_CONTROL_EMBEDDING_ENDPOINT = "http://127.0.0.1:1/should-not-be-used";
    process.env.LONG_TURN_MEMORY_EMBEDDING_ENDPOINT = "http://127.0.0.1:1/should-not-be-used";
    try {
      const ingest = await ingestLongTurnMemory(appRoot, {
        datasetId: "aip-control-embedding-dataset",
        ...scope,
        documents: [{
          documentId: "aip-control-doc",
          title: "AIP control embedding document",
          text: "Long-turn memory should resolve the platform default embedding model from model resources."
        }],
        chunkChars: 300,
        overlapChars: 0,
        embed: true
      }, {}, persistence, vectorStore, modelResources);

      assert.equal(ingest.embedded, 1);
      assert.equal(ingest.vectorStore?.status, "indexed");
      assert.equal(ingest.chunksPreview[0]?.embedding?.endpointSource, "aip_control");
      assert.equal(ingest.chunksPreview[0]?.embedding?.model, "local-memory-embedding");
      assert.equal(ingest.chunksPreview[0]?.embedding?.modelId, "local-memory-embedding");
      assert.equal(ingest.chunksPreview[0]?.embedding?.provider, "local");

      const search = await searchLongTurnMemory(appRoot, "platform default embedding", "aip-control-embedding-dataset", 5, {}, persistence, vectorStore, modelResources, scope);
      assert.equal(search.retrieval, "vector");
      assert.equal(search.embedding?.status, "embedded");
      assert.equal(search.embedding?.endpointSource, "aip_control");
      assert.equal(search.embedding?.model, "local-memory-embedding");
      assert.equal(search.embedding?.modelId, "local-memory-embedding");
      assert.equal(search.embedding?.provider, "local");
      assert.equal(search.results.length, 1);
    } finally {
      if (previousAipEndpoint === undefined) {
        delete process.env.AIP_CONTROL_EMBEDDING_ENDPOINT;
      } else {
        process.env.AIP_CONTROL_EMBEDDING_ENDPOINT = previousAipEndpoint;
      }
      if (previousLongTurnEndpoint === undefined) {
        delete process.env.LONG_TURN_MEMORY_EMBEDDING_ENDPOINT;
      } else {
        process.env.LONG_TURN_MEMORY_EMBEDDING_ENDPOINT = previousLongTurnEndpoint;
      }
    }
  });

  it("records long-turn ingestion jobs with project-scoped status", async () => {
    const embeddingEndpoint = await startEmbeddingEndpoint();
    const vectorStore = fakeVectorStore();
    const projectScope = {
      organizationId: "org-job",
      spaceId: "space-job",
      projectId: "project-job",
      resourceId: "resource-job",
      resourceType: "long-turn-memory"
    };

    const started = await startLongTurnMemoryIngestJob(appRoot, {
      datasetId: "job-dataset",
      ...projectScope,
      documents: [{
        documentId: "job-doc",
        title: "Job document",
        text: "Queued ingestion should record progress and complete with scoped chunks.",
        tags: ["job"]
      }],
      chunkChars: 300,
      overlapChars: 0,
      embed: true,
      embeddingEndpoint
    }, {}, persistence);

    assert.equal(started.job.status, "queued");
    const queued = (await getLongTurnMemoryIngestJob(started.job.jobId, {}, persistence, projectScope)).job;
    assert.equal(queued.status, "queued");

    const drain = await runQueuedLongTurnMemoryIngestJobs(appRoot, {}, persistence, vectorStore, undefined, projectScope, 1);
    assert.equal(drain.processed, 1);
    assert.equal(drain.completed, 1);
    const completed = drain.jobs[0];
    assert.equal(completed?.status, "completed");
    assert.equal(completed?.completedDocuments, 1);
    assert.equal(completed?.chunks, 1);
    assert.equal(completed?.vectorStore?.status, "indexed");

    const listed = await listLongTurnMemoryIngestJobs({}, persistence, projectScope);
    assert.equal(listed.jobs[0]?.jobId, started.job.jobId);
    const otherProject = await listLongTurnMemoryIngestJobs({}, persistence, {
      ...projectScope,
      projectId: "project-other"
    });
    assert.equal(otherProject.jobs.length, 0);
  });

  it("deduplicates long-turn ingestion jobs by project-scoped idempotency key", async () => {
    const projectScope = {
      organizationId: "org-idempotent",
      spaceId: "space-idempotent",
      projectId: "project-idempotent",
      resourceId: "resource-idempotent",
      resourceType: "long-turn-memory"
    };
    const request = {
      idempotencyKey: "import-batch-001",
      datasetId: "idempotent-dataset",
      ...projectScope,
      documents: [{
        documentId: "idempotent-doc",
        title: "Idempotent document",
        text: "Submitting the same ingestion key should return the original queued job."
      }]
    };

    let lockCalls = 0;
    const withAdvisoryLock = persistence.withAdvisoryLock!.bind(persistence);
    persistence.withAdvisoryLock = async (key, task, options) => {
      lockCalls += 1;
      assert.match(key, /memory-long-turn-ingest-idempotency/);
      return withAdvisoryLock(key, task, options);
    };
    const [first, duplicate] = await Promise.all([
      startLongTurnMemoryIngestJob(appRoot, request, {}, persistence),
      startLongTurnMemoryIngestJob(appRoot, request, {}, persistence)
    ]);

    assert.equal(duplicate.job.jobId, first.job.jobId);
    assert.equal(duplicate.job.idempotencyKey, "import-batch-001");
    assert.equal((await listLongTurnMemoryIngestJobs({}, persistence, projectScope)).jobs.length, 1);
    assert.equal(lockCalls, 2);
  });

  it("fails closed when cross-instance ingest idempotency locking is unavailable", async () => {
    persistence.withAdvisoryLock = undefined;
    await assert.rejects(
      startLongTurnMemoryIngestJob(appRoot, {
        idempotencyKey: "requires-lock",
        datasetId: "locked-dataset",
        organizationId: "org-lock",
        spaceId: "space-lock",
        projectId: "project-lock",
        resourceId: "resource-lock",
        resourceType: "long-turn-memory",
        documents: [{ documentId: "doc-lock", title: "Lock", text: "This request must not create a job without a cross-instance lock." }]
      }, {}, persistence),
      (error: unknown) => error instanceof Error
        && "status" in error
        && error.status === 503
        && /cross-instance idempotency lock/.test(error.message)
    );
  });

  it("claims queued long-turn ingestion jobs before execution", async () => {
    const embeddingEndpoint = await startEmbeddingEndpoint();
    const vectorStore = fakeVectorStore();
    const projectScope = {
      organizationId: "org-claim",
      spaceId: "space-claim",
      projectId: "project-claim",
      resourceId: "resource-claim",
      resourceType: "long-turn-memory"
    };
    await startLongTurnMemoryIngestJob(appRoot, {
      datasetId: "claim-dataset",
      ...projectScope,
      documents: [{
        documentId: "claim-doc",
        title: "Claim document",
        text: "Concurrent drains should not execute the same queued job twice."
      }],
      chunkChars: 300,
      overlapChars: 0,
      embed: true,
      embeddingEndpoint
    }, {}, persistence);

    const [first, second] = await Promise.all([
      runQueuedLongTurnMemoryIngestJobs(appRoot, {}, persistence, vectorStore, undefined, projectScope, 1, { workerId: "worker-a" }),
      runQueuedLongTurnMemoryIngestJobs(appRoot, {}, persistence, vectorStore, undefined, projectScope, 1, { workerId: "worker-b" })
    ]);
    const processed = first.processed + second.processed;
    const completedJobs = [...first.jobs, ...second.jobs].filter((job) => job.status === "completed");

    assert.equal(processed, 1);
    assert.equal(completedJobs.length, 1);
    assert.match(completedJobs[0]?.claimedBy ?? "", /^worker-[ab]$/);
    assert.equal(typeof completedJobs[0]?.leaseToken, "string");
    assert.equal(typeof completedJobs[0]?.leaseUntil, "string");
  });

  it("renews a long-running ingest lease so another worker cannot recover it", async () => {
    const embeddingEndpoint = await startEmbeddingEndpoint();
    const vectorStore = fakeVectorStore();
    let releaseUpsert!: () => void;
    let markUpsertReached!: () => void;
    const upsertReached = new Promise<void>((resolve) => { markUpsertReached = resolve; });
    const upsertRelease = new Promise<void>((resolve) => { releaseUpsert = resolve; });
    const blockingVectorStore: PlatformVectorStoreService = {
      ...vectorStore,
      upsert: async (request) => {
        markUpsertReached();
        await upsertRelease;
        return vectorStore.upsert(request);
      }
    };
    const projectScope = {
      organizationId: "org-renew-worker",
      spaceId: "space-renew-worker",
      projectId: "project-renew-worker",
      resourceId: "resource-renew-worker",
      resourceType: "long-turn-memory"
    };
    const started = await startLongTurnMemoryIngestJob(appRoot, {
      datasetId: "renew-worker-dataset",
      ...projectScope,
      documents: [{
        documentId: "renew-worker-doc",
        title: "Worker lease renewal",
        text: "A healthy worker must retain ownership while a long vector write is still running."
      }],
      chunkChars: 300,
      overlapChars: 0,
      embed: true,
      embeddingEndpoint
    }, {}, persistence);

    const activeDrain = runQueuedLongTurnMemoryIngestJobs(
      appRoot,
      {},
      persistence,
      blockingVectorStore,
      undefined,
      projectScope,
      1,
      { workerId: "worker-renewing", leaseMs: 1_000 }
    );
    await upsertReached;
    await new Promise<void>((resolve) => setTimeout(resolve, 1_100));

    const competingDrain = await runQueuedLongTurnMemoryIngestJobs(
      appRoot,
      {},
      persistence,
      vectorStore,
      undefined,
      projectScope,
      1,
      { workerId: "worker-competing", leaseMs: 60_000 }
    );
    assert.equal(competingDrain.processed, 0);

    releaseUpsert();
    const activeResult = await activeDrain;
    assert.equal(activeResult.jobs[0]?.status, "completed");
    assert.equal(activeResult.jobs[0]?.claimedBy, "worker-renewing");
    const persisted = (await getLongTurnMemoryIngestJob(started.job.jobId, {}, persistence, projectScope)).job;
    assert.equal(persisted.status, "completed");
    assert.equal(persisted.claimedBy, "worker-renewing");
  });

  it("rejects a stale worker terminal write after its lease is recovered and reclaimed", async () => {
    const embeddingEndpoint = await startEmbeddingEndpoint();
    const currentVectorStore = fakeVectorStore();
    let releaseFirstUpsert!: () => void;
    let markFirstUpsertReached!: () => void;
    const firstUpsertReached = new Promise<void>((resolve) => { markFirstUpsertReached = resolve; });
    const firstUpsertRelease = new Promise<void>((resolve) => { releaseFirstUpsert = resolve; });
    const blockingVectorStore: PlatformVectorStoreService = {
      ...currentVectorStore,
      upsert: async (request) => {
        markFirstUpsertReached();
        await firstUpsertRelease;
        return currentVectorStore.upsert(request);
      }
    };
    const projectScope = {
      organizationId: "org-stale-worker",
      spaceId: "space-stale-worker",
      projectId: "project-stale-worker",
      resourceId: "resource-stale-worker",
      resourceType: "long-turn-memory"
    };
    const started = await startLongTurnMemoryIngestJob(appRoot, {
      datasetId: "stale-worker-dataset",
      ...projectScope,
      documents: [{
        documentId: "stale-worker-doc",
        title: "Stale worker fencing",
        text: "A worker that finishes after lease recovery must not overwrite the new owner."
      }],
      chunkChars: 300,
      overlapChars: 0,
      embed: true,
      embeddingEndpoint
    }, {}, persistence);
    const staleMemory = persistence.memory;
    assert.ok(staleMemory);
    const stalePersistence: PlatformPersistenceService = {
      ...persistence,
      memory: {
        ...staleMemory,
        upsertLongTurnIngestJob: async (job, queuePointer, event, expected) => {
          if (event.eventType === "memory.long_turn.ingest_job.lease_renewed") {
            throw new PlatformPersistenceConflictError();
          }
          return staleMemory.upsertLongTurnIngestJob(job, queuePointer, event, expected);
        }
      }
    };

    const staleDrain = runQueuedLongTurnMemoryIngestJobs(
      appRoot,
      {},
      stalePersistence,
      blockingVectorStore,
      undefined,
      projectScope,
      1,
      { workerId: "worker-stale", leaseMs: 1_000 }
    );
    await firstUpsertReached;
    await new Promise<void>((resolve) => setTimeout(resolve, 1_100));

    const currentDrain = await runQueuedLongTurnMemoryIngestJobs(
      appRoot,
      {},
      persistence,
      currentVectorStore,
      undefined,
      projectScope,
      1,
      { workerId: "worker-current", leaseMs: 60_000 }
    );
    assert.equal(currentDrain.jobs[0]?.status, "completed");
    assert.equal(currentDrain.jobs[0]?.claimedBy, "worker-current");

    releaseFirstUpsert();
    const staleResult = await staleDrain;
    assert.equal(staleResult.jobs[0]?.status, "completed");
    assert.equal(staleResult.jobs[0]?.claimedBy, "worker-current");
    const persisted = (await getLongTurnMemoryIngestJob(started.job.jobId, {}, persistence, projectScope)).job;
    assert.equal(persisted.status, "completed");
    assert.equal(persisted.claimedBy, "worker-current");
  });

  it("recovers expired running long-turn ingestion leases before claiming", async () => {
    const embeddingEndpoint = await startEmbeddingEndpoint();
    const vectorStore = fakeVectorStore();
    const projectScope = {
      organizationId: "org-recover",
      spaceId: "space-recover",
      projectId: "project-recover",
      resourceId: "resource-recover",
      resourceType: "long-turn-memory"
    };
    const expired = await startLongTurnMemoryIngestJob(appRoot, {
      datasetId: "expired-lease-dataset",
      ...projectScope,
      documents: [{
        documentId: "expired-doc",
        title: "Expired lease document",
        text: "Expired running jobs should be restored to the queue and processed."
      }],
      chunkChars: 300,
      overlapChars: 0,
      embed: true,
      embeddingEndpoint
    }, {}, persistence);
    const active = await startLongTurnMemoryIngestJob(appRoot, {
      datasetId: "active-lease-dataset",
      ...projectScope,
      documents: [{
        documentId: "active-doc",
        title: "Active lease document",
        text: "Active running jobs should not be recovered before the lease expires."
      }],
      chunkChars: 300,
      overlapChars: 0,
      embed: true,
      embeddingEndpoint
    }, {}, persistence);
    await markJobRunning(expired.job.jobId, projectScope, "2026-06-14T00:00:00.000Z");
    await markJobRunning(active.job.jobId, projectScope, new Date(Date.now() + 60_000).toISOString());

    const drain = await runQueuedLongTurnMemoryIngestJobs(
      appRoot,
      {},
      persistence,
      vectorStore,
      undefined,
      projectScope,
      10,
      { workerId: "worker-recovery" }
    );

    assert.equal(drain.processed, 1);
    assert.equal(drain.jobs[0]?.jobId, expired.job.jobId);
    assert.equal(drain.jobs[0]?.status, "completed");
    assert.equal(drain.jobs[0]?.claimedBy, "worker-recovery");
    assert.equal((await getLongTurnMemoryIngestJob(active.job.jobId, {}, persistence, projectScope)).job.status, "running");
  });

  it("resumes long-turn ingestion jobs across bounded chunk batches", async () => {
    const embeddingEndpoint = await startEmbeddingEndpoint();
    const vectorStore = fakeVectorStore();
    const projectScope = {
      organizationId: "org-batch",
      spaceId: "space-batch",
      projectId: "project-batch",
      resourceId: "resource-batch",
      resourceType: "long-turn-memory"
    };
    const started = await startLongTurnMemoryIngestJob(appRoot, {
      datasetId: "batch-dataset",
      ...projectScope,
      documents: [{
        documentId: "batch-doc",
        title: "Batch document",
        text: Array.from({ length: 140 }, (_, index) => `batch chunk sentence ${index}`).join(" ")
      }],
      chunkChars: 300,
      overlapChars: 0,
      maxChunksPerRun: 2,
      embed: true,
      embeddingEndpoint
    }, {}, persistence);

    const first = await runQueuedLongTurnMemoryIngestJobs(appRoot, {}, persistence, vectorStore, undefined, projectScope, 1, { workerId: "worker-batch" });
    assert.equal(first.jobs[0]?.status, "queued");
    assert.equal(first.jobs[0]?.chunks, 2);
    assert.equal(first.jobs[0]?.nextDocumentIndex, 0);
    assert.equal(first.jobs[0]?.nextChunkIndex, 2);

    let current = first.jobs[0];
    for (let index = 0; index < 10 && current?.status !== "completed"; index += 1) {
      const drain = await runQueuedLongTurnMemoryIngestJobs(appRoot, {}, persistence, vectorStore, undefined, projectScope, 1, { workerId: "worker-batch" });
      current = drain.jobs[0];
    }

    const completed = (await getLongTurnMemoryIngestJob(started.job.jobId, {}, persistence, projectScope)).job;
    assert.equal(completed.status, "completed");
    assert.equal(completed.completedDocuments, 1);
    assert.equal(completed.chunks > 2, true);
    assert.equal(completed.embedded, completed.chunks);
  });

  it("replays failed long-turn ingestion jobs under the same project scope", async () => {
    const projectScope = {
      organizationId: "org-replay",
      spaceId: "space-replay",
      projectId: "project-replay",
      resourceId: "resource-replay",
      resourceType: "long-turn-memory"
    };
    const started = await startLongTurnMemoryIngestJob(appRoot, {
      datasetId: "replay-dataset",
      ...projectScope,
      documents: [{
        documentId: "empty-doc",
        title: "Empty document",
        text: "   "
      }]
    }, {}, persistence);
    const firstRetry = await runQueuedLongTurnMemoryIngestJobs(appRoot, {}, persistence, undefined, undefined, projectScope, 1, { workerId: "worker-replay" });
    assert.equal(firstRetry.jobs[0]?.status, "queued");
    assert.equal(firstRetry.jobs[0]?.failedAttempts, 1);
    assert.match(firstRetry.jobs[0]?.error ?? "", /produced no chunks/);
    assert.equal(firstRetry.jobs[0]?.nextDocumentIndex, 0);
    assert.equal(firstRetry.jobs[0]?.nextChunkIndex, 0);
    assert.equal(firstRetry.jobs[0]?.claimedBy, undefined);

    const secondRetry = await runQueuedLongTurnMemoryIngestJobs(appRoot, {}, persistence, undefined, undefined, projectScope, 1, { workerId: "worker-replay" });
    assert.equal(secondRetry.jobs[0]?.status, "queued");
    assert.equal(secondRetry.jobs[0]?.failedAttempts, 2);

    const failed = await runQueuedLongTurnMemoryIngestJobs(appRoot, {}, persistence, undefined, undefined, projectScope, 1, { workerId: "worker-replay" });
    assert.equal(failed.jobs[0]?.status, "failed");
    assert.equal(failed.jobs[0]?.failedAttempts, 3);
    assert.equal(failed.jobs[0]?.claimedBy, undefined);

    const replayed = await replayLongTurnMemoryIngestJob(started.job.jobId, { resetProgress: true }, {}, persistence, projectScope);

    assert.equal(replayed.job.status, "queued");
    assert.equal(replayed.job.failedAttempts, 0);
    assert.equal(replayed.job.chunks, 0);
    assert.equal(replayed.job.completedDocuments, 0);
    assert.equal(replayed.job.nextDocumentIndex, 0);
    assert.equal(replayed.job.nextChunkIndex, 0);
    assert.equal(replayed.job.claimedBy, undefined);
    assert.equal(replayed.job.error, undefined);
  });

  it("fails long-turn ingestion jobs with partial embedding failures so they can be replayed", async () => {
    const embeddingEndpoint = await startFlakyEmbeddingEndpoint(new Set([2]));
    const vectorStore = fakeVectorStore();
    const projectScope = {
      organizationId: "org-embedding-replay",
      spaceId: "space-embedding-replay",
      projectId: "project-embedding-replay",
      resourceId: "resource-embedding-replay",
      resourceType: "long-turn-memory"
    };
    const started = await startLongTurnMemoryIngestJob(appRoot, {
      datasetId: "embedding-replay-dataset",
      ...projectScope,
      embed: true,
      embeddingEndpoint,
      documents: [
        { documentId: "ok", title: "OK", text: "First chunk embeds successfully." },
        { documentId: "retry", title: "Retry", text: "Second chunk fails once and should be replayed." }
      ]
    }, {}, persistence);

    const failed = await runQueuedLongTurnMemoryIngestJobs(appRoot, {}, persistence, vectorStore, undefined, projectScope, 1, { workerId: "worker-embedding-replay" });
    assert.equal(failed.jobs[0]?.status, "failed");
    assert.equal(failed.jobs[0]?.chunks, 2);
    assert.equal(failed.jobs[0]?.embedded, 1);
    assert.equal(failed.jobs[0]?.failedEmbeddings, 1);
    assert.match(failed.jobs[0]?.error ?? "", /embedding request\(s\) failed/);

    const replayed = await replayLongTurnMemoryIngestJob(started.job.jobId, { resetProgress: true }, {}, persistence, projectScope);
    assert.equal(replayed.job.status, "queued");
    assert.equal(replayed.job.failedEmbeddings, 0);

    const completed = await runQueuedLongTurnMemoryIngestJobs(appRoot, {}, persistence, vectorStore, undefined, projectScope, 1, { workerId: "worker-embedding-replay" });
    assert.equal(completed.jobs[0]?.status, "completed");
    assert.equal(completed.jobs[0]?.chunks, 2);
    assert.equal(completed.jobs[0]?.embedded, 2);
    assert.equal(completed.jobs[0]?.failedEmbeddings, 0);
  });

  it("summarizes long-turn ingestion job metrics by project scope", async () => {
    const projectScope = {
      organizationId: "org-metrics",
      spaceId: "space-metrics",
      projectId: "project-metrics",
      resourceId: "resource-metrics",
      resourceType: "long-turn-memory"
    };
    await startLongTurnMemoryIngestJob(appRoot, {
      datasetId: "metrics-queued",
      ...projectScope,
      documents: [{ documentId: "queued", title: "Queued", text: "Queued metrics document." }]
    }, {}, persistence);
    const failed = await startLongTurnMemoryIngestJob(appRoot, {
      datasetId: "metrics-failed",
      ...projectScope,
      documents: [{ documentId: "failed", title: "Failed", text: " " }]
    }, {}, persistence);
    await runQueuedLongTurnMemoryIngestJobs(appRoot, {}, persistence, undefined, undefined, projectScope, 2, { workerId: "worker-metrics" });
    await markJobRunning(failed.job.jobId, projectScope, "2026-06-14T00:00:00.000Z");

    const metrics = await getLongTurnMemoryIngestJobMetrics({}, persistence, projectScope);

    assert.equal(metrics.total, 2);
    assert.equal(metrics.byStatus.completed, 1);
    assert.equal(metrics.byStatus.running, 1);
    assert.equal(metrics.staleRunning, 1);
    assert.equal(metrics.requestedDocuments, 2);
    assert.equal(metrics.completedDocuments, 1);
    assert.equal(metrics.chunks, 1);
    assert.equal(metrics.latestUpdatedAt !== undefined, true);
  });

  it("summarizes long-turn ingestion job metrics beyond the first persistence page", async () => {
    const projectScope = {
      organizationId: "org-metrics-page",
      spaceId: "space-metrics-page",
      projectId: "project-metrics-page",
      resourceId: "resource-metrics-page",
      resourceType: "long-turn-memory"
    };
    for (let index = 0; index < 520; index += 1) {
      await writeLongTurnJob({
        jobId: `metrics-completed-${String(index).padStart(3, "0")}`,
        status: "completed",
        createdAt: isoSeconds("2026-06-20T10:00:00.000Z", index),
        updatedAt: isoSeconds("2026-06-20T10:00:00.000Z", index),
        completedDocuments: 1,
        chunks: 1,
        embedded: 1,
        finishedAt: isoSeconds("2026-06-20T10:00:01.000Z", index)
      }, projectScope);
    }
    await writeLongTurnJob({
      jobId: "metrics-hidden-running",
      datasetId: "metrics-hidden-running",
      status: "running",
      createdAt: "2026-06-01T00:00:00.000Z",
      updatedAt: "2026-06-01T00:00:00.000Z",
      leaseUntil: "2026-06-01T00:05:00.000Z",
      requestedDocuments: 3
    }, projectScope);

    const metrics = await getLongTurnMemoryIngestJobMetrics({}, persistence, projectScope);

    assert.equal(metrics.total, 521);
    assert.equal(metrics.byStatus.completed, 520);
    assert.equal(metrics.byStatus.running, 1);
    assert.equal(metrics.staleRunning, 1);
    assert.equal(metrics.requestedDocuments, 523);
  });

  it("deduplicates long-turn ingestion idempotency keys beyond the first persistence page", async () => {
    const projectScope = {
      organizationId: "org-idempotent-page",
      spaceId: "space-idempotent-page",
      projectId: "project-idempotent-page",
      resourceId: "resource-idempotent-page",
      resourceType: "long-turn-memory"
    };
    await writeLongTurnJob({
      jobId: "idempotent-hidden-original",
      datasetId: "idempotent-hidden",
      idempotencyKey: "import-hidden-key",
      createdAt: "2026-06-01T00:00:00.000Z",
      updatedAt: "2026-06-01T00:00:00.000Z"
    }, projectScope);
    for (let index = 0; index < 150; index += 1) {
      await writeLongTurnJob({
        jobId: `idempotent-newer-${String(index).padStart(3, "0")}`,
        datasetId: `idempotent-newer-${index}`,
        createdAt: isoSeconds("2026-06-20T10:00:00.000Z", index),
        updatedAt: isoSeconds("2026-06-20T10:00:00.000Z", index)
      }, projectScope);
    }

    const duplicate = await startLongTurnMemoryIngestJob(appRoot, {
      datasetId: "idempotent-hidden",
      idempotencyKey: "import-hidden-key",
      ...projectScope,
      documents: [{ documentId: "hidden", title: "Hidden", text: "Existing hidden import." }]
    }, {}, persistence);

    assert.equal(duplicate.job.jobId, "idempotent-hidden-original");
    assert.equal((await getLongTurnMemoryIngestJobMetrics({}, persistence, projectScope)).total, 151);
  });

  it("drains queued long-turn ingestion jobs beyond the first queue pointer page", async () => {
    const projectScope = {
      organizationId: "org-drain-page",
      spaceId: "space-drain-page",
      projectId: "project-drain-page",
      resourceId: "resource-drain-page",
      resourceType: "long-turn-memory"
    };
    for (let index = 0; index < 20; index += 1) {
      await writeLongTurnJob({
        jobId: `drain-newer-completed-${String(index).padStart(2, "0")}`,
        datasetId: `drain-newer-completed-${index}`,
        status: "completed",
        createdAt: isoSeconds("2026-06-20T10:00:00.000Z", index),
        updatedAt: isoSeconds("2026-06-20T10:00:00.000Z", index),
        completedDocuments: 1,
        chunks: 1,
        embedded: 0,
        finishedAt: isoSeconds("2026-06-20T10:00:01.000Z", index)
      }, projectScope);
    }
    await writeLongTurnJob({
      jobId: "drain-hidden-queued",
      datasetId: "drain-hidden-queued",
      createdAt: "2026-06-01T00:00:00.000Z",
      updatedAt: "2026-06-01T00:00:00.000Z"
    }, projectScope);

    const drain = await runQueuedLongTurnMemoryIngestJobs(
      appRoot,
      {},
      persistence,
      undefined,
      undefined,
      undefined,
      1,
      { workerId: "worker-hidden-queue" }
    );

    assert.equal(drain.processed, 1);
    assert.equal(drain.jobs[0]?.jobId, "drain-hidden-queued");
    assert.equal(drain.jobs[0]?.status, "completed");
  });

  it("exposes long-turn ingestion jobs as a drainable projection worker", async () => {
    const embeddingEndpoint = await startEmbeddingEndpoint();
    const vectorStore = fakeVectorStore();
    const projectA = {
      organizationId: "org-worker",
      spaceId: "space-worker",
      projectId: "project-a",
      resourceId: "resource-worker",
      resourceType: "long-turn-memory"
    };
    const projectB = {
      ...projectA,
      projectId: "project-b"
    };

    for (const [datasetId, scope] of [["worker-a", projectA], ["worker-b", projectB]] as const) {
      await startLongTurnMemoryIngestJob(appRoot, {
        datasetId,
        ...scope,
        documents: [{
          documentId: `${datasetId}-doc`,
          title: `${datasetId} document`,
          text: `Projection worker drain should ingest ${datasetId}.`
        }],
        chunkChars: 300,
        overlapChars: 0,
        embed: true,
        embeddingEndpoint
      }, {}, persistence);
    }

    const workers = createPlatformProjectionWorkerService([
      createLongTurnMemoryIngestProjectionWorker({
        appRoot,
        storage: {},
        persistence,
        vectorStore,
        workerId: "test:long-turn-memory-ingest-jobs",
        limit: 10
      })
    ]);
    const drain = await workers.drain({ maxBatchesPerWorker: 3 });

    assert.deepEqual(drain.workers.map((worker) => worker.status), ["completed", "completed", "empty"]);
    assert.equal(drain.summary.transactions, 2);
    assert.equal((await listLongTurnMemoryIngestJobs({}, persistence, projectA)).jobs[0]?.status, "completed");
    assert.equal((await listLongTurnMemoryIngestJobs({}, persistence, projectB)).jobs[0]?.status, "completed");
  });
});

async function markJobRunning(
  jobId: string,
  scope: {
    organizationId: string;
    spaceId: string;
    projectId: string;
    resourceId: string;
    resourceType: string;
  },
  leaseUntil: string
): Promise<void> {
  const job = await persistence.memory?.getLongTurnIngestJob<any>("default", jobId, scope);
  assert.notEqual(job, null);
  const updatedAt = "2026-06-14T00:00:00.000Z";
  const payload = {
    ...job,
    status: "running",
    attempts: 1,
    claimedBy: "stale-worker",
    leaseToken: `stale-${jobId}`,
    leaseUntil,
    startedAt: updatedAt,
    updatedAt
  };
  await persistence.memory?.upsertLongTurnIngestJob(
    {
      namespace: "default",
      jobId,
      job: payload,
      status: payload.status,
      organizationId: scope.organizationId,
      spaceId: scope.spaceId,
      createdAt: payload.createdAt,
      updatedAt: payload.updatedAt
    },
    {
      namespace: "default",
      jobId,
      pointer: {
        jobId,
        ...(payload.idempotencyKey ? { idempotencyKey: payload.idempotencyKey } : {}),
        status: payload.status,
        datasetId: payload.datasetId,
        organizationId: payload.organizationId,
        spaceId: payload.spaceId,
        projectId: payload.projectId,
        resourceId: payload.resourceId,
        resourceType: payload.resourceType,
        indexId: payload.indexId,
        claimedBy: payload.claimedBy,
        leaseToken: payload.leaseToken,
        leaseUntil: payload.leaseUntil,
        attempts: payload.attempts,
        failedAttempts: payload.failedAttempts ?? 0,
        maxAttempts: payload.maxAttempts,
        createdAt: payload.createdAt,
        updatedAt: payload.updatedAt
      },
      status: payload.status,
      organizationId: scope.organizationId,
      spaceId: scope.spaceId,
      createdAt: payload.createdAt,
      updatedAt: payload.updatedAt
    },
    {
      namespace: "default",
      area: "memory",
      eventType: "memory.long_turn.ingest_job.test_running",
      recordId: jobId,
      organizationId: scope.organizationId,
      spaceId: scope.spaceId,
      payload: {
        jobId,
        status: payload.status,
        updatedAt: payload.updatedAt
      }
    }
  );
}

async function writeLongTurnJob(
  overrides: Partial<{
    jobId: string;
    datasetId: string;
    idempotencyKey: string;
    status: "queued" | "running" | "completed" | "failed";
    createdAt: string;
    updatedAt: string;
    finishedAt: string;
    leaseUntil: string;
    requestedDocuments: number;
    completedDocuments: number;
    chunks: number;
    embedded: number;
    failedEmbeddings: number;
  }>,
  scope: {
    organizationId: string;
    spaceId: string;
    projectId: string;
    resourceId: string;
    resourceType: string;
  }
): Promise<void> {
  const jobId = overrides.jobId ?? "long-turn-test-job";
  const datasetId = overrides.datasetId ?? jobId;
  const status = overrides.status ?? "queued";
  const createdAt = overrides.createdAt ?? "2026-06-01T00:00:00.000Z";
  const updatedAt = overrides.updatedAt ?? createdAt;
  const payload = {
    jobId,
    ...(overrides.idempotencyKey ? { idempotencyKey: overrides.idempotencyKey } : {}),
    datasetId,
    ...scope,
    status,
    createdAt,
    updatedAt,
    requestedDocuments: overrides.requestedDocuments ?? 1,
    completedDocuments: overrides.completedDocuments ?? 0,
    chunks: overrides.chunks ?? 0,
    embedded: overrides.embedded ?? 0,
    failedEmbeddings: overrides.failedEmbeddings ?? 0,
    nextDocumentIndex: 0,
    nextChunkIndex: 0,
    attempts: status === "queued" ? 0 : 1,
    failedAttempts: 0,
    maxAttempts: 3,
    ...(overrides.finishedAt ? { finishedAt: overrides.finishedAt } : {}),
    ...(overrides.leaseUntil ? { leaseUntil: overrides.leaseUntil, leaseToken: `lease-${jobId}`, claimedBy: "test-worker" } : {}),
    request: {
      datasetId,
      ...scope,
      ...(overrides.idempotencyKey ? { idempotencyKey: overrides.idempotencyKey } : {}),
      documents: [{
        documentId: `${jobId}-doc`,
        title: `${jobId} document`,
        text: `Long-turn memory test document for ${jobId}.`
      }],
      chunkChars: 300,
      overlapChars: 0
    }
  };
  await persistence.memory?.upsertLongTurnIngestJob(
    {
      namespace: "default",
      jobId,
      job: payload,
      status,
      organizationId: scope.organizationId,
      spaceId: scope.spaceId,
      createdAt,
      updatedAt
    },
    {
      namespace: "default",
      jobId,
      pointer: {
        jobId,
        ...(overrides.idempotencyKey ? { idempotencyKey: overrides.idempotencyKey } : {}),
        status,
        datasetId,
        ...scope,
        ...(payload.claimedBy ? { claimedBy: payload.claimedBy } : {}),
        ...(payload.leaseToken ? { leaseToken: payload.leaseToken } : {}),
        ...(payload.leaseUntil ? { leaseUntil: payload.leaseUntil } : {}),
        attempts: payload.attempts,
        failedAttempts: payload.failedAttempts,
        maxAttempts: payload.maxAttempts,
        createdAt,
        updatedAt
      },
      status,
      organizationId: scope.organizationId,
      spaceId: scope.spaceId,
      createdAt,
      updatedAt
    },
    {
      namespace: "default",
      area: "memory",
      eventType: "memory.long_turn.ingest_job.test_upsert",
      recordId: jobId,
      organizationId: scope.organizationId,
      spaceId: scope.spaceId,
      payload: { jobId, status, updatedAt }
    }
  );
}

function isoSeconds(base: string, offsetSeconds: number): string {
  return new Date(Date.parse(base) + offsetSeconds * 1000).toISOString();
}

function fakeVectorStore(options: {
  failSearches?: number;
  upsertRequests?: Array<Parameters<PlatformVectorStoreService["upsert"]>[0]>;
  searchRequests?: Array<Parameters<PlatformVectorStoreService["search"]>[0]>;
  deleteRequests?: Array<Parameters<NonNullable<PlatformVectorStoreService["delete"]>>[0]>;
} = {}): PlatformVectorStoreService {
  const records = new Map<string, {
    id: string;
    vector: number[];
    organizationId: string;
    spaceId: string;
    projectId: string;
    resourceId?: string;
    resourceType?: string;
    indexId?: string;
    datasetId?: string;
    documentId?: string;
    chunkId?: string;
    text?: string;
    metadata?: Record<string, unknown>;
  }>();
  let remainingSearchFailures = options.failSearches ?? 0;
  return {
    status: async () => ({
      ok: true,
      kind: "vector_store_status",
      generatedAt: "2026-06-14T00:00:00.000Z",
      store: {
        kind: "milvus",
        mode: "standalone",
        address: "fake",
        configured: true,
        ready: true
      },
      defaultIndexes: []
    }),
    upsert: async (request) => {
      options.upsertRequests?.push(request);
      for (const record of request.records) {
        records.set(record.id, record);
      }
      return {
        ok: true,
        kind: "vector_store_upsert",
        collectionName: request.collectionName ?? "platform_long_turn_memory",
        dimension: request.dimension ?? request.records[0]?.vector.length ?? 0,
        upserted: request.records.length
      };
    },
    search: async (request) => {
      options.searchRequests?.push(request);
      if (remainingSearchFailures > 0) {
        remainingSearchFailures -= 1;
        throw new Error("transient vector search failure");
      }
      return {
        ok: true,
        kind: "vector_store_search",
        collectionName: request.collectionName ?? "platform_long_turn_memory",
        results: Array.from(records.values())
          .filter((record) => !request.datasetId || record.datasetId === request.datasetId)
          .map((record, index) => ({ ...record, score: 1 - index / 100 }))
          .slice(0, request.limit ?? 10)
      };
    },
    delete: async (request) => {
      options.deleteRequests?.push(request);
      let deleted = 0;
      for (const [id, record] of records.entries()) {
        if (
          record.organizationId === request.organizationId &&
          record.spaceId === request.spaceId &&
          record.projectId === request.projectId &&
          (!request.resourceId || record.resourceId === request.resourceId) &&
          (!request.resourceType || record.resourceType === request.resourceType) &&
          (!request.indexId || record.indexId === request.indexId) &&
          (!request.datasetId || record.datasetId === request.datasetId) &&
          (!request.documentId || record.documentId === request.documentId) &&
          (!request.chunkIds?.length || (record.chunkId ? request.chunkIds.includes(record.chunkId) : false))
        ) {
          records.delete(id);
          deleted += 1;
        }
      }
      return {
        ok: true,
        kind: "vector_store_delete",
        collectionName: request.collectionName ?? "platform_long_turn_memory",
        deleted
      };
    }
  };
}

async function startEmbeddingEndpoint(): Promise<string> {
  embeddingServer = createServer((request, response) => {
    if (request.method !== "POST" || request.url !== "/v1/embeddings/text") {
      response.writeHead(404, { "Content-Type": "application/json" });
      response.end(JSON.stringify({ error: "not found" }));
      return;
    }
    response.writeHead(200, { "Content-Type": "application/json" });
    response.end(JSON.stringify({
      object: "list",
      model: "fake-embedding",
      modality: "text",
      dim: 3,
      data: [{ object: "embedding", index: 0, embedding: [0.1, 0.2, 0.3] }]
    }));
  });
  await new Promise<void>((resolve) => embeddingServer?.listen(0, "127.0.0.1", () => resolve()));
  const address = embeddingServer.address();
  assert.equal(typeof address, "object");
  assert.notEqual(address, null);
  return `http://127.0.0.1:${(address as AddressInfo).port}/v1/embeddings/text`;
}

async function startFlakyEmbeddingEndpoint(failRequests: Set<number>): Promise<string> {
  let requests = 0;
  embeddingServer = createServer((request, response) => {
    if (request.method !== "POST" || request.url !== "/v1/embeddings/text") {
      response.writeHead(404, { "Content-Type": "application/json" });
      response.end(JSON.stringify({ error: "not found" }));
      return;
    }
    requests += 1;
    if (failRequests.has(requests)) {
      response.writeHead(500, { "Content-Type": "application/json" });
      response.end(JSON.stringify({ error: "transient embedding failure" }));
      return;
    }
    response.writeHead(200, { "Content-Type": "application/json" });
    response.end(JSON.stringify({
      object: "list",
      model: "fake-embedding",
      modality: "text",
      dim: 3,
      data: [{ object: "embedding", index: 0, embedding: [0.1, 0.2, 0.3] }]
    }));
  });
  await new Promise<void>((resolve) => embeddingServer?.listen(0, "127.0.0.1", () => resolve()));
  const address = embeddingServer.address();
  assert.equal(typeof address, "object");
  assert.notEqual(address, null);
  return `http://127.0.0.1:${(address as AddressInfo).port}/v1/embeddings/text`;
}

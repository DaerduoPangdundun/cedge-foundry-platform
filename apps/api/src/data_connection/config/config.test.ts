import assert from "node:assert/strict";
import { mkdtemp, mkdir, open, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import type {
  DataConnectionRegistryResponse,
  DataConnectionSourceType
} from "#shared/data-connection";
import {
  applyDataConnectionConfig,
  loadDataConnectionConfig,
  platformDataConnectionConfig,
  type LoadedDataConnectionConfig
} from "./config.js";
import { DATA_CONNECTION_CONFIG_MAX_BYTES } from "./config_loader.js";

describe("data connection config boundary", () => {
  it("does not activate built-in definitions when backend config is missing", () => {
    const applied = applyDataConnectionConfig(
      {
        root: "memory://data-connection",
        path: "memory://data-connection/registry.json",
        configured: false,
        errors: ["Failed to read Data Connection config: missing"],
        warnings: []
      },
      [sourceType()],
      [source()],
      [sync()],
      [],
      [],
      governance()
    );

    assert.equal(applied.configuration.mode, "configuration_required");
    assert.equal(applied.configuration.validation.ok, false);
    assert.deepEqual(applied.sourceTypes, []);
    assert.deepEqual(applied.sources, []);
    assert.deepEqual(applied.syncs, []);
  });

  it("activates built-in connector definitions with the platform default config", () => {
    const applied = applyDataConnectionConfig(
      platformDataConnectionConfig(),
      [sourceType()],
      [source()],
      [sync()],
      [],
      [],
      governance()
    );

    assert.equal(applied.configuration.configured, true);
    assert.equal(applied.configuration.mode, "configured_overlay");
    assert.equal(applied.configuration.root, "platform://data-connection/registry");
    assert.equal(applied.configuration.validation.ok, true);
    assert.deepEqual(applied.sourceTypes.map((item) => item.id), ["local-store"]);
    assert.deepEqual(applied.sources.map((item) => item.id), ["source-platform-local-stores"]);
    assert.deepEqual(applied.syncs.map((item) => item.id), ["sync-local-stores"]);
  });

  it("loads JSON config files without applying overlay semantics", async () => {
    const appRoot = await mkdtemp(join(tmpdir(), "foundry-platform-data-connection-config-"));
    try {
      const configRoot = join(appRoot, ".platform", "data-connection");
      await mkdir(configRoot, { recursive: true });
      await writeFile(join(configRoot, "registry.json"), JSON.stringify({
        owner: "data-platform",
        sourcePatches: [{ id: "orders-source", owner: "ops" }]
      }), "utf8");

      const loaded = loadDataConnectionConfig(appRoot);

      assert.equal(loaded.configured, true);
      assert.equal(loaded.path.endsWith("registry.json"), true);
      assert.equal(loaded.config?.owner, "data-platform");
      assert.deepEqual(loaded.errors, []);
    } finally {
      await rm(appRoot, { recursive: true, force: true });
    }
  });

  it("rejects an oversized registry before allocating or parsing it", async () => {
    const appRoot = await mkdtemp(join(tmpdir(), "foundry-platform-data-connection-large-config-"));
    try {
      const configRoot = join(appRoot, ".platform", "data-connection");
      await mkdir(configRoot, { recursive: true });
      const path = join(configRoot, "registry.json");
      await writeFile(path, "{}");
      const handle = await open(path, "r+");
      try {
        await handle.truncate(DATA_CONNECTION_CONFIG_MAX_BYTES + 1);
      } finally {
        await handle.close();
      }

      const loaded = loadDataConnectionConfig(appRoot);

      assert.equal(loaded.configured, false);
      assert.match(loaded.errors[0] ?? "", new RegExp(`between 1 and ${DATA_CONNECTION_CONFIG_MAX_BYTES} bytes`));
    } finally {
      await rm(appRoot, { recursive: true, force: true });
    }
  });

  it("rejects a registry reached through a symbolic link", async (context) => {
    const appRoot = await mkdtemp(join(tmpdir(), "foundry-platform-data-connection-link-config-"));
    const externalRoot = await mkdtemp(join(tmpdir(), "foundry-platform-data-connection-link-target-"));
    try {
      const configRoot = join(appRoot, ".platform", "data-connection");
      await mkdir(configRoot, { recursive: true });
      const external = join(externalRoot, "registry.json");
      await writeFile(external, "{}");
      try {
        await symlink(external, join(configRoot, "registry.json"), "file");
      } catch (error) {
        if ((error as { code?: string }).code === "EPERM") {
          context.skip("creating file symlinks requires an unavailable Windows privilege");
          return;
        }
        throw error;
      }

      const loaded = loadDataConnectionConfig(appRoot);

      assert.equal(loaded.configured, false);
      assert.match(loaded.errors[0] ?? "", /must not be a symbolic link/);
    } finally {
      await rm(appRoot, { recursive: true, force: true });
      await rm(externalRoot, { recursive: true, force: true });
    }
  });

  it("rejects obsolete source ids and runtime governance text in the overlay layer", () => {
    const applied = applyDataConnectionConfig(
      loadedConfigOverlay({
        sourcePatches: [{
          id: "source-foundry-platform-local-stores",
          status: "blocked",
          health: {
            configured: false,
            diagnostics: ["missing credential"]
          }
        }],
        governance: {
          credentialStorage: "PLATFORM_SECRET env",
          writebackPolicy: "Set PLATFORM_ENABLE_REAL_WRITES=true",
          audit: [".platform/data-connection/registry.json"]
        }
      }),
      [sourceType()],
      [source()],
      [sync()],
      [],
      [],
      governance()
    );

    assert.equal(applied.sources[0]?.id, "source-platform-local-stores");
    assert.equal(applied.sources[0]?.status, "ready");
    assert.deepEqual(applied.sources[0]?.health.diagnostics, []);
    assert.deepEqual(applied.governance, {
      credentialStorage: "PLATFORM_SECRET env",
      writebackPolicy: "Set real-write approval flag=true",
      audit: [".platform/data-connection/registry.json"]
    });
    assert.deepEqual(applied.configuration.validation.errors, [
      "Data Connection sourcePatches references unknown id: source-foundry-platform-local-stores",
      "Data Connection governance audit must not reference .platform runtime paths.",
      "Data Connection governance writebackPolicy must not reference PLATFORM_* runtime flags.",
      "Data Connection governance credentialStorage must not reference PLATFORM_* runtime flags."
    ]);
  });

  it("keeps definition validation isolated from filesystem loading", () => {
    const applied = applyDataConnectionConfig(
      loadedConfigOverlay({
        sourcePatches: [{ id: "missing-source", owner: "ops" }]
      }),
      [sourceType({ capabilities: [] })],
      [source({ syncIds: ["missing-sync"], agentIds: ["missing-agent"] })],
      [sync({ sourceId: "missing-source", target: "" })],
      [],
      [],
      governance()
    );

    assert.equal(applied.configuration.validation.ok, false);
    assert.deepEqual(applied.configuration.validation.errors, [
      "Data Connection sourcePatches references unknown id: missing-source",
      "Source source-platform-local-stores references unknown sync: missing-sync",
      "Source source-platform-local-stores references unknown agent: missing-agent",
      "Sync sync-local-stores references unknown source: missing-source"
    ]);
    assert.deepEqual(applied.configuration.validation.warnings, [
      "Source type local-store has no visible capabilities.",
      "Sync sync-local-stores is missing target."
    ]);
  });
});

function loadedConfigOverlay(config: NonNullable<LoadedDataConnectionConfig["config"]>): LoadedDataConnectionConfig {
  return {
    root: "memory://data-connection",
    path: "memory://data-connection/registry.json",
    configured: true,
    config,
    errors: [],
    warnings: []
  };
}

function sourceType(patch: Partial<DataConnectionSourceType> = {}): DataConnectionSourceType {
  return {
    id: "local-store",
    name: "Local store",
    family: "local",
    status: "generally_available",
    description: "Local source",
    icon: "database",
    capabilities: ["read"],
    workerSupport: [],
    setupRequirements: [],
    ...patch
  };
}

function source(patch: Partial<DataConnectionRegistryResponse["sources"][number]> = {}): DataConnectionRegistryResponse["sources"][number] {
  return {
    id: "source-platform-local-stores",
    name: "Local stores",
    kind: "local_store",
    status: "ready",
    runtime: "local_store",
    system: "test",
    description: "Local stores",
    owner: "test",
    authMode: "none",
    ontologyDataSources: [],
    capabilities: [],
    syncIds: ["sync-local-stores"],
    agentIds: [],
    webhookIds: [],
    health: {
      configured: true,
      diagnostics: []
    },
    ...patch
  };
}

function sync(patch: Partial<DataConnectionRegistryResponse["syncs"][number]> = {}): DataConnectionRegistryResponse["syncs"][number] {
  return {
    id: "sync-local-stores",
    sourceId: "source-platform-local-stores",
    name: "Local store sync",
    mode: "manual",
    status: "ready",
    target: "object-store",
    description: "Local store sync",
    schedule: "manual",
    tools: [],
    blockers: [],
    ...patch
  };
}

function governance(): DataConnectionRegistryResponse["governance"] {
  return {
    credentialStorage: "runtime env only",
    writebackPolicy: "read-only",
    audit: ["platform audit"]
  };
}

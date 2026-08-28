import { PITR_IMAGE } from "./check_foundry_platform_postgres_pitr_config.mjs";
import { runPitrDrillCommand } from "./platform_postgres_pitr_recovery_drill_runtime.mjs";

function lines(output) {
  return String(output).split(/\r?\n/u).map((value) => value.trim()).filter(Boolean);
}

function safeIdentifier(value, name) {
  if (typeof value !== "string" || !/^[A-Za-z_][A-Za-z0-9_$]{0,62}$/u.test(value)) throw new Error(`${name} is not a safe PostgreSQL identifier`);
  return value;
}

function environmentMap(values) {
  const result = {};
  for (const value of values ?? []) {
    const separator = value.indexOf("=");
    if (separator > 0) result[value.slice(0, separator)] = value.slice(separator + 1);
  }
  return result;
}

function requireOk(result, id) {
  if (result.exitCode !== 0 || result.timedOut) throw new Error(`PITR activation step failed: ${id}`);
  return result;
}

export function createPitrActivationRuntime({ root, config, options, environment, verifiedImageId }, dependencies = {}) {
  const execute = dependencies.runCommand ?? runPitrDrillCommand;
  const sourceContainer = options.sourceContainer;

  async function command(id, commandValue, args, timeoutMs = 60_000) {
    return requireOk(await execute({ id, command: commandValue, args }, {
      timeoutMs,
      cwd: root,
      environment
    }), id);
  }

  async function psql(id, user, database, sql) {
    return await command(id, "docker", ["exec", "--user", "postgres", sourceContainer,
      "psql", "-XqAt", "-v", "ON_ERROR_STOP=1", "-U", user, "-d", database, "-c", sql]);
  }

  async function inspectPostgres(id = "activation-source-inspect") {
    const inspected = await command(id, "docker", ["inspect", sourceContainer]);
    const container = JSON.parse(inspected.stdout)?.[0];
    if (!container || container.State?.Running !== true || container.State?.Health?.Status !== "healthy") {
      throw new Error("source PostgreSQL container is not running and healthy");
    }
    const env = environmentMap(container.Config?.Env);
    const user = safeIdentifier(env.POSTGRES_USER ?? "foundry_platform", "POSTGRES_USER");
    const database = safeIdentifier(env.POSTGRES_DB ?? "foundry_platform", "POSTGRES_DB");
    const dataMounts = (container.Mounts ?? []).filter((item) => item.Type === "volume" && item.Destination === "/var/lib/postgresql");
    if (dataMounts.length !== 1 || !dataMounts[0].Name) throw new Error("source PostgreSQL data volume identity is unavailable");
    const settingsSql = "select current_setting('server_version_num'), current_setting('archive_mode'), current_setting('archive_command'), current_setting('wal_level'), s.system_identifier from pg_control_system() s";
    const settings = await psql(`${id}-settings`, user, "postgres", settingsSql);
    const [serverVersion, archiveMode, archiveCommand, walLevel, systemId] = lines(settings.stdout).at(-1)?.split("|") ?? [];
    const inventory = await psql(`${id}-inventory`, user, database, "select pg_database_size(current_database()), count(*) from information_schema.tables where table_schema not in ('pg_catalog','information_schema')");
    const [databaseBytes, applicationTables] = lines(inventory.stdout).at(-1)?.split("|").map(Number) ?? [];
    if (!serverVersion?.startsWith("18") || !/^\d{10,30}$/u.test(systemId ?? "")
      || !Number.isFinite(databaseBytes) || databaseBytes <= 0 || !Number.isInteger(applicationTables) || applicationTables <= 0) {
      throw new Error("source PostgreSQL identity or inventory is invalid");
    }
    const pitrActive = container.Config?.Image === PITR_IMAGE && container.Image === verifiedImageId
      && /^sha256:[a-f0-9]{64}$/u.test(String(verifiedImageId ?? "")) && new Set(["on", "always"]).has(archiveMode)
      && archiveCommand?.includes("pgbackrest") && archiveCommand.includes(`--stanza=${config.stanza}`)
      && new Set(["replica", "logical"]).has(walLevel);
    return {
      image: container.Config?.Image,
      imageId: container.Image,
      startedAt: container.State.StartedAt,
      user,
      database,
      dataVolume: dataMounts[0].Name,
      systemId,
      databaseBytes,
      applicationTables,
      archiveMode,
      walLevel,
      pitrActive
    };
  }

  async function validateComposeOverlay() {
    await command("activation-compose-config", "docker", ["compose", "-f", "compose.yaml", "-f", "compose.postgres-pitr.yaml", "config", "--quiet"]);
  }

  async function recreatePostgres() {
    await command("activation-postgres-recreate", "docker", ["compose", "-f", "compose.yaml", "-f", "compose.postgres-pitr.yaml",
      "up", "--detach", "--no-deps", "--force-recreate", "postgres"], options.timeoutMs);
  }

  async function waitHealthy() {
    const deadline = Date.now() + options.readyTimeoutMs;
    while (Date.now() < deadline) {
      const result = await execute({ id: "activation-postgres-health", command: "docker", args: ["inspect", sourceContainer] }, {
        timeoutMs: 10_000,
        cwd: root,
        environment
      });
      if (result.exitCode === 0) {
        const container = JSON.parse(result.stdout)?.[0];
        if (container?.State?.Running === true && container.State?.Health?.Status === "healthy") return true;
        if (container?.State?.Running === false) throw new Error("PITR PostgreSQL container stopped before becoming healthy");
      }
      await new Promise((resolvePromise) => setTimeout(resolvePromise, 1000));
    }
    throw new Error("PITR PostgreSQL container did not become healthy before the bounded deadline");
  }

  async function initializeArchive(user) {
    await command("activation-stanza-create", "docker", ["exec", "--user", "postgres", sourceContainer,
      "pgbackrest", `--stanza=${config.stanza}`, "--log-level-console=info", "stanza-create"], options.timeoutMs);
    await command("activation-archive-precheck", "docker", ["exec", "--user", "postgres", sourceContainer,
      "pgbackrest", `--stanza=${config.stanza}`, "--log-level-console=info", "check"], options.timeoutMs);
    await psql("activation-wal-switch", user, "postgres", "select pg_switch_wal()::text");
    await command("activation-archive-postcheck", "docker", ["exec", "--user", "postgres", sourceContainer,
      "pgbackrest", `--stanza=${config.stanza}`, "--log-level-console=info", "check"], options.timeoutMs);
  }

  return { inspectPostgres, validateComposeOverlay, recreatePostgres, waitHealthy, initializeArchive };
}

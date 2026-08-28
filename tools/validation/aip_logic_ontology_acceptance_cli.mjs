const USER_PREFIXES = [
  "PLATFORM_AIP_LOGIC_ACCEPTANCE_USER_A",
  "PLATFORM_AIP_LOGIC_ACCEPTANCE_USER_B"
];

export function parseAcceptanceArgs(values) {
  const result = { execute: false, help: false, checkConfig: false };
  const mappings = {
    "--project-id": "projectId",
    "--object-type-id": "objectTypeId",
    "--link-type-id": "linkTypeId",
    "--direction": "direction",
    "--function-id": "functionId",
    "--suite-id": "suiteId",
    "--function-input-json": "functionInputJson"
  };
  for (let index = 0; index < values.length; index += 1) {
    const value = values[index];
    if (value === "--execute") {
      result.execute = true;
      continue;
    }
    if (value === "--help" || value === "-h") {
      result.help = true;
      continue;
    }
    if (value === "--check-config") {
      result.checkConfig = true;
      continue;
    }
    const key = mappings[value];
    if (!key) throw new Error(`unknown argument: ${value}`);
    const next = values[index + 1];
    if (typeof next !== "string" || !next.trim() || next.startsWith("--")) {
      throw new Error(`${value} is required`);
    }
    result[key] = next.trim();
    index += 1;
  }
  if (result.direction && !["incoming", "outgoing"].includes(result.direction)) {
    throw new Error("--direction must be incoming or outgoing");
  }
  return result;
}

export function acceptanceConfigStatus(environment, args) {
  const required = USER_PREFIXES.flatMap((prefix) => [
    `${prefix}_USERNAME`,
    `${prefix}_PASSWORD`,
    `${prefix}_ORGANIZATION_ID`,
    `${prefix}_SPACE_ID`
  ]);
  if (args.execute) {
    if (!args.functionId) required.push("PLATFORM_AIP_LOGIC_ACCEPTANCE_FUNCTION_ID");
    if (!args.suiteId) required.push("PLATFORM_AIP_LOGIC_ACCEPTANCE_SUITE_ID");
    if (!args.functionInputJson) required.push("PLATFORM_AIP_LOGIC_ACCEPTANCE_FUNCTION_INPUT_JSON");
  }
  const missing = required.filter((name) => !String(environment[name] ?? "").trim());
  return { ok: missing.length === 0, mode: args.execute ? "execute" : "read_only", missing };
}

export function acceptanceUsage() {
  return [
    "Usage: npm run aip:logic:ontology:acceptance -- [options]",
    "",
    "Options:",
    "  --check-config              Report missing variable names without logging in or printing values",
    "  --execute                   Execute Function and Eval Suite in addition to read-only authorization checks",
    "  --project-id <id>           Project under acceptance",
    "  --object-type-id <id>       Preferred object type for visibility/redaction evidence",
    "  --link-type-id <id>         Link type for Search Around evidence",
    "  --direction <direction>     incoming or outgoing",
    "  --function-id <id>          Function used by --execute",
    "  --suite-id <id>             Evaluation Suite used by --execute",
    "  --function-input-json <json> Function input used by --execute",
    "  --help, -h                  Show this help without requiring credentials"
  ].join("\n");
}

#!/usr/bin/env node
import { spawnSync } from "node:child_process";
import process from "node:process";

const apply = process.argv.includes("--apply");
const probeModel = process.argv.includes("--probe-model");
const testAgent = process.argv.includes("--test-agent");
const includeMail = process.argv.includes("--include-mail");
const includeAudio = process.argv.includes("--include-audio");
const testAudio = process.argv.includes("--test-audio");
const npm = process.platform === "win32" ? "npm.cmd" : "npm";

const stages = [
  stage("AIP model registry", "demo:hk-school:aip:restore", flags("--apply", probeModel && "--probe")),
  stage("Synthetic governed datasets", "demo:hk-school:data:sync", flags("--apply")),
  stage("Official knowledge registry", "demo:hk-school:knowledge", flags("--apply")),
  stage("EDB official school directory", "demo:hk-school:edb:schools", flags("--apply")),
  stage("EDB international-school directory", "demo:hk-school:edb:international-schools", flags("--apply")),
  stage("Governed audio human-review queue", "demo:hk-school:parent-audio:review-queue", flags("--apply")),
  stage("School operations ontology", "demo:hk-school:ontology", flags("--apply")),
  stage("Governed policy Logic", "demo:hk-school:logic", flags("--apply")),
  stage("Communication normalization Logic", "demo:hk-school:communication:logic", flags("--apply")),
  stage("Complex admissions triage Logic", "demo:hk-school:complex:logic", flags("--apply")),
  stage("Agent governed knowledge", "demo:hk-school:agent:knowledge", flags("--apply")),
  stage("Policy Agent", "demo:hk-school:agent", flags("--apply", testAgent && "--test-run")),
  stage("School operations Workshop", "demo:hk-school:workshop", flags("--apply")),
  ...(includeAudio ? [
    stage("MiMo multimodal and speech models", "demo:hk-school:mimo:restore", flags("--apply", probeModel && "--probe"))
  ] : []),
  stage("Parent audio Agent draft", "demo:hk-school:parent-audio:prepare", []),
  stage("Parent audio readiness", "demo:hk-school:parent-audio:verify", []),
  ...(includeMail ? [
    stage("Configured Gmail source", "demo:hk-school:gmail:configure", flags("--apply", "--create-if-missing")),
    stage("Parent communication Agent", "demo:hk-school:parent-communication:agent", flags("--apply", testAgent && "--test-run")),
    stage("Complex admissions case Agent", "demo:hk-school:complex:agent", flags("--apply"))
  ] : []),
  ...(includeAudio && testAudio ? [stage("Synthetic parent audio evidence", "demo:hk-school:parent-audio:mimo:e2e", [])] : [])
];

if (!apply) {
  console.log(JSON.stringify({
    ok: true,
    kind: "hk_school_demo_bootstrap_plan",
    apply,
    stages,
    excludedByDesign: [
      "Gmail OAuth consent and mailbox sync require the mailbox owner; use --include-mail only after authorization.",
      "Real mailbox evidence is persisted in the governed mirror, never in source-controlled Demo fixtures.",
      "The audio Agent draft, upload/archive checks and readiness report are always restored. MiMo provider execution requires MIMO_API_KEY; --include-audio stores it through the platform secret boundary and --test-audio creates synthetic evidence only.",
      "OpenApply, SIS and CRM writes remain proposal-only until tenant contracts and human approvals exist."
    ]
  }, null, 2));
  process.exit(0);
}

for (const current of stages) {
  console.log(`\n[hk-school bootstrap] ${current.name}`);
  const command = [npm, "run", current.script, "--", ...current.arguments];
  const executable = process.platform === "win32" ? process.env.ComSpec ?? "C:\\Windows\\System32\\cmd.exe" : command[0];
  const executableArguments = process.platform === "win32"
    ? ["/d", "/s", "/c", command.map(quoteWindowsArgument).join(" ")]
    : command.slice(1);
  const result = spawnSync(executable, executableArguments, {
    cwd: process.cwd(),
    env: process.env,
    stdio: "inherit",
    windowsHide: true
  });
  if (result.error) throw result.error;
  if (result.status !== 0) {
    throw new Error(`Bootstrap stage failed: ${current.name} (${current.script}, exit ${result.status ?? "unknown"})`);
  }
}

console.log(JSON.stringify({
  ok: true,
  kind: "hk_school_demo_bootstrap_completed",
  stages: stages.map((current) => current.name),
  mailboxNextStep: includeMail
    ? "Configured mailbox resources were included; run the governed Gmail E2E script only for an explicit synthetic self-mail acceptance test."
    : "Run Gmail OAuth authorization, then repeat with --include-mail or run the governed Gmail E2E script."
}, null, 2));

function stage(name, script, arguments_) {
  return { name, script, arguments: apply ? arguments_ : [] };
}

function flags(...values) {
  return values.filter((value) => typeof value === "string" && value.length > 0);
}

function quoteWindowsArgument(value) {
  if (!/^[A-Za-z0-9_:@./=-]+$/u.test(value)) throw new Error(`Unsafe bootstrap argument: ${value}`);
  return value;
}

#!/usr/bin/env node
import {
  MANUFACTURING_DEMO_ONTOLOGY_DRAFT_TITLE,
  manufacturingDemoOntologyBundle
} from "./manufacturing_demo_ontology_bundle.mjs";

function argValue(name, fallback) {
  const exact = process.argv.find((arg) => arg.startsWith(`${name}=`));
  if (exact) return exact.slice(name.length + 1);
  const index = process.argv.indexOf(name);
  if (index >= 0 && process.argv[index + 1]) return process.argv[index + 1];
  return fallback;
}

function hasArg(name) {
  return process.argv.includes(name);
}

const apiBase = argValue("--api", process.env.PLATFORM_API_BASE_URL ?? "http://127.0.0.1:8790").replace(/\/+$/, "");
const actor = argValue("--actor", "manufacturing-demo-installer");
const changeTicket = argValue("--change-ticket", "MANUFACTURING-DEMO-INSTALL");
const title = argValue("--title", MANUFACTURING_DEMO_ONTOLOGY_DRAFT_TITLE);
const dryRun = hasArg("--dry-run");

async function requestJson(path, options = {}) {
  const response = await fetch(`${apiBase}${path}`, {
    ...options,
    headers: {
      "content-type": "application/json",
      ...(options.headers ?? {})
    },
    ...(options.body && typeof options.body !== "string"
      ? { body: JSON.stringify(options.body) }
      : {})
  });
  const text = await response.text();
  const payload = text ? JSON.parse(text) : {};
  if (!response.ok) {
    const message = payload.error ?? `${response.status} ${response.statusText}`;
    throw new Error(`${options.method ?? "GET"} ${path} failed: ${message}`);
  }
  return payload;
}

function printValidationIssues(validation) {
  for (const issue of validation.issues ?? []) {
    console.error(`- ${issue.severity} ${issue.field}:${issue.value} ${issue.message}`);
  }
}

async function main() {
  const payload = manufacturingDemoOntologyBundle();
  if (dryRun) {
    console.log(JSON.stringify({ kind: "ontology", title, payload }, null, 2));
    return;
  }

  await requestJson("/api/v1/foundry-config/workspace");

  const created = await requestJson("/api/v1/foundry-config/drafts", {
    method: "POST",
    body: {
      kind: "ontology",
      title,
      createdBy: actor,
      notes: [
        "Manufacturing demo ontology installed through the Foundry Config draft lifecycle.",
        "Do not write this ontology directly into the runtime registry."
      ],
      payload
    }
  });
  const draftId = created.draft?.draftId;
  if (!draftId) throw new Error("Draft creation did not return a draftId.");

  const validation = await requestJson(`/api/v1/foundry-config/drafts/${encodeURIComponent(draftId)}/validate`, {
    method: "POST"
  });
  if (!validation.validation?.ok) {
    printValidationIssues(validation.validation);
    throw new Error(`Manufacturing demo ontology draft ${draftId} failed validation.`);
  }

  await requestJson(`/api/v1/foundry-config/drafts/${encodeURIComponent(draftId)}/review`, {
    method: "POST",
    body: {
      actor,
      reviewer: actor,
      changeTicket,
      notes: ["Validated manufacturing demo ontology draft for publish."]
    }
  });

  const published = await requestJson(`/api/v1/foundry-config/drafts/${encodeURIComponent(draftId)}/publish`, {
    method: "POST",
    body: {
      actor,
      approvedBy: actor,
      changeTicket,
      notes: ["Publishing manufacturing demo ontology overlay."]
    }
  });

  const ontology = await requestJson("/api/v1/ontology");
  const providers = await requestJson("/api/v1/objects/providers");
  const manufacturingObjectTypes = ontology.objectTypes.filter((item) => item.id.startsWith("Manufacturing")).length;
  const manufacturingLinks = ontology.links.filter((item) => item.id.startsWith("manufacturing-")).length;
  const manufacturingProviders = providers.providers.filter((item) => item.id.startsWith("manufacturing.")).length;

  console.log(JSON.stringify({
    ok: true,
    draftId,
    status: published.draft?.status,
    publishedVersion: published.draft?.publishedVersion,
    activeOntology: {
      version: ontology.version,
      manufacturingObjectTypes,
      manufacturingLinks
    },
    objectProviders: {
      manufacturingProviders,
      total: providers.summary?.providers ?? providers.providers.length
    }
  }, null, 2));
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});

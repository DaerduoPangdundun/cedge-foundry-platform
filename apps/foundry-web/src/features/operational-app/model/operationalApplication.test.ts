import type { PlatformApplicationSummary } from "#shared/applications";
import { WORKSHOP_RESOURCE_TYPE } from "#shared/workshop-resource";
import { describe, expect, it } from "vitest";
import {
  operationalApplicationBinding,
  operationalAwarenessActionIds,
  operationalAwarenessAgentCandidates,
  operationalDecisionApplicationCandidates,
  operationalSituationApplicationCandidates,
  operationalWorkshopBinding,
  resolveOperationalApplication
} from "./operationalApplication";
import { PLATFORM_AGENT_SEARCH_CONTEXT_TOOL_NAME } from "#shared/agents";

function application(
  applicationId: string,
  projectId = "project-one",
  status: PlatformApplicationSummary["status"] = "published"
): PlatformApplicationSummary {
  return {
    applicationId,
    producer: "workshop",
    producerAppId: `${applicationId}-producer`,
    selectionType: "platformApplication",
    title: applicationId,
    description: "",
    projectId,
    resourceId: `${applicationId}-resource`,
    resourceType: WORKSHOP_RESOURCE_TYPE,
    projectBinding: {
      projectId,
      resourceId: `${applicationId}-resource`,
      resourceType: WORKSHOP_RESOURCE_TYPE
    },
    status,
    publishedAt: "2026-07-26T00:00:00.000Z",
    publishedBy: "tester",
    version: 1,
    references: {
      ontologyObjectTypes: [],
      savedObjectSets: [],
      actionTypes: [],
      tools: []
    },
    assetReferences: [],
    counts: {
      objectTypes: 0,
      savedObjectSets: 0,
      actionTypes: 0,
      tools: 0,
      variables: 0,
      widgets: 0
    },
    source: {
      kind: "workshop_published_app",
      route: "/foundry/",
      capabilityId: "core.workshop"
    }
  };
}

describe("operational application resolution", () => {
  it("fails closed without an explicit project", () => {
    expect(resolveOperationalApplication({
      applications: [application("one")],
      projectId: null,
      requestedApplicationId: null
    }).status).toBe("missing_project");
  });

  it("requires a choice when more than one published application is eligible", () => {
    expect(resolveOperationalApplication({
      applications: [application("one"), application("two")],
      projectId: "project-one",
      requestedApplicationId: null
    }).status).toBe("choose_application");
  });

  it("rejects draft or incompletely bound applications", () => {
    expect(operationalWorkshopBinding(application("draft", "project-one", "draft"))).toBeNull();
    expect(resolveOperationalApplication({
      applications: [application("draft", "project-one", "draft")],
      projectId: "project-one",
      requestedApplicationId: "draft"
    }).status).toBe("application_not_supported");
  });

  it("finds only published, project-bound, object-compatible platform-awareness agents", () => {
    const exact = agentApplication("agent:exact", ["Vessel"]);
    const broad = agentApplication("agent:broad", []);
    const incompatible = agentApplication("agent:port", ["Port"]);
    const noAwareness = agentApplication("agent:no-awareness", ["Vessel"], []);
    const draft = {
      ...agentApplication("agent:draft", ["Vessel"]),
      status: "draft" as const
    };
    expect(operationalAwarenessAgentCandidates(
      [broad, incompatible, noAwareness, draft, exact],
      "project-one",
      "Vessel"
    ).map((candidate) => candidate.applicationId)).toEqual([
      "agent:exact",
      "agent:broad"
    ]);
    expect(operationalApplicationBinding(exact)).toEqual({
      projectId: "project-one",
      resourceId: "runtime-agent:agent:exact",
      resourceType: "runtime-agent"
    });
  });

  it("never widens host action restrictions when an agent declares actions", () => {
    const agent = {
      ...agentApplication("agent:one", ["Vessel"]),
      references: {
        ...agentApplication("agent:one", ["Vessel"]).references,
        actionTypes: ["review", "escalate"]
      }
    };
    expect(operationalAwarenessActionIds(["review", "close"], agent)).toEqual(["review"]);
    expect(operationalAwarenessActionIds(undefined, agent)).toEqual(["review", "escalate"]);
    expect(operationalAwarenessActionIds(["review"], agentApplication("agent:broad", [])))
      .toEqual(["review"]);
  });

  it("finds project decision applications and prioritizes an exact object declaration", () => {
    const exact = decisionApplication("decision:exact", ["Vessel"]);
    const broad = decisionApplication("decision:broad", []);
    const incompatible = decisionApplication("decision:port", ["Port"]);
    const noDecisionSurface = application("decision:none");
    expect(operationalDecisionApplicationCandidates(
      [broad, incompatible, noDecisionSurface, exact],
      "project-one",
      "Vessel"
    ).map((candidate) => candidate.applicationId)).toEqual([
      "decision:exact",
      "decision:broad",
      "decision:port"
    ]);
  });

  it("finds published multi-source situation applications by project and selected object types", () => {
    const vesselAndPort = situationApplication("situation:vessel-port", ["Vessel", "Port"]);
    const vesselOnly = situationApplication("situation:vessel", ["Vessel"]);
    const unrelated = situationApplication("situation:weather", ["WeatherObservation"]);
    const noSources = application("situation:no-sources");
    const otherProject = situationApplication("situation:other", ["Vessel"], "project-two");

    expect(operationalSituationApplicationCandidates(
      [vesselOnly, unrelated, noSources, otherProject, vesselAndPort],
      "project-one",
      ["Vessel", "Port"]
    ).map((candidate) => candidate.applicationId)).toEqual([
      "situation:vessel-port",
      "situation:vessel"
    ]);
  });
});

function agentApplication(
  applicationId: string,
  ontologyObjectTypes: string[],
  tools = [PLATFORM_AGENT_SEARCH_CONTEXT_TOOL_NAME]
): PlatformApplicationSummary {
  return {
    ...application(applicationId),
    producer: "agent",
    producerAppId: applicationId.replace(/^agent:/, ""),
    resourceId: `runtime-agent:${applicationId}`,
    resourceType: "runtime-agent",
    projectBinding: {
      projectId: "project-one",
      resourceId: `runtime-agent:${applicationId}`,
      resourceType: "runtime-agent"
    },
    references: {
      ontologyObjectTypes,
      savedObjectSets: [],
      actionTypes: [],
      tools
    },
    source: {
      kind: "agent_published_app",
      route: `/api/agents/apps/${applicationId}`,
      capabilityId: "core.agents"
    }
  };
}

function decisionApplication(
  applicationId: string,
  ontologyObjectTypes: string[]
): PlatformApplicationSummary {
  const base = application(applicationId);
  return {
    ...base,
    references: {
      ...base.references,
      ontologyObjectTypes,
      actionTypes: [`${applicationId}:action`]
    },
    assetReferences: [{
      kind: "action_type",
      id: `${applicationId}:action`,
      source: "workshop.published",
      sourceId: applicationId,
      operationalRole: "decision"
    }]
  };
}

function situationApplication(
  applicationId: string,
  ontologyObjectTypes: string[],
  projectId = "project-one"
): PlatformApplicationSummary {
  const base = application(applicationId, projectId);
  return {
    ...base,
    references: {
      ...base.references,
      ontologyObjectTypes,
      savedObjectSets: [`${applicationId}:objects`]
    },
    assetReferences: [{
      kind: "saved_object_set",
      id: `${applicationId}:objects`,
      source: "workshop.published",
      sourceId: applicationId,
      operationalRole: "context"
    }]
  };
}

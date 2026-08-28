import { describe, expect, it } from "vitest";
import { createI18n } from "../../../i18n";
import type { FoundryConfigDraftRecord, FoundryConfigWorkspaceResponse, LinkType, ObjectType, OntologyGroup } from "../../../shared/types";
import {
  buildOntologyDiscoverAuxiliaryGroups,
  buildOntologyDiscoverCardModel,
  buildOntologyDiscoverGroups,
  buildOntologyHistoryRows,
  filterOntologyHistoryVersions,
  formatHistoryTimestamp,
  formatOntologySyncTimestamp,
  favoriteOntologyGroups,
  objectResourceStatus,
  restorableObjectTypeResources
} from "./OntologyOverviewModel";

const i18n = createI18n("en-US");

describe("OntologyOverviewModel", () => {
  it("derives object resource status from draft, schema, source, and sample state", () => {
    expect(objectResourceStatus(objectType({ localDraft: true, draftStatus: "in_review" }))).toBe("in_review");
    expect(objectResourceStatus(objectType({ primaryKey: undefined, properties: [] }))).toBe("planned");
    expect(objectResourceStatus(objectType({ dataSources: [], sampleIds: [] }))).toBe("partial");
    expect(objectResourceStatus(objectType({ dataSources: ["source.parts"] }))).toBe("ready");
  });

  it("groups sorted discover objects into pending drafts and runtime objects", () => {
    const draft = objectType({ id: "DraftPart", localDraft: true, editedAt: "2026-05-24T02:00:00.000Z" });
    const runtime = objectType({ id: "RuntimePart", editedAt: "2026-05-24T01:00:00.000Z" });

    const groups = buildOntologyDiscoverGroups([runtime, draft], null);

    expect(groups.sortedObjectTypes.map((item) => item.id)).toEqual(["DraftPart", "RuntimePart"]);
    expect(groups.pendingDraftObjectTypes.map((item) => item.id)).toEqual(["DraftPart"]);
    expect(groups.recentRuntimeObjectTypes.map((item) => item.id)).toEqual(["RuntimePart"]);
  });

  it("orders recent actions and functions by their real item timestamps", () => {
    const groups = buildOntologyDiscoverAuxiliaryGroups(
      [
        { id: "older", editedAt: "2026-05-23T00:00:00.000Z" },
        { id: "latest", editedAt: "2026-05-24T00:00:00.000Z" },
        { id: "untimed" }
      ] as never,
      [
        { id: "function-older", updatedAt: "2026-05-22T00:00:00.000Z" },
        { id: "function-latest", updatedAt: "2026-05-25T00:00:00.000Z" }
      ] as never,
      2
    );

    expect(groups.recentActionTypes.map((item) => item.id)).toEqual(["latest", "older"]);
    expect(groups.recentFunctions.map((item) => item.id)).toEqual(["function-latest", "function-older"]);
  });

  it("resolves favorite groups in the persisted preference order and ignores missing IDs", () => {
    const groups = [
      { id: "operations", objectTypeIds: [] },
      { id: "maritime", objectTypeIds: [] }
    ] as unknown as OntologyGroup[];

    expect(favoriteOntologyGroups(groups, ["maritime", "missing", "operations"]).map((group) => group.id))
      .toEqual(["maritime", "operations"]);
  });

  it("shows up to six newest actions and functions on Discover by default", () => {
    const actionTypes = Array.from({ length: 8 }, (_, index) => ({
      id: `action-${index}`,
      editedAt: `2026-05-${String(index + 1).padStart(2, "0")}T00:00:00.000Z`
    }));
    const functions = Array.from({ length: 8 }, (_, index) => ({
      id: `function-${index}`,
      updatedAt: `2026-05-${String(index + 1).padStart(2, "0")}T00:00:00.000Z`
    }));

    const groups = buildOntologyDiscoverAuxiliaryGroups(actionTypes as never, functions as never);

    expect(groups.recentActionTypes.map((item) => item.id)).toEqual([
      "action-7", "action-6", "action-5", "action-4", "action-3", "action-2"
    ]);
    expect(groups.recentFunctions.map((item) => item.id)).toEqual([
      "function-7", "function-6", "function-5", "function-4", "function-3", "function-2"
    ]);
  });

  it("builds discover card labels and status without UI dependencies", () => {
    const part = objectType({
      description: "Part registry",
      sampleIds: ["sample-only"],
      objectCount: 2,
      objectCountStatus: "ready",
      dataSources: ["source.parts"]
    });

    const card = buildOntologyDiscoverCardModel({
      i18n,
      links: [
        link("part-to-line", "Part", "Line"),
        link("supplier-to-site", "Supplier", "Site")
      ],
      objectType: part
    });

    expect(card).toEqual({
      className: "ontology-discover-card is-ready",
      dependencyLabel: i18n.t("ontology.discover.dependents", { count: i18n.number(1) }),
      description: "Part registry",
      displayName: "Part",
      groupBadges: [{ label: "engineering" }],
      propertyLabel: i18n.t("common.properties", { count: i18n.number(1) }),
      sampleLabel: i18n.t("common.objects", { count: i18n.number(2) }),
      sourceCount: 1,
      sourceLabel: i18n.t("common.sources", { count: i18n.number(1) }),
      status: "ready"
    });
  });

  it("shows index lifecycle state instead of mislabeling samples as live objects", () => {
    const card = buildOntologyDiscoverCardModel({
      i18n,
      links: [],
      objectType: objectType({ sampleCount: 99, objectCountStatus: "indexing" })
    });
    expect(card.sampleLabel).toBe(i18n.t("ontology.objectIndex.indexing"));
  });

  it("explains that draft object types are not indexed before publication", () => {
    const card = buildOntologyDiscoverCardModel({
      i18n,
      links: [],
      objectType: objectType({ localDraft: true, objectCountStatus: "unavailable" })
    });
    expect(card.sampleLabel).toBe(i18n.t("ontology.objectIndex.pendingPublication"));
  });

  it("counts every configured property instead of only key properties", () => {
    const card = buildOntologyDiscoverCardModel({
      i18n,
      links: [],
      objectType: objectType({
        keyProperties: ["part_number"],
        properties: [
          { id: "part_number", label: "Part number", required: true, type: "string" },
          { id: "description", label: "Description", required: false, type: "string" },
          { id: "weight", label: "Weight", required: false, type: "number" }
        ]
      })
    });

    expect(card.propertyLabel).toBe(i18n.t("common.properties", { count: i18n.number(3) }));
  });

  it("prefers draft history rows and falls back to runtime object rows", () => {
    const foundryConfig = workspace({
      drafts: [
        draft({ draftId: "draft-a", title: "Draft A", status: "validated" }),
        draft({ draftId: "draft-b", title: "Draft B", status: "draft" })
      ]
    });

    expect(buildOntologyHistoryRows({ foundryConfig, i18n, limit: 1, objectTypes: [objectType()] })).toEqual([
      {
        id: "draft-a",
        draftId: "draft-a",
        title: "Draft A",
        detail: "ontology_object_type",
        status: "validated",
        updatedAt: "2026-05-24T00:00:00.000Z",
        payload: foundryConfig.drafts[0]
      }
    ]);

    const runtimeRows = buildOntologyHistoryRows({
      foundryConfig: workspace({ drafts: [] }),
      i18n,
      objectTypes: [objectType({ id: "RuntimePart", editedAt: "2026-05-24T03:00:00.000Z" })]
    });
    expect(runtimeRows.map(({ detail, id, status, title, updatedAt }) => ({ detail, id, status, title, updatedAt }))).toEqual([
      {
        id: "RuntimePart",
        title: "Part",
        detail: i18n.t("ontology.objectTypes"),
        status: "ready",
        updatedAt: "2026-05-24T03:00:00.000Z"
      }
    ]);
  });

  it("formats timestamps with unknown fallbacks", () => {
    expect(formatOntologySyncTimestamp(undefined, i18n)).toBeNull();
    expect(formatOntologySyncTimestamp("2026-05-24T00:00:00.000Z", i18n)).toBeTruthy();
    expect(formatHistoryTimestamp(undefined, i18n)).toBe(i18n.status("unknown"));
    expect(formatHistoryTimestamp("not-a-date", i18n)).toBe(i18n.status("unknown"));
    expect(formatHistoryTimestamp("2026-05-24T00:00:00.000Z", i18n)).not.toBe(i18n.status("unknown"));
  });

  it("allows restore only from superseded ontology versions", () => {
    const affectedResources = [
      { id: "Part", kind: "object_type", label: "Part" },
      { id: "part-supplier", kind: "link_type", label: "Part supplier" }
    ] as never;

    expect(restorableObjectTypeResources({
      state: "active",
      affectedResources
    } as never)).toEqual([]);
    expect(restorableObjectTypeResources({
      state: "superseded",
      affectedResources
    } as never)).toEqual([affectedResources[0]]);
  });

  it("filters published ontology versions by actor, version, and affected resource", () => {
    const versions = [
      {
        versionId: "ontology-v2",
        state: "active",
        publishedBy: "user-maritime",
        affectedResources: [{ id: "Vessel", kind: "object_type", label: "Vessel" }]
      },
      {
        versionId: "ontology-v1",
        state: "superseded",
        publishedBy: "user-weather",
        affectedResources: [{ id: "WeatherObservation", kind: "object_type", label: "Weather observation" }]
      }
    ] as never;

    expect(filterOntologyHistoryVersions(versions, "maritime")).toEqual([versions[0]]);
    expect(filterOntologyHistoryVersions(versions, "weather observation")).toEqual([versions[1]]);
    expect(filterOntologyHistoryVersions(versions, "ontology-v1")).toEqual([versions[1]]);
    expect(filterOntologyHistoryVersions(versions, " ")).toEqual(versions);
  });
});

function objectType(overrides: Partial<ObjectType> = {}): ObjectType {
  return {
    id: "Part",
    label: "Part",
    name: "Part",
    description: "Part registry",
    category: "engineering",
    primaryKey: "part_number",
    displayField: "part_number",
    dataSources: [],
    tools: [],
    properties: [
      { id: "part_number", label: "Part number", required: true, sourceField: "part_number", type: "string" }
    ],
    ...overrides
  };
}

function link(id: string, from: string, to: string): LinkType {
  return {
    id,
    label: id,
    description: id,
    from,
    to,
    cardinality: "one_to_many",
    dataSources: [],
    resolverTools: [],
    implemented: true
  };
}

function draft(overrides: Partial<FoundryConfigDraftRecord> = {}): FoundryConfigDraftRecord {
  return {
    draftId: "draft",
    kind: "ontology_object_type",
    title: "Part draft",
    status: "draft",
    createdAt: "2026-05-24T00:00:00.000Z",
    updatedAt: "2026-05-24T00:00:00.000Z",
    createdBy: "test",
    payload: {},
    notes: [],
    ...overrides
  };
}

function workspace(overrides: Partial<FoundryConfigWorkspaceResponse> = {}): FoundryConfigWorkspaceResponse {
  return {
    ok: true,
    kind: "foundry_config_workspace",
    generatedAt: "2026-05-24T00:00:00.000Z",
    root: "/workspace",
    summary: {
      draft: 0,
      validated: 0,
      in_review: 0,
      published: 0,
      rejected: 0,
      total: 0
    },
    drafts: [],
    capabilities: [],
    nextActions: [],
    ...overrides
  };
}
